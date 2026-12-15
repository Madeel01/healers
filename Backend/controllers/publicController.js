const { default: mongoose } = require("mongoose");
const TherapistAssignment = require("../models/TherapistAssignment");
const User = require("../models/User");
const Service = require("../models/Service");
const TherapistAvailability = require("../models/TherapistAvailability");
const Scheduling = require("../models/Scheduling");
const LeaveRequest = require("../models/LeaveRequest");
const SystemSetting = require("../models/SystemSetting");
const bcrypt = require("bcryptjs");
const { calcAge } = require("../utils/childDocuments");


const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SESSION_TIMES = [30, 45, 60, 90, 120];
const DAY_MS = 86400000;
const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WORKING_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const JS_DAY_TO_NAME = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SLOT_STEP = 15;
const INACTIVE_TYPES = ["cancel", "postponed"];
const LEAVE_MSG = "Therapist is on leave on this day.";
const RANGE_DAYS = { week: 7, month: 30 };

const pad = (n) => String(n).padStart(2, "0");

const toMin = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const minutesToTime = (minutes) =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

const dateKeyOf = (d) => new Date(d).toISOString().slice(0, 10);
const utcMidnight = (key) => new Date(`${key}T00:00:00Z`);
const addDays = (key, n) =>
  new Date(Date.parse(`${key}T00:00:00Z`) + n * DAY_MS)
    .toISOString()
    .slice(0, 10);

const isValidDate = (s) =>
  typeof s === "string" &&
  DATE_REGEX.test(s) &&
  !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());

const weekdayOf = (s) => JS_DAY_TO_NAME[new Date(`${s}T00:00:00Z`).getUTCDay()];

const todayKey = (tz = "Asia/Karachi") =>
  new Date().toLocaleDateString("en-CA", { timeZone: tz });

