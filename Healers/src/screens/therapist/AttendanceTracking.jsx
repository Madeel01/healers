import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import Feather from '@expo/vector-icons/Feather';
import { useFocusEffect } from '@react-navigation/native';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';

import DateTimePicker from '@react-native-community/datetimepicker';
import {
  getAttendanceApi,
  getTherapistSlotOptionsApi,
  therapistCancelAppointmentsApi,
  therapistPostponeAppointmentApi,
  updateAttendanceStatusApi,
  updateTherapistAttendanceApi,
} from '../../api/therapist/api';
import { colors, fonts } from '../../styles/theme';
import {
  fontSize,
  hp,
  wp,
} from '../../utils/responsive';

const BLUE = "#075BB8";
const DARK = "#10243D";
const MUTED = "#8A9DBA";

const pad = (n) => String(n).padStart(2, "0");

const dateKey = (date) => {
  const d = new Date(date);

  return [
    d.getFullYear(),
    pad(d.getMonth() + 1),
    pad(d.getDate()),
  ].join("-");
};
const THERAPIST_LOCKED_STATUSES = ["cancel", "postpond", "postponed"];
const addDays = (date, count) =>
  new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + count,
  );

const startWeek = (date) => addDays(date, -((date.getDay() + 6) % 7));

const sameDate = (a, b) => dateKey(a) === dateKey(b);

const time12 = (time) => {
  if (!time) return "--";

  const [h, m] = String(time).split(":").map(Number);

  if (!Number.isFinite(h)) return time;

  return `${h % 12 || 12}:${pad(m || 0)} ${h >= 12 ? "PM" : "AM"}`;
};

const getMonthWeeks = (month) => {
  const lastDay = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();

  const result = [];

  for (let day = 1; day <= lastDay; day += 7) {
    result.push({
      start: day,
      end: Math.min(day + 6, lastDay),
      label: `Week ${result.length + 1}`,
    });
  }

  return result;
};

const getAppointmentDateTime = (item) => {
  const cleanDate = String(item?.date || "").slice(0, 10);
  const [year, month, day] = cleanDate.split("-").map(Number);
  const [hours, minutes] = String(item?.startTime || "00:00")
    .split(":")
    .map(Number);

  return new Date(year, (month || 1) - 1, day || 1, hours || 0, minutes || 0, 0, 0);
};

const getCurrentWeekRangeKeys = (refDate = new Date()) => {
  const d = new Date(refDate);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    weekStartKey: dateKey(monday),
    weekEndKey: dateKey(sunday),
  };
};

