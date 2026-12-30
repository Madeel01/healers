const { default: mongoose } = require("mongoose");
const TherapistAssignment = require("../models/TherapistAssignment");
const User = require("../models/User");
const Service = require("../models/Service");
const TherapistAvailability = require("../models/TherapistAvailability");
const Scheduling = require("../models/Scheduling");
const LeaveRequest = require("../models/LeaveRequest");
const SystemSetting = require("../models/SystemSetting");
const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { calcAge } = require("../utils/childDocuments");
const sendEmail = require("../utils/sendEmail");
const { sendNotifications } = require("../utils/notificationService");
const { buildWebsiteBookingEmail } = require("../utils/emailTemplates");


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

/* ============================================================================
   PUBLIC PORTAL CONSULTATION CAPTCHA, SLOTS & BOOKING CONTROLLERS
   Future-proof: accepts single date/session OR arrays of dates/sessions
   ============================================================================ */

const CAPTCHA_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CAPTCHA_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const usedCaptchaNonces = new Map(); // nonce -> expMs

const getCaptchaSecret = () =>
  process.env.CAPTCHA_SECRET || process.env.JWT_SECRET || "healers-portal-captcha-v1";

const pruneUsedCaptchas = () => {
  const now = Date.now();
  for (const [nonce, exp] of usedCaptchaNonces.entries()) {
    if (exp <= now) usedCaptchaNonces.delete(nonce);
  }
};

const signCaptchaPayload = (payloadB64) =>
  crypto
    .createHmac("sha256", getCaptchaSecret())
    .update(payloadB64)
    .digest("base64url");

const hashCaptchaAnswer = (answer, nonce) =>
  crypto
    .createHmac("sha256", getCaptchaSecret())
    .update(`${nonce}:${String(answer || "").trim().toUpperCase()}`)
    .digest("hex");

const buildCaptchaSvgDataUri = (code) => {
  const width = 180;
  const height = 54;
  const palette = ["#005086", "#006B58", "#1E3A8A", "#0F766E", "#0369A1"];
  const noiseLines = Array.from({ length: 5 }, (_, idx) => {
    const x1 = crypto.randomInt(0, 40);
    const y1 = crypto.randomInt(6, height - 6);
    const x2 = crypto.randomInt(width - 40, width);
    const y2 = crypto.randomInt(6, height - 6);
    const col = idx % 2 === 0 ? "#93C5FD" : "#99F6E4";
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="1.5" opacity="0.7" />`;
  }).join("");

  const noiseDots = Array.from({ length: 18 }, () => {
    const cx = crypto.randomInt(6, width - 6);
    const cy = crypto.randomInt(6, height - 6);
    return `<circle cx="${cx}" cy="${cy}" r="1.4" fill="#64748B" opacity="0.35" />`;
  }).join("");

  const letters = code
    .split("")
    .map((ch, i) => {
      const x = 22 + i * 31 + crypto.randomInt(-3, 4);
      const y = 36 + crypto.randomInt(-4, 5);
      const rot = crypto.randomInt(-16, 17);
      const col = palette[crypto.randomInt(0, palette.length)];
      return `<text x="${x}" y="${y}" fill="${col}" font-family="Verdana, Arial, sans-serif" font-size="26" font-weight="700" transform="rotate(${rot} ${x} ${y})">${ch}</text>`;
    })
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" rx="10" fill="#F0F7FC"/>
    ${noiseLines}
    ${noiseDots}
    ${letters}
  </svg>`;

  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
};

const verifyCaptchaChallenge = (captchaToken, captchaAnswer) => {
  pruneUsedCaptchas();

  const token = String(captchaToken || "").trim();
  const answer = String(captchaAnswer || "").trim().toUpperCase();

  if (!token || !answer) {
    return { ok: false, message: "Please enter the security verification (CAPTCHA) code." };
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return { ok: false, message: "Invalid security verification token. Please refresh CAPTCHA." };
  }

  const [payloadB64, sig] = parts;
  const expectedSig = signCaptchaPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, message: "Invalid security verification token. Please refresh CAPTCHA." };
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
  } catch {
    return { ok: false, message: "Invalid security verification token. Please refresh CAPTCHA." };
  }

  if (!payload?.nonce || !payload?.exp || !payload?.hash) {
    return { ok: false, message: "Invalid security verification token. Please refresh CAPTCHA." };
  }
  if (Date.now() > Number(payload.exp)) {
    return { ok: false, message: "Security code expired. Please refresh and enter the new code." };
  }
  if (usedCaptchaNonces.has(payload.nonce)) {
    return { ok: false, message: "Security code already used. Please refresh and enter the new code." };
  }

  const actualHash = hashCaptchaAnswer(answer, payload.nonce);
  const aBuf = Buffer.from(actualHash, "hex");
  const bBuf = Buffer.from(String(payload.hash), "hex");
  if (aBuf.length !== bBuf.length || !crypto.timingSafeEqual(aBuf, bBuf)) {
    return { ok: false, message: "Incorrect security verification code. Please try again." };
  }

  return { ok: true, nonce: payload.nonce, exp: Number(payload.exp) };
};

exports.getConsultationCaptcha = async (req, res) => {
  try {
    pruneUsedCaptchas();
    let code = "";
    for (let i = 0; i < 5; i += 1) {
      code += CAPTCHA_CHARS[crypto.randomInt(0, CAPTCHA_CHARS.length)];
    }

    const nonce = crypto.randomBytes(12).toString("hex");
    const exp = Date.now() + CAPTCHA_TTL_MS;
    const hash = hashCaptchaAnswer(code, nonce);
    const payloadB64 = Buffer.from(JSON.stringify({ nonce, exp, hash })).toString("base64url");
    const sig = signCaptchaPayload(payloadB64);
    const captchaToken = `${payloadB64}.${sig}`;

    return res.status(200).json({
      success: true,
      data: {
        captchaToken,
        image: buildCaptchaSvgDataUri(code),
        expiresInSeconds: Math.floor(CAPTCHA_TTL_MS / 1000),
      },
    });
  } catch (error) {
    console.error("getConsultationCaptcha error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to generate security verification code.",
    });
  }
};

