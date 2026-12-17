import React, {
  useCallback,
  useContext,
  useEffect,
  useState,
  useMemo,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  Platform,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import DateTimePicker from '@react-native-community/datetimepicker';
import Feather from '@expo/vector-icons/Feather';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFocusEffect } from '@react-navigation/native';

import {
  addTherapistFeedbackReply,
  feedbackManagement,
  getFeedbackReplies,
  therapistUsers,
  updateFeedbackVisibility,
} from '../../api/therapist/api';
import { AuthContext } from '../../context/AuthContext';
import {
  colors,
  commonStyles,
  fonts,
} from '../../styles/theme';
import { formatTo12Hour } from '../../utils/hoursformat';
import {
  fontSize,
  hp,
  wp,
} from '../../utils/responsive';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';

const ALL_CHILDREN_ID = "all";

const DATE_FILTERS = [
  { key: "all", label: "All", icon: "layers" },
  { key: "today", label: "Today", icon: "sun" },
  { key: "yesterday", label: "Yesterday", icon: "rewind" },
  { key: "this_week", label: "This Week", icon: "calendar" },
  { key: "custom", label: "Custom", icon: "sliders" },
];

const FEEDBACK_STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "done", label: "Done" },
];

const pad2 = (n) => String(n).padStart(2, "0");
const toDateKey = (d) =>
  `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fromDateKey = (k) => {
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return new Date();
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const formatDisplayDate = (k) => {
  if (!k || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return "Select Date";
  const [y, m, d] = k.split("-");
  return `${d}-${m}-${y}`;
};

export default function FeedbackManagementScreen({ navigation }) {
  const { user } = useContext(AuthContext);
  const insets = useSafeAreaInsets();

  const [dateFilter, setDateFilter] = useState("all"); // "all" | "today" | "yesterday" | "this_week" | "custom"
  const [statusFilter, setStatusFilter] = useState("all"); // "all" | "pending" | "done"
  const [customFromDate, setCustomFromDate] = useState(toDateKey(new Date()));
  const [customToDate, setCustomToDate] = useState(toDateKey(new Date()));
  const [activeDatePicker, setActiveDatePicker] = useState(null); // "from" | "to" | null

  const [childDropdownVisible, setChildDropdownVisible] = useState(false);
  const [replyModalVisible, setReplyModalVisible] = useState(false);
  const [children, setChildren] = useState([]);
  const [feedbackData, setFeedbackData] = useState([]);
  const [loadingFeedback, setLoadingFeedback] = useState(false);
  const [selectedChildId, setSelectedChildId] = useState(ALL_CHILDREN_ID);
  const [selectedFeedback, setSelectedFeedback] = useState(null);
  const [sendingReply, setSendingReply] = useState(false);
  const [stats, setStats] = useState({ totalChildren: 0, totalSessions: 0, totalFeedbackDone: 0 });
  const [loadingReplies, setLoadingReplies] = useState(false);
  const [replies, setReplies] = useState([]);
  const [replyText, setReplyText] = useState("");
  const [childSearch, setChildSearch] = useState("");

  const isAllChildren = selectedChildId === ALL_CHILDREN_ID;

  useEffect(() => {
    fetchChildren();
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (children.length === 0) {
        fetchChildren();
      }
    }, [children.length]),
  );

  const handleViewFeedback = async (view) => {
    try {
      const feedbackId = view?.feedbackDetails?.id;

      if (!feedbackId) {
        Alert.alert(
          "Error",
          "Feedback ID not found.",
        );
        return;
      }

      setSelectedFeedback(view);
      setReplyModalVisible(true);
      setLoadingReplies(true);
      setReplies([]);
      setReplyText("");

      const res = await getFeedbackReplies(
        feedbackId,
      );

      if (res?.success) {
        const feedback = res?.data || null;

        setReplies(
          res?.replies
            || feedback?.replies
            || [],
        );

        setSelectedFeedback({
          ...view,

          feedbackDetails: {
            ...view.feedbackDetails,

            id: feedback?._id
              || view.feedbackDetails?.id,

            notes: feedback?.notes
              || view.feedbackDetails?.notes
              || "",

            rating: feedback?.rating
              ?? view.feedbackDetails?.rating,

            mood: feedback?.mood
              || view.feedbackDetails?.mood
              || "",

            category: feedback?.category
              || view.feedbackDetails?.category
              || view.category,

            therapist: feedback?.therapistId
              || null,

            child: feedback?.childId
              || null,

            createdAt: feedback?.createdAt
              || null,

            replies: res?.replies
              || feedback?.replies
              || [],
          },
        });
      }
    } catch (error) {
      console.log(
        "getFeedbackReplies error:",
        error?.response?.data
          || error?.message,
      );

      Alert.alert(
        "Error",
        error?.response?.data?.message
          || "Failed to load replies.",
      );
    } finally {
      setLoadingReplies(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (selectedChildId) {
        if (dateFilter === "custom" && (!customFromDate || !customToDate)) return;
        fetchFeedbackData();
      }
    }, [selectedChildId, dateFilter, customFromDate, customToDate]),
  );

  const fetchChildren = async () => {
    try {
      const ID = user?.id || user?._id;
      const responseData = await therapistUsers({ filter: ID });
      const fetchedUsers = responseData?.data || [];
      setChildren(fetchedUsers);
    } catch (error) {
      console.error("Error fetching children:", error);
    }
  };

  const fetchFeedbackData = async () => {
    try {
      setLoadingFeedback(true);
      const ID = user?.id || user?._id;

      const response = await feedbackManagement(ID, selectedChildId, {
        dateFilter,
        fromDate: customFromDate,
        toDate: customToDate,
      });

      if (!response?.success) {
        setFeedbackData([]);
        setStats({ totalChildren: 0, totalSessions: 0, totalFeedbackDone: 0 });
        return;
      }

      const { data, stats: responseStats } = response;
      setStats({
        totalChildren: responseStats?.totalChildren || 0,
        totalSessions: responseStats?.totalSessions || 0,
        totalFeedbackDone: responseStats?.totalFeedbackDone || 0,
      });
      setFeedbackData(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Error fetching feedback data:", error);
      setFeedbackData([]);
    } finally {
      setLoadingFeedback(false);
    }
  };

  const handleCustomDatePick = (event, pickedDate) => {
    if (Platform.OS === "android") setActiveDatePicker(null);
    if (!pickedDate) return;
    const key = toDateKey(pickedDate);
    if (activeDatePicker === "from") {
      setCustomFromDate(key);
      if (customToDate && key > customToDate) {
        setCustomToDate(key);
      }
    } else if (activeDatePicker === "to") {
      setCustomToDate(key);
      if (customFromDate && key < customFromDate) {
        setCustomFromDate(key);
      }
    }
  };

  const handleSendReply = async () => {
    const message = replyText.trim();

    if (!message) {
      Alert.alert(
        "Required",
        "Please enter a reply.",
      );
      return;
    }

    const feedbackId = selectedFeedback?.feedbackDetails?.id;

    if (!feedbackId) {
      Alert.alert(
        "Error",
        "Feedback ID not found.",
      );
      return;
    }

    try {
      setSendingReply(true);

      const response = await addTherapistFeedbackReply(
        feedbackId,
        message,
      );

      if (!response?.success) {
        Alert.alert(
          "Error",
          response?.message
            || "Failed to add reply.",
        );
        return;
      }

      setReplyText("");

      const repliesResponse = await getFeedbackReplies(feedbackId);

      const updatedReplies = repliesResponse?.replies
        || repliesResponse?.data?.replies
        || response?.replies
        || response?.data?.replies
        || [];

      setReplies(updatedReplies);

      setSelectedFeedback((previous) => {
        if (!previous) {
          return previous;
        }

        return {
          ...previous,
          feedbackDetails: {
            ...previous.feedbackDetails,
            replies: updatedReplies,
          },
        };
      });

      setFeedbackData((previous) =>
        previous.map((child) => ({
          ...child,

          sessions: (child.sessions || []).map(
            (session) => {
              const sessionFeedbackId = session?.feedbackDetails?.id;

              if (
                String(sessionFeedbackId)
                  !== String(feedbackId)
              ) {
                return session;
              }

              return {
                ...session,

                feedbackDetails: {
                  ...session.feedbackDetails,
                  replies: updatedReplies,
                },
              };
            },
          ),
        }))
      );
    } catch (error) {
      console.log(
        "handleSendReply error:",
        error?.response?.data
          || error?.message,
      );

      Alert.alert(
        "Error",
        error?.response?.data?.message
          || "Failed to add reply.",
      );
    } finally {
      setSendingReply(false);
    }
  };
  const activeChild = children.find(
    (item) =>
      String(
        item._id || item.id,
      )
        === String(
          selectedChildId,
        ),
  ) || {};

  function formatFeedbackDate(date) {
    if (!date) {
      return "Unknown date";
    }

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
      return "Unknown date";
    }

    return parsedDate.toLocaleDateString("en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }

  const handleVisibilityChange = async () => {
    const feedbackId = selectedFeedback?.feedbackDetails?.id;

    if (!feedbackId) {
      return;
    }

    const currentValue = selectedFeedback?.feedbackDetails
      ?.isVisibleToParent !== false;

    try {
      const response = await updateFeedbackVisibility(
        feedbackId,
        !currentValue,
      );

      if (response?.success) {
        setSelectedFeedback((prev) => ({
          ...prev,
          feedbackDetails: {
            ...prev.feedbackDetails,
            isVisibleToParent: response.data.isVisibleToParent,
          },
        }));

        setFeedbackData((prev) =>
          prev.map((child) => ({
            ...child,
            sessions: child.sessions.map(
              (session) => {
                if (
                  String(
                    session.feedbackDetails?.id,
                  ) !== String(feedbackId)
                ) {
                  return session;
                }

                return {
                  ...session,
                  feedbackDetails: {
                    ...session.feedbackDetails,
                    isVisibleToParent: response.data
                      .isVisibleToParent,
                  },
                };
              },
            ),
          }))
        );
      }
    } catch (error) {
      Alert.alert(
        "Error",
        error?.response?.data?.message
          || "Failed to update visibility.",
      );
    }
  };
  

  const filteredChildren = useMemo(() => {
    const q = childSearch.trim().toLowerCase();
    if (!q) return children;
    return children.filter((c) => {
      const name = String(c?.fullName || c?.name || "").toLowerCase();
      const father = String(c?.fatherName || "").toLowerCase();
      return name.includes(q) || father.includes(q);
    });
  }, [children, childSearch]);

  const rawSessionsAll = useMemo(() => {
    if (isAllChildren) {
      return feedbackData
        .flatMap((childObj) => childObj.sessions || [])
        .sort((a, b) => {
          const keyA = a.dateKey || String(a.rawDate || "").slice(0, 10);
          const keyB = b.dateKey || String(b.rawDate || "").slice(0, 10);
          const cmp = keyB.localeCompare(keyA);
          if (cmp !== 0) return cmp;
          return String(b.startTime || "").localeCompare(String(a.startTime || ""));
        });
    }
    const matched =
      feedbackData.find((item) => String(item.id) === String(selectedChildId)) ||
      feedbackData[0];
    return matched?.sessions || [];
  }, [isAllChildren, feedbackData, selectedChildId]);

  const statusCounts = useMemo(() => {
    const done = rawSessionsAll.filter((s) => Boolean(s.isDone)).length;
    const total = rawSessionsAll.length;
    return { all: total, pending: total - done, done };
  }, [rawSessionsAll]);

  return (
    <View style={[styles.mainContainer, commonStyles.container]}>
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.searchRow}>
          <TouchableOpacity
            style={styles.searchBarContainer}
            activeOpacity={0.8}
            onPress={() =>
              setChildDropdownVisible(
                true,
              )}
          >
            <Feather
              name="search"
              size={fontSize(20)}
              color="#717781"
              style={styles.searchIcon}
            />

            <Text style={styles.selectedChildText} numberOfLines={1}>
              {isAllChildren
                ? "All Children"
                : activeChild?.name || activeChild?.fullName || "Select Child"}
            </Text>

            <Feather
              name="chevron-down"
              size={fontSize(18)}
              color="#717781"
              style={{
                marginLeft: "auto",
              }}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.filterBtn}
            activeOpacity={0.8}
            onPress={() =>
              setChildDropdownVisible(
                true,
              )}
          >
            <Ionicons
              name="options-outline"
              size={fontSize(22)}
              color="#FFFFFF"
            />
          </TouchableOpacity>
        </View>
      {!isAllChildren && (
        <View
          style={styles.childInfoCard}
        >
          <Text
            style={styles.childSectionTitle}
          >
            Child
          </Text>

          <View style={styles.inputRow}>
            <View style={styles.fieldBox}>
              <Text
                style={styles.fieldLabel}
              >
                Name
              </Text>

              <View
                style={styles.fieldValueContainer}
              >
                <Text
                  style={styles.fieldValueText}
                >
                  {activeChild?.name
                    || activeChild
                      ?.fullName
                    || "-"}
                </Text>
              </View>
            </View>

            <View style={styles.fieldBox}>
              <Text
                style={styles.fieldLabel}
              >
                Parents
              </Text>

              <View
                style={styles.fieldValueContainer}
              >
                <Text
                  style={styles.fieldValueText}
                >
                  {activeChild
                    ?.fatherName
                    || "-"}
                </Text>
              </View>
            </View>
          </View>
        </View>
      )}

        <View style={styles.statsCard}>
          <View style={styles.statBox}>
            <Text
              style={styles.statNumber}
            >
              {stats.totalChildren}
            </Text>

            <Text
              style={styles.statLabel}
            >
              TOTAL{"\n"}CHILDREN
            </Text>
          </View>

          <View style={styles.statBox}>
            <Text
              style={styles.statNumber}
            >
              {stats.totalFeedbackDone
                  < 10
                ? `0${stats.totalFeedbackDone}`
                : stats.totalFeedbackDone}
            </Text>

            <Text
              style={styles.statLabel}
            >
              GIVE{"\n"}FEEDBACK
            </Text>
          </View>

          <View style={styles.statBox}>
            <Text
              style={styles.statNumber}
            >
              {stats.totalSessions}
            </Text>

            <Text
              style={styles.statLabel}
            >
              TOTAL{"\n"}SESSIONS
            </Text>
          </View>
        </View>

                {/* Upgraded Interactive Filter Bar */}
        <View style={styles.filterCardWrap}>
          {/* 3 Interactive Status Filter Tiles with Live Counts */}
          <View style={styles.statusTilesRow}>
            {[
              {
                key: "all",
                label: "All",
                count: statusCounts.all,
                icon: "grid",
                activeBg: "#0B4A6F",
                tint: "#0B4A6F",
                softBg: "#EFF6FF",
              },
              {
                key: "pending",
                label: "Pending",
                count: statusCounts.pending,
                icon: "clock",
                activeBg: "#D97706",
                tint: "#D97706",
                softBg: "#FEF3C7",
              },
              {
                key: "done",
                label: "Done",
                count: statusCounts.done,
                icon: "check-circle",
                activeBg: "#00725E",
                tint: "#00725E",
                softBg: "#DCFCE7",
              },
            ].map((tab) => {
              const active = statusFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  activeOpacity={0.85}
                  onPress={() => setStatusFilter(tab.key)}
                  style={[
                    styles.statusTile,
                    active
                      ? { backgroundColor: tab.activeBg, borderColor: tab.activeBg }
                      : { backgroundColor: "#FFFFFF", borderColor: "#E2E8F0" },
                  ]}
                >
                  <View
                    style={[
                      styles.statusTileIcon,
                      {
                        backgroundColor: active
                          ? "rgba(255,255,255,0.22)"
                          : tab.softBg,
                      },
                    ]}
                  >
                    <Feather
                      name={tab.icon}
                      size={fontSize(13)}
                      color={active ? "#FFFFFF" : tab.tint}
                    />
                  </View>
                  <Text
                    style={[
                      styles.statusTileLabel,
                      { color: active ? "#FFFFFF" : "#334155" },
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                  {/* <View
                    style={[
                      styles.statusCountPill,
                      {
                        backgroundColor: active
                          ? "rgba(255,255,255,0.25)"
                          : tab.softBg,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusCountText,
                        { color: active ? "#FFFFFF" : tab.tint },
                      ]}
                    >
                      {tab.count}
                    </Text>
                  </View> */}
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Divider */}
          <View style={styles.filterDivider} />

          {/* Date Range Filter Row */}
          <View style={styles.dateHeaderRow}>
            <Feather name="calendar" size={fontSize(13)} color="#64748B" />
            <Text style={styles.dateHeaderLabel}>Period</Text>
            {dateFilter !== "all" && (
              <TouchableOpacity
                style={styles.resetDateBtn}
                onPress={() => setDateFilter("all")}
              >
                <Text style={styles.resetDateText}>Reset</Text>
              </TouchableOpacity>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dateChipsRow}
          >
            {DATE_FILTERS.map((f) => {
              const active = dateFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.dateChip, active && styles.dateChipActive]}
                  activeOpacity={0.82}
                  onPress={() => setDateFilter(f.key)}
                >
                  <Feather
                    name={f.icon}
                    size={fontSize(12)}
                    color={active ? "#FFFFFF" : "#475569"}
                    style={{ marginRight: 5 }}
                  />
                  <Text
                    style={[
                      styles.dateChipText,
                      active && styles.dateChipTextActive,
                    ]}
                  >
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Custom Date From -> To Card */}
          {dateFilter === "custom" && (
            <View style={styles.customRangeRow}>
              <TouchableOpacity
                style={styles.customDateBtn}
                activeOpacity={0.8}
                onPress={() => setActiveDatePicker("from")}
              >
                <Text style={styles.customDateLabel}>FROM DATE</Text>
                <View style={styles.customDateValueRow}>
                  <Feather name="calendar" size={fontSize(13)} color={colors.primary} />
                  <Text style={styles.customDateValue}>
                    {formatDisplayDate(customFromDate)}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.arrowCircle}>
                <Feather name="arrow-right" size={fontSize(13)} color={colors.primary} />
              </View>

              <TouchableOpacity
                style={styles.customDateBtn}
                activeOpacity={0.8}
                onPress={() => setActiveDatePicker("to")}
              >
                <Text style={styles.customDateLabel}>TO DATE</Text>
                <View style={styles.customDateValueRow}>
                  <Feather name="calendar" size={fontSize(13)} color={colors.primary} />
                  <Text style={styles.customDateValue}>
                    {formatDisplayDate(customToDate)}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {loadingFeedback
          ? (
            <View
              style={styles.loaderContainer}
            >
              <ActivityIndicator
                size="large"
                color={colors.primary
                  || "#006B5D"}
              />

              <Text
                style={styles.loadingText}
              >
                Loading sessions...
              </Text>
            </View>
          )
          : (() => {
             const rawSessions = isAllChildren
              ? feedbackData
                  .flatMap((childObj) => childObj.sessions || [])
                  .sort((a, b) => {
                    const keyA = a.dateKey || String(a.rawDate || "").slice(0, 10);
                    const keyB = b.dateKey || String(b.rawDate || "").slice(0, 10);
                    const cmp = keyB.localeCompare(keyA);
                    if (cmp !== 0) return cmp;
                    return String(b.startTime || "").localeCompare(String(a.startTime || ""));
                  })
              : (
                  feedbackData.find(
                    (item) => String(item.id) === String(selectedChildId),
                  ) || feedbackData[0]
                )?.sessions || [];

            const sessions = rawSessions.filter((s) => {
              if (statusFilter === "done") return Boolean(s.isDone);
              if (statusFilter === "pending") return !s.isDone;
              return true;
            });

            const isFutureDate = (
              dateVal,
              timeStr,
            ) => {
              if (!dateVal) {
                return false;
              }

              const now = new Date();
              const sessionDate = new Date(dateVal);

              if (
                timeStr
                && typeof timeStr
                  === "string"
              ) {
                const startTimePart = timeStr.includes("-")
                  ? timeStr
                    .split("-")[0]
                    .trim()
                  : timeStr.trim();

                const [
                  hours,
                  minutes,
                ] = startTimePart
                  .split(":")
                  .map(Number);

                if (
                  !Number.isNaN(hours)
                  && !Number.isNaN(
                    minutes,
                  )
                ) {
                  sessionDate.setHours(
                    hours,
                    minutes,
                    0,
                    0,
                  );

                  return (
                    sessionDate > now
                  );
                }
              }

              sessionDate.setHours(
                23,
                59,
                59,
                999,
              );

              return sessionDate > now;
            };

            return (
              <View
                style={styles.sessionList}
              >
                {sessions.length > 0
                  ? sessions.map(
                    (item) => {
                      const isUpcoming = isFutureDate(
                        item.rawDate,
                        item.time,
                      );

                      return (
                        <View
                          key={`${item.id}-${item.childId}`}
                          style={styles.sessionCard}
                        >
                          <View
                            style={styles.sessionLeft}
                          >
                            {item.isDone
                              ? (
                                <View
                                  style={styles.iconCircleDone}
                                >
                                  <Ionicons
                                    name="checkmark-circle-outline"
                                    size={fontSize(22)}
                                    color="#006B58"
                                  />
                                </View>
                              )
                              : (
                                <View
                                  style={styles.iconCirclePending}
                                >
                                  <MaterialCommunityIcons
                                    name="dots-horizontal-circle-outline"
                                    size={fontSize(22)}
                                    color="#717781"
                                  />
                                </View>
                              )}

                            <View style={styles.sessionDetails}>
                              <View style={styles.nameTimeRow}>
                                <Text style={styles.childItemName}>
                                  {item.name?.length > 10
                                    ? `${item.name.slice(0, 10)}...`
                                    : item.name}
                                </Text>

                              </View>

                              <Text
                                style={styles.categoryText}
                              >
                                <Text
                                  style={styles.dateHighlight}
                                >
                                  {item.date}
                                </Text>
                                {" • "}
                                {item.category}
                              </Text>
                              {!!item.time && (
                                  <Text
                                    style={styles.timeText}
                                  >
                                    {formatTo12Hour(
                                      item.time,
                                    )}
                                  </Text>
                                )}
                            </View>
                          </View>

                          <View
                            style={styles.sessionRight}
                          >
                            {item.isDone
                              ? (
                                <>
                                  <View
                                    style={styles.badgeDone}
                                  >
                                    <Text
                                      style={styles.badgeDoneText}
                                    >
                                      Feedback Done
                                    </Text>
                                  </View>

                                  <TouchableOpacity
                                    style={styles.viewBtn}
                                    activeOpacity={0.8}
                                    onPress={() =>
                                      handleViewFeedback(
                                        item,
                                      )}
                                  >
                                    <Text
                                      style={styles.viewBtnText}
                                    >
                                      View
                                    </Text>
                                  </TouchableOpacity>
                                </>
                              )
                              : (
                                <>
                                  <View
                                    style={styles.badgePending}
                                  >
                                    <Text
                                      style={styles.badgePendingText}
                                    >
                                      Pending
                                    </Text>
                                  </View>

                                  <TouchableOpacity
                                    style={[
                                      styles.addFeedbackBtn,
                                      isUpcoming
                                      && styles.disabledBtn,
                                    ]}
                                    disabled={isUpcoming}
                                    activeOpacity={0.8}
                                    onPress={() =>
                                      navigation.navigate(
                                        "AddFeedback",
                                        {
                                          session: item,
                                          childId: item.childId || selectedChildId,
                                        },
                                      )}
                                  >
                                    <Text
                                      style={styles.addFeedbackBtnText}
                                    >
                                      Add Feedback
                                    </Text>
                                  </TouchableOpacity>
                                </>
                              )}
                          </View>
                        </View>
                      );
                    },
                  )
                  : (
                    <View
                      style={styles.emptyContainer}
                    >
                      <Text
                        style={styles.emptyText}
                      >
                        No sessions found for the selected filter
                      </Text>
                    </View>
                  )}
              </View>
            );
          })()}
      </ScrollView>

            <Modal
        visible={childDropdownVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setChildDropdownVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.childPickerOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <TouchableOpacity
            style={{ flex: 1 }}
            activeOpacity={1}
            onPress={() => setChildDropdownVisible(false)}
          />
          <View style={styles.childPickerSheet}>
            <View style={styles.childPickerHeader}>
              <Text style={styles.childPickerTitle}>Select Child</Text>
              <TouchableOpacity onPress={() => setChildDropdownVisible(false)}>
                <Feather name="x" size={fontSize(20)} color="#64748B" />
              </TouchableOpacity>
            </View>

            {/* Live Child Search Box */}
            <View style={styles.childSearchBox}>
              <Feather name="search" size={fontSize(16)} color="#64748B" />
              <TextInput
                style={styles.childSearchInput}
                placeholder="Search child or parent name..."
                placeholderTextColor="#94A3B8"
                value={childSearch}
                onChangeText={setChildSearch}
              />
              {!!childSearch && (
                <TouchableOpacity onPress={() => setChildSearch("")}>
                  <Feather name="x-circle" size={fontSize(16)} color="#94A3B8" />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView
              style={{ maxHeight: hp(340) }}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
            >
              {/* All Children Option */}
              {(!childSearch.trim() ||
                "all children".includes(childSearch.trim().toLowerCase())) && (
                <TouchableOpacity
                  style={[
                    styles.dropdownOption,
                    isAllChildren && styles.dropdownOptionSelected,
                  ]}
                  onPress={() => {
                    setSelectedChildId(ALL_CHILDREN_ID);
                    setChildSearch("");
                    setChildDropdownVisible(false);
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Feather name="users" size={fontSize(15)} color={isAllChildren ? "#1669A9" : "#64748B"} />
                    <Text
                      style={[
                        styles.dropdownOptionText,
                        isAllChildren && styles.dropdownOptionTextSelected,
                      ]}
                    >
                      All Children ({children.length})
                    </Text>
                  </View>
                  {isAllChildren && (
                    <Feather name="check" size={fontSize(18)} color="#1669A9" />
                  )}
                </TouchableOpacity>
              )}

              {filteredChildren.length === 0 ? (
                <Text style={styles.noChildMatchText}>No matching child found.</Text>
              ) : (
                filteredChildren.map((child) => {
                  const currentId = child._id || child.id;
                  const isSelected = String(currentId) === String(selectedChildId);
                  return (
                    <TouchableOpacity
                      key={currentId}
                      style={[
                        styles.dropdownOption,
                        isSelected && styles.dropdownOptionSelected,
                      ]}
                      onPress={() => {
                        setSelectedChildId(currentId);
                        setChildSearch("");
                        setChildDropdownVisible(false);
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.dropdownOptionText,
                            isSelected && styles.dropdownOptionTextSelected,
                          ]}
                          numberOfLines={1}
                        >
                          {child?.name || child?.fullName}
                        </Text>
                        {!!child?.fatherName && (
                          <Text style={styles.childFatherSub} numberOfLines={1}>
                            Parent: {child.fatherName}
                          </Text>
                        )}
                      </View>
                      {isSelected && (
                        <Feather name="check" size={fontSize(18)} color="#1669A9" />
                      )}
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {!!activeDatePicker &&
        (Platform.OS === "ios" ? (
          <Modal
            visible={!!activeDatePicker}
            transparent
            animationType="slide"
            onRequestClose={() => setActiveDatePicker(null)}
          >
            <View style={styles.modalOverlay}>
              <View style={styles.dropdownMenu}>
                <View style={styles.customPickerHeader}>
                  <Text style={styles.dropdownMenuTitle}>
                    {activeDatePicker === "from" ? "Select From Date" : "Select To Date"}
                  </Text>
                  <TouchableOpacity onPress={() => setActiveDatePicker(null)}>
                    <Text style={styles.customPickerDone}>Done</Text>
                  </TouchableOpacity>
                </View>
                <DateTimePicker
                  key={`fb-date-${activeDatePicker}`}
                  value={fromDateKey(
                    activeDatePicker === "from" ? customFromDate : customToDate,
                  )}
                  mode="date"
                  display="spinner"
                  minimumDate={
                    activeDatePicker === "to" && customFromDate
                      ? fromDateKey(customFromDate)
                      : undefined
                  }
                  onValueChange={handleCustomDatePick}
                />
              </View>
            </View>
          </Modal>
        ) : (
          <DateTimePicker
            key={`fb-date-${activeDatePicker}`}
            value={fromDateKey(
              activeDatePicker === "from" ? customFromDate : customToDate,
            )}
            mode="date"
            display="default"
            minimumDate={
              activeDatePicker === "to" && customFromDate
                ? fromDateKey(customFromDate)
                : undefined
            }
            onValueChange={handleCustomDatePick}
            onDismiss={() => setActiveDatePicker(null)}
          />
        ))}

      <Modal
        visible={replyModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setReplyModalVisible(false)}
        style={{paddingBottom:insets.bottom}}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "padding"}
        >
          <View style={styles.modalOverlay2}>
            <View style={styles.replyModal}>
              <View
                style={styles.modalHeader}
              >
                <Text
                  style={styles.modalTitle}
                >
                  Feedback Replies
                </Text>

                <TouchableOpacity
                  onPress={() =>
                    setReplyModalVisible(
                      false,
                    )}
                >
                  <Feather
                    name="x"
                    size={fontSize(22)}
                    color="#334155"
                  />
                </TouchableOpacity>
              </View>

              {/* <View style={styles.visibilityRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.visibilityTitle}>
                    Visible to Parent & Child
                  </Text>

                  <Text style={styles.visibilitySubtitle}>
                    {selectedFeedback?.feedbackDetails
                        ?.isVisibleToParent !== false
                      ? "Feedback is visible"
                      : "Feedback is hidden"}
                  </Text>
                </View>

                <Switch
                  value={selectedFeedback?.feedbackDetails
                    ?.isVisibleToParent !== false}
                  onValueChange={handleVisibilityChange}
                  trackColor={{
                    false: "#CBD5E1",
                    true: "#86EFAC",
                  }}
                  thumbColor="#FFFFFF"
                />
              </View> */}

              {selectedFeedback && (
                <View style={styles.fbCard}>
                  {/* Header: avatar + name/badge + date/time */}
                  <View style={styles.fbHeaderRow}>
                    <View style={styles.fbAvatarWrap}>
                      {selectedFeedback?.feedbackDetails?.therapist?.profileImage ? (
                        <Image
                          source={{
                            uri: selectedFeedback.feedbackDetails.therapist.profileImage,
                          }}
                          style={styles.fbAvatarImage}
                        />
                      ) : (
                        <View style={styles.fbAvatarFallback}>
                          <FontAwesome5 name="user-md" size={fontSize(25)} color="white" />
                        </View>
                      )}
                      {/* <View style={styles.fbOnlineDot} /> */}
                    </View>

                    <View style={styles.fbNameCol}>
                      <Text style={styles.fbName} numberOfLines={1}>
                        {selectedFeedback?.feedbackDetails?.therapist?.fullName || "Therapist"}
                      </Text>

                      <View style={styles.fbBadge}>
                        <MaterialIcons name="verified" size={fontSize(14)} color= {colors.primary} />
                        <Text style={styles.fbBadgeText}>Therapist Feedback</Text>
                      </View>
                    </View>

                    <View style={styles.fbDateCol}>
                      <Text style={styles.fbDateText}>
                        {formatFeedbackDate(selectedFeedback.rawDate)}
                      </Text>
                      {!!selectedFeedback.startTime && (
                        <Text style={styles.fbTimeText}>
                          {formatTo12Hour(selectedFeedback.startTime)}
                        </Text>
                      )}
                    </View>
                  </View>

                  {/* Observation note box */}
                  <View style={styles.fbNoteBox}>
                    <Text style={styles.fbNoteLabel}>OBSERVATION NOTE</Text>
                    <Text style={styles.fbNoteText}>
                      {selectedFeedback?.feedbackDetails?.notes || "No feedback notes"}
                    </Text>
                  </View>

                  {/* Appointment row */}
                  {/* <View style={styles.fbApptRow}>
                    <Feather name="calendar" size={fontSize(16)} color="#64748B" />
                    <Text style={styles.fbApptText}>
                      Appt: {formatFeedbackDate(selectedFeedback.rawDate)}
                      {selectedFeedback.startTime
                        ? `, ${formatTo12Hour(selectedFeedback.startTime)}`
                        : ""}
                    </Text>
                  </View> */}
                </View>
              )}

              <ScrollView
                style={styles.repliesList}
                contentContainerStyle={{
                  paddingVertical: hp(10),
                }}
              >
                {loadingReplies
                  ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.primary}
                    />
                  )
                  : replies.length === 0
                  ? (
                    <Text
                      style={styles.noRepliesText}
                    >
                      No replies yet.
                    </Text>
                  )
                  : (
                    replies.map((reply) => {
                      const replyUserId = reply.repliedBy?._id
                        || reply.repliedBy?.id
                        || reply.repliedBy;

                      const currentUserId = user?._id || user?.id;

                      const isMyReply = String(
                        replyUserId,
                      )
                        === String(currentUserId);

                      return (
                        <View
                          key={reply._id}
                          style={[
                            styles.replyRow,
                            isMyReply
                              ? styles.myReplyRow
                              : styles.otherReplyRow,
                          ]}
                        >
                          <View
                            style={[
                              styles.replyBubble,
                              isMyReply
                                ? styles.myReplyBubble
                                : styles.otherReplyBubble,
                            ]}
                          >
                            <Text
                              style={[
                                styles.replySender,
                                isMyReply
                                && styles.myReplySenderText,
                              ]}
                            >
                              {isMyReply
                                ? "You"
                                : reply.repliedBy
                                  ?.fullName
                                  || reply.repliedByRole}
                            </Text>

                            <Text
                              style={[
                                styles.replyMessage,
                                isMyReply
                                && styles.myReplyMessageText,
                              ]}
                            >
                              {reply.message}
                            </Text>

                            <Text
                              style={[
                                styles.replyTime,
                                isMyReply
                                && styles.myReplyTimeText,
                              ]}
                            >
                              {new Date(
                                reply.createdAt,
                              ).toLocaleTimeString(
                                [],
                                {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                },
                              )}
                            </Text>
                          </View>
                        </View>
                      );
                    })
                  )}
              </ScrollView>

              <View
                style={styles.replyInputRow}
              >
                <TextInput
                  value={replyText}
                  onChangeText={setReplyText}
                  placeholder="Write a reply..."
                  placeholderTextColor="#94A3B8"
                  multiline
                  style={styles.replyInput}
                />

                <TouchableOpacity
                  disabled={sendingReply
                    || !replyText.trim()}
                  onPress={handleSendReply}
                  style={[
                    styles.sendReplyBtn,
                    (sendingReply
                      || !replyText.trim())
                    && styles.sendReplyBtnDisabled,
                  ]}
                >
                  {sendingReply
                    ? (
                      <ActivityIndicator
                        size="small"
                        color="#FFFFFF"
                      />
                    )
                    : (
                      <Feather
                        name="send"
                        size={fontSize(18)}
                        color="#FFFFFF"
                      />
                    )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: wp(20),
    paddingTop: hp(12),
    paddingBottom: hp(24),
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: wp(16),
    gap: wp(12),
    backgroundColor: colors.white,
    padding: wp(12),
    borderRadius: wp(12),
  },
  searchBarContainer: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F7FAFD",
    borderRadius: wp(12),
    paddingHorizontal: wp(12),
    height: hp(40),
  },
  searchIcon: {
    marginRight: 8,
  },
  selectedChildText: {
    flex: 1,
    fontSize: fontSize(16),
    fontFamily: fonts.medium,
    color: "#0F172A",
  },
  filterBtn: {
    backgroundColor: "#1669A9",
    width: wp(40),
    height: hp(40),
    borderRadius: wp(8),
    alignItems: "center",
    justifyContent: "center",
  },
  childInfoCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(8),
    padding: wp(24),
    borderWidth: 1,
    borderColor: "#C1C7D2",
    marginBottom: wp(16),
  },
  childSectionTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.semiBold,
    color: colors.primary,
    lineHeight: 24,
    marginBottom: wp(12),
  },
  inputRow: {
    flexDirection: "row",
    gap: wp(12),
  },
  fieldBox: {
    flex: 1,
  },
  fieldLabel: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#717781",
    marginBottom: wp(6),
    lineHeight: 16,
  },
  fieldValueContainer: {
    backgroundColor: "#F1F4F7",
    borderRadius: wp(8),
    borderWidth: 1,
    borderColor: "#C1C7D2",
    paddingHorizontal: wp(12),
    height: hp(40),
    justifyContent: "center",
  },
  fieldValueText: {
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    color: "#181C1E",
    lineHeight: 20,
  },
  statsCard: {
    backgroundColor: colors.primary,
    borderRadius: wp(24),
    paddingVertical: hp(24),
    paddingHorizontal: wp(24),
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: wp(16),
  },
  statBox: {
    flex: 1,
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: wp(12),
    paddingVertical: hp(12),
    paddingHorizontal: wp(12),
    alignItems: "center",
    // justifyContent: "center",
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
  },
  statNumber: {
    fontSize: fontSize(24),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    marginBottom: wp(5),
    lineHeight: 24,
  },
  statLabel: {
    fontSize: fontSize(9),
    fontFamily: fonts.medium,
    color: "rgba(255,255,255,.8)",
    textAlign: "center",
    lineHeight: 12,
    letterSpacing: 0.5,
  },
  dateHeaderBanner: {
    backgroundColor: "#00725E",
    marginHorizontal: -16,
    paddingHorizontal: wp(16),
    paddingVertical: hp(10),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: wp(16),
  },
  dateDropdownBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(6),
  },
  dateDropdownText: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#FFFFFF",
    lineHeight: 24,
  },
  feedbackPillBtn: {
    backgroundColor: "#8BF6D9",
    paddingHorizontal: wp(10),
    paddingVertical: hp(4),
    borderRadius: wp(8),
  },
  feedbackPillText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#006B58",
    lineHeight: 16,
  },
  loaderContainer: {
    paddingVertical: hp(40),
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    marginTop: 10,
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#64748B",
  },
  sessionList: {
    gap: wp(10),
  },
  sessionCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(12),
    paddingVertical: hp(12),
    paddingHorizontal: wp(12),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: "#E0E3E6",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  sessionLeft: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  iconCircleDone: {
    width: wp(32),
    height: hp(32),
    borderRadius: wp(999),
    backgroundColor: "#8BF6D9",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  iconCirclePending: {
    width: wp(32),
    height: hp(32),
    borderRadius: wp(999),
    backgroundColor: "#E5E8EB",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  sessionDetails: {
    flex: 1,
  },
  nameTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    justifyContent: "space-between",
  },
  childItemName: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#181C1E",
    lineHeight: 20,
  },
  timeText: {
    fontSize: fontSize(8),
    fontFamily: fonts.regular,
    color: "#737277",
    lineHeight: 20,
  },
  categoryText: {
    fontSize: fontSize(8),
    fontFamily: fonts.bold,
    color: "#F58B2A",
    lineHeight: 10,
  },
  dateHighlight: {
    color: "#00725E",
  },
  sessionRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(6),
    paddingLeft: 5,
  },
  badgeDone: {
    backgroundColor: "#00725E",
    borderRadius: wp(8),
    paddingHorizontal: wp(10),
    paddingVertical: hp(4),
  },
  badgeDoneText: {
    fontSize: fontSize(8),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    lineHeigt:10
  },
  viewBtn: {
    backgroundColor: "#F58B2A",
    borderRadius: wp(8),
    paddingHorizontal: wp(12),
    paddingVertical: hp(4),
  },
  viewBtnText: {
    fontSize: fontSize(8),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    lineHeigt:10
  },
  badgePending: {
    backgroundColor: "#006B5D",
    borderRadius: wp(8),
    paddingHorizontal: wp(9),
    paddingVertical: hp(4),
  },
  badgePendingText: {
    fontSize: fontSize(8),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    lineHeigt:10
  },
  addFeedbackBtn: {
    backgroundColor: colors.primary,
    borderRadius: wp(8),
    paddingHorizontal: wp(9),
    paddingVertical: hp(4),
  },
  addFeedbackBtnText: {
    fontSize: fontSize(8),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
    lineHeigt:10
  },
  disabledBtn: {
    backgroundColor: "#A0AEC0",
    opacity: 0.6,
  },
  emptyContainer: {
    paddingVertical: hp(24),
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    color: "#64748B",
    lineHeigt:10
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: wp(20),
  },
  dropdownMenu: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(16),
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  dropdownMenuTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: "#0F172A",
    marginBottom: wp(12),
    paddingBottom: hp(8),
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  dropdownOption: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: hp(12),
    paddingHorizontal: wp(8),
    borderRadius: wp(8),
  },
  dropdownOptionSelected: {
    backgroundColor: "#F1F5F9",
  },
  dropdownOptionText: {
    fontSize: fontSize(15),
    fontFamily: fonts.regular,
    color: "#334155",
  },
  dropdownOptionTextSelected: {
    fontFamily: fonts.bold,
    color: "#1669A9",
  },
  replyModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    paddingHorizontal: wp(18),
  },
  replyModalContent: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(20),
    padding: wp(18),
    maxHeight: "88%",
  },
  replyModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: hp(14),
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  replyModalTitle: {
    fontSize: fontSize(18),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  replyModalSubtitle: {
    marginTop: 4,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
  },
  closeModalBtn: {
    width: 36,
    height: 36,
    borderRadius: wp(18),
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  replyScrollView: {
    maxHeight: 380,
  },
  replyScrollContent: {
    paddingTop: hp(14),
    paddingBottom: hp(10),
  },
  originalFeedbackBox: {
    backgroundColor: "#F1F5F9",
    borderRadius: wp(12),
    padding: wp(14),
    marginBottom: wp(18),
  },
  originalFeedbackLabel: {
    fontSize: fontSize(12),
    fontFamily: fonts.bold,
    color: "#00725E",
    marginBottom: wp(6),
  },
  originalFeedbackText: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#334155",
    lineHeight: 20,
  },
  originalFeedbackTextAPP: {
    fontSize: fontSize(10),
    fontFamily: fonts.regular,
    color: "#334155",
    lineHeight: 20,
  },
  feedbackMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: wp(6),
    marginTop: 10,
  },
  feedbackMetaText: {
    fontSize: fontSize(10),
    fontFamily: fonts.medium,
    color: "#64748B",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(20),
    paddingHorizontal: wp(8),
    paddingVertical: hp(4),
  },
  repliesTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.bold,
    color: "#0F172A",
    marginBottom: wp(10),
  },
  replyBubble: {
    borderRadius: wp(12),
    padding: wp(12),
    marginBottom: wp(10),
    borderWidth: 1,
  },
  therapistReplyBubble: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
  },
  childReplyBubble: {
    backgroundColor: "#EFF6FF",
    borderColor: "#BFDBFE",
  },
  replyTopRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: wp(6),
  },
  replySender: {
    maxWidth: "65%",
    fontSize: fontSize(12),
    fontFamily: fonts.bold,
    color: "#0F172A",
    marginRight: 8,
  },
  replyRoleBadge: {
    borderRadius: wp(20),
    paddingHorizontal: wp(7),
    paddingVertical: hp(2),
  },
  therapistRoleBadge: {
    backgroundColor: "#A7F3D0",
  },
  childRoleBadge: {
    backgroundColor: "#BFDBFE",
  },
  replyRoleText: {
    fontSize: fontSize(9),
    fontFamily: fonts.medium,
    color: "#334155",
  },
  replyText: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#334155",
    lineHeight: 19,
  },
  replyDate: {
    fontSize: fontSize(9),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginTop: 7,
  },
  noRepliesBox: {
    paddingVertical: hp(20),
    alignItems: "center",
  },
  noRepliesText: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#94A3B8",
  },
  replyInputSection: {
    paddingTop: hp(14),
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  replyInputLabel: {
    fontSize: fontSize(13),
    fontFamily: fonts.bold,
    color: "#334155",
    marginBottom: wp(7),
  },
  replyInput: {
    minHeight: 80,
    maxHeight: 120,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(12),
    paddingVertical: hp(10),
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#0F172A",
  },
  sendReplyBtn: {
    height: 42,
    backgroundColor: "#00725E",
    borderRadius: wp(10),
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: wp(7),
  },
  sendReplyBtnDisabled: {
    opacity: 0.5,
  },
  sendReplyBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.bold,
    color: "#FFFFFF",
  },
  originalFeedback: {
    backgroundColor: "#F8FAFC",
    borderRadius: wp(10),
    padding: wp(12),
    marginBottom: wp(10),
  },

  originalFeedbackName: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: colors.blackFont,
    marginBottom: wp(4),
  },

  originalFeedbackText: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#475569",
    lineHeight: 20,
  },

  repliesList: {
    flex: 1,
  },

  replyRow: {
    width: "100%",
    marginVertical: 4,
  },

  myReplyRow: {
    alignItems: "flex-end",
  },

  otherReplyRow: {
    alignItems: "flex-start",
  },

  replyBubble: {
    maxWidth: "80%",
    paddingHorizontal: wp(13),
    paddingVertical: hp(9),
    borderRadius: wp(16),
  },

  myReplyBubble: {
    backgroundColor: "#0B4A6F",
    borderBottomRightRadius: 2,
  },

  otherReplyBubble: {
    backgroundColor: "#F1F5F9",
    borderBottomLeftRadius: 2,
  },

  replySender: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: "#64748B",
    marginBottom: wp(2),
  },

  myReplySenderText: {
    color: "#93C5FD",
    textAlign: "right",
  },

  replyMessage: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: colors.blackFont,
    lineHeight: 19,
  },

  myReplyMessageText: {
    color: "#FFFFFF",
  },

  replyTime: {
    fontSize: fontSize(10),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginTop: 4,
  },

  myReplyTimeText: {
    color: "#E2E8F0",
    textAlign: "right",
  },

  noRepliesText: {
    textAlign: "center",
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 30,
  },

  replyInputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: wp(8),
    paddingTop: hp(10),
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },

  replyInput: {
    flex: 1,
    minHeight: hp(46),
    maxHeight: 90,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(12),
    paddingVertical: hp(9),
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: colors.blackFont,
  },

  sendReplyBtn: {
    width: wp(46),
    height: hp(46),
    borderRadius: wp(10),
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },

  sendReplyBtnDisabled: {
    opacity: 0.5,
  },
  modalOverlay2: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "flex-end",
  },

  replyModal: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    height: "85%",
    padding: wp(18),
  },

  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: wp(14),
  },

  modalTitle: {
    fontSize: fontSize(18),
    fontFamily: fonts.semiBold,
    color: colors.blackFont,
  },

  visibilityRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: hp(12),
    marginTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  visibilityTitle: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  visibilitySubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  fbCard: {
  backgroundColor: "#F8FAFC",
  borderRadius: wp(18),
  borderWidth: 1,
  borderColor: "#E2E8F0",
  padding: wp(14),
  marginBottom: wp(10),
  shadowColor: "#000",
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.05,
  shadowRadius: 6,
  elevation: 2,
},
fbHeaderRow: {
  flexDirection: "row",
  alignItems: "flex-start",
},
fbAvatarWrap: {
  width: wp(48),
  height: wp(48),
  marginRight: wp(12),
},
fbAvatarImage: {
  width: wp(48),
  height: wp(48),
  borderRadius: wp(24),
},
fbAvatarFallback: {
  width: wp(48),
  height: wp(48),
  borderRadius: wp(24),
  backgroundColor: colors.primary,
  alignItems: "center",
  justifyContent: "center",
},
fbOnlineDot: {
  position: "absolute",
  right: 0,
  bottom: 0,
  width: wp(12),
  height: wp(12),
  borderRadius: wp(6),
  backgroundColor: "#10B981",
  borderWidth: 2,
  borderColor: "#F8FAFC",
},
fbNameCol: {
  flex: 1,
},
fbName: {
  fontSize: fontSize(15),
  fontFamily: fonts.semiBold,
  color: colors.blackFont,
  marginBottom: wp(4),
},
fbBadge: {
  flexDirection: "row",
  alignItems: "center",
  alignSelf: "flex-start",
  gap: wp(4),
  backgroundColor: "#EFF6FF",
  borderWidth: 1,
  borderColor: "#BFDBFE",
  borderRadius: wp(20),
  paddingHorizontal: wp(8),
  paddingVertical: hp(3),
},
fbBadgeText: {
  fontSize: fontSize(11),
  fontFamily: fonts.medium,
  color: colors.primary,
},
fbDateCol: {
  alignItems: "flex-end",
  marginLeft: wp(8),
},
fbDateText: {
  fontSize: fontSize(12),
  fontFamily: fonts.semiBold,
  color: "#475569",
},
fbTimeText: {
  fontSize: fontSize(11),
  fontFamily: fonts.regular,
  color: "#94A3B8",
  marginTop: 4,
},
fbNoteBox: {
  backgroundColor: "#FFFFFF",
  borderRadius: wp(14),
  borderWidth: 1,
  borderColor: "#E2E8F0",
  paddingHorizontal: wp(14),
  paddingVertical: hp(12),
  marginTop: hp(12),
},
fbNoteLabel: {
  fontSize: fontSize(10),
  fontFamily: fonts.semiBold,
  color: "#94A3B8",
  letterSpacing: 0.8,
  marginBottom: wp(6),
},
fbNoteText: {
  fontSize: fontSize(15),
  fontFamily: fonts.regular,
  color: "#0F172A",
  lineHeight: 22,
},
fbApptRow: {
  flexDirection: "row",
  alignItems: "center",
  gap: wp(8),
  marginTop: hp(12),
  paddingHorizontal: wp(4),
},
fbApptText: {
  fontSize: fontSize(12),
  fontFamily: fonts.regular,
  color: "#64748B",
},
  filterSectionCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(14),
    padding: wp(12),
    marginBottom: hp(12),
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  filterTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: hp(10),
  },
  filterSectionTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  statusSegment: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: wp(10),
    padding: 3,
    gap: 4,
  },
  statusTabBtn: {
    paddingHorizontal: wp(10),
    paddingVertical: hp(5),
    borderRadius: wp(8),
  },
  statusTabBtnActive: {
    backgroundColor: colors.primary,
  },
  statusTabText: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: "#64748B",
  },
  statusTabTextActive: {
    color: "#FFFFFF",
  },
  dateChipsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    paddingVertical: hp(2),
  },
  dateChip: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: wp(12),
    paddingVertical: hp(7),
    borderRadius: wp(20),
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  dateChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  dateChipText: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#475569",
  },
  dateChipTextActive: {
    color: "#FFFFFF",
  },
  customRangeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    marginTop: hp(10),
    paddingTop: hp(10),
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  customDateBtn: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    paddingVertical: hp(8),
  },
  customDateLabel: {
    fontSize: fontSize(10),
    fontFamily: fonts.medium,
    color: "#64748B",
    marginBottom: 2,
  },
  customDateValueRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(6),
  },
  customDateValue: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  customPickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  customPickerDone: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: colors.primary,
  },
    filterCardWrap: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(12),
    marginBottom: hp(14),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  statusTilesRow: {
    flexDirection: "row",
    gap: wp(8),
  },
  statusTile: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: wp(5),
    paddingVertical: hp(9),
    paddingHorizontal: wp(6),
    borderRadius: wp(12),
    borderWidth: 1,
  },
  statusTileIcon: {
    width: wp(22),
    height: wp(22),
    borderRadius: wp(11),
    alignItems: "center",
    justifyContent: "center",
  },
  statusTileLabel: {
    fontSize: fontSize(11),
    fontFamily: fonts.bold,
  },
  statusCountPill: {
    paddingHorizontal: wp(6),
    paddingVertical: hp(2),
    borderRadius: wp(10),
  },
  statusCountText: {
    fontSize: fontSize(10),
    fontFamily: fonts.bold,
  },
  filterDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginVertical: hp(10),
  },
  dateHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(6),
    marginBottom: hp(8),
  },
  dateHeaderLabel: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#64748B",
    flex: 1,
  },
  resetDateBtn: {
    paddingHorizontal: wp(8),
    paddingVertical: hp(2),
    borderRadius: wp(8),
    backgroundColor: "#FEE2E2",
  },
  resetDateText: {
    fontSize: fontSize(10),
    fontFamily: fonts.semiBold,
    color: "#DC2626",
  },
  arrowCircle: {
    width: wp(26),
    height: wp(26),
    borderRadius: wp(13),
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
  },
  childPickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-end",
  },
  childPickerSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: wp(20),
    borderTopRightRadius: wp(20),
    padding: wp(16),
    paddingBottom: Platform.OS === "ios" ? 28 : 16,
    maxHeight: "78%",
  },
  childPickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: hp(10),
  },
  childPickerTitle: {
    fontSize: fontSize(16),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  childSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    backgroundColor: "#F1F5F9",
    borderRadius: wp(10),
    paddingHorizontal: wp(12),
    paddingVertical: hp(8),
    marginBottom: hp(10),
  },
  childSearchInput: {
    flex: 1,
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: "#0F172A",
    paddingVertical: 2,
  },
  childFatherSub: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 1,
  },
  noChildMatchText: {
    textAlign: "center",
    color: "#94A3B8",
    fontFamily: fonts.regular,
    paddingVertical: hp(20),
  },
});
