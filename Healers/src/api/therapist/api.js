import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';

import apiClient from '../apiClient';

export const getDashboardStatsApi = async (params = {}) => {
  try {
    const response = await apiClient.get("/therapist/dashboard-stats", { params });
    return response.data;
  } catch (error) {
    console.error("Error fetching dashboard stats:", error?.response?.data || error.message);
    throw error;
  }
};

export const therapistUsers = async (params = {}) => {
  const response = await apiClient.get("/therapist/get_therapist_user", { params });
  return response.data;
};

export const getChildPrograms = async (childId, therapistId) => {
  const response = await apiClient.get(`/therapist/get_child_programs/${childId}`, {
    params: { therapistId },
  });
  return response.data;
};
export const getChildProgramSpeciality = async (childId, therapistId) => {
  const response = await apiClient.get(`/therapist/get_child_programs/speciality/${childId}`, {
    params: { therapistId },
  });
  return response.data;
};

export const AddPrograms = async (payload) => {
  const response = await apiClient.post("/therapist/add_programs", payload);
  return response.data;
};

export const addGoalToProgramApi = async (programId, title) => {
  const response = await apiClient.post(`/therapist/delete_program/${programId}/add_goal`, {
    title,
  });
  return response.data;
};

export const deleteProgramApi = async (programId) => {
  const response = await apiClient.delete(`/therapist/delete_program/${programId}`);
  return response.data;
};

export const deleteGoalApi = async (programId, goalId) => {
  const response = await apiClient.delete(`/therapist/delete_program/${programId}/goal/${goalId}`);
  return response.data;
};

export const updateGoalProgressApi = async (programId, goalId, progress) => {
  const response = await apiClient.patch(
    `/therapist/program/${programId}/goal/${goalId}/progress`,
    { progress },
  );
  return response.data;
};

export const getChildStatsApi = async (childId, therapistId) => {
  const response = await apiClient.get(`/therapist/get_child_stats/${childId}`, {
    params: therapistId ? { therapistId } : {},
  });

  return response.data;
};

export const feedbackManagement = async (
  ID,
  selectedChildId = "all",
  { dateFilter = "all", fromDate = "", toDate = "" } = {},
) => {
  const targetChildId = selectedChildId || "all";
  const response = await apiClient.get(
    `/therapist/feedback_management/${targetChildId}`,
    {
      params: {
        ID,
        dateFilter,
        ...(dateFilter === "custom" && fromDate ? { fromDate } : {}),
        ...(dateFilter === "custom" && toDate ? { toDate } : {}),
      },
    },
  );
  return response.data;
};

export const createFeedback = async (payload) => {
  const response = await apiClient.post("/therapist/feedback/create", payload);
  return response.data;
};

export const getAttendanceApi = async (params = {}) => {
  const response = await apiClient.get("/therapist/get_attendance", { params });
  return response.data;
};

export const updateTherapistAttendanceApi = async (payload) => {
  const response = await apiClient.put("therapist/attendance/therapist-status", payload);
  return response.data;
};

export const updateAttendanceStatusApi = async (payload) => {
  const response = await apiClient.patch("/therapist/update_attendance_status", payload);
  return response.data;
};

export const createLeaveRequestApi = async (payload) => {
  try {
    const response = await apiClient.post("/therapist/leave-request/create", payload);
    return response.data;
  } catch (error) {
    console.error("Error submitting leave request:", error?.response?.data || error.message);
    throw error?.response?.data || error;
  }
};

export const getLeaveRequestsApi = async ({ page = 1, limit = 5 } = {}) => {
  try {
    const response = await apiClient.get("/therapist/leave-requests/get", {
      params: { page, limit },
    });
    return response.data;
  } catch (error) {
    console.error("Error submitting leave request:", error?.response?.data || error.message);
    throw error?.response?.data || error;
  }
};

export const uploadToCloudinaryFileSystem = async (
  fileUri,
  resourceType = "video",
) => {
  const CLOUD_NAME = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const UPLOAD_PRESET = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET;

  try {
    if (!fileUri) {
      throw new Error("Video URI is required.");
    }

    // console.log("Uploading video:", fileUri);

    const uploadUrl = `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`;

    const file = new File(fileUri);
    const sizeMB = file.size / (1024 * 1024);

    console.log("File exists:", file.exists);
    console.log("File type:", file.type);
    console.log("File size MB:", sizeMB.toFixed(2));
    if (!file.exists) {
      throw new Error("Video file does not exist.");
    }

    const formData = new FormData();

    formData.append("file", file);
    formData.append("upload_preset", UPLOAD_PRESET);

    const response = await fetch(uploadUrl, {
      method: "POST",
      body: formData,
    });

    console.log("Cloudinary status:", response.status);

    const data = await response.json();

    // console.log("Cloudinary response:", data);

    if (!response.ok) {
      throw new Error(
        data?.error?.message || "Cloudinary upload failed.",
      );
    }

    console.log(
      "Cloudinary upload successful:",
      data.secure_url,
    );

    return data;
  } catch (error) {
    console.error("Cloudinary Upload Error:", error);
    throw error;
  }
};

