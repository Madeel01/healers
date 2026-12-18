const express = require("express");
const rateLimit = require("express-rate-limit");
const {
  getServicesPublic,
  getDoctorPublic,
  getTherapistAvailableSlots,
  verifyUser,
  createUser,
  getConsultationCaptcha,
  getConsultationSlots,
  bookPublicConsultation,
  getChatbotChildContext,
  getChatbotChildAppointments,
} = require("../controllers/publicController");
const router = express.Router();

const chatbotReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

router.get("/services", getServicesPublic);
router.post("/doctors", getDoctorPublic);
router.post("/doctors-slots", getTherapistAvailableSlots);
router.post("/verify-user", verifyUser);
router.post("/create-user", createUser);
router.get("/consultation/captcha", getConsultationCaptcha);
router.post("/consultation/slots", getConsultationSlots);
router.post("/consultation/book", bookPublicConsultation);
router.get("/chatbot/child-context", chatbotReadLimiter, getChatbotChildContext);
router.get("/chatbot/child-appointments", chatbotReadLimiter, getChatbotChildAppointments);

module.exports = router;