const formatTo12HourLabel = (hhmm = "") => {
  const [hStr, mStr] = String(hhmm).split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad(h12)}:${pad(m)} ${suffix}`;
};

const formatDateReadable = (dateKeyStr = "") => {
  if (!isValidDate(dateKeyStr)) return dateKeyStr;
  return new Date(`${dateKeyStr}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const generateTempPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.randomBytes(8);
  let out = "Hl";
  for (let i = 0; i < bytes.length; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
};

const resolveConsultationTherapist = async ({
  therapistId = null,
  specialty = "General Consultation",
} = {}) => {
  // 1) Explicit therapistId override (for future multi-therapist selection)
  if (therapistId && mongoose.isValidObjectId(therapistId)) {
    const user = await User.findOne({
      _id: therapistId,
      role: "Therapist",
      isActive: true,
    })
      .select("_id fullName email")
      .lean();
    if (user) {
      const assignment = await TherapistAssignment.findOne({ therapistId: user._id })
        .select("_id therapistId specialty sessionFees")
        .lean();
      return { therapist: user, assignment, specialtyLabel: specialty || "General Consultation" };
    }
  }

  // 2) Always prioritize Dr. Ishrat Khan (created with "General Therapy" / "General Consultation" specialty)
  const ishrat = await User.findOne({
    role: "Therapist",
    isActive: true,
    fullName: { $regex: /ishrat\s+khan/i },
  })
    .select("_id fullName email")
    .lean();

  const targetSpecialty = String(specialty || "General Consultation").trim();
  const generalService = await Service.findOne({
    label: { $regex: /^general\s*(therapy|consultation)$/i },
    isActive: true,
  })
    .select("_id label")
    .lean();

  if (ishrat) {
    let assignment = null;
    if (generalService) {
      assignment = await TherapistAssignment.findOne({
        therapistId: ishrat._id,
        specialty: String(generalService._id),
      })
        .select("_id therapistId specialty sessionFees")
        .lean();
    }
    if (!assignment) {
      assignment = await TherapistAssignment.findOne({ therapistId: ishrat._id })
        .select("_id therapistId specialty sessionFees")
        .lean();
    }
    return {
      therapist: ishrat,
      assignment,
      specialtyLabel: "General Consultation",
    };
  }

  // 3) Fallback: any active therapist assigned to "General Therapy" or requested specialty
  const fallbackService =
    generalService ||
    (await Service.findOne({
      label: { $regex: `^${escapeRegex(targetSpecialty)}$`, $options: "i" },
      isActive: true,
    })
      .select("_id label")
      .lean());

  if (fallbackService) {
    const assignments = await TherapistAssignment.find({
      specialty: String(fallbackService._id),
    })
      .select("_id therapistId specialty sessionFees")
      .lean();
    const tids = assignments.map((a) => a.therapistId);
    if (tids.length) {
      const therapist = await User.findOne({
        _id: { $in: tids },
        role: "Therapist",
        isActive: true,
      })
        .select("_id fullName email")
        .lean();
      if (therapist) {
        const assignment = assignments.find(
          (a) => String(a.therapistId) === String(therapist._id)
        );
        return {
          therapist,
          assignment,
          specialtyLabel: fallbackService.label,
        };
      }
    }
  }

  return null;
};

const resolveSessionFeeForDuration = async (assignment, minutes) => {
  const key = String(minutes);
  const therapistFee = assignment?.sessionFees?.[key];
  if (therapistFee !== null && therapistFee !== undefined && Number(therapistFee) > 0) {
    return {
      fee: Number(therapistFee),
      currency: "PKR",
      feeSource: "therapist",
    };
  }

  const settings = await SystemSetting.findOne().select("sessionFees").lean();
  const clinicFee = settings?.sessionFees?.[key];
  if (clinicFee !== null && clinicFee !== undefined && Number(clinicFee) >= 0) {
    return {
      fee: Number(clinicFee),
      currency: "PKR",
      feeSource: "clinic",
    };
  }

  return { fee: 0, currency: "PKR", feeSource: "clinic" };
};

exports.getConsultationSlots = async (req, res) => {
  try {
    const {
      date,
      dates,
      sessionMinutes = 60,
      gapMinutes = 15,
      specialty = "General Therapy",
      therapistId = null,
      email = "",
    } = req.body || {};

    const minutes = Number(sessionMinutes);
    if (!SESSION_TIMES.includes(minutes)) {
      return res.status(400).json({
        success: false,
        message: "Session duration must be 30, 45, 60, 90, or 120 minutes.",
      });
    }

    const step = [15, 30, 45, 60].includes(Number(gapMinutes))
      ? Number(gapMinutes)
      : 15;

    // Support both single `date` and future `dates[]` array
    const rawDates = Array.isArray(dates) && dates.length > 0
      ? dates
      : date
        ? [date]
        : [];

    if (!rawDates.length) {
      return res.status(400).json({
        success: false,
        message: "Please select a consultation date.",
      });
    }
    if (rawDates.length > 31) {
      return res.status(400).json({
        success: false,
        message: "You can query up to 31 dates at a time.",
      });
    }

    const uniqueDates = [...new Set(rawDates.map((d) => String(d).trim()))].sort();
    for (const d of uniqueDates) {
      if (!isValidDate(d)) {
        return res.status(400).json({
          success: false,
          message: `Invalid date format: ${d}. Expected YYYY-MM-DD.`,
        });
      }
    }

    const resolved = await resolveConsultationTherapist({ therapistId, specialty });
    if (!resolved?.therapist) {
      return res.status(404).json({
        success: false,
        message: "Consultation therapist (Dr. Ishrat Khan / General Therapy) is not configured yet.",
      });
    }

    const { therapist, assignment, specialtyLabel } = resolved;

    // If an email is supplied and belongs to an existing child, exclude that child's busy times too
    let existingChildIds = [];
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (cleanEmail && /^\S+@\S+\.\S+$/.test(cleanEmail)) {
      const existingChild = await User.findOne({ email: cleanEmail, role: "Child" })
        .select("_id")
        .lean();
      if (existingChild?._id) {
        existingChildIds = [existingChild._id];
      }
    }

    const feeInfo = await resolveSessionFeeForDuration(assignment, minutes);

    const dayResults = await Promise.all(
      uniqueDates.map(async (d) => {
        const computed = await computeFreeSlots({
          therapistId: therapist._id,
          childIds: existingChildIds,
          date: d,
          minutes,
          step,
          includeBooked: false,
        });
        return { date: d, computed };
      })
    );

    // For single-date queries, surface hard validation errors (e.g., past date) directly
    if (uniqueDates.length === 1 && dayResults[0].computed.error) {
      return res.status(400).json({
        success: false,
        message: dayResults[0].computed.error,
      });
    }

    const days = dayResults.map(({ date: d, computed }) => ({
      date: d,
      weekday: weekdayOf(d),
      error: computed.error || "",
      onLeave: Boolean(computed.onLeave),
      reason: computed.reason || "",
      slots: (computed.slots || []).map((s) => ({
        startTime: s.startTime,
        endTime: s.endTime,
        label: `${formatTo12HourLabel(s.startTime)} - ${formatTo12HourLabel(s.endTime)}`,
        fee: feeInfo.fee,
      })),
    }));

    return res.status(200).json({
      success: true,
      data: {
        therapist: {
          therapistId: therapist._id,
          name: therapist.fullName,
          specialty: specialtyLabel,
        },
        sessionMinutes: minutes,
        gapMinutes: step,
        fee: feeInfo.fee,
        currency: feeInfo.currency,
        feeSource: feeInfo.feeSource,
        days,
      },
    });
  } catch (error) {
    console.error("getConsultationSlots error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load available time slots right now. Please try again.",
    });
  }
};

