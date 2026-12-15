const cron = require("node-cron");
const mongoose = require("mongoose");
const Invoice = require("../models/invoice");
const User = require("../models/User");
const Scheduling = require("../models/Scheduling");
const SystemSetting = require("../models/SystemSetting");
const { sendNotifications } = require("../utils/notificationService");

const START_MONTH = "2026-12"; // first month to bill (YYYY-MM)
const DUE_DAY = 10;
const DEFAULT_TIMEZONE = "Asia/Karachi";
const UNPAID_STATUSES = ["Pending", "Partially Paid", "Overdue"];

let isRunning = false;

const round2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

const money = (n) => `PKR ${round2(n).toLocaleString("en-US")}`;

const dateText = (d) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

// Read clinic timezone from SystemSetting (fallback Asia/Karachi)
const getClinicTimeZone = async () => {
  try {
    const setting = await SystemSetting.findOne().select("timezone").lean();
    return setting?.timezone || DEFAULT_TIMEZONE;
  } catch {
    return DEFAULT_TIMEZONE;
  }
};

// Compute year, month, day, monthKey, monthName in clinic timezone
const getClinicDateParts = (date = new Date(), timeZone = DEFAULT_TIMEZONE) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const monthName = new Date(Date.UTC(year, month - 1, 1)).toLocaleString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return { year, month, day, monthKey, monthName };
};

const generateInvoiceNumber = async (year) => {
  const prefix = `INV-${year}-`;
  const lastInvoice = await Invoice.findOne({
    invoiceNumber: new RegExp(`^${prefix}`),
  })
    .sort({ invoiceNumber: -1 })
    .select("invoiceNumber")
    .lean();

  let nextNumber = 1;

  if (lastInvoice?.invoiceNumber) {
    const parts = lastInvoice.invoiceNumber.split("-");
    const current = Number(parts[parts.length - 1]);
    if (!Number.isNaN(current)) {
      nextNumber = current + 1;
    }
  }

  return `${prefix}${String(nextNumber).padStart(4, "0")}`;
};

// Find all childIds who have at least one active per-month session in (year, month)
const getChildrenWithActiveMonthlySessions = async (year, month, onlyChildId = null) => {
  const pipeline = [
    { $match: { year, month } },
    { $unwind: "$appointments" },
    {
      $match: {
        "appointments.sessionType": { $nin: ["cancel", "postponed"] },
        "appointments.therapist_attendance": { $nin: ["cancel", "postponed"] },
      },
    },
    { $unwind: "$appointments.children" },
    {
      $match: {
        $or: [
          { "appointments.children.feeType": "per-month" },
          {
            "appointments.children.feeType": { $in: [null, undefined] },
            "appointments.feeType": "per-month",
          },
        ],
      },
    },
  ];

  if (onlyChildId) {
    pipeline.push({
      $match: {
        "appointments.children.childId": new mongoose.Types.ObjectId(onlyChildId),
      },
    });
  }

  pipeline.push({
    $group: {
      _id: "$appointments.children.childId",
    },
  });

  const rows = await Scheduling.aggregate(pipeline);
  return rows.map((r) => r._id);
};

