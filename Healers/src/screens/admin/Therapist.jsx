import React, { useContext, useEffect, useRef, useState } from "react";

import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  Image,
  TextInput,
  TouchableOpacity,
  View,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { adminLoginAsUserApi } from "../../api/authApi";
import Feather from "@expo/vector-icons/Feather";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import { canOpenScreen } from "../../utils/permissions";

import {
  assignChildrenToTherapist,
  createTherapist,
  deleteTherapist,
  getServices,
  getUsersByRole,
  therapistUsers,
  updateTherapist,
  getSettings,
} from "../../api/admin/api";
import { AuthContext } from "../../context/AuthContext";
import { colors, commonStyles, fonts } from "../../styles/theme";
import { fontSize, hp, wp } from "../../utils/responsive";
const DURATIONS = ["30", "45","60", "90", "120"];
const EMPTY_FEES = { "30": "", "45": "", "60": "", "90": "", "120": "" };
const AVATAR_COLORS = [
  "#0B4A6F",
  "#7C3AED",
  "#DC2626",
  "#059669",
  "#D97706",
  "#DB2777",
  "#2563EB",
  "#0891B2",
  "#65A30D",
  "#9333EA",
  "#EA580C",
  "#0D9488",
];
const getAvatarColor = (str = "") => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % AVATAR_COLORS.length;
  return AVATAR_COLORS[index];
};
const Avatar = ({ uri, name, color, style, textStyle }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (uri && !failed) {
    return (
      <Image
        source={{ uri }}
        style={[style, { backgroundColor: color }]}
        resizeMode="cover"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <View
      style={[
        style,
        uri && !failed
          ? {}
          : {
              borderWidth: 1,
              borderColor: colors.primary,
              backgroundColor: colors.primary,
            },
      ]}
    >
      <FontAwesome5 name="user-md" size={fontSize(25)} color="white" />
      {/* <Text style={textStyle}>
        {name?.trim()?.charAt(0)?.toUpperCase() || "?"}
      </Text> */}
    </View>
  );
};
const STATUS_FILTERS = [
  { label: "All", value: "all" },
  { label: "Active", value: "active" },
  { label: "Inactive", value: "inactive" },
];

const ACTIVE_OPTIONS = [
  { label: "Active", value: true },
  { label: "Inactive", value: false },
];

const SegmentedToggle = ({ options, value, onChange }) => (
  <View style={styles.segmentWrap}>
    {options.map((opt) => {
      const selected = value === opt.value;

      return (
        <TouchableOpacity
          key={String(opt.value)}
          style={[styles.segmentItem, selected && styles.segmentItemOn]}
          activeOpacity={0.8}
          onPress={() => onChange(opt.value)}
        >
          <Text style={[styles.segmentText, selected && styles.segmentTextOn]}>
            {opt.label}
          </Text>
        </TouchableOpacity>
      );
    })}
  </View>
);
const DetailRow = ({ icon, label, value, onPress }) => (
  <TouchableOpacity
    activeOpacity={onPress ? 0.7 : 1}
    onPress={onPress}
    disabled={!onPress}
    style={styles.detailRow}
  >
    <View style={styles.detailIconWrap}>
      <Feather name={icon} size={fontSize(16)} color="#0B4A6F" />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value || "—"}</Text>
    </View>
  </TouchableOpacity>
);
export default function TherapistsScreen({ navigation }) {
  const { user, loginAsUser } = useContext(AuthContext);
  const userId = user?.id;
  const insets = useSafeAreaInsets();
  const [therapists, setTherapists] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("all");
  const [activeBottomTab, setActiveBottomTab] = useState("Therapists");
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState(null);
  const [selectedSpecilites, setSelectedSpecilites] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [saving, setSaving] = useState(false);
  const [touchedChildIds, setTouchedChildIds] = useState([]);
  const [services, setServices] = useState([]);
  const [loginLoadingId, setLoginLoadingId] = useState(null);

  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const [selectedDays, setSelectedDays] = useState(["Mon", "Fri"]);

  const [newTherapist, setNewTherapist] = useState({});
  const [editingTherapistId, setEditingTherapistId] = useState(null);
  const can = (screen) => canOpenScreen(user?.role, user?.permissions, screen);
  // ---- Assign Child modal state ----
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assignStep, setAssignStep] = useState(1);
  const [assignTherapistSearch, setAssignTherapistSearch] = useState("");
  const [assignChildSearch, setAssignChildSearch] = useState("");
  const [assignTherapistResults, setAssignTherapistResults] = useState([]);
  const [assignChildResults, setAssignChildResults] = useState([]);
  const [selectedAssignTherapist, setSelectedAssignTherapist] = useState(null);
  const [selectedChildIds, setSelectedChildIds] = useState([]);
  const [assignLoading, setAssignLoading] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [password, setPassword] = useState("");
  const [sessionFees, setSessionFees] = useState(EMPTY_FEES);
  const [systemFees, setSystemFees] = useState(EMPTY_FEES);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [originalAssignedIds, setOriginalAssignedIds] = useState([]);
  const [draftSpecialty, setDraftSpecialty] = useState("All");
  const [draftStatus, setDraftStatus] = useState("all");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [viewTherapist, setViewTherapist] = useState(null);
  const canSeeMessages = can("ChildMessages");
  const canSeeSchedule = can("Schedule");
  const isPhoneValid =
    !newTherapist.phone || /^(03\d{9}|\+923\d{9})$/.test(newTherapist.phone);

  const activeFilterCount =
    (selectedFilter !== "All" ? 1 : 0) + (statusFilter !== "all" ? 1 : 0);

  const openFilterModal = () => {
    setDraftSpecialty(selectedFilter);
    setDraftStatus(statusFilter);
    setIsFilterModalOpen(true);
  };

  const applyFilters = () => {
    setSelectedFilter(draftSpecialty);
    setStatusFilter(draftStatus);
    setIsFilterModalOpen(false);
  };

  const resetFilters = () => {
    setDraftSpecialty("All");
    setDraftStatus("all");
  };

  const isEditMode = editingTherapistId !== null;
  const menuTouchRef = useRef(false);
  const resetTherapistForm = () => {
    setNewTherapist({});
    setEditingTherapistId(null);
    setPassword("");
    setConfirmPassword("");
    setPhoneTouched(false);
    setSessionFees(EMPTY_FEES);
  };

  const openAddModal = () => {
    resetTherapistForm();
    setNewTherapist((prev) => ({
      ...prev,
      isActive: true,
    }));
    setIsAddModalOpen(true);
  };
  useEffect(() => {
    const servicesData = async () => {
      try {
        const res = await getServices({ search: "" });

        const activeServices = res.data.filter(
          (service) => service.isActive === true,
        );

        setServices(activeServices);
      } catch (error) {
        console.log(error);
      }
    };

    servicesData();
  }, [refreshing, loading]);
  useEffect(() => {
    if (!isAddModalOpen) return;

    const loadSystemFees = async () => {
      try {
        const res = await getSettings();
        if (res?.success) {
          setSystemFees({ ...EMPTY_FEES, ...(res.data?.sessionFees || {}) });
        }
      } catch (error) {
        console.log("Failed to load system fees:", error);
      }
    };

    loadSystemFees();
  }, [isAddModalOpen]);
  const openEditModal = (therapist) => {
    setEditingTherapistId(therapist.id);

    setNewTherapist({
      name: therapist.name || "",
      specialty: therapist.specialties?.[0]?.id || therapist.specialty || "",
      // maxChildren: String(therapist.maxLoad || 0),
      specialtyBg: therapist.specialties?.[0]?.bg || "",
      specialtyColor: therapist.specialties?.[0]?.color || "",
      schedule: therapist.schedule || "",
      email: therapist.email || "",
      phone: therapist.phone || "",
      address: therapist.address || "",
      isActive: therapist.isActive !== false,
    });

    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setActiveMenuId(null);
    setSessionFees(
      DURATIONS.reduce((acc, d) => {
        const fee = therapist.sessionFees?.[d];
        return { ...acc, [d]: fee === null || fee === undefined ? "" : String(fee) };
      }, {}),
    );
    setIsAddModalOpen(true);
  };

  const handleDeleteTherapist = (therapist) => {
    setActiveMenuId(null);

    Alert.alert(
      "Delete Therapist",
      `Remove ${therapist.name} from your team? This cannot be undone.`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              console.log("Deleting therapist ID:", therapist.id);

              const response = await deleteTherapist(therapist.id);

              console.log("Delete API response:", response);

              // Handle different API response structures
              const res = response?.data || response;

              if (!res?.success) {
                throw new Error(res?.message || "Therapist deletion failed.");
              }

              if (res.deactivated) {
                Alert.alert(
                  "Marked Inactive",
                  res.message ||
                    "This therapist has past appointments or batch history, so they were marked inactive.",
                );
              } else if (res.deleted) {
                Alert.alert(
                  "Deleted",
                  res.message || "Therapist deleted successfully.",
                );
              }

              await fetchTherapistData(1, true);
            } catch (error) {
              console.log("Delete error object:", error);
              console.log("Delete error message:", error?.message);
              console.log("Delete error response:", error?.response?.data);

              const errorMessage =
                error?.response?.data?.message ||
                error?.data?.message ||
                error?.message ||
                "Could not delete this therapist. Please try again.";

              Alert.alert("Cannot Delete", errorMessage);
            }
          },
        },
      ],
    );
  };

  const toggleDaySelection = (day) => {
    if (selectedDays.includes(day)) {
      setSelectedDays(selectedDays.filter((d) => d !== day));
    } else {
      setSelectedDays([...selectedDays, day]);
    }
  };

  const handleSaveTherapist = async () => {
    if (!newTherapist.name || !newTherapist.email || saving) {
      Alert.alert("Validation Error", "Please fill in all required fields.");
      return;
    }

    const email = newTherapist.email.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      Alert.alert("Validation Error", "Please enter a valid email address.");
      return;
    }

    const phone = (newTherapist.phone || "").trim();
    const phoneRegex = /^(03\d{9}|\+923\d{9})$/;

    if (phone && !phoneRegex.test(phone)) {
      Alert.alert(
        "Validation Error",
        "Phone number must be in 03011234567 or +923011234567 format.",
      );
      return;
    }

    const normalizedPhone = phone
      ? phone.startsWith("+92")
        ? "0" + phone.slice(3)
        : phone
      : "";

    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[^A-Za-z0-9]).{8,}$/;

    if (password && !passwordRegex.test(password)) {
      Alert.alert(
        "Validation Error",
        "Password must be at least 8 characters and contain 1 lowercase, 1 uppercase, and 1 special character.",
      );
      return;
    }

    if (!isEditMode) {
      if (!password || !confirmPassword) {
        Alert.alert("Error", "Please enter and confirm your password.");
        return;
      }
    }

    if (isEditMode && (password || confirmPassword)) {
      if (!password || !confirmPassword) {
        Alert.alert(
          "Error",
          "Please fill both password fields, or leave both blank.",
        );
        return;
      }
    }

    if (password && password !== confirmPassword) {
      Alert.alert("Error", "Password and Confirm Password do not match.");
      return;
    }

    setSaving(true);

    const payload = {
      name: newTherapist.name,
      specialty: newTherapist.specialty,
      // maxChildren: parseInt(newTherapist.maxChildren, 10) || 5,
      email: email,
      phone: normalizedPhone,
      address: newTherapist.address,
      ...((!isEditMode || password) && { password }),
      isActive: newTherapist.isActive ?? true,
      sessionFees: DURATIONS.reduce((acc, d) => {
        const typed = sessionFees[d];
        const system = Number(systemFees[d]);

        let value = null;
        if (typed !== "") value = Number(typed);
        else if (system > 0) value = system;

        return { ...acc, [d]: value };
      }, {}),
    };

    try {
      if (isEditMode) {
        const response = await updateTherapist(editingTherapistId, payload);
        const updated = response?.data;

        setTherapists((prev) =>
          prev.map((item) =>
            item.id === editingTherapistId
              ? {
                  ...item,
                  name: updated?.name || payload.name,
                  email: updated?.email || payload.email,
                  phone: updated?.phone || payload.phone,
                  address: updated?.address || payload.address,
                  specialties: [{ id: payload.specialty }],
                  isActive: updated?.isActive ?? payload.isActive,
                }
              : item,
          ),
        );

        await fetchTherapistData(1, true);

        setIsAddModalOpen(false);
        resetTherapistForm();
        setPassword("");
        setConfirmPassword("");
      } else {
        const response = await createTherapist(payload);
        const created = response?.data;

        const createdTherapistId = created?.id || created?._id;
        const createdTherapistName = created?.name || payload.name;

        if (!createdTherapistId) {
          throw new Error(
            "Therapist created, but the server did not return an ID.",
          );
        }

        const newItem = {
          id: createdTherapistId,
          name: createdTherapistName,
          specialties: [{ id: payload.specialty }],
          currentLoad: 0,
          email: created?.email || payload.email,
          phone: created?.phone || payload.phone,
          address: created?.address || payload.address,
          isActive: created?.isActive ?? payload.isActive,
        };

        setTherapists((prev) => [newItem, ...prev]);

        await fetchTherapistData(1, true);

        setIsAddModalOpen(false);
        resetTherapistForm();
        setPassword("");
        setConfirmPassword("");

        // Ask whether to configure availability now.
        Alert.alert(
          "Therapist Created Successfully",
          `Would you like to set availability for ${createdTherapistName} now?`,
          [
            {
              text: "Do It Later",
              style: "cancel",
            },
            {
              text: "Set Availability",
              onPress: () => {
                navigation.navigate("TherapistAvailability", {
                  therapistId: createdTherapistId,
                  therapistName: createdTherapistName,
                });
              },
            },
          ],
          { cancelable: true },
        );
      }
    } catch (error) {
      console.log("Failed to save therapist:", error);

      const backendMessage = error?.response?.data?.message;

      Alert.alert(
        "Error",
        backendMessage ||
          error?.message ||
          `Could not ${isEditMode ? "update" : "create"} this therapist. Please try again.`,
      );
    } finally {
      setSaving(false);
    }
  };

  const fetchTherapistData = async (
    pageNum = 1,
    resetList = false,
    isRefresh = false,
  ) => {
    if (loading || (loadingMore && !resetList && !isRefresh)) return;

    if (isRefresh) {
      setRefreshing(true);
    } else if (pageNum === 1) {
      setLoading(true);
    } else {
      setLoadingMore(true);
    }

    try {
      const response = await therapistUsers({
        page: pageNum,
        limit: 5,
        search: searchQuery,
        specialty: selectedFilter === "All" ? "" : selectedFilter,
        status: statusFilter,
      });

      const therapistsData = response?.data || [];
      setSelectedSpecilites(response?.specialties || []);
      setHasMore(response?.hasMore ?? therapistsData.length === 3);

      const formattedTherapists = therapistsData.map((therapist) => {
        const therapistSpecialties = (therapist.specialties || []).map(
          (specId) => {
            const matched = services.find((item) => item.id === specId);
            return {
              id: specId,
              label: matched?.label || "",
              bg: matched?.bg || "",
              color: matched?.color || "",
            };
          },
        );

        return {
          id: therapist._id || therapist.id,
          name: therapist.fullName || therapist.name,
          specialties: therapistSpecialties,
          currentLoad: therapist.assignedChildren || therapist.currentLoad || 0,
          profileImage: therapist.profileImage || "",
          isOnline: therapist.isOnline || false,
          lastActive: therapist.lastActive,
          // maxLoad: therapist.maxChildren || therapist.maxLoad || 0,
          email: therapist.email || "",
          phone: therapist.phone || "",
          address: therapist.address || "",
          isActive: therapist.isActive ?? true,
          conversationId: therapist.conversationId ?? null,
          sessionFees: therapist.sessionFees || null,
        };
      });
      setTherapists((prev) =>
        resetList || isRefresh
          ? formattedTherapists
          : [...prev, ...formattedTherapists],
      );
      setPage(pageNum);
    } catch (error) {
      console.log("Failed to fetch therapists:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  };

  const onRefresh = () => {
    fetchTherapistData(1, true, true);
  };

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      fetchTherapistData(1, true);
    }, 400);

    return () => clearTimeout(delayDebounceFn);
  }, [searchQuery, selectedFilter, statusFilter]);

  const handleScroll = ({ nativeEvent }) => {
    const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;
    const isCloseToBottom =
      layoutMeasurement.height + contentOffset.y >= contentSize.height - 40;

    if (isCloseToBottom && hasMore && !loadingMore && !loading && !refreshing) {
      fetchTherapistData(page + 1, false);
    }
  };

  const openAssignModal = () => {
    setAssignStep(1);
    setAssignTherapistSearch("");
    setAssignChildSearch("");
    setSelectedAssignTherapist(null);
    setSelectedChildIds([]);
    setAssignTherapistResults([]);
    setAssignChildResults([]);
    setTouchedChildIds([]);
    setIsAssignModalOpen(true);
  };
  const closeAssignModal = () => {
    setAssignStep(1);
    setAssignTherapistSearch("");
    setAssignChildSearch("");
    setSelectedAssignTherapist(null);
    setSelectedChildIds([]);
    setAssignTherapistResults([]);
    setAssignChildResults([]);
    setTouchedChildIds([]);
    setIsAssignModalOpen(false);
  };

  const fetchAssignTherapists = async (search) => {
    setAssignTherapistResults([]);
    setAssignLoading(true);
    try {
      const response = await getUsersByRole({ role: "Therapist", search });
      setAssignTherapistResults(response?.data || []);
    } catch (error) {
      console.log("Failed to fetch therapists for assignment:", error);
      setAssignTherapistResults([]);
    } finally {
      setAssignLoading(false);
    }
  };

  const fetchAssignChildren = async (search) => {
    setAssignChildResults([]);
    setAssignLoading(true);
    try {
      const therapistId =
        selectedAssignTherapist?._id || selectedAssignTherapist?.id;
      const response = await getUsersByRole({
        role: "Child",
        search,
        therapistId,
      });
      const results = response?.data || [];
      setAssignChildResults(results);

      const assignedFromThisFetch = results
        .filter((c) => c.isAssigned)
        .map((c) => c._id || c.id);

      // 1. Ensure clean and unique original IDs
      setOriginalAssignedIds((prev) =>
        Array.from(new Set([...prev, ...assignedFromThisFetch])),
      );

      // 2. Ensure clean unique selected Child IDs without duplications
      setSelectedChildIds((prev) => {
        const combined = [
          ...prev,
          ...assignedFromThisFetch.filter(
            (id) => !touchedChildIds.includes(id),
          ),
        ];
        return Array.from(new Set(combined));
      });
    } catch (error) {
      console.log("Failed to fetch children for assignment:", error);
      setAssignChildResults([]);
    } finally {
      setAssignLoading(false);
    }
  };

  useEffect(() => {
    if (!isAssignModalOpen || assignStep !== 1) return;
    const t = setTimeout(
      () => fetchAssignTherapists(assignTherapistSearch),
      350,
    );
    return () => clearTimeout(t);
  }, [assignTherapistSearch, isAssignModalOpen, assignStep]);

  useEffect(() => {
    if (!isAssignModalOpen || assignStep !== 2) return;
    const t = setTimeout(() => fetchAssignChildren(assignChildSearch), 350);
    return () => clearTimeout(t);
  }, [assignChildSearch, isAssignModalOpen, assignStep]);

  const selectTherapistForAssign = (therapist) => {
    setSelectedAssignTherapist(therapist);
    setSelectedChildIds([]);
    setOriginalAssignedIds([]);
    setTouchedChildIds([]);
    setAssignStep(2);
  };

  const toggleChildSelection = (childId) => {
    setTouchedChildIds((prev) =>
      prev.includes(childId) ? prev : [...prev, childId],
    );
    setSelectedChildIds((prev) =>
      prev.includes(childId)
        ? prev.filter((id) => id !== childId)
        : [...prev, childId],
    );
  };

  const handleConfirmAssign = async () => {
    if (!selectedAssignTherapist || assigning) return;

    const addChildIds = selectedChildIds.filter(
      (id) => !originalAssignedIds.includes(id),
    );
    const removeChildIds = originalAssignedIds.filter(
      (id) => !selectedChildIds.includes(id),
    );

    if (addChildIds.length === 0 && removeChildIds.length === 0) {
      Alert.alert("No changes", "You haven't added or removed any children.");
      return;
    }

    setAssigning(true);
    const therapistId =
      selectedAssignTherapist._id || selectedAssignTherapist.id;

    try {
      const response = await assignChildrenToTherapist({
        therapistId,
        addChildIds,
        removeChildIds,
      });
      const result = response?.data;

      setTherapists((prev) =>
        prev.map((item) =>
          item.id === therapistId
            ? { ...item, currentLoad: result?.currentLoad ?? item.currentLoad }
            : item,
        ),
      );

      setIsAssignModalOpen(false);
      Alert.alert(
        "Updated",
        response?.message || "Assignment updated successfully.",
      );
      await fetchTherapistData(1, true);
    } catch (error) {
      console.log("Failed to update assignment:", error);
      const backendMessage = error?.response?.data?.message || error?.message;
      Alert.alert(
        "Could not update",
        backendMessage || "Could not complete the update. Please try again.",
      );
    } finally {
      setAssigning(false);
    }
  };
  const generatePassword = () => {
    const length = 12;
    const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lowercase = "abcdefghijkmnopqrstuvwxyz";
    const numbers = "23456789";
    const symbols = "!@#$%&*";

    const allChars = uppercase + lowercase + numbers + symbols;

    const getRandomChar = (chars) =>
      chars[Math.floor(Math.random() * chars.length)];

    const requiredChars = [
      getRandomChar(uppercase),
      getRandomChar(lowercase),
      getRandomChar(numbers),
      getRandomChar(symbols),
    ];

    const remainingChars = Array.from(
      { length: length - requiredChars.length },
      () => getRandomChar(allChars),
    );

    const passwordArray = [...requiredChars, ...remainingChars];

    for (let i = passwordArray.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [passwordArray[i], passwordArray[j]] = [
        passwordArray[j],
        passwordArray[i],
      ];
    }

    const newPassword = passwordArray.join("");

    setPassword(newPassword);
    setConfirmPassword(newPassword);
  };

  const copyPassword = async () => {
    if (!password) {
      Alert.alert("Error", "Generate a password first.");
      return;
    }

    try {
      await Share.share({
        message: password,
      });
    } catch (error) {
      Alert.alert("Error", "Unable to share password.");
    }
  };
  const handlePhoneChange = (text) => {
    let value = text.replace(/[^\d+]/g, "");

    if (value.startsWith("+")) {
      value = "+" + value.slice(1).replace(/\+/g, "");

      value = value.slice(0, 13);
    } else {
      value = value.replace(/\+/g, "").slice(0, 11);
    }
    setPhoneTouched(true);
    setNewTherapist({ ...newTherapist, phone: value });
  };
  const setFee = (duration, value) => {
    const clean = value.replace(/[^0-9]/g, "");
    setSessionFees((prev) => ({ ...prev, [duration]: clean }));
  };
  const handleLoginAsTherapist = async (therapist) => {
    if (!therapist?.id || loginLoadingId) return;

    if (therapist.isActive === false) {
      Alert.alert(
        "Inactive Therapist",
        "Reactivate this therapist before logging in as them.",
      );
      return;
    }

    try {
      setLoginLoadingId(therapist.id);

      const response = await adminLoginAsUserApi(therapist.id);

      if (!response?.success || !response?.token || !response?.user) {
        throw new Error(
          response?.message || "Unable to login as selected user",
        );
      }

      await loginAsUser(response.token, response.user);
    } catch (error) {
      Alert.alert(
        "Login Failed",
        error?.response?.data?.message ||
          error?.message ||
          "Unable to switch user",
      );
    } finally {
      setLoginLoadingId(null);
    }
  };
  const openViewModal = (therapist) => {
    setActiveMenuId(null);
    setViewTherapist(therapist);
  };

  const closeViewModal = () => setViewTherapist(null);
  const editFromView = () => {
    const t = viewTherapist;
    setViewTherapist(null);
    setTimeout(() => openEditModal(t), Platform.OS === "ios" ? 350 : 0);
  };


  return (
    <View
      style={[commonStyles.container]}
      onTouchStart={() => {
        if (menuTouchRef.current) {
          menuTouchRef.current = false;
          return;
        }
        if (activeMenuId) setActiveMenuId(null);
      }}
    >
      <ScrollView
        style={styles.scrollArea}
        onScrollBeginDrag={() => setActiveMenuId(null)}
        // onTouchStart={(e) => {if(activeMenuId) setActiveMenuId(null); e.stopPropagation();}}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScroll={handleScroll}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.headerTitleContainer}>
          <View style={styles.headerTitle}>
            <Text style={styles.pageTitle}>Therapists</Text>
            {/* <TouchableOpacity style={styles.assignChildButton} onPress={openAssignModal}>
                <Ionicons name="people-outline" size={18} color="#FFFFFF" />
                <Text style={styles.assignChildButtonText}>Assign Child</Text>
              </TouchableOpacity> */}
          </View>
          <Text style={styles.pageSubTitle}>
            Oversee your Therapist team and balance their caseloads.
          </Text>
        </View>

        <View style={styles.searchRow}>
          <View style={styles.searchInputContainerMain}>
            <Feather
              name="search"
              size={20}
              color="#94A3B8"
              style={styles.searchIcon}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Search therapists..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>
          <TouchableOpacity
            style={styles.filterIconButton}
            onPress={openFilterModal}
          >
            <Feather name="sliders" size={fontSize(20)} color="#0B4A6F" />
            {activeFilterCount > 0 && <View style={styles.filterActiveDot} />}
          </TouchableOpacity>
        </View>

        <View style={styles.tabWrap}>
          {selectedSpecilites.map((cat) => {
            const specility = services.find((item) => item.id === cat);
            if (!specility) return;
            return (
              <View
                key={specility.id}
                // onPress={() => setSelectedFilter(specility.id)}
                style={[
                  styles.tabChip,
                  { backgroundColor: specility.bg },
                  selectedFilter === specility.id && styles.activeChipShadow,
                ]}
              >
                <Text style={[styles.tabChipText, { color: specility.color }]}>
                  {specility.label}
                </Text>
              </View>
            );
          })}
        </View>

        {loading && (
          <ActivityIndicator
            size="large"
            color={colors.primary}
            style={styles.centerLoader}
          />
        )}

        {!loading && therapists.length === 0 && (
          <View style={styles.emptyContainer}>
            <Feather name="user-x" size={48} color="#94A3B8" />
            <Text style={styles.emptyTitle}>No Therapists Found</Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery || selectedFilter !== "All"
                ? "No therapist matches your active search or filter criteria."
                : "There are currently no therapists available."}
            </Text>
          </View>
        )}

        {!loading &&
          therapists.map((therapist, index) => {
            // const loadPercentage = `${(therapist.currentLoad / (therapist.maxLoad || 1)) * 100}%`;
            const isMenuOpen = activeMenuId === therapist.id;
            const avatarColor = getAvatarColor(therapist.id || therapist.name);
            return (
              <View
                key={`${therapist.id}-${index}`}
                style={[
                  styles.therapistCard,
                  {
                    zIndex: isMenuOpen ? 1000 : 1,
                    elevation: isMenuOpen ? 10 : 3,
                  },
                ]}
              >
                <View style={[styles.cardHeaderRow, (!canSeeSchedule || !canSeeMessages) ?{}:{marginBottom: 12}]}>
                  {/* <Image
                  source={{ uri: therapist.avatar }}
                  style={styles.therapistAvatar}
                /> */}
                  <Avatar
                    uri={therapist.profileImage}
                    name={therapist.name}
                    color={avatarColor}
                    style={styles.therapistAvatarInitial}
                    textStyle={styles.therapistAvatarInitialText}
                  />
                  <View style={styles.therapistInfo}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        flex: 1,
                        flexWrap: "wrap",
                      }}
                    >
                      <Text
                        style={styles.therapistName}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {therapist.name}
                      </Text>

                      {therapist.isActive === false && (
                        <View style={styles.inactiveBadge}>
                          <View style={styles.inactiveDot} />
                          <Text style={styles.inactiveBadgeText}>Inactive</Text>
                        </View>
                      )}
                    </View>
                    <View
                      style={{
                        flexDirection: "row",
                        // flexWrap: "noWrap",
                        gap: 6,
                        marginTop: 4,
                      }}
                    >
                      {(therapist.specialties || []).map((speciality) => {
                        const specialityId =
                          typeof speciality === "object"
                            ? speciality.id
                            : speciality;

                        const service = services.find(
                          (item) => item.id === specialityId,
                        );

                        if (!service) {
                          return null;
                        }

                        return (
                          <View
                            key={service.id}
                            style={[
                              styles.specialtyBadge,
                              {
                                backgroundColor: service.bg,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.specialtyText,
                                {
                                  color: service.color,
                                },
                              ]}
                            >
                              {service.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>

                  <View
                    onTouchStart={() => {
                      menuTouchRef.current = true;
                    }}
                    style={{
                      position: "relative",
                      zIndex: isMenuOpen ? 1000 : 1,
                      elevation: isMenuOpen ? 20 : 1,
                    }}
                  >
                    <TouchableOpacity
                      style={styles.moreOptionsButton}
                      activeOpacity={0.7}
                      onPress={() =>
                        setActiveMenuId(isMenuOpen ? null : therapist.id)
                      }
                    >
                      <Feather name="more-vertical" size={20} color="#94A3B8" />
                    </TouchableOpacity>

                    {isMenuOpen && (
                      <View style={styles.dropdownMenu}>
                        <TouchableOpacity
                          style={styles.menuItem}
                          activeOpacity={0.7}
                          onPress={() => openViewModal(therapist)}
                        >
                          <Feather name="eye" size={15} color="#334155" />
                          <Text style={styles.menuItemText}>View</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.menuItem, styles.deleteMenuItem]}
                          activeOpacity={0.7}
                          onPress={() => openEditModal(therapist)}
                        >
                          <Feather name="edit-2" size={15} color="#334155" />
                          <Text style={styles.menuItemText}>Edit</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={[styles.menuItem, styles.deleteMenuItem]}
                          activeOpacity={0.7}
                          onPress={() => handleDeleteTherapist(therapist)}
                        >
                          <Feather name="trash-2" size={15} color="#EF4444" />
                          <Text
                            style={[styles.menuItemText, styles.deleteText]}
                          >
                            Delete
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                </View>

                {/* <View style={styles.loadRow}>
                <Text style={styles.loadLabel}>Current Load</Text>
                <Text style={styles.loadValue}>
                  {therapist.currentLoad}/{therapist.maxLoad} <Text style={styles.loadSubText}>Childs</Text>
                </Text>
              </View>

              <View style={styles.progressTrack}>
                <LinearGradient
                  colors={[colors.primary, "#87CEEB"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={[styles.progressBar, { width: loadPercentage }]}
                />
              </View> */}
                {(canSeeSchedule ||
                  canSeeMessages ||
                  user?.role !== "Manager") && (
                  <View style={styles.cardActionsRow}>
                    {canSeeSchedule && (
                      <TouchableOpacity
                        style={styles.scheduleButton}
                        onPress={() =>
                          navigation.navigate("TherapistSchedule", {
                            therapistId: therapist.id,
                            therapistName: therapist.name,
                            isActive: therapist.isActive,
                          })
                        }
                      >
                        <Text style={styles.scheduleButtonText}>
                          View Schedule
                        </Text>
                      </TouchableOpacity>
                    )}
                    {canSeeMessages && (
                      <TouchableOpacity
                        style={[
                          styles.mailButton,
                          !canSeeSchedule
                            ? { flexDirection: "row", width: "100%", gap: 12 }
                            : {},
                        ]}
                        onPress={() =>
                          navigation?.navigate("ChatDetails", {
                            conversationId: therapist.conversationId,
                            receiverId: therapist.id,
                            partnerName: therapist.name,
                            partnerImage: therapist.profileImage,
                            isOnline: therapist.isOnline,
                            lastSeen: therapist.lastActive,
                            currentUserId: userId,
                          })
                        }
                      >
                        <Feather name="mail" size={20} color="#0B4A6F" />
                        {!canSeeSchedule && (
                          <Text
                            style={[
                              styles.scheduleButtonText,
                              { color: "#0B4A6F", marginTop: 2 },
                            ]}
                          >
                            View Messages
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                    {user?.role !== "Manager" && (
                      <TouchableOpacity
                        style={[
                          styles.loginButton,
                          !!loginLoadingId && { opacity: 0.6 },
                        ]}
                        disabled={!!loginLoadingId}
                        onPress={() => handleLoginAsTherapist(therapist)}
                      >
                        {loginLoadingId === therapist.id ? (
                          <ActivityIndicator size="small" color="#0B4A6F" />
                        ) : (
                          <Feather name="log-in" size={20} color="#0B4A6F" />
                        )}
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })}

        {loadingMore && (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={{ marginVertical: 12 }}
          />
        )}

        {/* Spacer so the FAB never covers the last card */}
        <View style={{ height: 90 }} />
      </ScrollView>

      <TouchableOpacity
        style={[styles.fab]}
        onPress={openAddModal}
        activeOpacity={0.8}
      >
        <Feather name="plus" size={fontSize(30)} color="#fff" />
      </TouchableOpacity>

      <Modal
        visible={isFilterModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsFilterModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsFilterModalOpen(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.modalContent, { paddingBottom: insets.bottom + 24 }]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Therapist Filter</Text>
              <TouchableOpacity onPress={() => setIsFilterModalOpen(false)}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Specialty */}
              <Text style={styles.filterSectionTitle}>Specialty</Text>
              <View style={styles.filterModalWrap}>
                <TouchableOpacity
                  style={[
                    styles.statusFilterChip,
                    draftSpecialty === "All" && styles.statusFilterChipActive,
                  ]}
                  onPress={() => setDraftSpecialty("All")}
                >
                  <Text
                    style={[
                      styles.statusFilterText,
                      draftSpecialty === "All" && styles.statusFilterTextActive,
                    ]}
                  >
                    All Types
                  </Text>
                </TouchableOpacity>

                {services.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.filterModalChip,
                      { backgroundColor: cat.bg },
                      draftSpecialty === cat.id && styles.activeModalChip,
                    ]}
                    onPress={() => setDraftSpecialty(cat.id)}
                  >
                    <Text style={[styles.filterChipText, { color: cat.color }]}>
                      {cat.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Status */}
              <Text style={styles.filterSectionTitle}>Status</Text>
              <View style={styles.statusFilterWrap}>
                {STATUS_FILTERS.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    style={[
                      styles.statusFilterChip,
                      draftStatus === option.value &&
                        styles.statusFilterChipActive,
                    ]}
                    onPress={() => setDraftStatus(option.value)}
                  >
                    <Text
                      style={[
                        styles.statusFilterText,
                        draftStatus === option.value &&
                          styles.statusFilterTextActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            <View style={styles.filterFooter}>
              <TouchableOpacity
                style={styles.resetButton}
                onPress={resetFilters}
              >
                <Text style={styles.resetButtonText}>Reset</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.applyButton}
                onPress={applyFilters}
              >
                <Text style={styles.applyButtonText}>Apply Filters</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={isAddModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setIsAddModalOpen(false);
          resetTherapistForm();
        }}
        style={{ paddingBottom: insets.bottom }}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <View
            style={styles.modalOverlay}
            activeOpacity={1}
            onPress={() => {
              setIsAddModalOpen(false);
              resetTherapistForm();
            }}
          >
            <View activeOpacity={1} style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {isEditMode ? "Edit Therapist" : "Add New Therapist"}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setIsAddModalOpen(false);
                    resetTherapistForm();
                  }}
                >
                  <Feather name="x" size={22} color="#64748B" />
                </TouchableOpacity>
              </View>
              <ScrollView
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ paddingBottom: 24 }}
                // keyboardDismissMode="on-drag"
              >
                <Text style={styles.fieldLabel}>
                  Full Name <Text style={styles.requiredText}>*</Text>
                </Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="Dr. Sarah Chen"
                  placeholderTextColor="#94A3B8"
                  value={newTherapist.name}
                  onChangeText={(t) =>
                    setNewTherapist({ ...newTherapist, name: t })
                  }
                />

                <Text style={styles.fieldLabel}>
                  Specialty <Text style={styles.requiredText}>*</Text>
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 8,
                    marginVertical: 6,
                  }}
                >
                  {services.map((item, index) => {
                    const isSelected = newTherapist.specialty === item.id;
                    return (
                      <TouchableOpacity
                        // key={index}
                        style={[
                          styles.tabChip,
                          { backgroundColor: item.bg },
                          isSelected && {
                            borderWidth: 2,
                            borderColor: "#0B4A6F",
                          },
                        ]}
                        key={item.id}
                        onPress={() =>
                          setNewTherapist({
                            ...newTherapist,
                            specialty: item.id,
                          })
                        }
                      >
                        <Text
                          style={[
                            styles.tabChipText,
                            { color: item.color, fontWeight: "700" },
                          ]}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* <Text style={styles.fieldLabel}>Max Children (Caseload Limit)</Text>
              <TextInput
                style={styles.formInput}
                placeholder="15"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                value={newTherapist.maxChildren}
                onChangeText={(t) => setNewTherapist({ ...newTherapist, maxChildren: t })}
              /> */}

                <Text style={styles.fieldLabel}>
                  Email <Text style={styles.requiredText}>*</Text>
                </Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="therapist@example.com"
                  placeholderTextColor="#94A3B8"
                  keyboardType="email-address"
                  value={newTherapist.email}
                  onChangeText={(t) =>
                    setNewTherapist({ ...newTherapist, email: t })
                  }
                />

                <Text style={styles.fieldLabel}>Phone (Optional)</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    phoneTouched &&
                      newTherapist.phone &&
                      !isPhoneValid &&
                      styles.inputError,
                  ]}
                  placeholder="0300 1234567"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  value={newTherapist.phone}
                  onChangeText={handlePhoneChange}
                  maxLength={newTherapist?.phone?.startsWith("+92") ? 13 : 11}
                />

                <Text style={styles.fieldLabel}>Address</Text>
                <TextInput
                  style={styles.formInput}
                  placeholder="Address"
                  placeholderTextColor="#94A3B8"
                  value={newTherapist.address}
                  onChangeText={(t) =>
                    setNewTherapist({ ...newTherapist, address: t })
                  }
                />

                <Text style={styles.fieldLabel}>
                  Password{" "}
                  {!isEditMode ? (
                    <Text style={styles.requiredText}>*</Text>
                  ) : (
                    ""
                  )}
                </Text>
                <View style={styles.passwordInputContainer}>
                  <TextInput
                    style={styles.passwordInput}
                    secureTextEntry={!showPassword}
                    value={password}
                    onChangeText={setPassword}
                    placeholder="Enter password"
                    placeholderTextColor="#94A3B8"
                  />
                  <TouchableOpacity
                    onPress={() => setShowPassword(!showPassword)}
                  >
                    <Feather
                      name={showPassword ? "eye" : "eye-off"}
                      size={20}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>
                </View>

                <Text style={styles.fieldLabel}>
                  Confirm Password{" "}
                  {!isEditMode ? (
                    <Text style={styles.requiredText}>*</Text>
                  ) : (
                    ""
                  )}
                </Text>
                <View style={styles.passwordInputContainer}>
                  <TextInput
                    style={styles.passwordInput}
                    secureTextEntry={!showConfirmPassword}
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    placeholder="Confirm password"
                    placeholderTextColor="#94A3B8"
                  />
                  <TouchableOpacity
                    onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                  >
                    <Feather
                      name={showConfirmPassword ? "eye" : "eye-off"}
                      size={20}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>
                </View>
                {isEditMode && (
                  <Text style={styles.helper}>
                    Leave blank to keep the current password.
                  </Text>
                )}
                <View style={styles.passwordButton}>
                  <TouchableOpacity
                    style={[
                      styles.passwordSubButton,
                      { backgroundColor: "#0B4A6F" },
                    ]}
                    onPress={generatePassword}
                  >
                    <Text style={styles.passwordButtonText}>
                      Generate Password
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.passwordSubButton,
                      { borderColor: "#0B4A6F" },
                    ]}
                    onPress={copyPassword}
                  >
                    <Text
                      style={[styles.passwordButtonText, { color: "#0B4A6F" }]}
                    >
                      Copy
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.fieldLabel}>Session Fees (Optional)</Text>
                <Text style={styles.helper}>
                  Leave empty to use the system price shown in grey.
                </Text>

                <View style={styles.feeGrid}>
                  {DURATIONS.map((d) => (
                    <View key={d} style={styles.feeTile}>
                      <View style={styles.feeTileHeader}>
                        <Feather name="clock" size={14} color={colors.primary} />
                        <Text style={styles.feeDuration}>{d} min</Text>
                      </View>

                      <View style={styles.feeInputRow}>
                        <Text style={styles.feeCurrency}>Rs</Text>
                        <TextInput
                          style={styles.feeInput}
                          value={sessionFees[d]}
                          onChangeText={(text) => setFee(d, text)}
                          placeholder={
                            Number(systemFees[d]) > 0 ? String(systemFees[d]) : "Default"
                          }
                          placeholderTextColor="#94A3B8"
                          keyboardType="number-pad"
                          maxLength={7}
                        />
                      </View>
                    </View>
                  ))}
                </View>
                <Text style={styles.fieldLabel}>Status</Text>

                <SegmentedToggle
                  options={ACTIVE_OPTIONS}
                  value={newTherapist.isActive ?? true}
                  onChange={(value) =>
                    setNewTherapist((prev) => ({
                      ...prev,
                      isActive: value,
                    }))
                  }
                />
              </ScrollView>
              <View style={styles.stickyButtonContainer}>
                <TouchableOpacity
                  style={[
                    styles.saveTherapistButton1,
                    saving && { opacity: 0.6 },
                  ]}
                  onPress={handleSaveTherapist}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.saveTherapistText}>
                      {isEditMode ? "Save Changes" : "Save Therapist"}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={isAssignModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsAssignModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsAssignModalOpen(false)}
        >
          <TouchableOpacity activeOpacity={1} style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 10 }}
              >
                {assignStep === 2 && (
                  <TouchableOpacity onPress={() => setAssignStep(1)}>
                    <Feather name="arrow-left" size={20} color="#0F172A" />
                  </TouchableOpacity>
                )}
                <Text style={styles.modalTitle}>
                  {assignStep === 1 ? "Select Therapist" : "Select Children"}
                </Text>
              </View>
              <TouchableOpacity onPress={closeAssignModal}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {assignStep === 1 ? (
              <>
                <View style={styles.searchInputContainer}>
                  <Feather
                    name="search"
                    size={18}
                    color="#94A3B8"
                    style={styles.searchIcon}
                  />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search therapists..."
                    placeholderTextColor="#94A3B8"
                    value={assignTherapistSearch}
                    onChangeText={setAssignTherapistSearch}
                  />
                </View>

                {assignLoading && (
                  <ActivityIndicator
                    size="small"
                    color={colors.primary}
                    style={{ marginVertical: 16 }}
                  />
                )}

                <ScrollView
                  style={{ maxHeight: 360, marginTop: 12 }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {!assignLoading && assignTherapistResults.length === 0 && (
                    <Text style={styles.emptyListText}>
                      No therapists found.
                    </Text>
                  )}
                  {assignTherapistResults.map((t) => {
                    return (
                      <TouchableOpacity
                        key={t._id || t.id}
                        style={styles.selectableRow}
                        onPress={() => selectTherapistForAssign(t)}
                      >
                        <Text style={styles.selectableRowText}>
                          {t.fullName || t.name}
                        </Text>
                        <Feather
                          name="chevron-right"
                          size={18}
                          color="#94A3B8"
                        />
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            ) : (
              <>
                <View style={styles.searchInputContainer}>
                  <Feather
                    name="search"
                    size={18}
                    color="#94A3B8"
                    style={styles.searchIcon}
                  />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search children..."
                    placeholderTextColor="#94A3B8"
                    value={assignChildSearch}
                    onChangeText={setAssignChildSearch}
                  />
                </View>

                {assignLoading && (
                  <ActivityIndicator
                    size="small"
                    color={colors.primary}
                    style={{ marginVertical: 16 }}
                  />
                )}

                <ScrollView
                  style={{ maxHeight: 280, marginTop: 12 }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {!assignLoading && assignChildResults.length === 0 && (
                    <Text style={styles.emptyListText}>No children found.</Text>
                  )}
                  {assignChildResults.map((child, index) => {
                    const childId = child._id || child.id;
                    const isSelected = selectedChildIds.includes(childId);
                    return (
                      <TouchableOpacity
                        key={`${childId}-${index}`} // Safe unique key prevents UI duplicate warning
                        style={styles.selectableRow}
                        onPress={() => toggleChildSelection(childId)}
                      >
                        <Text style={styles.selectableRowText}>
                          {child.fullName || child.name}
                        </Text>
                        <Feather
                          name={isSelected ? "check-square" : "square"}
                          size={18}
                          color={isSelected ? "#0B4A6F" : "#94A3B8"}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {(() => {
                  const toAdd = selectedChildIds.filter(
                    (id) => !originalAssignedIds.includes(id),
                  );
                  const toRemove = originalAssignedIds.filter(
                    (id) => !selectedChildIds.includes(id),
                  );
                  const hasChanges = toAdd.length > 0 || toRemove.length > 0;
                  const isDisabled = !hasChanges || assigning;

                  const label = !hasChanges
                    ? "No changes"
                    : [
                        toAdd.length > 0 && `Assign ${toAdd.length}`,
                        toRemove.length > 0 && `Unassign ${toRemove.length}`,
                      ]
                        .filter(Boolean)
                        .join(" · ");

                  return (
                    <TouchableOpacity
                      style={[
                        styles.saveTherapistButton,
                        isDisabled && { opacity: 0.6 },
                      ]}
                      onPress={handleConfirmAssign}
                      disabled={isDisabled}
                    >
                      {assigning ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.saveTherapistText}>{label}</Text>
                      )}
                    </TouchableOpacity>
                  );
                })()}
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
      <Modal
        visible={!!viewTherapist}
        animationType="slide"
        transparent
        onRequestClose={closeViewModal}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={closeViewModal}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.modalContent, { paddingBottom: insets.bottom + 24 }]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Therapist Details</Text>
              <TouchableOpacity onPress={closeViewModal}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            {viewTherapist && (
              <>
                <ScrollView showsVerticalScrollIndicator={false}>
                  {/* Profile header */}
                  <View style={styles.viewProfile}>
                    <Avatar
                      uri={viewTherapist.profileImage}
                      name={viewTherapist.name}
                      color={getAvatarColor(viewTherapist.id || viewTherapist.name)}
                      style={styles.viewAvatar}
                      textStyle={styles.therapistAvatarInitialText}
                    />
                    <Text style={styles.viewName}>{viewTherapist.name}</Text>

                    <View
                      style={[
                        styles.statusPill,
                        {
                          backgroundColor:
                            viewTherapist.isActive === false ? "#FEE2E2" : "#DCFCE7",
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.inactiveDot,
                          {
                            backgroundColor:
                              viewTherapist.isActive === false ? "#DC2626" : "#16A34A",
                          },
                        ]}
                      />
                      <Text
                        style={{
                          fontSize: fontSize(12),
                          fontFamily: fonts.medium,
                          color:
                            viewTherapist.isActive === false ? "#B91C1C" : "#15803D",
                        }}
                      >
                        {viewTherapist.isActive === false ? "Inactive" : "Active"}
                      </Text>
                    </View>

                    {/* Specialties */}
                    <View style={styles.viewSpecialties}>
                      {(viewTherapist.specialties || []).map((s) => {
                        const id = typeof s === "object" ? s.id : s;
                        const service = services.find((item) => item.id === id);
                        if (!service) return null;
                        return (
                          <View
                            key={service.id}
                            style={[styles.tabChip, { backgroundColor: service.bg }]}
                          >
                            <Text
                              style={[styles.tabChipText, { color: service.color }]}
                            >
                              {service.label}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>

                  {/* Details */}
                  <DetailRow
                    icon="mail"
                    label="Email"
                    value={viewTherapist.email}
                    onPress={
                      viewTherapist.email
                        ? () => Linking.openURL(`mailto:${viewTherapist.email}`)
                        : undefined
                    }
                  />
                  <DetailRow
                    icon="phone"
                    label="Phone"
                    value={viewTherapist.phone}
                    onPress={
                      viewTherapist.phone
                        ? () => Linking.openURL(`tel:${viewTherapist.phone}`)
                        : undefined
                    }
                  />
                  <DetailRow
                    icon="map-pin"
                    label="Address"
                    value={viewTherapist.address}
                  />
                  <DetailRow
                    icon="users"
                    label="Assigned Children"
                    value={String(viewTherapist.currentLoad ?? 0)}
                  />
                  <DetailRow
                    icon="activity"
                    label="Last Active"
                    value={
                      viewTherapist.isOnline
                        ? "Online now"
                        : viewTherapist.lastActive
                          ? new Date(viewTherapist.lastActive).toLocaleString()
                          : "—"
                    }
                  />
                </ScrollView>

                {/* Footer actions */}
                <View style={styles.filterFooter}>
                  <TouchableOpacity style={styles.resetButton} onPress={closeViewModal}>
                    <Text style={styles.resetButtonText}>Close</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.applyButton} onPress={editFromView}>
                    <Text style={styles.applyButtonText}>Edit</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: wp(20),
    paddingBottom: hp(20),
    paddingTop: hp(10),
  },
  assignChildButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#0B4A6F",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  assignChildButtonText: {
    color: "#FFFFFF",
    fontSize: fontSize(13),
    fontWeight: "700",
  },

  headerTitleContainer: {
    marginBottom: 16,
  },
  headerTitle: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  pageTitle: {
    fontSize: fontSize(18),
    fontFamily: fonts.bold,
    color: "#181C1E",
    marginBottom: 6,
    lineHeight: 36,
  },
  pageSubTitle: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: colors.blackFont,
    lineHeight: 20,
  },

  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  searchInputContainerMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: wp(14),
    height: hp(48),
  },
  searchInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: wp(14),
    height: hp(48),
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: fontSize(15),
    color: "#0F172A",
  },
  filterIconButton: {
    width: wp(48),
    height: hp(48),
    borderRadius: wp(12),
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
  },

  tabWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    marginBottom: 24,
  },
  filterChip: {
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
  },
  tabChip: {
    paddingHorizontal: 15,
    paddingVertical: 5,
    borderRadius: 24,
  },
  tabChipText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
  },
  filterChipText: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
  },
  activeChipText: {
    color: "#0B4A6F",
  },
  activeChipShadow: {
    borderWidth: 0,
    borderColor: "#0B4A6F",
  },

  therapistCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(24),
    padding: wp(20),
    marginBottom: hp(16),
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    // marginBottom: 16,
  },
  therapistAvatarInitial: {
    width: wp(56),
    height: hp(56),
    borderRadius: wp(999),
    marginRight: wp(14),
    alignItems: "center",
    justifyContent: "center",
  },
  therapistAvatarInitialText: {
    color: "#FFFFFF",
    fontSize: fontSize(22),
    fontFamily: fonts.semiBold,
    lineHeight: 18,
  },
  therapistInfo: {
    flex: 1,
    alignItems: "flex-start",
  },
  therapistName: {
    fontSize: fontSize(16),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    lineHeight: 26,
    marginBottom: 5,
  },
  specialtyBadge: {
    paddingHorizontal: wp(8),
    // paddingVertical: hp(1),
    borderRadius: wp(10),
    marginBottom: hp(4),
    flexWrap: "nowrap",
  },
  specialtyText: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    lineHeight: 22,
    flexWrap: "nowrap",
  },
  moreOptionsButton: {
    padding: 6,
  },

  dropdownMenu: {
    position: "absolute",
    right: 0,
    top: 34,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingVertical: 6,
    width: wp(120),
    elevation: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    zIndex: 9999,
  },
  menuItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  deleteMenuItem: {
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  menuItemText: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },
  deleteText: {
    color: "#EF4444",
  },

  loadRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  loadLabel: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#475569",
  },
  loadValue: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#0B4A6F",
  },
  loadSubText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#0B4A6F",
  },
  progressTrack: {
    height: 8,
    backgroundColor: "#E2E8F0",
    borderRadius: 4,
    overflow: "hidden",
    marginBottom: 18,
  },
  progressBar: {
    height: "100%",
    backgroundColor: "#0B4A6F",
    borderRadius: 4,
  },

  cardActionsRow: {
    flexDirection: "row",
    gap: 12,
  },
  scheduleButton: {
    flex: 1,
    width: wp(44),
    height: hp(44),
    backgroundColor: colors.primary,
    borderRadius: wp(12),
    paddingVertical: hp(12),
    alignItems: "center",
    justifyContent: "center",
  },
  scheduleButtonText: {
    color: "#FFFFFF",
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    lineHeight: 20,
  },
  mailButton: {
    width: wp(44),
    height: hp(44),
    borderRadius: wp(12),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },

  fab: {
    position: "absolute",
    right: 18,
    bottom: 20,
    width: wp(56),
    height: hp(56),
    borderRadius: wp(16),
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#0d162b",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 5,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    maxHeight: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: fontSize(20),
    fontWeight: "800",
    color: "#0F172A",
  },
  filterModalWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
    paddingBottom: 20,
  },
  filterModalChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  filterModalChipTextAll: {
    color: "#FFFFFF",
    fontSize: fontSize(15),
    fontWeight: "700",
  },
  activeModalChip: {
    borderWidth: 2,
    borderColor: "#0F172A",
  },
  requiredText: {
    color: "red",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: "#475569",
    marginBottom: 6,
    marginTop: 14,
  },
  formInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
    fontSize: fontSize(14),
    color: "#0F172A",
  },

  colorPaletteGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginVertical: 4,
  },
  colorPaletteSwatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  activeColorSwatch: {
    borderWidth: 3,
    borderColor: "#0B4A6F",
  },

  calendarInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
  },
  calendarInputText: {
    fontSize: fontSize(14),
    color: "#0F172A",
  },
  stickyButtonContainer: {
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    alignItems: "center",
  },

  saveTherapistButton1: {
    backgroundColor: "#0B4A6F",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  saveTherapistButton: {
    backgroundColor: "#0B4A6F",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 24,
    marginBottom: 12,
  },
  saveTherapistText: {
    color: "#FFFFFF",
    fontSize: fontSize(15),
    fontWeight: "700",
  },

  calendarModalCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    marginHorizontal: 20,
    alignSelf: "center",
    width: "90%",
    marginBottom: "auto",
    marginTop: "auto",
  },
  daySelectorRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginVertical: 8,
  },
  dayChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  dayChipSelected: {
    backgroundColor: "#0B4A6F",
  },
  dayChipText: {
    fontSize: fontSize(12),
    fontWeight: "700",
    color: "#475569",
  },
  dayChipTextSelected: {
    color: "#FFFFFF",
  },
  timeRow: {
    flexDirection: "row",
    gap: 12,
  },
  applyScheduleBtn: {
    backgroundColor: "#0B4A6F",
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: 20,
  },
  applyScheduleBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: fontSize(14),
  },
  centerLoader: {
    marginVertical: 30,
  },
  emptyContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: fontSize(18),
    fontWeight: "600",
    color: "#334155",
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: fontSize(14),
    color: "#64748B",
    textAlign: "center",
    marginTop: 6,
    lineHeight: 20,
  },

  selectableRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  selectableRowText: {
    fontSize: fontSize(15),
    color: "#0F172A",
    fontWeight: "600",
  },
  emptyListText: {
    textAlign: "center",
    color: "#94A3B8",
    fontSize: fontSize(14),
    marginVertical: 24,
  },
  passwordInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 46,
  },
  passwordInput: {
    flex: 1,
    fontSize: fontSize(14),
    color: "#0F172A",
  },

  segmentWrap: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 8,
  },
  segmentItemOn: {
    backgroundColor: "#0B4A6F",
  },
  segmentText: {
    color: "#475569",
    fontSize: fontSize(14),
    fontWeight: "600",
  },
  segmentTextOn: {
    color: "#FFFFFF",
  },
  statusFilterWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
    marginBottom: 16,
  },
  statusFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  statusFilterChipActive: {
    backgroundColor: "#0B4A6F",
    borderColor: "#0B4A6F",
  },
  statusFilterText: {
    color: "#475569",
    fontSize: fontSize(13),
    fontWeight: "600",
  },
  statusFilterTextActive: {
    color: "#FFFFFF",
  },
  inactiveBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    marginLeft: 8,
  },
  inactiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#DC2626",
    marginRight: 5,
  },
  inactiveBadgeText: {
    color: "#B91C1C",
    fontSize: fontSize(11),
  },
  filterSectionTitle: {
    fontSize: fontSize(13),
    fontWeight: "700",
    color: "#475569",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: 6,
    marginBottom: 10,
  },
  filterFooter: {
    flexDirection: "row",
    gap: 12,
    paddingTop: 14,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  resetButton: {
    flex: 1,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  resetButtonText: {
    fontSize: fontSize(15),
    fontWeight: "700",
    color: "#475569",
  },
  applyButton: {
    flex: 2,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#0B4A6F",
    alignItems: "center",
    justifyContent: "center",
  },
  applyButtonText: {
    fontSize: fontSize(15),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  filterActiveDot: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: "#EF4444",
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
  },
  passwordButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 10,
  },
  passwordSubButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: "#0B4A6F",
  },
  passwordButtonText: {
    fontSize: fontSize(13),
    color: "#fff",
  },
  inputError: {
    borderColor: "#EF4444",
    borderWidth: 1.5,
  },
  loginButton: {
    width: wp(44),
    height: hp(44),
    borderRadius: wp(12),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  helper: { fontSize: fontSize(11), color: "#64748B", marginBottom: 6 },
  viewProfile: {
    alignItems: "center",
    marginBottom: 20,
  },
  viewAvatar: {
    width: wp(84),
    height: wp(84),
    borderRadius: wp(999),
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  viewName: {
    fontSize: fontSize(18),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    marginBottom: 8,
    textAlign: "center",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 10,
  },
  viewSpecialties: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 6,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  detailIconWrap: {
    width: wp(36),
    height: wp(36),
    borderRadius: wp(10),
    backgroundColor: "#EEF6FA",
    alignItems: "center",
    justifyContent: "center",
  },
  detailLabel: {
    fontSize: fontSize(11),
    color: "#64748B",
    fontFamily: fonts.regular,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: fontSize(14),
    color: "#0F172A",
    fontFamily: fonts.medium,
  },
  feeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 12,
    marginTop: 8,
    marginBottom: 8,
  },
  feeTile: {
    width: "48%",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(14),
    padding: 12,
  },
  feeTileHeader: { flexDirection: "row", alignItems: "center", gap: 6 },
  feeDuration: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#475569",
  },
  feeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    height: hp(44),
    marginTop: 10,
    paddingHorizontal: 10,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
  },
  feeCurrency: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: colors.primary,
    marginRight: 6,
  },
  feeInput: {
    flex: 1,
    padding: 0,
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
});
