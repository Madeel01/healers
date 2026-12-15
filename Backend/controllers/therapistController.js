const mongoose = require("mongoose");
const TherapistAssignment = require("../models/TherapistAssignment");
const User = require("../models/User");
const Program = require("../models/Program");
const Scheduling = require("../models/Scheduling");
const Batch = require("../models/Batch");
const Feedback = require("../models/Feedback");
const LeaveRequest = require("../models/LeaveRequest");
const WeeklyVideo = require("../models/Video");
const cloudinary = require("../config/cloudinary");
const QuarterlyReport = require("../models/QuarterlyReport");
const { handlePerSessionAttendanceInvoice, hasPaidSessionInvoice } = require("../utils/sessionInvoiceService");
const { sendNotifications } = require("../utils/notificationService");
const TherapistAvailability = require("../models/TherapistAvailability");
const SystemSetting = require("../models/SystemSetting");
const Invoice = require("../models/invoice");
const Service = require("../models/Service");
const {
  getGoalSuggestionsForService,
  recordClinicGoalSuggestions,
} = require("../utils/goalSuggestionsService");
const escapeRegex = (s = "") => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SLOT_GAPS_THERAPIST = [15, 30, 45, 60];
const INACTIVE_SESSION_TYPES = ["cancel", "postponed"];
const DAY_NAMES_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const minToHHMM = (m) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

const getCurrentWeekRange = (todayKey) => {
  const [y, m, d] = String(todayKey || "").split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(dt.getTime() + diffToMonday * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);
  const fmt = (x) =>
    `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${String(
      x.getUTCDate()
    ).padStart(2, "0")}`;
  return { weekStartKey: fmt(monday), weekEndKey: fmt(sunday) };
};

const therapistAllowsMultipleChildren = async (therapistId) => {
  if (!mongoose.isValidObjectId(therapistId)) return false;
  const assignments = await TherapistAssignment.find({ therapistId })
    .select("specialty")
    .lean();
  const serviceIds = assignments
    .map((a) => String(a.specialty || ""))
    .filter((id) => mongoose.isValidObjectId(id));
  if (!serviceIds.length) return false;
  return Boolean(
    await Service.exists({
      _id: { $in: serviceIds },
      isActive: true,
      allowMultipleChildren: true,
    })
  );
};

const computeTherapistFreeSlots = async ({
  therapistId,
  childId,
  childIds = [],
  date,
  minutes,
  step,
}) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) {
    return { error: "Pick a valid date." };
  }
  const { todayKey, nowMinutes } = getClinicNowParts("Asia/Karachi");
  if (date < todayKey) return { error: "Date cannot be in the past." };

  const settings = await SystemSetting.findOne().lean();
  const workingDays = settings?.workingDays?.length
    ? settings.workingDays
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const clinicStart = settings?.clinicStartTime ? timeStrToMin(settings.clinicStartTime) : null;
  const clinicEnd = settings?.clinicEndTime ? timeStrToMin(settings.clinicEndTime) : null;

  const [y, m, d] = date.split("-").map(Number);
  const day = DAY_NAMES_SHORT[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  if (!workingDays.includes(day)) {
    return { slots: [], reason: `${day} is not a clinic working day.` };
  }

  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const onLeave = await LeaveRequest.exists({
    applicantId: therapistId,
    status: { $in: ["Approved", "approved"] },
    startDate: { $lte: dayStart },
    endDate: { $gte: dayStart },
  });
  if (onLeave) return { slots: [], reason: "You are on approved leave on this date." };

  const tObj = new mongoose.Types.ObjectId(String(therapistId));
  const rawChildIds = [
    ...(Array.isArray(childIds) ? childIds : []),
    ...(childId ? [childId] : []),
  ]
    .map(String)
    .filter((id) => mongoose.isValidObjectId(id));
  const uniqueChildIds = [...new Set(rawChildIds)];
  const childObjIds = uniqueChildIds.map((id) => new mongoose.Types.ObjectId(id));

  const [rules, rows, allowMulti] = await Promise.all([
    TherapistAvailability.find({ therapistId: tObj, isActive: true }).lean(),
    Scheduling.aggregate([
      {
        $match: {
          $or: [
            { therapistId: tObj, year: y, month: m },
            ...(childObjIds.length
              ? [{ appointments: { $elemMatch: { date: dayStart, "children.childId": { $in: childObjIds } } } }]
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
          mine: { $eq: ["$therapistId", tObj] },
          type: "$appointments.type",
          sessionType: "$appointments.sessionType",
          startTime: "$appointments.startTime",
          endTime: "$appointments.endTime",
          childIds: "$appointments.children.childId",
        },
      },
    ]),
    therapistAllowsMultipleChildren(therapistId),
  ]);

  const therapistBusy = [];
  const childBusy = [];
  for (const ap of rows) {
    if (INACTIVE_SESSION_TYPES.includes(ap.sessionType)) continue;
    const item = { a: timeStrToMin(ap.startTime), b: timeStrToMin(ap.endTime), type: ap.type };
    const hasChild =
      uniqueChildIds.length > 0 &&
      (ap.childIds || []).some((id) => uniqueChildIds.includes(String(id)));
    if (ap.mine) therapistBusy.push(item);
    if (hasChild) childBusy.push(item);
  }

  const minNow = date === todayKey ? nowMinutes : -1;
  const slots = [];
  const seen = new Set();

  for (const r of rules) {
    let windows = [];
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
      for (let a = timeStrToMin(w.startTime); a + minutes <= timeStrToMin(w.endTime); a += step) {
        const b = a + minutes;
        if (seen.has(a) || a <= minNow) continue;
        if (clinicStart != null && (a < clinicStart || b > clinicEnd)) continue;
        const childClashes = childBusy.some((x) => x.a < b && a < x.b);
        const therapistClashes = therapistBusy.some((x) => {
          if (!(x.a < b && a < x.b)) return false;
          if (allowMulti && x.type !== "batch" && x.a === a && x.b === b) return false;
          return true;
        });
        const isBusy = childClashes || therapistClashes;
        seen.add(a);
        slots.push({ startTime: minToHHMM(a), endTime: minToHHMM(b), booked: isBusy });
      }
    }
  }

  slots.sort((x, y2) => x.startTime.localeCompare(y2.startTime));
  return {
    slots,
    reason: !slots.length
      ? "No available times on this date."
      : slots.every((s) => s.booked)
        ? "All times on this date are booked."
        : "",
  };
};


exports.getDashboardStats = async (req, res) => {
  try {
    const rawTherapistId = req.query.filter || req.user?._id || req.user?.id;

    if (!rawTherapistId || !mongoose.Types.ObjectId.isValid(rawTherapistId)) {
      return res.status(400).json({
        success: false,
        message: "Valid therapist ID is required.",
      });
    }

    const therapistId = new mongoose.Types.ObjectId(
      rawTherapistId,
    );

    const now = new Date();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    const assignments = await TherapistAssignment.find({
      therapistId,
    }).select("childIds").lean();

    const assignedChildren = [
      ...new Set(assignments.flatMap((a) => (a.childIds || []).map(String))),
    ];

    const activeAssignedChildren = await User.find({
      _id: { $in: assignedChildren },
      isActive: true,
    })
      .select("_id")
      .lean();

    const assignedChildIds = new Set(
      activeAssignedChildren.map((child) => String(child._id)),
    );

    const schedules = await Scheduling.find({
      therapistId,
      month: currentMonth,
      year: currentYear,
    })
      .populate(
        "appointments.children.childId",
        "fullName name profileImage",
      )
      .lean();

    let todaySessions = 0;
    let completedSessions = 0;
    let attendanceSessions = 0;
    let totalSessions = 0;
    let totalChildSessions = 0;
    let nextSession = null;
    let closestTime = Infinity;

    const getSessionDateTime = (date, time) => {
      if (!date) {
        return null;
      }

      const value = new Date(date);

      if (Number.isNaN(value.getTime())) {
        return null;
      }

      if (time) {
        const [hours, minutes] = time
          .split(":")
          .map(Number);

        value.setHours(
          hours || 0,
          minutes || 0,
          0,
          0,
        );
      }

      return value;
    };

    schedules.forEach((schedule) => {
      (schedule.appointments || []).forEach(
        (appointment) => {
          if (INACTIVE_SESSION_TYPES.includes(appointment.sessionType)) {
            return;
          }

          const appointmentChildren = appointment.children || [];

          const children = appointmentChildren.filter(
            (child) => {
              const childId = child.childId?._id
                || child.childId;

              return assignedChildIds.has(
                String(childId),
              );
            },
          );

          if (!children.length) {
            return;
          }

          const startDateTime = getSessionDateTime(
            appointment.date,
            appointment.startTime,
          );

          const endDateTime = getSessionDateTime(
            appointment.date,
            appointment.endTime,
          );

          if (!startDateTime) {
            return;
          }

          totalSessions++;
          totalChildSessions += children.length;

          const isToday = startDateTime.getFullYear() === now.getFullYear()
            && startDateTime.getMonth() === now.getMonth() && startDateTime.getDate() === now.getDate();

          if (isToday) {
            todaySessions++;
          }

          if (startDateTime.getTime() >= now.getTime()) {
            const difference = startDateTime.getTime()
              - now.getTime();

            if (difference < closestTime) {
              closestTime = difference;

              const child = children[0];
              const childNames = children.map(
                (c) => c.childId?.fullName || c.childId?.name || "Assigned Child"
              );

              nextSession = {
                appointmentId: String(appointment._id),
                childId: String(child.childId?._id || child.childId),
                childIds: children.map((c) => String(c.childId?._id || c.childId)),
                childNames,
                childrenCount: children.length,
                isMultiChild: children.length > 1,
                childName: childNames.join(", "),
                childImage: child.childId?.profileImage || "",
                date: appointment.date,
                startTime: appointment.startTime,
                endTime: appointment.endTime,
              };
            }
          }

          if (endDateTime && endDateTime.getTime() <= now.getTime()) {
            children.forEach((child) => {
              attendanceSessions++;

              if (child.attendance_status === "Complete") {
                completedSessions++;
              }
            });
          }
        },
      );
    });

    const overallAttendance = attendanceSessions > 0
      ? Math.round(
        (
          completedSessions
          / attendanceSessions
        ) * 100,
      )
      : 0;

    const startOfMonth = new Date(
      currentYear,
      currentMonth - 1,
      1,
    );

    const startOfNextMonth = new Date(
      currentYear,
      currentMonth,
      1,
    );

    const totalSubmittedFeedback = await Feedback.countDocuments({
      therapistId,
      createdAt: {
        $gte: startOfMonth,
        $lt: startOfNextMonth,
      },
      notes: {
        $nin: [null, ""],
        $regex: /\S/,
      },
    });

    return res.status(200).json({
      success: true,
      data: {
        assignedChildren: activeAssignedChildren.length,
        todaySessions,
        monthlyFeedback: `${totalSubmittedFeedback}/${totalChildSessions}`,
        overallAttendance: `${overallAttendance}%`,
        nextSession,
      },
    });
  } catch (error) {
    console.error(
      "getDashboardStats error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch dashboard stats",
      error: error.message,
    });
  }
};

exports.getTherapistUser = async (req, res) => {
  try {
    const rawTherapistId = req.query.filter || req.user?._id;

    if (!rawTherapistId) {
      return res.status(400).json({
        success: false,
        message: "Therapist ID is required.",
      });
    }

    const therapistId = new mongoose.Types.ObjectId(rawTherapistId);

    const assignments = await TherapistAssignment.find({ therapistId }).select("childIds").lean();
    const childIds = [...new Set(assignments.flatMap((a) => (a.childIds || []).map(String)))];

    const children = await User.find({
      _id: { $in: childIds },
      isActive: true,
    })
      .select("-password")
      .lean();

    return res.status(200).json({
      success: true,
      data: children,
    });
  } catch (error) {
    console.error("Error fetching assigned children:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch assigned children.",
      error: error.message,
    });
  }
};

exports.getChildProgramsSpeciality = async (req, res) => {
  try {
    const therapistId = req.query.therapistId
      || req.user?._id
      || req.user?.id;

    const { childId } = req.params;

    if (
      therapistId
      && !mongoose.Types.ObjectId.isValid(therapistId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapist ID.",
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

    const matchQuery = {};

    if (therapistId) {
      matchQuery.therapistId = new mongoose.Types.ObjectId(therapistId);
    }

    if (childId) {
      matchQuery.childIds = new mongoose.Types.ObjectId(childId);
    }

    const data = await TherapistAssignment.aggregate([
      { $match: matchQuery },

      // Active therapist
      {
        $lookup: {
          from: "users",
          localField: "therapistId",
          foreignField: "_id",
          as: "therapist",
        },
      },
      { $unwind: "$therapist" },
      {
        $match: {
          "therapist.role": "Therapist",
          "therapist.isActive": true,
        },
      },

      // One row per assigned child
      { $unwind: "$childIds" },

      ...(childId
        ? [
          {
            $match: {
              childIds: new mongoose.Types.ObjectId(childId),
            },
          },
        ]
        : []),

      // Get active child
      {
        $lookup: {
          from: "users",
          localField: "childIds",
          foreignField: "_id",
          as: "child",
        },
      },
      { $unwind: "$child" },
      {
        $match: {
          "child.role": "Child",
          "child.isActive": true,
        },
      },

      // Get programs for this child and therapist
      {
        $lookup: {
          from: "programs",
          let: {
            childId: "$child._id",
            therapistId: "$therapist._id",
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ["$userId", "$$childId"] },
                    { $eq: ["$therapistId", "$$therapistId"] },
                    {
                      $in: [
                        { $ifNull: ["$approvalStatus", "approved"] },
                        ["approved"],
                      ],
                    },
                  ],
                },
              },
            },
            { $sort: { createdAt: -1 } },
            {
              $project: {
                serviceId: 1,
                programName: 1,
                description: 1,
                therapistTitle: 1,
                therapistDescription: 1,
                programGoals: 1,
                approvalStatus: 1,
                createdByRole: 1,
                createdAt: 1,
                updatedAt: 1,
              },
            },
          ],
          as: "programs",
        },
      },

      // Group duplicate child assignments
      {
        $group: {
          _id: {
            therapistId: "$therapist._id",
            childId: "$child._id",
          },
          therapist: {
            $first: {
              _id: "$therapist._id",
              fullName: "$therapist.fullName",
              email: "$therapist.email",
              profileImage: "$therapist.profileImage",
              isActive: "$therapist.isActive",
            },
          },
          child: {
            $first: {
              _id: "$child._id",
              fullName: "$child.fullName",
              age: "$child.age",
              profileImage: "$child.profileImage",
              isActive: "$child.isActive",
            },
          },
          programs: { $first: "$programs" },
        },
      },

      // Group all children under therapist
      {
        $group: {
          _id: "$_id.therapistId",
          therapist: { $first: "$therapist" },
          children: {
            $push: {
              child: "$child",
              programs: "$programs",
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          therapist: 1,
          children: 1,
          totalChildren: { $size: "$children" },
        },
      },
      { $sort: { "therapist.fullName": 1 } },
    ]);

    return res.status(200).json({
      success: true,
      count: data.length,
      data,
    });
  } catch (error) {
    console.error("getChildPrograms error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch child programs.",
      error: error.message,
    });
  }
};