const formatAttendanceDate = (dateString) => {
  if (!dateString) return "--";

  const [year, month, day] = dateString
    .slice(0, 10)
    .split("-")
    .map(Number);

  const date = new Date(year, month - 1, day);

  return date.toLocaleDateString("en-US", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export default function AttendanceTrackingScreen({ route }) {
  const [mode, setMode] = useState(
    route?.params?.filterType === "today"
      ? "Today"
      : "Week",
  );
  const attendanceType = route?.params?.attendanceType === "therapist"
    ? "therapist"
    : "child";

  const [selectedDate, setSelectedDate] = useState(
    new Date(),
  );

  const [month, setMonth] = useState(() => {
    const today = new Date();

    return new Date(
      today.getFullYear(),
      today.getMonth(),
      1,
    );
  });

  const [weekIndex, setWeekIndex] = useState(
    Math.floor((new Date().getDate() - 1) / 7),
  );

  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updating, setUpdating] = useState(null);

  const [full, setFull] = useState(false);
  const [monthPicker, setMonthPicker] = useState(false);

  const [childFilterVisible, setChildFilterVisible] = useState(false);

  const [selectedChildId, setSelectedChildId] = useState(null);

  const [childSearch, setChildSearch] = useState("");

  const weeks = useMemo(
    () => getMonthWeeks(month),
    [month],
  );

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);

      const params = {
        year: selectedDate.getFullYear(),
        month: selectedDate.getMonth() + 1,
        mode: mode.toLowerCase(),
        date: dateKey(selectedDate),
        attendanceType,
      };

      const response = await getAttendanceApi(params);

      const result = response?.data?.success
        ? response.data
        : response;

      if (!result?.success) {
        throw new Error(
          result?.message
            || "Failed to fetch attendance",
        );
      }

      setRecords(result.data || []);
    } catch (error) {
      console.error("Attendance error:", error);

      Alert.alert(
        "Attendance",
        error?.response?.data?.message
          || error.message
          || "Unable to fetch attendance.",
      );
    } finally {
      setLoading(false);
    }
  }, [mode, selectedDate, attendanceType]);

  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData]),
  );

  useEffect(() => {
    if (route?.params?.filterType === "today") {
      const today = new Date();

      setMode("Today");
      setSelectedDate(today);

      setMonth(
        new Date(
          today.getFullYear(),
          today.getMonth(),
          1,
        ),
      );
    }
  }, [route?.params?.filterType]);

  const changeMode = (nextMode) => {
    setMode(nextMode);
    setFull(false);

    if (
      nextMode === "Today"
      || nextMode === "Tomorrow"
    ) {
      const date = addDays(
        new Date(),
        nextMode === "Tomorrow" ? 1 : 0,
      );

      setSelectedDate(date);

      setMonth(
        new Date(
          date.getFullYear(),
          date.getMonth(),
          1,
        ),
      );
    } else if (nextMode === "Month") {
      setWeekIndex(
        Math.floor(
          (selectedDate.getDate() - 1) / 7,
        ),
      );
    }
  };

  const chooseDate = (date) => {
    setSelectedDate(date);

    setMonth(
      new Date(
        date.getFullYear(),
        date.getMonth(),
        1,
      ),
    );

    setFull(false);
  };

  const moveMonth = (direction) => {
    const date = new Date(
      month.getFullYear(),
      month.getMonth() + direction,
      1,
    );

    setMonth(date);
    setSelectedDate(date);
    setWeekIndex(0);
  };

  const days = useMemo(() => {
    if (
      mode === "Today"
      || mode === "Tomorrow"
    ) {
      return [];
    }

    if (mode === "Week") {
      return Array.from(
        { length: 7 },
        (_, index) =>
          addDays(
            startWeek(selectedDate),
            index,
          ),
      );
    }

    const week = weeks[
      Math.min(weekIndex, weeks.length - 1)
    ];

    if (!week) return [];

    return Array.from(
      {
        length: week.end - week.start + 1,
      },
      (_, index) =>
        new Date(
          month.getFullYear(),
          month.getMonth(),
          week.start + index,
        ),
    );
  }, [
    mode,
    selectedDate,
    month,
    weekIndex,
    weeks,
  ]);

  const childOptions = useMemo(() => {
    const map = new Map();

    records.forEach((item) => {
      if (!map.has(item.childId)) {
        map.set(item.childId, {
          childId: item.childId,
          childName: item.childName,
        });
      }
    });

    return Array.from(map.values()).sort(
      (a, b) =>
        a.childName.localeCompare(
          b.childName,
        ),
    );
  }, [records]);

  const filteredModalChildren = useMemo(() => {
    const search = childSearch
      .trim()
      .toLowerCase();

    return childOptions.filter((item) =>
      item.childName
        .toLowerCase()
        .includes(search)
    );
  }, [childOptions, childSearch]);

  const filteredRecords = useMemo(() => {
    if (
      attendanceType === "therapist"
      || !selectedChildId
    ) {
      return records;
    }

    return records.filter(
      (item) => item.childId === selectedChildId,
    );
  }, [records, selectedChildId, attendanceType]);

  const shown = full
    ? filteredRecords
    : filteredRecords.slice(0, 5);

  const update = async (
    item,
    targetStatus,
  ) => {
    if (updating) return;

    const inactiveStatuses = ["cancel", "postponed", "postpond"];
    if (
      inactiveStatuses.includes(String(item.sessionType || "").toLowerCase())
      || inactiveStatuses.includes(String(item.therapistAttendance || "").toLowerCase())
    ) {
      Alert.alert("Not Allowed", "Cancelled or postponed sessions cannot be marked.");
      return;
    }

    if (
      !item.attendanceId
      || !item.appointmentId
    ) {
      return;
    }

    const appointmentDateTime = getAppointmentDateTime(item);
    const itemDateKey = String(item.date || "").slice(0, 10);
    const todayStr = dateKey(new Date());
    const { weekStartKey, weekEndKey } = getCurrentWeekRangeKeys();

    if (itemDateKey > todayStr || appointmentDateTime > new Date()) {
      Alert.alert("Not Allowed", "You cannot mark future attendance.");
      return;
    }

    if (itemDateKey < weekStartKey || itemDateKey > weekEndKey) {
      Alert.alert(
        "Not Allowed",
        "Attendance can only be updated for the current week (Monday to Sunday).",
      );
      return;
    }

    const nextStatus = item.attendanceStatus === targetStatus
      ? "Pending"
      : targetStatus;

    const updateId = `${item.attendanceId}:${item.appointmentId}:${item.childId}`;

    setUpdating(updateId);

    try {
      const response = await updateAttendanceStatusApi({
        attendanceId: item.attendanceId,
        appointmentId: item.appointmentId,
        childId: item.childId,
        status: nextStatus,
      });

      const result = response?.data?.success
        ? response.data
        : response;

      if (!result?.success) {
        throw new Error(
          result?.message
            || "Update failed",
        );
      }

      const syncedTherapistStatus = result?.therapistAttendance || null;
      setRecords((previous) =>
        previous.map((record) => {
          const sameAp =
            record.attendanceId === item.attendanceId &&
            record.appointmentId === item.appointmentId;
          if (!sameAp) return record;
          if (record.childId === item.childId) {
            return {
              ...record,
              attendanceStatus: nextStatus,
              ...(syncedTherapistStatus ? { therapistAttendance: syncedTherapistStatus } : {}),
            };
          }
          if (syncedTherapistStatus) {
            return { ...record, therapistAttendance: syncedTherapistStatus };
          }
          return record;
        })
      );
    } catch (error) {
      Alert.alert(
        "Update Failed",
        error?.response?.data?.message
          || error.message
          || "Unable to update attendance.",
      );
    } finally {
      setUpdating(null);
    }
  };

  const dayHeader = selectedDate.toLocaleDateString(
    "en-US",
    {
      weekday: "short",
      month: "long",
      day: "2-digit",
      year: "numeric",
    },
  );
  const updateTherapist = async (item, targetStatus) => {
    if (updating) return;

    if (!item.attendanceId || !item.appointmentId) return;

    const current = (item.therapistAttendance || "pending").toLowerCase();

    if (THERAPIST_LOCKED_STATUSES.includes(current)) {
      Alert.alert(
        "Not Allowed",
        "Attendance cannot be changed for a cancelled or postponed appointment.",
      );
      return;
    }

    const itemDateKey = String(item.date || "").slice(0, 10);
    const todayStr = dateKey(new Date());
    const { weekStartKey, weekEndKey } = getCurrentWeekRangeKeys();

    if (itemDateKey > todayStr || getAppointmentDateTime(item) > new Date()) {
      Alert.alert("Not Allowed", "You cannot mark future attendance.");
      return;
    }
    if (itemDateKey < weekStartKey || itemDateKey > weekEndKey) {
      Alert.alert(
        "Not Allowed",
        "Attendance can only be updated for the current week (Monday to Sunday).",
      );
      return;
    }

    // Tapping the active button again resets to pending.
    const nextStatus = current === targetStatus ? "pending" : targetStatus;

    const updateId = `${item.attendanceId}:${item.appointmentId}:therapist`;

    setUpdating(updateId);

    try {
      const response = await updateTherapistAttendanceApi({
        attendanceId: item.attendanceId,
        appointmentId: item.appointmentId,
        status: nextStatus,
      });

      const result = response?.data?.success ? response.data : response;

      if (!result?.success) {
        throw new Error(result?.message || "Update failed");
      }

      setRecords((previous) =>
        previous.map((record) =>
          record.attendanceId === item.attendanceId
            && record.appointmentId === item.appointmentId
            ? { ...record, therapistAttendance: nextStatus }
            : record
        )
      );
    } catch (error) {
      Alert.alert(
        "Update Failed",
        error?.response?.data?.message
          || error.message
          || "Unable to update attendance.",
      );
    } finally {
      setUpdating(null);
    }
  };
  const SLOT_GAPS = [15, 30, 45, 60];
  const [selectMode, setSelectMode] = useState(false);
  const [selectedMap, setSelectedMap] = useState({}); // appointmentId -> item
  const [bulkBusy, setBulkBusy] = useState(false);

  // Postpone + Create Alternate modal state
  const [postponeTarget, setPostponeTarget] = useState(null);
  const [newDate, setNewDate] = useState(null); // "YYYY-MM-DD"
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [slotGap, setSlotGap] = useState(60);
  const [slotState, setSlotState] = useState({ slots: [], loading: false, message: "" });
  const [pickedSlot, setPickedSlot] = useState(null);

  const selectedItems = Object.values(selectedMap);
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedMap({});
  };

  const canManageSession = (item) => {
    const st = String(item?.therapistAttendance || "pending").toLowerCase();
    if (["cancel", "postponed", "postpond"].includes(st)) return false;
    return String(item?.date || "").slice(0, 10) >= dateKey(new Date());
  };

  const selectionKeyOf = (item) =>
    `${String(item?.appointmentId || "")}:${item?.childId ? String(item.childId) : "all"}`;

  const toggleSelectItem = (item) => {
    if (!canManageSession(item)) return;
    const id = selectionKeyOf(item);
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = item;
      if (Object.keys(next).length === 0) setSelectMode(false);
      return next;
    });
  };

  const enterSelectMode = (item) => {
    if (!canManageSession(item)) {
      Alert.alert("Not Editable", "Past, cancelled, or postponed sessions cannot be rescheduled or cancelled.");
      return;
    }
    setSelectMode(true);
    setSelectedMap({ [selectionKeyOf(item)]: item });
  };

  // Load free slots when Postpone modal date or gap changes
  useEffect(() => {
    if (!postponeTarget || !newDate) {
      setSlotState({ slots: [], loading: false, message: "" });
      return undefined;
    }
    let alive = true;
    setPickedSlot(null);
    setSlotState({ slots: [], loading: true, message: "" });
    const [sh, sm] = String(postponeTarget.startTime || "00:00").split(":").map(Number);
    const [eh, em] = String(postponeTarget.endTime || "01:00").split(":").map(Number);
    const sessionMinutes = (eh * 60 + em) - (sh * 60 + sm);
    const targetScope = attendanceType === "therapist" ? "all" : "single";

    getTherapistSlotOptionsApi({
      appointmentId: postponeTarget.appointmentId,
      childId: postponeTarget.childId,
      ...(Array.isArray(postponeTarget.childIds) && postponeTarget.childIds.length
        ? { childIds: postponeTarget.childIds }
        : {}),
      scope: targetScope,
      date: newDate,
      sessionMinutes,
      slotGap,
    })
      .then((res) => {
        if (alive) {
          setSlotState({
            slots: res?.data?.slots || [],
            loading: false,
            message: res?.data?.reason || "",
          });
        }
      })
      .catch((e) => {
        if (alive) {
          setSlotState({
            slots: [],
            loading: false,
            message: e?.response?.data?.message || "Could not load available slots.",
          });
        }
      });

    return () => {
      alive = false;
    };
  }, [postponeTarget, newDate, slotGap, attendanceType]);

  const handleBulkCancel = () => {
    if (!selectedItems.length || bulkBusy) return;
    const isWholeSessionMode = attendanceType === "therapist";
    const hasMulti = selectedItems.some((it) => Number(it.childrenCount || 1) > 1);
    Alert.alert(
      "Cancel Session(s)",
      isWholeSessionMode && hasMulti
        ? `Cancel ${selectedItems.length} selected session(s)? This will cancel the session for ALL children in shared sessions.`
        : `Cancel ${selectedItems.length} selected session(s)?`,
      [
        { text: "No", style: "cancel" },
        {
          text: "Yes, Cancel",
          style: "destructive",
          onPress: async () => {
            try {
              setBulkBusy(true);
              const res = await therapistCancelAppointmentsApi(
                selectedItems.map((it) => ({
                  appointmentId: it.appointmentId,
                  childId: isWholeSessionMode ? null : it.childId || null,
                  scope: isWholeSessionMode ? "all" : "single",
                }))
              );
              if (!res?.success) {
                return Alert.alert("Could not cancel", res?.message || "Please try again.");
              }
              exitSelectMode();
              await fetchData();
              Alert.alert("Done", res?.message || "Session(s) cancelled.");
            } catch (e) {
              Alert.alert("Error", e?.response?.data?.message || "Failed to cancel.");
            } finally {
              setBulkBusy(false);
            }
          },
        },
      ],
    );
  };

  const openPostponeModal = () => {
    if (selectedItems.length !== 1) {
      Alert.alert("Select One Session", "Please select 1 session to postpone and create an alternate slot.");
      return;
    }
    setPostponeTarget(selectedItems[0]);
    setNewDate(String(selectedItems[0].date).slice(0, 10));
    setSlotGap(60);
    setPickedSlot(null);
  };

  const handleConfirmPostpone = async () => {
    if (!postponeTarget || !newDate || !pickedSlot || bulkBusy) return;
    const targetScope = attendanceType === "therapist" ? "all" : "single";
    try {
      setBulkBusy(true);
      const res = await therapistPostponeAppointmentApi({
        appointmentId: postponeTarget.appointmentId,
        childId: targetScope === "all" ? null : postponeTarget.childId,
        scope: targetScope,
        date: newDate,
        startTime: pickedSlot.startTime,
        endTime: pickedSlot.endTime,
        slotGap,
      });
      if (!res?.success) {
        return Alert.alert("Could not reschedule", res?.message || "Please try again.");
      }
      setPostponeTarget(null);
      exitSelectMode();
      await fetchData();
      Alert.alert(
        "Rescheduled",
        `Alternate session created for ${newDate} (${time12(pickedSlot.startTime)} - ${time12(pickedSlot.endTime)}).`,
      );
    } catch (e) {
      Alert.alert("Error", e?.response?.data?.message || "Failed to reschedule.");
    } finally {
      setBulkBusy(false);
    }
  };
  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.banner}>
          <TouchableOpacity
            onPress={() => setMonthPicker(true)}
            style={styles.bannerLeft}
          >
            <Feather
              name="calendar"
              size={fontSize(20)}
              color="#FFFFFF"
            />

            <Text
              style={styles.bannerTitle}
            >
              {month.toLocaleDateString(
                "en-US",
                {
                  month: "long",
                  year: "numeric",
                },
              )}
            </Text>

            <Feather
              name="chevron-down"
              size={fontSize(17)}
              color="#FFFFFF"
            />
          </TouchableOpacity>

          <View
            style={styles.statusHeader}
          >
            <Text
              style={styles.statusHeaderText}
            >
              Status
            </Text>
          </View>
        </View>

        {/* MODES */}

        <View style={styles.modeRow}>
          {[
            ["Today", "sun"],
            ["Tomorrow", "calendar"],
            ["Week", "check-square"],
            ["Month", "bar-chart-2"],
          ].map(([value, icon]) => (
            <TouchableOpacity
              key={value}
              onPress={() => changeMode(value)}
              style={[
                styles.modeBtn,
                mode === value
                && styles.modeActive,
              ]}
            >
              <Feather
                name={icon}
                size={fontSize(20)}
                color={mode === value
                  ? "#FFFFFF"
                  : "#60718A"}
              />

              <Text
                style={[
                  styles.modeText,
                  mode === value && {
                    color: "#FFFFFF",
                  },
                ]}
              >
                {value}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {mode === "Month" && (
          <View style={styles.weekRow}>
            {weeks.map(
              (week, index) => (
                <TouchableOpacity
                  key={index}
                  onPress={() => {
                    setWeekIndex(index);

                    chooseDate(
                      new Date(
                        month.getFullYear(),
                        month.getMonth(),
                        week.start,
                      ),
                    );
                  }}
                  style={[
                    styles.weekBtn,
                    weekIndex === index
                    && styles.weekActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.weekTitle,
                      weekIndex === index && {
                        color: "#FFFFFF",
                      },
                    ]}
                  >
                    {week.label}
                  </Text>

                  <Text
                    style={[
                      styles.weekRange,
                      weekIndex === index && {
                        color: "#DDEAFF",
                      },
                    ]}
                  >
                    {pad(week.start)} - {pad(week.end)}
                  </Text>
                </TouchableOpacity>
              ),
            )}
          </View>
        )}

        {days.length > 0 && (
          <View style={styles.daysRow}>
            {days.map((day) => {
              const selected = sameDate(
                day,
                selectedDate,
              );

              return (
                <TouchableOpacity
                  key={dateKey(day)}
                  onPress={() => chooseDate(day)}
                  style={[
                    styles.dayBtn,
                    selected
                    && styles.dayActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayName,
                      selected && {
                        color: "#DBEAFE",
                      },
                    ]}
                  >
                    {day.toLocaleDateString(
                      "en-US",
                      {
                        weekday: "short",
                      },
                    )}
                  </Text>

                  <Text
                    style={[
                      styles.dayNumber,
                      selected && {
                        color: "#FFFFFF",
                      },
                    ]}
                  >
                    {day.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View
          style={styles.sectionHeader}
        >
          <Text
            style={styles.sectionTitle}
          >
            {dayHeader}
          </Text>

          <Text style={styles.count}>
            {filteredRecords.length} Appointments
          </Text>

          {attendanceType === "child" && (
            <TouchableOpacity
              style={styles.refresh}
              onPress={() => setChildFilterVisible(true)}
            >
              <Feather
                name="sliders"
                size={fontSize(16)}
                color="#60718A"
              />
            </TouchableOpacity>
          )}
        </View>
        {!selectMode && shown.length > 0 && (
          <Text style={styles.longPressHint}>
            Tip: Long-press any upcoming or today&apos;s session to Cancel or Postpone &amp; Reschedule.
          </Text>
        )}
        {loading
          ? (
            <ActivityIndicator
              size="small"
              color={BLUE}
              style={{
                marginTop: 35,
              }}
            />
          )
          : shown.length === 0
          ? (
            <View
              style={styles.empty}
            >
              <Text
                style={styles.emptyText}
              >
                No scheduled appointments for this date
              </Text>
            </View>
          )
          : (
            
            shown.map((item) => {
              const therapistStatus = (
                item.therapistAttendance || "pending"
              ).toLowerCase();
              const itemDateStr = String(item.date || "").slice(0, 10);
              const { weekStartKey, weekEndKey } = getCurrentWeekRangeKeys();
              const isInCurrentWeek =
                itemDateStr >= weekStartKey && itemDateStr <= weekEndKey;
              const therapistLocked = THERAPIST_LOCKED_STATUSES.includes(therapistStatus);
              const therapistPresent = therapistStatus === "present";
              const therapistAbsent = therapistStatus === "absent";
              const therapistCanEdit = isInCurrentWeek && !therapistLocked;

              const therapistStatusLabel = {
                present: "Present",
                absent: "Absent",
                pending: "Pending",
                cancel: "Cancelled",
                postponed: "Postponed",
              }[therapistStatus] || "Pending";

              const therapistStatusStyle = therapistPresent
                ? styles.pillPresent
                : therapistAbsent || therapistStatus === "cancel"
                ? styles.pillAbsent
                : styles.pillPending;

              const therapistStatusColor = therapistPresent
                ? "#009D73"
                : therapistAbsent || therapistStatus === "cancel"
                ? "#E23838"
                : "#BD7400";

              const present = item.attendanceStatus === "Present";
              const absent = item.attendanceStatus === "Absent";
              const storedSessionType = String(item.sessionType || "").toLowerCase();
              const sessionType = ["cancel", "postponed", "postpond"].includes(storedSessionType)
                ? storedSessionType
                : ["cancel", "postponed", "postpond"].includes(therapistStatus)
                  ? therapistStatus
                  : storedSessionType || "regular";
              const inactiveSession = ["cancel", "postponed", "postpond"].includes(sessionType);
              const sessionLabel = {
                cancel: "Cancelled",
                postponed: "Postponed",
                postpond: "Postponed",
                alternate: "Alternate",
              }[sessionType];
              const batchLabel = item.batchName
                || (item.sessionCategory === "batch" ? "Batch Session" : null);

              const future = getAppointmentDateTime(item) > new Date();

              const profileUri = typeof item.profileImage === "string"
                ? item.profileImage
                : item.profileImage?.url;

              const rowId = `${item.attendanceId}:${item.appointmentId}:${item.childId || "therapist"}`;
              
              const isSelected = Boolean(selectedMap[selectionKeyOf(item)]);
              const manageable = canManageSession(item);

              return (
                <TouchableOpacity
                  key={rowId}
                  activeOpacity={0.9}
                  onLongPress={() => enterSelectMode(item)}
                  onPress={() => {
                    if (selectMode) toggleSelectItem(item);
                  }}
                  style={[
                    styles.childCard,
                    isSelected && styles.childCardSelected,
                  ]}
                >
                  {selectMode && (
                    <View
                      style={[
                        styles.selectCircle,
                        isSelected && styles.selectCircleOn,
                        !manageable && { opacity: 0.3 },
                      ]}
                    >
                      {isSelected && <Feather name="check" size={13} color="#FFFFFF" />}
                    </View>
                  )}
                  {profileUri
                    ? (
                      <Image
                        source={{ uri: profileUri }}
                        style={styles.avatar}
                      />
                    )
                    : (
                      <View
                        style={[
                          styles.avatar,
                          styles.avatarFallback,
                        ]}
                      >
                        <FontAwesome5 name="child" size={fontSize(25)} color="white"/>
                        {/* <Feather
                          name="user"
                          size={fontSize(23)}
                          color="#7489A2"
                        /> */}
                      </View>
                    )}

                  <View style={styles.childInfo}>
                    <Text
                      style={styles.childName}
                      numberOfLines={2}
                    >
                      {attendanceType === "therapist"
                        ? Array.isArray(item.childNames) && item.childNames.length > 1
                          ? `Shared (${item.childNames.length}): ${item.childNames.join(", ")}`
                          : `Appointment: ${item.childName}`
                        : item.isMultiChild
                          ? `${item.childName} (Shared · ${item.childrenCount})`
                          : item.childName}
                    </Text>

                    <View style={styles.childDateRow}>
                      <Feather
                        name="calendar"
                        size={fontSize(12)}
                        color="#075BB8"
                      />

                      <Text style={styles.childDate}>
                        {formatAttendanceDate(item.date)}
                      </Text>
                    </View>

                    <View style={styles.childTimeRow}>
                      <Feather
                        name="clock"
                        size={fontSize(12)}
                        color="#8A9DBA"
                      />

                      <Text style={styles.childTime}>
                        {time12(item.startTime)} - {time12(item.endTime)}
                      </Text>
                    </View>
                    {sessionLabel && sessionLabel==='Alternate' && (
                      <Text style={styles.sessionTypeLabel}>
                        {sessionLabel}{batchLabel ? ` · ${batchLabel}` : ""}
                      </Text>
                    )}
                  </View>

                  {attendanceType === "child"
                    ? (
                      <>
                        {!inactiveSession && isInCurrentWeek && (
                          <View style={styles.controls}>
                            <TouchableOpacity
                              disabled={future || !isInCurrentWeek || !!updating}
                              onPress={() => update(item, "Present")}
                              style={[
                                styles.control,
                                present && styles.presentControl,
                              ]}
                            >
                              <Feather
                                name="check"
                                size={fontSize(15)}
                                color={present ? "#FFFFFF" : "#B4C2D2"}
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              disabled={future || !isInCurrentWeek || !!updating}
                              onPress={() => update(item, "Absent")}
                              style={[
                                styles.control,
                                absent && styles.absentControl,
                              ]}
                            >
                              <Feather
                                name="x"
                                size={fontSize(15)}
                                color={absent ? "#FFFFFF" : "#B4C2D2"}
                              />
                            </TouchableOpacity>
                          </View>
                        )}

                        <View
                          style={[
                            styles.pill,
                            inactiveSession
                              ? styles.pillAbsent
                              : present
                              ? styles.pillPresent
                              : absent
                              ? styles.pillAbsent
                              : styles.pillPending,
                          ]}
                        >
                          <Text
                            style={[
                              styles.pillText,
                              {
                                color: inactiveSession
                                  ? "#E23838"
                                  : present
                                  ? "#009D73"
                                  : absent
                                  ? "#E23838"
                                  : "#BD7400",
                              },
                            ]}
                          >
                            {inactiveSession
                              ? sessionLabel
                              : future
                                ? "Not Yet"
                                : item.attendanceStatus}
                          </Text>
                        </View>
                      </>
                    )
                    : (
                      <>
                        {therapistCanEdit && (
                          <View style={styles.controls}>
                            <TouchableOpacity
                              disabled={future || !!updating}
                              onPress={() => updateTherapist(item, "present")}
                              style={[
                                styles.control,
                                therapistPresent && styles.presentControl,
                              ]}
                            >
                              <Feather
                                name="check"
                                size={fontSize(15)}
                                color={therapistPresent ? "#FFFFFF" : "#B4C2D2"}
                              />
                            </TouchableOpacity>

                            <TouchableOpacity
                              disabled={future || !!updating}
                              onPress={() => updateTherapist(item, "absent")}
                              style={[
                                styles.control,
                                therapistAbsent && styles.absentControl,
                              ]}
                            >
                              <Feather
                                name="x"
                                size={fontSize(15)}
                                color={therapistAbsent ? "#FFFFFF" : "#B4C2D2"}
                              />
                            </TouchableOpacity>
                          </View>
                        )}

                        <View style={[styles.pill, therapistStatusStyle]}>
                          <Text style={[styles.pillText, { color: therapistStatusColor }]}>
                            {future && therapistStatus === "pending"
                              ? "Not Yet"
                              : therapistStatusLabel}
                          </Text>
                        </View>
                      </>
                    )}

                  {updating === rowId && (
                    <ActivityIndicator
                      size="small"
                      color={BLUE}
                    />
                  )}
                </TouchableOpacity>
              );
            })
          )}

        {!loading
          && filteredRecords.length > 5 && (
          <TouchableOpacity
            onPress={() => setFull(!full)}
            style={styles.history}
          >
            <Text
              style={styles.historyText}
            >
              {full
                ? "Hide Full History"
                : "View Full History ›"}
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* CHILD FILTER MODAL */}

      <Modal
        transparent
        visible={childFilterVisible}
        animationType="fade"
        onRequestClose={() =>
          setChildFilterVisible(
            false,
          )}
      >
            
        <SafeAreaView style={{ flex: 1 }}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
          >
            <View
              style={styles.overlay}
            >
              <View
                style={styles.modal}
              >
                <View
                  style={styles.modalHeader}
                >
                  <Text
                    style={styles.modalTitle}
                  >
                    Filter Children
                  </Text>

                  <TouchableOpacity
                    onPress={() =>
                      setChildFilterVisible(
                        false,
                      )}
                  >
                    <Feather
                      name="x"
                      size={fontSize(22)}
                      color={DARK}
                    />
                  </TouchableOpacity>
                </View>

                <View
                  style={styles.searchBox}
                >
                  <Feather
                    name="search"
                    size={fontSize(18)}
                    color={MUTED}
                  />

                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search child name..."
                    placeholderTextColor={MUTED}
                    value={childSearch}
                    onChangeText={setChildSearch}
                  />
                </View>

                <ScrollView
                  style={{
                    maxHeight: 350,
                  }}
                  keyboardShouldPersistTaps="handled"
                >
                  <TouchableOpacity
                    style={styles.filterOption}
                    onPress={() => {
                      setSelectedChildId(
                        null,
                      );

                      setChildFilterVisible(
                        false,
                      );
                    }}
                  >
                    <Feather
                      name="users"
                      size={fontSize(20)}
                      color={BLUE}
                    />

                    <Text
                      style={styles.filterOptionText}
                    >
                      All Children
                    </Text>

                    {!selectedChildId && (
                      <Feather
                        name="check-circle"
                        size={fontSize(20)}
                        color={BLUE}
                      />
                    )}
                  </TouchableOpacity>

                  {filteredModalChildren.map(
                    (child) => (
                      <TouchableOpacity
                        key={child.childId}
                        style={styles.filterOption}
                        onPress={() => {
                          setSelectedChildId(
                            child.childId,
                          );

                          setChildFilterVisible(
                            false,
                          );

                          setFull(false);
                        }}
                      >
                        <Feather
                          name="user"
                          size={fontSize(20)}
                          color={BLUE}
                        />

                        <Text
                          style={styles.filterOptionText}
                        >
                          {child.childName}
                        </Text>

                        {selectedChildId
                            === child.childId && (
                          <Feather
                            name="check-circle"
                            size={fontSize(20)}
                            color={BLUE}
                          />
                        )}
                      </TouchableOpacity>
                    ),
                  )}
                </ScrollView>
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* MONTH PICKER */}

      <Modal
        transparent
        visible={monthPicker}
        animationType="fade"
        onRequestClose={() => setMonthPicker(false)}
      >
        <View
          style={styles.overlay}
        >
          <View
            style={styles.modal}
          >
            <Text
              style={styles.modalTitle}
            >
              Select Month
            </Text>

            <View
              style={styles.monthNav}
            >
              <TouchableOpacity
                onPress={() => moveMonth(-1)}
              >
                <Feather
                  name="chevron-left"
                  size={fontSize(25)}
                  color={BLUE}
                />
              </TouchableOpacity>

              <Text
                style={styles.monthNavText}
              >
                {month.toLocaleDateString(
                  "en-US",
                  {
                    month: "long",
                    year: "numeric",
                  },
                )}
              </Text>

              <TouchableOpacity
                onPress={() => moveMonth(1)}
              >
                <Feather
                  name="chevron-right"
                  size={fontSize(25)}
                  color={BLUE}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.done}
              onPress={() => setMonthPicker(false)}
            >
              <Text
                style={styles.doneText}
              >
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
            {/* Floating Selection Action Bar */}
      {selectMode && (
        <View style={styles.selectActionBar}>
          <TouchableOpacity style={styles.selectCloseBtn} onPress={exitSelectMode}>
            <Feather name="x" size={18} color="#475569" />
          </TouchableOpacity>

          <Text style={styles.selectCountText}>{selectedItems.length} selected</Text>

          <TouchableOpacity
            style={[
              styles.rescheduleBarBtn,
              selectedItems.length !== 1 && { opacity: 0.45 },
            ]}
            disabled={bulkBusy}
            onPress={openPostponeModal}
          >
            <Feather name="clock" size={14} color="#FFFFFF" />
            <Text style={styles.barBtnText}>Postpone</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelBarBtn}
            disabled={bulkBusy}
            onPress={handleBulkCancel}
          >
            {bulkBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Feather name="slash" size={14} color="#FFFFFF" />
                <Text style={styles.barBtnText}>Cancel</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* Postpone + Create Alternate Modal */}
      <Modal
        visible={!!postponeTarget}
        transparent
        animationType="slide"
        onRequestClose={() => !bulkBusy && setPostponeTarget(null)}
      >
        <View style={styles.postponeOverlay}>
          <View style={styles.postponeSheet}>
            <View style={styles.postponeHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.postponeTitle}>Postpone &amp; Reschedule</Text>
                <Text style={styles.postponeSub}>
                  {postponeTarget?.childName} · {formatAttendanceDate(postponeTarget?.date)} ({time12(postponeTarget?.startTime)} - {time12(postponeTarget?.endTime)})
                </Text>
              </View>
              <TouchableOpacity onPress={() => setPostponeTarget(null)}>
                <Feather name="x" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.postponeLabel}>Slot Gap</Text>
              <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
                {SLOT_GAPS.map((g) => (
                  <TouchableOpacity
                    key={g}
                    style={[styles.gapChip, slotGap === g && styles.gapChipOn]}
                    onPress={() => setSlotGap(g)}
                  >
                    <Text style={[styles.gapChipText, slotGap === g && { color: "#FFFFFF" }]}>
                      {g} min
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.postponeLabel}>New Date</Text>
              <TouchableOpacity
                style={styles.datePickField}
                onPress={() => setShowDatePicker(true)}
              >
                <Feather name="calendar" size={16} color={BLUE} />
                <Text style={styles.datePickText}>
                  {newDate ? formatAttendanceDate(newDate) : "Select new date"}
                </Text>
              </TouchableOpacity>

              <Text style={styles.postponeLabel}>Select New Time Slot</Text>
              {slotState.loading ? (
                <ActivityIndicator color={BLUE} style={{ marginVertical: 16 }} />
              ) : slotState.slots.length === 0 ? (
                <Text style={{ color: "#94A3B8", fontSize: 12, marginBottom: 14 }}>
                  {slotState.message || "No available slots on this date."}
                </Text>
              ) : (
                <View style={styles.slotGrid}>
                  {slotState.slots.map((s) => {
                    const active = pickedSlot?.startTime === s.startTime;
                    return (
                      <TouchableOpacity
                        key={s.startTime}
                        disabled={!!s.booked}
                        style={[
                          styles.slotPill,
                          active && styles.slotPillOn,
                          s.booked && styles.slotPillBooked,
                        ]}
                        onPress={() => setPickedSlot(s)}
                      >
                        <Text
                          style={[
                            styles.slotPillText,
                            active && { color: "#FFFFFF" },
                            s.booked && { color: "#CBD5E1", textDecorationLine: "line-through" },
                          ]}
                        >
                          {time12(s.startTime)} - {time12(s.endTime)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </ScrollView>

            <TouchableOpacity
              style={[styles.confirmReschedBtn, (!pickedSlot || bulkBusy) && { opacity: 0.5 }]}
              disabled={!pickedSlot || bulkBusy}
              onPress={handleConfirmPostpone}
            >
              {bulkBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmReschedText}>
                  Confirm Postpone &amp; Create Alternate
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {showDatePicker && (() => {
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const origDate = postponeTarget?.date
            ? new Date(`${String(postponeTarget.date).slice(0, 10)}T00:00:00`)
            : todayStart;
          const minDate = origDate > todayStart ? origDate : todayStart;
          const currentVal = newDate ? new Date(`${newDate}T00:00:00`) : minDate;
          return (
            <DateTimePicker
              value={currentVal < minDate ? minDate : currentVal}
              mode="date"
              display={Platform.OS === "ios" ? "spinner" : "default"}
              minimumDate={minDate}
              onValueChange={(e, d) => {
                if (Platform.OS === "android") setShowDatePicker(false);
                if (!d) return;

                const picked = new Date(d);
                picked.setHours(0, 0, 0, 0);

                if (picked < todayStart) {
                  Alert.alert("Not Allowed", "You cannot postpone a session to a past date.");
                  return;
                }
                if (picked < minDate) {
                  Alert.alert("Not Allowed", "A session cannot be rescheduled to an earlier date than its original slot.");
                  return;
                }

                setNewDate(dateKey(picked));
              }}
              onDismiss={() => setShowDatePicker(false)}
            />
          );
        })()}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F7F9FC",
  },
  content: {
    paddingHorizontal: wp(16),
    paddingTop: 14,
    paddingBottom: 35,
  },
  banner: {
    backgroundColor: BLUE,
    borderRadius: wp(16),
    paddingHorizontal: wp(16),
    height: hp(64),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  bannerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(10),
  },
  bannerTitle: {
    color: "#FFFFFF",
    fontFamily: fonts.bold,
    fontSize: fontSize(16),
  },
  statusHeader: {
    backgroundColor: "#91F1EC",
    borderRadius: wp(10),
    paddingHorizontal: wp(16),
    paddingVertical: hp(8),
  },
  statusHeaderText: {
    color: "#07508D",
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    lineHeight: 16,
  },
  modeRow: {
    flexDirection: "row",
    gap: wp(9),
    marginBottom: 18,
  },
  modeBtn: {
    flex: 1,
    minWidth: 0,
    height: hp(62),
    backgroundColor: "#FFFFFF",
    borderRadius: wp(13),
    alignItems: "center",
    justifyContent: "center",
    gap: wp(5),
    elevation: 1,
  },
  modeActive: {
    backgroundColor: BLUE,
  },
  modeText: {
    fontSize: fontSize(11),
    color: "#60718A",
    fontFamily: fonts.medium,
  },
  weekRow: {
    backgroundColor: "#FFFFFF",
    padding: wp(10),
    borderRadius: wp(15),
    flexDirection: "row",
    gap: wp(5),
    marginBottom: 16,
    flexWrap: "wrap",
  },
  weekBtn: {
    flexGrow: 1,
    minWidth: `${wp(17)}%`,
    backgroundColor: "#EDF2FC",
    borderRadius: wp(10),
    paddingVertical: hp(10),
    paddingHorizontal: wp(5),
    alignItems: "center",
  },
  weekActive: {
    backgroundColor: "#1F70F2",
  },
  weekTitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: DARK,
  },
  weekRange: {
    fontSize: fontSize(9),
    color: "#718096",
    marginTop: 4,
  },
  daysRow: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    flexDirection: "row",
    justifyContent: "space-around",
    padding: wp(10),
    marginBottom: 20,
  },
  dayBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    height: hp(54),
    borderRadius: wp(13),
    paddingVertical:hp(5),
  },
  dayActive: {
    backgroundColor: "#1D70EE",
  },
  dayName: {
    fontSize: fontSize(10),
    color: MUTED,
    lineHeight:14
  },
  dayNumber: {
    fontSize: fontSize(15),
    fontFamily: fonts.bold,
    color: DARK,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    gap: wp(10),
  },
  sectionTitle: {
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: DARK,
    flex: 1,
  },
  count: {
    fontSize: fontSize(11),
    color: MUTED,
    fontFamily: fonts.medium,
  },
  refresh: {
    width: 32,
    height: 32,
    borderRadius: wp(11),
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
   childCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(17),
    padding: wp(12),
    flexDirection: "row",
    alignItems: "center",
    gap: wp(8),
    marginBottom: 10,
    elevation: 1,
    minHeight: 70,
    borderWidth: 1.5,           
    borderColor: "transparent",  
  },
  avatar: {
    height: wp(44),
    width: hp(44),
    borderRadius: wp(22),
  },
  avatarFallback: {
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  childInfo: {
    flex: 1,
    minWidth: 0,
  },
  childName: {
    fontSize: fontSize(12),
    fontFamily: fonts.bold,
    color: DARK,
    lineHeight: 16,
  },
  controls: {
    flexDirection: "row",
    padding: wp(4),
    borderRadius: wp(12),
    backgroundColor: "#F6F8FB",
    gap: wp(3),
  },
  control: {
    height: wp(28),
    width: hp(28),
    borderRadius: wp(8),
    alignItems: "center",
    justifyContent: "center",
  },
  presentControl: {
    backgroundColor: "#0CA47D",
  },
  absentControl: {
    backgroundColor: "#E63A45",
  },
  pill: {
    minWidth: 65,
    paddingHorizontal: wp(7),
    paddingVertical: hp(8),
    borderRadius: wp(12),
    alignItems: "center",
  },
  pillPresent: {
    backgroundColor: "#E3F8F1",
  },
  pillAbsent: {
    backgroundColor: "#FDEDED",
  },
  pillPending: {
    backgroundColor: "#FFF2D8",
  },
  pillText: {
    fontSize: fontSize(10),
    fontFamily: fonts.semiBold,
  },
  history: {
    backgroundColor: "#ECF2FF",
    borderRadius: wp(15),
    alignItems: "center",
    paddingVertical: hp(16),
    marginTop: 12,
  },
  historyText: {
    fontSize: fontSize(13),
    color: "#166DF3",
    fontFamily: fonts.bold,
  },
  empty: {
    padding: wp(28),
    alignItems: "center",
  },
  emptyText: {
    color: MUTED,
    fontSize: fontSize(13),
  },
  overlay: {
    flex: 1,
    backgroundColor: "#0006",
    justifyContent: "center",
    padding: wp(24),
  },
  modal: {
    backgroundColor: "#FFFFFF",
    padding: wp(20),
    borderRadius: wp(18),
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: fontSize(17),
    fontFamily: fonts.bold,
    color: DARK,
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F7F9FC",
    borderRadius: wp(12),
    paddingHorizontal: wp(12),
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    height: hp(48),
    marginLeft: 8,
    color: DARK,
  },
  filterOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(12),
    paddingVertical: hp(14),
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
  filterOptionText: {
    flex: 1,
    fontSize: fontSize(14),
    fontFamily: fonts.medium,
    color: DARK,
  },
  monthNav: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginVertical: 28,
  },
  monthNavText: {
    fontSize: fontSize(16),
    fontFamily: fonts.semiBold,
    color: DARK,
  },
  done: {
    backgroundColor: BLUE,
    borderRadius: wp(10),
    padding: wp(13),
    alignItems: "center",
  },
  doneText: {
    color: "#FFFFFF",
    fontFamily: fonts.semiBold,
  },
  childDateRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(5),
    marginTop: 5,
  },

  childDate: {
    fontSize: fontSize(10),
    fontFamily: fonts.medium,
    color: "#075BB8",
  },

  childTimeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: wp(5),
    marginTop: 4,
  },

  childTime: {
    fontSize: fontSize(10),
    fontFamily: fonts.regular,
    color: "#8A9DBA",
  },
  sessionTypeLabel: {
    fontSize: fontSize(10),
    fontFamily: fonts.semiBold,
    color: "#B45309",
    marginTop: 4,
  },
    longPressHint: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginBottom: hp(8),
  },
  childCardSelected: {
    borderColor: "#075BB8",     
    backgroundColor: "#EFF6FF",
  },
  selectCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: "#94A3B8",
    marginRight: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  selectCircleOn: {
    borderColor: "#075BB8",
    backgroundColor: "#075BB8",
  },
  selectActionBar: {
    position: "absolute",
    left: wp(14),
    right: wp(14),
    bottom: hp(16),
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    elevation: 8,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  selectCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  selectCountText: { flex: 1, fontSize: fontSize(13), fontFamily: fonts.bold, color: "#0F172A" },
  rescheduleBarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#075BB8",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  cancelBarBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#DC2626",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  barBtnText: { fontSize: fontSize(12), fontFamily: fonts.semiBold, color: "#FFFFFF" },
  postponeOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-end",
  },
  postponeSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 18,
    maxHeight: "82%",
  },
  postponeHeader: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 12 },
  postponeTitle: { fontSize: fontSize(17), fontFamily: fonts.bold, color: "#0F172A" },
  postponeSub: { fontSize: fontSize(12), fontFamily: fonts.regular, color: "#64748B", marginTop: 2 },
  postponeLabel: { fontSize: fontSize(13), fontFamily: fonts.semiBold, color: "#0F172A", marginBottom: 6, marginTop: 8 },
  gapChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
  },
  gapChipOn: { backgroundColor: "#075BB8", borderColor: "#075BB8" },
  gapChipText: { fontSize: fontSize(12), fontFamily: fonts.semiBold, color: "#334155" },
  datePickField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 8,
  },
  datePickText: { fontSize: fontSize(13), fontFamily: fonts.semiBold, color: "#0F172A" },
  slotGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  slotPill: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
  },
  slotPillOn: { backgroundColor: "#075BB8", borderColor: "#075BB8" },
  slotPillBooked: { backgroundColor: "#F1F5F9", borderColor: "#E2E8F0" },
  slotPillText: { fontSize: fontSize(11.5), fontFamily: fonts.semiBold, color: "#334155" },
  confirmReschedBtn: {
    backgroundColor: "#075BB8",
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 10,
  },
  confirmReschedText: { fontSize: fontSize(14), fontFamily: fonts.bold, color: "#FFFFFF" },
});
