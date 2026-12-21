const Invoice = require("../models/invoice");
const User = require("../models/User");
const mongoose = require("mongoose");
const Scheduling = require("../models/Scheduling");
const SystemSetting = require("../models/SystemSetting");


const getClinicDetails = async () => {
  const s = await SystemSetting.findOne()
    .select("clinicName address phone email")
    .lean();
  return {
    name: s?.clinicName || "HEALERS INSTITUTION",
    address: s?.address || "",
    phone: s?.phone || "",
    email: s?.email || "",
  };
};

const resolveInvoiceMonth = (billingMonth, invoiceDate) => {
  if (typeof billingMonth === "string" && /^\d{4}-\d{2}$/.test(billingMonth)) {
    return billingMonth;
  }
  const d = invoiceDate ? new Date(invoiceDate) : new Date();
  return Number.isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 7)
    : d.toISOString().slice(0, 7);
};
const isMonthlyInvoice = (invoice) =>
  Boolean(invoice?.billingMonth || invoice?.cancelledBillingMonth) ||
  (invoice?.items || []).some((item) => item.durationUnit === "month");
const restorePackageOnMonthlySessions = async ({ childId, billingMonth, packageId, session }) => {
  if (!childId || !billingMonth || !packageId) return 0;
  const [year, month] = billingMonth.split("-").map(Number);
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
          },
        },
      },
      {
        $set: { "appointments.$[ap].children.$[ch].packageId": pkgObjId },
      },
      {
        arrayFilters: [
          {
            "ap.children.childId": childObjId,
          },
          {
            "ch.childId": childObjId,
            $or: [{ "ch.feeType": "per-month" }, { "ch.feeType": null }],
            "ch.packageId": null,
          },
        ],
        session,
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
            "ap.packageId": null,
          },
        ],
        session,
      }
    ),
  ]);
  return Math.max(childRes.modifiedCount || 0, legacyRes.modifiedCount || 0);
};

const generateInvoiceNumber = async (session = null) => {
  const year = new Date().getFullYear();

  const lastInvoice = await Invoice.findOne({
    invoiceNumber: new RegExp(`^INV-${year}-`),
  }).session(session || null)

    .sort({ createdAt: -1 })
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

  return `INV-${year}-${String(nextNumber).padStart(4, "0")}`;
};

const calculateInvoice = ({
  items,
  discountType = "none",
  discountValue = 0,
  taxPercentage = 0,
}) => {
  const round = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

  const normalizedItems = items.map((item) => {
    const quantity = Number(item.quantity ?? 1) || 1;
    const rate = Number(item.rate);
    const discount = Number(item.discount ?? 0);

    const baseAmount = round(quantity * rate);
    const amount = round(baseAmount - discount);

    return {
      ...item,
      quantity,
      rate: round(rate),
      discount: round(discount),
      amount,
    };
  });

  const subTotal = round(
    normalizedItems.reduce(
      (sum, item) => sum + item.quantity * item.rate,
      0,
    ),
  );

  const itemDiscountTotal = round(
    normalizedItems.reduce(
      (sum, item) => sum + item.discount,
      0,
    ),
  );

  const afterItemDiscount = round(
    subTotal - itemDiscountTotal,
  );

  let invoiceDiscount = 0;

  if (discountType === "percentage") {
    invoiceDiscount = round(
      afterItemDiscount
        * (Number(discountValue) / 100),
    );
  }

  if (discountType === "fixed") {
    invoiceDiscount = round(
      Math.min(Number(discountValue), afterItemDiscount),
    );
  }

  const discountAmount = round(
    itemDiscountTotal + invoiceDiscount,
  );

  const taxableAmount = round(
    Math.max(afterItemDiscount - invoiceDiscount, 0),
  );

  const taxAmount = round(
    taxableAmount * (Number(taxPercentage) / 100),
  );

  const totalAmount = round(
    taxableAmount + taxAmount,
  );

  return {
    normalizedItems,
    subTotal,
    itemDiscountTotal,
    invoiceDiscount,
    discountAmount,
    taxAmount,
    totalAmount,
  };
};

const getPaymentTotals = (payments = []) => {
  const paidAmount = payments.reduce(
    (sum, payment) => sum + Math.max(Number(payment.amount) || 0, 0),
    0,
  );

  return Number(paidAmount.toFixed(2));
};

const getInvoiceStatus = ({
  totalAmount,
  paidAmount,
  dueDate,
}) => {
  if (paidAmount >= totalAmount && totalAmount > 0) {
    return "Paid";
  }

  if (paidAmount > 0) {
    return "Partially Paid";
  }

  if (
    dueDate
    && new Date(dueDate).getTime() < Date.now()
  ) {
    return "Overdue";
  }

  return "Pending";
};

