const fs = require("fs");
const path = require("path");
const nodemailer = require("nodemailer");
require("dotenv").config();

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 465),
  secure: true,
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

const sendEmail = async ({ to, subject, html, attachments = [] }) => {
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

    const info = await transporter.sendMail({
      from: `"Healers Institution" <${process.env.SMTP_USER}>`,
      to,
      subject,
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