exports.getChildPrograms = async (req, res) => {
  try {
    const { childId } = req.params;
    const therapistId = req.query.therapistId || req.user?._id || req.user?.id;

    if (!childId || !therapistId) {
      return res.status(400).json({
        success: false,
        message: "Both childId and therapistId are required.",
      });
    }

    const programs = await Program.find({
      userId: childId,
      therapistId: therapistId,
      approvalStatus: { $in: ["approved", null] },
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: programs.length,
      data: programs,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.AddPrograms = async (req, res) => {
  try {
    const {
      therapistId,
      childId,
      serviceId,
      programName,
      description,
      therapistTitle,
      therapistDescription,
      goals,
    } = req.body;

    const actorId = req.user?._id || req.user?.id || null;
    const rawRole = String(req.user?.role || "Admin");
    const isTherapistActor = rawRole.toLowerCase() === "therapist";
    const effectiveTherapistId = isTherapistActor ? String(actorId || "") : therapistId;

    if (!effectiveTherapistId || !childId || !String(programName || "").trim()) {
      return res.status(400).json({
        success: false,
        message: "therapistId, childId, and programName are required fields.",
      });
    }

    if (
      !mongoose.isValidObjectId(effectiveTherapistId) ||
      !mongoose.isValidObjectId(childId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapistId or childId.",
      });
    }

    if (isTherapistActor) {
      const assigned = await TherapistAssignment.exists({
        therapistId: new mongoose.Types.ObjectId(effectiveTherapistId),
        childIds: new mongoose.Types.ObjectId(childId),
      });
      if (!assigned) {
        return res.status(403).json({
          success: false,
          message: "You can only create programs for your assigned children.",
        });
      }
    }

    const formattedGoals = Array.isArray(goals)
      ? goals
          .map((g) => {
            const title = typeof g === "string" ? g.trim() : String(g?.title || "").trim();
            if (!title) return null;
            return { title, status: "pending", progress: 0 };
          })
          .filter(Boolean)
      : [];

    let resolvedServiceId =
      serviceId && mongoose.isValidObjectId(serviceId)
        ? new mongoose.Types.ObjectId(serviceId)
        : null;
    const cleanProgramName = String(programName).trim();

    if (!resolvedServiceId) {
      const matchedSvc = await Service.findOne({
        label: new RegExp(`^${escapeRegex(cleanProgramName)}$`, "i"),
      })
        .select("_id")
        .lean();
      if (matchedSvc?._id) resolvedServiceId = matchedSvc._id;
    }

    const approvalStatus = isTherapistActor ? "pending" : "approved";
    const createdByRole = isTherapistActor
      ? "Therapist"
      : rawRole.toLowerCase() === "manager"
        ? "Manager"
        : "Admin";

    const createdProgram = await Program.create({
      userId: childId,
      therapistId: effectiveTherapistId,
      serviceId: resolvedServiceId,
      programName: cleanProgramName,
      description: String(description || "").trim(),
      therapistTitle: therapistTitle || req.user?.fullName || "Therapist",
      therapistDescription: String(therapistDescription || "").trim(),
      programGoals: formattedGoals,
      approvalStatus,
      createdBy: actorId,
      createdByRole,
      rejectionReason: "",
      reviewedBy: isTherapistActor ? null : actorId,
      reviewedAt: isTherapistActor ? null : new Date(),
    });

    if (!isTherapistActor && formattedGoals.length > 0) {
      recordClinicGoalSuggestions({
        serviceId: resolvedServiceId,
        serviceName: cleanProgramName,
        titles: formattedGoals.map((g) => g.title),
      }).catch(() => {});
    }

    if (isTherapistActor) {
      try {
        const [admins, childDoc] = await Promise.all([
          User.find({ role: { $in: ["Admin", "Manager"] }, isActive: true })
            .select("_id")
            .lean(),
          User.findById(childId).select("fullName").lean(),
        ]);
        const adminIds = admins.map((a) => a._id);
        if (adminIds.length > 0) {
          await sendNotifications({
            recipientIds: adminIds,
            senderId: actorId,
            title: "Program Approval Request",
            message: `${req.user?.fullName || "A therapist"} submitted "${cleanProgramName}" for ${childDoc?.fullName || "a child"} for approval.`,
            type: "program_approval",
            data: { programId: String(createdProgram._id) },
          }).catch(() => {});
        }
      } catch (notifErr) {
        console.log("Program approval notification skipped:", notifErr?.message);
      }
    }

    return res.status(201).json({
      success: true,
      message: isTherapistActor
        ? "Program submitted for admin approval."
        : "Program created successfully.",
      program: createdProgram,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.addGoalToProgram = async (req, res) => {
  try {
    const { programId } = req.params;
    const title = String(req.body?.title || "").trim();

    if (!title) {
      return res.status(400).json({ success: false, message: "Goal title is required." });
    }

    const existing = await Program.findById(programId);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Program not found." });
    }

    const isTherapistActor = String(req.user?.role || "").toLowerCase() === "therapist";
    if (isTherapistActor) {
      if (String(existing.therapistId) !== String(req.user?._id || req.user?.id)) {
        return res.status(403).json({
          success: false,
          message: "You can only modify your own programs.",
        });
      }
      if (!["pending", "rejected"].includes(existing.approvalStatus || "approved")) {
        return res.status(403).json({
          success: false,
          message: "Approved programs cannot be edited directly by therapists.",
        });
      }
    }

    existing.programGoals.push({ title, status: "pending", progress: 0 });
    if (isTherapistActor && existing.approvalStatus === "rejected") {
      existing.approvalStatus = "pending";
      existing.rejectionReason = "";
      existing.resubmittedCount = Number(existing.resubmittedCount || 0) + 1;
    }
    await existing.save();

    if (!isTherapistActor) {
      recordClinicGoalSuggestions({
        serviceId: existing.serviceId,
        serviceName: existing.programName,
        titles: [title],
      }).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      program: existing,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getProgramGoalSuggestions = async (req, res) => {
  try {
    const { serviceName = "", serviceId = "", q = "", limit } = req.query;
    let exclude = [];
    if (Array.isArray(req.query.exclude)) {
      exclude = req.query.exclude;
    } else if (typeof req.query.exclude === "string" && req.query.exclude.trim()) {
      exclude = req.query.exclude.split("||").map((s) => s.trim()).filter(Boolean);
    }

    const defaultLimit = String(q || "").trim() ? 6 : 4;
    const suggestions = await getGoalSuggestionsForService({
      serviceName: String(serviceName || "").trim(),
      serviceId: String(serviceId || "").trim() || null,
      q: String(q || "").trim(),
      exclude,
      limit: Number(limit) || defaultLimit,
    });

    return res.status(200).json({
      success: true,
      data: suggestions,
    });
  } catch (error) {
    console.error("getProgramGoalSuggestions error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load goal suggestions.",
    });
  }
};

exports.getProgramServices = async (req, res) => {
  try {
    const services = await Service.find({ isActive: true })
      .sort({ label: 1 })
      .select("_id label color bg allowMultipleChildren isActive")
      .lean();

    return res.status(200).json({
      success: true,
      data: services.map((s) => ({ ...s, id: String(s._id) })),
    });
  } catch (error) {
    console.error("getProgramServices error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load services.",
    });
  }
};

exports.getMyTherapistPrograms = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { childId = "", status = "all", search = "" } = req.query;
    const page = Math.max(parseInt(req.query?.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 10, 1), 50);

    if (!therapistId || !mongoose.isValidObjectId(therapistId)) {
      return res.status(400).json({ success: false, message: "Invalid therapist." });
    }

    const baseFilter = {
      therapistId: new mongoose.Types.ObjectId(therapistId),
    };
    if (childId && mongoose.isValidObjectId(childId)) {
      baseFilter.userId = new mongoose.Types.ObjectId(childId);
    }

    const statusLower = String(status || "all").toLowerCase();
    const listFilter = { ...baseFilter };
    if (statusLower === "approved") {
      listFilter.approvalStatus = { $in: ["approved", null] };
    } else if (statusLower === "pending" || statusLower === "rejected") {
      listFilter.approvalStatus = statusLower;
    }

    const trimmedSearch = String(search || "").trim();
    if (trimmedSearch) {
      const rx = new RegExp(escapeRegex(trimmedSearch), "i");
      const matchedChildren = await User.find({ fullName: rx, role: "Child" })
        .select("_id")
        .lean();
      const childIds = matchedChildren.map((c) => c._id);
      listFilter.$or = [
        { programName: rx },
        ...(childIds.length > 0 ? [{ userId: { $in: childIds } }] : []),
      ];
    }

    const [pagedPrograms, total, approvedCount, pendingCount, rejectedCount] = await Promise.all([
      Program.find(listFilter)
        .populate("userId", "fullName profileImage age fatherName")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Program.countDocuments(listFilter),
      Program.countDocuments({ ...baseFilter, approvalStatus: { $in: ["approved", null] } }),
      Program.countDocuments({ ...baseFilter, approvalStatus: "pending" }),
      Program.countDocuments({ ...baseFilter, approvalStatus: "rejected" }),
    ]);

    const normalized = pagedPrograms.map((p) => ({
      ...p,
      approvalStatus: p.approvalStatus || "approved",
      child: p.userId && typeof p.userId === "object" ? p.userId : null,
      childId: p.userId && typeof p.userId === "object" ? String(p.userId._id) : String(p.userId || ""),
    }));

    return res.status(200).json({
      success: true,
      counts: {
        all: approvedCount + pendingCount + rejectedCount,
        approved: approvedCount,
        pending: pendingCount,
        rejected: rejectedCount,
      },
      pagination: {
        page,
        limit,
        total,
        hasMore: page * limit < total,
      },
      data: normalized,
    });
  } catch (error) {
    console.error("getMyTherapistPrograms error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to load therapist programs.",
    });
  }
};

exports.updateAndResubmitTherapistProgram = async (req, res) => {
  try {
    const { programId } = req.params;
    const therapistId = req.user?._id || req.user?.id;
    const { description, goals, programName, serviceId } = req.body;

    if (!mongoose.isValidObjectId(programId)) {
      return res.status(400).json({ success: false, message: "Invalid programId." });
    }

    const program = await Program.findById(programId);
    if (!program) {
      return res.status(404).json({ success: false, message: "Program not found." });
    }

    if (String(program.therapistId) !== String(therapistId)) {
      return res.status(403).json({
        success: false,
        message: "You can only edit your own program requests.",
      });
    }

    const currentStatus = program.approvalStatus || "approved";
    if (!["pending", "rejected"].includes(currentStatus)) {
      return res.status(403).json({
        success: false,
        message: "Approved programs cannot be edited directly. Contact an admin.",
      });
    }

    if (programName !== undefined && String(programName).trim()) {
      program.programName = String(programName).trim();
    }
    if (serviceId !== undefined) {
      program.serviceId =
        serviceId && mongoose.isValidObjectId(serviceId)
          ? new mongoose.Types.ObjectId(serviceId)
          : program.serviceId;
    }
    if (description !== undefined) {
      program.description = String(description || "").trim();
    }
    if (Array.isArray(goals)) {
      const cleanedGoals = goals
        .map((g) => {
          const title = typeof g === "string" ? g.trim() : String(g?.title || "").trim();
          if (!title) return null;
          return {
            ...(g?._id && mongoose.isValidObjectId(g._id) ? { _id: g._id } : {}),
            title,
            status: g?.status || "pending",
            progress: Number(g?.progress || 0),
          };
        })
        .filter(Boolean);
      program.programGoals = cleanedGoals;
    }

    const wasRejected = currentStatus === "rejected";
    program.approvalStatus = "pending";
    program.rejectionReason = "";
    program.reviewedBy = null;
    program.reviewedAt = null;
    program.resubmittedCount = Number(program.resubmittedCount || 0) + (wasRejected ? 1 : 0);

    await program.save();

    // Notify Admins about updated/resubmitted program request
    try {
      const [admins, childDoc] = await Promise.all([
        User.find({ role: { $in: ["Admin", "Manager"] }, isActive: true })
          .select("_id")
          .lean(),
        User.findById(program.userId).select("fullName").lean(),
      ]);
      const adminIds = admins.map((a) => a._id);
      if (adminIds.length > 0) {
        await sendNotifications({
          recipientIds: adminIds,
          senderId: therapistId,
          title: wasRejected ? "Program Resubmitted for Approval" : "Program Request Updated",
          message: `${req.user?.fullName || "A therapist"} ${wasRejected ? "corrected and resubmitted" : "updated"} "${program.programName}" for ${childDoc?.fullName || "a child"}.`,
          type: "program_approval",
          data: { programId: String(program._id) },
        }).catch(() => {});
      }
    } catch (notifErr) {
      console.log("Resubmit notification skipped:", notifErr?.message);
    }

    return res.status(200).json({
      success: true,
      message: wasRejected
        ? "Program corrected and resubmitted for admin approval."
        : "Program updated and sent for admin approval.",
      program,
    });
  } catch (error) {
    console.error("updateAndResubmitTherapistProgram error:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Failed to update program.",
    });
  }
};

exports.updateGoalProgress = async (req, res) => {
  try {
    const { programId, goalId } = req.params;
    const { progress } = req.body;

    const numericProgress = Number(progress);
    if (isNaN(numericProgress) || numericProgress < 0 || numericProgress > 100) {
      return res.status(400).json({
        success: false,
        message: "Progress must be a number between 0 and 100",
      });
    }

    const updatedProgram = await Program.findOneAndUpdate(
      { _id: programId, "programGoals._id": goalId },
      { $set: { "programGoals.$.progress": numericProgress } },
      { new: true },
    );

    if (!updatedProgram) {
      return res.status(404).json({
        success: false,
        message: "Program or Goal not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Goal progress updated successfully",
      program: updatedProgram,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.deleteProgram = async (req, res) => {
  try {
    const { programId } = req.params;
    const existing = await Program.findById(programId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Program not found",
      });
    }

    const isTherapistActor = String(req.user?.role || "").toLowerCase() === "therapist";
    if (isTherapistActor) {
      if (String(existing.therapistId) !== String(req.user?._id || req.user?.id)) {
        return res.status(403).json({
          success: false,
          message: "You can only delete your own program requests.",
        });
      }
      if (!["pending", "rejected"].includes(existing.approvalStatus || "approved")) {
        return res.status(403).json({
          success: false,
          message: "Approved programs cannot be deleted by therapists.",
        });
      }
    }

    await Program.findByIdAndDelete(programId);

    return res.status(200).json({
      success: true,
      message: "Program removed",
      programId,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.deleteGoal = async (req, res) => {
  try {
    const { programId, goalId } = req.params;
    const existing = await Program.findById(programId);

    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Program not found",
      });
    }

    const isTherapistActor = String(req.user?.role || "").toLowerCase() === "therapist";
    if (isTherapistActor) {
      if (String(existing.therapistId) !== String(req.user?._id || req.user?.id)) {
        return res.status(403).json({
          success: false,
          message: "You can only modify your own program requests.",
        });
      }
      if (!["pending", "rejected"].includes(existing.approvalStatus || "approved")) {
        return res.status(403).json({
          success: false,
          message: "Goals on approved programs cannot be deleted by therapists.",
        });
      }
    }

    const updatedProgram = await Program.findByIdAndUpdate(
      programId,
      { $pull: { programGoals: { _id: goalId } } },
      { new: true },
    );

    return res.status(200).json({
      success: true,
      message: "Goal deleted successfully",
      programId,
      goalId,
      program: updatedProgram,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.getChildSessionStats = async (req, res) => {
  try {
    const { childId } = req.params;
    const therapistId = req.query.therapistId
      || req.user?._id
      || req.user?.id;

    if (!therapistId || !childId) {
      return res.status(400).json({
        success: false,
        message: "Therapist ID and child ID are required",
      });
    }

    if (
      !mongoose.Types.ObjectId.isValid(therapistId)
      || !mongoose.Types.ObjectId.isValid(childId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapist ID or child ID",
      });
    }

    const schedules = await Scheduling.find({
      therapistId,
      "appointments.children.childId": childId,
    }).lean();

    const now = new Date();

    let nextSession = null;
    let nextSessionDateTime = null;
    let completedCount = 0;
    let totalFinishedCount = 0;

    schedules.forEach((schedule) => {
      (schedule.appointments || []).forEach((appointment) => {
        if (INACTIVE_SESSION_TYPES.includes(appointment.sessionType)) {
          return;
        }
        const childEntry = (appointment.children || []).find(
          (entry) => String(entry.childId) === String(childId),
        );

        if (!childEntry) {
          return;
        }

        const appointmentDate = new Date(
          appointment.date,
        );

        if (
          Number.isNaN(
            appointmentDate.getTime(),
          )
        ) {
          return;
        }

        const startDateTime = new Date(
          appointmentDate,
        );

        if (appointment.startTime) {
          const [hours, minutes] = appointment.startTime
            .split(":")
            .map(Number);

          startDateTime.setHours(
            hours || 0,
            minutes || 0,
            0,
            0,
          );
        }

        const endDateTime = new Date(
          appointmentDate,
        );

        if (appointment.endTime) {
          const [hours, minutes] = appointment.endTime
            .split(":")
            .map(Number);

          endDateTime.setHours(
            hours || 0,
            minutes || 0,
            0,
            0,
          );
        } else {
          endDateTime.setTime(
            startDateTime.getTime(),
          );
        }

        if (startDateTime >= now) {
          if (
            !nextSessionDateTime
            || startDateTime < nextSessionDateTime
          ) {
            nextSessionDateTime = startDateTime;

            nextSession = {
              appointmentId: String(
                appointment._id,
              ),
              date: appointment.date,
              startTime: appointment.startTime || "",
              endTime: appointment.endTime || "",
              attendanceStatus: childEntry.attendance_status
                || "Pending",
            };
          }
        }

        if (endDateTime <= now) {
          totalFinishedCount++;

          if (
            childEntry.attendance_status
              === "Complete"
          ) {
            completedCount++;
          }
        }
      });
    });

    const attendancePercentage = totalFinishedCount > 0
      ? Math.round(
        (
          completedCount
          / totalFinishedCount
        ) * 100,
      )
      : 0;

    return res.status(200).json({
      success: true,
      data: {
        nextSession,
        attendancePercentage,
        completedSessions: completedCount,
        totalFinishedSessions: totalFinishedCount,
      },
    });
  } catch (error) {
    console.error(
      "getChildSessionStats error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.getFeedbackManagementData = async (req, res) => {
  try {
    const rawTherapistId = req.user?._id || req.user?.id;
    const { childId } = req.params;
    const {
      dateFilter = "all",
      fromDate = "",
      toDate = "",
      monthRange,
    } = req.query;

    if (!rawTherapistId || !mongoose.Types.ObjectId.isValid(rawTherapistId)) {
      return res.status(400).json({
        success: false,
        message: "Valid therapist ID is required",
      });
    }

    const therapistId = new mongoose.Types.ObjectId(rawTherapistId);
    const isAllChildren = !childId || String(childId).toLowerCase() === "all";

    if (!isAllChildren && !mongoose.Types.ObjectId.isValid(childId)) {
      return res.status(400).json({
        success: false,
        message: "Valid child ID is required",
      });
    }

    const toLocalDateKey = (d) =>
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(d);

    const shiftDateKey = (key, days) => {
      const [y, m, d] = key.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d + days));
      return dt.toISOString().slice(0, 10);
    };

    const todayKey = toLocalDateKey(new Date());
    const normalizedFilter = String(dateFilter || "all").toLowerCase();

    let rangeStart = null; 
    let rangeEnd = null;   

    if (normalizedFilter === "today") {
      rangeStart = todayKey;
      rangeEnd = todayKey;
    } else if (normalizedFilter === "yesterday") {
      const yKey = shiftDateKey(todayKey, -1);
      rangeStart = yKey;
      rangeEnd = yKey;
    } else if (normalizedFilter === "this_week") {
      const [y, m, d] = todayKey.split("-").map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); 
      const diffToMonday = dow === 0 ? -6 : 1 - dow;
      rangeStart = shiftDateKey(todayKey, diffToMonday);
      rangeEnd = shiftDateKey(rangeStart, 6);
    } else if (normalizedFilter === "custom") {
      const validKey = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
      if (validKey(fromDate) && validKey(toDate)) {
        rangeStart = fromDate <= toDate ? fromDate : toDate;
        rangeEnd = fromDate <= toDate ? toDate : fromDate;
      } else if (validKey(fromDate)) {
        rangeStart = fromDate;
        rangeEnd = fromDate;
      } else if (validKey(toDate)) {
        rangeStart = toDate;
        rangeEnd = toDate;
      }
    }

    const scheduleQuery = { therapistId };

    if (rangeStart && rangeEnd) {
      const ymPairs = [];
      let curY = Number(rangeStart.slice(0, 4));
      let curM = Number(rangeStart.slice(5, 7));
      const endY = Number(rangeEnd.slice(0, 4));
      const endM = Number(rangeEnd.slice(5, 7));

      while (curY < endY || (curY === endY && curM <= endM)) {
        ymPairs.push({ year: curY, month: curM });
        curM += 1;
        if (curM > 12) {
          curM = 1;
          curY += 1;
        }
      }
      if (ymPairs.length) {
        scheduleQuery.$or = ymPairs;
      }
    } else if (monthRange && monthRange !== "All Months") {
      const monthMap = {
        january: 1, february: 2, march: 3, april: 4,
        may: 5, june: 6, july: 7, august: 8,
        september: 9, october: 10, november: 11, december: 12,
      };
      const [startName, endName] = monthRange
        .split("-")
        .map((item) => item.trim().toLowerCase());
      const startMonth = monthMap[startName];
      const endMonth = monthMap[endName] || startMonth;
      const targetMonths = [];
      if (startMonth && endMonth) {
        for (let m = startMonth; m <= endMonth; m++) targetMonths.push(m);
      }
      scheduleQuery.year = new Date().getFullYear();
      if (targetMonths.length) scheduleQuery.month = { $in: targetMonths };
    }

    const schedules = await Scheduling.find(scheduleQuery)
      .populate(
        "appointments.children.childId",
        "fullName name email phone fatherName parentName profileImage",
      )
      .lean();

    const feedbackQuery = { therapistId };
    if (!isAllChildren) {
      feedbackQuery.childId = new mongoose.Types.ObjectId(childId);
    }

    const feedbacks = await Feedback.find(feedbackQuery).lean();
    const feedbackMap = new Map();
    feedbacks.forEach((feedback) => {
      if (!feedback.appointmentId) return;
      feedbackMap.set(`${String(feedback.appointmentId)}-${String(feedback.childId)}`, feedback);
    });

    const allChildIds = new Set();
    schedules.forEach((schedule) => {
      (schedule.appointments || []).forEach((appointment) => {
        (appointment.children || []).forEach((childEntry) => {
          const id = childEntry.childId?._id || childEntry.childId;
          if (id) allChildIds.add(String(id));
        });
      });
    });

    const programs = await Program.find({
      userId: { $in: Array.from(allChildIds) },
      therapistId,
      approvalStatus: { $in: ["approved", null] },
    })
      .select("userId programName")
      .lean();

    const programMap = new Map();
    programs.forEach((program) => {
      programMap.set(String(program.userId), program.programName);
    });

    const childrenMap = new Map();
    let totalSessions = 0;
    let totalFeedbackDone = 0;

    schedules.forEach((schedule) => {
      (schedule.appointments || []).forEach((appointment) => {
        if (INACTIVE_SESSION_TYPES.includes(appointment.sessionType)) return;
        const appointmentId = String(appointment._id);
        const dateObj = new Date(appointment.date);
        if (Number.isNaN(dateObj.getTime())) return;

        const apDateKey = dateObj.toISOString().slice(0, 10);

        if (rangeStart && apDateKey < rangeStart) return;
        if (rangeEnd && apDateKey > rangeEnd) return;

        (appointment.children || []).forEach((childEntry) => {
          const child = childEntry.childId;
          if (!child) return;

          const currentChildId = String(child._id || child);
          if (!isAllChildren && currentChildId !== String(childId)) return;

          if (!childrenMap.has(currentChildId)) {
            childrenMap.set(currentChildId, {
              id: currentChildId,
              name: child.fullName || child.name || "N/A",
              email: child.email || "N/A",
              phone: child.phone || "N/A",
              fatherName: child.fatherName || child.parentName || "",
              profileImage: child.profileImage || "",
              sessions: [],
            });
          }

          const feedback = feedbackMap.get(`${appointmentId}-${currentChildId}`) || null;
          const isDone =
            typeof feedback?.notes === "string" && feedback.notes.trim().length > 0;

          const formattedDate = dateObj
            .toLocaleString("en-US", { month: "short", day: "2-digit", timeZone: "UTC" })
            .toUpperCase();

          const category =
            programMap.get(currentChildId) || appointment.category || "GENERAL";

          totalSessions++;
          if (isDone) totalFeedbackDone++;

          childrenMap.get(currentChildId).sessions.push({
            id: appointmentId,
            appointmentId,
            childId: currentChildId,
            name: child.fullName || child.name || "N/A",
            time: appointment.startTime || "",
            startTime: appointment.startTime || "",
            endTime: appointment.endTime || "",
            rawDate: appointment.date,
            dateKey: apDateKey,
            date: formattedDate,
            attendanceStatus: childEntry.attendance_status || "Pending",
            category,
            isDone,
            feedbackDetails: isDone
              ? {
                  id: String(feedback._id),
                  notes: feedback.notes,
                  rating: feedback.rating || 0,
                  category: feedback.category || category,
                  mood: feedback.mood || "",
                  isVisibleToParent: feedback.isVisibleToParent !== false,
                  replies: feedback.replies || [],
                }
              : null,
          });
        });
      });
    });

    const data = Array.from(childrenMap.values());

    data.forEach((child) => {
      child.sessions.sort((a, b) => {
        const keyCmp = String(b.dateKey || "").localeCompare(String(a.dateKey || ""));
        if (keyCmp !== 0) return keyCmp;
        return String(b.startTime || "").localeCompare(String(a.startTime || ""));
      });
    });

    return res.status(200).json({
      success: true,
      stats: {
        totalChildren: data.length,
        totalSessions,
        totalFeedbackDone,
      },
      data,
    });
  } catch (error) {
    console.error("getFeedbackManagementData error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.createFeedback = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    const {
      childId,
      appointmentId,
      category,
      notes,
      mood,
      isVisibleToParent,
      rating,
    } = req.body;

    if (
      !therapistId
      || !childId
      || !appointmentId
    ) {
      return res.status(400).json({
        success: false,
        message: "Therapist ID, child ID and appointment ID are required",
      });
    }

    if (
      !mongoose.Types.ObjectId.isValid(
        childId,
      )
      || !mongoose.Types.ObjectId.isValid(
        appointmentId,
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid child or appointment ID",
      });
    }

    if (!notes?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Feedback notes are required",
      });
    }

    const schedule = await Scheduling.findOne({
      therapistId,
      appointments: {
        $elemMatch: {
          _id: appointmentId,
          "children.childId": childId,
        },
      },
    }).lean();

    if (!schedule) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found for this child",
      });
    }

    let feedback = await Feedback.findOne({
      therapistId,
      childId,
      appointmentId: String(appointmentId),
    });

    if (feedback) {
      const hasTherapistFeedback = typeof feedback.notes
          === "string"
        && feedback.notes
            .trim()
            .length > 0;

      if (hasTherapistFeedback) {
        return res.status(409).json({
          success: false,
          message: "Feedback already exists for this session",
        });
      }

      feedback.notes = notes.trim();

      feedback.category = category?.trim()
        || feedback.category
        || "GENERAL";

      feedback.mood = mood
        || feedback.mood
        || "Happy";

      feedback.rating = Number(rating)
        || feedback.rating
        || 5;

      feedback.isVisibleToParent = isVisibleToParent
          !== undefined
        ? isVisibleToParent
        : true;

      await feedback.save();

      return res.status(200).json({
        success: true,
        message: "Feedback added successfully",
        data: feedback,
      });
    }

    feedback = await Feedback.create({
      therapistId,
      childId,
      appointmentId: String(appointmentId),
      category: category?.trim()
        || "GENERAL",
      notes: notes.trim(),
      mood: mood || "Happy",
      rating: Number(rating)
        || 5,
      isVisibleToParent: isVisibleToParent
          !== undefined
        ? isVisibleToParent
        : true,
      replies: [],
    });

    return res.status(201).json({
      success: true,
      message: "Feedback created successfully",
      data: feedback,
    });
  } catch (error) {
    console.error(
      "createFeedback error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const APP_TIME_ZONE = "Asia/Karachi";

const formatAppDate = (value) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);

  const get = (type) =>
    parts.find((part) => part.type === type)?.value;

  return `${get("year")}-${get("month")}-${get("day")}`;
};

const appointmentDateKey = (value) => {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString().slice(0, 10);
};

const validDateKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime())
    && date.toISOString().slice(0, 10) === value;
};

const addCalendarDays = (dateKey, count) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);

  return date.toISOString().slice(0, 10);
};