// Link packageId onto this month's active per-month sessions where packageId is null (per-child safe)
const linkPackageToMonthlySessions = async ({ childId, year, month, packageId }) => {
  if (!childId || !packageId) return 0;

  const childObjId = new mongoose.Types.ObjectId(childId);
  const pkgObjId = new mongoose.Types.ObjectId(packageId);

  const [childRes, legacyRes] = await Promise.all([
    Scheduling.updateMany(
      {
        year,
        month,
        appointments: {
          $elemMatch: {
            "children.childId": childObjId,
            sessionType: { $nin: ["cancel", "postponed"] },
            therapist_attendance: { $nin: ["cancel", "postponed"] },
          },
        },
      },
      {
        $set: { "appointments.$[ap].children.$[ch].packageId": pkgObjId },
      },
      {
        arrayFilters: [
          {
            "ap.sessionType": { $nin: ["cancel", "postponed"] },
            "ap.therapist_attendance": { $nin: ["cancel", "postponed"] },
          },
          {
            "ch.childId": childObjId,
            $or: [{ "ch.feeType": "per-month" }, { "ch.feeType": null }],
            "ch.packageId": null,
          },
        ],
      }
    ),
    Scheduling.updateMany(
      {
        year,
        month,
        appointments: {
          $elemMatch: {
            feeType: "per-month",
            "children.childId": childObjId,
            "children.1": { $exists: false },
            sessionType: { $nin: ["cancel", "postponed"] },
            therapist_attendance: { $nin: ["cancel", "postponed"] },
            packageId: null,
          },
        },
      },
      {
        $set: { "appointments.$[ap].packageId": pkgObjId },
      },
      {
        arrayFilters: [
          {
            "ap.feeType": "per-month",
            "ap.children.childId": childObjId,
            "ap.children.1": { $exists: false },
            "ap.sessionType": { $nin: ["cancel", "postponed"] },
            "ap.therapist_attendance": { $nin: ["cancel", "postponed"] },
            "ap.packageId": null,
          },
        ],
      }
    ),
  ]);

  return Math.max(childRes.modifiedCount || 0, legacyRes.modifiedCount || 0);
};

// Mark past-due Pending / Partially Paid invoices as Overdue
const syncOverdueInvoices = async (year, month, day, onlyChildId = null) => {
  const todayUTC = new Date(Date.UTC(year, month - 1, day));
  const query = {
    status: { $in: ["Pending", "Partially Paid"] },
    dueDate: { $ne: null, $lt: todayUTC },
    balanceDue: { $gt: 0 },
  };
  if (onlyChildId) query.childId = onlyChildId;

  await Invoice.updateMany(query, { $set: { status: "Overdue" } });
};

const sendOnce = async (invoice, key, title, message, adminId) => {
  const claimed = await Invoice.updateOne(
    { _id: invoice._id, remindersSent: { $ne: key } },
    { $addToSet: { remindersSent: key } }
  );
  if (claimed.modifiedCount === 0) return;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await sendNotifications({
        title,
        message,
        type: "Reminder",
        audience: "users",
        users: [String(invoice.childId)],
        createdBy: adminId,
        sendPush: true,
      });
      return;
    } catch (err) {
      console.error(`Send failed (${attempt}/3) for invoice ${invoice._id}:`, err.message);
    }
  }

  // Roll back claim if all 3 attempts failed so next run can retry
  await Invoice.updateOne({ _id: invoice._id }, { $pull: { remindersSent: key } });
};

// Create invoice with retry on invoiceNumber collision (E11000)
const createMonthlyInvoiceDoc = async (payload, year) => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const invoiceNumber = await generateInvoiceNumber(year);
      return await Invoice.create({ ...payload, invoiceNumber });
    } catch (err) {
      if (err?.code === 11000) {
        // Duplicate (childId, billingMonth) -> already billed concurrently, skip cleanly
        if (err.keyPattern?.billingMonth || err.keyPattern?.childId) {
          return null;
        }
        // Duplicate invoiceNumber -> retry with next sequence
        if (err.keyPattern?.invoiceNumber && attempt < 3) {
          continue;
        }
      }
      throw err;
    }
  }
  return null;
};

