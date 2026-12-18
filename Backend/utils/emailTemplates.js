const escapeHtml = (value = "") =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const formatCurrencyPKR = (value = 0) => {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return "PKR 0";
  const rounded = Math.round(num * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.001;
  return `PKR ${(isWhole ? Math.round(rounded) : rounded).toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: isWhole ? 0 : 2,
  })}`;
};

const pad2 = (n) => String(n).padStart(2, "0");

const format12Hour = (hhmm = "") => {
  const [hStr, mStr] = String(hhmm).split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad2(h12)}:${pad2(m)} ${suffix}`;
};

const formatDateFriendly = (dateKeyStr = "") => {
  const d = new Date(`${String(dateKeyStr).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(dateKeyStr || "");
  return d.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

const durationBetween = (startTime = "00:00", endTime = "00:00") => {
  const [sh, sm] = String(startTime).split(":").map(Number);
  const [eh, em] = String(endTime).split(":").map(Number);
  const diff = (eh || 0) * 60 + (em || 0) - ((sh || 0) * 60 + (sm || 0));
  return diff > 0 ? diff : 60;
};

const DEFAULT_CLINIC = {
  clinicName: "Healers Institution",
  address: "House 138 Street 7, Sector-A, Shah Mansoor, Swabi, KPK Pakistan",
  phone: "+92 345 5400414",
  email: "thehealerskpk@gmail.com",
};

const wrapBrandedEmail = ({ badge, heading, subheading, bodyHtml, clinic = {} }) => {
  const c = {
    clinicName: clinic.clinicName || DEFAULT_CLINIC.clinicName,
    address: clinic.address || DEFAULT_CLINIC.address,
    phone: clinic.phone || DEFAULT_CLINIC.phone,
    email: clinic.email || DEFAULT_CLINIC.email,
  };
  const logoSrc = (process.env.EMAIL_LOGO_URL || "").trim() || "cid:healers-logo";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeHtml(heading)}</title>
  <style type="text/css">
    body, table, td, p, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    @media only screen and (max-width: 600px) {
      .email-outer { padding: 8px 6px !important; }
      .email-card { width: 100% !important; max-width: 100% !important; border-radius: 12px !important; }
      .email-header { padding: 20px 16px !important; }
      .email-body { padding: 20px 16px !important; font-size: 14px !important; }
      .email-footer { padding: 16px !important; }
      .summary-pad { padding: 13px 14px !important; }
      .slot-th, .slot-td { padding: 8px 6px !important; font-size: 12px !important; }
      .email-h1 { font-size: 19px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;width:100%;background-color:#F1F5F9;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background-color:#F1F5F9;">
    <tr>
      <td align="center" class="email-outer" style="padding:20px 10px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="email-card" style="width:100%;max-width:600px;background-color:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #DCE7F0;">
          <!-- Header -->
          <tr>
            <td class="email-header" style="background-color:#005086;background-image:linear-gradient(135deg,#003B66 0%,#005086 60%,#006B58 100%);padding:24px 24px;color:#FFFFFF;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-bottom:12px;">
                <tr>
                  <td width="52" valign="middle" style="padding-right:12px;">
                    <div style="width:46px;height:46px;border-radius:11px;background-color:#FFFFFF;padding:4px;box-sizing:border-box;text-align:center;">
                      <img src="${escapeHtml(logoSrc)}" alt="Healers" width="38" height="38" style="display:block;width:38px;height:38px;object-fit:contain;border:0;" />
                    </div>
                  </td>
                  <td valign="middle">
                    <div style="font-size:13px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#FFFFFF;line-height:1.25;">
                      ${escapeHtml(c.clinicName)}
                    </div>
                    <div style="font-size:11.5px;font-weight:600;color:#8BF6D9;margin-top:2px;">
                      A Passion of Healing
                    </div>
                  </td>
                </tr>
              </table>
              <div style="display:inline-block;background-color:rgba(139,246,217,0.18);border:1px solid rgba(139,246,217,0.45);color:#8BF6D9;font-size:11px;font-weight:700;padding:4px 12px;border-radius:999px;margin-bottom:10px;">
                ${escapeHtml(badge)}
              </div>
              <h1 class="email-h1" style="margin:0;font-size:21px;line-height:1.3;font-weight:700;color:#FFFFFF;">
                ${escapeHtml(heading)}
              </h1>
              ${subheading ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.45;color:#E2F1FA;">${escapeHtml(subheading)}</p>` : ""}
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td class="email-body" style="padding:24px 24px;font-size:14.5px;line-height:1.6;color:#334155;">
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="email-footer" style="background-color:#F8FAFC;border-top:1px solid #E2E8F0;padding:18px 24px;font-size:12.5px;line-height:1.6;color:#64748B;">
              <div style="font-weight:700;color:#003B66;margin-bottom:4px;">${escapeHtml(c.clinicName)}</div>
              <div>${escapeHtml(c.address)}</div>
              <div style="word-break:break-word;">
                Phone / WhatsApp: <strong style="color:#0F172A;">${escapeHtml(c.phone)}</strong> &nbsp;|&nbsp;
                Email: <strong style="color:#0F172A;">${escapeHtml(c.email)}</strong>
              </div>
              <div style="margin-top:8px;font-size:11.5px;color:#64748B;">
                Need to reschedule or have a question? Reply to this email or contact our front desk during clinic hours (Mon – Fri, 8:00 AM – 6:00 PM PKT).
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
};

const buildOneHourReminderEmail = ({
  recipientRole = "child",
  recipientName = "",
  otherPartyLabel = "Specialist",
  otherPartyName = "",
  dateLabel = "",
  timeRange = "",
  durationMinutes = 60,
  clinic = {},
}) => {
  const isTherapist = recipientRole === "therapist";
  const greetingName = recipientName || (isTherapist ? "Therapist" : "Parent / Guardian");

  const intro = isTherapist
    ? `This is a friendly reminder that your upcoming therapy session starts in <strong>1 hour</strong>. Please take a moment to review the child's active therapy plan and session materials.`
    : `This is a gentle reminder that your child's upcoming session at <strong>Healers Institution</strong> begins in <strong>1 hour</strong>. We look forward to welcoming you at our campus.`;

  const tipBox = isTherapist
    ? `Please remember to mark attendance once the session starts and share session feedback in the Healers App afterward.`
    : `We kindly recommend arriving <strong>10 minutes early</strong> so your child has a calm and comfortable transition into the session.`;

  const bodyHtml = `
    <p style="margin:0 0 12px;">Dear <strong>${escapeHtml(greetingName)}</strong>,</p>
    <p style="margin:0 0 18px;">${intro}</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F9FD;border:1px solid #D3E6F4;border-radius:12px;margin-bottom:18px;">
      <tr>
        <td class="summary-pad" style="padding:16px 18px;">
          <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#005086;margin-bottom:10px;">
            Upcoming Session Details
          </div>
          <p style="margin:4px 0;font-size:13.5px;"><strong>${escapeHtml(otherPartyLabel)}:</strong> ${escapeHtml(otherPartyName)}</p>
          <p style="margin:4px 0;font-size:13.5px;"><strong>Date:</strong> ${escapeHtml(dateLabel)}</p>
          <p style="margin:4px 0;font-size:13.5px;"><strong>Time:</strong> <span style="color:#006B58;font-weight:700;">${escapeHtml(timeRange)} (${Number(durationMinutes) || 60} mins)</span></p>
          <p style="margin:4px 0;font-size:13.5px;"><strong>Location:</strong> ${escapeHtml(clinic.address || DEFAULT_CLINIC.address)}</p>
        </td>
      </tr>
    </table>

    <div style="background-color:#ECFDF5;border-left:4px solid #006B58;border-radius:0 10px 10px 0;padding:12px 14px;font-size:13px;color:#065F46;margin-bottom:18px;">
      ${tipBox}
    </div>

    <p style="margin:0;">Warm regards,<br/><strong style="color:#003B66;">Healers Institution Care Team</strong></p>
  `;

  return {
    subject: isTherapist
      ? `Session Reminder (Starts in 1 Hour): ${otherPartyName} at ${timeRange}`
      : `Session Reminder: Your Healers Session Starts in 1 Hour (${timeRange})`,
    html: wrapBrandedEmail({
      badge: "Starts in 1 Hour",
      heading: "Upcoming Session Reminder",
      subheading: `${dateLabel} · ${timeRange}`,
      bodyHtml,
      clinic,
    }),
  };
};

const buildWebsiteBookingEmail = ({
  recipientRole = "child",
  recipientName = "",
  childName = "",
  childEmail = "",
  childPhone = "",
  therapistName = "Dr Ishrat Khan",
  primaryTherapy = "General Consultation",
  notes = "",
  bookings = [],
  totalFee = 0,
  isNewAccount = false,
  generatedPassword = "",
  formatDateFn = formatDateFriendly,
  clinic = {},
}) => {
  const isChild = recipientRole === "child";
  const isTherapist = recipientRole === "therapist";
  const isAdmin = recipientRole === "admin";

  const rowsHtml = bookings
    .map(
      (b) => `
      <tr>
        <td class="slot-td" style="padding:10px 10px;border-bottom:1px solid #E2E8F0;color:#0F172A;font-weight:600;vertical-align:top;">${escapeHtml(formatDateFn(b.date))}</td>
        <td class="slot-td" style="padding:10px 10px;border-bottom:1px solid #E2E8F0;color:#334155;vertical-align:top;">${escapeHtml(b.label || `${b.startTime} - ${b.endTime}`)}<br/><span style="font-size:11.5px;color:#64748B;">${Number(b.sessionMinutes || 60)} min</span></td>
        <td class="slot-td" style="padding:10px 10px;border-bottom:1px solid #E2E8F0;color:#005086;font-weight:700;text-align:right;white-space:nowrap;vertical-align:top;">${escapeHtml(formatCurrencyPKR(b.fee))}</td>
      </tr>`
    )
    .join("");

  const badge = isChild
    ? "Consultation Confirmed"
    : isTherapist
      ? "New Website Consultation"
      : "Website Booking Alert";

  const heading = isChild
    ? "Your Consultation Is Confirmed"
    : isTherapist
      ? "New Consultation Assigned to You"
      : "New Consultation Booked via Website";

  const subheading = isChild
    ? `Scheduled with ${therapistName} · ${primaryTherapy}`
    : `${childName} · ${primaryTherapy}`;

  const greeting = isChild
    ? `Dear <strong>${escapeHtml(childName)}</strong>,`
    : isTherapist
      ? `Dear <strong>${escapeHtml(recipientName || therapistName)}</strong>,`
      : `Hello <strong>${escapeHtml(recipientName || "Admin")}</strong>,`;

  const intro = isChild
    ? `Thank you for scheduling your consultation with <strong>Healers Institution</strong>. Your appointment is confirmed in our clinic schedule.`
    : isTherapist
      ? `A new consultation session has been booked for you through the <strong>Healers Institution Website</strong>. Please review the details below.`
      : `A new consultation has been booked through the <strong>Healers Institution Website</strong> (${
          isNewAccount
            ? "a new child account was automatically created"
            : "linked to an existing child account"
        }).`;

  const credentialsBlock =
    isChild && isNewAccount && generatedPassword
      ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#EFF6FF;border:1px solid #BFDBFE;border-radius:12px;margin:18px 0;">
        <tr>
          <td class="summary-pad" style="padding:14px 16px;">
            <div style="font-size:13px;font-weight:700;color:#005086;margin-bottom:6px;">
              Your Healers Mobile App Account
            </div>
            <p style="margin:0 0 8px;font-size:13px;color:#334155;">
              Your family account is ready so you can track schedules, feedback, and reports on the Healers App:
            </p>
            <p style="margin:4px 0;font-size:13px;word-break:break-word;"><strong>Email:</strong> ${escapeHtml(childEmail)}</p>
            <p style="margin:4px 0;font-size:13px;"><strong>Password:</strong> <code style="background:#FFFFFF;border:1px solid #CBD5E1;padding:2px 8px;border-radius:6px;font-weight:700;color:#003B66;">${escapeHtml(generatedPassword)}</code></p>
            <p style="margin:8px 0 0;font-size:12px;color:#64748B;">You can update your password anytime after signing in.</p>
          </td>
        </tr>
      </table>`
      : "";

  const accountStatusRow = isAdmin
    ? `<p style="margin:0 0 8px;"><span style="display:inline-block;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${isNewAccount ? "#DCFCE7" : "#E0F2FE"};color:${isNewAccount ? "#15803D" : "#0369A1"};">${isNewAccount ? "New Child Account Created" : "Existing Child Account"}</span></p>`
    : "";

  const bodyHtml = `
    <p style="margin:0 0 12px;">${greeting}</p>
    <p style="margin:0 0 18px;">${intro}</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;margin-bottom:16px;">
      <tr>
        <td class="summary-pad" style="padding:15px 16px;font-size:13.5px;">
          <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#005086;margin-bottom:8px;">Consultation Summary</div>
          ${accountStatusRow}
          <p style="margin:4px 0;"><strong>Client / Child Name:</strong> ${escapeHtml(childName)}</p>
          <p style="margin:4px 0;"><strong>Specialist:</strong> ${escapeHtml(therapistName)}</p>
          <p style="margin:4px 0;"><strong>Primary Therapy Interest:</strong> ${escapeHtml(primaryTherapy)}</p>
          <p style="margin:4px 0;"><strong>Phone / WhatsApp:</strong> ${escapeHtml(childPhone)}</p>
          <p style="margin:4px 0;word-break:break-word;overflow-wrap:anywhere;"><strong>Email:</strong> ${escapeHtml(childEmail)}</p>
          ${notes ? `<p style="margin:8px 0 0;padding-top:8px;border-top:1px dashed #CBD5E1;"><strong>Notes:</strong> ${escapeHtml(notes)}</p>` : ""}
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:14px;font-size:13px;">
      <thead>
        <tr style="background-color:#005086;color:#FFFFFF;text-align:left;">
          <th class="slot-th" style="padding:9px 10px;">Date</th>
          <th class="slot-th" style="padding:9px 10px;">Time Slot</th>
          <th class="slot-th" style="padding:9px 10px;text-align:right;white-space:nowrap;">Fee</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div style="text-align:right;font-size:15px;font-weight:700;color:#003B66;margin-bottom:16px;">
      Total Session Fee: <span style="color:#006B58;white-space:nowrap;">${escapeHtml(formatCurrencyPKR(totalFee))}</span>
    </div>

    ${credentialsBlock}

    ${
      isChild
        ? `<div style="background-color:#ECFDF5;border-left:4px solid #006B58;border-radius:0 10px 10px 0;padding:12px 14px;font-size:13px;color:#065F46;margin-bottom:18px;">
            Please arrive <strong>10 minutes before</strong> your scheduled slot. You will also receive a reminder <strong>1 hour before</strong> your session.
          </div>`
        : ""
    }

    <p style="margin:0;">Warm regards,<br/><strong style="color:#003B66;">Healers Institution Team</strong></p>
  `;

  const subject = isChild
    ? isNewAccount
      ? "Consultation Confirmed & Your Healers Account Details"
      : "Consultation Booking Confirmed — Healers Institution"
    : isTherapist
      ? `New Website Consultation: ${childName} (${primaryTherapy})`
      : `New Website Booking: ${childName} with ${therapistName}`;

  return {
    subject,
    html: wrapBrandedEmail({
      badge,
      heading,
      subheading,
      bodyHtml,
      clinic,
    }),
  };
};

const buildAdminScheduledSessionEmail = ({
  recipientRole = "child",
  recipientName = "",
  otherPartyLabel = "Specialist",
  otherPartyName = "",
  sessions = [],
  clinic = {},
}) => {
  const isTherapist = recipientRole === "therapist";
  const greetingName = recipientName || (isTherapist ? "Therapist" : "Parent / Guardian");
  const totalCount = sessions.length;
  const maxShown = 20;
  const shownSessions = sessions.slice(0, maxShown);
  const remainingCount = Math.max(totalCount - maxShown, 0);

  const rowsHtml = shownSessions
    .map((s) => {
      const timeRange = `${format12Hour(s.startTime)} - ${format12Hour(s.endTime)}`;
      const mins = durationBetween(s.startTime, s.endTime);
      return `
        <tr>
          <td class="slot-td" style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#0F172A;font-weight:600;vertical-align:top;">${escapeHtml(formatDateFriendly(s.date))}</td>
          <td class="slot-td" style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#006B58;font-weight:600;vertical-align:top;">${escapeHtml(timeRange)}</td>
          <td class="slot-td" style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#475569;text-align:right;white-space:nowrap;vertical-align:top;">${mins} min</td>
        </tr>`;
    })
    .join("");

  const intro = isTherapist
    ? `${totalCount === 1 ? "A new therapy session has" : `${totalCount} new therapy sessions have`} been scheduled for you by Healers Institution. Please review your schedule below.`
    : `${totalCount === 1 ? "A new therapy session has" : `${totalCount} new therapy sessions have`} been scheduled for your child at <strong>Healers Institution</strong>. Here are your appointment details:`;

  const bodyHtml = `
    <p style="margin:0 0 12px;">Dear <strong>${escapeHtml(greetingName)}</strong>,</p>
    <p style="margin:0 0 18px;">${intro}</p>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F4F9FD;border:1px solid #D3E6F4;border-radius:12px;margin-bottom:16px;">
      <tr>
        <td class="summary-pad" style="padding:14px 16px;font-size:13.5px;">
          <p style="margin:4px 0;"><strong>${escapeHtml(otherPartyLabel)}:</strong> ${escapeHtml(otherPartyName)}</p>
          <p style="margin:4px 0;"><strong>Total Scheduled:</strong> ${totalCount} ${totalCount === 1 ? "Session" : "Sessions"}</p>
          <p style="margin:4px 0;"><strong>Location:</strong> ${escapeHtml(clinic.address || DEFAULT_CLINIC.address)}</p>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;margin-bottom:14px;font-size:13px;">
      <thead>
        <tr style="background-color:#005086;color:#FFFFFF;text-align:left;">
          <th class="slot-th" style="padding:9px 10px;">Date</th>
          <th class="slot-th" style="padding:9px 10px;">Time Slot</th>
          <th class="slot-th" style="padding:9px 10px;text-align:right;white-space:nowrap;">Duration</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    ${
      remainingCount > 0
        ? `<p style="margin:0 0 14px;font-size:13px;color:#0369A1;font-weight:600;">+ ${remainingCount} additional scheduled session(s). View your complete calendar anytime inside the Healers Mobile App.</p>`
        : ""
    }

    <div style="background-color:#ECFDF5;border-left:4px solid #006B58;border-radius:0 10px 10px 0;padding:12px 14px;font-size:13px;color:#065F46;margin-bottom:18px;">
      ${
        isTherapist
          ? "You will also receive an automatic reminder 1 hour before each session. Check your Healers App for child goals and notes."
          : "We kindly recommend arriving 10 minutes before your scheduled slot. You will also receive a friendly reminder 1 hour prior to each session."
      }
    </div>

    <p style="margin:0;">Warm regards,<br/><strong style="color:#003B66;">Healers Institution Team</strong></p>
  `;

  return {
    subject:
      totalCount === 1
        ? `Session Scheduled: ${formatDateFriendly(sessions[0]?.date)} (${format12Hour(sessions[0]?.startTime)}) — Healers Institution`
        : `${totalCount} Therapy Sessions Scheduled — Healers Institution`,
    html: wrapBrandedEmail({
      badge: totalCount === 1 ? "Session Scheduled" : `${totalCount} Sessions Scheduled`,
      heading: totalCount === 1 ? "New Therapy Session Scheduled" : "Your Therapy Schedule Is Ready",
      subheading: `${otherPartyLabel}: ${otherPartyName}`,
      bodyHtml,
      clinic,
    }),
  };
};

module.exports = {
  buildOneHourReminderEmail,
  buildWebsiteBookingEmail,
  buildAdminScheduledSessionEmail,
  formatCurrencyPKR,
};