const clockMinutes = (tz) => {
  const hhmm = new Date().toLocaleTimeString("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return toMin(hhmm);
};

let settingsCache = { at: 0, value: null };
const loadScheduleSettings = async () => {
  if (settingsCache.value && Date.now() - settingsCache.at < 60 * 1000) {
    return settingsCache.value;
  }
  const s = await SystemSetting.findOne().lean();
  const value = {
    tz: s?.timezone || "Asia/Karachi",
    clinicStart: s?.clinicStartTime ? toMin(s.clinicStartTime) : null,
    clinicEnd: s?.clinicEndTime ? toMin(s.clinicEndTime) : null,
    workingDays: s?.workingDays?.length ? s.workingDays : WORKING_DAYS,
  };
  settingsCache = { at: Date.now(), value };
  return value;
};

const insideClinic = (a, b, st) =>
  st.clinicStart == null || (a >= st.clinicStart && b <= st.clinicEnd);

const loadTherapistLeaves = async (therapistId, from, to) => {
  const docs = await LeaveRequest.find({
    applicantId: therapistId,
    status: "approved",
    startDate: { $lt: utcMidnight(addDays(to, 1)) },
    endDate: { $gte: utcMidnight(from) },
  })
    .select("startDate endDate")
    .lean();

  return docs.map((d) => ({
    from: dateKeyOf(d.startDate),
    to: dateKeyOf(d.endDate),
  }));
};
const onLeave = (leaves, date) =>
  leaves.some((l) => l.from <= date && date <= l.to);

const computeFreeSlots = async ({
  therapistId,
  childIds = [],
  date,
  minutes,
  minDate = null,
  maxDate = null,
  step = SLOT_STEP,
  includeBooked = false,
}) => {
  const st = await loadScheduleSettings();
  const today = todayKey(st.tz);

  if (!isValidDate(date)) return { error: "A valid date is required." };
  if (date < today) return { error: "Date cannot be in the past." };
  if ((minDate && date < minDate) || (maxDate && date > maxDate)) {
    return { error: "Date must be within the batch period." };
  }

  const day = weekdayOf(date);
  if (!st.workingDays.includes(day)) {
    return { slots: [], reason: `${day} is not a clinic working day.` };
  }
  const leaves = await loadTherapistLeaves(therapistId, date, date);
  if (onLeave(leaves, date)) {
    return { slots: [], onLeave: true, reason: LEAVE_MSG };
  }

  const children = childIds.map(String);
  const childObjIds = children.map((id) => new mongoose.Types.ObjectId(id));
  const therapistObjId = new mongoose.Types.ObjectId(therapistId);
  const dayStart = utcMidnight(date);
  const [year, month] = date.split("-").map(Number);

  const [rules, rows, assignments] = await Promise.all([
    TherapistAvailability.find({ therapistId, isActive: true }).lean(),
    Scheduling.aggregate([
      {
        $match: {
          $or: [
            { therapistId: therapistObjId, year, month },
            ...(childObjIds.length
              ? [
                  {
                    appointments: {
                      $elemMatch: {
                        date: dayStart,
                        "children.childId": { $in: childObjIds },
                      },
                    },
                  },
                ]
              : []),
          ],
        },
      },
      {
        $project: {
          therapistId: 1,
          appointments: {
            $filter: {
              input: "$appointments",
              as: "a",
              cond: { $eq: ["$$a.date", dayStart] },
            },
          },
        },
      },
      { $unwind: "$appointments" },
      {
        $project: {
          _id: 0,
          mine: { $eq: ["$therapistId", therapistObjId] },
          type: "$appointments.type",
          sessionType: "$appointments.sessionType",
          startTime: "$appointments.startTime",
          endTime: "$appointments.endTime",
          childIds: "$appointments.children.childId",
        },
      },
    ]),
    TherapistAssignment.find({ therapistId }).select("specialty").lean(),
  ]);

  const serviceIds = assignments
    .map((a) => String(a.specialty || ""))
    .filter((id) => mongoose.isValidObjectId(id));
  const allowMulti = serviceIds.length
    ? Boolean(
        await Service.exists({
          _id: { $in: serviceIds },
          isActive: true,
          allowMultipleChildren: true,
        })
      )
    : false;

  const therapistBusy = [];
  const childBusy = [];
  for (const ap of rows) {
    if (INACTIVE_TYPES.includes(ap.sessionType)) continue;
    const item = { a: toMin(ap.startTime), b: toMin(ap.endTime), type: ap.type };
    const hasChild = (ap.childIds || []).some((c) => children.includes(String(c)));
    if (ap.mine) therapistBusy.push(item);
    if (hasChild) childBusy.push(item);
  }

  let nowMin = -1;
  if (date === today) nowMin = clockMinutes(st.tz);

  const slots = [];
  const seen = new Set();

  for (const r of rules) {
    let windows;
    if (r.type === "custom") {
      if (r.date !== date) continue;
      windows = [r];
    } else {
      if ((r.effectiveFrom && date < r.effectiveFrom) || (r.effectiveTo && date > r.effectiveTo)) {
        continue;
      }
      windows = (r.slots || []).filter((s) => s.day === day);
    }

    for (const w of windows) {
      for (let a = toMin(w.startTime); a + minutes <= toMin(w.endTime); a += step) {
        const b = a + minutes;
        if (seen.has(a)) continue;
        if (a <= nowMin) continue;
        if (!insideClinic(a, b, st)) continue;

        const childClashes = childBusy.some((x) => x.a < b && a < x.b);
        const therapistClashes = therapistBusy.some((x) => {
          if (!(x.a < b && a < x.b)) return false;
          if (allowMulti && x.type !== "batch" && x.a === a && x.b === b) return false;
          return true;
        });
        const isBusy = childClashes || therapistClashes;
        if (isBusy && !includeBooked) continue;

        seen.add(a);
        slots.push({
          startTime: minutesToTime(a),
          endTime: minutesToTime(b),
          ...(includeBooked && { booked: isBusy }),
        });
      }
    }
  }

  slots.sort((x, y) => x.startTime.localeCompare(y.startTime));

  return {
    slots,
    reason: !slots.length
      ? "No free time on this date. Try another day."
      : includeBooked && slots.every((s) => s.booked)
        ? "All times on this date are booked."
        : "",
  };
};
const normalizeName = (name) => name?.trim().replace(/\s+/g, " ").toLowerCase();
const normalizeCnic = (v = "") => {
  const d = String(v).replace(/\D/g, "");
  return d.length === 13
    ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`
    : null;
};



exports.getDoctorPublic = async (req, res) => {
  try {
    const { specialties } = req.body;

    if (
      !specialties ||
      (Array.isArray(specialties) && !specialties.length)
    ) {
      return res.status(400).json({
        success: false,
        message: "Specialties are required.",
      });
    }

    const specialtyList = (
      Array.isArray(specialties) ? specialties : [specialties]
    )
      .map((s) => String(s).trim())
      .filter(Boolean);

    if (!specialtyList.length || specialtyList.length > 20) {
      return res.status(400).json({
        success: false,
        message: "Invalid specialties.",
      });
    }

    const services = await Service.find({
      $or: specialtyList.map((s) => ({
        label: {
          $regex: `^${escapeRegex(s)}$`,
          $options: "i",
        },
      })),
    })
      .select("_id label")
      .lean();

    const serviceIds = services.map((s) => s._id);

    const assignments = serviceIds.length
      ? await TherapistAssignment.find({
          specialty: { $in: serviceIds },
        })
          .select("therapistId specialty")
          .lean()
      : [];

    const therapistIds = [
      ...new Set(assignments.map((a) => String(a.therapistId))),
    ];

    const therapists = therapistIds.length
      ? await User.find({
          _id: { $in: therapistIds },
          role: "Therapist",
          isActive: true,
        })
          .select("_id fullName")
          .lean()
      : [];

    const therapistMap = new Map(
      therapists.map((t) => [
        String(t._id),
        {
          therapistId: t._id,
          name: t.fullName,
        },
      ])
    );

    const serviceMap = new Map(
      services.map((s) => [s.label.toLowerCase(), s])
    );

    const result = specialtyList.map((specialtyName) => {
      const service = serviceMap.get(specialtyName.toLowerCase());

      if (!service) {
        return {
          specialtyId: null,
          specialty: specialtyName,
          doctors: [],
        };
      }

      const doctors = assignments
        .filter(
          (a) => String(a.specialty) === String(service._id)
        )
        .map((a) => therapistMap.get(String(a.therapistId)))
        .filter(Boolean);

      return {
        specialtyId: service._id,
        specialty: service.label,
        doctors: [
          ...new Map(
            doctors.map((doctor) => [
              String(doctor.therapistId),
              doctor,
            ])
          ).values(),
        ],
      };
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("getDoctorPublic:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch doctors.",
    });
  }
};

exports.getServicesPublic = async (req, res) => {
  try {
    const services = await Service.find().select("label").lean();

    return res.status(200).json({
      success: true,
      data: services,
    });
  } catch (error) {
    console.error("getServices:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch services.",
    });
  }
};

exports.getTherapistAvailableSlots = async (req, res) => {
  try {
    const { therapistId, date, range } = req.body;
    const childId = req.body.childId ?? null;
    const minutes = Number(req.body.sessionMinutes?? 60);

    if (!mongoose.isValidObjectId(therapistId)) {
      return res.status(400).json({ success: false, message: "Select a therapist." });
    }
    if (childId !== null && !mongoose.isValidObjectId(childId)) {
      return res.status(400).json({ success: false, message: "Invalid child." });
    }
    if (!SESSION_TIMES.includes(minutes)) {
      return res.status(400).json({
        success: false,
        message: "Session time must be 30, 45, 60, 90 or 120 minutes.",
      });
    }
    if (range !== undefined && !RANGE_DAYS[range]) {
      return res.status(400).json({
        success: false,
        message: 'range must be "week" or "month".',
      });
    }

    const therapist = await User.findOne({
      _id: therapistId,
      role: "Therapist",
      isActive: true,
    })
      .select("_id fullName")
      .lean();

    if (!therapist) {
      return res.status(404).json({ success: false, message: "Therapist not found." });
    }

    if (childId) {
      const child = await loadChild(childId);
      if (!child) {
        return res.status(404).json({ success: false, message: "Child not found." });
      }
    }

    const st = await loadScheduleSettings();
    const today = todayKey(st.tz);

    let dates;
    if (date) {
      if (!isValidDate(date)) {
        return res.status(400).json({ success: false, message: "A valid date is required." });
      }
      dates = [date];
    } else {
      const total = RANGE_DAYS[range || "week"];
      dates = Array.from({ length: total }, (_, i) => addDays(today, i));
    }

    const results = await Promise.all(
      dates.map(async (d) => ({
        date: d,
        r: await computeFreeSlots({
          therapistId,
          childIds: childId ? [childId] : [],
          date: d,
          minutes,
          step: minutes,
          includeBooked: false,
        }),
      })),
    );

    if (date) {
      const { r } = results[0];
      if (r.error) {
        return res.status(400).json({ success: false, message: r.error });
      }
      return res.status(200).json({
        success: true,
        data: {
          therapist: { therapistId: therapist._id, name: therapist.fullName },
          sessionMinutes: minutes,
          days: [{ date, weekday: weekdayOf(date), slots: r.slots, reason: r.reason, onLeave: !!r.onLeave }],
        },
      });
    }

    const days = results
      .filter(({ r }) => !r.error && r.slots?.length)
      .map(({ date: d, r }) => ({
        date: d,
        weekday: weekdayOf(d),
        slots: r.slots,
      }));

    return res.status(200).json({
      success: true,
      data: {
        therapist: { therapistId: therapist._id, name: therapist.fullName },
        sessionMinutes: minutes,
        from: dates[0],
        to: dates[dates.length - 1],
        days,
      },
    });
  } catch (error) {
    console.error("getTherapistAvailableSlots:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load available slots.",
    });
  }
};
exports.verifyUser = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required",
      });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    const user = await User.findOne({
      email: email.toLowerCase().trim(),
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "User verified successfully",
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
      },
    });

  } catch (error) {
    console.error("Verify User Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
exports.createUser = async (req, res) => {
  try {
    const {
      fullName, fatherName, fatherCnic, dateOfBirth, gender, diagnosis,
      email, phone, password, packageId, discountedPrice, isActive, documents, address,
    } = req.body;

    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!fullName?.trim() || !cleanEmail || !password || !fatherName || !fatherCnic) {
      return res.status(400).json({
        success: false,
        message: "fullName, email, fatherName, fatherCnic and password are required.",
      });
    }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address." });
    }
    let normalizedPhone = "";

    if (phone && phone.trim()) {
      const phoneTrimmed = phone.trim();
      const phoneRegex = /^(03\d{9}|\+923\d{9})$/;

      if (!phoneRegex.test(phoneTrimmed)) {
        return res.status(400).json({
          success: false,
          message: "Phone number must be in 03011234567 or +923011234567 format.",
        });
      }

      normalizedPhone = phoneTrimmed.startsWith("+92")
        ? "0" + phoneTrimmed.slice(3)
        : phoneTrimmed;
    }
    let dob = null;

    if (dateOfBirth) {
      dob = new Date(dateOfBirth);

      if (isNaN(dob.getTime()) || dob > new Date()) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid date of birth.",
        });
      }
    }

    const cnic = normalizeCnic(fatherCnic);
    if (!cnic) {
      return res.status(400).json({ success: false, message: "CNIC must be 13 digits." });
    }

    const [existParent, hashedPassword] = await Promise.all([
      User.findOne({ fatherCnic: cnic, role: "Child" }).select("fatherName").lean(),
      bcrypt.hash(password, 10),
    ]);

    if (existParent && normalizeName(existParent.fatherName) !== normalizeName(fatherName)) {
      return res.status(409).json({
        success: false,
        message: "This parent CNIC already exists with a different parent name.",
      });
    }

    const child = await User.create({
      fullName: fullName.trim(),
      fatherName,
      fatherCnic: cnic,
      dateOfBirth: dob,
      age: dob ? calcAge(dob) : null,
      email: cleanEmail,
      password: hashedPassword,
      role: "Child",
      agreeTerms: true,
      isActive: true,
    });
    const data = child.toObject();
    delete data.password;
    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; color: #333;">
          <h2 style="color: #2563eb;">Welcome to Healer!</h2>

          <p>Dear ${fullName},</p>

          <p>
            Your account has been successfully created.
            You can now use your registered credentials to access your account.
          </p>

          <div style="background: #f3f4f6; padding: 16px; border-radius: 8px;">
            <p><strong>Name:</strong> ${fullName}</p>
            <p><strong>Email:</strong> ${email}</p>
            <p><strong>Password:</strong> ${password}</p>
          </div>

          <p>If you need assistance, please contact our support team.</p>

          <p>Best regards,<br/>Healer Team</p>
        </div>
      `
    await sendEmail({
      to: child.email,
      subject: "Your Account Has Been Created - Healer",
      html: html,
    });
    return res.status(201).json({
      success: true,
      message: "Child created successfully.",
      data,
    });
  } catch (error) {
    console.error("Create Child Error:", error);

    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0];
      return res.status(409).json({
        success: false,
        message: `A user with this ${field} already exists.`,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Failed to create child.",
      error: error.message,
    });
  }
};