exports.createInvoice = async (req, res) => {
  try {
    const {
      childId,
      parentId,
      invoiceDate,
      dueDate,
      referenceNumber,
      items,
      discountType = "none",
      discountValue = 0,
      taxPercentage = 0,
      clinicalSummary = "",
      billingMonth = null,
      notes = "",
      termsAndConditions = "",
      status = "Pending",
      isCustomPrice = false,
    } = req.body;

    if (!childId) {
      return res.status(400).json({
        success: false,
        message: "Child is required.",
      });
    }

    if (!Array.isArray(items) || !items.length) {
      return res.status(400).json({
        success: false,
        message: "At least one invoice item is required.",
      });
    }

    const normalizedInputItems = items.map((item) => ({
      ...item,
      packageId: isCustomPrice ? null : item.packageId || null,
      serviceName:
        String(item.serviceName || "").trim() ||
        (isCustomPrice ? "Monthly Custom Fee" : ""),
    }));

    const invalidItem = normalizedInputItems.find((item) => {
      const rate = Number(item.rate);
      const quantity = Number(item.quantity ?? 1);
      const discount = Number(item.discount ?? 0);

      return (
        !item.serviceName
        || !Number.isFinite(rate)
        || rate <= 0
        || !Number.isFinite(quantity)
        || quantity <= 0
        || !Number.isFinite(discount)
        || discount < 0
        || discount > quantity * rate
      );
    });

    if (invalidItem) {
      return res.status(400).json({
        success: false,
        message: "Each item requires a valid price (greater than 0), quantity, and discount.",
      });
    }

    if (!["none", "fixed", "percentage"].includes(discountType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice discount type.",
      });
    }

    if (
      !Number.isFinite(Number(discountValue))
      || Number(discountValue) < 0
      || !Number.isFinite(Number(taxPercentage))
      || Number(taxPercentage) < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid discount or tax value.",
      });
    }

    if (!["Draft", "Pending"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice status.",
      });
    }

    const calculated = calculateInvoice({
      items: normalizedInputItems,
      discountType,
      discountValue,
      taxPercentage,
    });

    const monthly =
      Boolean(billingMonth) ||
      calculated.normalizedItems.some((i) => i.durationUnit === "month");
    const targetMonth = monthly ? resolveInvoiceMonth(billingMonth, invoiceDate) : null;

    let createdInvoice = null;
    const dbSession = await mongoose.startSession();

    try {
      await dbSession.withTransaction(async () => {
        if (monthly && targetMonth) {
          const dup = await Invoice.exists({
            childId,
            billingMonth: targetMonth,
            status: { $ne: "Cancelled" },
          }).session(dbSession);

          if (dup) {
            throw new Error("MONTHLY_INVOICE_EXISTS");
          }
        }

        const invoiceNumber = await generateInvoiceNumber(dbSession);

        const [inv] = await Invoice.create(
          [
            {
              invoiceNumber,
              childId,
              parentId: parentId || null,
              createdBy: req.user._id || req.user.id,
              invoiceDate: invoiceDate || new Date(),
              dueDate: dueDate || null,
              referenceNumber,
              billingMonth: targetMonth,

              items: calculated.normalizedItems,

              subTotal: calculated.subTotal,
              discountType,
              discountValue: Number(discountValue) || 0,
              discountAmount: calculated.discountAmount,

              taxPercentage: Number(taxPercentage) || 0,
              taxAmount: calculated.taxAmount,

              totalAmount: calculated.totalAmount,
              paidAmount: 0,
              balanceDue: calculated.totalAmount,

              status,
              clinicalSummary,
              notes,
              termsAndConditions,
            },
          ],
          { session: dbSession }
        );

        createdInvoice = inv;

        // Requirement 2: Restore packageId to all per-month sessions where it was cleared on cancel
        if (monthly && targetMonth && status === "Pending" && !isCustomPrice) {
          let pkgId =
            normalizedInputItems.find((i) => i.packageId)?.packageId || null;

          if (!pkgId) {
            const childDoc = await User.findById(childId)
              .select("packageId")
              .session(dbSession)
              .lean();
            pkgId = childDoc?.packageId || null;
          }

          if (pkgId) {
            await restorePackageOnMonthlySessions({
              childId,
              billingMonth: targetMonth,
              packageId: pkgId,
              session: dbSession,
            });
          }
        }
      });
    } finally {
      await dbSession.endSession();
    }

    return res.status(201).json({
      success: true,
      message:
        status === "Draft"
          ? "Invoice draft saved successfully."
          : "Invoice created successfully.",
      data: createdInvoice,
    });
  } catch (error) {
    console.error("createInvoice error:", error);

    if (error.message === "MONTHLY_INVOICE_EXISTS") {
      return res.status(409).json({
        success: false,
        message: "An active monthly invoice already exists for this child in that month.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to create invoice.",
      error: error.message,
    });
  }
};

