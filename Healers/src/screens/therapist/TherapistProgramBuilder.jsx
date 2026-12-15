import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  AddPrograms,
  deleteProgramApi,
  getMyTherapistProgramsApi,
  getProgramServicesApi,
  resubmitTherapistProgramApi,
  therapistUsers,
} from "../../api/therapist/api";
import GoalSuggestionInput from "../../components/GoalSuggestionInput";
import { AuthContext } from "../../context/AuthContext";
import { colors, commonStyles, fonts } from "../../styles/theme";
import { fontSize, hp, wp } from "../../utils/responsive";

const STATUS_TABS = [
  { key: "approved", label: "Approved" },
  { key: "pending", label: "Pending" },
  { key: "rejected", label: "Rejected" },
];

export default function TherapistProgramBuilderScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useContext(AuthContext);
  const therapistId = user?._id || user?.id || "";

  const [children, setChildren] = useState([]);
  const [services, setServices] = useState([]);
  const [selectedChildId, setSelectedChildId] = useState("all");
  const [childSearch, setChildSearch] = useState("");
  const [activeTab, setActiveTab] = useState("approved");
  const [programs, setPrograms] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [counts, setCounts] = useState({
    all: 0,
    approved: 0,
    pending: 0,
    rejected: 0,
  });

  const [loadingChildren, setLoadingChildren] = useState(true);
  const [loadingPrograms, setLoadingPrograms] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const programsReqRef = useRef(0);

  // Create / Edit Modal State
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProgram, setEditingProgram] = useState(null);
  const [modalChildId, setModalChildId] = useState("");
  const [modalService, setModalService] = useState(null);
  const [modalDescription, setModalDescription] = useState("");
  const [modalGoals, setModalGoals] = useState([]);
  const [goalDraft, setGoalDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const loadChildrenAndServices = useCallback(async () => {
    setLoadingChildren(true);
    try {
      const [childrenRes, servicesRes] = await Promise.all([
        therapistUsers({ filter: therapistId }),
        getProgramServicesApi(),
      ]);
      const childList = Array.isArray(childrenRes?.data) ? childrenRes.data : [];
      const svcList = Array.isArray(servicesRes?.data)
        ? servicesRes.data.filter((s) => s.isActive !== false)
        : [];
      setChildren(childList);
      setServices(svcList);
    } catch (err) {
      console.error("TherapistProgramBuilder load init:", err?.response?.data || err.message);
    } finally {
      setLoadingChildren(false);
    }
  }, [therapistId]);

  const loadPrograms = useCallback(
    async ({ pageNum = 1, append = false, silent = false } = {}) => {
      const reqId = ++programsReqRef.current;
      if (append) {
        setLoadingMore(true);
      } else if (!silent) {
        setLoadingPrograms(true);
      }
      try {
        const params = {
          status: activeTab,
          page: pageNum,
          limit: 10,
          ...(selectedChildId !== "all" ? { childId: selectedChildId } : {}),
        };
        const res = await getMyTherapistProgramsApi(params);
        if (reqId !== programsReqRef.current) return;
        if (res?.success) {
          const incoming = Array.isArray(res.data) ? res.data : [];
          setPrograms((prev) => {
            if (!append) return incoming;
            const seen = new Set(prev.map((x) => String(x._id)));
            return [...prev, ...incoming.filter((x) => !seen.has(String(x._id)))];
          });
          setPage(Number(res?.pagination?.page || pageNum));
          setHasMore(Boolean(res?.pagination?.hasMore));
          if (res.counts) setCounts(res.counts);
        } else if (!append) {
          setPrograms([]);
          setHasMore(false);
        }
      } catch (err) {
        if (reqId === programsReqRef.current) {
          console.error("loadPrograms error:", err?.response?.data || err.message);
          if (!append) {
            setPrograms([]);
            setHasMore(false);
          }
        }
      } finally {
        if (reqId === programsReqRef.current) {
          setLoadingPrograms(false);
          setLoadingMore(false);
        }
      }
    },
    [activeTab, selectedChildId]
  );

  useEffect(() => {
    loadChildrenAndServices();
  }, [loadChildrenAndServices]);

  useEffect(() => {
    setPage(1);
    setHasMore(false);
    loadPrograms({ pageNum: 1, append: false });
  }, [loadPrograms]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        loadChildrenAndServices(),
        loadPrograms({ pageNum: 1, append: false, silent: true }),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleLoadMorePrograms = () => {
    if (loadingPrograms || loadingMore || !hasMore) return;
    loadPrograms({ pageNum: page + 1, append: true });
  };

  const filteredChildren = useMemo(() => {
    const q = childSearch.trim().toLowerCase();
    if (!q) return children;
    return children.filter((c) =>
      String(c.fullName || "").toLowerCase().includes(q)
    );
  }, [children, childSearch]);

  const openCreateModal = () => {
    if (children.length === 0) {
      Alert.alert("No Assigned Children", "You currently have no assigned children to create a program for.");
      return;
    }
    const defaultCid =
      selectedChildId !== "all"
        ? selectedChildId
        : String(children[0]?._id || children[0]?.id || "");
    setEditingProgram(null);
    setModalChildId(defaultCid);
    setModalService(null);
    setModalDescription("");
    setModalGoals([]);
    setGoalDraft("");
    setModalVisible(true);
  };

  const openEditModal = (program) => {
    const matchedSvc =
      services.find(
        (s) =>
          (program.serviceId && String(s._id) === String(program.serviceId)) ||
          String(s.label || "").toLowerCase() === String(program.programName || "").toLowerCase()
      ) || {
        _id: program.serviceId || "",
        label: program.programName || "Program",
      };

    setEditingProgram(program);
    setModalChildId(String(program.child?._id || program.userId?._id || program.userId || ""));
    setModalService(matchedSvc);
    setModalDescription(program.description || "");
    setModalGoals(
      (program.programGoals || [])
        .map((g) => String(g?.title || "").trim())
        .filter(Boolean)
    );
    setGoalDraft("");
    setModalVisible(true);
  };

  const closeModal = () => {
    setModalVisible(false);
    setEditingProgram(null);
    setModalService(null);
    setModalDescription("");
    setModalGoals([]);
    setGoalDraft("");
  };

  const handleAddGoalToDraft = (rawTitle) => {
    const clean = String(rawTitle || "").trim();
    if (!clean) return;
    if (modalGoals.some((g) => g.trim().toLowerCase() === clean.toLowerCase())) {
      setGoalDraft("");
      return;
    }
    setModalGoals((prev) => [...prev, clean]);
    setGoalDraft("");
  };

  const handleRemoveDraftGoal = (index) => {
    setModalGoals((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitModal = async () => {
    if (saving) return;

    const finalGoals = [...modalGoals];
    const pendingText = goalDraft.trim();
    if (
      pendingText &&
      !finalGoals.some((g) => g.trim().toLowerCase() === pendingText.toLowerCase())
    ) {
      finalGoals.push(pendingText);
    }

    if (!editingProgram) {
      if (!modalChildId) {
        Alert.alert("Select Child", "Please select an assigned child.");
        return;
      }
      if (!modalService) {
        Alert.alert("Select Service", "Please select a therapy service.");
        return;
      }
    }

    if (finalGoals.length === 0) {
      Alert.alert("Add Goals", "Please add at least one goal before submitting for admin approval.");
      return;
    }

    setSaving(true);
    try {
      if (editingProgram) {
        const res = await resubmitTherapistProgramApi(editingProgram._id, {
          description: modalDescription.trim(),
          goals: finalGoals,
        });
        if (res?.success) {
          closeModal();
          setActiveTab("pending");
          await loadPrograms();
          Alert.alert(
            "Submitted for Approval",
            res?.message || "Your updated program has been sent to Admin for approval."
          );
        } else {
          Alert.alert("Error", res?.message || "Could not resubmit program.");
        }
      } else {
        const res = await AddPrograms({
          therapistId,
          childId: modalChildId,
          serviceId: modalService._id || modalService.id || null,
          programName: modalService.label || modalService.title || "Untitled Program",
          description: modalDescription.trim(),
          goals: finalGoals,
        });
        if (res?.success) {
          closeModal();
          setActiveTab("pending");
          await loadPrograms();
          Alert.alert(
            "Request Sent",
            "Your program has been submitted to Admin for approval."
          );
        } else {
          Alert.alert("Error", res?.message || "Could not create program.");
        }
      }
    } catch (error) {
      Alert.alert("Error", error?.response?.data?.message || "Failed to save program.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRequest = (program) => {
    Alert.alert(
      "Delete Program Request",
      `Delete "${program.programName}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const res = await deleteProgramApi(program._id);
              if (res?.success) {
                await loadPrograms();
              } else {
                Alert.alert("Error", res?.message || "Could not delete program.");
              }
            } catch (err) {
              Alert.alert("Error", err?.response?.data?.message || "Could not delete program.");
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, commonStyles.container]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 28 + insets.bottom },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {/* Header Banner */}
        <View style={styles.headerBanner}>
          <View style={styles.headerLeft}>
            <Text style={styles.bannerTitle} numberOfLines={1}>
              Program Builder
            </Text>
            <Text style={styles.bannerSubtitle} numberOfLines={2}>
              Build programs for your assigned children &amp; submit to Admin
            </Text>
          </View>

          <TouchableOpacity
            style={styles.newProgramHeaderBtn}
            activeOpacity={0.85}
            onPress={openCreateModal}
          >
            <Feather name="plus" size={fontSize(15)} color="#003C78" />
            <Text style={styles.newProgramHeaderBtnText} numberOfLines={1}>
              New
            </Text>
          </TouchableOpacity>
        </View>

        {/* Assigned Children Filter */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Assigned Children</Text>

          <View style={styles.searchBox}>
            <Feather name="search" size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Search assigned child..."
              placeholderTextColor="#94A3B8"
              value={childSearch}
              onChangeText={setChildSearch}
            />
          </View>

          {loadingChildren ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 10 }} />
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsRow}
            >
              <TouchableOpacity
                style={[
                  styles.childChip,
                  selectedChildId === "all" && styles.childChipActive,
                ]}
                onPress={() => setSelectedChildId("all")}
              >
                <Text
                  style={[
                    styles.childChipText,
                    selectedChildId === "all" && styles.childChipTextActive,
                  ]}
                >
                  All Children ({children.length})
                </Text>
              </TouchableOpacity>

              {filteredChildren.map((child) => {
                const cid = String(child._id || child.id);
                const active = selectedChildId === cid;
                return (
                  <TouchableOpacity
                    key={cid}
                    style={[styles.childChip, active && styles.childChipActive]}
                    onPress={() => setSelectedChildId(cid)}
                  >
                    <Text
                      style={[
                        styles.childChipText,
                        active && styles.childChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {child.fullName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>

        {/* Status Tabs */}
        <View style={styles.tabsRow}>
          {STATUS_TABS.map((tab) => {
            const active = activeTab === tab.key;
            const count = Number(counts[tab.key] || 0);
            const showRedDot = tab.key === "rejected" && count > 0;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabBtn, active && styles.tabBtnActive]}
                activeOpacity={0.8}
                onPress={() => setActiveTab(tab.key)}
              >
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                  numberOfLines={1}
                >
                  {tab.label} ({count})
                </Text>
                {showRedDot && <View style={styles.tabRedDot} />}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Program List */}
        <View style={styles.listWrap}>
          {loadingPrograms ? (
            <ActivityIndicator
              color={colors.primary}
              style={{ marginVertical: 28 }}
            />
          ) : programs.length === 0 ? (
            <View style={styles.emptyCard}>
              <MaterialCommunityIcons
                name="view-grid-plus-outline"
                size={34}
                color="#0EA5E9"
              />
              <Text style={styles.emptyTitle}>
                No {activeTab} programs
              </Text>
              <Text style={styles.emptySub}>
                {activeTab === "approved"
                  ? "Approved programs for your assigned children will appear here."
                  : activeTab === "pending"
                    ? "Tap '+ New' above to build a program and send it for Admin approval."
                    : "No rejected programs requiring revision."}
              </Text>
            </View>
          ) : (
            programs.map((program) => {
              const pid = String(program._id);
              const status = program.approvalStatus || "approved";
              const goals = program.programGoals || [];
              const canEdit = status === "pending" || status === "rejected";

              return (
                <View key={pid} style={styles.programCard}>
                  <View style={styles.programCardTop}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.programTitle} numberOfLines={2}>
                        {program.programName}
                      </Text>
                      <Text style={styles.programChildName} numberOfLines={1}>
                        Child: {program.child?.fullName || "Assigned Child"}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.statusBadge,
                        status === "approved"
                          ? styles.statusApproved
                          : status === "pending"
                            ? styles.statusPending
                            : styles.statusRejected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusBadgeText,
                          status === "approved"
                            ? styles.statusApprovedText
                            : status === "pending"
                              ? styles.statusPendingText
                              : styles.statusRejectedText,
                        ]}
                      >
                        {status === "approved"
                          ? "Approved"
                          : status === "pending"
                            ? "Pending"
                            : "Rejected"}
                      </Text>
                    </View>
                  </View>

                  {status === "rejected" && !!program.rejectionReason && (
                    <View style={styles.rejectionBox}>
                      <View style={styles.rejectionHeader}>
                        <Feather name="alert-circle" size={14} color="#BA1A1A" />
                        <Text style={styles.rejectionLabel}>
                          Admin Rejection Reason
                        </Text>
                      </View>
                      <Text style={styles.rejectionText}>
                        {program.rejectionReason}
                      </Text>
                    </View>
                  )}

                  {!!program.description && (
                    <Text style={styles.programDesc}>{program.description}</Text>
                  )}

                  <Text style={styles.goalsSectionHeading}>
                    Goals ({goals.length})
                  </Text>

                  {goals.length === 0 ? (
                    <Text style={styles.noGoalsText}>No goals added yet.</Text>
                  ) : (
                    <View style={styles.goalsList}>
                      {goals.map((g, gi) => (
                        <View key={String(g._id || gi)} style={styles.goalRow}>
                          <View style={styles.goalDot} />
                          <Text style={styles.goalText}>{g.title}</Text>
                        </View>
                      ))}
                    </View>
                  )}

                  {canEdit && (
                    <View style={styles.cardFooterActions}>
                      <TouchableOpacity
                        style={styles.deleteOutlineBtn}
                        onPress={() => handleDeleteRequest(program)}
                      >
                        <Feather name="trash-2" size={15} color="#BA1A1A" />
                        <Text style={styles.deleteOutlineText}>Delete</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={styles.resubmitBtn}
                        onPress={() => openEditModal(program)}
                      >
                        <Feather name="edit-3" size={15} color="#FFFFFF" />
                        <Text style={styles.resubmitBtnText} numberOfLines={1}>
                          {status === "rejected"
                            ? "Correct & Resubmit"
                            : "Edit & Resubmit"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })
          )}

          {!loadingPrograms && hasMore && (
            <TouchableOpacity
              style={styles.loadMoreBtn}
              disabled={loadingMore}
              onPress={handleLoadMorePrograms}
            >
              {loadingMore ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={styles.loadMoreBtnText}>Load More Programs</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      {/* Create / Edit & Resubmit Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "padding"}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {editingProgram
                    ? editingProgram.approvalStatus === "rejected"
                      ? "Correct & Resubmit Program"
                      : "Edit Pending Program"
                    : "Create New Program"}
                </Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  Changes will be sent to Admin for approval
                </Text>
              </View>
              <TouchableOpacity onPress={closeModal}>
                <Feather name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ maxHeight: hp(520) }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {editingProgram?.approvalStatus === "rejected" &&
                !!editingProgram?.rejectionReason && (
                  <View style={styles.rejectionBox}>
                    <View style={styles.rejectionHeader}>
                      <Feather name="alert-circle" size={14} color="#BA1A1A" />
                      <Text style={styles.rejectionLabel}>Admin Feedback</Text>
                    </View>
                    <Text style={styles.rejectionText}>
                      {editingProgram.rejectionReason}
                    </Text>
                  </View>
                )}

              {!editingProgram ? (
                <>
                  <Text style={styles.fieldLabel}>Select Assigned Child *</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.modalChipsRow}
                  >
                    {children.map((c) => {
                      const cid = String(c._id || c.id);
                      const active = modalChildId === cid;
                      return (
                        <TouchableOpacity
                          key={cid}
                          style={[
                            styles.modalPickChip,
                            active && styles.modalPickChipActive,
                          ]}
                          onPress={() => setModalChildId(cid)}
                        >
                          <Text
                            style={[
                              styles.modalPickChipText,
                              active && styles.modalPickChipTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {c.fullName}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <Text style={styles.fieldLabel}>Select Therapy / Service *</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.modalChipsRow}
                  >
                    {services.map((svc) => {
                      const sid = String(svc._id || svc.id);
                      const active =
                        modalService &&
                        String(modalService._id || modalService.id) === sid;
                      return (
                        <TouchableOpacity
                          key={sid}
                          style={[
                            styles.modalPickChip,
                            active && styles.modalPickChipActive,
                          ]}
                          onPress={() => {
                            setModalService(svc);
                            setGoalDraft("");
                          }}
                        >
                          <Text
                            style={[
                              styles.modalPickChipText,
                              active && styles.modalPickChipTextActive,
                            ]}
                            numberOfLines={1}
                          >
                            {svc.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </>
              ) : (
                <View style={styles.editSummaryBox}>
                  <Text style={styles.editSummaryLine} numberOfLines={1}>
                    Service: {editingProgram.programName}
                  </Text>
                  <Text style={styles.editSummarySub} numberOfLines={1}>
                    Child: {editingProgram.child?.fullName || "Assigned Child"}
                  </Text>
                </View>
              )}

              <Text style={styles.fieldLabel}>Description (Optional)</Text>
              <TextInput
                style={styles.textArea}
                placeholder="Describe focus areas, behavior, engagement..."
                placeholderTextColor="#94A3B8"
                multiline
                value={modalDescription}
                onChangeText={setModalDescription}
              />

              <Text style={styles.fieldLabel}>
                Goals ({modalGoals.length} added) *
              </Text>

              {modalGoals.length > 0 && (
                <View style={styles.draftGoalsList}>
                  {modalGoals.map((goalTitle, idx) => (
                    <View key={`${goalTitle}-${idx}`} style={styles.draftGoalChip}>
                      <Text style={styles.draftGoalText}>
                        {idx + 1}. {goalTitle}
                      </Text>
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

              {modalService ? (
                <GoalSuggestionInput
                  serviceName={modalService.label || modalService.title || ""}
                  serviceId={modalService._id || modalService.id || ""}
                  value={goalDraft}
                  onChangeText={setGoalDraft}
                  onAddGoal={handleAddGoalToDraft}
                  existingGoals={modalGoals}
                  saving={saving}
                  placeholder="Type a goal or tap a suggestion..."
                  addButtonLabel="Add"
                  theme="light"
                />
              ) : (
                <View style={styles.selectServiceHintBox}>
                  <Feather name="info" size={15} color="#0369A1" />
                  <Text style={styles.selectServiceHintText}>
                    Select a therapy service above to view related goal suggestions or add custom goals.
                  </Text>
                </View>
              )}

              <TouchableOpacity
                style={[styles.submitBtn, saving && styles.disabledBtn]}
                disabled={saving}
                onPress={handleSubmitModal}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Feather name="send" size={15} color="#FFFFFF" />
                    <Text style={styles.submitBtnText}>
                      {editingProgram
                        ? "Resubmit for Admin Approval"
                        : "Submit for Admin Approval"}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  headerBanner: {
    backgroundColor: colors.primary,
    paddingHorizontal: wp(16),
    paddingVertical: hp(14),
    marginBottom: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
  },
  bannerTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
  },
  bannerSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#E2E8F0",
    marginTop: 2,
  },
  newProgramHeaderBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#8BF6D9",
    paddingHorizontal: wp(12),
    paddingVertical: hp(8),
    borderRadius: 20,
    flexShrink: 0,
  },
  newProgramHeaderBtnText: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.bold,
    color: "#003C78",
  },
  sectionCard: {
    marginHorizontal: wp(16),
    marginBottom: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: wp(14),
    padding: wp(14),
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  sectionTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#0F172A",
    marginBottom: 8,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    height: hp(42),
    gap: 8,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#0F172A",
  },
  chipsRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  childChip: {
    paddingHorizontal: wp(12),
    paddingVertical: hp(7),
    borderRadius: 20,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  childChipActive: {
    backgroundColor: "#E6FAF4",
    borderColor: "#00725E",
  },
  childChipText: {
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#334155",
  },
  childChipTextActive: {
    color: "#006B58",
    fontFamily: fonts.bold,
  },
  tabsRow: {
    flexDirection: "row",
    marginHorizontal: wp(16),
    marginBottom: 14,
    backgroundColor: "#E2E8F0",
    borderRadius: wp(12),
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    minWidth: 0,
    position: "relative",
    paddingVertical: hp(9),
    paddingHorizontal: wp(6),
    borderRadius: wp(9),
    alignItems: "center",
    justifyContent: "center",
  },
  tabBtnActive: {
    backgroundColor: "#FFFFFF",
    elevation: 1,
  },
  tabText: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.semiBold,
    color: "#475569",
  },
  tabTextActive: {
    color: colors.primary,
  },
  tabRedDot: {
    position: "absolute",
    top: 4,
    right: 6,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#EF4444",
  },
  listWrap: {
    paddingHorizontal: wp(16),
    gap: 12,
  },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(14),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingVertical: hp(32),
    paddingHorizontal: wp(18),
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: fontSize(14.5),
    fontFamily: fonts.bold,
    color: "#334155",
    marginTop: 10,
    textTransform: "capitalize",
  },
  emptySub: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    textAlign: "center",
    marginTop: 4,
    lineHeight: 17,
  },
  programCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(14),
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  programCardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  programTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  programChildName: {
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#475569",
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: wp(9),
    paddingVertical: 3,
    borderRadius: 12,
    flexShrink: 0,
  },
  statusApproved: {
    backgroundColor: "#DCFCE7",
  },
  statusPending: {
    backgroundColor: "#FEF3C7",
  },
  statusRejected: {
    backgroundColor: "#FEE2E2",
  },
  statusBadgeText: {
    fontSize: fontSize(10.5),
    fontFamily: fonts.bold,
  },
  statusApprovedText: {
    color: "#15803D",
  },
  statusPendingText: {
    color: "#B45309",
  },
  statusRejectedText: {
    color: "#B91C1C",
  },
  rejectionBox: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: wp(10),
    padding: wp(10),
    marginBottom: 10,
  },
  rejectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  rejectionLabel: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.bold,
    color: "#BA1A1A",
  },
  rejectionText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#7F1D1D",
    lineHeight: 17,
  },
  programDesc: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginBottom: 8,
    lineHeight: 17,
  },
  goalsSectionHeading: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#334155",
    marginBottom: 6,
  },
  noGoalsText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    fontStyle: "italic",
  },
  goalsList: {
    gap: 6,
  },
  goalRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "rgba(139,246,217,0.18)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  goalDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#00725E",
    marginTop: 5,
    flexShrink: 0,
  },
  goalText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#006B58",
    lineHeight: 17,
  },
  cardFooterActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
  },
  deleteOutlineBtn: {
    flex: 0.75,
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
  deleteOutlineText: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: "#BA1A1A",
  },
  resubmitBtn: {
    flex: 1.4,
    height: hp(40),
    borderRadius: 10,
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 10,
  },
  resubmitBtnText: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.48)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: wp(14),
  },
  modalCard: {
    width: "100%",
    maxHeight: "90%",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(16),
    elevation: 6,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: fontSize(15.5),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  modalSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  fieldLabel: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: "#334155",
    marginTop: 6,
    marginBottom: 6,
  },
  modalChipsRow: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 6,
  },
  modalPickChip: {
    paddingHorizontal: wp(12),
    paddingVertical: hp(8),
    borderRadius: 18,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  modalPickChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modalPickChipText: {
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#334155",
  },
  modalPickChipTextActive: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
  },
  editSummaryBox: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    borderRadius: wp(10),
    padding: wp(10),
    marginBottom: 8,
  },
  editSummaryLine: {
    fontSize: fontSize(13.5),
    fontFamily: fonts.bold,
    color: colors.primary,
  },
  editSummarySub: {
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#475569",
    marginTop: 2,
  },
  textArea: {
    width: "100%",
    minHeight: hp(62),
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
    marginBottom: 8,
  },
  draftGoalsList: {
    gap: 6,
    marginBottom: 10,
  },
  draftGoalChip: {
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
  draftGoalText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12.5),
    fontFamily: fonts.medium,
    color: "#065F46",
  },
  selectServiceHintBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F0F9FF",
    borderWidth: 1,
    borderColor: "#BAE6FD",
    borderRadius: wp(10),
    padding: wp(10),
  },
  selectServiceHintText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#0369A1",
    lineHeight: 17,
  },
  submitBtn: {
    marginTop: 14,
    height: hp(46),
    borderRadius: wp(12),
    backgroundColor: "#00725E",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  submitBtnText: {
    fontSize: fontSize(13.5),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
  },
  disabledBtn: {
    opacity: 0.55,
  },
  loadMoreBtn: {
    marginTop: 6,
    paddingVertical: hp(12),
    borderRadius: wp(12),
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    alignItems: "center",
    justifyContent: "center",
  },
  loadMoreBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },
});
