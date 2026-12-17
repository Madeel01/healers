import apiClient from '../apiClient';

export const Overview = async () => {
  const response = await apiClient.get("/admin/overview");
  return response.data;
};

export const getAllUsers = async (params) => {
  const res = await apiClient.get("/admin/all_users", { params });
  return res.data;
};
export const createAdmin = async (payload) => {
  const res = await apiClient.post("/admin/admins", payload);
  return res.data;
};
export const updateAdmin = async (id, payload) => {
  const res = await apiClient.put(`/admin/admins/${id}`, payload);
  return res.data;
};
export const deleteAdmin = async (id) => {
  const res = await apiClient.delete(`/admin/admins/${id}`);
  return res.data;
};
export const createManager = async (payload) => {
  const res = await apiClient.post("/admin/manager", payload);
  return res.data;
};
export const updateManager = async (id, payload) => {
  const res = await apiClient.put(`/admin/manager/${id}`, payload);
  return res.data;
};
export const deleteManager = async (id) => {
  const res = await apiClient.delete(`/admin/manager/${id}`);
  return res.data;
};

export const getTherapistSchedule = async (therapistId, params) => {
  const res = await apiClient.get(`/admin/therapists/${therapistId}/schedule`, { params });
  return res.data;
};
export const childUsers = (params) => apiClient.get("/admin/children", { params });

export const createChild = (data) => apiClient.post("/admin/children", data);

export const updateChild = (id, data) => apiClient.put(`/admin/children/${id}`, data);

export const deleteChild = (id) => apiClient.delete(`/admin/children/${id}`);

export const getChildSchedule = async (childId, params) => {
  const res = await apiClient.get(`/admin/children/${childId}/schedule`, { params });
  return res.data;
};
export const getChildBatchOptions = async (childId) => {
  const res = await apiClient.get(`/admin/children/${childId}/batch-options`);
  return res.data;
};
export const getChildCustomSlotOptions = async (childId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom-slot-options`, body);
  return res.data;
};
export const getChildCustomWeekOptions = async (childId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom-week-options`, body);
  return res.data; 
};
export const previewChildCustomSchedule = async (childId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom-schedule/preview`, body);
  return res.data; 
}
export const saveChildCustomSchedule = async (childId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom-schedule`, body);
  return res.data; 
};

