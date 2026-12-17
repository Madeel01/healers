const cron = require("node-cron");
const Scheduling = require("../models/Scheduling");
const User = require("../models/User");
const SystemSetting = require("../models/SystemSetting");
const sendEmail = require("../utils/sendEmail");
const { sendNotifications } = require("../utils/notificationService");
const { buildOneHourReminderEmail } = require("../utils/emailTemplates");

let running = false;

// Send reminders 1 hour (60 minutes) before session start
const REMINDER_LEAD_MINUTES = 60;
const REMINDER_WINDOW_MIN = 55; // catches any session starting in 55..61 mins
const REMINDER_WINDOW_MAX = 61;

const pad2 = (n) => String(n).padStart(2, "0");

const toMinutes = (hhmm = "00:00") => {
  const [h, m] = String(hhmm).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

const format12Hour = (hhmm = "") => {
  const [hStr, mStr] = String(hhmm).split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad2(h12)}:${pad2(m)} ${suffix}`;
};

const formatDateLabel = (dateKeyStr) => {
  const d = new Date(`${dateKeyStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateKeyStr;
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const getClinicNow = (timeZone = "Asia/Karachi") => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === "24" ? 0 : Number(map.hour);
  const minute = Number(map.minute);
  const todayKey = `${map.year}-${map.month}-${map.day}`;
  const todayUtcMs = Date.parse(`${todayKey}T00:00:00Z`);
  return {
    todayKey,
    nowMinutes: hour * 60 + minute,
    todayUtcMs,
  };
};

const minutesUntilAppointment = (apptDate, startTime, clinicNow) => {
  const apptDateKey = new Date(apptDate).toISOString().slice(0, 10);
  const apptDayMs = Date.parse(`${apptDateKey}T00:00:00Z`);
  const dayDiff = Math.round((apptDayMs - clinicNow.todayUtcMs) / 86400000);
  const startMin = toMinutes(startTime);
  return dayDiff * 1440 + (startMin - clinicNow.nowMinutes);
};

async function processAppointmentReminders() {
  if (running) return;
  running = true;

  try {
    const settings = await SystemSetting.findOne()
      .select("clinicName address phone email timezone")
      .lean();
    const tz = settings?.timezone || "Asia/Karachi";
    const clinicInfo = {
      clinicName: settings?.clinicName || "Healers Institution",
      address:
        settings?.address ||
        "House 138 Street 7, Sector-A, Shah Mansoor, Swabi, KPK Pakistan",
      phone: settings?.phone || "+92 345 5400414",
      email: settings?.email || "thehealerskpk@gmail.com",
    };

    const clinicNow = getClinicNow(tz);
    const todayUtc = new Date(clinicNow.todayUtcMs);
    const tomorrowUtc = new Date(clinicNow.todayUtcMs + 86400000);

    const schedules = await Scheduling.find({
      appointments: {
        $elemMatch: {
          session_status: "Upcoming",
          sessionType: { $nin: ["cancel", "postponed"] },
          reminderSentAt: null,
          date: { $gte: todayUtc, $lte: tomorrowUtc },
        },
      },
    }).select("therapistId appointments");

    for (const schedule of schedules) {
      for (const appointment of schedule.appointments || []) {
        try {
          if (appointment.session_status !== "Upcoming") continue;
          if (["cancel", "postponed"].includes(appointment.sessionType)) continue;
          if (["cancel", "postponed"].includes(appointment.therapist_attendance)) continue;
          if (appointment.reminderSentAt) continue;

          const minsLeft = minutesUntilAppointment(
            appointment.date,
            appointment.startTime,
            clinicNow
          );

          if (minsLeft < REMINDER_WINDOW_MIN || minsLeft > REMINDER_WINDOW_MAX) {
            continue;
          }

          // Atomic claim so only one worker/run ever sends this 1-hour reminder
          const claimed = await Scheduling.updateOne(
            {
              _id: schedule._id,
              appointments: {
                $elemMatch: {
                  _id: appointment._id,
                  session_status: "Upcoming",
                  reminderSentAt: null,
                },
              },
            },
            {
              $set: {
                "appointments.$[appt].reminderSentAt": new Date(),
              },
            },
            {
              arrayFilters: [
                {
                  "appt._id": appointment._id,
                  "appt.reminderSentAt": null,
                  "appt.session_status": "Upcoming",
                },
              ],
            }
          );

          if (!claimed.modifiedCount) continue;

          const therapistId = String(schedule.therapistId);
          const childIds = [
            ...new Set(
              (appointment.children || [])
                .map((c) => String(c.childId || ""))
                .filter(Boolean)
            ),
          ];

          const allIds = [therapistId, ...childIds];
          const users = await User.find({ _id: { $in: allIds } })
            .select("_id fullName email role")
            .lean();
          const userMap = new Map(users.map((u) => [String(u._id), u]));

          const therapistUser = userMap.get(therapistId);
          const childUsers = childIds
            .map((cid) => userMap.get(cid))
            .filter(Boolean);

          const apptDateKey = new Date(appointment.date).toISOString().slice(0, 10);
          const dateLabel = formatDateLabel(apptDateKey);
          const timeRange = `${format12Hour(appointment.startTime)} - ${format12Hour(
            appointment.endTime
          )}`;
          const durationMinutes = Math.max(
            toMinutes(appointment.endTime) - toMinutes(appointment.startTime),
            15
          );
          const therapistName = therapistUser?.fullName || "Your Therapist";
          const allChildNames = childUsers.map((c) => c.fullName).filter(Boolean);
          const childrenDisplay =
            allChildNames.length > 0 ? allChildNames.join(", ") : "Assigned Child";

          // 1) Push + In-App Notification & Professional Email to Therapist
          if (therapistUser) {
            await sendNotifications({
              title: "Session Reminder (In 1 Hour)",
              message: `Your session with ${childrenDisplay} starts in 1 hour (${timeRange}, ${dateLabel}).`,
              type: "Reminder",
              audience: "users",
              users: [therapistUser._id],
              createdBy: therapistUser._id,
              sendPush: true,
            }).catch((err) =>
              console.error("Therapist reminder push failed:", err?.message)
            );

            if (therapistUser.email) {
              const mail = buildOneHourReminderEmail({
                recipientRole: "therapist",
                recipientName: therapistName,
                otherPartyLabel: allChildNames.length > 1 ? "Children" : "Child",
                otherPartyName: childrenDisplay,
                dateLabel,
                timeRange,
                durationMinutes,
                clinic: clinicInfo,
              });
              await sendEmail({
                to: therapistUser.email,
                subject: mail.subject,
                html: mail.html,
              }).catch((err) =>
                console.error("Therapist reminder email failed:", err?.message)
              );
            }
          }

          // 2) Push + In-App Notification & Professional Email to Each Child/Parent
          for (const childUser of childUsers) {
            await sendNotifications({
              title: "Session Reminder (In 1 Hour)",
              message: `Your session with ${therapistName} starts in 1 hour (${timeRange}, ${dateLabel}).`,
              type: "Reminder",
              audience: "users",
              users: [childUser._id],
              createdBy: therapistUser?._id || childUser._id,
              sendPush: true,
            }).catch((err) =>
              console.error("Child reminder push failed:", err?.message)
            );

            if (childUser.email) {
              const mail = buildOneHourReminderEmail({
                recipientRole: "child",
                recipientName: childUser.fullName,
                otherPartyLabel: "Specialist",
                otherPartyName: therapistName,
                dateLabel,
                timeRange,
                durationMinutes,
                clinic: clinicInfo,
              });
              await sendEmail({
                to: childUser.email,
                subject: mail.subject,
                html: mail.html,
              }).catch((err) =>
                console.error("Child reminder email failed:", err?.message)
              );
            }
          }

          console.log(
            `1-hour session reminder (email + push) sent for appointment ${appointment._id} (${REMINDER_LEAD_MINUTES}m lead)`
          );
        } catch (error) {
          console.error(
            `Reminder failed for appointment ${appointment._id}:`,
            error.message
          );
        }
      }
    }
  } catch (error) {
    console.error("Appointment reminder job error:", error);
  } finally {
    running = false;
  }
}

exports.start = () => {
  cron.schedule("* * * * *", processAppointmentReminders);
  processAppointmentReminders();
};
