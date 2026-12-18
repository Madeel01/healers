const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
require("dotenv").config();

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 465),
  secure: Number(process.env.SMTP_PORT || 465) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  tls: {
    rejectUnauthorized: false,
  },
});

const LOGO_CANDIDATES = [
  path.join(__dirname, "..", "assets", "logo.png"),
  path.join(__dirname, "..", "..", "healers-portal-web", "assets", "logo.png"),
];

const resolveHealersLogoPath = () => {
  for (const candidate of LOGO_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
};

// Auto-generate clean plain-text fallback from HTML (strongly improves inbox deliverability)
const htmlToPlainText = (html = "") =>
  String(html || "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<\/(p|div|tr|h1|h2|h3|h4|li|table)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/td>/gi, "  ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&bull;/gi, "•")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const sendEmail = async ({ to, subject, html, text, replyTo, attachments = [] }) => {
  try {
    console.log("📧 Sending email to:", to);

    const finalAttachments = Array.isArray(attachments) ? [...attachments] : [];
    const needsLogo =
      typeof html === "string" &&
      html.includes("cid:healers-logo") &&
      !finalAttachments.some((a) => a?.cid === "healers-logo");

    if (needsLogo) {
      const logoPath = resolveHealersLogoPath();
      if (logoPath) {
        finalAttachments.push({
          filename: "healers-logo.png",
          path: logoPath,
          cid: "healers-logo",
          contentDisposition: "inline",
        });
      }
    }

    const fromName = process.env.SMTP_FROM_NAME || "Healers Institution";
    const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
    const resolvedReplyTo =
      replyTo || process.env.SMTP_REPLY_TO || "thehealerskpk@gmail.com";

    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      replyTo: resolvedReplyTo,
      to,
      subject,
      text: text || htmlToPlainText(html),
      html,
      ...(finalAttachments.length > 0 ? { attachments: finalAttachments } : {}),
    });

    console.log("✅ Email sent:", info.messageId);

    return info;
  } catch (error) {
    console.error("❌ Email sending failed:", {
      code: error.code,
      message: error.message,
      host: error.host,
    });

    throw error;
  }
};

module.exports = sendEmail;
