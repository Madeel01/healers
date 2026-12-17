const express = require("express");
const {
  getServicesPublic,
  getDoctorPublic,
  getTherapistAvailableSlots,
  verifyUser,
  createUser,
  getConsultationCaptcha,
  getConsultationSlots,
  bookPublicConsultation,
} = require("../controllers/publicController");
const router = express.Router();

router.get("/services", getServicesPublic);
router.post("/doctors", getDoctorPublic);
router.post("/doctors-slots", getTherapistAvailableSlots);
router.post("/verify-user", verifyUser);
router.post("/create-user", createUser);
router.get("/consultation/captcha", getConsultationCaptcha);
router.post("/consultation/slots", getConsultationSlots);
router.post("/consultation/book", bookPublicConsultation);

module.exports = router;