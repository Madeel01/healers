const express = require("express");
const router = express.Router();
const { protect, checkRole } = require("../middleware/authMiddleware");

const {
  getTherapistUser,
  getChildPrograms,
  AddPrograms,
  deleteProgram,
  deleteGoal,
  addGoalToProgram,
  updateGoalProgress,
  getChildSessionStats,
  getFeedbackManagementData,
  createFeedback,
  getAttendance,
  updateAttendanceStatus,
  getDashboardStats,
  createLeaveRequest,
  getLeaveRequests,
  getVideosByChild,
  createWeeklyVideo,
  deleteWeeklyVideo,
  createQuarterlyReport,
  getQuarterlyReport,
  getQuarterlyReportsByChild,
  addTherapistFeedbackReply,
  getFeedbackReplies,
  updateFeedbackVisibility,
  getChildProgramsSpeciality,
  getTherapistAttendance,
  markTherapistAttendance,
  updateTherapistAttendance,
  updateVideoTitle,
  getShareStatus,
  updateVideoSharing,
  getTherapistRescheduleSlots,
  therapistCancelAppointments,
  therapistPostponeAppointment,
  getProgramGoalSuggestions,
  getProgramServices,
  getMyTherapistPrograms,
  updateAndResubmitTherapistProgram,
} = require("../controllers/therapistController");

router.get("/dashboard-stats", protect, getDashboardStats);
router.get("/get_therapist_user", protect, getTherapistUser);
router.get("/get_child_programs/speciality/:childId", protect, getChildProgramsSpeciality);
router.get("/get_child_programs/:childId", protect, getChildPrograms);
router.get("/program/goal-suggestions", protect, getProgramGoalSuggestions);
router.get("/program/services", protect, getProgramServices);
router.get("/my-programs", protect, getMyTherapistPrograms);
router.put("/program/:programId/resubmit", protect, updateAndResubmitTherapistProgram);
router.post("/delete_program/:programId/add_goal", protect, addGoalToProgram);
router.post("/add_programs", protect, AddPrograms);
router.delete("/delete_program/:programId", protect, deleteProgram);
router.delete("/delete_program/:programId/goal/:goalId", protect, deleteGoal);
router.patch("/program/:programId/goal/:goalId/progress", protect, updateGoalProgress);
router.get("/get_child_stats/:childId", protect, getChildSessionStats);
router.get("/feedback_management/:childId", protect, getFeedbackManagementData);
router.post("/feedback/create", protect, createFeedback);
router.get("/get_attendance", protect, getAttendance);
router.patch("/update_attendance_status", protect, updateAttendanceStatus);
router.put("/attendance/therapist-status",protect,updateTherapistAttendance);
router.post("/leave-request/create", protect, createLeaveRequest);
router.get("/leave-requests/get", protect, getLeaveRequests);
router.get("/video/child/:childId", protect, getVideosByChild);
router.post("/video/create", protect, createWeeklyVideo);
router.delete("/video/delete/:id", protect, deleteWeeklyVideo);
router.post("/quarterly-reports", protect, createQuarterlyReport);
router.get("/quarterly-reports", protect, getQuarterlyReport);
router.get("/quarterly-reports/all", protect, getQuarterlyReportsByChild);
router.get("/feedback/:feedbackId/replies", protect, getFeedbackReplies);
router.post("/feedback/:feedbackId/reply", protect, addTherapistFeedbackReply);
router.patch("/feedback/:feedbackId/visibility", protect, updateFeedbackVisibility);
router.get("/therapist-attendance", protect, getTherapistAttendance);
router.patch("/therapist-attendance/:appointmentId", protect, markTherapistAttendance);
router.patch("/weekly-videos/:id/title", protect, updateVideoTitle);
router.get("/weekly-videos/:id/share-status", protect, getShareStatus);
router.post("/weekly-videos/:id/share", protect, updateVideoSharing);

router.post("/schedule/slot-options", protect, getTherapistRescheduleSlots);
router.post("/schedule/cancel", protect, therapistCancelAppointments);
router.post("/schedule/postpone", protect, therapistPostponeAppointment);


module.exports = router;