export const getChildVideosApi = async (childId, page = 1, limit = 2, search = "") => {
  const response = await apiClient.get(
    `/therapist/video/child/${childId}?page=${page}&limit=${limit}&search=${encodeURIComponent(search)}`,
  );

  return response.data;
};

export const createWeeklyVideoApi = async (payload) => {
  const response = await apiClient.post("/therapist/video/create", payload);
  return response.data;
};

export const deleteWeeklyVideoApi = async (id) => {
  const response = await apiClient.delete(`/therapist/video/delete/${id}`);
  return response.data;
};

export const createQuarterlyReport = async (data) => {
  try {
    const response = await apiClient.post(
      "/therapist/quarterly-reports",
      data,
    );

    return response.data;
  } catch (error) {
    console.error(
      "createQuarterlyReport error:",
      error?.response?.data || error,
    );

    throw error;
  }
};

export const getQuarterlyReport = async ({
  userId,
  year,
  quarter,
}) => {
  try {
    const response = await apiClient.get(
      "/therapist/quarterly-reports",
      {
        params: {
          userId,
          year,
          quarter,
        },
      },
    );

    return response.data;
  } catch (error) {
    console.error(
      "getQuarterlyReport error:",
      error?.response?.data || error,
    );

    throw error;
  }
};

export const getQuarterlyReportsByChild = async ({ userId, year }) => {
  try {
    const response = await apiClient.get(
      "/therapist/quarterly-reports/all",
      {
        params: {
          userId,
          year,
        },
      },
    );

    return response.data;
  } catch (error) {
    console.error(
      "getQuarterlyReportsByChild error:",
      error?.response?.data || error,
    );

    throw error;
  }
};

export const addTherapistFeedbackReply = async (feedbackId, message) => {
  const response = await apiClient.post(`/therapist/feedback/${feedbackId}/reply`, {
    message,
  });

  return response.data;
};

export const getFeedbackReplies = async (feedbackId) => {
  const response = await apiClient.get(
    `/therapist/feedback/${feedbackId}/replies`,
  );
  return response.data;
};

export const updateFeedbackVisibility = async (feedbackId, isVisibleToParent) => {
  const response = await apiClient.patch(
    `/therapist/feedback/${feedbackId}/visibility`,
    {
      isVisibleToParent,
    },
  );

  return response.data;
};

export const getTherapistAttendanceApi = () => {
  return apiClient.get("/therapist/therapist-attendance");
};

export const markTherapistAttendanceApi = (appointmentId, status) => {
  return apiClient.patch(
    `/therapist/therapist-attendance/${appointmentId}`,
    { status },
  );
};

export const updateWeeklyVideoTitleApi = async (videoId, title) => {
  const response = await apiClient.patch(`/therapist/weekly-videos/${videoId}/title`, { title });
  return response.data;
};

export const getShareStatusApi = async (videoId, search = "") => {
  const response = await apiClient.get(`/therapist/weekly-videos/${videoId}/share-status`, {
    params: { search },
  });
  return response.data;
};

export const updateVideoSharingApi = async (videoId, payload) => {
  const response = await apiClient.post(`/therapist/weekly-videos/${videoId}/share`, payload);
  return response.data;
};

export const getTherapistSlotOptionsApi = async (body) => {
  const res = await apiClient.post("/therapist/schedule/slot-options", body);
  return res.data;
};

export const therapistCancelAppointmentsApi = async (items) => {
  const res = await apiClient.post("/therapist/schedule/cancel", { items });
  return res.data;
};

export const therapistPostponeAppointmentApi = async (body) => {
  const res = await apiClient.post("/therapist/schedule/postpone", body);
  return res.data;
};

export const getProgramGoalSuggestionsApi = async ({
  serviceName = "",
  serviceId = "",
  q = "",
  exclude = [],
  limit = 4,
} = {}) => {
  const res = await apiClient.get("/therapist/program/goal-suggestions", {
    params: {
      serviceName,
      serviceId,
      q,
      exclude: Array.isArray(exclude) ? exclude.join("||") : "",
      limit,
    },
  });
  return res.data;
};

export const getProgramServicesApi = async () => {
  const res = await apiClient.get("/therapist/program/services");
  return res.data;
};

export const getMyTherapistProgramsApi = async (params = {}) => {
  const res = await apiClient.get("/therapist/my-programs", { params });
  return res.data;
};

export const resubmitTherapistProgramApi = async (programId, payload) => {
  const res = await apiClient.put(`/therapist/program/${programId}/resubmit`, payload);
  return res.data;
};
