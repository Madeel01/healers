const express = require("express");
const router = express.Router();
const { protect, checkRole } = require("../middleware/authMiddleware");

const {
  createSchedule,
  getSchedule,
  addAppointment,
  updateAppointment,
  deleteAppointment,
  getTherapistSchedules,
  getChildSchedules,
} = require("../controllers/SchedulingController");

router.post("/", protect, createSchedule);

router.get("/", protect, getSchedule);

router.post("/appointment", protect, addAppointment);

router.put("/appointment", protect, updateAppointment);

router.delete("/appointment", protect , deleteAppointment);

router.get("/therapist", protect ,getTherapistSchedules);

router.get("/child", protect, getChildSchedules);

module.exports = router;