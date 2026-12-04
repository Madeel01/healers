const express = require("express");
const { getServicesPublic, getDoctorPublic, getTherapistAvailableSlots, verifyUser, createUser } = require("../controllers/publicController");
const router = express.Router();

router.get("/services", getServicesPublic);
router.post("/doctors", getDoctorPublic);
router.post("/doctors-slots", getTherapistAvailableSlots);
router.post("/verify-user", verifyUser);
router.post("/create-user", createUser);

module.exports = router;