exports.getInvoices = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 5,
      status = "All Statuses",
      search = "",
      childId,
    } = req.query;

    const currentPage = Math.max(
      Math.floor(Number(page)) || 1,
      1,
    );

    const pageLimit = Math.min(
      Math.max(Math.floor(Number(limit)) || 5, 1),
      100,
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const allowedStatuses = [
      "Draft",
      "Pending",
      "Partially Paid",
      "Paid",
      "Overdue",
      "Cancelled",
    ];

    if (
      status
      && status !== "All Statuses"
      && !allowedStatuses.includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice status.",
      });
    }

    if (
      childId
      && !mongoose.Types.ObjectId.isValid(childId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid child ID.",
      });
    }

    const overdueUpdate = await Invoice.updateMany(
      {
        status: {
          $in: ["Pending", "Partially Paid"],
        },
        dueDate: {
          $lt: today,
        },
        balanceDue: {
          $gt: 0,
        },
      },
      {
        $set: {
          status: "Overdue",
        },
      },
    );

    console.log("OVERDUE UPDATE:", {
      matched: overdueUpdate.matchedCount,
      modified: overdueUpdate.modifiedCount,
    });

    const query = {};

    if (status && status !== "All Statuses") {
      query.status = status;
    }

    if (childId) {
      query.childId = new mongoose.Types.ObjectId(childId);
    }

    const trimmedSearch = String(search || "").trim();

    if (trimmedSearch) {
      const escapedSearch = trimmedSearch.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );

      const searchRegex = new RegExp(escapedSearch, "i");

      const matchingUsers = await User.find({
        fullName: searchRegex,
      })
        .select("_id")
        .lean();

      const matchingUserIds = matchingUsers.map(
        (user) => user._id,
      );

      query.$or = [
        {
          invoiceNumber: searchRegex,
        },

        {
          childId: {
            $in: matchingUserIds,
          },
        },

        {
          parentId: {
            $in: matchingUserIds,
          },
        },
      ];
    }

    const skip = (currentPage - 1) * pageLimit;

    const [invoices, total, summary] = await Promise.all([
      Invoice.find(query)
        .populate(
          "childId",
          "_id fullName profileImage",
        )
        .populate(
          "parentId",
          "_id fullName email phone",
        )
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .skip(skip)
        .limit(pageLimit)
        .lean(),

      Invoice.countDocuments(query),

      Invoice.aggregate([
        {
          $match: {
            status: {
              $nin: ["Draft", "Cancelled"],
            },
          },
        },
        {
          $group: {
            _id: null,

            totalRevenue: {
              $sum: {
                $ifNull: ["$totalAmount", 0],
              },
            },

            collected: {
              $sum: {
                $ifNull: ["$paidAmount", 0],
              },
            },

            outstanding: {
              $sum: {
                $ifNull: ["$balanceDue", 0],
              },
            },

            outstandingCount: {
              $sum: {
                $cond: [
                  {
                    $gt: ["$balanceDue", 0],
                  },
                  1,
                  0,
                ],
              },
            },
          },
        },
      ]),
    ]);

    const totals = summary[0] || {};

    const totalPages = Math.ceil(total / pageLimit);

    const pagination = {
      page: currentPage,
      limit: pageLimit,
      total,
      totalPages,
      hasMore: currentPage * pageLimit < total,
    };

    return res.status(200).json({
      success: true,
      message: "Invoices fetched successfully.",

      data: invoices,

      stats: {
        totalRevenue: totals.totalRevenue || 0,
        outstanding: totals.outstanding || 0,
        collected: totals.collected || 0,
        outstandingCount: totals.outstandingCount || 0,
      },

      pagination,
    });
  } catch (error) {
    console.error("getInvoices error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to get invoices.",
    });
  }
};

exports.getInvoiceById = async (req, res) => {
  try {
    const { invoiceId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice ID.",
      });
    }

    const [invoice, clinic] = await Promise.all([
      Invoice.findById(invoiceId)
        .populate("childId", "_id fullName email phone address profileImage fatherName fatherCnic age packageId discountedPrice")
        .populate("createdBy", "_id fullName role")
        .lean(),
      getClinicDetails(),
    ]);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found." });
    }
    return res.status(200).json({
      success: true,
      data: { ...invoice, clinic },
    });
  } catch (error) {
    console.error(
      "getInvoiceById error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to get invoice.",
      error: error.message,
    });
  }
};

