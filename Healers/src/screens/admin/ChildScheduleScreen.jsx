import React, { useCallback, useEffect, useState } from "react";

import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Feather from "@expo/vector-icons/Feather";
import { useFocusEffect } from "@react-navigation/native";

import {
  bulkCancelAppointments,
  cancelChildCustomAppointment,
  deleteChildCustomAppointment,
  getChildBatchOptions,
  getChildSchedule,
  getServices,
  updateBatchChildren,
} from "../../api/admin/api";
import { colors, fonts } from "../../styles/theme";
import { formatTo12Hour } from "../../utils/hoursformat";
import { fontSize, hp, wp } from "../../utils/responsive";
import PostponeCustomModal from "./components/ChildCustomPostpond";

const PAGE = 20;

const TABS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "past", label: "Past" },
  // { id: "batches", label: "Batches" },
];

const TYPE_META = {
  additional: { label: "Additional", bg: "#EDE9FE", color: "#6D28D9" },
  alternate: { label: "Alternate", bg: "#DBEAFE", color: "#1D4ED8" },
  postponed: { label: "Postponed", bg: "#FEF3C7", color: "#B45309" },
  cancel: { label: "Cancelled", bg: "#FEE2E2", color: "#B91C1C" },
};
const ATT = {
  Complete: { label: "Attended", bg: "#DCFCE7", color: "#15803D" },
  Absent: { label: "Absent", bg: "#FEE2E2", color: "#B91C1C" },
  NotMarked: { label: "Not marked", bg: "#F1F5F9", color: "#64748B" },
};
const truncateText = (text, maxLength = 15) => {
  if (!text) return "";

  const value = String(text).trim();

  return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
};
const pad = (n) => String(n).padStart(2, "0");
const dateToKey = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyToDate = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const prettyDay = (k) =>
  keyToDate(k).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
const prettyFull = (k) =>
  keyToDate(k).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const mins = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const timeRange = (s) => formatTo12Hour(`${s.startTime}-${s.endTime}`);
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

const groupByDate = (list) => {
  const out = [];
  list.forEach((s) => {
    const last = out[out.length - 1];
    if (last && last.date === s.date) last.items.push(s);
    else out.push({ date: s.date, items: [s] });
  });
  return out;
};

const isInactive = (s) =>
  s.sessionType === "cancel" || s.sessionType === "postponed";

const attendanceMeta = (s) => {
  if (isInactive(s)) return null;
  if (s.attendance === "Complete") return ATT.Complete;
  if (s.attendance === "Absent") return ATT.Absent;
  return s.isPast ? ATT.NotMarked : null;
};
const isSelectable = (s) =>
  s.type === "custom" && !s.isPast && !isInactive(s) && (s.canPostpone || s.canCancel);

function Checkbox({ checked, disabled }) {
  return (
    <View
      style={[
        styles.checkbox,
        checked && styles.checkboxOn,
        disabled && { opacity: 0.3 },
      ]}
    >
      {checked && <Feather name="check" size={14} color="#FFFFFF" />}
    </View>
  );
}

