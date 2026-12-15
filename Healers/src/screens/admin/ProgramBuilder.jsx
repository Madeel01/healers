import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  approveProgramRequestApi,
  getPendingProgramsApi,
  getPendingProgramsCountApi,
  getProgramTherapistChildrenApi,
  getProgramTherapistsApi,
  rejectProgramRequestApi,
} from '../../api/admin/api';
import { adminLoginAsUserApi } from '../../api/authApi';
import {
  addGoalToProgramApi,
  AddPrograms,
  deleteGoalApi,
  deleteProgramApi,
  getChildProgramSpeciality,
  getProgramServicesApi,
} from '../../api/therapist/api';
import GoalSuggestionInput from '../../components/GoalSuggestionInput';
import { AuthContext } from '../../context/AuthContext';
import {
  colors,
  commonStyles,
  fonts,
} from '../../styles/theme';
import {
  fontSize,
  hp,
  wp,
} from '../../utils/responsive';

const PAGE_SIZE = 5;

const mergeUnique = (previous, incoming, idKey) => {
  const seen = new Set(previous.map((item) => String(item[idKey])));

  return [
    ...previous,
    ...incoming.filter((item) => {
      const id = String(item[idKey]);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    }),
  ];
};

export default function ProgramBuilderScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [therapists, setTherapists] = useState([]);
  const [children, setChildren] = useState([]);
  const [selectedTherapist, setSelectedTherapist] = useState(null);
  const [selectedChild, setSelectedChild] = useState(null);
  const [therapistSearch, setTherapistSearch] = useState("");
  const [childSearch, setChildSearch] = useState("");
  const [therapistPage, setTherapistPage] = useState(1);
  const [childPage, setChildPage] = useState(1);
  const [therapistHasMore, setTherapistHasMore] = useState(false);
  const [childHasMore, setChildHasMore] = useState(false);
  const [loadingTherapists, setLoadingTherapists] = useState(false);
  const [loadingChildren, setLoadingChildren] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [programs, setPrograms] = useState([]);
  const [loadingPrograms, setLoadingPrograms] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [services, setServices] = useState([]);
  const [programModalVisible, setProgramModalVisible] = useState(false);
  const [selectedServiceForModal, setSelectedServiceForModal] = useState(null);
  const [newProgramDescription, setNewProgramDescription] = useState("");
  const [newProgramGoals, setNewProgramGoals] = useState([]);
  const [newProgramGoalDraft, setNewProgramGoalDraft] = useState("");
  const [goalInputText, setGoalInputText] = useState({});
  const [activeGoalInputProgramId, setActiveGoalInputProgramId] = useState(null);
  const [savingProgram, setSavingProgram] = useState(false);
  const [savingGoalId, setSavingGoalId] = useState(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loginLoading, setLoginLoading] = useState(false);

  // Pending / Approved / Rejected Review State
  const [pendingCount, setPendingCount] = useState(0);
  const [reviewCounts, setReviewCounts] = useState({
    pending: 0,
    approved: 0,
    rejected: 0,
  });
  const [pendingModalVisible, setPendingModalVisible] = useState(false);
  const [reviewTab, setReviewTab] = useState("pending");
  const [reviewSearch, setReviewSearch] = useState("");
  const [pendingPrograms, setPendingPrograms] = useState([]);
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewHasMore, setReviewHasMore] = useState(false);
  const [loadingPending, setLoadingPending] = useState(false);
  const [loadingMoreReview, setLoadingMoreReview] = useState(false);
  const [refreshingReview, setRefreshingReview] = useState(false);
  const [reviewActionId, setReviewActionId] = useState(null);
  const [rejectTargetProgram, setRejectTargetProgram] = useState(null);
  const [rejectionReasonText, setRejectionReasonText] = useState("");
  const reviewRequestRef = useRef(0);

  const therapistRequestRef = useRef(0);
  const childRequestRef = useRef(0);
  const programRequestRef = useRef(0);
  const therapistBusyRef = useRef(false);
  const childBusyRef = useRef(false);
  const selectedTherapistId = selectedTherapist?.therapistId || null;
  const selectedChildId = selectedChild?.childId || null;
  const { loginAsUser } = useContext(AuthContext);

  const selectedAssignment = useMemo(() => (
    selectedTherapistId && selectedChildId
      ? {
        therapistId: selectedTherapistId,
        therapistName: selectedTherapist.fullName,
        childId: selectedChildId,
        childName: selectedChild.fullName,
      }
      : null
  ), [selectedTherapist, selectedChild, selectedTherapistId, selectedChildId]);

  const fetchTherapists = useCallback(async (page, search, replace = false) => {
    if (!replace && therapistBusyRef.current) return;
    const requestId = replace ? ++therapistRequestRef.current : therapistRequestRef.current;
    therapistBusyRef.current = true;
    setLoadingTherapists(true);

    try {
      const response = await getProgramTherapistsApi({ page, limit: PAGE_SIZE, search });
      if (requestId !== therapistRequestRef.current) return;
      const next = response?.data || [];
      setTherapists((prev) => replace ? next : mergeUnique(prev, next, "therapistId"));
      setTherapistPage(page);
      setTherapistHasMore(Boolean(response?.hasMore));
      if (replace) {
        setSelectedTherapist((previous) => {
          if (!previous) return null;
          return next.find((item) => item.therapistId === previous.therapistId) || previous;
        });
      }
    } catch (error) {
      if (requestId === therapistRequestRef.current) {
        console.error("Fetch therapists:", error?.response?.data || error.message);
        if (replace) setTherapists([]);
      }
    } finally {
      if (requestId === therapistRequestRef.current) {
        therapistBusyRef.current = false;
        setLoadingTherapists(false);
      }
    }
  }, []);

  const fetchChildren = useCallback(async (therapistId, page, search, replace = false) => {
    if (!therapistId || (!replace && childBusyRef.current)) return;
    const requestId = replace ? ++childRequestRef.current : childRequestRef.current;
    childBusyRef.current = true;
    setLoadingChildren(true);

    try {
      const response = await getProgramTherapistChildrenApi({
        therapistId,
        page,
        limit: PAGE_SIZE,
        search,
      });

      if (requestId !== childRequestRef.current) return;
      const next = response?.data || [];
      setChildren((prev) => replace ? next : mergeUnique(prev, next, "childId"));
      setChildPage(page);
      setChildHasMore(Boolean(response?.hasMore));
    } catch (error) {
      if (requestId === childRequestRef.current) {
        console.error("Fetch children:", error?.response?.data || error.message);
        if (replace) setChildren([]);
      }
    } finally {
      if (requestId === childRequestRef.current) {
        childBusyRef.current = false;
        setLoadingChildren(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setTherapists([]);
      setTherapistPage(1);
      setTherapistHasMore(false);
      therapistBusyRef.current = false;
      fetchTherapists(1, therapistSearch.trim(), true);
    }, 350);

    return () => {
      clearTimeout(timer);
      ++therapistRequestRef.current;
    };
  }, [therapistSearch, refreshVersion, fetchTherapists]);

  useEffect(() => {
    ++childRequestRef.current;
    childBusyRef.current = false;
    setChildren([]);
    setChildPage(1);
    setChildHasMore(false);
    if (!selectedTherapistId) {
      setLoadingChildren(false);
      return;
    }

    const timer = setTimeout(() => {
      fetchChildren(selectedTherapistId, 1, childSearch.trim(), true);
    }, 350);

    return () => {
      clearTimeout(timer);
      ++childRequestRef.current;
    };
  }, [selectedTherapistId, childSearch, refreshVersion, fetchChildren]);

  const fetchProgramsForChild = useCallback(async (childId, therapistId) => {
    const requestId = ++programRequestRef.current;

    if (!childId || !therapistId) {
      setPrograms([]);
      setLoadingPrograms(false);
      return;
    }

    setLoadingPrograms(true);

    try {
      const response = await getChildProgramSpeciality(childId, therapistId);
      if (requestId !== programRequestRef.current) return;
      if (!response?.success) {
        setPrograms([]);
        return;
      }

      const group = (response.data || []).find(
        (item) => String(item.therapist?._id) === String(therapistId),
      );

      const childEntry = group?.children?.find(
        (item) => String(item.child?._id) === String(childId),
      );

      setPrograms(childEntry?.programs || []);
    } catch (error) {
      if (requestId === programRequestRef.current) {
        console.error("Fetch programs:", error?.response?.data || error.message);
        setPrograms([]);
      }
    } finally {
      if (requestId === programRequestRef.current) setLoadingPrograms(false);
    }
  }, []);

  useEffect(() => {
    fetchProgramsForChild(selectedChildId, selectedTherapistId);

    return () => {
      ++programRequestRef.current;
    };
  }, [selectedChildId, selectedTherapistId, refreshVersion, fetchProgramsForChild]);

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        const response = await getProgramServicesApi();
        if (active) setServices((response?.data || []).filter((service) => service.isActive !== false));
      } catch (error) {
        console.error("Fetch services:", error);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const fetchPendingCount = useCallback(async () => {
    try {
      const res = await getPendingProgramsCountApi();
      if (res?.success) {
        setPendingCount(Number(res.pendingCount || 0));
      }
    } catch (error) {
      console.log("Fetch pending count:", error?.response?.data?.message || error.message);
    }
  }, []);

  const fetchPendingPrograms = useCallback(
    async ({
      tab = "pending",
      page = 1,
      search = "",
      append = false,
      isRefresh = false,
    } = {}) => {
      const reqId = ++reviewRequestRef.current;
      if (append) {
        setLoadingMoreReview(true);
      } else if (isRefresh) {
        setRefreshingReview(true);
      } else {
        setLoadingPending(true);
      }
      try {
        const res = await getPendingProgramsApi({
          status: tab,
          page,
          limit: 10,
          search: String(search || "").trim(),
        });
        if (reqId !== reviewRequestRef.current) return;
        if (res?.success) {
          const list = Array.isArray(res.data) ? res.data : [];
          setPendingPrograms((prev) =>
            append ? mergeUnique(prev, list, "_id") : list
          );
          setReviewPage(Number(res?.pagination?.page || page));
          setReviewHasMore(Boolean(res?.pagination?.hasMore));
          if (res.counts) {
            setReviewCounts(res.counts);
            setPendingCount(Number(res.counts.pending || 0));
          } else if (tab === "pending" && !append) {
            setPendingCount(list.length);
          }
        }
      } catch (error) {
        if (reqId === reviewRequestRef.current) {
          Alert.alert("Error", error?.response?.data?.message || "Failed to load programs.");
        }
      } finally {
        if (reqId === reviewRequestRef.current) {
          setLoadingPending(false);
          setLoadingMoreReview(false);
          setRefreshingReview(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    fetchPendingCount();
  }, [refreshVersion, fetchPendingCount]);

  useEffect(() => {
    if (!pendingModalVisible) return undefined;
    const timer = setTimeout(() => {
      fetchPendingPrograms({
        tab: reviewTab,
        page: 1,
        search: reviewSearch,
        append: false,
      });
    }, reviewSearch.trim() ? 300 : 0);
    return () => clearTimeout(timer);
  }, [pendingModalVisible, reviewTab, reviewSearch, fetchPendingPrograms]);

  const openPendingModal = (initialTab = "pending") => {
    setRejectTargetProgram(null);
    setRejectionReasonText("");
    setReviewSearch("");
    setReviewPage(1);
    setReviewHasMore(false);
    setReviewTab(initialTab);
    setPendingModalVisible(true);
  };

  const handleSwitchReviewTab = (tab) => {
    setRejectTargetProgram(null);
    setRejectionReasonText("");
    setPendingPrograms([]);
    setReviewPage(1);
    setReviewHasMore(false);
    setReviewTab(tab);
  };

  const handleRefreshReview = () => {
    fetchPendingPrograms({
      tab: reviewTab,
      page: 1,
      search: reviewSearch,
      append: false,
      isRefresh: true,
    });
  };

  const handleLoadMoreReview = () => {
    if (loadingPending || loadingMoreReview || !reviewHasMore) return;
    fetchPendingPrograms({
      tab: reviewTab,
      page: reviewPage + 1,
      search: reviewSearch,
      append: true,
    });
  };

  const handleApprovePending = async (program) => {
    const pid = String(program._id);
    if (reviewActionId) return;
    setReviewActionId(pid);
    try {
      const res = await approveProgramRequestApi(pid);
      if (res?.success) {
        const wasStatus = program.approvalStatus || "pending";
        setPendingPrograms((prev) => prev.filter((item) => String(item._id) !== pid));
        setReviewCounts((prev) => ({
          ...prev,
          [wasStatus]: Math.max(Number(prev[wasStatus] || 0) - 1, 0),
          approved: Number(prev.approved || 0) + 1,
        }));
        if (wasStatus === "pending") {
          setPendingCount((prev) => Math.max(prev - 1, 0));
        }
        if (
          selectedAssignment &&
          String(program.userId?._id || program.userId) === String(selectedAssignment.childId) &&
          String(program.therapistId?._id || program.therapistId) === String(selectedAssignment.therapistId)
        ) {
          fetchProgramsForChild(selectedAssignment.childId, selectedAssignment.therapistId);
        }
        Alert.alert("Approved", `"${program.programName}" has been approved and added to Program Builder.`);
      } else {
        Alert.alert("Error", res?.message || "Failed to approve program.");
      }
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Failed to approve program.");
    } finally {
      setReviewActionId(null);
    }
  };

  const handleConfirmRejectPending = async () => {
    if (!rejectTargetProgram || reviewActionId) return;
    const reason = rejectionReasonText.trim();
    if (!reason) {
      Alert.alert("Reason Required", "Please enter a reason for rejection so the therapist can revise it.");
      return;
    }
    const pid = String(rejectTargetProgram._id);
    setReviewActionId(pid);
    try {
      const res = await rejectProgramRequestApi(pid, reason);
      if (res?.success) {
        const wasStatus = rejectTargetProgram.approvalStatus || "pending";
        setPendingPrograms((prev) => prev.filter((item) => String(item._id) !== pid));
        setReviewCounts((prev) => ({
          ...prev,
          [wasStatus]: Math.max(Number(prev[wasStatus] || 0) - 1, 0),
          rejected: Number(prev.rejected || 0) + 1,
        }));
        if (wasStatus === "pending") {
          setPendingCount((prev) => Math.max(prev - 1, 0));
        }
        setRejectTargetProgram(null);
        setRejectionReasonText("");
        Alert.alert("Rejected", "Program rejected and sent back to therapist with your reason.");
      } else {
        Alert.alert("Error", res?.message || "Failed to reject program.");
      }
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Failed to reject program.");
    } finally {
      setReviewActionId(null);
    }
  };

  const filteredReviewPrograms = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    if (!q) return pendingPrograms;
    return pendingPrograms.filter((p) => {
      const progName = String(p.programName || "").toLowerCase();
      const childName = String(p.child?.fullName || "").toLowerCase();
      const therapistName = String(p.therapist?.fullName || "").toLowerCase();
      return progName.includes(q) || childName.includes(q) || therapistName.includes(q);
    });
  }, [pendingPrograms, reviewSearch]);

  const selectTherapist = (therapist) => {
    ++childRequestRef.current;
    ++programRequestRef.current;
    childBusyRef.current = false;
    setLoadingChildren(false);
    setSelectedTherapist(therapist);
    setSelectedChild(null);
    setChildSearch("");
    setChildren([]);
    setPrograms([]);
    setActiveGoalInputProgramId(null);
  };

  const selectChild = (child) => {
    ++programRequestRef.current;
    setPrograms([]);
    setSelectedChild(child);
    setActiveGoalInputProgramId(null);
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);

    try {
      setRefreshVersion((prev) => prev + 1);
    } finally {
      setRefreshing(false);
    }
  }, []);

  const openAddProgramModal = () => {
    if (!selectedAssignment) {
      Alert.alert("Select Child", "Please select a therapist and child first.");
      return;
    }
    setSelectedServiceForModal(null);
    setNewProgramDescription("");
    setNewProgramGoals([]);
    setNewProgramGoalDraft("");
    setProgramModalVisible(true);
  };

  const closeAddProgramModal = () => {
    setProgramModalVisible(false);
    setSelectedServiceForModal(null);
    setNewProgramDescription("");
    setNewProgramGoals([]);
    setNewProgramGoalDraft("");
  };

  const handleAddDraftGoalToNewProgram = (rawTitle) => {
    const clean = String(rawTitle || "").trim();
    if (!clean) return;
    const exists = newProgramGoals.some(
      (g) => g.trim().toLowerCase() === clean.toLowerCase()
    );
    if (exists) {
      setNewProgramGoalDraft("");
      return;
    }
    setNewProgramGoals((prev) => [...prev, clean]);
    setNewProgramGoalDraft("");
  };

  const handleRemoveDraftGoal = (index) => {
    setNewProgramGoals((prev) => prev.filter((_, i) => i !== index));
  };

  const handleCreateProgramWithGoals = async () => {
    if (!selectedAssignment || !selectedServiceForModal || savingProgram) return;

    const finalGoals = [...newProgramGoals];
    const pendingDraft = newProgramGoalDraft.trim();
    if (
      pendingDraft &&
      !finalGoals.some((g) => g.trim().toLowerCase() === pendingDraft.toLowerCase())
    ) {
      finalGoals.push(pendingDraft);
    }

    setSavingProgram(true);

    try {
      const response = await AddPrograms({
        therapistId: selectedAssignment.therapistId,
        childId: selectedAssignment.childId,
        serviceId: selectedServiceForModal._id || selectedServiceForModal.id || null,
        programName: selectedServiceForModal.label || selectedServiceForModal.title || "Untitled Program",
        description: newProgramDescription.trim(),
        goals: finalGoals,
      });

      if (response?.success) {
        closeAddProgramModal();
        await fetchProgramsForChild(selectedAssignment.childId, selectedAssignment.therapistId);
      } else {
        Alert.alert("Error", response?.message || "Failed to add program.");
      }
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Failed to add program.");
    } finally {
      setSavingProgram(false);
    }
  };

  const handleDeleteProgram = (program) => {
    const programId = program._id || program.id;

    Alert.alert(
      "Are you sure?",
      `Delete "${program.programName || program.title || "this program"}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },

        {
          text: "Yes, Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const response = await deleteProgramApi(programId);
              if (response?.success) {
                setPrograms((prev) => prev.filter((item) => String(item._id || item.id) !== String(programId)));
              } else Alert.alert("Error", response?.message || "Could not delete program.");
            } catch (error) {
              Alert.alert("Error", error?.response?.data?.message || "Could not delete program.");
            }
          },
        },
      ],
    );
  };

  const handleDeleteGoal = async (programId, goalId) => {
    try {
      const response = await deleteGoalApi(programId, goalId);

      if (response?.success) {
        setPrograms((prev) =>
          prev.map((program) =>
            String(program._id || program.id) !== String(programId) ? program : {
              ...program,

              programGoals: (program.programGoals || program.goals || []).filter(
                (goal) => String(goal._id || goal.id) !== String(goalId),
              ),
            }
          )
        );
      } else Alert.alert("Error", response?.message || "Could not delete goal.");
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Could not delete goal.");
    }
  };

  const handleSaveGoal = async (programId, explicitTitle = null) => {
    const title = String(
      explicitTitle !== null ? explicitTitle : (goalInputText[programId] || "")
    ).trim();
    if (!title || savingGoalId) return;
    setSavingGoalId(programId);

    try {
      const response = await addGoalToProgramApi(programId, title);

      if (response?.success && response?.program) {
        setPrograms((prev) =>
          prev.map((program) => String(program._id || program.id) === String(programId) ? response.program : program)
        );
        setGoalInputText((prev) => ({ ...prev, [programId]: "" }));
      } else if (response?.success && selectedAssignment) {
        await fetchProgramsForChild(selectedAssignment.childId, selectedAssignment.therapistId);
        setGoalInputText((prev) => ({ ...prev, [programId]: "" }));
      } else Alert.alert("Error", response?.message || "Failed to save goal.");
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Failed to save goal.");
    } finally {
      setSavingGoalId(null);
    }
  };

  const filteredPrograms = programs.filter((program) =>
    String(program.programName || program.title || "").toLowerCase().includes(searchQuery.trim().toLowerCase())
  );

  const handleLoginAsUser = async (userId) => {
    if (!userId || loginLoading) return;

    try {
      setLoginLoading(true);

      const response = await adminLoginAsUserApi(userId);

      if (!response?.success || !response?.token || !response?.user) {
        throw new Error(
          response?.message || "Unable to login as selected user",
        );
      }

      await loginAsUser(response.token, response.user);
    } catch (error) {
      console.error(
        "Login as user failed:",
        error?.response?.data?.message || error.message,
      );

      Alert.alert(
        "Login Failed",
        error?.response?.data?.message
          || error.message
          || "Unable to switch user",
      );
    } finally {
      setLoginLoading(false);
    }
  };
  return (
    <View style={[styles.mainContainer, commonStyles.container]}>
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 30 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#004E9F" />}
      >
        <View style={styles.headerBanner}>
          <View style={styles.headerBannerLeft}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              Program Builder
            </Text>
            <Text style={styles.bannerSubtitle} numberOfLines={2}>
              Manage therapist and child programs
            </Text>
          </View>

          <TouchableOpacity
            style={styles.pendingHeaderBtn}
            activeOpacity={0.8}
            onPress={() => openPendingModal("pending")}
          >
            <View style={styles.pendingBtnContent}>
              <Feather name="clock" size={fontSize(14)} color="#FFFFFF" />
              <Text style={styles.pendingHeaderBtnText} numberOfLines={1}>
                Pending{pendingCount > 0 ? ` (${pendingCount})` : ""}
              </Text>
            </View>
            {pendingCount > 0 && <View style={styles.pendingRedDot} />}
          </TouchableOpacity>
        </View>

        <View style={styles.selectorSection}>
          <Text style={styles.sectionHeaderTitle}>Select Therapist</Text>
          <View style={styles.searchInputContainer}>
            <Feather name="search" size={18} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search therapist name or email..."
              placeholderTextColor="#94A3B8"
              value={therapistSearch}
              onChangeText={setTherapistSearch}
            />
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.horizontalOptions}
          >
            {therapists.map((therapist) => {
              const active = selectedTherapistId === therapist.therapistId;

              return (
                <TouchableOpacity
                  key={therapist.therapistId}
                  style={[
                    styles.sliderChip,
                    active && styles.sliderChipSelected,
                  ]}
                  onPress={() => selectTherapist(therapist)}
                  activeOpacity={0.8}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.sliderTitle,
                      active && styles.sliderTitleSelected,
                    ]}
                  >
                    {therapist.fullName}
                  </Text>
                  {active && (
                    <Feather
                      name="check-circle"
                      size={16}
                      color="#00725E"
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {loadingTherapists && <ActivityIndicator style={styles.loader} color="#004E9F" />}

          {!loadingTherapists && therapists.length === 0 && (
            <Text style={styles.emptyText}>No active therapists found.</Text>
          )}

          {!loadingTherapists && therapistHasMore && (
            <TouchableOpacity
              style={styles.loadMoreBtn}
              onPress={() => fetchTherapists(therapistPage + 1, therapistSearch.trim())}
            >
              <Text style={styles.loadMoreText}>Load More Therapists (+5)</Text>
            </TouchableOpacity>
          )}

          {/* {selectedTherapist && (
            <TouchableOpacity
              style={[
                styles.loginTherapistBtn,
                (!selectedTherapistId || loginLoading) && styles.disabledButton,
              ]}
              disabled={!selectedTherapistId || loginLoading}
              onPress={() => handleLoginAsUser(selectedTherapistId)}
            >
              <Text style={styles.loginTherapistText}>
                Login as Therapist
              </Text>
            </TouchableOpacity>
          )} */}
        </View>

        <View style={styles.selectorSection}>
          <Text style={styles.sectionHeaderTitle}>Select Child</Text>

          {!selectedTherapistId ? <Text style={styles.emptyText}>Select a therapist first.</Text> : (
            <>
              <Text style={styles.selectionHint}>Children assigned to {selectedTherapist.fullName}</Text>

              <View style={styles.searchInputContainer}>
                <Feather name="search" size={18} color="#94A3B8" />

                <TextInput
                  style={styles.searchInput}
                  placeholder="Search child name or email..."
                  placeholderTextColor="#94A3B8"
                  value={childSearch}
                  onChangeText={setChildSearch}
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.horizontalOptions}
              >
                {children.map((child) => {
                  const active = selectedChildId === child.childId;
                  return (
                    <TouchableOpacity
                      key={child.childId}
                      style={[styles.sliderChip, active && styles.sliderChipSelected]}
                      onPress={() => selectChild(child)}
                      activeOpacity={0.8}
                    >
                      <Text numberOfLines={2} style={[styles.sliderTitle, active && styles.sliderTitleSelected]}>
                        {child.fullName}
                      </Text>
                      {active && <Feather name="check-circle" size={16} color="#00725E" />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {loadingChildren && <ActivityIndicator style={styles.loader} color="#004E9F" />}

              {!loadingChildren && children.length === 0 && (
                <Text style={styles.emptyText}>No active assigned children found.</Text>
              )}

              {!loadingChildren && childHasMore && (
                <TouchableOpacity
                  style={styles.loadMoreBtn}
                  onPress={() => fetchChildren(selectedTherapistId, childPage + 1, childSearch.trim())}
                >
                  <Text style={styles.loadMoreText}>Load More Children (+5)</Text>
                </TouchableOpacity>
              )}

              {/* <TouchableOpacity
                style={[
                  styles.loginTherapistBtn,
                  (!selectedChildId || loginLoading) && styles.disabledButton,
                ]}
                disabled={!selectedChildId || loginLoading}
                onPress={() => handleLoginAsUser(selectedChildId)}
              >
                <Text style={styles.loginTherapistText}>
                  Login as Child
                </Text>
              </TouchableOpacity> */}
            </>
          )}
        </View>

        {selectedAssignment && (
          <View style={styles.selectedInfoCard}>
            <View style={styles.selectedInfoRow}>
              <View style={styles.selectedInfoBox}>
                <Text style={styles.selectedInfoLabel}>Therapist</Text>

                <Text style={styles.selectedInfoValue}>{selectedAssignment.therapistName}</Text>
              </View>

              <View style={styles.selectedInfoBox}>
                <Text style={styles.selectedInfoLabel}>Child</Text>

                <Text style={styles.selectedInfoValue}>{selectedAssignment.childName}</Text>
              </View>
            </View>
          </View>
        )}

        <View style={styles.searchCard}>
          <View style={styles.searchInputContainer}>
            <Feather name="search" size={18} color="#94A3B8" />

            <TextInput
              style={styles.searchInput}
              placeholder="Search programs..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
          </View>

          <View style={styles.actionButtonsRow}>
            <View style={styles.allLabelsBtn}>
              <Ionicons name="checkmark-circle-outline" size={18} color="#FFFFFF" />

              <Text style={styles.allLabelsText}>All Labels</Text>
            </View>

            <TouchableOpacity
              style={[styles.addProgramBtn, !selectedAssignment && styles.disabledButton]}
              disabled={!selectedAssignment}
              onPress={openAddProgramModal}
            >
              <Text style={styles.addProgramText}>Add program</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.allProgramTitle}>All Programs</Text>

        <View style={styles.programList}>
          {loadingPrograms
            ? <ActivityIndicator color="#004E9F" />
            : !selectedAssignment
            ? <Text style={styles.emptyText}>Select a therapist and child to view programs.</Text>
            : filteredPrograms.length === 0
            ? <Text style={styles.emptyText}>No programs added yet. Click "Add program" above.</Text>
            : filteredPrograms.map((program) => {
              const programId = String(program._id || program.id);

              const goals = program.programGoals || program.goals || [];

              return (
                <View key={programId} style={styles.programCard}>
                  <View style={styles.programHeaderRow}>
                    <Text style={[styles.cardTitle, { flex: 1 }]}>{program.programName || program.title}</Text>

                    <TouchableOpacity onPress={() => handleDeleteProgram(program)}>
                      <Feather name="trash-2" size={20} color="#BA1A1A" />
                    </TouchableOpacity>
                  </View>

                  {!!program.description && <Text style={styles.cardDescription}>{program.description}</Text>}

                  <Text style={styles.cardTitle}>{program.therapistTitle || selectedAssignment.therapistName}</Text>

                  {!!program.therapistDescription && (
                    <Text style={styles.cardDescription}>{program.therapistDescription}</Text>
                  )}

                  {goals.map((goal, index) => {
                    const goalId = String(goal._id || goal.id || `${programId}-${index}`);

                    return (
                      <View key={goalId} style={styles.goalBox}>
                        <View style={styles.goalLeftRow}>
                          <View style={styles.radioCircle} />

                          <Text style={styles.goalTitle}>{goal.title}</Text>
                        </View>

                        <TouchableOpacity onPress={() => handleDeleteGoal(programId, goalId)}>
                          <Feather name="trash-2" size={18} color="#BA1A1A" />
                        </TouchableOpacity>
                      </View>
                    );
                  })}

                  {activeGoalInputProgramId === programId && (
                    <View style={styles.goalSuggestionWrapper}>
                      <GoalSuggestionInput
                        serviceName={program.programName || program.title || ""}
                        serviceId={program.serviceId || ""}
                        value={goalInputText[programId] || ""}
                        onChangeText={(text) =>
                          setGoalInputText((prev) => ({ ...prev, [programId]: text }))
                        }
                        onAddGoal={(title) => handleSaveGoal(programId, title)}
                        existingGoals={goals}
                        saving={savingGoalId === programId}
                        placeholder="Type a goal or tap a suggestion..."
                        addButtonLabel="Add"
                        theme="light"
                      />
                    </View>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.addGoalBtn,
                      activeGoalInputProgramId === programId && styles.addGoalBtnClose,
                    ]}
                    onPress={() =>
                      setActiveGoalInputProgramId((prev) =>
                        prev === programId ? null : programId
                      )
                    }
                  >
                    <Feather
                      name={activeGoalInputProgramId === programId ? "check-circle" : "plus-circle"}
                      size={18}
                      color="#8BF6D9"
                    />

                    <Text style={styles.addGoalBtnText}>
                      {activeGoalInputProgramId === programId ? "Done Adding Goals" : "Add Another Goal"}
                    </Text>
                  </TouchableOpacity>
                </View>
              );
            })}
        </View>
      </ScrollView>

      {/* Add Program Modal (Step 1: Select Service -> Step 2: Add Goals manually or via Suggestions) */}
      <Modal
        visible={programModalVisible}
        transparent
        animationType="fade"
        onRequestClose={closeAddProgramModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalContentLarge}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {selectedServiceForModal ? "Configure Program & Goals" : "Select Therapy / Service"}
              </Text>

              <TouchableOpacity onPress={closeAddProgramModal}>
                <Feather name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {!selectedServiceForModal ? (
              <ScrollView style={{ maxHeight: hp(360) }} keyboardShouldPersistTaps="handled">
                {services.map((department) => (
                  <TouchableOpacity
                    key={String(department._id || department.id)}
                    style={styles.modalOption}
                    onPress={() => setSelectedServiceForModal(department)}
                  >
                    <Text style={styles.modalOptionText} numberOfLines={1}>
                      {department.label || department.title}
                    </Text>
                    <Feather name="chevron-right" size={18} color="#00725E" />
                  </TouchableOpacity>
                ))}

                {services.length === 0 && (
                  <Text style={styles.emptyText}>No active services available.</Text>
                )}
              </ScrollView>
            ) : (
              <ScrollView
                style={{ maxHeight: hp(500) }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.selectedServiceBanner}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selectedServiceLabel}>Selected Service</Text>
                    <Text style={styles.selectedServiceName} numberOfLines={1}>
                      {selectedServiceForModal.label || selectedServiceForModal.title}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.changeSvcChip}
                    onPress={() => {
                      setSelectedServiceForModal(null);
                      setNewProgramGoals([]);
                      setNewProgramGoalDraft("");
                    }}
                  >
                    <Text style={styles.changeSvcChipText}>Change</Text>
                  </TouchableOpacity>
                </View>

                <Text style={styles.modalFieldLabel}>Description (Optional)</Text>
                <TextInput
                  style={styles.modalTextArea}
                  placeholder="Describe program focus, behavior, engagement..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={newProgramDescription}
                  onChangeText={setNewProgramDescription}
                />

                <Text style={styles.modalFieldLabel}>
                  Goals ({newProgramGoals.length} added)
                </Text>

                {newProgramGoals.length > 0 && (
                  <View style={styles.addedGoalsList}>
                    {newProgramGoals.map((goalTitle, idx) => (
                      <View key={`${goalTitle}-${idx}`} style={styles.addedGoalChip}>
                        <Text style={styles.addedGoalChipText}>{idx + 1}. {goalTitle}</Text>
                        <TouchableOpacity
                          onPress={() => handleRemoveDraftGoal(idx)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Feather name="x-circle" size={16} color="#BA1A1A" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                <GoalSuggestionInput
                  serviceName={selectedServiceForModal.label || selectedServiceForModal.title || ""}
                  serviceId={selectedServiceForModal._id || selectedServiceForModal.id || ""}
                  value={newProgramGoalDraft}
                  onChangeText={setNewProgramGoalDraft}
                  onAddGoal={handleAddDraftGoalToNewProgram}
                  existingGoals={newProgramGoals}
                  saving={savingProgram}
                  placeholder="Type a goal or tap a suggestion..."
                  addButtonLabel="Add"
                  theme="light"
                />

                <TouchableOpacity
                  style={[styles.modalSubmitBtn, savingProgram && styles.disabledButton]}
                  disabled={savingProgram}
                  onPress={handleCreateProgramWithGoals}
                >
                  {savingProgram ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitBtnText}>Create Program</Text>
                  )}
                </TouchableOpacity>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Program Approvals & Status Review Modal (Pending / Approved / Rejected) */}
      <Modal
        visible={pendingModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setPendingModalVisible(false);
          setRejectTargetProgram(null);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalContentLarge}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  Program Requests &amp; Status
                </Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  Review pending, approved &amp; rejected programs
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setPendingModalVisible(false);
                  setRejectTargetProgram(null);
                }}
              >
                <Feather name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Segmented Status Tabs */}
            {!rejectTargetProgram && (
              <>
                <View style={styles.reviewTabsRow}>
                  {[
                    { key: "pending", label: "Pending" },
                    { key: "approved", label: "Approved" },
                    { key: "rejected", label: "Rejected" },
                  ].map((t) => {
                    const active = reviewTab === t.key;
                    const count = Number(reviewCounts[t.key] || 0);
                    return (
                      <TouchableOpacity
                        key={t.key}
                        style={[styles.reviewTabBtn, active && styles.reviewTabBtnActive]}
                        activeOpacity={0.8}
                        onPress={() => handleSwitchReviewTab(t.key)}
                      >
                        <Text
                          style={[
                            styles.reviewTabText,
                            active && styles.reviewTabTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {t.label} ({count})
                        </Text>
                        {t.key === "pending" && count > 0 && (
                          <View style={styles.reviewTabDot} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.reviewSearchBox}>
                  <Feather name="search" size={15} color="#94A3B8" />
                  <TextInput
                    style={styles.reviewSearchInput}
                    placeholder="Search child, therapist, or service..."
                    placeholderTextColor="#94A3B8"
                    value={reviewSearch}
                    onChangeText={setReviewSearch}
                  />
                  {!!reviewSearch && (
                    <TouchableOpacity onPress={() => setReviewSearch("")}>
                      <Feather name="x" size={15} color="#94A3B8" />
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            {rejectTargetProgram ? (
              <View style={styles.rejectBox}>
                <Text style={styles.rejectTitle}>
                  Reject "{rejectTargetProgram.programName}"?
                </Text>
                <Text style={styles.rejectSub}>
                  Child: {rejectTargetProgram.child?.fullName || "Child"} · Therapist:{" "}
                  {rejectTargetProgram.therapist?.fullName || "Therapist"}
                </Text>

                <Text style={styles.modalFieldLabel}>Reason for Rejection *</Text>
                <TextInput
                  style={[styles.modalTextArea, { minHeight: hp(86) }]}
                  placeholder="Explain what needs correction so the therapist can revise and resubmit..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  value={rejectionReasonText}
                  onChangeText={setRejectionReasonText}
                />

                <View style={styles.rejectActionsRow}>
                  <TouchableOpacity
                    style={styles.cancelRejectBtn}
                    onPress={() => {
                      setRejectTargetProgram(null);
                      setRejectionReasonText("");
                    }}
                  >
                    <Text style={styles.cancelRejectBtnText}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.confirmRejectBtn,
                      Boolean(reviewActionId) && styles.disabledButton,
                    ]}
                    disabled={Boolean(reviewActionId)}
                    onPress={handleConfirmRejectPending}
                  >
                    {reviewActionId === String(rejectTargetProgram._id) ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.confirmRejectBtnText}>Confirm Reject</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : loadingPending ? (
              <ActivityIndicator style={{ marginVertical: 28 }} color={colors.primary} />
            ) : filteredReviewPrograms.length === 0 ? (
              <View style={styles.emptyPendingBox}>
                <Feather
                  name={
                    reviewTab === "pending"
                      ? "check-circle"
                      : reviewTab === "approved"
                        ? "folder"
                        : "slash"
                  }
                  size={32}
                  color={reviewTab === "pending" ? "#059669" : "#94A3B8"}
                />
                <Text style={styles.emptyPendingTitle}>
                  {reviewTab === "pending"
                    ? "All Caught Up"
                    : reviewTab === "approved"
                      ? "No Approved Programs"
                      : "No Rejected Programs"}
                </Text>
                <Text style={styles.emptyText}>
                  {reviewSearch.trim()
                    ? "No programs match your search."
                    : reviewTab === "pending"
                      ? "No pending therapist program requests right now."
                      : reviewTab === "approved"
                        ? "Approved programs will appear here."
                        : "Rejected program requests will appear here."}
                </Text>
              </View>
            ) : (
              <ScrollView
                style={{ maxHeight: hp(440) }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                refreshControl={
                  <RefreshControl
                    refreshing={refreshingReview}
                    onRefresh={handleRefreshReview}
                    tintColor={colors.primary}
                  />
                }
              >
                {filteredReviewPrograms.map((prog) => {
                  const pid = String(prog._id);
                  const isBusy = reviewActionId === pid;
                  const goalsList = prog.programGoals || [];
                  const status = prog.approvalStatus || "approved";

                  return (
                    <View key={pid} style={styles.pendingCard}>
                      <View style={styles.pendingCardTop}>
                        <Text style={styles.pendingProgName} numberOfLines={2}>
                          {prog.programName}
                        </Text>

                        <View style={styles.pillGroup}>
                          {status === "pending" && Number(prog.resubmittedCount || 0) > 0 && (
                            <View style={styles.resubmittedPill}>
                              <Text style={styles.resubmittedPillText}>Resubmitted</Text>
                            </View>
                          )}
                          <View
                            style={[
                              styles.reviewStatusPill,
                              status === "approved"
                                ? styles.reviewStatusApproved
                                : status === "rejected"
                                  ? styles.reviewStatusRejected
                                  : styles.reviewStatusPending,
                            ]}
                          >
                            <Text
                              style={[
                                styles.reviewStatusPillText,
                                status === "approved"
                                  ? styles.reviewStatusApprovedText
                                  : status === "rejected"
                                    ? styles.reviewStatusRejectedText
                                    : styles.reviewStatusPendingText,
                              ]}
                            >
                              {status === "approved"
                                ? "Approved"
                                : status === "rejected"
                                  ? "Rejected"
                                  : "Pending"}
                            </Text>
                          </View>
                        </View>
                      </View>

                      <View style={styles.pendingMetaRow}>
                        <Feather name="user" size={13} color="#475569" />
                        <Text style={styles.pendingMetaText} numberOfLines={1}>
                          Therapist: {prog.therapist?.fullName || "Therapist"}
                        </Text>
                      </View>
                      <View style={styles.pendingMetaRow}>
                        <Feather name="smile" size={13} color="#475569" />
                        <Text style={styles.pendingMetaText} numberOfLines={1}>
                          Child: {prog.child?.fullName || "Child"}
                        </Text>
                      </View>
                      {!!prog.createdByRole && (
                        <View style={styles.pendingMetaRow}>
                          <Feather name="tag" size={12} color="#64748B" />
                          <Text style={styles.pendingMetaSubText} numberOfLines={1}>
                            Created by {prog.createdByRole}
                            {prog.reviewer?.fullName && status !== "pending"
                              ? ` · Reviewed by ${prog.reviewer.fullName}`
                              : ""}
                          </Text>
                        </View>
                      )}

                      {status === "rejected" && !!prog.rejectionReason && (
                        <View style={styles.adminRejectionReasonBox}>
                          <View style={styles.adminRejectionReasonHeader}>
                            <Feather name="alert-circle" size={13} color="#BA1A1A" />
                            <Text style={styles.adminRejectionReasonLabel}>
                              Rejection Reason
                            </Text>
                          </View>
                          <Text style={styles.adminRejectionReasonText}>
                            {prog.rejectionReason}
                          </Text>
                        </View>
                      )}

                      {!!prog.description && (
                        <Text style={styles.pendingDesc}>{prog.description}</Text>
                      )}

                      <Text style={styles.pendingGoalsHeading}>
                        Goals ({goalsList.length})
                      </Text>
                      {goalsList.length === 0 ? (
                        <Text style={styles.pendingNoGoals}>No goals added yet.</Text>
                      ) : (
                        <View style={styles.pendingGoalsList}>
                          {goalsList.map((g, gi) => (
                            <View key={String(g._id || gi)} style={styles.pendingGoalItem}>
                              <View style={styles.pendingGoalDot} />
                              <Text style={styles.pendingGoalText}>{g.title}</Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {status === "pending" && (
                        <View style={styles.pendingActionRow}>
                          <TouchableOpacity
                            style={[styles.rejectBtn, isBusy && styles.disabledButton]}
                            disabled={Boolean(reviewActionId)}
                            onPress={() => {
                              setRejectTargetProgram(prog);
                              setRejectionReasonText("");
                            }}
                          >
                            <Feather name="x" size={15} color="#BA1A1A" />
                            <Text style={styles.rejectBtnText}>Reject</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={[styles.approveBtn, isBusy && styles.disabledButton]}
                            disabled={Boolean(reviewActionId)}
                            onPress={() => handleApprovePending(prog)}
                          >
                            {isBusy ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <Feather name="check" size={15} color="#FFFFFF" />
                                <Text style={styles.approveBtnText}>Approve</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      )}

                      {status === "rejected" && (
                        <View style={styles.pendingActionRow}>
                          <TouchableOpacity
                            style={[styles.approveBtn, isBusy && styles.disabledButton]}
                            disabled={Boolean(reviewActionId)}
                            onPress={() => handleApprovePending(prog)}
                          >
                            {isBusy ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <>
                                <Feather name="check" size={15} color="#FFFFFF" />
                                <Text style={styles.approveBtnText}>Approve Now</Text>
                              </>
                            )}
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })}

                {reviewHasMore && (
                  <TouchableOpacity
                    style={styles.reviewLoadMoreBtn}
                    disabled={loadingMoreReview}
                    onPress={handleLoadMoreReview}
                  >
                    {loadingMoreReview ? (
                      <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                      <Text style={styles.reviewLoadMoreText}>Load More</Text>
                    )}
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  horizontalOptions: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(10),
    paddingVertical: hp(4),
    paddingRight: 16,
  },
  sliderChip: {
    padding: wp(12),
    paddingHorizontal: wp(20),
    borderRadius: wp(28),
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: wp(10),
  },
  sliderChipSelected: {
    backgroundColor: "#E6FAF4",
    borderColor: "#00725E",
  },
  sliderTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    color: "#0F172A",
    lineHeight: 24,
  },
  sliderTitleSelected: {
    color: "#006B58",
    fontFamily: fonts.bold,
  },
  sliderSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
  },

  mainContainer: {
    flex: 1,
  },

  scrollArea: {
    flex: 1,
  },

  scrollContent: {
    paddingBottom: 30,
  },

  headerBanner: {
    backgroundColor: colors.primary,
    paddingHorizontal: wp(16),
    paddingVertical: hp(14),
    marginBottom: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },

  headerBannerLeft: {
    flex: 1,
    minWidth: 0,
  },

  bannerTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: colors.white,
  },

  bannerSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: colors.white,
    marginTop: 3,
  },

  pendingHeaderBtn: {
    position: "relative",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
    borderRadius: 20,
    paddingHorizontal: wp(12),
    paddingVertical: hp(8),
    flexShrink: 0,
  },

  pendingBtnContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  pendingHeaderBtnText: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },

  pendingRedDot: {
    position: "absolute",
    top: -3,
    right: -2,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: "#EF4444",
    borderWidth: 2,
    borderColor: colors.primary,
  },

  selectorSection: {
    marginHorizontal: 20,
    marginBottom: 16,
    padding: wp(15),
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },

  sectionHeaderTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: colors.blackFont,
    marginBottom: 12,
  },

  selectionHint: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginBottom: 10,
  },

  searchInputContainer: {
    backgroundColor: "#F7FAFD",
    borderRadius: wp(10),
    minHeight: hp(48),
    maxHeight: hp(48),
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: wp(12),
    gap: wp(8),
    marginBottom: 12,
  },

  searchInput: {
    flex: 1,
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#0F172A",
    paddingVertical: hp(8),
  },

  option: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: wp(12),
    borderRadius: wp(12),
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 8,
  },

  optionSelected: {
    borderColor: "#00725E",
    backgroundColor: "#E6FAF4",
  },

  optionInfo: {
    flex: 1,
    paddingRight: 8,
  },

  optionTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    color: "#0F172A",
  },

  optionTitleSelected: {
    color: "#006B58",
    fontFamily: fonts.bold,
  },

  optionSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 4,
  },

  loader: {
    marginVertical: 12,
  },

  loadMoreBtn: {
    padding: wp(12),
    alignItems: "center",
  },

  loadMoreText: {
    color: "#004E9F",
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
  },

  selectedInfoCard: {
    backgroundColor: "#FFFFFF",
    marginHorizontal: 20,
    marginBottom: 16,
    padding: wp(14),
    borderRadius: wp(16),
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },

  selectedInfoRow: {
    flexDirection: "row",
    gap: wp(12),
  },

  selectedInfoBox: {
    flex: 1,
  },

  selectedInfoLabel: {
    fontSize: fontSize(10),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginBottom: 3,
  },

  selectedInfoValue: {
    fontSize: fontSize(13),
    fontFamily: fonts.medium,
    color: "#0F172A",
  },

  searchCard: {
    backgroundColor: "#FFFFFF",
    marginHorizontal: 20,
    borderRadius: wp(22),
    padding: wp(18),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 22,
  },

  actionButtonsRow: {
    flexDirection: "row",
    gap: wp(12),
  },

  allLabelsBtn: {
    flex: 1,
    backgroundColor: "#F58B2A",
    height: hp(44),
    borderRadius: wp(32),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: wp(6),
  },

  allLabelsText: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
  },

  addProgramBtn: {
    flex: 1,
    backgroundColor: "#00725E",
    height: hp(44),
    borderRadius: wp(32),
    alignItems: "center",
    justifyContent: "center",
  },

  disabledButton: {
    opacity: 0.45,
  },

  addProgramText: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#8BF6D9",
  },

  allProgramTitle: {
    fontSize: fontSize(20),
    fontFamily: fonts.bold,
    color: "#1D1B16",
    paddingHorizontal: wp(20),
    marginBottom: 18,
  },

  emptyText: {
    textAlign: "center",
    color: "#64748B",
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    marginVertical: 12,
  },

  programList: {
    paddingHorizontal: wp(20),
    gap: wp(16),
  },

  programCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(24),
    padding: wp(20),
    borderWidth: 1,
    borderColor: "#94A2B6",
  },

  programHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: wp(10),
    marginBottom: 5,
  },

  cardTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: "#1D1B16",
    marginBottom: 4,
  },

  cardDescription: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#6B7280",
    lineHeight: 20,
    marginBottom: 7,
  },

  goalBox: {
    backgroundColor: "rgba(139,246,217,.2)",
    borderRadius: wp(10),
    paddingHorizontal: wp(14),
    paddingVertical: hp(10),
    minHeight: hp(44),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 10,
  },

  goalLeftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(10),
    flex: 1,
  },

  radioCircle: {
    width: 14,
    height: 14,
    borderRadius: wp(7),
    borderWidth: 1.5,
    borderColor: "#717781",
  },

  goalTitle: {
    flex: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.bold,
    color: "#006B58",
  },

  goalInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    marginBottom: 14,
  },

  goalTextInput: {
    flex: 1,
    height: hp(42),
    backgroundColor: "#F1F5F9",
    borderRadius: wp(8),
    paddingHorizontal: wp(12),
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#0F172A",
  },

  saveGoalBtn: {
    backgroundColor: "#006B58",
    height: hp(42),
    paddingHorizontal: wp(14),
    borderRadius: wp(8),
    justifyContent: "center",
  },

  saveGoalBtnText: {
    color: "#FFFFFF",
    fontFamily: fonts.bold,
    fontSize: fontSize(13),
  },

  addGoalBtn: {
    backgroundColor: "#006B58",
    height: hp(44),
    borderRadius: wp(8),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: wp(8),
  },

  addGoalBtnText: {
    fontSize: fontSize(15),
    fontFamily: fonts.medium,
    color: "#8BF6D9",
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: wp(20),
  },

  modalContent: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(16),
    elevation: 5,
  },

  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },

  modalTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },

  modalOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: hp(13),
    paddingHorizontal: wp(10),
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },

  modalOptionText: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#334155",
  },

  goalSuggestionWrapper: {
    marginBottom: 12,
  },

  addGoalBtnClose: {
    backgroundColor: "#0F4C81",
  },

  modalContentLarge: {
    width: "100%",
    maxHeight: "88%",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(16),
    elevation: 6,
  },

  modalSubtitle: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },

  selectedServiceBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: wp(12),
    padding: wp(12),
    marginBottom: 12,
  },

  selectedServiceLabel: {
    fontSize: fontSize(10.5),
    fontFamily: fonts.regular,
    color: "#64748B",
  },

  selectedServiceName: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: colors.primary,
    marginTop: 2,
  },

  changeSvcChip: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 16,
    paddingHorizontal: wp(10),
    paddingVertical: 5,
    flexShrink: 0,
  },

  changeSvcChipText: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  modalFieldLabel: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: "#334155",
    marginBottom: 6,
    marginTop: 4,
  },

  modalTextArea: {
    width: "100%",
    minHeight: hp(64),
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(12),
    paddingVertical: hp(8),
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#0F172A",
    textAlignVertical: "top",
    marginBottom: 12,
  },

  addedGoalsList: {
    gap: 6,
    marginBottom: 10,
  },

  addedGoalChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    backgroundColor: "#E6FAF4",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    paddingVertical: hp(8),
  },

  addedGoalChipText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12.5),
    fontFamily: fonts.medium,
    color: "#065F46",
  },

  modalSubmitBtn: {
    marginTop: 14,
    backgroundColor: "#00725E",
    height: hp(46),
    borderRadius: wp(12),
    alignItems: "center",
    justifyContent: "center",
  },

  modalSubmitBtnText: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
  },

  emptyPendingBox: {
    alignItems: "center",
    paddingVertical: hp(28),
  },

  emptyPendingTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.bold,
    color: "#0F172A",
    marginTop: 10,
  },

  pendingCard: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(14),
    padding: wp(12),
    marginBottom: 12,
  },

  pendingCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 6,
  },

  pendingProgName: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(14.5),
    fontFamily: fonts.bold,
    color: colors.primary,
  },

  resubmittedPill: {
    backgroundColor: "#FEF3C7",
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexShrink: 0,
  },

  resubmittedPillText: {
    fontSize: fontSize(10),
    fontFamily: fonts.semiBold,
    color: "#B45309",
  },

  pendingMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 3,
  },

  pendingMetaText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#334155",
  },

  pendingDesc: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 6,
    lineHeight: 17,
  },

  pendingGoalsHeading: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    marginTop: 8,
    marginBottom: 6,
  },

  pendingNoGoals: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    fontStyle: "italic",
  },

  pendingGoalsList: {
    gap: 5,
    marginBottom: 6,
  },

  pendingGoalItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  pendingGoalDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#00725E",
    marginTop: 5,
    flexShrink: 0,
  },

  pendingGoalText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#0F172A",
    lineHeight: 17,
  },

  pendingActionRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },

  rejectBtn: {
    flex: 1,
    height: hp(40),
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    backgroundColor: "#FEF2F2",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },

  rejectBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#BA1A1A",
  },

  approveBtn: {
    flex: 1,
    height: hp(40),
    borderRadius: 10,
    backgroundColor: "#059669",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },

  approveBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },

  rejectBox: {
    paddingTop: 4,
  },

  rejectTitle: {
    fontSize: fontSize(14.5),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },

  rejectSub: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 3,
    marginBottom: 10,
  },

  rejectActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },

  cancelRejectBtn: {
    flex: 1,
    height: hp(42),
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
  },

  cancelRejectBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },

  confirmRejectBtn: {
    flex: 1.4,
    height: hp(42),
    borderRadius: 10,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
  },

  confirmRejectBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },

  reviewTabsRow: {
    flexDirection: "row",
    backgroundColor: "#E2E8F0",
    borderRadius: wp(10),
    padding: 3,
    gap: 4,
    marginBottom: 10,
  },

  reviewTabBtn: {
    flex: 1,
    minWidth: 0,
    position: "relative",
    paddingVertical: hp(8),
    paddingHorizontal: wp(4),
    borderRadius: wp(8),
    alignItems: "center",
    justifyContent: "center",
  },

  reviewTabBtnActive: {
    backgroundColor: "#FFFFFF",
    elevation: 1,
  },

  reviewTabText: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: "#475569",
  },

  reviewTabTextActive: {
    color: colors.primary,
  },

  reviewTabDot: {
    position: "absolute",
    top: 4,
    right: 5,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#EF4444",
  },

  reviewSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    height: hp(40),
    gap: 8,
    marginBottom: 10,
  },

  reviewSearchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12.5),
    fontFamily: fonts.regular,
    color: "#0F172A",
    paddingVertical: 0,
  },

  pillGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    flexShrink: 0,
  },

  reviewStatusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },

  reviewStatusPending: {
    backgroundColor: "#FEF3C7",
  },

  reviewStatusApproved: {
    backgroundColor: "#DCFCE7",
  },

  reviewStatusRejected: {
    backgroundColor: "#FEE2E2",
  },

  reviewStatusPillText: {
    fontSize: fontSize(10),
    fontFamily: fonts.bold,
  },

  reviewStatusPendingText: {
    color: "#B45309",
  },

  reviewStatusApprovedText: {
    color: "#15803D",
  },

  reviewStatusRejectedText: {
    color: "#B91C1C",
  },

  pendingMetaSubText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
  },

  adminRejectionReasonBox: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 10,
    padding: 9,
    marginTop: 6,
    marginBottom: 4,
  },

  adminRejectionReasonHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 3,
  },

  adminRejectionReasonLabel: {
    fontSize: fontSize(11),
    fontFamily: fonts.bold,
    color: "#BA1A1A",
  },

  adminRejectionReasonText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#7F1D1D",
    lineHeight: 16,
  },

  reviewLoadMoreBtn: {
    paddingVertical: hp(11),
    borderRadius: 10,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    marginBottom: 8,
  },

  reviewLoadMoreText: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  loginTherapistBtn: {
    backgroundColor: "#004E9F",
    minHeight: hp(48),
    borderRadius: wp(12),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: wp(14),
    paddingVertical: hp(10),
    gap: wp(10),
    marginTop: hp(14),
  },

  loginTherapistText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
    flexShrink: 1,
    textAlign: "center",
  },
});