exports.addInvoicePayment = async (req, res) => {
  try {
    const { invoiceId } = req.params;
    const {
      amount,
      paymentMethod = "Cash",
      reference = "",
      note = "",
    } = req.body;

    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice ID.",
      });
    }

    const paymentAmount = Number(amount);

    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid payment amount.",
      });
    }

    if (Math.round(paymentAmount * 100) !== paymentAmount * 100) {
      return res.status(400).json({
        success: false,
        message: "Amount can have at most two decimal places.",
      });
    }

    const validMethods = [
      "Cash",
      "Bank Transfer",
      "Card",
      "Online",
      "Cheque",
      "Other",
    ];

    if (!validMethods.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method.",
      });
    }

    const invoice = await Invoice.findById(invoiceId);

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found.",
      });
    }

    if (["Draft", "Cancelled"].includes(invoice.status)) {
      return res.status(400).json({
        success: false,
        message: "Payments are not allowed for this invoice.",
      });
    }

    const balanceDue = Math.round(
      (invoice.totalAmount - invoice.paidAmount) * 100,
    ) / 100;

    if (paymentAmount > balanceDue) {
      return res.status(400).json({
        success: false,
        message: `Payment cannot exceed PKR ${balanceDue}.`,
      });
    }

    invoice.payments.push({
      amount: paymentAmount,
      paymentMethod,
      reference,
      note,
      paidAt: new Date(),
      receivedBy: req.user._id || req.user.id,
    });

    invoice.paidAmount = Math.round(
      (invoice.paidAmount + paymentAmount) * 100,
    ) / 100;

    invoice.balanceDue = Math.round(
      Math.max(invoice.totalAmount - invoice.paidAmount, 0) * 100,
    ) / 100;

    invoice.status = invoice.balanceDue === 0
      ? "Paid"
      : invoice.paidAmount > 0
      ? "Partially Paid"
      : "Pending";

    await invoice.save();

    return res.status(200).json({
      success: true,
      message: "Payment updated successfully.",
      data: invoice,
    });
  } catch (error) {
    console.error("addInvoicePayment error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update payment.",
    });
  }
};

exports.getInvoiceChildren = async (req, res) => {
  try {
    const {
      search = "",
      page = 1,
      limit = 10,
    } = req.query;

    const currentPage = Math.max(
      Number(page) || 1,
      1,
    );

    const pageLimit = Math.min(
      Math.max(Number(limit) || 10, 1),
      20,
    );

    const query = {
      role: "Child",
    };

    const searchValue = search.trim();

    if (searchValue) {
      const escapedSearch = searchValue.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );

      const regex = new RegExp(
        escapedSearch,
        "i",
      );

      query.$or = [
        { fullName: regex },
        { email: regex },
        { phone: regex },
        { fatherName: regex },
        { fatherCnic: regex },
      ];
    }

    const skip = (currentPage - 1) * pageLimit;

    const [children, total] = await Promise.all([
      User.find(query)
        .select(
          "_id fullName email phone fatherName fatherCnic age profileImage packageId discountedPrice role",
        )
        .populate({
          path: "packageId",
          select: "_id name title price type",
        })
        .sort({
          fullName: 1,
          _id: 1,
        })
        .skip(skip)
        .limit(pageLimit)
        .lean(),

      User.countDocuments(query),
    ]);

    const totalPages = Math.ceil(total / pageLimit);

    return res.status(200).json({
      success: true,
      data: children.map((child) => ({
        _id: child._id,
        id: child._id,
        fullName: child.fullName || "",
        email: child.email || "",
        phone: child.phone || "",
        profileImage: child.profileImage || "",
        age: child.age ?? null,
        fatherName: child.fatherName || "",
        fatherCnic: child.fatherCnic || "",
        package: child.packageId || null,
        discountedPrice: child.discountedPrice ?? null,
      })),

      pagination: {
        page: currentPage,
        limit: pageLimit,
        total,
        totalPages,
        hasMore: currentPage < totalPages,
      },
    });
  } catch (error) {
    console.error(
      "getInvoiceChildren error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to get children.",
      error: error.message,
    });
  }
};