exports.bookPublicConsultation = async (req, res) => {
  try {
    const {
      fullName,
      phone,
      email,
      primaryTherapy = "General Therapy",
      notes = "",
      therapistId = null,
      date,
      startTime,
      endTime,
      sessionMinutes,
      sessions,
      captchaToken,
      captchaAnswer,
    } = req.body || {};

    const captchaCheck = verifyCaptchaChallenge(captchaToken, captchaAnswer);
    if (!captchaCheck.ok) {
      return res.status(400).json({
        success: false,
        code: "INVALID_CAPTCHA",
        message: captchaCheck.message,
      });
    }

    const cleanName = String(fullName || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const rawPhone = String(phone || "").trim();

    if (!cleanName || cleanName.length < 2) {
      return res.status(400).json({
        success: false,
        message: "Please enter your full name.",
      });
    }
    if (!rawPhone) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone / WhatsApp number.",
      });
    }
    const compactPhone = rawPhone.replace(/[\s-]/g, "");
    if (!/^(\+?\d{10,15})$/.test(compactPhone)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid phone number (e.g. 03001234567 or +923001234567).",
      });
    }
    const normalizedPhone = compactPhone.startsWith("+92")
      ? `0${compactPhone.slice(3)}`
      : compactPhone;

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address.",
      });
    }

    // Normalize single-slot OR multi-slot (`sessions[]`) payload seamlessly
    const rawSessions = Array.isArray(sessions) && sessions.length > 0
      ? sessions
      : date && startTime
        ? [{ date, startTime, endTime, sessionMinutes }]
        : [];

    if (!rawSessions.length) {
      return res.status(400).json({
        success: false,
        message: "Please select a consultation date and time slot.",
      });
    }
    if (rawSessions.length > 30) {
      return res.status(400).json({
        success: false,
        message: "You can book up to 30 sessions per request.",
      });
    }

    // Validate each requested session entry & check internal overlaps
    const normalizedSessions = [];
    for (let i = 0; i < rawSessions.length; i += 1) {
      const s = rawSessions[i] || {};
      const sDate = String(s.date || "").trim();
      const sStart = String(s.startTime || "").trim();
      let sMinutes = Number(s.sessionMinutes || sessionMinutes || 60);
      let sEnd = String(s.endTime || "").trim();

      if (!isValidDate(sDate)) {
        return res.status(400).json({
          success: false,
          message: `Invalid consultation date: ${sDate || "missing"}.`,
        });
      }
      if (!TIME_REGEX.test(sStart)) {
        return res.status(400).json({
          success: false,
          message: `Invalid start time: ${sStart || "missing"}.`,
        });
      }

      if (!sEnd && SESSION_TIMES.includes(sMinutes)) {
        sEnd = minutesToTime(toMin(sStart) + sMinutes);
      }
      if (!TIME_REGEX.test(sEnd)) {
        return res.status(400).json({
          success: false,
          message: `Invalid end time for ${sDate}.`,
        });
      }

      const diff = toMin(sEnd) - toMin(sStart);
      if (diff <= 0) {
        return res.status(400).json({
          success: false,
          message: "Session end time must be after start time.",
        });
      }
      if (!SESSION_TIMES.includes(diff)) {
        return res.status(400).json({
          success: false,
          message: "Session duration must be 30, 45, 60, 90, or 120 minutes.",
        });
      }
      sMinutes = diff;

      // Check overlap against other slots in the same booking request
      const startM = toMin(sStart);
      const endM = toMin(sEnd);
      const selfConflict = normalizedSessions.some(
        (prev) =>
          prev.date === sDate &&
          toMin(prev.startTime) < endM &&
          startM < toMin(prev.endTime)
      );
      if (selfConflict) {
        return res.status(409).json({
          success: false,
          message: `Duplicate or overlapping time slot selected on ${sDate} (${formatTo12HourLabel(sStart)} - ${formatTo12HourLabel(sEnd)}).`,
        });
      }

      normalizedSessions.push({
        date: sDate,
        startTime: sStart,
        endTime: sEnd,
        sessionMinutes: sMinutes,
      });
    }

    // Resolve therapist (Dr. Ishrat Khan / General Therapy)
    const resolved = await resolveConsultationTherapist({
      therapistId,
      specialty: primaryTherapy,
    });
    if (!resolved?.therapist) {
      return res.status(404).json({
        success: false,
        message: "Consultation therapist is currently unavailable. Please contact our clinic.",
      });
    }
    const { therapist, assignment, specialtyLabel } = resolved;

    // Check existing account by email BEFORE modifying anything
    const existingUser = await User.findOne({ email: cleanEmail });
    if (existingUser && existingUser.role !== "Child") {
      return res.status(400).json({
        success: false,
        code: "EMAIL_NOT_ALLOWED",
        message:
          "This email address cannot be used to create an appointment. Please use a different email address.",
      });
    }
    if (existingUser && existingUser.isActive === false) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_INACTIVE",
        message:
          "This account is currently unable to book appointments. Please use a different email address or contact Healers Institution.",
      });
    }

    const existingChildIds = existingUser ? [existingUser._id] : [];

    // Live conflict & availability verification for EVERY requested slot (15-min step)
    const availabilityCache = new Map();
    for (const s of normalizedSessions) {
      const cacheKey = `${s.date}:${s.sessionMinutes}`;
      let check = availabilityCache.get(cacheKey);
      if (!check) {
        check = await computeFreeSlots({
          therapistId: therapist._id,
          childIds: existingChildIds,
          date: s.date,
          minutes: s.sessionMinutes,
          step: SLOT_STEP,
          includeBooked: false,
        });
        availabilityCache.set(cacheKey, check);
      }

      if (check.error) {
        return res.status(400).json({
          success: false,
          message: check.error,
        });
      }

      if (check.onLeave) {
        return res.status(409).json({
          success: false,
          message: `${therapist.fullName} is on leave on ${formatDateReadable(s.date)}. Please choose another date.`,
        });
      }

      const slotAvailable = (check.slots || []).some(
        (free) => free.startTime === s.startTime && free.endTime === s.endTime
      );
      if (!slotAvailable) {
        return res.status(409).json({
          success: false,
          code: "SLOT_CONFLICT",
          message: `The selected slot (${formatTo12HourLabel(s.startTime)} - ${formatTo12HourLabel(s.endTime)} on ${formatDateReadable(s.date)}) is no longer available or conflicts with an existing booking. Please pick another slot.`,
        });
      }
    }

    // Resolve fee per unique session duration
    const feeCache = new Map();
    for (const s of normalizedSessions) {
      if (!feeCache.has(s.sessionMinutes)) {
        feeCache.set(
          s.sessionMinutes,
          await resolveSessionFeeForDuration(assignment, s.sessionMinutes)
        );
      }
      const fInfo = feeCache.get(s.sessionMinutes);
      s.fee = fInfo.fee;
      s.feeSource = fInfo.feeSource;
    }

    // Create child account if new, or reuse existing child
    let childDoc = existingUser;
    let isNewAccount = false;
    let generatedPassword = null;

    if (!childDoc) {
      generatedPassword = generateTempPassword();
      const hashedPassword = await bcrypt.hash(generatedPassword, 10);
      childDoc = await User.create({
        fullName: cleanName,
        email: cleanEmail,
        phone: normalizedPhone,
        password: hashedPassword,
        role: "Child",
        agreeTerms: true,
        isActive: true,
        diagnosis: String(primaryTherapy || "").trim(),
      });
      isNewAccount = true;
    } else if (!childDoc.phone && normalizedPhone) {
      childDoc.phone = normalizedPhone;
      await childDoc.save();
    }

    // Link child to therapist assignment so therapist sees this child in their list
    if (assignment?._id) {
      await TherapistAssignment.updateOne(
        { _id: assignment._id },
        { $addToSet: { childIds: childDoc._id } }
      );
    }

    // Insert all sessions into Scheduling grouped by (year, month)
    const byMonth = new Map();
    for (const s of normalizedSessions) {
      const [year, month] = s.date.split("-").map(Number);
      const key = `${year}-${month}`;
      if (!byMonth.has(key)) byMonth.set(key, { year, month, items: [] });
      byMonth.get(key).items.push(s);
    }

    const bookedRecords = [];
    for (const { year, month, items } of byMonth.values()) {
      let sched = await Scheduling.findOne({
        therapistId: therapist._id,
        year,
        month,
      });

      if (!sched) {
        sched = new Scheduling({
          therapistId: therapist._id,
          year,
          month,
          appointments: [],
        });
      }

      for (const s of items) {
        const apptObj = {
          date: utcMidnight(s.date),
          startTime: s.startTime,
          endTime: s.endTime,
          type: "custom",
          sessionType: "regular",
          session_status: "Upcoming",
          therapist_attendance: "pending",
          feeType: "per-session",
          fee: s.fee,
          packageId: null,
          children: [
            {
              childId: childDoc._id,
              attendance_status: "Pending",
              feeType: "per-session",
              fee: s.fee,
              packageId: null,
            },
          ],
        };
        sched.appointments.push(apptObj);
      }

      await sched.save();

      // Grab the newly pushed appointment IDs from the tail of sched.appointments
      const pushed = sched.appointments.slice(-items.length);
      items.forEach((s, idx) => {
        bookedRecords.push({
          appointmentId: String(pushed[idx]?._id || ""),
          date: s.date,
          weekday: weekdayOf(s.date),
          startTime: s.startTime,
          endTime: s.endTime,
          label: `${formatTo12HourLabel(s.startTime)} - ${formatTo12HourLabel(s.endTime)}`,
          sessionMinutes: s.sessionMinutes,
          fee: s.fee,
        });
      });
    }

    const totalFee = bookedRecords.reduce((sum, r) => sum + Number(r.fee || 0), 0);

    // Mark CAPTCHA nonce as consumed once booking succeeds so it cannot be replayed
    usedCaptchaNonces.set(captchaCheck.nonce, captchaCheck.exp);

    // Fetch clinic settings & active Admins for professional emails + push notifications
    // activeAdmins
    const [clinicSettings] = await Promise.all([
      SystemSetting.findOne().select("clinicName address phone email").lean(),
      // User.find({ role: "Admin", isActive: true })
      //   .select("_id fullName email")
      //   .lean(),
    ]);

    const clinicInfo = {
      clinicName: clinicSettings?.clinicName || "Healers Institution",
      address:
        clinicSettings?.address ||
        "House 138 Street 7, Sector-A, Shah Mansoor, Swabi, KPK Pakistan",
      phone: clinicSettings?.phone || "+92 345 5400414",
      email: clinicSettings?.email || "thehealerskpk@gmail.com",
    };

    const therapyLabel = String(primaryTherapy || specialtyLabel || "General Consultation").trim();
    const firstSlotSummary = bookedRecords[0]
      ? `${formatDateReadable(bookedRecords[0].date)} at ${bookedRecords[0].label}`
      : "";
    const extraSlotsText =
      bookedRecords.length > 1 ? ` (+${bookedRecords.length - 1} more)` : "";

    // 1) Send Professional Branded Email to Child / Parent
    let emailSent = false;
    try {
      const childMail = buildWebsiteBookingEmail({
        recipientRole: "child",
        recipientName: childDoc.fullName,
        childName: childDoc.fullName,
        childEmail: childDoc.email,
        childPhone: normalizedPhone,
        therapistName: therapist.fullName,
        primaryTherapy: therapyLabel,
        notes,
        bookings: bookedRecords,
        totalFee,
        isNewAccount,
        generatedPassword: generatedPassword || "",
        formatDateFn: formatDateReadable,
        clinic: clinicInfo,
      });
      await sendEmail({
        to: childDoc.email,
        subject: childMail.subject,
        html: childMail.html,
      });
      emailSent = true;
    } catch (mailErr) {
      console.error("Child consultation confirmation email failed:", mailErr?.message);
    }

    // 2) Send Professional Branded Email to Therapist (non-blocking)
    if (therapist.email) {
      const therapistMail = buildWebsiteBookingEmail({
        recipientRole: "therapist",
        recipientName: therapist.fullName,
        childName: childDoc.fullName,
        childEmail: childDoc.email,
        childPhone: normalizedPhone,
        therapistName: therapist.fullName,
        primaryTherapy: therapyLabel,
        notes,
        bookings: bookedRecords,
        totalFee,
        isNewAccount,
        formatDateFn: formatDateReadable,
        clinic: clinicInfo,
      });
      sendEmail({
        to: therapist.email,
        subject: therapistMail.subject,
        html: therapistMail.html,
      }).catch((err) =>
        console.error("Therapist website booking email failed:", err?.message)
      );
    }

    // 3) Send Professional Branded Email to ALL Active Admins (non-blocking)
    // for (const adminUser of activeAdmins) {
    //   if (!adminUser?.email) continue;
    //   const adminMail = buildWebsiteBookingEmail({
    //     recipientRole: "admin",
    //     recipientName: adminUser.fullName || "Admin",
    //     childName: childDoc.fullName,
    //     childEmail: childDoc.email,
    //     childPhone: normalizedPhone,
    //     therapistName: therapist.fullName,
    //     primaryTherapy: therapyLabel,
    //     notes,
    //     bookings: bookedRecords,
    //     totalFee,
    //     isNewAccount,
    //     formatDateFn: formatDateReadable,
    //     clinic: clinicInfo,
    //   });
    //   sendEmail({
    //     to: adminUser.email,
    //     subject: adminMail.subject,
    //     html: adminMail.html,
    //   }).catch((err) =>
    //     console.error(`Admin (${adminUser.email}) website booking email failed:`, err?.message)
    //   );
    // }

    // 4) Send In-App + Push Notifications to Child, Therapist, and ALL Active Admins
    const notifJobs = [];
    notifJobs.push(
      sendNotifications({
        title: "Consultation Booked",
        message: `Your ${therapyLabel} with ${therapist.fullName} is confirmed for ${firstSlotSummary}${extraSlotsText}.`,
        type: "Appointment",
        audience: "users",
        users: [childDoc._id],
        createdBy: therapist._id,
        sendPush: true,
      }).catch((err) => console.error("Child booking push failed:", err?.message))
    );

    notifJobs.push(
      sendNotifications({
        title: "New Website Consultation",
        message: `${childDoc.fullName} booked ${therapyLabel} on ${firstSlotSummary}${extraSlotsText}.`,
        type: "Appointment",
        audience: "users",
        users: [therapist._id],
        createdBy: childDoc._id,
        sendPush: true,
      }).catch((err) => console.error("Therapist booking push failed:", err?.message))
    );

    // const adminIds = activeAdmins.map((a) => a._id).filter(Boolean);
    // if (adminIds.length > 0) {
    //   notifJobs.push(
    //     sendNotifications({
    //       title: "New Website Consultation Booking",
    //       message: `${childDoc.fullName} booked ${therapyLabel} with ${therapist.fullName} on ${firstSlotSummary}${extraSlotsText}.`,
    //       type: "Appointment",
    //       audience: "users",
    //       users: adminIds,
    //       createdBy: childDoc._id,
    //       sendPush: true,
    //     }).catch((err) => console.error("Admin booking push failed:", err?.message))
    //   );
    // }

    await Promise.allSettled(notifJobs);

    return res.status(201).json({
      success: true,
      message: isNewAccount
        ? "Consultation booked and your child account has been created! Confirmation details have been sent to your email."
        : "Consultation booked successfully! Confirmation details have been sent to your email.",
      data: {
        isNewAccount,
        emailSent,
        child: {
          _id: childDoc._id,
          fullName: childDoc.fullName,
          email: childDoc.email,
          phone: childDoc.phone || normalizedPhone,
        },
        therapist: {
          therapistId: therapist._id,
          name: therapist.fullName,
          specialty: specialtyLabel,
        },
        primaryTherapy: therapyLabel,
        totalFee,
        currency: "PKR",
        bookings: bookedRecords,
      },
    });
  } catch (error) {
    console.error("bookPublicConsultation error:", error);
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account conflict occurred with this email. Please try again.",
      });
    }
    return res.status(500).json({
      success: false,
      message: error.message || "Unable to complete booking right now. Please try again.",
    });
  }
};