export const createChildCustomAppointment = async (childId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom-appointments`, body);
  return res.data;
};

export const deleteChildCustomAppointment = async (childId, appointmentId, scope) => {
  const res = await apiClient.delete(`/admin/children/${childId}/custom-appointments/${appointmentId}`, {
    params: scope ? { scope } : undefined,
  });
  return res.data;
};
export const bulkDeleteAppointments = async (items) => {
  const res = await apiClient.post("/admin/schedule/bulk-delete", { items });
  return res.data;
};
export const cancelChildCustomAppointment = async (childId, appointmentId, scope) => {
  const res = await apiClient.post(
    `/admin/children/${childId}/custom/${appointmentId}/cancel`,
    scope ? { scope } : undefined
  );
  return res.data;
};
export const postponeChildCustomAppointment = async (childId, appointmentId, body) => {
  const res = await apiClient.post(`/admin/children/${childId}/custom/${appointmentId}/postpone`, body);
  return res.data;
};
export const bulkPostponeAppointments = async (items) => {
  const res = await apiClient.post("/admin/appointments/bulk-postpone", { items });
  return res.data;
};
export const bulkCancelAppointments = async (items) => {
  const res = await apiClient.post("/admin/appointments/bulk-cancel", { items }); 
  return res.data;
};

export const getSessions = (params) => apiClient.get("/admin/schedule", { params }).then((r) => r.data);

///////////////////// Therapist API's /////////////////////////////
export const therapistUsers = async (params = {}) => {
  const response = await apiClient.get("/admin/get_therapists", { params });
  return response.data;
};

export const AssignTheraistChild = async () => {
  const response = await apiClient.get("/admin/get_therapists_child");
  return response.data;
};

export const getProgramTherapistsApi = async ({
  page = 1,
  limit = 5,
  search = "",
}) => {
  const response = await apiClient.get(
    "/admin/program/therapists",
    { params: { page, limit, search } },
  );
  return response.data;
};

export const getProgramTherapistChildrenApi = async ({
  therapistId,
  page = 1,
  limit = 5,
  search = "",
}) => {
  const response = await apiClient.get(
    `/admin/program/therapists/${therapistId}/children`,
    { params: { page, limit, search } },
  );
  return response.data;
};

export const getPendingProgramsApi = async (paramsOrStatus = "pending") => {
  const params =
    typeof paramsOrStatus === "string"
      ? { status: paramsOrStatus }
      : {
          status: paramsOrStatus?.status || "pending",
          page: paramsOrStatus?.page || 1,
          limit: paramsOrStatus?.limit || 10,
          search: paramsOrStatus?.search || "",
        };
  const response = await apiClient.get("/admin/program/pending", { params });
  return response.data;
};

export const getPendingProgramsCountApi = async () => {
  const response = await apiClient.get("/admin/program/pending-count");
  return response.data;
};

export const approveProgramRequestApi = async (programId) => {
  const response = await apiClient.patch(`/admin/program/${programId}/approve`);
  return response.data;
};

export const rejectProgramRequestApi = async (programId, reason) => {
  const response = await apiClient.patch(`/admin/program/${programId}/reject`, {
    reason,
  });
  return response.data;
};

export const createTherapist = async (payload) => {
  const response = await apiClient.post("/admin/therapists", payload);
  return response.data;
};

export const updateTherapist = async (id, payload) => {
  const response = await apiClient.put(`/admin/therapists/${id}`, payload);
  return response.data;
};

export const deleteTherapist = async (id) => {
  const response = await apiClient.delete(`/admin/therapists/${id}`);
  return response.data;
};

export const assignChildrenToTherapist = async ({ therapistId, addChildIds, removeChildIds }) => {
  const response = await apiClient.post("/admin/therapists/assign", {
    therapistId,
    addChildIds,
    removeChildIds,
  });
  return response.data;
};

///////////////////// Schedule API's /////////////////////////////
export const createSchedule = (body) => apiClient.post("/scheduling", body).then((r) => r.data);

export const getSchedule = (params) => apiClient.get("/scheduling", { params }).then((r) => r.data);

export const addAppointment = (body) => apiClient.post("/scheduling/appointment", body).then((r) => r.data);

export const updateAppointment = (body) => apiClient.put("/scheduling/appointment", body).then((r) => r.data);

export const deleteAppointment = (body) =>
  apiClient.delete("/scheduling/appointment", { data: body }).then((r) => r.data);

export const getTherapistSchedules = (params) => apiClient.get("/scheduling/therapist", { params }).then((r) => r.data);

///////////////////// Leave Request API's /////////////////////////////
export const getLeaveRequests = (params) => apiClient.get("/admin/leave-requests", { params });

export const approveLeaveRequest = (id) => apiClient.put(`/admin/leave-requests/${id}/approve`);

export const rejectLeaveRequest = (id, rejectionReason) =>
  apiClient.put(`/admin/leave-requests/${id}/reject`, { rejectionReason });
// export const markAllLeavesSeen = () =>
//   apiClient.patch("/admin/leave-requests/mark-all-seen");
export const getStaffOnLeaveToday = (params) => apiClient.get("/admin/leave-requests/on-leave-today",{ params });

///////////////////// Feedback Request API's /////////////////////////////
export const getFeedbackRequests = (params) => apiClient.get(`/admin/feedback/${params.status}`);

export const deleteFeedback = (feedbackId) => apiClient.delete(`/admin/feedback/${feedbackId}`);

export const getFeedbackReplies = async (feedbackId) => {
  const response = await apiClient.get(
    `/admin/feedback/${feedbackId}/replies`,
  );
  return response.data;
};

export const addFeedbackReply = async (feedbackId, message) => {
  const response = await apiClient.post(
    `/admin/feedback/${feedbackId}/replies`,
    { message },
  );
  return response.data;
};

///////////////////// Batch API's /////////////////////////////

export const getBatches = (params) => apiClient.get("/admin/batches", { params }).then((r) => r.data);

export const createBatch = (data) => apiClient.post("/admin/batches", data).then((r) => r.data);

export const getBatchPackageOptions = () => apiClient.get("/admin/batches/batch-packages").then((r) => r.data);

export const getBatchScheduleData = (batchId) =>
  apiClient.get(`/admin/batches/schedule/${batchId}`).then((r) => r.data);

export const getBatchTherapistOptions = (batchId) =>
  apiClient.get(`/admin/batches/${batchId}/therapist-options`).then((r) => r.data);

export const getBatchSlotOptions = (batchId, data) =>
  apiClient.post(`/admin/batches/${batchId}/schedule/options`, data).then((r) => r.data);

export const previewBatchSchedule = (batchId, data) =>
  apiClient.post(`/admin/batches/${batchId}/schedule/preview`, data).then((r) => r.data);

export const saveBatchSchedule = (batchId, data) =>
  apiClient.post(`/admin/batches/${batchId}/schedule`, data).then((r) => r.data);

export const getBatchEligibleChildren = (batchId, search = "") =>
  apiClient
    .get(`/admin/batches/${batchId}/eligible-children`, { params: { search } })
    .then((r) => r.data);

export const updateBatchChildren = (batchId, data) =>
  apiClient.put(`/admin/batches/${batchId}/children`, data).then((r) => r.data);

export const removeBatchAssignment = (batchId, assignmentId) =>
  apiClient
    .delete(`/admin/batches/${batchId}/assignments/${assignmentId}`)
    .then((r) => r.data);

export const updateBatch = (id, data) => apiClient.put(`/admin/batches/${id}`, data).then((r) => r.data);

export const getSessionSlotOptions = async (batchId, assignmentId, body) => {
  const res = await apiClient.post(`/admin/batches/${batchId}/assignments/${assignmentId}/slot-options`, body);
  return res.data;
};

export const createAdditionalSession = async (batchId, assignmentId, body) => {
  const res = await apiClient.post(`/admin/batches/${batchId}/assignments/${assignmentId}/additional`, body);
  return res.data;
};

export const postponeBatchSession = async (batchId, assignmentId, sessionId, body) => {
  const res = await apiClient.post(
    `/admin/batches/${batchId}/assignments/${assignmentId}/sessions/${sessionId}/postpone`,
    body,
  );
  return res.data;
};

export const deleteBatchSession = (batchId, assignmentId, sessionId) =>
  apiClient
    .delete(`/admin/batches/${batchId}/assignments/${assignmentId}/sessions/${sessionId}`)
    .then((r) => r.data);

export const getAllPackages = async (page = 1, limit = 5, search = "", type = '') => {
  const res = await apiClient.get("/admin/packages", { params: { page, limit, search, type } });
  return res.data;
};

export const getPackageById = (packageId) =>
  apiClient
    .get(`/admin/packages/${packageId}`)
    .then((res) => res.data);
export const getAvailablePackageServices = () =>
  apiClient
    .get(`/admin/packages/available-services`)
    .then((res) => res.data);

export const createPackage = (body) =>
  apiClient
    .post("/admin/packages", body)
    .then((res) => res.data);

export const updatePackage = (packageId, body) =>
  apiClient
    .put(`/admin/packages/${packageId}`, body)
    .then((res) => res.data);

export const deletePackage = (packageId) =>
  apiClient
    .delete(`/admin/packages/${packageId}`)
    .then((res) => res.data);

export const deleteBatch = (id) => apiClient.delete(`/admin/batches/${id}`).then((r) => r.data);

///////////////////// BroadCast API's /////////////////////////////
export const createBroadcast = (formData) =>
  apiClient.post("/admin/broadcast", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });

export const updateBroadcast = (broadcastId, formData) =>
  apiClient.put(`/admin/broadcast/${broadcastId}`, formData, { headers: { "Content-Type": "multipart/form-data" } });

export const getBroadcastById = (broadcastId) => apiClient.get(`/admin/broadcast/${broadcastId}`);

export const getBroadcasts = (page = 1, limit = 20, search = "", status = "", type = "") =>
  apiClient.get("/admin/broadcast", { params: { page, limit, search, status, type } });

export const deleteBroadcast = (broadcastId, IsHide = false, userID = null) =>
  apiClient.delete(`/admin/broadcast/${broadcastId}`, {
    data: {
      IsHide,
      userID,
    },
  });

///////////////////// Complaints API's /////////////////////////////
export const getComplaints = (params = {}) => apiClient.get("/admin/complaints", { params }).then((res) => res.data);

export const resolveComplaint = (complaintId, resolutionNote = "") =>
  apiClient
    .put(`/admin/complaints/${complaintId}/resolve`, { resolutionNote })
    .then((res) => res.data);

export const updateComplaintPriority = (complaintId, priority) =>
  apiClient
    .put(`/admin/complaints/${complaintId}/priority`, { priority })
    .then((res) => res.data);

export const getComplaintMessages = (complaintId) =>
  apiClient.get(`/admin/complaints/${complaintId}/messages`).then((res) => res.data);

export const sendComplaintMessage = (complaintId, text) =>
  apiClient
    .post(`/admin/complaints/${complaintId}/messages`, { text })
    .then((res) => res.data);

///////////////////// Common API's /////////////////////////////
export const getParents = (params = {}) => apiClient.get("/admin/parents", { params }).then((res) => res.data);

export const getUsersByRole = async (params = {}) => {
  const response = await apiClient.get("/admin/users", { params });
  return response.data;
};

///////////////////// Notification API's /////////////////////////////
export const getAllNotifications = (params) => apiClient.get("/admin/notifications", { params }).then((r) => r.data);

export const markNotificationRead = (id) => apiClient.put(`/admin/notifications/${id}/read`).then((r) => r.data);

export const markAllNotificationsRead = () => apiClient.put("/admin/notifications/read-all").then((r) => r.data);

///////////////////// Availability API's /////////////////////////////
export const getAvailability = (params) =>
  apiClient.get("/admin/scheduling/availability", { params }).then((r) => r.data);

export const createAvailability = (body) => apiClient.post("/admin/scheduling/availability", body).then((r) => r.data);

export const updateAvailability = (id, body) =>
  apiClient.put(`/admin/scheduling/availability/${id}`, body).then((r) => r.data);

export const deleteAvailability = (id) => apiClient.delete(`/admin/scheduling/availability/${id}`).then((r) => r.data);

export const getServices = async (params = {}) => {
  const response = await apiClient.get("/admin/services", { params });
  return response.data;
};

export const createService = async (payload) => {
  const response = await apiClient.post("/admin/services", payload);
  return response.data;
};

export const updateService = async (id, payload) => {
  const response = await apiClient.put(`/admin/services/${id}`, payload);
  return response.data;
};

export const deleteService = async (id) => {
  const response = await apiClient.delete(`/admin/services/${id}`);
  return response.data;
};

export const createInvoiceApi = async (data) => {
  const response = await apiClient.post(
    "/admin_invoice/invoice",
    data,
  );
  return response.data;
};

export const getInvoicesApi = async ({
  page = 1,
  limit = 5,
  status = "All Statuses",
  search = "",
  childId,
} = {}) => {
  try {
    const params = {
      page,
      limit,
    };

    if (status && status !== "All Statuses") {
      params.status = status;
    }

    if (search.trim()) {
      params.search = search.trim();
    }

    if (childId) {
      params.childId = childId;
    }

    const response = await apiClient.get("/admin_invoice/invoices", {
      params,
    });

    return response.data;
  } catch (error) {
    console.error(
      "getInvoicesApi error:",
      error?.response?.data || error.message,
    );

    throw error;
  }
};
export const getInvoiceByIdApi = async (invoiceId) => {
  const response = await apiClient.get(
    `/admin_invoice/invoice/${invoiceId}`,
  );
  return response.data;
};

export const addInvoicePaymentApi = async (
  invoiceId,
  data,
) => {
  const response = await apiClient.post(
    `/admin_invoice/invoice/${invoiceId}/payment`,
    data,
  );
  return response.data;
};

export const getInvoiceChildrenApi = async (
  params = {},
) => {
  const response = await apiClient.get(
    "/admin_invoice/invoice/children",
    { params },
  );
  return response.data;
};

export const downloadInvoicePdfApi = (invoiceId) =>
  apiClient.get(`/admin_invoice/invoice/${invoiceId}/download`, {
    responseType: "arraybuffer",
    headers: {
      Accept: "application/pdf",
    },
  });

export const updateInvoiceStatusApi = async (invoiceId, status, extra = {}) => {
  const response = await apiClient.patch(
    `/admin_invoice/invoice/${invoiceId}/status`,
    {
      status,
      ...extra,
    },
  );
  return response.data;
};

export const getInvoiceDashboardSummaryApi = async () => {
  const response = await apiClient.get(
    "/admin_invoice/dashboard-summary",
  );

  return response.data;
};

export const getSettings = async () => {
  const res = await apiClient.get("/admin/settings");
  return res.data;
};

export const saveSettings = async (payload) => {
  const res = await apiClient.put("/admin/settings", payload);
  return res.data;
};

export const sendFeedbackReminder = async (appointmentId, childId) => {
  const response = await apiClient.post("/admin/feedback/send-reminder", {
    appointmentId,
    ...(childId ? { childId } : {}),
  });
  return response.data;
};
export const uploadChildDocument = async (file) => {
  const name = file.name || `upload-${Date.now()}`;
  const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(name);

  const form = new FormData();
  form.append("file", {
    uri: file.uri,
    name,
    type: file.mimeType || (isPdf ? "application/pdf" : "image/jpeg"),
  });

  const res = await apiClient.post("/admin/children/documents", form, {
    headers: { "Content-Type": "multipart/form-data" },
    timeout: 120000,
  });
  return res.data.data;
};

export const getConversationId = async (senderId,receiverId) => {
  const response = await apiClient.get(`/chat/${senderId}/${receiverId}/conversation-id`);
  return response.data;
}
export const getFeeDetailsApi = async (params) => {
  const res = await apiClient.get("/admin/invoices/fee-details", { params });
  return res.data;
};

export const getAdminQuarterlyReports = async (params) => {
  const res = await apiClient.get("/admin/quarterly-reports", { params });
  return res.data;
};

export const getAdminAttendanceApi = (params) => {
  return apiClient.get("/admin/attendance-report", {
    params,
  });
};
export const updateAdminAttendanceApi = async (payload) => {
  const res = await apiClient.patch("/admin/attendance", payload);
  return res.data;
};
export const getSessionFeeInfo = async (childId, therapistId, billingMonth) => {
  const res = await apiClient.get(`/admin/children/${childId}/session-fee-info`, {
    params: {
      therapistId,
      ...(billingMonth ? { billingMonth } : {}),
    },
  });
  return res.data;
};