const normalizeStatus = (value) => {
  if (value === "Complete" || value === "Present") {
    return "Present";
  }

  if (value === "Absent") return "Absent";

  return "Pending";
};

const emptySummary = () => ({
  total: 0,
  present: 0,
  absent: 0,
  pending: 0,
});

// exports.getAttendance = async (req, res) => {
//   try {
//     const therapistId = req.user?._id || req.user?.id;

//     const {
//       year,
//       month,
//       mode = "today",
//       date,
//       childId,
//     } = req.query;

//     if (!mongoose.isValidObjectId(therapistId)) {
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized therapist.",
//       });
//     }

//     const selectedMode = String(mode).toLowerCase();

//     if (
//       !["today", "tomorrow", "week", "month"].includes(
//         selectedMode
//       )
//     ) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid attendance mode.",
//       });
//     }

//     if (childId && !mongoose.isValidObjectId(childId)) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid child ID.",
//       });
//     }

//     // ==========================================
//     // 1. SELECT DATE
//     // ==========================================

//     const today = formatAppDate(new Date());

//     let selectedDate;

//     if (date !== undefined) {
//       selectedDate = String(date);

//       if (!validDateKey(selectedDate)) {
//         return res.status(400).json({
//           success: false,
//           message: "Invalid date. Use YYYY-MM-DD.",
//         });
//       }
//     } else if (selectedMode === "tomorrow") {
//       selectedDate = addCalendarDays(today, 1);
//     } else {
//       selectedDate = today;
//     }