// Step 1: Create this month's invoice ONLY for active children who:
//  - have a per-month package assigned, AND
//  - have at least one active per-month session in (year, month), AND
//  - do NOT already have a per-month invoice (or admin-cancelled monthly invoice) for monthKey.
// Note: Existing per-session invoices in this month do NOT block per-month invoice generation.
const createInvoices = async (
  year,
  month,
  monthKey,
  monthName,
  adminId,
  onlyChildId = null,
  testFee = null
) => {
  // 1) Must have at least one active per-month session in the current (year, month)
  const activeMonthlyChildIds = await getChildrenWithActiveMonthlySessions(
    year,
    month,
    onlyChildId
  );

  if (!activeMonthlyChildIds.length) return;

  // 2) Child must be active and have a package assigned
  const childFilter = onlyChildId
    ? { _id: { $in: activeMonthlyChildIds } }
    : {
        _id: { $in: activeMonthlyChildIds },
        role: "Child",
        isActive: true,
        packageId: { $ne: null },
      };

  const children = await User.find(childFilter)
    .select("fullName packageId discountedPrice isActive")
    .populate("packageId", "name price type")
    .lean();

  if (!children.length) return;

  // 3) Exclude children who already have a per-month invoice for this month
  //    (per-session invoices have billingMonth: null & durationUnit: "session", so they will NOT match)
  const monthStartUTC = new Date(Date.UTC(year, month - 1, 1));
  const nextMonthStartUTC = new Date(Date.UTC(year, month, 1));

  const existingMonthlyInvoices = await Invoice.find({
    childId: { $in: children.map((c) => c._id) },
    $or: [
      { billingMonth: monthKey, status: { $ne: "Cancelled" } },
      { cancelledBillingMonth: monthKey, status: "Cancelled" },
      {
        // Legacy fallback if an older monthly invoice was created before billingMonth existed
        billingMonth: null,
        appointmentId: null,
        status: { $ne: "Cancelled" },
        invoiceDate: { $gte: monthStartUTC, $lt: nextMonthStartUTC },
        "items.durationUnit": "month",
      },
    ],
  })
    .select("childId")
    .lean();

  const skipChildIds = new Set(existingMonthlyInvoices.map((inv) => String(inv.childId)));

  for (const child of children) {
    if (skipChildIds.has(String(child._id))) continue;

    // Only auto-bill per-month packages
    if (!child.packageId && !testFee) continue;
    if (child.packageId?.type && child.packageId.type !== "per-month") continue;

    const packagePrice = round2(child.packageId?.price ?? testFee ?? 0);
    if (!packagePrice || packagePrice <= 0) continue;

    // discountedPrice is the DISCOUNT AMOUNT (not the final discounted price)
    const rawDiscount =
      child.discountedPrice != null && Number(child.discountedPrice) > 0
        ? Number(child.discountedPrice)
        : 0;
    const discountAmount = round2(Math.min(rawDiscount, packagePrice));
    const finalFee = round2(Math.max(packagePrice - discountAmount, 0));

    if (finalFee <= 0) continue;

    try {
      const created = await createMonthlyInvoiceDoc(
        {
          childId: child._id,
          createdBy: adminId,
          invoiceDate: new Date(Date.UTC(year, month - 1, 1)),
          dueDate: new Date(Date.UTC(year, month - 1, DUE_DAY)),
          billingMonth: monthKey,
          appointmentId: null,
          isAutoGenerated: true,
          items: [
            {
              serviceName: child.packageId?.name || "Monthly therapy fee",
              description: monthName,
              duration: 1,
              durationUnit: "month",
              quantity: 1,
              rate: packagePrice,
              amount: finalFee,
              packageId: child.packageId?._id || null,
            },
          ],
          subTotal: packagePrice,
          discountType: discountAmount > 0 ? "fixed" : "none",
          discountValue: discountAmount,
          discountAmount,
          taxPercentage: 0,
          taxAmount: 0,
          totalAmount: finalFee,
          paidAmount: 0,
          balanceDue: finalFee,
          status: "Pending",
        },
        year
      );

      if (created && child.packageId?._id) {
        await linkPackageToMonthlySessions({
          childId: child._id,
          year,
          month,
          packageId: child.packageId._id,
        });
      }
    } catch (err) {
      console.error(`Monthly invoice failed for child ${child._id}:`, err.message);
    }
  }
};