/* ==========================================================================
   SECURE CHATBOT INTEGRATION ENDPOINTS (Additive, Authenticated, Family-Scoped)
   ========================================================================== */

const verifyChatbotApiKey = (req, res) => {
  const expectedApiKey = process.env.CHATBOT_API_KEY;
  if (expectedApiKey && typeof expectedApiKey === "string" && expectedApiKey.trim()) {
    const providedKey = String(req.headers["x-chatbot-api-key"] || "");
    const a = Buffer.from(providedKey);
    const b = Buffer.from(expectedApiKey.trim());
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ success: false, message: "Unauthorized chatbot client." });
      return false;
    }
  }
  return true;
};

const resolveAuthorizedChildId = async (authUser, requestedChildId, res) => {
  const cleanRequested = typeof requestedChildId === "string" ? requestedChildId.trim() : "";
  if (!cleanRequested) {
    return String(authUser._id);
  }
  if (!mongoose.isValidObjectId(cleanRequested)) {
    res.status(400).json({ success: false, message: "Invalid childId." });
    return null;
  }
  if (cleanRequested === String(authUser._id)) {
    return cleanRequested;
  }
  const cleanCnic = typeof authUser.fatherCnic === "string" ? authUser.fatherCnic.trim() : "";
  if (!cleanCnic) {
    res.status(403).json({ success: false, message: "Not authorized to access this child." });
    return null;
  }
  const sibling = await User.findOne({
    _id: cleanRequested,
    fatherCnic: cleanCnic,
    role: "Child",
    isActive: true,
  })
    .select("_id")
    .lean();
  if (!sibling) {
    res.status(403).json({ success: false, message: "Not authorized to access this child." });
    return null;
  }
  return cleanRequested;
};