//     const selectedYear = Number(
//       selectedDate.slice(0, 4)
//     );

//     const selectedMonth = Number(
//       selectedDate.slice(5, 7)
//     );

//     // Optional validation for supplied year/month.
//     if (
//       (year !== undefined &&
//         (!Number.isInteger(Number(year)) ||
//           Number(year) < 1)) ||
//       (month !== undefined &&
//         (!Number.isInteger(Number(month)) ||
//           Number(month) < 1 ||
//           Number(month) > 12))
//     ) {
//       return res.status(400).json({
//         success: false,
//         message: "Invalid year or month.",
//       });
//     }

//     // ==========================================
//     // 2. GET THERAPIST ASSIGNMENT
//     // ==========================================

//     const assignment = await TherapistAssignment.findOne({
//       therapistId: new mongoose.Types.ObjectId(
//         therapistId
//       ),
//     }).lean();

//     const assignedChildIds = assignment?.childIds || [];

//     const assignedSet = new Set(
//       assignedChildIds.map(String)
//     );

//     if (childId && !assignedSet.has(String(childId))) {
//       return res.status(403).json({
//         success: false,
//         message: "Child is not assigned to this therapist.",
//       });
//     }

//     if (assignedChildIds.length === 0) {
//       return res.status(200).json({
//         success: true,
//         message: "No assigned children found.",
//         mode: selectedMode,
//         selectedDate,
//         count: 0,
//         summary: emptySummary(),
//         data: [],
//       });
//     }

//     // ==========================================
//     // 3. FETCH ASSIGNED CHILDREN
//     // ==========================================

//     const childQuery = {
//       _id: {
//         $in: assignedChildIds,
//       },
//       isActive: true,
//     };

//     if (childId) {
//       childQuery._id = new mongoose.Types.ObjectId(
//         childId
//       );
//     }

//     const children = await User.find(childQuery)
//       .select(
//         "_id fullName name profileImage fatherName parentName"
//       )
//       .lean();

//     if (children.length === 0) {
//       return res.status(200).json({
//         success: true,
//         message: "No active assigned children found.",
//         mode: selectedMode,
//         selectedDate,
//         count: 0,
//         summary: emptySummary(),
//         data: [],
//       });
//     }

//     const childMap = new Map(
//       children.map((child) => [
//         String(child._id),
//         child,
//       ])
//     );

//     // ==========================================
//     // 4. GET SELECTED DATE SCHEDULES
//     // ==========================================

//     const schedules = await Scheduling.find({
//       therapistId: new mongoose.Types.ObjectId(
//         therapistId
//       ),
//       year: selectedYear,
//       month: selectedMonth,
//     })
//       .select(
//         "_id therapistId year month appointments"
//       )
//       .lean();

//     // ==========================================
//     // 5. RETURN ONLY SCHEDULED CHILDREN
//     // ==========================================

//     const data = [];

//     for (const schedule of schedules) {
//       for (const appointment of (
//         schedule.appointments || []
//       )) {
//         const currentDate = appointmentDateKey(
//           appointment.date
//         );

//         // Skip appointments on other dates.
//         if (currentDate !== selectedDate) {
//           continue;
//         }

//         for (const childEntry of (
//           appointment.children || []
//         )) {
//           const currentChildId = String(
//             childEntry.childId?._id ||
//             childEntry.childId ||
//             ""
//           );

//           // Only assigned and active children.
//           const child = childMap.get(currentChildId);

//           if (!child) continue;

//           data.push({
//             attendanceId: String(schedule._id),

//             appointmentId: String(
//               appointment._id
//             ),

//             childAttendanceId: childEntry._id
//               ? String(childEntry._id)
//               : null,

//             childId: String(child._id),

//             childName:
//               child.fullName ||
//               child.name ||
//               "Unknown Child",

//             fatherName: child.fatherName || "",
//             parentName: child.parentName || "",
//             profileImage: child.profileImage || "",

//             date: selectedDate,

//             startTime:
//               appointment.startTime || "",

//             endTime:
//               appointment.endTime || "",

//             isScheduled: true,

//             attendanceStatus: normalizeStatus(
//               childEntry.attendance_status
//             ),
//           });
//         }
//       }
//     }

//     // ==========================================
//     // 6. SORT BY TIME
//     // ==========================================

//     data.sort((a, b) => {
//       const timeCompare = String(
//         a.startTime
//       ).localeCompare(String(b.startTime));

//       if (timeCompare !== 0) return timeCompare;

//       return a.childName.localeCompare(
//         b.childName
//       );
//     });

//     // ==========================================
//     // 7. SUMMARY
//     // ==========================================

//     const summary = {
//       total: data.length,

//       present: data.filter(
//         (item) =>
//           item.attendanceStatus === "Present"
//       ).length,

//       absent: data.filter(
//         (item) =>
//           item.attendanceStatus === "Absent"
//       ).length,

//       pending: data.filter(
//         (item) =>
//           item.attendanceStatus === "Pending"
//       ).length,
//     };

//     return res.status(200).json({
//       success: true,
//       message: "Attendance fetched successfully.",
//       mode: selectedMode,
//       selectedDate,
//       count: data.length,
//       summary,
//       data,
//     });
//   } catch (error) {
//     console.error("getAttendance error:", error);

//     return res.status(500).json({
//       success: false,
//       message: "Failed to fetch attendance.",
//       error: error.message,
//     });
//   }
// };




// exports.getAttendance = async (req, res) => {
//   try {
//     const therapistId = req.user?._id || req.user?.id;
//     const {
//       childId,
//       year,
//       month,
//       filter,
//     } = req.query;

//     if (!therapistId) {
//       return res.status(401).json({
//         success: false,
//         message: "Unauthorized",
//       });
//     }

//     const isTodayFilter = filter === "true"
//       || filter === true;

//     const now = new Date();

//     const query = {
//       therapistId,
//     };

//     if (isTodayFilter) {
//       query.year = now.getFullYear();
//       query.month = now.getMonth() + 1;
//     } else {
//       if (year) {
//         query.year = Number(year);
//       }

//       if (month) {
//         query.month = Number(month);
//       }
//     }

//     const schedules = await Scheduling.find(query)
//       .populate(
//         "appointments.children.childId",
//         "fullName name fatherName parentName profileImage",
//       )
//       .lean();

//     const data = [];

//     schedules.forEach((schedule) => {
//       (schedule.appointments || []).forEach((appointment) => {
//         const appointmentDate = new Date(
//           appointment.date,
//         );

//         if (
//           Number.isNaN(
//             appointmentDate.getTime(),
//           )
//         ) {
//           return;
//         }

//         if (isTodayFilter) {
//           const isToday = appointmentDate.getFullYear()
//               === now.getFullYear()
//             && appointmentDate.getMonth()
//               === now.getMonth()
//             && appointmentDate.getDate()
//               === now.getDate();

//           if (!isToday) {
//             return;
//           }
//         }

//         (appointment.children || []).forEach((childEntry) => {
//           const child = childEntry.childId;

//           if (!child) {
//             return;
//           }

//           const currentChildId = String(
//             child._id || child,
//           );

//           if (
//             childId
//             && currentChildId !== String(childId)
//           ) {
//             return;
//           }

//           data.push({
//             attendanceId: String(
//               schedule._id,
//             ),
//             appointmentId: String(
//               appointment._id,
//             ),
//             childAttendanceId: childEntry._id
//               ? String(childEntry._id)
//               : null,
//             childId: currentChildId,
//             childName: child.fullName
//               || child.name
//               || "Unknown Child",
//             fatherName: child.fatherName || "",
//             parentName: child.parentName || "",
//             profileImage: child.profileImage || "",
//             date: appointment.date,
//             startTime: appointment.startTime || "",
//             endTime: appointment.endTime || "",
//             attendanceStatus: childEntry.attendance_status
//               || "Pending",
//           });
//         });
//       });
//     });

//     data.sort((a, b) => {
//       const dateA = new Date(a.date);
//       const dateB = new Date(b.date);

//       if (a.startTime) {
//         const [hours, minutes] = a.startTime
//           .split(":")
//           .map(Number);

//         dateA.setHours(
//           hours || 0,
//           minutes || 0,
//           0,
//           0,
//         );
//       }

//       if (b.startTime) {
//         const [hours, minutes] = b.startTime
//           .split(":")
//           .map(Number);

//         dateB.setHours(
//           hours || 0,
//           minutes || 0,
//           0,
//           0,
//         );
//       }

//       return dateA.getTime()
//         - dateB.getTime();
//     });

//     return res.status(200).json({
//       success: true,
//       count: data.length,
//       data,
//     });
//   } catch (error) {
//     console.error(
//       "getAttendance error:",
//       error,
//     );

//     return res.status(500).json({
//       success: false,
//       message: error.message,
//     });
//   }
// };