// Step 2: Send "generated" / day 5 / day 9 notifications to children with unpaid balances
const notifyChildren = async (day, monthKey, adminId, onlyChildId = null) => {
  const query = {
    status: { $in: UNPAID_STATUSES },
    balanceDue: { $gt: 0 },
  };
  if (onlyChildId) query.childId = onlyChildId;

  const unpaid = await Invoice.find(query).sort({ createdAt: -1 }).lean();
  if (!unpaid.length) return;

  // Group unpaid invoices by child
  const byChild = new Map();
  for (const inv of unpaid) {
    const id = String(inv.childId);
    if (!byChild.has(id)) byChild.set(id, []);
    byChild.get(id).push(inv);
  }

  for (const invoices of byChild.values()) {
    try {
      // Only match this month's monthly invoice (per-session invoices have billingMonth: null)
      const current = invoices.find((i) => i.billingMonth === monthKey);
      const otherTotal = round2(
        invoices
          .filter((i) => i !== current)
          .reduce((sum, i) => sum + Number(i.balanceDue || 0), 0)
      );
      const otherPendingText =
        otherTotal > 0 ? ` Other pending dues: ${money(otherTotal)}.` : "";

      // 1) Notify once when this month's monthly invoice is generated
      if (current) {
        const duePart = current.dueDate
          ? ` Last date to pay: ${dateText(current.dueDate)}.`
          : "";
        await sendOnce(
          current,
          "generated",
          "New Invoice Generated",
          `Your invoice ${current.invoiceNumber} of ${money(current.totalAmount)} is generated.${duePart}${otherPendingText}`,
          adminId
        );
      }

      // 2) Fee reminders on the 5th and 9th of the month
      if (day === 5 || day === 9) {
        const reminderKey = `${monthKey}-day${day}`;
        const alreadySentToday = invoices.some((i) =>
          (i.remindersSent || []).includes(reminderKey)
        );
        if (alreadySentToday) continue;

        const title = day === 9 ? "Fee Due Tomorrow" : "Fee Reminder";
        const lead =
          day === 9
            ? "Last date to pay is tomorrow."
            : "Reminder: your fee is pending.";

        const message = current
          ? `${lead} Invoice ${current.invoiceNumber}: ${money(current.balanceDue)} remaining.${otherPendingText}`
          : `${lead} You have ${money(otherTotal)} pending.`;

        const anchor = current || invoices[0];
        await sendOnce(anchor, reminderKey, title, message, adminId);
      }
    } catch (err) {
      console.error("Monthly invoice notification failed:", err.message);
    }
  }
};

const run = async () => {
  if (isRunning) return;
  isRunning = true;

  try {
    const timeZone = await getClinicTimeZone();
    const { year, month, day, monthKey, monthName } = getClinicDateParts(
      new Date(),
      timeZone
    );

    if (monthKey < START_MONTH) return;

    const admin = await User.findOne({ role: "Admin" }).select("_id").lean();
    if (!admin) {
      console.error("Monthly invoice job: no Admin user found.");
      return;
    }

    await createInvoices(year, month, monthKey, monthName, admin._id);
    await syncOverdueInvoices(year, month, day);
    await notifyChildren(day, monthKey, admin._id);
  } catch (err) {
    console.error("Monthly invoice job error:", err);
  } finally {
    isRunning = false;
  }
};

exports.run = run;

exports.test = async (email, fee = 5000) => {
  try {
    const user = await User.findOne({ email: String(email).toLowerCase() })
      .select("_id fullName")
      .lean();
    if (!user) return console.log("TEST: user not found:", email);

    const admin = await User.findOne({ role: "Admin" }).select("_id").lean();
    if (!admin) return console.log("TEST: no Admin user found");

    const timeZone = await getClinicTimeZone();
    const { year, month, monthKey, monthName } = getClinicDateParts(
      new Date(),
      timeZone
    );

    await Invoice.deleteMany({
      childId: user._id,
      billingMonth: monthKey,
      isAutoGenerated: true,
    });

    await createInvoices(year, month, monthKey, monthName, admin._id, user._id, fee);

    for (const day of [1, 5, 9]) {
      await notifyChildren(day, monthKey, admin._id, user._id);
    }

    console.log("TEST done for", user.fullName);
  } catch (err) {
    console.error("TEST error:", err);
  }
};

exports.start = () => {
  cron.schedule("0 9-20 * * *", run, { timezone: DEFAULT_TIMEZONE });
  run();
};