const authenticateChatbotUser = async (req, res) => {
  // 1. Server-to-server API key check (enforced whenever CHATBOT_API_KEY is configured)
  if (!verifyChatbotApiKey(req, res)) {
    return null;
  }

  // 2. Required Healers user Bearer JWT
  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) {
    res.status(401).json({ success: false, message: "Bearer token is required." });
    return null;
  }

  let decoded;
  try {
    decoded = jwt.verify(authHeader.slice(7).trim(), process.env.JWT_SECRET);
  } catch {
    res.status(401).json({ success: false, message: "Invalid or expired token." });
    return null;
  }

  const userId = decoded?.id || decoded?._id;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    res.status(401).json({ success: false, message: "Invalid token subject." });
    return null;
  }

  const user = await User.findOne({ _id: userId, isActive: true })
    .select("_id fullName email phone role age gender fatherName fatherCnic isActive profileImage")
    .lean();

  if (!user) {
    res.status(401).json({ success: false, message: "Account is inactive or unavailable." });
    return null;
  }

  return user;
};

exports.getChatbotChildContext = async (req, res) => {
  try {
    const authUser = await authenticateChatbotUser(req, res);
    if (!authUser) return;

    const cleanCnic = typeof authUser.fatherCnic === "string" ? authUser.fatherCnic.trim() : "";
    let linkedChildren = [];

    if (cleanCnic) {
      const familyDocs = await User.find({
        fatherCnic: cleanCnic,
        role: "Child",
        isActive: true,
      })
        .select("_id fullName email phone role age gender fatherName isActive")
        .sort({ fullName: 1 })
        .lean();

      linkedChildren = familyDocs.map((c) => ({
        id: String(c._id),
        fullName: c.fullName || "",
        email: c.email || "",
        phone: c.phone || "",
        role: c.role || "Child",
        age: c.age ?? null,
        gender: c.gender ?? null,
        fatherName: c.fatherName || "",
        isActive: Boolean(c.isActive),
      }));
    } else if (authUser.role === "Child") {
      linkedChildren = [
        {
          id: String(authUser._id),
          fullName: authUser.fullName || "",
          email: authUser.email || "",
          phone: authUser.phone || "",
          role: "Child",
          age: authUser.age ?? null,
          gender: authUser.gender ?? null,
          fatherName: authUser.fatherName || "",
          isActive: Boolean(authUser.isActive),
        },
      ];
    }

    const childIds = linkedChildren.map((c) => new mongoose.Types.ObjectId(c.id));
    let assignedTherapists = [];
    if (childIds.length) {
      const assignments = await TherapistAssignment.find({ childId: { $in: childIds } })
        .select("therapistId childId specialty")
        .lean();
      const tIds = [...new Set(assignments.map((a) => String(a.therapistId)).filter(Boolean))];
      if (tIds.length) {
        const therapists = await User.find({ _id: { $in: tIds }, role: "Therapist", isActive: true })
          .select("_id fullName")
          .lean();
        const tMap = new Map(therapists.map((t) => [String(t._id), t.fullName]));
        assignedTherapists = assignments
          .filter((a) => tMap.has(String(a.therapistId)))
          .map((a) => ({
            therapistId: String(a.therapistId),
            therapistName: tMap.get(String(a.therapistId)),
            childId: String(a.childId),
          }));
      }
    }

    return res.status(200).json({
      success: true,
      data: {
        user: {
          id: String(authUser._id),
          fullName: authUser.fullName || "",
          email: authUser.email || "",
          phone: authUser.phone || "",
          role: authUser.role || "Child",
          age: authUser.age ?? null,
          gender: authUser.gender ?? null,
          isActive: Boolean(authUser.isActive),
          hasFatherCnic: Boolean(cleanCnic),
        },
        linkedChildren,
        assignedTherapists,
      },
    });
  } catch (error) {
    console.error("getChatbotChildContext error:", error?.message || "internal_error");
    return res.status(500).json({ success: false, message: "Unable to load child context." });
  }
};