exports.getAttendance = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    const {
      year,
      month,
      mode = "today",
      date,
      childId,
      attendanceType = "child",
    } = req.query;

    if (!mongoose.isValidObjectId(therapistId)) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized therapist.",
      });
    }

    // ==========================================
    // 1. VALIDATE ATTENDANCE TYPE
    // ==========================================

    const selectedAttendanceType = String(
      attendanceType
    ).toLowerCase();

    if (!["child", "therapist"].includes(selectedAttendanceType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance type. Use child or therapist.",
      });
    }

    const selectedMode = String(mode).toLowerCase();

    if (!["today", "tomorrow", "week", "month"].includes(selectedMode)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance mode.",
      });
    }

    if (
      selectedAttendanceType === "therapist" &&
      childId
    ) {
      return res.status(400).json({
        success: false,
        message: "Child filter is not supported for therapist attendance.",
      });
    }

    if (childId && !mongoose.isValidObjectId(childId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid child ID.",
      });
    }

    // ==========================================
    // 2. SELECT DATE
    // ==========================================

    const today = formatAppDate(new Date());

    let selectedDate;

    if (date !== undefined) {
      selectedDate = String(date);

      if (!validDateKey(selectedDate)) {
        return res.status(400).json({
          success: false,
          message: "Invalid date. Use YYYY-MM-DD.",
        });
      }
    } else if (selectedMode === "tomorrow") {
      selectedDate = addCalendarDays(today, 1);
    } else {
      selectedDate = today;
    }

    const selectedYear = Number(selectedDate.slice(0, 4));
    const selectedMonth = Number(selectedDate.slice(5, 7));

    if (
      (year !== undefined &&
        (!Number.isInteger(Number(year)) ||
          Number(year) < 1)) ||
      (month !== undefined &&
        (!Number.isInteger(Number(month)) ||
          Number(month) < 1 ||
          Number(month) > 12))
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid year or month.",
      });
    }

    // ==========================================
    // 3. GET THERAPIST ASSIGNMENT
    // ==========================================

    const assignments = await TherapistAssignment.find({
      therapistId: new mongoose.Types.ObjectId(therapistId),
    }).select("childIds").lean();

    const assignedChildIds = [
      ...new Set(assignments.flatMap((a) => (a.childIds || []).map(String))),
    ];

    const assignedSet = new Set(
      assignedChildIds.map(String)
    );

    if (childId && !assignedSet.has(String(childId))) {
      return res.status(403).json({
        success: false,
        message: "Child is not assigned to this therapist.",
      });
    }

    if (assignedChildIds.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No assigned children found.",
        mode: selectedMode,
        attendanceType: selectedAttendanceType,
        selectedDate,
        count: 0,
        summary: emptySummary(),
        data: [],
      });
    }

    // ==========================================
    // 4. FETCH ASSIGNED CHILDREN
    // ==========================================

    const childQuery = {
      _id: {
        $in: assignedChildIds,
      },
      isActive: true,
    };

    if (childId) {
      childQuery._id = new mongoose.Types.ObjectId(childId);
    }

    const children = await User.find(childQuery)
      .select(
        "_id fullName name profileImage fatherName parentName"
      )
      .lean();

    if (children.length === 0) {
      return res.status(200).json({
        success: true,
        message: "No active assigned children found.",
        mode: selectedMode,
        attendanceType: selectedAttendanceType,
        selectedDate,
        count: 0,
        summary: emptySummary(),
        data: [],
      });
    }

    const childMap = new Map(
      children.map((child) => [
        String(child._id),
        child,
      ])
    );

    // ==========================================
    // 5. GET SCHEDULES
    // ==========================================

    const schedules = await Scheduling.find({
      therapistId: new mongoose.Types.ObjectId(therapistId),
      year: selectedYear,
      month: selectedMonth,
    })
      .select("_id therapistId year month appointments")
      .populate({ path: "appointments.batchId", select: "batchName", model: Batch })
      .lean();

    // ==========================================
    // 6. BUILD ATTENDANCE RESPONSE
    // ==========================================

    const data = [];

    for (const schedule of schedules) {
      for (const appointment of schedule.appointments || []) {
        const currentDate = appointmentDateKey(
          appointment.date
        );

        if (currentDate !== selectedDate) {
          continue;
        }

        const validChildren = [];

        for (const childEntry of appointment.children || []) {
          const currentChildId = String(
            childEntry.childId?._id ||
            childEntry.childId ||
            ""
          );

          const child = childMap.get(currentChildId);

          if (!child) continue;

          validChildren.push({
            childEntry,
            child,
          });
        }

        // Skip appointments without assigned active children.
        if (validChildren.length === 0) {
          continue;
        }

        // ==========================================
        // THERAPIST ATTENDANCE
        // One record per appointment.
        // ==========================================

        if (selectedAttendanceType === "therapist") {
          const therapistStatus = String(
            appointment.therapist_attendance || "pending"
          ).toLowerCase();

          const childNames = validChildren.map(
            ({ child }) =>
              child.fullName ||
              child.name ||
              "Unknown Child"
          );

          data.push({
            attendanceId: String(schedule._id),

            appointmentId: String(appointment._id),

            date: selectedDate,

            startTime: appointment.startTime || "",
            endTime: appointment.endTime || "",

            isScheduled: true,

            // Appointment-level attendance
            therapistAttendance: therapistStatus,

            therapistAttendanceMarkedAt:
              appointment.therapist_attendance_marked_at ||
              null,

            // Children belonging to this appointment
            childIds: validChildren.map(({ child }) =>
              String(child._id)
            ),
            childNames,
            childrenCount: validChildren.length,
            isMultiChild: validChildren.length > 1,
            sessionType: appointment.sessionType || "regular",
            sessionCategory: appointment.type || null,
            batchName: appointment.batchId?.batchName || null,

            childName: childNames.join(", "),

            // Not used for therapist attendance updates
            childId: null,
            profileImage: "",
          });

          continue;
        }

        // ==========================================
        // CHILD ATTENDANCE
        // One record per child.
        // ==========================================

        for (const { childEntry, child } of validChildren) {
          data.push({
            attendanceId: String(schedule._id),

            appointmentId: String(appointment._id),

            childAttendanceId: childEntry._id
              ? String(childEntry._id)
              : null,

            childId: String(child._id),
            childrenCount: validChildren.length,
            isMultiChild: validChildren.length > 1,

            childName:
              child.fullName ||
              child.name ||
              "Unknown Child",

            fatherName: child.fatherName || "",
            parentName: child.parentName || "",
            profileImage: child.profileImage || "",

            date: selectedDate,

            startTime: appointment.startTime || "",
            endTime: appointment.endTime || "",

            isScheduled: true,

            attendanceStatus: normalizeStatus(
              childEntry.attendance_status
            ),

            sessionType: appointment.sessionType || "regular",
            sessionCategory: appointment.type || null,
            batchName: appointment.batchId?.batchName || null,

            // Also return therapist attendance information.
            therapistAttendance: String(
              appointment.therapist_attendance || "pending"
            ).toLowerCase(),

            therapistAttendanceMarkedAt:
              appointment.therapist_attendance_marked_at ||
              null,
          });
        }
      }
    }

    // ==========================================
    // 7. SORT BY TIME
    // ==========================================

    data.sort((a, b) => {
      const timeCompare = String(a.startTime).localeCompare(
        String(b.startTime)
      );

      if (timeCompare !== 0) return timeCompare;

      return String(a.childName).localeCompare(
        String(b.childName)
      );
    });

    // ==========================================
    // 8. SUMMARY
    // ==========================================

    let summary;

    if (selectedAttendanceType === "therapist") {
      summary = {
        total: data.length,

        present: data.filter(
          (item) => item.therapistAttendance === "present"
        ).length,

        absent: data.filter(
          (item) => item.therapistAttendance === "absent"
        ).length,

        pending: data.filter(
          (item) => item.therapistAttendance === "pending"
        ).length,

        cancelled: data.filter(
          (item) => item.therapistAttendance === "cancel"
        ).length,

        postponed: data.filter(
          (item) => item.therapistAttendance === "postpond" || item.therapistAttendance === "postponed"
        ).length,
      };
    } else {
      summary = {
        total: data.length,

        present: data.filter(
          (item) => item.attendanceStatus === "Present"
        ).length,

        absent: data.filter(
          (item) => item.attendanceStatus === "Absent"
        ).length,

        pending: data.filter(
          (item) => item.attendanceStatus === "Pending"
        ).length,
      };
    }

    // ==========================================
    // 9. RESPONSE
    // ==========================================

    return res.status(200).json({
      success: true,
      message: "Attendance fetched successfully.",
      mode: selectedMode,
      attendanceType: selectedAttendanceType,
      selectedDate,
      count: data.length,
      summary,
      data,
    });

  } catch (error) {
    console.error("getAttendance error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to fetch attendance.",
      error: error.message,
    });
  }
};
const CHILD_DB_STATUS_MAP = {
  present: "Complete",
  absent: "Absent",
  pending: "Pending",
};

const deriveTherapistAttendanceFromChildren = (children = [], currentTherapistStatus = "pending") => {
  if (!children.length) return "pending";
  const statuses = children.map((c) => String(c.attendance_status || "Pending"));
  if (statuses.some((s) => s === "Complete" || s === "Present")) return "present";
  if (children.length > 1 && String(currentTherapistStatus || "").toLowerCase() === "present") {
    return "present";
  }
  if (statuses.every((s) => s === "Absent")) return "absent";
  return "pending";
};

exports.updateAttendanceStatus = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { attendanceId, appointmentId, childId, status } = req.body;

    if (!attendanceId || !appointmentId || !childId || !status) {
      return res.status(400).json({
        success: false,
        message: "attendanceId, appointmentId, childId and status are required",
      });
    }

    const dbStatus = status === "Present" ? "Complete" : status;

    if (!["Complete", "Absent", "Pending"].includes(dbStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendance status",
      });
    }

    if (dbStatus !== "Complete" && await hasPaidSessionInvoice({ appointmentId, childId })) {
      return res.status(409).json({
        success: false,
        message: "Cannot change attendance because payment has already been recorded for this session's invoice.",
      });
    }

    // Load current appointment so we can sync therapist_attendance atomically
    const existingDoc = await Scheduling.findOne({ _id: attendanceId, therapistId })
      .select("appointments")
      .lean();
    const existingAp = existingDoc?.appointments?.find(
      (a) => String(a._id) === String(appointmentId)
    );

    if (!existingAp) {
      return res.status(404).json({
        success: false,
        message: "Attendance record not found",
      });
    }
    if (["cancel", "postponed"].includes(existingAp.sessionType)) {
      console.log(existingAp,"existingAp");
      return res.status(400).json({
        success: false,
        message: "Cancelled or postponed sessions cannot be marked.",
      });
    }

    const apDateKey = appointmentDateKey(existingAp.date);
    const { todayKey, nowMinutes } = getClinicNowParts("Asia/Karachi");
    const { weekStartKey, weekEndKey } = getCurrentWeekRange(todayKey);

    if (apDateKey > todayKey) {
      return res.status(400).json({
        success: false,
        message: "You cannot mark attendance for tomorrow or future appointments.",
      });
    }

    if (apDateKey < weekStartKey || apDateKey > weekEndKey) {
      return res.status(400).json({
        success: false,
        message: "Attendance can only be updated for the current week (Monday to Sunday).",
      });
    }

    if (apDateKey === todayKey && timeStrToMin(existingAp.startTime) > nowMinutes + 5) {
      return res.status(400).json({
        success: false,
        message: "You cannot mark attendance before the session starts.",
      });
    }

    const updatedChildren = (existingAp.children || []).map((c) =>
      String(c.childId) === String(childId)
        ? { ...c, attendance_status: dbStatus }
        : c
    );
    const syncedTherapistStatus = deriveTherapistAttendanceFromChildren(
      updatedChildren,
      existingAp.therapist_attendance
    );

    const updatedDoc = await Scheduling.findOneAndUpdate(
      { _id: attendanceId, therapistId },
      {
        $set: {
          "appointments.$[appointment].children.$[child].attendance_status": dbStatus,
          "appointments.$[appointment].therapist_attendance": syncedTherapistStatus,
          "appointments.$[appointment].therapist_attendance_marked_at":
            syncedTherapistStatus === "pending" ? null : new Date(),
        },
      },
      {
        arrayFilters: [
          { "appointment._id": appointmentId },
          { "child.childId": childId },
        ],
        returnDocument: "after",
      },
    );

    if (!updatedDoc) {
      return res.status(404).json({
        success: false,
        message: "Attendance record not found",
      });
    }

    const invoiceResult = await handlePerSessionAttendanceInvoice({
      scheduleDoc: updatedDoc,
      appointmentId,
      childId,
      attendanceStatus: dbStatus,
      actorId: therapistId,
    });

    return res.status(200).json({
      success: true,
      message: "Attendance status updated",
      data: updatedDoc,
      therapistAttendance: syncedTherapistStatus,
      invoice: invoiceResult?.invoice || null,
    });
  } catch (error) {
    console.error("updateAttendanceStatus error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.updateTherapistAttendance = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { attendanceId, appointmentId, status } = req.body;

    if (!attendanceId || !appointmentId || !status) {
      return res.status(400).json({
        success: false,
        message: "attendanceId, appointmentId and status are required",
      });
    }

    if (
      !mongoose.isValidObjectId(attendanceId) ||
      !mongoose.isValidObjectId(appointmentId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid attendanceId or appointmentId",
      });
    }

    const nextStatus = String(status).toLowerCase();

    if (!["present", "absent", "pending"].includes(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapist attendance status",
      });
    }

    const schedule = await Scheduling.findOne({ _id: attendanceId, therapistId })
      .select("therapistId appointments")
      .lean();

    const appointment = schedule?.appointments?.find(
      (a) => String(a._id) === String(appointmentId),
    );

    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found",
      });
    }

    const currentStatus = String(
      appointment.therapist_attendance || "pending",
    ).toLowerCase();

    if (
      ["cancel", "postpond", "postponed"].includes(currentStatus) ||
      INACTIVE_SESSION_TYPES.includes(appointment.sessionType)
    ) {
      return res.status(400).json({
        success: false,
        message: "Attendance cannot be changed for a cancelled or postponed appointment.",
      });
    }

    const { todayKey, nowMinutes } = getClinicNowParts("Asia/Karachi");
    const apDateKey = appointmentDateKey(appointment.date);
    const { weekStartKey, weekEndKey } = getCurrentWeekRange(todayKey);

    if (apDateKey > todayKey) {
      return res.status(400).json({
        success: false,
        message: "You cannot mark attendance for tomorrow or future appointments.",
      });
    }
    if (apDateKey < weekStartKey || apDateKey > weekEndKey) {
      return res.status(400).json({
        success: false,
        message: "Attendance can only be updated for the current week (Monday to Sunday).",
      });
    }
    if (apDateKey === todayKey && timeStrToMin(appointment.startTime) > nowMinutes + 5) {
      return res.status(400).json({
        success: false,
        message: "You cannot mark attendance before the session starts.",
      });
    }

    const syncedChildStatus = CHILD_DB_STATUS_MAP[nextStatus];
    const apChildren = appointment.children || [];
    const isMultiChild = apChildren.length > 1;

    // Guard: prevent changing child away from Complete if a paid session invoice exists
    if (syncedChildStatus !== "Complete") {
      for (const c of apChildren) {
        if (await hasPaidSessionInvoice({ appointmentId, childId: c.childId })) {
          return res.status(409).json({
            success: false,
            message: "Cannot change attendance because payment has already been recorded for this session's invoice.",
          });
        }
      }
    }

    const updateQuery =
      isMultiChild && nextStatus === "present"
        ? {
            $set: {
              "appointments.$[a].therapist_attendance": nextStatus,
              "appointments.$[a].therapist_attendance_marked_at": new Date(),
              "appointments.$[a].children.$[c].attendance_status": "Complete",
            },
          }
        : {
            $set: {
              "appointments.$[a].therapist_attendance": nextStatus,
              "appointments.$[a].therapist_attendance_marked_at":
                nextStatus === "pending" ? null : new Date(),
              "appointments.$[a].children.$[].attendance_status": syncedChildStatus,
            },
          };

    const arrayFilters =
      isMultiChild && nextStatus === "present"
        ? [
            { "a._id": new mongoose.Types.ObjectId(appointmentId) },
            { "c.attendance_status": "Pending" },
          ]
        : [{ "a._id": new mongoose.Types.ObjectId(appointmentId) }];

    const updatedDoc = await Scheduling.findOneAndUpdate(
      {
        _id: attendanceId,
        therapistId,
        appointments: {
          $elemMatch: {
            _id: appointmentId,
            therapist_attendance: { $nin: ["cancel", "postpond", "postponed"] },
          },
        },
      },
      updateQuery,
      {
        arrayFilters,
        returnDocument: "after",
      },
    );

    if (!updatedDoc) {
      return res.status(409).json({
        success: false,
        message: "Attendance could not be updated.",
      });
    }

    // Trigger per-session invoice sync for each affected child
    for (const c of apChildren) {
      const targetChildStatus =
        isMultiChild && nextStatus === "present"
          ? (c.attendance_status === "Pending" ? "Complete" : c.attendance_status)
          : syncedChildStatus;
      await handlePerSessionAttendanceInvoice({
        scheduleDoc: updatedDoc,
        appointmentId,
        childId: c.childId,
        attendanceStatus: targetChildStatus,
        actorId: therapistId,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Therapist attendance updated",
      data: {
        attendanceId,
        appointmentId,
        therapistAttendance: nextStatus,
        childAttendance: syncedChildStatus,
      },
    });
  } catch (error) {
    console.error("updateTherapistAttendance error:", error);
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.createLeaveRequest = async (req, res) => {
  try {
    const { leaveType, startDate, endDate, reason, role } = req.body;
    const applicantId = req.user?._id || req.user?.id || req.user?.userId;

    if (!applicantId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized: User ID not found in token payload.",
      });
    }

    if (!leaveType || !startDate || !endDate || !reason) {
      return res.status(400).json({
        success: false,
        message: "Please provide all required fields: leaveType, startDate, endDate, reason",
      });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    const today = new Date();

    today.setHours(0, 0, 0, 0);
    const startWithoutTime = new Date(start);
    startWithoutTime.setHours(0, 0, 0, 0);

    if (startWithoutTime < today) {
      return res.status(400).json({
        success: false,
        message: "Start date cannot be in the past.",
      });
    }

    if (end < start) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be earlier than start date.",
      });
    }

    const userRole = role || req.user.role;
    if (!["Child", "Therapist"].includes(userRole)) {
      return res.status(400).json({
        success: false,
        message: "Invalid role specified. Must be Child or Therapist.",
      });
    }

    const leaveRequest = await LeaveRequest.create({
      applicantId,
      role: userRole,
      leaveType,
      startDate: start,
      endDate: end,
      reason,
    });
    const adminUsers = await User.find({ role: "Admin" }).select("_id");
    const adminIds = adminUsers.map((admin) => String(admin._id));
    if (adminIds.length > 0) {
      await sendNotifications({
        title: "New Leave Request",
        message: `A new leave request has been submitted by a ${userRole}.\nLeave Type: ${leaveType}`,
        type: "Reminder",
        audience: "users",
        users: adminIds,
        createdBy: applicantId,
        sendPush: true,
      });
    }
    return res.status(201).json({
      success: true,
      message: "Leave request submitted successfully",
      data: leaveRequest,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Server Error while submitting leave request",
    });
  }
};