exports.updateInvoiceStatus = async (req, res) => {
  let dbSession;
  try {
    const { invoiceId } = req.params;
    const { status, cancellationReason = "" } = req.body;
    const cleanReason = String(cancellationReason || "").trim();

    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      return res.status(400).json({ success: false, message: "Invalid invoice ID." });
    }

    if (!["Pending", "Cancelled"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be Pending or Cancelled.",
      });
    }
    if (status === "Cancelled" && cleanReason.length < 3) {
      return res.status(400).json({
        success: false,
        message: "Please provide a reason for cancelling this invoice.",
      });
    }

    let updatedInvoice = null;
    dbSession = await mongoose.startSession();

    await dbSession.withTransaction(async () => {
      const existing = await Invoice.findById(invoiceId).session(dbSession);
      if (!existing) throw new Error("INVOICE_NOT_FOUND");

      // Case A: Draft -> Pending (activate draft & restore packageId if monthly)
      if (status === "Pending") {
        if (existing.status !== "Draft") {
          throw new Error(`CANNOT_ACTIVATE:${existing.status}`);
        }
        existing.status = "Pending";
        await existing.save({ session: dbSession });
        updatedInvoice = existing;

        if (isMonthlyInvoice(existing)) {
          const targetMonth = resolveInvoiceMonth(existing.billingMonth, existing.invoiceDate);
          let pkgId = existing.items?.find((i) => i.packageId)?.packageId || null;
          if (!pkgId) {
            const childDoc = await User.findById(existing.childId)
              .select("packageId")
              .session(dbSession)
              .lean();
            pkgId = childDoc?.packageId || null;
          }
          if (pkgId) {
            await restorePackageOnMonthlySessions({
              childId: existing.childId,
              billingMonth: targetMonth,
              packageId: pkgId,
              session: dbSession,
            });
          }
        }
        return;
      }

      // Case B: Requirement 1 -> Cancel ONLY if payment has NOT been updated
      if (existing.status === "Cancelled") {
        throw new Error("ALREADY_CANCELLED");
      }

      const hasPayment =
        Number(existing.paidAmount || 0) > 0 ||
        (Array.isArray(existing.payments) && existing.payments.length > 0) ||
        ["Paid", "Partially Paid"].includes(existing.status);

      if (hasPayment) {
        throw new Error("PAYMENT_ALREADY_UPDATED");
      }

      const monthly = isMonthlyInvoice(existing);
      const targetMonth = monthly
        ? resolveInvoiceMonth(existing.billingMonth, existing.invoiceDate)
        : null;
      existing.status = "Cancelled";
      existing.cancellationReason = cleanReason;
      existing.cancelledAt = new Date();
      existing.cancelledBy = req.user?._id || req.user?.id || null;
      if (existing.appointmentId) {
        existing.cancelledAppointmentId = existing.appointmentId;
        existing.appointmentId = null;
      }
      if (monthly) {
        existing.cancelledBillingMonth = targetMonth;
        existing.billingMonth = null;
      }
      await existing.save({ session: dbSession });
      updatedInvoice = existing;
      const hasLinkedPackage = (existing.items || []).some((it) => Boolean(it.packageId));
      // Remove packageId ONLY on that child's per-month sessions in that month (multi-child safe)
      if (monthly && targetMonth && hasLinkedPackage) {
        const [year, month] = targetMonth.split("-").map(Number);
        const childObjId = new mongoose.Types.ObjectId(existing.childId);

        await Promise.all([
          Scheduling.updateMany(
            {
              year,
              month,
              appointments: {
                $elemMatch: {
                  "children.childId": childObjId,
                },
              },
            },
            {
              $set: { "appointments.$[ap].children.$[ch].packageId": null },
            },
            {
              arrayFilters: [
                {
                  "ap.children.childId": childObjId,
                },
                {
                  "ch.childId": childObjId,
                  "ch.packageId": { $ne: null },
                },
              ],
              session: dbSession,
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
                  packageId: { $ne: null },
                },
              },
            },
            {
              $set: { "appointments.$[ap].packageId": null },
            },
            {
              arrayFilters: [
                {
                  "ap.feeType": "per-month",
                  "ap.children.childId": childObjId,
                  "ap.children.1": { $exists: false },
                  "ap.packageId": { $ne: null },
                },
              ],
              session: dbSession,
            }
          ),
        ]);
      }
    });

    return res.status(200).json({
      success: true,
      message:
        status === "Cancelled"
          ? "Invoice cancelled successfully."
          : "Invoice status updated successfully.",
      data: updatedInvoice,
    });
  } catch (error) {
    console.error("updateInvoiceStatus error:", error);

    if (error.message === "INVOICE_NOT_FOUND") {
      return res.status(404).json({ success: false, message: "Invoice not found." });
    }
    if (error.message === "ALREADY_CANCELLED") {
      return res.status(409).json({ success: false, message: "Invoice is already cancelled." });
    }
    if (error.message === "PAYMENT_ALREADY_UPDATED") {
      return res.status(409).json({
        success: false,
        message: "Cannot cancel an invoice after payment has been recorded.",
      });
    }
    if (error.message?.startsWith("CANNOT_ACTIVATE:")) {
      const st = error.message.split(":")[1];
      return res.status(409).json({
        success: false,
        message: `Cannot update invoice with status ${st}. Only Draft invoices can be activated.`,
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update invoice status.",
    });
  } finally {
    if (dbSession) await dbSession.endSession();
  }
};