// ---------- row (declared outside the screen so it never remounts) ----------
function SessionRow({ s, onPress, onLongPress, specMeta, selectMode, selected }) {
  const isCustom = s.type === "custom";
  const spec = s.speciality ? specMeta(s.speciality) : null;
  const tm = TYPE_META[s.sessionType];
  const att = attendanceMeta(s);
  const selectable = isSelectable(s);
  

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={() => onPress(s)}
      onLongPress={onLongPress ? () => onLongPress(s) : undefined}
      delayLongPress={350}
    >
      <View
        style={[
          styles.sessionRow,
          s.sessionType === "cancel" && styles.sessionRowCancelled,
          selected && styles.sessionRowSelected,
          selectMode && !selectable && { opacity: 0.45 },
        ]}
      >
      {selectMode ? (
          <Checkbox checked={selected} disabled={!selectable} />
        ):""}
        <View
          style={[
            styles.sessionBar,
            {
              backgroundColor:
                s.sessionType === "cancel"
                  ? "#EF4444"
                  : spec?.color || "#0B4A6F",
            },
          ]}
        />
        <View style={{ flex: 1 }}>
          <Text style={[styles.sessionTime, isInactive(s) && styles.struck]}>
            {timeRange(s)}
          </Text>
          <Text style={styles.sessionSub} numberOfLines={1}>
            {isCustom ? "Appointment" : s.batchName}
          </Text>
          <Text style={styles.sessionMeta} numberOfLines={1}>
            with {s.therapistName}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: wp(4) }}>
          {isCustom && s.isMultiChild && (
            <View style={[styles.chip, { backgroundColor: "#E0F2FE" }]}>
              <Text style={[styles.chipText, { color: "#0369A1" }]}>
                Shared ({s.childrenCount})
              </Text>
            </View>
          )}
          {att && (
            <View style={[styles.chip, { backgroundColor: att.bg }]}>
              <Text style={[styles.chipText, { color: att.color }]}>
                {truncateText(att.label)}
              </Text>
            </View>
          )}
          {tm && (
            <View style={[styles.chip, { backgroundColor: tm.bg }]}>
              <Text style={[styles.chipText, { color: tm.color }]}>
                {truncateText(tm.label)}
              </Text>
            </View>
          )}
          {spec && (
            <View style={[styles.chip, { backgroundColor: spec.bg }]}>
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[styles.chipText, { color: spec.color }]}
              >
                {truncateText(spec.label)}
              </Text>
            </View>
          )}
        </View>
        <Feather name="chevron-right" size={fontSize(18)} color="#94A3B8" />
      </View>
    </TouchableOpacity>
  );
}
function ActionRow({ icon, bg, color, title, sub, onPress, disabled }) {
  return (
    <TouchableOpacity
      style={[styles.actionItem, disabled && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled}
    >
      <View style={[styles.actionIcon, { backgroundColor: bg }]}>
        <Feather name={icon} size={fontSize(18)} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={[
            styles.actionItemTitle,
            { color: color === "#7E22CE" ? "#0F172A" : color },
          ]}
        >
          {title}
        </Text>
        <Text style={styles.actionItemSub}>{sub}</Text>
      </View>
      <Feather name="chevron-right" size={fontSize(18)} color="#94A3B8" />
    </TouchableOpacity>
  );
}

export default function ChildScheduleScreen({ navigation, route }) {
  const { childId, childName, isActive } = route.params || {};
  const insets = useSafeAreaInsets();

  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [services, setServices] = useState([]);

  const [tab, setTab] = useState("upcoming");
  const [pastLimit, setPastLimit] = useState(PAGE);
  const [detail, setDetail] = useState(null);
  const [acting, setActing] = useState(false);
  const [postponeTarget, setPostponeTarget] = useState(null);

  // enroll modal
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [optLoading, setOptLoading] = useState(false);
  const [pickedBatch, setPickedBatch] = useState(null);
  const [enrolling, setEnrolling] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [postponeQueue, setPostponeQueue] = useState([]);

  const load = useCallback(
    async (isRefresh = false) => {
      try {
        isRefresh ? setRefreshing(true) : setLoading(true);
        const res = await getChildSchedule(childId);
        if (res?.success) setData(res.data);
        else
          Alert.alert("Error", res?.message || "Could not load the schedule.");
      } catch (e) {
        Alert.alert(
          "Error",
          e?.response?.data?.message || "Could not load the schedule.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [childId],
  );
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
  }, []);
  const specMeta = useCallback(
    (id) => {
      return (
        services.find((service) => service.id === id) || {
          label: id,
          bg: "#E0F2FE",
          color: "#0B4A6F",
        }
      );
    },
    [services],
  );

  useFocusEffect(
    useCallback(() => {
      if (childId) load();
    }, [childId, load]),
  );

  // batches the child can join
  useEffect(() => {
    if (!enrollOpen) return undefined;
    let alive = true;
    setOptLoading(true);
    setOptions([]);
    setPickedBatch(null);
    (async () => {
      try {
        const res = await getChildBatchOptions(childId);
        if (alive) setOptions(res?.data || []);
      } catch (e) {
        if (alive)
          Alert.alert(
            "Error",
            e?.response?.data?.message || "Could not load batches.",
          );
      } finally {
        if (alive) setOptLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [enrollOpen, childId]);

  const today = data?.today || dateToKey(new Date());
  const upcoming = data?.upcoming || [];
  const selectableUpcoming = upcoming.filter(isSelectable);
  const past = data?.past || [];
  const batches = data?.batches || [];
  const stats = data?.stats || {
    present: 0,
    absent: 0,
    notMarked: 0,
    total: 0,
  };
  const child = data?.child;
  const isChildActive = (child?.isActive ?? isActive ?? true) !== false;

  const marked = stats.present + stats.absent;
  const rate =
    marked > 0 ? `${Math.round((stats.present / marked) * 100)}%` : "-";
  const activeUpcoming = upcoming.filter((s) => !isInactive(s));

  const relLabel = (key) => {
    if (key === today) return "Today";
    const t = keyToDate(today);
    t.setDate(t.getDate() + 1);
    return key === dateToKey(t) ? "Tomorrow" : null;
  };

  const goCustom = () =>
    navigation.navigate("ChildCustomAppointment", { childId, childName });

  const enroll = async () => {
    if (!pickedBatch || enrolling) return;
    setEnrolling(true);
    try {
      const res = await updateBatchChildren(pickedBatch, {
        addChildIds: [childId],
      });
      if (!res?.success)
        return Alert.alert(
          "Could not enroll",
          res?.message || "Please try again.",
        );
      const skipped = res.data?.skippedSessions || 0;
      setEnrollOpen(false);
      await load();
      Alert.alert(
        "Enrolled",
        skipped
          ? `Added to the upcoming sessions. ${skipped} session(s) were skipped because the child is already booked at that time.`
          : "Added to every upcoming session of this batch.",
      );
    } catch (e) {
      Alert.alert(
        "Could not enroll",
        e?.response?.data?.message || "Please try again.",
      );
    } finally {
      setEnrolling(false);
    }
  };

  const removeFromBatch = (b) =>
    Alert.alert(
      "Remove from batch",
      `Remove ${
        data?.child?.fullName || "this child"
      } from ${b.batchName}? Their upcoming pending sessions in this batch will be deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              setRemovingId(String(b._id));
              const res = await updateBatchChildren(b._id, {
                removeChildIds: [childId],
              });
              if (!res?.success)
                return Alert.alert(
                  "Could not remove",
                  res?.message || "Please try again.",
                );
              await load();
            } catch (e) {
              Alert.alert(
                "Could not remove",
                e?.response?.data?.message || "Please try again.",
              );
            } finally {
              setRemovingId(null);
            }
          },
        },
      ],
    );

  const confirmAction = ({ title, message, confirmText, call, success }) =>
    Alert.alert(title, message, [
      { text: "Keep", style: "cancel" },
      {
        text: confirmText,
        style: "destructive",
        onPress: async () => {
          try {
            setActing(true);
            const res = await call();
            if (!res?.success)
              return Alert.alert(
                "Could not complete",
                res?.message || "Please try again.",
              );
            setDetail(null);
            await load(1, "reset");
            Alert.alert("Done", success);
          } catch (e) {
            Alert.alert(
              "Could not complete",
              e?.response?.data?.message || "Please try again.",
            );
          } finally {
            setActing(false);
          }
        },
      },
    ]);

  const cancelAppointment = (s) => {
    if (!childId) return;
    confirmAction({
      title: "Cancel appointment",
      message: `Cancel the appointment on ${prettyFull(s.date)}? It stays in the list as cancelled.`,
      confirmText: "Cancel appointment",
      call: () => cancelChildCustomAppointment(childId, s.id),
      success: "Appointment cancelled.",
    });
  };

  const deleteAppointment = (s) => {
    if (!childId) return;
    confirmAction({
      title: "Delete appointment",
      message: `Permanently delete the appointment on ${prettyFull(s.date)}?`,
      confirmText: "Delete",
      call: () => deleteChildCustomAppointment(childId, s.id),
      success: "Appointment deleted.",
    });
  };

  const postponeAppointment = (s) => {
    setDetail(null);
    setTimeout(() => setPostponeTarget(s), Platform.OS === "ios" ? 400 : 0);
  };

  if (loading) {
    return (
      <View style={styles.main}>
        <View style={styles.centerFill}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </View>
    );
  }

  const detailAtt = detail ? attendanceMeta(detail) : null;
  const exitSelect = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };

  const toggleOne = (id) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const toggleDate = (items) => {
    const ids = items.filter(isSelectable).map((s) => s.id);
    if (!ids.length) return;
    const allOn = ids.every((id) => selectedIds.includes(id));
    setSelectedIds((prev) =>
      allOn
        ? prev.filter((id) => !ids.includes(id))
        : [...new Set([...prev, ...ids])],
    );
  };

  const toggleAll = () => {
    const ids = selectableUpcoming.map((s) => s.id);
    setSelectedIds(selectedIds.length === ids.length ? [] : ids);
  };

  const onRowPress = (s) => {
    if (!selectMode) return setDetail(s);
    if (isSelectable(s)) toggleOne(s.id);
  };

  const onRowLongPress = (s) => {
    if (tab !== "upcoming" || !isSelectable(s)) return;
    setSelectMode(true);
    setSelectedIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
  };

  const bulkReschedule = () => {
    const list = upcoming
      .filter((s) => selectedIds.includes(s.id))
      .map((s) => ({
        id: s.id,
        childId,
        childName: child?.fullName || childName,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        therapistId: s.therapistId,
        therapistName: s.therapistName,
        speciality: s.speciality,
      }));
    if (!list.length) return;
    navigation.navigate("RescheduleAppointments", {
      source: "child",
      name: child?.fullName || childName,
      appointments: list,
    });
    exitSelect();
  };
  const bulkCancel = () => {
    if (!selectedIds.length) return;
    Alert.alert(
      "Cancel appointments",
      `Cancel ${selectedIds.length} appointment(s)? They stay in the list as cancelled.`,
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Cancel appointments",
          style: "destructive",
          onPress: async () => {
            try {
              setActing(true);
              const res = await bulkCancelAppointments(
                selectedIds.map((id) => ({ childId, appointmentId: id })),
              );
              const failed = res?.data?.failed ?? selectedIds.length;
              exitSelect();
              await load();
              Alert.alert(
                failed ? "Partly done" : "Done",
                failed
                  ? `${selectedIds.length - failed} cancelled, ${failed} failed.`
                  : "Appointments cancelled.",
              );
            } catch (e) {
              Alert.alert("Could not cancel", e?.response?.data?.message || "Please try again.");
            } finally {
              setActing(false);
            }
          },
        },
      ],
    );
  };
  
  return (
    <View style={styles.main}>
      {selectMode && (
        <View style={styles.selectBar}>
          <TouchableOpacity onPress={exitSelect} hitSlop={10}>
            <Feather name="x" size={fontSize(22)} color="#0F172A" />
          </TouchableOpacity>
          <Text style={styles.selectCount}>{selectedIds.length} selected</Text>
          <TouchableOpacity onPress={toggleAll}>
            <Text style={styles.selectAll}>
              {selectedIds.length === selectableUpcoming.length ? "Clear" : "Select all"}
            </Text>
          </TouchableOpacity>
        </View>
      )}
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            colors={[colors.primary]}
          />
        }
      >
        {/* summary */}
        <View style={styles.summary}>
          <Text style={styles.title}>
            {child?.fullName || childName || "Child"}
          </Text>
          {!!child?.fatherName && (
            <Text style={styles.subtitle}>Parent: {child.fatherName}</Text>
          )}

          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{rate}</Text>
              <Text style={styles.statLabel}>Attendance</Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>{activeUpcoming.length}</Text>
              <Text style={styles.statLabel}>Upcoming</Text>
            </View>
            {/* <View style={styles.statDivider} />
            <View style={styles.stat}>
              <Text style={styles.statValue}>{batches.length}</Text>
              <Text style={styles.statLabel}>Batches</Text>
            </View> */}
          </View>

          <Text style={styles.statNote}>
            Last {data?.pastDays || 90} days: {stats.present} attended ·{" "}
            {stats.absent} absent · {stats.notMarked} not marked
          </Text>

          {/* <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, !isChildActive && styles.disabledBtn]}
              disabled={!isChildActive}
              onPress={() => setEnrollOpen(true)}
            >
              <Feather name="layers" size={fontSize(16)} color="#FFFFFF" />
              <Text style={styles.primaryText}>Enroll in batch</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryBtn, !isChildActive && styles.disabledOutlineBtn]}
              disabled={!isChildActive}
              onPress={goCustom}
            >
              <Feather name="plus" size={fontSize(16)} color={isChildActive ? colors.primary : "#94A3B8"} />
              <Text style={[styles.secondaryText, !isChildActive && { color: "#94A3B8" }]}>
                Appointment
              </Text>
            </TouchableOpacity>
          </View> */}

          {!isChildActive && (
            <View style={styles.inactiveNotice}>
              <Feather name="info" size={fontSize(14)} color="#B91C1C" />
              <Text style={styles.inactiveNoticeText}>
                This child is inactive. Activate them to enroll or book
                appointments.
              </Text>
            </View>
          )}
        </View>

        {/* tabs */}
        <View style={styles.tabs}>
          {TABS.map((t) => (
            <TouchableOpacity
              key={t.id}
              style={[styles.tab, tab === t.id && styles.tabActive]}
              onPress={() => { setTab(t.id); exitSelect(); }}
            >
              <Text
                style={[styles.tabText, tab === t.id && styles.tabTextActive]}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        {tab === "upcoming" && !selectMode && selectableUpcoming.length > 0 && (
          <View style={styles.selectHintRow}>
            <Text style={styles.hint} numberOfLines={2}>
              Long-press an appointment to select several.
            </Text>
            <TouchableOpacity onPress={() => setSelectMode(true)}>
              <Text style={[styles.selectAll,{marginTop:-13}]}>Select</Text>
            </TouchableOpacity>
          </View>
        )}
        {/* ---------- UPCOMING ---------- */}
        {tab === "upcoming" &&
          (upcoming.length === 0 ? (
            <View style={styles.empty}>
              <Feather name="calendar" size={fontSize(34)} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No upcoming sessions</Text>
              <Text style={styles.emptySub}>Create a appointment.</Text>
            </View>
          ) : (
            groupByDate(upcoming).map((g) => (
              <View key={g.date} style={styles.dayGroup}>
                <View style={styles.dayHeader}>
                  {selectMode && (
                    <TouchableOpacity onPress={() => toggleDate(g.items)}>
                      <Checkbox
                        checked={
                          g.items.filter(isSelectable).length > 0 &&
                          g.items.filter(isSelectable).every((s) => selectedIds.includes(s.id))
                        }
                        disabled={!g.items.some(isSelectable)}
                      />
                    </TouchableOpacity>
                  )}
                  <Text style={styles.dayTitle}>{prettyDay(g.date)}</Text>
                  {relLabel(g.date) && <Text style={styles.dayRel}>{relLabel(g.date)}</Text>}
                </View>
                {g.items.map((s) => (
                  <SessionRow
                    key={s.id}
                    s={s}
                    onPress={onRowPress}
                    onLongPress={onRowLongPress}
                    specMeta={specMeta}
                    selectMode={selectMode}
                    selected={selectedIds.includes(s.id)}
                  />
                ))}
              </View>
            ))
          ))}

        {/* ---------- PAST ---------- */}
        {tab === "past" &&
          (past.length === 0 ? (
            <View style={styles.empty}>
              <Feather name="clock" size={fontSize(34)} color="#94A3B8" />
              <Text style={styles.emptyTitle}>No past sessions</Text>
              <Text style={styles.emptySub}>
                Showing the last {data?.pastDays || 90} days.
              </Text>
            </View>
          ) : (
            <>
              <Text style={styles.hint}>
                Showing the last {data?.pastDays || 90} days.
              </Text>
              {groupByDate(past.slice(0, pastLimit)).map((g) => (
                <View key={g.date} style={styles.dayGroup}>
                  <View style={styles.dayHeader}>
                    <Text style={styles.dayTitle}>{prettyDay(g.date)}</Text>
                  </View>
                  {g.items.map((s) => (
                    <SessionRow key={s.id} s={s} onPress={setDetail} specMeta={specMeta} />
                  ))}
                </View>
              ))}
              {past.length > pastLimit && (
                <TouchableOpacity
                  style={styles.moreBtn}
                  onPress={() => setPastLimit((n) => n + PAGE)}
                >
                  <Text style={styles.moreBtnText}>
                    Show more ({past.length - pastLimit} left)
                  </Text>
                </TouchableOpacity>
              )}
            </>
          ))}

        {/* ---------- BATCHES ---------- */}
        {/* {tab === "batches"
          && (batches.length === 0
            ? (
              <View style={styles.empty}>
                <Feather name="layers" size={fontSize(34)} color="#94A3B8" />
                <Text style={styles.emptyTitle}>Not in any batch</Text>
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 12 }, !isChildActive && styles.disabledBtn]}
                  disabled={!isChildActive}
                  onPress={() => setEnrollOpen(true)}
                >
                  <Text style={styles.primaryText}>Enroll in batch</Text>
                </TouchableOpacity>
              </View>
            )
            : (
              batches.map((b) => (
                <View key={b._id} style={styles.card}>
                  <View style={styles.cardHeadRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{b.batchName}</Text>
                      <Text style={styles.sessionSub}>
                        {prettyFull(String(b.dateFrom).slice(0, 10))} to {prettyFull(String(b.dateTo).slice(0, 10))}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.iconBtn, !isChildActive && { opacity: 0.4 }]}
                      disabled={!isChildActive || removingId === String(b._id)}
                      onPress={() => removeFromBatch(b)}
                    >
                      {removingId === String(b._id)
                        ? <ActivityIndicator size="small" color="#EF4444" />
                        : <Feather name="user-minus" size={fontSize(16)} color="#EF4444" />}
                    </TouchableOpacity>
                  </View>
                  <View style={styles.chipRow}>
                    {asList(b.speciality).map((id) => {
                      const m = specMeta(id);
                      return (
                        <View key={id} style={[styles.chip, { backgroundColor: m.bg }]}>
                          <Text style={[styles.chipText, { color: m.color }]}>{m.label}</Text>
                        </View>
                      );
                    })}
                    <View style={[styles.chip, { backgroundColor: "#F1F5F9" }]}>
                      <Text style={[styles.chipText, { color: "#475569" }]}>
                        {b.childCount}/{b.maxChild} children
                      </Text>
                    </View>
                  </View>
                </View>
              ))
            ))} */}
      </ScrollView>

      {/* session details */}
      <Modal
        style={{ paddingBottom: insets.bottom }}
        visible={!!detail}
        transparent
        animationType="slide"
        onRequestClose={() => setDetail(null)}
      >
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            {detail && (
              <>
                <View style={styles.sheetHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sheetTitle}>
                      {prettyFull(detail.date)}
                    </Text>
                    <Text style={styles.sheetSub}>
                      {timeRange(detail)} ·{" "}
                      {mins(detail.endTime) - mins(detail.startTime)} min
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setDetail(null)}>
                    <Feather name="x" size={fontSize(22)} color="#64748B" />
                  </TouchableOpacity>
                </View>

                <View style={styles.chipRow}>
                  {detail.speciality && (
                    <View
                      style={[
                        styles.chip,
                        { backgroundColor: specMeta(detail.speciality).bg },
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: specMeta(detail.speciality).color },
                        ]}
                      >
                        {specMeta(detail.speciality).label}
                      </Text>
                    </View>
                  )}
                  <View
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          TYPE_META[detail.sessionType]?.bg || "#F1F5F9",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color:
                            TYPE_META[detail.sessionType]?.color || "#475569",
                        },
                      ]}
                    >
                      {TYPE_META[detail.sessionType]?.label || "Regular"}
                    </Text>
                  </View>
                </View>

                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Therapist</Text>
                  <Text style={styles.detailValue}>{detail.therapistName}</Text>
                </View>
                {detail.type !== "custom" && (
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Batch</Text>
                    <Text style={styles.detailValue}>{detail.batchName}</Text>
                  </View>
                )}
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Attendance</Text>
                  {detailAtt ? (
                    <View
                      style={[styles.chip, { backgroundColor: detailAtt.bg }]}
                    >
                      <Text
                        style={[styles.chipText, { color: detailAtt.color }]}
                      >
                        {detailAtt.label}
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.detailValue}>
                      {isInactive(detail) ? "-" : "Not started yet"}
                    </Text>
                  )}
                </View>

                {detail.type === "custom" && (
                  <View style={{ marginTop: 14 }}>
                    {detail.canPostpone ||
                    detail.canCancel ||
                    !detail.isPast ? (
                      <>
                        <Text style={styles.sheetSection}>Actions</Text>
                        {detail.canPostpone && (
                          <ActionRow
                            icon="calendar"
                            bg="#F3E8FF"
                            color="#7E22CE"
                            disabled={acting}
                            title="Postpone"
                            sub="Choose a new date and available time"
                            onPress={() => postponeAppointment(detail)}
                          />
                        )}
                        {detail.canCancel && (
                          <ActionRow
                            icon="x-circle"
                            bg="#FEF3C7"
                            color="#B45309"
                            disabled={acting}
                            title="Cancel appointment"
                            sub="Keep it in history as cancelled"
                            onPress={() => cancelAppointment(detail)}
                          />
                        )}
                        {!detail.isPast && (
                          <ActionRow
                            icon="trash-2"
                            bg="#FEE2E2"
                            color="#DC2626"
                            disabled={acting}
                            title="Delete"
                            sub="Remove this appointment completely"
                            onPress={() => deleteAppointment(detail)}
                          />
                        )}
                        {acting && (
                          <ActivityIndicator
                            color={colors.primary}
                            style={{ marginTop: 10 }}
                          />
                        )}
                      </>
                    ) : (
                      <View style={styles.pastInfo}>
                        <Feather
                          name="lock"
                          size={fontSize(18)}
                          color="#64748B"
                        />
                        <Text style={styles.pastInfoText}>
                          This is a past appointment and can no longer be
                          changed.
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>
      {selectMode ? (
        <View style={[styles.bulkBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity
            style={[styles.bulkBtn, styles.bulkResched, !selectedIds.length && styles.bulkOff]}
            disabled={!selectedIds.length || acting}
            onPress={bulkReschedule}
          >
            <Feather name="calendar" size={fontSize(16)} color="#7E22CE" />
            <Text style={[styles.bulkText, { color: "#7E22CE" }]}>Reschedule</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.bulkBtn, styles.bulkCancel, !selectedIds.length && styles.bulkOff]}
            disabled={!selectedIds.length || acting}
            onPress={bulkCancel}
          >
            {acting ? (
              <ActivityIndicator color="#B91C1C" />
            ) : (
              <>
                <Feather name="x-circle" size={fontSize(16)} color="#B91C1C" />
                <Text style={[styles.bulkText, { color: "#B91C1C" }]}>Cancel</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity style={styles.fab} activeOpacity={0.85} onPress={goCustom}>
          <Feather name="plus" size={fontSize(30)} color="#FFFFFF" />
        </TouchableOpacity>
      )}
      <PostponeCustomModal
        visible={!!postponeTarget}
        childId={childId}
        appointment={postponeTarget}
        onClose={() => setPostponeTarget(null)}
        onDone={() => {
          setPostponeTarget(null);
          load(1, "reset");
        }}
      />

      {/* enroll in batch */}
      {/* <Modal
        style={{ paddingBottom: insets.bottom }}
        visible={enrollOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setEnrollOpen(false)}
      >
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>Enroll in batch</Text>
                <Text style={styles.sheetSub}>They join every upcoming session of the batch.</Text>
              </View>
              <TouchableOpacity onPress={() => setEnrollOpen(false)}>
                <Feather name="x" size={fontSize(22)} color="#64748B" />
              </TouchableOpacity>
            </View>

            {optLoading
              ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
              : (
                <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                  {options.length === 0 && (
                    <Text style={styles.muted}>
                      No open batches available. Batches that ended or are full are hidden.
                    </Text>
                  )}
                  {options.map((b) => {
                    const on = pickedBatch === b._id;
                    return (
                      <TouchableOpacity
                        key={b._id}
                        style={[styles.pickRow, on && styles.pickRowOn]}
                        onPress={() => setPickedBatch(b._id)}
                      >
                        <View style={[styles.radio, on && styles.radioOn]}>
                          {on && <View style={styles.radioDot} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cardTitle}>{b.batchName}</Text>
                          <Text style={styles.sessionSub}>
                            {prettyFull(String(b.dateFrom).slice(0, 10))} to {prettyFull(String(b.dateTo).slice(0, 10))}
                          </Text>
                          <View style={styles.chipRow}>
                            {asList(b.speciality).map((id) => {
                              const m = specMeta(id);
                              return (
                                <View key={id} style={[styles.chip, { backgroundColor: m.bg }]}>
                                  <Text style={[styles.chipText, { color: m.color }]}>{m.label}</Text>
                                </View>
                              );
                            })}
                            <View style={[styles.chip, { backgroundColor: "#F1F5F9" }]}>
                              <Text style={[styles.chipText, { color: "#475569" }]}>
                                {b.remaining} spot{b.remaining === 1 ? "" : "s"} left
                              </Text>
                            </View>
                          </View>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

            <TouchableOpacity
              style={[styles.primaryBtn, styles.fullBtn, (!pickedBatch || enrolling) && { opacity: 0.5 }]}
              disabled={!pickedBatch || enrolling}
              onPress={enroll}
            >
              {enrolling
                ? <ActivityIndicator color="#FFFFFF" />
                : <Text style={styles.primaryText}>{pickedBatch ? "Enroll" : "Select a batch"}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal> */}
    </View>
  );
}

const styles = StyleSheet.create({
  main: { flex: 1, backgroundColor: "#F8FAFC" },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center" },
  content: { padding: wp(16), paddingBottom: hp(24) },

  summary: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(18),
    padding: wp(16),
    marginBottom: hp(14),
  },
  title: {
    fontSize: fontSize(19),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  subtitle: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: wp(6),
    marginTop: 8,
    marginBottom: hp(7),
  },
  chip: {
    borderRadius: wp(20),
    paddingHorizontal: wp(10),
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  chipText: { fontSize: fontSize(11), fontFamily: fonts.semiBold },

  statsRow: {
    flexDirection: "row",
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  stat: { flex: 1, alignItems: "center" },
  statValue: {
    fontSize: fontSize(18),
    fontFamily: fonts.semiBold,
    color: "#0B4A6F",
  },
  statLabel: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  statDivider: { width: 1, backgroundColor: "#F1F5F9" },
  statNote: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    textAlign: "center",
    marginTop: 10,
  },

  actionRow: { flexDirection: "row", gap: wp(10), marginTop: 14 },
  primaryBtn: {
    flex: 1,
    height: hp(44),
    borderRadius: wp(12),
    backgroundColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: wp(8),
    paddingHorizontal: wp(14),
  },
  primaryText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },
  secondaryBtn: {
    flex: 1,
    height: hp(44),
    borderRadius: wp(12),
    borderWidth: 1.5,
    borderColor: colors.primary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: colors.primary,
    lineHeight: 17,
  },
  fullBtn: { flex: 0, marginTop: 14, height: 48 },

  tabs: {
    flexDirection: "row",
    backgroundColor: "#E2E8F0",
    borderRadius: wp(12),
    padding: wp(4),
    marginBottom: hp(14),
  },
  tab: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: wp(9),
    alignItems: "center",
  },
  tabActive: { backgroundColor: "#FFFFFF" },
  tabText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#64748B",
  },
  tabTextActive: { color: "#0B4A6F" },

  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(18),
    padding: wp(16),
    marginBottom: hp(12),
  },
  cardHeadRow: { flexDirection: "row", alignItems: "flex-start", gap: wp(10) },
  cardTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  muted: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginVertical: 12,
  },
  hint: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginBottom: hp(10),
  },
  iconBtn: {
    width: wp(32),
    height: hp(32),
    borderRadius: wp(10),
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },

  dayGroup: { marginBottom: hp(14) },
  dayHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    marginBottom: hp(6),
    paddingHorizontal: wp(2),
  },
  dayTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  dayRel: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(14),
    padding: wp(12),
    marginBottom: hp(6),
    gap: wp(12),
  },
  sessionRowCancelled: { backgroundColor: "#FFF7F7" },
  sessionBar: { width: 4, alignSelf: "stretch", borderRadius: wp(2) },
  sessionTime: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  struck: { textDecorationLine: "line-through", color: "#94A3B8" },
  sessionSub: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  sessionMeta: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginTop: 3,
  },

  moreBtn: { alignItems: "center", paddingVertical: 12 },
  moreBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  empty: { alignItems: "center", paddingVertical: 40, gap: wp(6) },
  emptyTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: "#334155",
    marginTop: 6,
  },
  emptySub: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    textAlign: "center",
    paddingHorizontal: wp(30),
  },

  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    padding: wp(20),
    paddingBottom: 28,
    maxHeight: "88%",
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: hp(6),
  },
  sheetTitle: {
    fontSize: fontSize(19),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  sheetSub: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },

  detailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  detailLabel: {
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#64748B",
  },
  detailValue: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    maxWidth: "65%",
    textAlign: "right",
  },
  dangerBtn: {
    marginTop: 14,
    height: hp(46),
    borderRadius: wp(12),
    borderWidth: 1.5,
    borderColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
  },
  dangerText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#EF4444",
  },

  pickRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: wp(12),
    padding: wp(12),
    marginTop: 8,
    borderRadius: wp(14),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
  },
  pickRowOn: { borderColor: "#0B4A6F" },
  radio: {
    width: 20,
    height: 20,
    borderRadius: wp(10),
    borderWidth: 2,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  radioOn: { borderColor: "#0B4A6F" },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: wp(5),
    backgroundColor: "#0B4A6F",
  },
  disabledBtn: { backgroundColor: "#CBD5E1" },
  disabledOutlineBtn: { borderColor: "#CBD5E1" },
  inactiveNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    marginTop: 12,
    padding: wp(10),
    borderRadius: wp(10),
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  inactiveNoticeText: {
    flex: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#B91C1C",
  },
  fab: {
    position: "absolute",
    right: 18,
    bottom: 10,
    width: wp(56),
    height: hp(56),
    borderRadius: wp(16),
    backgroundColor: colors.primary,
    justifyContent: "center",
    alignItems: "center",
    elevation: 6,
    shadowColor: "#0d162b",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.5,
    shadowRadius: 5,
  },
  actionItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    gap: 12,
  },
  actionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  actionItemTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  actionItemSub: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  pastInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderRadius: 12,
    padding: 12,
  },
  pastInfoText: {
    flex: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
  },
  checkbox: {
    width: 22, height: 22, borderRadius: 7,
    borderWidth: 2, borderColor: "#CBD5E1",
    alignItems: "center", justifyContent: "center",
  },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  sessionRowSelected: { borderWidth: 1.5, borderColor: colors.primary, backgroundColor: "#F0F9FF" },
  selectBar: {
    flexDirection: "row", alignItems: "center", gap: wp(12),
    paddingHorizontal: wp(16), paddingVertical: hp(12),
    backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#E2E8F0",
  },
  selectCount: { flex: 1, fontSize: fontSize(15), fontFamily: fonts.semiBold, color: "#0F172A" },
  selectAll: { fontSize: fontSize(13), fontFamily: fonts.semiBold, color: colors.primary },
  selectHintRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: hp(10), gap: wp(10) },
  bulkBar: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    flexDirection: "row", gap: wp(10),
    paddingHorizontal: wp(16), paddingTop: 12,
    backgroundColor: "#FFFFFF", borderTopWidth: 1, borderTopColor: "#E2E8F0",
    elevation: 10,
  },
  bulkBtn: { flex: 1, height: hp(46), borderRadius: wp(12), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: wp(8) },
  bulkResched: { backgroundColor: "#F3E8FF" },
  bulkCancel: { backgroundColor: "#FEE2E2" },
  bulkOff: { opacity: 0.4 },
  bulkText: { fontSize: fontSize(14), fontFamily: fonts.semiBold },
});