exports.getLeaveRequests = async (req, res) => {
  try {
    const applicantId = req.user._id || req.user.id;

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 5;
    const skip = (page - 1) * limit;

    const totalRequests = await LeaveRequest.countDocuments({ applicantId });

    const requests = await LeaveRequest.find({ applicantId })
      .populate("approved_by", "name fullName email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    return res.status(200).json({
      success: true,
      data: requests,
      pagination: {
        total: totalRequests,
        page,
        limit,
        totalPages: Math.ceil(totalRequests / limit),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message || "Server Error fetching leave requests",
    });
  }
};

exports.getVideosByChild = async (req, res) => {
  try {
    const { childId } = req.params;

    const therapistId = req.user?._id || req.user?.id;

    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication is required.",
      });
    }

    const page = Math.max(
      parseInt(req.query.page) || 1,
      1,
    );

    const limit = Math.min(
      parseInt(req.query.limit) || 2,
      20,
    );

    const skip = (page - 1) * limit;

    const search = (req.query.search || "").trim();

    const filter = {
      childId,
      therapistId,
    };

    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.title = { $regex: escaped, $options: "i" };
    }

    const [videos, totalVideos] = await Promise.all([
      WeeklyVideo.find(filter)
        .populate("childId", "name fullName")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit),

      WeeklyVideo.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(
      totalVideos / limit,
    );

    return res.status(200).json({
      success: true,
      data: videos,
      pagination: {
        page,
        limit,
        totalVideos,
        totalPages,
        hasMore: page < totalPages,
      },
    });
  } catch (error) {
    console.error("Get videos error:", error);

    return res.status(500).json({
      success: false,
      message: error.message
        || "Error fetching videos",
    });
  }
};

exports.createWeeklyVideo = async (req, res) => {
  try {
    const {
      childId,
      tag,
      videoUrl,
      duration,
      title,
      cloudinaryPublicId,
      cloudinaryResourceType,
      videoFormat,
      width,
      height,
      fileSize,
      durationSeconds,
    } = req.body;

    const therapistId = req.user?._id || req.user?.id;
    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication is required.",
      });
    }

    if (!childId) {
      return res.status(400).json({
        success: false,
        message: "childId is required.",
      });
    }

    if (!videoUrl) {
      return res.status(400).json({
        success: false,
        message: "videoUrl is required.",
      });
    }
    const cleanTitle = typeof title === "string" ? title.trim() : "";

    if (!cleanTitle) {
      return res.status(400).json({
        success: false,
        message: "Video title is required.",
      });
    }

    if (cleanTitle.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Title must be 100 characters or less.",
      });
    }

    const video = await WeeklyVideo.create({
      therapistId,
      childId,
      title: title || "Live Session",
      tag: tag || "Live Session",
      videoUrl,
      cloudinaryPublicId: cloudinaryPublicId || null,

      cloudinaryResourceType: cloudinaryResourceType || "video",

      videoFormat: videoFormat || null,

      width: width !== undefined
        ? Number(width)
        : null,

      height: height !== undefined
        ? Number(height)
        : null,

      fileSize: fileSize !== undefined
        ? Number(fileSize)
        : 0,

      duration: duration || "00:00",

      durationSeconds: durationSeconds !== undefined
        ? Number(durationSeconds)
        : 0,
    });

    const populatedVideo = await WeeklyVideo.findById(
      video._id,
    ).populate(
      "childId",
      "name fullName",
    );
    await sendNotifications({
      title: "New Weekly Video Available",
      message: `Your therapist has uploaded a new video for you.\nVideo Title: ${cleanTitle}`,
      type: "Reminder",
      audience: "users",
      users: [String(childId)],
      createdBy: therapistId,
      sendPush: true,
    });
    return res.status(201).json({
      success: true,
      message: "Weekly video saved successfully.",
      data: populatedVideo,
    });
  } catch (error) {
    console.error(
      "Create weekly video error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: error.message
        || "Error saving weekly video.",
    });
  }
};

exports.deleteWeeklyVideo = async (req, res) => {
  try {
    const { id } = req.params;

    const therapistId = req.user?._id || req.user?.id;

    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication is required.",
      });
    }

    const video = await WeeklyVideo.findOne({
      _id: id,
      therapistId,
    });

    if (!video) {
      return res.status(404).json({
        success: false,
        message: "Video not found.",
      });
    }
    const stillUsed = await WeeklyVideo.exists({
      videoUrl: video.videoUrl,
      _id: { $ne: video._id },
    });
    let cloudinaryDeleted = false;

    if (!stillUsed && video.cloudinaryPublicId) {
      try {
        const cloudinaryResult = await cloudinary.uploader.destroy(
          video.cloudinaryPublicId,
          {
            resource_type: video.cloudinaryResourceType || "video",
            type: "upload",
            invalidate: true,
          },
        );

        console.log("Cloudinary delete result:", cloudinaryResult);

        cloudinaryDeleted = cloudinaryResult.result === "ok";

        if (
          cloudinaryResult.result !== "ok" &&
          cloudinaryResult.result !== "not found"
        ) {
          console.warn("Cloudinary asset was not deleted:", cloudinaryResult);
        }
      } catch (cloudinaryError) {
        console.error(
          "Cloudinary delete error:",
          cloudinaryError,
        );

        return res.status(500).json({
          success: false,
          message: "Failed to delete video from Cloudinary.",
          error: cloudinaryError.message,
        });
      }
    }

    await WeeklyVideo.deleteOne({ _id: video._id });

    return res.status(200).json({
      success: true,
      message: "Video deleted successfully.",
      data: {
        id: video._id,
        cloudinaryDeleted,
      },
    });
  } catch (error) {
    console.error(
      "Delete weekly video error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: error.message
        || "Error deleting video.",
    });
  }
};

exports.createQuarterlyReport = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    
    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication required.",
      });
    }

    const {
      userId,
      year,
      quarter,
      programs,
      sentToParents,
      status,
    } = req.body;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "userId is required.",
      });
    }

    if (!year) {
      return res.status(400).json({
        success: false,
        message: "year is required.",
      });
    }

    if (!quarter) {
      return res.status(400).json({
        success: false,
        message: "quarter is required.",
      });
    }

    if (!["Q1", "Q2", "Q3", "Q4"].includes(quarter)) {
      return res.status(400).json({
        success: false,
        message: "Invalid quarter. Use Q1, Q2, Q3 or Q4.",
      });
    }

    if (!Array.isArray(programs)) {
      return res.status(400).json({
        success: false,
        message: "programs must be an array.",
      });
    }

    const cleanPrograms = programs.map((program) => ({
      programId: program.programId,
      programName: program.programName || "",
      goals: Array.isArray(program.goals)
        ? program.goals.map((goal) => ({
          goalId: goal.goalId || null,
          goalName: goal.goalName || "",
        }))
        : [],
      report: program.report || "",
    }));
    const existing = await QuarterlyReport.exists({
      therapistId, userId, year: Number(year), quarter,
    });
    const quarterlyReport = await QuarterlyReport.findOneAndUpdate(
      {
        therapistId,
        userId,
        year: Number(year),
        quarter,
      },
      {
        $set: {
          programs: cleanPrograms,
          sentToParents: typeof sentToParents === "boolean"
            ? sentToParents
            : true,
          status: status || "submitted",
        },
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    );
    try {
      const [therapist, child, admins] = await Promise.all([
        User.findById(therapistId).select("fullName name").lean(),
        User.findById(userId).select("fullName name").lean(),
        User.find({ role: "Admin", isActive: { $ne: false } }).select("_id").lean(),
      ]);

      const therapistName = therapist?.fullName || therapist?.name || "A therapist";
      const childName = child?.fullName || child?.name || "a child";

      if (admins.length) {
        await sendNotifications({
          title: existing ? "Quarterly report updated" : "New quarterly report",
          message: `${therapistName} ${existing ? "updated" : "submitted"} the ${quarter} ${year} report for ${childName}.`,
          type: "General",
          audience: "users",
          users: admins.map((a) => a._id),
          createdBy: therapistId,
          sendPush: true,
        });
      }
    } catch (notifyErr) {
      console.error("Quarterly report notification failed:", notifyErr);
    }
    return res.status(200).json({
      success: true,
      message: "Quarterly report saved successfully.",
      data: quarterlyReport,
    });
  } catch (error) {
    console.error(
      "Create quarterly report error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to save quarterly report.",
      error: error.message,
    });
  }
};

exports.getQuarterlyReport = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication required.",
      });
    }

    const {
      userId,
      year,
      quarter,
    } = req.query;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "userId is required.",
      });
    }

    if (!year) {
      return res.status(400).json({
        success: false,
        message: "year is required.",
      });
    }

    if (!quarter) {
      return res.status(400).json({
        success: false,
        message: "quarter is required.",
      });
    }

    const report = await QuarterlyReport.findOne({
      therapistId,
      userId,
      year: Number(year),
      quarter,
    }).lean();

    if (!report) {
      return res.status(200).json({
        success: true,
        message: "No quarterly report found.",
        data: null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Quarterly report fetched successfully.",
      data: report,
    });
  } catch (error) {
    console.error(
      "Get quarterly report error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch quarterly report.",
      error: error.message,
    });
  }
};

exports.getQuarterlyReportsByChild = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Therapist authentication required.",
      });
    }

    const { userId, year } = req.query;

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "userId is required.",
      });
    }

    const query = {
      therapistId,
      userId,
    };

    if (year) {
      query.year = Number(year);
    }

    const reports = await QuarterlyReport.find(query)
      .sort({
        year: -1,
        quarter: 1,
      })
      .lean();

    return res.status(200).json({
      success: true,
      data: reports,
    });
  } catch (error) {
    console.error(
      "Get child quarterly reports error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to fetch quarterly reports.",
      error: error.message,
    });
  }
};