exports.getChatbotChildAppointments = async (req, res) => {
  try {
    const authUser = await authenticateChatbotUser(req, res);
    if (!authUser) return;

    const requestedChildId = typeof req.query.childId === "string" ? req.query.childId.trim() : "";
    let targetChildId = String(authUser._id);

    if (requestedChildId) {
      if (!mongoose.isValidObjectId(requestedChildId)) {
        return res.status(400).json({ success: false, message: "Invalid childId." });
      }
      if (requestedChildId !== String(authUser._id)) {
        const cleanCnic = typeof authUser.fatherCnic === "string" ? authUser.fatherCnic.trim() : "";
        if (!cleanCnic) {
          return res.status(403).json({ success: false, message: "Not authorized to access this child." });
        }
        const sibling = await User.findOne({
          _id: requestedChildId,
          fatherCnic: cleanCnic,
          role: "Child",
          isActive: true,
        })
          .select("_id")
          .lean();
        if (!sibling) {
          return res.status(403).json({ success: false, message: "Not authorized to access this child." });
        }
      }
      targetChildId = requestedChildId;
    }

    const childObjId = new mongoose.Types.ObjectId(targetChildId);
    const docs = await Scheduling.find({
      "appointments.children.childId": childObjId,
    })
      .select("therapistId year month appointments")
      .lean();

    const therapistIds = [...new Set(docs.map((d) => String(d.therapistId)).filter(Boolean))];
    const therapists = therapistIds.length
      ? await User.find({ _id: { $in: therapistIds } }).select("_id fullName").lean()
      : [];
    const therapistMap = new Map(therapists.map((t) => [String(t._id), t.fullName || "Therapist"]));

    const today = todayKey("Asia/Karachi");
    const upcoming = [];
    const previous = [];

    for (const sched of docs) {
      const therapistName = therapistMap.get(String(sched.therapistId)) || "Therapist";
      for (const ap of sched.appointments || []) {
        const childEntry = (ap.children || []).find((c) => String(c.childId) === targetChildId);
        if (!childEntry) continue;

        const apDate = ap.date ? dateKeyOf(ap.date) : "";
        const item = {
          id: String(ap._id),
          therapistId: String(sched.therapistId),
          doctor_name: therapistName,
          appointment_date: apDate,
          start_time: ap.startTime || "",
          end_time: ap.endTime || "",
          session_type: ap.sessionType || "regular",
          status:
            ap.sessionType === "cancel"
              ? "cancelled"
              : ap.session_status === "Completed"
                ? "completed"
                : "booked",
          attendance_status: childEntry.attendance_status || "Pending",
          fee: childEntry.fee ?? ap.fee ?? null,
          source: "healers",
        };

        if (apDate >= today && item.status !== "cancelled" && item.status !== "completed") {
          upcoming.push(item);
        } else {
          previous.push(item);
        }
      }
    }

    upcoming.sort((a, b) =>
      `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`)
    );
    previous.sort((a, b) =>
      `${b.appointment_date} ${b.start_time}`.localeCompare(`${a.appointment_date} ${a.start_time}`)
    );

    return res.status(200).json({
      success: true,
      data: {
        childId: targetChildId,
        upcoming: upcoming.slice(0, 50),
        previous: previous.slice(0, 50),
      },
    });
  } catch (error) {
    console.error("getChatbotChildAppointments error:", error?.message || "internal_error");
    return res.status(500).json({ success: false, message: "Unable to load child appointments." });
  }
};