exports.getInvoiceDashboardSummary = async (req, res) => {
  try {
    const now = new Date();

    const today = new Date(now);
    today.setHours(0, 0, 0, 0);

    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 7);

    const fiscalYearStart = new Date(now.getFullYear(), 0, 1);
    const fiscalYearEnd = new Date(now.getFullYear() + 1, 0, 1);

    const activeStatuses = [
      "Pending",
      "Partially Paid",
      "Overdue",
    ];

    const [
      overdueResult,
      unpaidResult,
      revenueFromPayments,
      totalBilledResult,
      collectedResult,
      cancelledResult,
    ] = await Promise.all([
      Invoice.aggregate([
        {
          $match: {
            status: { $in: activeStatuses },
            dueDate: { $lt: today },
            balanceDue: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$balanceDue" },
            children: { $addToSet: "$childId" },
            invoiceCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            totalAmount: 1,
            invoiceCount: 1,
            childrenCount: { $size: "$children" },
          },
        },
      ]),
      Invoice.aggregate([
        {
          $match: {
            status: { $nin: ["Draft", "Cancelled", "Paid"] },
            balanceDue: { $gt: 0 },
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$balanceDue" },
            children: { $addToSet: "$childId" },
            invoiceCount: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            totalAmount: 1,
            invoiceCount: 1,
            childrenCount: { $size: "$children" },
          },
        },
      ]),
      Invoice.aggregate([
        {
          $match: {
            status: { $nin: ["Draft", "Cancelled"] },
          },
        },
        { $unwind: "$payments" },
        {
          $match: {
            "payments.paidAt": {
              $gte: fiscalYearStart,
              $lt: fiscalYearEnd,
            },
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$payments.amount" },
            paymentCount: { $sum: 1 },
          },
        },
      ]),
      Invoice.aggregate([
        { $match: { status: { $ne: "Draft" } } },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$totalAmount" },
            invoiceCount: { $sum: 1 },
          },
        },
      ]),
      Invoice.aggregate([
        { $match: { status: { $nin: ["Draft", "Cancelled"] } } },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$paidAmount" },
            paidCount: {
              $sum: { $cond: [{ $eq: ["$status", "Paid"] }, 1, 0] },
            },
            partialCount: {
              $sum: { $cond: [{ $eq: ["$status", "Partially Paid"] }, 1, 0] },
            },
          },
        },
      ]),
      Invoice.aggregate([
        { $match: { status: "Cancelled" } },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$totalAmount" },
            invoiceCount: { $sum: 1 },
          },
        },
      ]),
    ]);

    const overdue = overdueResult[0] || {};
    const unpaid = unpaidResult[0] || {};
    const revenue = revenueFromPayments[0] || {};
    const totalBilled = totalBilledResult[0] || {};
    const collected = collectedResult[0] || {};
    const cancelled = cancelledResult[0] || {};

    const responseData = {
      overdueFees: {
        amount: overdue.totalAmount || 0,
        childrenCount: overdue.childrenCount || 0,
        invoiceCount: overdue.invoiceCount || 0,
      },

      unpaidFees: {
        amount: unpaid.totalAmount || 0,
        childrenCount: unpaid.childrenCount || 0,
        invoiceCount: unpaid.invoiceCount || 0,
      },

      totalRevenue: {
        amount: revenue.totalAmount || 0,
        paymentCount: revenue.paymentCount || 0,
        invoiceCount: collected.paidCount || 0,
        fiscalYear: now.getFullYear(),
      },

      totalBilled: {
        amount: totalBilled.totalAmount || 0,
        invoiceCount: totalBilled.invoiceCount || 0,
      },

      collectedFees: {
        amount: collected.totalAmount || 0,
        invoiceCount: collected.paidCount || 0,
        partialCount: collected.partialCount || 0,
      },

      cancelledFees: {
        amount: cancelled.totalAmount || 0,
        invoiceCount: cancelled.invoiceCount || 0,
      },
    };

    return res.status(200).json({
      success: true,
      message: "Invoice dashboard summary fetched successfully.",
      data: responseData,
    });
  } catch (error) {
    console.error("ERROR MESSAGE:", error.message);
    console.error("ERROR STACK:", error.stack);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch invoice dashboard summary.",
    });
  }
};