exports.getFeedbackReplies = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { feedbackId } = req.params;

    if (!feedbackId) {
      return res.status(400).json({
        success: false,
        message: "Feedback ID is required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(feedbackId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid feedback ID",
      });
    }

    const feedback = await Feedback.findOne({
      _id: feedbackId,
      therapistId,
    })
      .populate(
        "replies.repliedBy",
        "fullName name profileImage role",
      )
      .populate(
        "childId",
        "fullName name profileImage",
      )
      .populate(
        "therapistId",
        "fullName name profileImage",
      )
      .lean();

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    return res.status(200).json({
      success: true,
      data: feedback,
      replies: feedback.replies || [],
    });
  } catch (error) {
    console.error("getFeedbackReplies error:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

exports.addTherapistFeedbackReply = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    const { feedbackId } = req.params;
    const { message } = req.body;

    if (!therapistId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    if (
      !mongoose.Types.ObjectId.isValid(
        feedbackId,
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid feedback ID",
      });
    }

    if (!message?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Reply message is required",
      });
    }

    const feedback = await Feedback.findOne({
      _id: feedbackId,
      therapistId,
    });

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    feedback.replies.push({
      repliedBy: therapistId,
      repliedByRole: "Therapist",
      message: message.trim(),
    });

    await feedback.save();

    const updatedFeedback = await Feedback.findById(
      feedback._id,
    )
      .populate(
        "therapistId",
        "fullName profileImage role",
      )
      .populate(
        "childId",
        "fullName profileImage role",
      )
      .populate(
        "replies.repliedBy",
        "fullName profileImage role",
      )
      .lean();

    return res.status(200).json({
      success: true,
      message: "Reply added successfully",
      data: updatedFeedback,
      replies: updatedFeedback.replies || [],
    });
  } catch (error) {
    console.error(
      "addTherapistFeedbackReply error:",
      error,
    );

    return res.status(500).json({
      success: false,
      message: "Failed to add reply",
      error: error.message,
    });
  }
};

exports.updateFeedbackVisibility = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { feedbackId } = req.params;
    const { isVisibleToParent } = req.body;

    if (!mongoose.Types.ObjectId.isValid(feedbackId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid feedback ID",
      });
    }

    if (typeof isVisibleToParent !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Visibility value is required",
      });
    }

    const feedback = await Feedback.findOneAndUpdate(
      {
        _id: feedbackId,
        therapistId,
      },
      {
        $set: {
          isVisibleToParent,
        },
      },
      {
        returnDocument: "after",
      },
    );

    if (!feedback) {
      return res.status(404).json({
        success: false,
        message: "Feedback not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: isVisibleToParent
        ? "Feedback enabled for parent and child"
        : "Feedback disabled for parent and child",
      data: feedback,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

const getClinicNowParts = (timeZone = "Asia/Karachi") => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));

  return {
    now,
    year,
    month,
    todayKey: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    nowMinutes: hour * 60 + minute,
  };
};

const timeStrToMin = (t = "00:00") => {
  const [h, m] = String(t || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

exports.getTherapistAttendance = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    if (!mongoose.isValidObjectId(therapistId)) {
      return res.status(400).json({
        success: false,
        message: "Valid therapist ID is required.",
      });
    }

    const { year, month, todayKey, nowMinutes } = getClinicNowParts("Asia/Karachi");

    const schedule = await Scheduling.findOne({
      therapistId: new mongoose.Types.ObjectId(therapistId),
      year,
      month,
    })
      .populate("appointments.children.childId", "fullName name")
      .lean();

    const appointments = (schedule?.appointments || [])
      .filter((appointment) => !["cancel", "postponed"].includes(appointment.sessionType))
      .map((appointment) => {
        const dateKey = appointmentDateKey(appointment.date);
        const childNames = (appointment.children || [])
          .map((c) => c.childId?.fullName || c.childId?.name)
          .filter(Boolean)
          .join(", ");

        return {
          appointmentId: String(appointment._id),
          date: dateKey,
          startTime: appointment.startTime,
          endTime: appointment.endTime,
          childName: childNames || "Child",
          childrenCount: (appointment.children || []).length,
          sessionStatus: appointment.session_status,
          therapistAttendance: String(
            appointment.therapist_attendance || "pending"
          ).toLowerCase(),
          markedAt: appointment.therapist_attendance_marked_at || null,
        };
      });

    const latestMarked =
      [...appointments]
        .filter((a) => a.markedAt)
        .sort((a, b) => new Date(b.markedAt) - new Date(a.markedAt))[0] || null;

    const todaySessions = appointments
      .filter((a) => a.date === todayKey)
      .sort((a, b) => timeStrToMin(a.startTime) - timeStrToMin(b.startTime));

    const duePendingToday = todaySessions.filter(
      (a) =>
        a.therapistAttendance === "pending" &&
        timeStrToMin(a.startTime) <= nowMinutes + 5
    );

    return res.status(200).json({
      success: true,
      data: {
        latestAttendance: latestMarked || {
          therapistAttendance: "pending",
          markedAt: null,
          appointmentId: null,
          date: null,
          startTime: null,
          endTime: null,
        },
        dueAppointment: duePendingToday[0] || null,
        pendingTodayCount: duePendingToday.length,
        todaySessions,
      },
    });
  } catch (error) {
    console.error("getTherapistAttendance error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch therapist attendance.",
    });
  }
};

exports.markTherapistAttendance = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { appointmentId } = req.params;
    const rawStatus = String(req.body.status || "").toLowerCase();
    const status = rawStatus === "postpond" ? "postponed" : rawStatus;

    const allowedStatuses = ["present", "absent", "cancel", "postponed"];

    if (
      !mongoose.isValidObjectId(therapistId) ||
      !mongoose.isValidObjectId(appointmentId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapist or appointment ID.",
      });
    }

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid therapist attendance status.",
      });
    }

    const { now, todayKey, nowMinutes } = getClinicNowParts("Asia/Karachi");

    const schedule = await Scheduling.findOne({
      therapistId: new mongoose.Types.ObjectId(therapistId),
      "appointments._id": new mongoose.Types.ObjectId(appointmentId),
    });

    if (!schedule) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found for this therapist.",
      });
    }

    const appointment = schedule.appointments.id(appointmentId);
    if (!appointment) {
      return res.status(404).json({
        success: false,
        message: "Appointment not found.",
      });
    }

    if (["cancel", "postponed"].includes(appointment.sessionType)) {
      return res.status(400).json({
        success: false,
        message: "This appointment is already cancelled or postponed.",
      });
    }

    const dateString = appointmentDateKey(appointment.date);
    const startMin = timeStrToMin(appointment.startTime);
    const isCancelOrPostpone = status === "cancel" || status === "postponed";

    if (!isCancelOrPostpone) {
      const { weekStartKey, weekEndKey } = getCurrentWeekRange(todayKey);
      if (dateString > todayKey) {
        return res.status(400).json({
          success: false,
          message: "You cannot mark attendance for a future appointment.",
        });
      }
      if (dateString < weekStartKey || dateString > weekEndKey) {
        return res.status(400).json({
          success: false,
          message: "Attendance can only be updated for the current week (Monday to Sunday).",
        });
      }
      if (dateString === todayKey && nowMinutes < startMin - 5) {
        return res.status(400).json({
          success: false,
          message: "You can mark attendance within 5 minutes of the session start.",
        });
      }
    } else {
      if (dateString < todayKey) {
        return res.status(400).json({
          success: false,
          message: "Past sessions cannot be cancelled or postponed.",
        });
      }
    }

    const syncedChildStatus =
      status === "present"
        ? "Complete"
        : status === "absent"
          ? "Absent"
          : isCancelOrPostpone
            ? "Pending"
            : null;

    if (syncedChildStatus && syncedChildStatus !== "Complete") {
      for (const c of appointment.children || []) {
        if (await hasPaidSessionInvoice({ appointmentId, childId: c.childId })) {
          return res.status(409).json({
            success: false,
            message:
              "Cannot update this session because payment has already been recorded for its invoice.",
          });
        }
      }
    }

    appointment.therapist_attendance = status;
    appointment.therapist_attendance_marked_at = now;

    if (isCancelOrPostpone) {
      appointment.sessionType = status; 
    }

    const isMultiChild = (appointment.children || []).length > 1;
    if (syncedChildStatus) {
      for (const c of appointment.children || []) {
        if (isMultiChild && status === "present" && c.attendance_status !== "Pending") {
          continue;
        }
        c.attendance_status = syncedChildStatus;
      }
    }

    await schedule.save();

    if (syncedChildStatus) {
      for (const c of appointment.children || []) {
        await handlePerSessionAttendanceInvoice({
          scheduleDoc: schedule,
          appointmentId,
          childId: c.childId,
          attendanceStatus: c.attendance_status,
          actorId: therapistId,
          forceCancelUnpaid: isCancelOrPostpone,
        });
      }
    }

    if (isCancelOrPostpone) {
      try {
        const childIds = (appointment.children || []).map((c) => String(c.childId));
        const admins = await User.find({ role: { $in: ["Admin", "Manager"] }, isActive: true })
          .select("_id")
          .lean();
        const notifyUsers = [...new Set([...childIds, ...admins.map((a) => String(a._id))])];
        if (notifyUsers.length) {
          await sendNotifications({
            title: status === "cancel" ? "Session Cancelled by Therapist" : "Session Postponed by Therapist",
            message: `Session on ${dateString} (${appointment.startTime} - ${appointment.endTime}) has been marked as ${status === "cancel" ? "cancelled" : "postponed"} by the therapist.`,
            type: "Reminder",
            audience: "users",
            users: notifyUsers,
            createdBy: therapistId,
            sendPush: true,
          });
        }
      } catch (notifyErr) {
        console.error("markTherapistAttendance notify error:", notifyErr?.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: isCancelOrPostpone
        ? `Session ${status === "cancel" ? "cancelled" : "postponed"} successfully.`
        : "Therapist attendance marked successfully.",
      data: {
        appointmentId: String(appointment._id),
        therapistAttendance: appointment.therapist_attendance,
        sessionType: appointment.sessionType,
        childAttendance: syncedChildStatus,
        markedAt: appointment.therapist_attendance_marked_at,
        date: dateString,
        startTime: appointment.startTime,
        endTime: appointment.endTime,
      },
    });
  } catch (error) {
    console.error("markTherapistAttendance error:", error);
    return res.status(500).json({
      success: false,
      message: "Failed to mark therapist attendance.",
    });
  }
};

const getAssignedChildIds = async (therapistId) => {
  const rows = await TherapistAssignment.find({ therapistId })
    .select("childIds")
    .lean();
  return [...new Set(rows.flatMap((r) => (r.childIds || []).map(String)))];
};