exports.registerChatbotChild = async (req, res) => {
  try {
    if (!verifyChatbotApiKey(req, res)) return;

    const {
      fullName,
      fatherName,
      fatherCnic,
      email,
      phone,
      password,
      passwordHash,
      dateOfBirth,
      gender,
    } = req.body || {};

    const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
    const cleanFatherName = typeof fatherName === "string" ? fatherName.trim() : "";
    const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

    if (!cleanFullName || !cleanFatherName || !cleanEmail || !fatherCnic || (!password && !passwordHash)) {
      return res.status(400).json({
        success: false,
        message: "fullName, fatherName, fatherCnic, email, and password are required.",
      });
    }

    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: "Enter a valid email address." });
    }

    const cnic = normalizeCnic(fatherCnic);
    if (!cnic) {
      return res.status(400).json({ success: false, message: "CNIC must be 13 digits." });
    }

    let normalizedPhone = "";
    if (typeof phone === "string" && phone.trim()) {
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
        return res.status(400).json({ success: false, message: "Enter a valid date of birth." });
      }
    }

    let finalPasswordHash = "";
    if (typeof passwordHash === "string" && /^\$2[aby]\$\d{2}\$.{53}$/.test(passwordHash.trim())) {
      finalPasswordHash = passwordHash.trim();
    } else if (typeof password === "string" && password.length >= 8) {
      finalPasswordHash = await bcrypt.hash(password, 10);
    } else {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters.",
      });
    }

    const existingEmail = await User.findOne({ email: cleanEmail }).select("_id").lean();
    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    const existParent = await User.findOne({ fatherCnic: cnic, role: "Child" })
      .select("fatherName")
      .lean();
    if (existParent && normalizeName(existParent.fatherName) !== normalizeName(cleanFatherName)) {
      return res.status(409).json({
        success: false,
        message: "This parent CNIC already exists with a different parent name.",
      });
    }

    const child = await User.create({
      fullName: cleanFullName,
      fatherName: cleanFatherName,
      fatherCnic: cnic,
      email: cleanEmail,
      phone: normalizedPhone,
      password: finalPasswordHash,
      dateOfBirth: dob,
      age: dob ? calcAge(dob) : null,
      gender: gender === "Male" || gender === "Female" ? gender : null,
      role: "Child",
      agreeTerms: true,
      isActive: true,
    });

    const token = jwt.sign(
      { id: child._id, role: child.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" },
    );

    // Send non-blocking welcome email without exposing plaintext passwords
    sendEmail({
      to: child.email,
      subject: "Welcome to Healers Institution",
      html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 24px; color: #333;">
        <h2 style="color: #005086;">Welcome to Healers Institution!</h2>
        <p>Dear ${cleanFullName},</p>
        <p>Your Healers account has been created successfully. You can now sign in with your registered email address.</p>
        <p>Best regards,<br/>Healers Team</p>
      </div>`,
    }).catch((err) => console.error("registerChatbotChild welcome email error:", err?.message || err));

    return res.status(201).json({
      success: true,
      message: "Child account created successfully.",
      token,
      user: {
        _id: String(child._id),
        fullName: child.fullName,
        email: child.email,
        phone: child.phone || "",
        fatherName: child.fatherName,
        fatherCnic: child.fatherCnic,
        role: child.role,
        isActive: Boolean(child.isActive),
      },
    });
  } catch (error) {
    console.error("registerChatbotChild error:", error?.message || "internal_error");
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to create child account right now.",
    });
  }
};

exports.bookChatbotAppointment = async (req, res) => {
  try {
    const authUser = await authenticateChatbotUser(req, res);
    if (!authUser) return;

    const {
      therapistId,
      appointmentDate,
      startTime,
      endTime,
      childId,
      sessionMinutes,
    } = req.body || {};

    if (!therapistId || !mongoose.isValidObjectId(therapistId)) {
      return res.status(400).json({ success: false, message: "Valid therapistId is required." });
    }
    if (!appointmentDate || !DATE_REGEX.test(String(appointmentDate).trim())) {
      return res.status(400).json({ success: false, message: "appointmentDate must be YYYY-MM-DD." });
    }
    if (!startTime || !TIME_REGEX.test(String(startTime).trim())) {
      return res.status(400).json({ success: false, message: "startTime must be HH:mm." });
    }

    const cleanDate = String(appointmentDate).trim();
    const cleanStart = String(startTime).trim();
    const today = todayKey("Asia/Karachi");
    if (cleanDate < today) {
      return res.status(400).json({ success: false, message: "Cannot book an appointment in the past." });
    }

    const targetChildId = await resolveAuthorizedChildId(authUser, childId, res);
    if (!targetChildId) return;

    const therapist = await User.findOne({
      _id: therapistId,
      role: "Therapist",
      isActive: true,
    })
      .select("_id fullName")
      .lean();
    if (!therapist) {
      return res.status(404).json({ success: false, message: "Therapist not found or inactive." });
    }

    let durationMin = Number(sessionMinutes) || 60;
    let cleanEnd = "";
    if (endTime && TIME_REGEX.test(String(endTime).trim())) {
      cleanEnd = String(endTime).trim();
      const diff = toMin(cleanEnd) - toMin(cleanStart);
      if (diff <= 0 || diff > 180) {
        return res.status(400).json({ success: false, message: "Invalid startTime/endTime range." });
      }
      durationMin = diff;
    } else {
      if (!SESSION_TIMES.includes(durationMin)) durationMin = 60;
      cleanEnd = minutesToTime(toMin(cleanStart) + durationMin);
    }

    // Verify live slot availability against TherapistAvailability, LeaveRequest, and Scheduling
    const freeCheck = await computeFreeSlots({
      therapistId,
      childIds: [targetChildId],
      date: cleanDate,
      minutes: durationMin,
      step: durationMin,
      includeBooked: false,
    });

    if (freeCheck.error) {
      return res.status(400).json({ success: false, message: freeCheck.error });
    }
    if (freeCheck.onLeave) {
      return res.status(409).json({ success: false, message: LEAVE_MSG });
    }

    const slotAvailable = (freeCheck.slots || []).some(
      (s) => s.startTime === cleanStart && (!cleanEnd || s.endTime === cleanEnd)
    );
    if (!slotAvailable) {
      return res.status(409).json({
        success: false,
        message: "This appointment slot is already booked or unavailable. Please choose another slot.",
      });
    }

    const [yearStr, monthStr] = cleanDate.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);

    let schedDoc = await Scheduling.findOne({ therapistId, year, month });
    if (!schedDoc) {
      schedDoc = new Scheduling({
        therapistId,
        year,
        month,
        appointments: [],
      });
    }

    const newAppt = {
      date: utcMidnight(cleanDate),
      startTime: cleanStart,
      endTime: cleanEnd,
      type: "custom",
      sessionType: "regular",
      session_status: "Upcoming",
      therapist_attendance: "pending",
      children: [
        {
          childId: new mongoose.Types.ObjectId(targetChildId),
          attendance_status: "Pending",
        },
      ],
    };

    schedDoc.appointments.push(newAppt);
    await schedDoc.save();

    const saved = schedDoc.appointments[schedDoc.appointments.length - 1];

    return res.status(201).json({
      success: true,
      message: "Appointment booked successfully.",
      data: {
        id: String(saved._id),
        therapistId: String(therapist._id),
        doctor_name: therapist.fullName || "Therapist",
        childId: targetChildId,
        appointment_date: cleanDate,
        start_time: saved.startTime,
        end_time: saved.endTime,
        session_type: saved.sessionType,
        status: "booked",
        source: "healers",
      },
    });
  } catch (error) {
    console.error("bookChatbotAppointment error:", error?.message || "internal_error");
    if (error?.name === "ValidationError") {
      return res.status(409).json({
        success: false,
        message: error.message || "Appointment slot conflict.",
      });
    }
    return res.status(500).json({
      success: false,
      message: "Unable to book appointment right now.",
    });
  }
};

exports.cancelChatbotAppointment = async (req, res) => {
  try {
    const authUser = await authenticateChatbotUser(req, res);
    if (!authUser) return;

    const appointmentId = String(req.params.appointmentId || "").trim();
    if (!mongoose.isValidObjectId(appointmentId)) {
      return res.status(400).json({ success: false, message: "Invalid appointmentId." });
    }

    const schedDoc = await Scheduling.findOne({
      "appointments._id": new mongoose.Types.ObjectId(appointmentId),
    });
    if (!schedDoc) {
      return res.status(404).json({ success: false, message: "Appointment not found." });
    }

    const appt = schedDoc.appointments.id(appointmentId);
    if (!appt) {
      return res.status(404).json({ success: false, message: "Appointment not found." });
    }

    // Verify ownership: authenticated user OR sibling child with same fatherCnic
    const allowedIds = new Set([String(authUser._id)]);
    const cleanCnic = typeof authUser.fatherCnic === "string" ? authUser.fatherCnic.trim() : "";
    if (cleanCnic) {
      const siblings = await User.find({
        fatherCnic: cleanCnic,
        role: "Child",
        isActive: true,
      })
        .select("_id")
        .lean();
      siblings.forEach((s) => allowedIds.add(String(s._id)));
    }

    const ownsAppointment = (appt.children || []).some((c) => allowedIds.has(String(c.childId)));
    if (!ownsAppointment) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to cancel this appointment.",
      });
    }

    if (appt.sessionType === "cancel") {
      return res.status(409).json({
        success: false,
        message: "This appointment is already cancelled.",
      });
    }
    if (appt.session_status === "Completed") {
      return res.status(409).json({
        success: false,
        message: "Completed appointments cannot be cancelled.",
      });
    }

    appt.sessionType = "cancel";
    appt.therapist_attendance = "cancel";
    await schedDoc.save();

    const therapist = await User.findById(schedDoc.therapistId).select("fullName").lean();

    return res.status(200).json({
      success: true,
      message: "Appointment cancelled successfully.",
      data: {
        id: String(appt._id),
        therapistId: String(schedDoc.therapistId),
        doctor_name: therapist?.fullName || "Therapist",
        appointment_date: appt.date ? dateKeyOf(appt.date) : "",
        start_time: appt.startTime || "",
        end_time: appt.endTime || "",
        status: "cancelled",
        source: "healers",
      },
    });
  } catch (error) {
    console.error("cancelChatbotAppointment error:", error?.message || "internal_error");
    return res.status(500).json({
      success: false,
      message: "Unable to cancel appointment right now.",
    });
  }
};