const ALLOWED_STATUSES = [
  "Pending",
  "Partially Paid",
  "Paid",
  "Overdue",
];

const getToday = () => {
  const now = new Date();

  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
    ),
  );
};

const syncOverdueInvoices = async (childId) => {
  await Invoice.updateMany(
    {
      childId,
      status: {
        $in: ["Pending", "Partially Paid"],
      },
      dueDate: {
        $lt: getToday(),
      },
      balanceDue: {
        $gt: 0,
      },
    },
    {
      $set: {
        status: "Overdue",
      },
    },
  );
};

exports.getChildInvoices = async (req, res) => {
  try {
    const childId = req.user?._id || req.user?.id;
    
    if (!childId || !mongoose.Types.ObjectId.isValid(childId)) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized child.",
      });
    }

    const page = Math.max(
      parseInt(req.query.page, 10) || 1,
      1,
    );

    const limit = Math.min(
      Math.max(parseInt(req.query.limit, 10) || 5, 1),
      50,
    );

    const status = String(
      req.query.status || "All Statuses",
    );

    const search = String(
      req.query.search || "",
    ).trim();

    if (
      status !== "All Statuses"
      && !ALLOWED_STATUSES.includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice status.",
      });
    }
    
    const childObjectId = new mongoose.Types.ObjectId(
      childId,
    );

    await syncOverdueInvoices(childObjectId);
    await Invoice.updateMany(
      {
        childId: childObjectId,
        isSeen: false,
      },
      {
        $set: {
          isSeen: true,
        },
      },
    );
    const query = {
      childId: childObjectId,
      status: {
        $in: ALLOWED_STATUSES,
      },
    };

    if (status !== "All Statuses") {
      query.status = status;
    }

    if (search) {
      const escapedSearch = search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      );

      query.invoiceNumber = {
        $regex: escapedSearch,
        $options: "i",
      };
    }

    const skip = (page - 1) * limit;

    const [invoices, total, summary] = await Promise.all([
      Invoice.find(query)
        .select(
          [
            "invoiceNumber",
            "invoiceDate",
            "dueDate",
            "status",
            "totalAmount",
            "paidAmount",
            "balanceDue",
            "items",
            "createdAt",
          ].join(" "),
        )
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .skip(skip)
        .limit(limit)
        .lean(),

      Invoice.countDocuments(query),

      Invoice.aggregate([
        {
          $match: {
            childId: childObjectId,
            status: {
              $in: ALLOWED_STATUSES,
            },
          },
        },
        {
          $group: {
            _id: null,

            totalBilled: {
              $sum: {
                $ifNull: ["$totalAmount", 0],
              },
            },

            totalPaid: {
              $sum: {
                $ifNull: ["$paidAmount", 0],
              },
            },

            totalDue: {
              $sum: {
                $ifNull: ["$balanceDue", 0],
              },
            },

            totalInvoices: {
              $sum: 1,
            },
          },
        },
      ]),
    ]);

    const stats = summary[0] || {};

    const totalPages = Math.ceil(total / limit);

    return res.status(200).json({
      success: true,
      message: "Child invoices fetched successfully.",

      data: invoices,

      stats: {
        totalBilled: stats.totalBilled || 0,
        totalPaid: stats.totalPaid || 0,
        totalDue: stats.totalDue || 0,
        totalInvoices: stats.totalInvoices || 0,
      },

      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasMore: page * limit < total,
      },
    });
  } catch (error) {
    console.error("getMyInvoices error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch child invoices.",
    });
  }
};

exports.getMyInvoiceById = async (req, res) => {
  try {
    const childId = req.user?._id || req.user?.id;
    const { invoiceId } = req.params;

    if (!childId || !mongoose.Types.ObjectId.isValid(childId)) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized child.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(invoiceId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid invoice ID.",
      });
    }

    const childObjectId = new mongoose.Types.ObjectId(
      childId,
    );

    await syncOverdueInvoices(childObjectId);

    const [invoice, clinic] = await Promise.all([
      Invoice.findOne({
        _id: invoiceId,
        childId: childObjectId,
        status: {
          $in: ALLOWED_STATUSES,
        },
      })
      .populate(
        "childId",
        "fullName email phone profileImage",
      )
      .populate(
        "parentId",
        "fullName email phone",
      )
      .lean(),
      getClinicDetails(),
    ]);
    

    if (!invoice) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found or access denied.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Invoice details fetched successfully.",
      data: { ...invoice, clinic },
    });
  } catch (error) {
    console.error("getMyInvoiceById error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch invoice details.",
    });
  }
};
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