exports.updateVideoTitle = async (req, res) => {
  try {
    const title = String(req.body.title || "").trim();
    if (!title) return res.status(400).json({ success: false, message: "Title is required." });
    if (title.length > 100) return res.status(400).json({ success: false, message: "Title is too long." });

    const video = await WeeklyVideo.findOneAndUpdate(
      { _id: req.params.id, therapistId: req.user.id },
      { title },
      { new: true }
    );
    if (!video) return res.status(404).json({ success: false, message: "Video not found." });

    await WeeklyVideo.updateMany(
      { videoUrl: video.videoUrl, therapistId: req.user.id },
      { title }
    );

    return res.json({ success: true, data: video });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
exports.getShareStatus = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;

    const source = await WeeklyVideo.findOne({
      _id: req.params.id,
      therapistId,
    }).lean();
    if (!source) {
      return res.status(404).json({ success: false, message: "Video not found." });
    }

    const holders = await WeeklyVideo.find({
      videoUrl: source.videoUrl,
      therapistId,
    }).select("childId").lean();
    const holderIds = holders.map((h) => String(h.childId));
    const holderSet = new Set(holderIds);
    // const assignedIds = await User.find({role:"Child"});
    const assignedIds = await getAssignedChildIds(therapistId);
    const candidateIds = [...new Set([...assignedIds, ...holderIds])];

    const filter = { _id: { $in: candidateIds }, role: "Child", isActive: true };
    const search = String(req.query.search || "").trim();
    if (search) filter.fullName = { $regex: escapeRegex(search), $options: "i" };

    const children = await User.find(filter, { _id: 1, fullName: 1 })
      .sort({ fullName: 1 })
      .limit(50)
      .lean();

    const data = children.map((c) => ({
      _id: c._id,
      fullName: c.fullName,
      isShared: holderSet.has(String(c._id)),
    }));

    return res.json({ success: true, data, holderCount: holderIds.length });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
exports.updateVideoSharing = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const shareIds = Array.isArray(req.body.shareIds) ? req.body.shareIds.map(String) : [];
    const unshareIds = Array.isArray(req.body.unshareIds) ? req.body.unshareIds.map(String) : [];

    const source = await WeeklyVideo.findOne({
      _id: req.params.id,
      therapistId,
    }).lean();
    if (!source) {
      return res.status(404).json({ success: false, message: "Video not found." });
    }

    const holders = await WeeklyVideo.find({
      videoUrl: source.videoUrl,
      therapistId,
    }).select("childId").lean();
    const holderSet = new Set(holders.map((h) => String(h.childId)));

    const assigned = new Set(await getAssignedChildIds(therapistId));

    const toShare = [...new Set(shareIds)].filter(
      (id) => assigned.has(id) && !holderSet.has(id),
    );
    const toUnshare = [...new Set(unshareIds)].filter((id) => holderSet.has(id));

    if (!toShare.length && !toUnshare.length) {
      return res.status(400).json({ success: false, message: "No changes to save." });
    }

    const finalCount = holderSet.size + toShare.length - toUnshare.length;
    if (finalCount < 1) {
      return res.status(400).json({
        success: false,
        message: "At least one child must keep this video.",
      });
    }

    let removedCount = 0;

    if (toShare.length) {
      const { _id, createdAt, updatedAt, __v, sharedFrom, ...rest } = source;
      await WeeklyVideo.insertMany(
        toShare.map((childId) => ({ ...rest, childId })),
      );

      try {
        await sendNotifications({
          title: "New Weekly Video Available",
          message: `Your therapist has shared a video with you.\nVideo Title: ${source.title}`,
          type: "Reminder",
          audience: "users",
          users: toShare,
          createdBy: therapistId,
          sendPush: true,
        });
      } catch (e) {
        console.error("Share notification error:", e);
      }
    }

    if (toUnshare.length) {
      const result = await WeeklyVideo.deleteMany({
        videoUrl: source.videoUrl,
        therapistId,
        childId: { $in: toUnshare },
      });
      removedCount = result.deletedCount || 0;
    }

    return res.json({ success: true, sharedCount: toShare.length, removedCount });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
exports.getTherapistRescheduleSlots = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { childId, childIds, appointmentId, scope = "single", date, sessionMinutes, slotGap } = req.body;
    const minutes = Number(sessionMinutes);
    const step = SLOT_GAPS_THERAPIST.includes(Number(slotGap)) ? Number(slotGap) : minutes;
    if (!minutes || minutes <= 0) {
      return res.status(400).json({ success: false, message: "Invalid session length." });
    }
    let resolvedChildIds = Array.isArray(childIds) ? childIds.map(String) : [];
    if (!resolvedChildIds.length && appointmentId && mongoose.isValidObjectId(appointmentId) && String(scope).toLowerCase() === "all") {
      const doc = await Scheduling.findOne(
        { therapistId: new mongoose.Types.ObjectId(therapistId), "appointments._id": new mongoose.Types.ObjectId(appointmentId) },
        { "appointments.$": 1 }
      ).lean();
      resolvedChildIds = (doc?.appointments?.[0]?.children || []).map((c) => String(c.childId));
    }
    if (!resolvedChildIds.length && childId) resolvedChildIds = [String(childId)];

    const r = await computeTherapistFreeSlots({
      therapistId,
      childIds: resolvedChildIds,
      date,
      minutes,
      step,
    });
    if (r.error) return res.status(400).json({ success: false, message: r.error });
    return res.json({ success: true, data: { slots: r.slots, reason: r.reason } });
  } catch (error) {
    console.error("getTherapistRescheduleSlots:", error);
    return res.status(500).json({ success: false, message: "Failed to load available slots." });
  }
};
exports.therapistCancelAppointments = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length || items.length > 50) {
      return res.status(400).json({ success: false, message: "Select 1 to 50 appointments." });
    }
    const { now, todayKey } = getClinicNowParts("Asia/Karachi");
    const results = [];
    const childCancelCounts = new Map();
    for (const it of items) {
      const { appointmentId, childId = null, scope = "all" } = it;
      if (!mongoose.isValidObjectId(appointmentId)) {
        results.push({ appointmentId, success: false, message: "Invalid appointment ID." });
        continue;
      }
      const doc = await Scheduling.findOne({
        therapistId: new mongoose.Types.ObjectId(therapistId),
        "appointments._id": new mongoose.Types.ObjectId(appointmentId),
      });
      const ap = doc?.appointments.id(appointmentId);
      if (!ap) {
        results.push({ appointmentId, success: false, message: "Appointment not found." });
        continue;
      }
      if (INACTIVE_SESSION_TYPES.includes(ap.sessionType)) {
        results.push({ appointmentId, success: false, message: "Already cancelled or postponed." });
        continue;
      }
      if (appointmentDateKey(ap.date) < todayKey) {
        results.push({ appointmentId, success: false, message: "Past sessions cannot be cancelled." });
        continue;
      }

      const isSingleChildRemoval =
        String(scope).toLowerCase() === "single" &&
        childId &&
        (ap.children || []).length > 1;

      const targetChildren = isSingleChildRemoval
        ? (ap.children || []).filter((c) => String(c.childId) === String(childId))
        : (ap.children || []);

      if (isSingleChildRemoval && !targetChildren.length) {
        results.push({ appointmentId, success: false, message: "Child not found in this appointment." });
        continue;
      }

      let paidLocked = false;
      for (const c of targetChildren) {
        if (await hasPaidSessionInvoice({ appointmentId, childId: c.childId })) {
          paidLocked = true;
          break;
        }
      }
      if (paidLocked) {
        results.push({ appointmentId, success: false, message: "Session has a paid invoice." });
        continue;
      }

      const affectedIds = targetChildren.map((c) => String(c.childId));
      if (isSingleChildRemoval) {
        ap.children = ap.children.filter((c) => String(c.childId) !== String(childId));
      } else {
        ap.sessionType = "cancel";
        ap.therapist_attendance = "cancel";
        ap.therapist_attendance_marked_at = now;
        for (const c of ap.children || []) {
          c.attendance_status = "Pending";
        }
      }
      await doc.save();

      for (const cid of affectedIds) {
        childCancelCounts.set(cid, (childCancelCounts.get(cid) || 0) + 1);
        await handlePerSessionAttendanceInvoice({
          scheduleDoc: doc,
          appointmentId,
          childId: cid,
          attendanceStatus: "Pending",
          actorId: therapistId,
          forceCancelUnpaid: true,
        });
      }
      results.push({ appointmentId, childId, success: true });
    }
    const done = results.filter((x) => x.success).length;
    if (done > 0) {
      try {
        const admins = await User.find({ role: { $in: ["Admin", "Manager"] }, isActive: true })
          .select("_id")
          .lean();
        if (admins.length) {
          await sendNotifications({
            title: "Session Cancelled",
            message:
              done === 1
                ? "A therapy session has been cancelled by the therapist."
                : `${done} therapy sessions have been cancelled by the therapist.`,
            type: "Reminder",
            audience: "users",
            users: admins.map((a) => String(a._id)),
            createdBy: therapistId,
            sendPush: true,
          });
        }
        const byCount = new Map();
        for (const [cid, cnt] of childCancelCounts.entries()) {
          if (!byCount.has(cnt)) byCount.set(cnt, []);
          byCount.get(cnt).push(cid);
        }
        for (const [cnt, users] of byCount.entries()) {
          await sendNotifications({
            title: "Session Cancelled",
            message:
              cnt === 1
                ? "Your therapy session has been cancelled by the therapist."
                : `${cnt} of your therapy sessions have been cancelled by the therapist.`,
            type: "Reminder",
            audience: "users",
            users,
            createdBy: therapistId,
            sendPush: true,
          });
        }
      } catch (e) {
        console.error("therapistCancelAppointments notify:", e?.message);
      }
    }
    return res.json({
      success: done > 0,
      message:
        done === results.length
          ? `${done} session(s) cancelled.`
          : `${done} cancelled, ${results.length - done} failed.`,
      data: { done, failed: results.length - done, results },
    });
  } catch (error) {
    console.error("therapistCancelAppointments:", error);
    return res.status(500).json({ success: false, message: "Failed to cancel appointments." });
  }
};
exports.therapistPostponeAppointment = async (req, res) => {
  try {
    const therapistId = req.user?._id || req.user?.id;
    const { appointmentId, childId, scope = "all", date, startTime, endTime, slotGap } = req.body;
    if (!mongoose.isValidObjectId(appointmentId) || !date || !startTime || !endTime) {
      return res.status(400).json({ success: false, message: "Pick a valid new date and time." });
    }
    const doc = await Scheduling.findOne({
      therapistId: new mongoose.Types.ObjectId(therapistId),
      "appointments._id": new mongoose.Types.ObjectId(appointmentId),
    });
    const ap = doc?.appointments.id(appointmentId);
    if (!ap) return res.status(404).json({ success: false, message: "Appointment not found." });

    if (INACTIVE_SESSION_TYPES.includes(ap.sessionType)) {
      return res.status(400).json({ success: false, message: "Already cancelled or postponed." });
    }
    
    const { now, todayKey } = getClinicNowParts("Asia/Karachi");
    if (String(date) < todayKey) {
      return res.status(400).json({
        success: false,
        message: "You cannot postpone a session to a past date.",
      });
    }
    if (appointmentDateKey(ap.date) < todayKey) {
      return res.status(400).json({ success: false, message: "Past sessions cannot be postponed." });
    }
    const originalDate = appointmentDateKey(ap.date);

    if (
      String(date) < originalDate ||
      (
        String(date) === originalDate &&
        timeStrToMin(startTime) < timeStrToMin(ap.startTime)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "A session cannot be rescheduled to an earlier date or time than its original slot.",
      });
    }
    const minutes = timeStrToMin(ap.endTime) - timeStrToMin(ap.startTime);
    if (timeStrToMin(endTime) - timeStrToMin(startTime) !== minutes) {
      return res.status(400).json({ success: false, message: `New session must be ${minutes} minutes.` });
    }

    const movingSingleChild =
      String(scope).toLowerCase() === "single" &&
      childId &&
      (ap.children || []).length > 1;

    const movingChildren = movingSingleChild
      ? (ap.children || []).filter((c) => String(c.childId) === String(childId))
      : [...(ap.children || [])];

    if (!movingChildren.length) {
      return res.status(404).json({ success: false, message: "Child not found in this appointment." });
    }

    for (const c of movingChildren) {
      if (await hasPaidSessionInvoice({ appointmentId, childId: c.childId })) {
        return res.status(409).json({
          success: false,
          message: "Cannot postpone because payment has already been recorded for this session's invoice.",
        });
      }
    }

    const step = SLOT_GAPS_THERAPIST.includes(Number(slotGap)) ? Number(slotGap) : 15;
    const movingChildIds = movingChildren.map((c) => String(c.childId));
    const free = await computeTherapistFreeSlots({
      therapistId,
      childIds: movingChildIds,
      date,
      minutes,
      step,
    });
    if (free.error) return res.status(400).json({ success: false, message: free.error });
    const slotOk = free.slots.some(
      (s) => s.startTime === startTime && s.endTime === endTime && !s.booked
    );
    if (!slotOk) {
      return res.status(409).json({ success: false, message: "That slot is no longer available." });
    }

    const preparedChildren = movingChildren.map((c) => {
      const cFeeType = c.feeType ?? ap.feeType ?? null;
      const cFee = cFeeType === "per-session" ? (c.fee != null ? c.fee : (ap.fee ?? null)) : null;
      const cPkg = cFeeType === "per-month" ? (c.packageId ?? ap.packageId ?? null) : null;
      return {
        childId: c.childId,
        attendance_status: "Pending",
        feeType: cFeeType,
        fee: cFee,
        packageId: cPkg,
      };
    });

    // 1. Update original appointment
    if (movingSingleChild) {
      ap.children = ap.children.filter((c) => String(c.childId) !== String(childId));
    } else {
      ap.sessionType = "postponed";
      ap.therapist_attendance = "postponed";
      ap.therapist_attendance_marked_at = now;
      for (const c of ap.children || []) c.attendance_status = "Pending";
    }

    // 2. Create alternate appointment on the new date/time (or merge if service allows multi-child)
    const newDateUtc = new Date(`${date}T00:00:00.000Z`);
    const newYear = newDateUtc.getUTCFullYear();
    const newMonth = newDateUtc.getUTCMonth() + 1;
    const sameDoc = doc.year === newYear && doc.month === newMonth;
    const targetDoc = sameDoc
      ? doc
      : (await Scheduling.findOne({ therapistId, year: newYear, month: newMonth })) ||
        new Scheduling({ therapistId, year: newYear, month: newMonth, appointments: [] });

    const allowMulti = ap.type !== "batch" && (await therapistAllowsMultipleChildren(therapistId));
    const existingTargetAp = allowMulti
      ? (targetDoc.appointments || []).find(
          (item) =>
            !INACTIVE_SESSION_TYPES.includes(item.sessionType) &&
            item.type !== "batch" &&
            appointmentDateKey(item.date) === date &&
            item.startTime === startTime &&
            item.endTime === endTime
        )
      : null;

    if (existingTargetAp) {
      const existingIds = new Set(
        (existingTargetAp.children || []).map((c) => String(c.childId))
      );
      for (const entry of preparedChildren) {
        if (!existingIds.has(String(entry.childId))) {
          existingTargetAp.children.push(entry);
        }
      }
    } else {
      const firstEntry = preparedChildren[0] || {};
      targetDoc.appointments.push({
        date: newDateUtc,
        startTime,
        endTime,
        type: ap.type || "custom",
        batchAssignmentId: ap.batchAssignmentId || null,
        batchId: ap.batchId || null,
        sessionType: "alternate",
        originalAppointmentId: ap._id,
        session_status: "Upcoming",
        therapist_attendance: "pending",
        feeType: firstEntry.feeType || null,
        fee: firstEntry.feeType === "per-session" ? firstEntry.fee : null,
        packageId: firstEntry.feeType === "per-month" ? (firstEntry.packageId || null) : null,
        children: preparedChildren,
      });
    }
    await targetDoc.save();
    if (!sameDoc) await doc.save();

    // Cancel any unpaid per-session invoice on the postponed appointment
    for (const cid of movingChildIds) {
      await handlePerSessionAttendanceInvoice({
        scheduleDoc: doc,
        appointmentId,
        childId: cid,
        attendanceStatus: "Pending",
        actorId: therapistId,
        forceCancelUnpaid: true,
      });
    }
    try {
      const admins = await User.find({ role: { $in: ["Admin", "Manager"] }, isActive: true })
        .select("_id")
        .lean();
      await sendNotifications({
        title: "Session Rescheduled",
        message: `Your session has been rescheduled to ${date} (${startTime} - ${endTime}).`,
        type: "Reminder",
        audience: "users",
        users: [...new Set([...movingChildIds, ...admins.map((a) => String(a._id))])],
        createdBy: therapistId,
        sendPush: true,
      });
    } catch (e) {
      console.error("therapistPostponeAppointment notify:", e?.message);
    }
    return res.json({
      success: true,
      message: movingSingleChild
        ? "Child moved to alternate session."
        : "Session postponed and alternate appointment created.",
      data: { date, startTime, endTime },
    });
  } catch (error) {
    console.error("therapistPostponeAppointment:", error);
    return res.status(500).json({ success: false, message: "Failed to reschedule session." });
  }
};