exports.getFeeDetails = async (req, res) => {
  try {
    const type = String(req.query.type || "");
    if (!["overdue", "unpaid", "revenue"].includes(type)) {
      return res.status(400).json({ success: false, message: "Invalid type." });
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 50);
    const skip = (page - 1) * limit;
    const search = String(req.query.search || "").trim();
    const regex = search ? new RegExp(escapeRegex(search), "i") : null;

    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);

    if (type === "revenue") {
      const year = parseInt(req.query.year, 10) || now.getFullYear();
      const fyStart = new Date(year, 0, 1);
      const fyEnd = new Date(year + 1, 0, 1);

      const base = [
        { $match: { status: { $nin: ["Draft", "Cancelled"] } } },
        { $unwind: "$payments" },
        { $match: { "payments.paidAt": { $gte: fyStart, $lt: fyEnd } } },
        {
          $lookup: {
            from: User.collection.name,
            localField: "childId",
            foreignField: "_id",
            as: "child",
          },
        },
        {
          $addFields: {
            childName: { $ifNull: [{ $arrayElemAt: ["$child.fullName", 0] }, "Unknown Child"] },
          },
        },
        ...(regex
          ? [{ $match: { $or: [{ invoiceNumber: regex }, { childName: regex }] } }]
          : []),
      ];

      const [rows, totalRows, yearRows] = await Promise.all([
        Invoice.aggregate([
          ...base,
          { $sort: { "payments.paidAt": -1, _id: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              invoiceId: "$_id",
              invoiceNumber: 1,
              childName: 1,
              amount: "$payments.amount",
              paymentMethod: "$payments.paymentMethod",
              note: "$payments.note",
              paidAt: "$payments.paidAt",
            },
          },
        ]),
        Invoice.aggregate([
          ...base,
          { $group: { _id: null, amount: { $sum: "$payments.amount" }, count: { $sum: 1 } } },
        ]),
        Invoice.aggregate([
          { $match: { status: { $nin: ["Draft", "Cancelled"] } } },
          { $unwind: "$payments" },
          { $group: { _id: { $year: "$payments.paidAt" } } },
        ]),
      ]);

      const years = [...new Set([now.getFullYear(), ...yearRows.map((y) => y._id).filter(Boolean)])]
        .sort((a, b) => b - a);

      const total = totalRows[0]?.count || 0;
      return res.json({
        success: true,
        data: rows.map((r, i) => ({ ...r, _id: `${r.invoiceId}-${skip + i}` })),
        summary: { amount: totalRows[0]?.amount || 0, count: total, fiscalYear: year, years },
        pagination: { page, limit, total, hasMore: page * limit < total },
      });
    }

    const filter = type === "overdue"
      ? {
        status: { $in: ["Pending", "Partially Paid", "Overdue"] },
        dueDate: { $lt: today },
        balanceDue: { $gt: 0 },
      }
      : {
        status: { $nin: ["Draft", "Cancelled", "Paid"] },
        balanceDue: { $gt: 0 },
      };

    if (regex) {
      const childIds = await User.find({ role: "Child", fullName: regex }).distinct("_id");
      filter.$or = [{ invoiceNumber: regex }, { childId: { $in: childIds } }];
    }

    const [invoices, total, sumRows] = await Promise.all([
      Invoice.find(filter)
        .populate("childId", "_id fullName")
        .populate("parentId", "_id fullName")
        .sort({ dueDate: 1, _id: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Invoice.countDocuments(filter),
      Invoice.aggregate([
        { $match: filter },
        { $group: { _id: null, amount: { $sum: "$balanceDue" }, children: { $addToSet: "$childId" } } },
      ]),
    ]);

    const data = invoices.map((inv) => {
      const due = inv.dueDate ? new Date(inv.dueDate) : null;
      const daysOverdue = due && due < today ? Math.floor((today - due) / 86400000) : 0;
      return {
        _id: inv._id,
        childId: inv.childId?._id || null,
        invoiceNumber: inv.invoiceNumber,
        childName: inv.childId?.fullName || "Unknown Child",
        parentName: inv.parentId?.fullName || "",
        dueDate: inv.dueDate,
        status: inv.status,
        totalAmount: inv.totalAmount,
        paidAmount: inv.paidAmount,
        balanceDue: inv.balanceDue,
        daysOverdue,
      };
    });

    return res.json({
      success: true,
      data,
      summary: {
        amount: sumRows[0]?.amount || 0,
        count: total,
        childrenCount: sumRows[0]?.children?.length || 0,
      },
      pagination: { page, limit, total, hasMore: page * limit < total },
    });
  } catch (error) {
    console.error("getFeeDetails error:", error);
    return res.status(500).json({ success: false, message: "Failed to load fee details." });
  }
};