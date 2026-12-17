import React, { useCallback, useEffect, useMemo, useState } from "react";

import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import Feather from "@expo/vector-icons/Feather";

import {
  getServices,
  getUsersByRole,
  previewChildCustomSchedule,
  saveChildCustomSchedule,
  getSessionFeeInfo,
} from "../../api/admin/api";
import CustomSlotPicker from "./components/CustomSlotPicker";
import { colors, fonts } from "../../styles/theme";
import { formatTo12Hour } from "../../utils/hoursformat";
import { fontSize, hp, wp } from "../../utils/responsive";
import PackagePickerModal from "./components/PackagePickerModal";
import { sendInvoiceBroadcast } from "../../utils/invoiceBroadcast";

const DURATIONS = [30, 45, 60, 90, 120];
const SLOT_GAPS = [15, 30, 45, 60];

const label = (s) => formatTo12Hour(`${s.startTime}-${s.endTime}`);
const prettyFull = (k) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

export default function ChildCustomAppointmentScreen({ navigation, route }) {
  const {
    childId: initialChildId,
    childName: initialChildName,
    selectedChildren: initialSelectedChildren,
    therapistIdByScreen,
  } = route.params || {};
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isSmallDevice = width < 380;
  const [autoSelectTherapist, setAutoSelectTherapist] =
    useState(!!therapistIdByScreen);

  const [selectedTherapist, setSelectedTherapist] = useState(null);
  const [changingTherapist, setChangingTherapist] = useState(false);
  const [search, setSearch] = useState("");
  const [therapists, setTherapists] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const [therapistId, setTherapistId] = useState(therapistIdByScreen ?? null);
  const [selectedChildren, setSelectedChildren] = useState(() => {
    if (Array.isArray(initialSelectedChildren) && initialSelectedChildren.length) {
      return initialSelectedChildren.map((c) => ({
        id: String(c.id || c._id),
        fullName: c.fullName || c.name || "Child",
      }));
    }
    if (initialChildId) {
      return [{ id: String(initialChildId), fullName: initialChildName || "Child" }];
    }
    return [];
  });
  const [childPickerOpen, setChildPickerOpen] = useState(false);
  const [childSearch, setChildSearch] = useState("");
  const [childOptions, setChildOptions] = useState([]);
  const [loadingChildren, setLoadingChildren] = useState(false);

  const [minutes, setMinutes] = useState(60);
  const [services, setServices] = useState([]);

  const [plan, setPlan] = useState(null);
  const [review, setReview] = useState(null);
  const [showConflicts, setShowConflicts] = useState(false);
  const [busy, setBusy] = useState(false);

  // Per-child billing maps (keyed by childId string)
  const [multiBillingMode, setMultiBillingMode] = useState("all-per-month"); // "all-per-session" | "all-per-month" | "custom"
  const [feeInfoByChild, setFeeInfoByChild] = useState({});
  const [billingByChild, setBillingByChild] = useState({});
  const [packagePickerChildId, setPackagePickerChildId] = useState(null);

  const [slotGap, setSlotGap] = useState(60);
  const [allowPast, setAllowPast] = useState(false);

  const selectedChildIds = useMemo(
    () => selectedChildren.map((c) => String(c.id)),
    [selectedChildren],
  );
  const selectedChildIdsKey = selectedChildIds.join(",");
  const primaryChildId = selectedChildIds[0] || null;
  const headerChildrenLabel = useMemo(() => {
    if (!selectedChildren.length) return "";
    if (selectedChildren.length === 1) return selectedChildren[0].fullName;
    return `${selectedChildren[0].fullName} +${selectedChildren.length - 1} more`;
  }, [selectedChildren]);

  const updateChildBilling = useCallback((cid, patch) => {
    const key = String(cid);
    setBillingByChild((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || {}), ...patch },
    }));
  }, []);

  useEffect(() => {
    let alive = true;
    getServices({ search: "" })
      .then((res) => {
        if (alive)
          setServices((res?.data || []).filter((s) => s.isActive === true));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const serviceMap = useMemo(
    () => new Map(services.map((s) => [s.id, s])),
    [services],
  );

  const therapistSupportsMulti = useCallback(
    (t) => {
      if (!t) return false;
      if (t.allowMultipleChildren === true) return true;
      const specs = [].concat(t.speciality ?? t.specialities ?? t.services ?? []);
      return specs.some((sid) => serviceMap.get(String(sid))?.allowMultipleChildren === true);
    },
    [serviceMap],
  );

  const isMultiAllowed = useMemo(
    () => therapistSupportsMulti(selectedTherapist),
    [selectedTherapist, therapistSupportsMulti],
  );

  // If switching to a single-child therapist while >1 children are selected, trim cleanly to 1
  useEffect(() => {
    if (selectedTherapist && !isMultiAllowed && selectedChildren.length > 1) {
      setSelectedChildren((prev) => prev.slice(0, 1));
      setPlan(null);
      setReview(null);
    }
  }, [selectedTherapist, isMultiAllowed, selectedChildren.length]);

  useEffect(() => {
    let alive = true;
    setLoadingList(true);
    const t = setTimeout(async () => {
      try {
        const res = await getUsersByRole({
          role: "Therapist",
          search,
          ...(autoSelectTherapist && therapistIdByScreen
            ? { therapistId: therapistIdByScreen }
            : {}),
        });
        if (alive) setTherapists(res?.data || []);
      } catch (e) {
        if (alive) setTherapists([]);
      } finally {
        if (alive) setLoadingList(false);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [search, autoSelectTherapist]);

  useEffect(() => {
    if (!therapistIdByScreen || !therapists.length) return;

    const therapist = therapists.find(
      (t) => String(t._id || t.id) === String(therapistIdByScreen),
    );

    if (therapist) {
      setSelectedTherapist(therapist);
      setTherapistId(therapist._id || therapist.id);
    }
  }, [therapistIdByScreen, therapists]);

  // Search children when picker modal is open
  useEffect(() => {
    if (!childPickerOpen) return undefined;
    let alive = true;
    setLoadingChildren(true);
    const t = setTimeout(async () => {
      try {
        const res = await getUsersByRole({
          role: "Child",
          search: childSearch.trim(),
        });
        if (alive) setChildOptions(res?.data || []);
      } catch (e) {
        if (alive) setChildOptions([]);
      } finally {
        if (alive) setLoadingChildren(false);
      }
    }, 250);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [childPickerOpen, childSearch]);

  const toggleChildOption = (c) => {
    const cid = String(c._id || c.id);
    const name = c.fullName || c.name || "Child";
    if (!isMultiAllowed) {
      setSelectedChildren([{ id: cid, fullName: name }]);
      setPlan(null);
      setReview(null);
      setChildPickerOpen(false);
      return;
    }
    setSelectedChildren((prev) => {
      const exists = prev.some((x) => String(x.id) === cid);
      const next = exists
        ? prev.filter((x) => String(x.id) !== cid)
        : [...prev, { id: cid, fullName: name }];
      return next;
    });
    setPlan(null);
    setReview(null);
  };

  const removeSelectedChild = (cid) => {
    setSelectedChildren((prev) => prev.filter((x) => String(x.id) !== String(cid)));
    setPlan(null);
    setReview(null);
  };

  // any change in the selection invalidates the last review
  const handlePlan = useCallback((p) => {
    setPlan(p);
    setReview(null);
  }, []);

  const pickTherapist = (t) => {
    const id = t._id || t.id;
    setChangingTherapist(false);
    if (String(id) === String(therapistId)) return;
    setSelectedTherapist(t);
    setTherapistId(id);
    setSelectedChildren([]);
    setFeeInfoByChild({});
    setBillingByChild({});
    setPlan(null);
    setReview(null);
  };
  const pickMinutes = (m) => {
    setMinutes(m);
    setPlan(null);
    setReview(null);
  };
  const pickSlotGap = (g) => {
    setSlotGap(g);
    setPlan(null);
    setReview(null);
  };
  const toggleAllowPast = () => {
    setAllowPast((prev) => !prev);
    setPlan(null);
    setReview(null);
  };
  const changeTherapist = () => {
    setChangingTherapist(true);
    setAutoSelectTherapist(false);

    setSearch("");
  };

  // Pin already-selected therapist at top of therapist list when changing
  const displayedTherapists = useMemo(() => {
    if (!selectedTherapist) return therapists;
    const selId = String(selectedTherapist._id || selectedTherapist.id);
    const term = search.trim().toLowerCase();
    const selName = String(selectedTherapist.fullName || selectedTherapist.name || "").toLowerCase();
    const matchesSearch = !term || selName.includes(term);
    const rest = therapists.filter((t) => String(t._id || t.id) !== selId);
    return matchesSearch ? [selectedTherapist, ...rest] : rest;
  }, [therapists, selectedTherapist, search]);

  // Pin already-selected children at top of child picker modal
  const displayedChildOptions = useMemo(() => {
    const term = childSearch.trim().toLowerCase();
    const pinned = selectedChildren
      .filter((c) => !term || String(c.fullName || "").toLowerCase().includes(term))
      .map((c) => ({ _id: c.id, id: c.id, fullName: c.fullName }));
    const pinnedIds = new Set(pinned.map((c) => String(c.id)));
    const rest = childOptions.filter((c) => !pinnedIds.has(String(c._id || c.id)));
    return [...pinned, ...rest];
  }, [selectedChildren, childOptions, childSearch]);

  const sessions = plan?.sessions || [];
  const conflicts = review?.conflicts || [];
  const freeCount = review ? review.total - conflicts.length : 0;

  const startReview = async () => {
    if (!therapistId || !primaryChildId || !sessions.length || busy) return;
    setBusy(true);
    try {
      const res = await previewChildCustomSchedule(primaryChildId, {
        therapistId,
        childIds: selectedChildIds,
        sessionMinutes: minutes,
        sessions,
        allowPast,
      });
      if (!res?.success)
        return Alert.alert(
          "Error",
          res?.message || "Could not check the schedule.",
        );
      setReview(res.data);
    } catch (e) {
      Alert.alert(
        "Error",
        e?.response?.data?.message || "Could not check the schedule.",
      );
    } finally {
      setBusy(false);
    }
  };
  const firstSessionMonth = useMemo(() => {
    if (!sessions.length) return null;
    const earliest = [...sessions]
      .map((s) => s.date)
      .filter(Boolean)
      .sort()[0];
    return earliest ? earliest.slice(0, 7) : null;
  }, [sessions]);

  // Fetch fee info for every selected child in parallel
  useEffect(() => {
    if (!therapistId || !selectedChildIds.length) {
      setFeeInfoByChild({});
      return undefined;
    }
    let alive = true;
    Promise.all(
      selectedChildIds.map((cid) =>
        getSessionFeeInfo(cid, therapistId, firstSessionMonth)
          .then((res) => (res?.success ? [cid, res.data] : null))
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!alive) return;
      const next = {};
      for (const pair of entries) {
        if (pair) next[pair[0]] = pair[1];
      }
      setFeeInfoByChild(next);
      setBillingByChild((prev) => {
        const updated = { ...prev };
        for (const [cid, info] of Object.entries(next)) {
          const cur = updated[cid] || {};
          if (cur.editedPrice === undefined && info?.package?.discountedPrice != null) {
            updated[cid] = {
              ...cur,
              editedPrice: String(info.package.discountedPrice),
            };
          }
        }
        return updated;
      });
    });
    return () => {
      alive = false;
    };
  }, [selectedChildIdsKey, therapistId, firstSessionMonth]);

  const isSingleDay = plan?.mode === "single";

  // Receive prepared monthly invoice (single or multi-child map) back from CreateNewInvoice
  useEffect(() => {
    const draft = route.params?.preparedMonthlyInvoice;
    if (draft) {
      const targetCid = String(draft.childId || primaryChildId || "");
      if (targetCid) {
        updateChildBilling(targetCid, {
          feeType: "per-month",
          ...(draft.selectedPackage ? { pickedPackage: draft.selectedPackage } : {}),
          preparedInvoice: draft,
        });
      }
      navigation.setParams({ preparedMonthlyInvoice: undefined });
    }
  }, [route.params?.preparedMonthlyInvoice, primaryChildId, navigation, updateChildBilling]);

  useEffect(() => {
    const draftsMap = route.params?.preparedMonthlyInvoicesMap;
    if (draftsMap && typeof draftsMap === "object") {
      setBillingByChild((prev) => {
        const next = { ...prev };
        for (const [cid, draft] of Object.entries(draftsMap)) {
          if (!draft) continue;
          next[String(cid)] = {
            ...(next[String(cid)] || {}),
            feeType: "per-month",
            ...(draft.selectedPackage ? { pickedPackage: draft.selectedPackage } : {}),
            preparedInvoice: draft,
          };
        }
        return next;
      });
      navigation.setParams({ preparedMonthlyInvoicesMap: undefined });
    }
  }, [route.params?.preparedMonthlyInvoicesMap, navigation]);

  // Reset prepared invoices when therapist or month changes
  useEffect(() => {
    setBillingByChild((prev) => {
      const next = {};
      for (const [k, v] of Object.entries(prev)) {
        next[k] = { ...v, preparedInvoice: null };
      }
      return next;
    });
  }, [therapistId, firstSessionMonth]);

  // Apply bulk billing mode when multiple children are selected
  const applyMultiBillingMode = useCallback(
    (mode) => {
      setMultiBillingMode(mode);
      if (mode === "custom") return;
      setBillingByChild((prev) => {
        const next = { ...prev };
        for (const cid of selectedChildIds) {
          const info = feeInfoByChild[cid];
          const cur = next[cid] || {};
          if (mode === "all-per-session") {
            next[cid] = { ...cur, feeType: "per-session", preparedInvoice: null };
          } else if (mode === "all-per-month") {
            if (info?.hasFirstMonthInvoice) {
              next[cid] = { ...cur, feeType: null, preparedInvoice: null };
            } else {
              next[cid] = { ...cur, feeType: "per-month" };
            }
          }
        }
        return next;
      });
    },
    [selectedChildIds, feeInfoByChild],
  );

  // Sync bulk billing mode on Single Day or when children/feeInfo update
  useEffect(() => {
    if (!selectedChildIds.length) return;
    if (selectedChildIds.length > 1) {
      if (isSingleDay && multiBillingMode !== "all-per-session") {
        setMultiBillingMode("all-per-session");
      }
      if (isSingleDay || multiBillingMode === "all-per-session") {
        setBillingByChild((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const cid of selectedChildIds) {
            if ((next[cid] || {}).feeType !== "per-session") {
              next[cid] = { ...(next[cid] || {}), feeType: "per-session", preparedInvoice: null };
              changed = true;
            }
          }
          return changed ? next : prev;
        });
        return;
      }
      if (multiBillingMode === "all-per-month") {
        setBillingByChild((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const cid of selectedChildIds) {
            const info = feeInfoByChild[cid];
            const cur = next[cid] || {};
            const desired = info?.hasFirstMonthInvoice ? null : "per-month";
            if (cur.feeType !== desired) {
              next[cid] = {
                ...cur,
                feeType: desired,
                ...(desired === null ? { preparedInvoice: null } : {}),
              };
              changed = true;
            }
          }
          return changed ? next : prev;
        });
        return;
      }
    }

    setBillingByChild((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const cid of selectedChildIds) {
        const info = feeInfoByChild[cid];
        const cur = next[cid] || {};
        if (isSingleDay) {
          if (cur.feeType !== "per-session") {
            next[cid] = { ...cur, feeType: "per-session", preparedInvoice: null };
            changed = true;
          }
        } else if (info?.hasFirstMonthInvoice && cur.feeType === "per-month") {
          next[cid] = { ...cur, feeType: null, preparedInvoice: null };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [isSingleDay, selectedChildIdsKey, feeInfoByChild, multiBillingMode]);

  const getChildBillingView = useCallback(
    (cid) => {
      const info = feeInfoByChild[cid] || null;
      const b = billingByChild[cid] || {};
      const feeType = b.feeType ?? null;
      const pickedPackage = b.pickedPackage ?? null;
      const preparedInvoice = b.preparedInvoice ?? null;
      const editedPrice = b.editedPrice ?? "";
      const editingPrice = Boolean(b.editingPrice);

      const perSessionFee = (() => {
        if (!info) return null;
        const mine = info.therapistFees?.[String(minutes)];
        if (mine !== null && mine !== undefined) return mine;
        const system = Number(info.systemFees?.[String(minutes)]);
        return system > 0 ? system : null;
      })();

      const activePackage = pickedPackage || info?.package || null;
      const hasFirstMonthInvoice = Boolean(info?.hasFirstMonthInvoice);
      const canChangePackage = true; // matches unlocked package change policy
      const visibleFeeOptions = isSingleDay
        ? [{ key: "per-session", text: "Per Session" }]
        : hasFirstMonthInvoice
          ? [{ key: "per-session", text: "Per Session" }]
          : [
              { key: "per-month", text: "Per Month" },
              { key: "per-session", text: "Per Session" },
            ];
      const isFeeCompulsory = isSingleDay ? true : !hasFirstMonthInvoice;

      let activeDiscount = 0;
      if (activePackage) {
        const pkgPrice = Number(activePackage.price || 0);
        if (editedPrice !== "") {
          const d = Number(editedPrice);
          activeDiscount = Number.isFinite(d) && d > 0 ? Math.min(d, pkgPrice) : 0;
        } else if (!pickedPackage && info?.package?.discountedPrice != null) {
          const d = Number(info.package.discountedPrice);
          activeDiscount = Number.isFinite(d) && d > 0 ? Math.min(d, pkgPrice) : 0;
        }
      }
      const effectiveMonthlyPrice = activePackage
        ? Math.max(Number(activePackage.price || 0) - activeDiscount, 0)
        : 0;

      let ready = false;
      if (sessions.length > 0) {
        if (!feeType) ready = !isFeeCompulsory;
        else if (feeType === "per-session") ready = perSessionFee !== null;
        else if (feeType === "per-month") {
          const isCustomDraft = Boolean(preparedInvoice?.payload?.isCustomPrice);
          ready = Boolean(preparedInvoice) && (Boolean(activePackage) || isCustomDraft);
        }
      }

      return {
        info,
        feeType,
        pickedPackage,
        preparedInvoice,
        editedPrice,
        editingPrice,
        perSessionFee,
        activePackage,
        hasFirstMonthInvoice,
        canChangePackage,
        visibleFeeOptions,
        isFeeCompulsory,
        activeDiscount,
        effectiveMonthlyPrice,
        ready,
      };
    },
    [feeInfoByChild, billingByChild, minutes, isSingleDay, sessions.length],
  );

  const feeReady = useMemo(() => {
    if (!sessions.length || !selectedChildIds.length) return false;
    return selectedChildIds.every((cid) => getChildBillingView(cid).ready);
  }, [sessions.length, selectedChildIds, getChildBillingView]);

  const chooseFeeTypeForChild = (cid, type) => {
    const view = getChildBillingView(cid);
    if (view.feeType === type && !view.isFeeCompulsory) {
      updateChildBilling(cid, { feeType: null, preparedInvoice: null });
      return;
    }
    updateChildBilling(cid, { feeType: type, preparedInvoice: null });
    if (type === "per-session" && view.info && view.perSessionFee === null) {
      Alert.alert(
        "System fee missing",
        `No fee is set for ${minutes} minute sessions. Please add the system session fee in Settings first.`,
      );
    }
  };

  const openCreateMonthlyInvoiceForChild = (childObj) => {
    const cid = String(childObj.id);
    const view = getChildBillingView(cid);
    if (!firstSessionMonth) {
      return Alert.alert("Select Sessions", "Please select schedule sessions first.");
    }
    if (
      view.activePackage &&
      view.editedPrice !== "" &&
      Number(view.editedPrice) >= Number(view.activePackage.price || 0)
    ) {
      return Alert.alert(
        "Invalid Discount",
        `Discount must be less than the package rate (Rs ${Number(view.activePackage.price || 0).toLocaleString()}).`,
      );
    }
    navigation.navigate("CreateNewInvoice", {
      fromSchedule: true,
      billingMonth: firstSessionMonth,
      existingDraft: view.preparedInvoice,
      scheduleChild: {
        _id: cid,
        fullName: view.info?.child?.fullName || childObj.fullName,
        fatherName: view.info?.child?.fatherName || "",
        address: view.info?.child?.address || "",
        package: view.activePackage
          ? {
              _id: view.activePackage._id,
              name: view.activePackage.name,
              price: view.activePackage.price,
              type: "per-month",
            }
          : null,
        discountedPrice: view.activeDiscount > 0 ? view.activeDiscount : null,
      },
    });
  };

  const openCreateBatchMonthlyInvoices = () => {
    if (!firstSessionMonth) {
      return Alert.alert("Select Sessions", "Please select schedule sessions first.");
    }
    const eligible = selectedChildren.filter((c) => !getChildBillingView(c.id).hasFirstMonthInvoice);
    if (!eligible.length) {
      return Alert.alert("Already Invoiced", `All selected children already have monthly invoices for ${firstSessionMonth}.`);
    }
    const existingDrafts = {};
    const scheduleChildren = eligible.map((childObj) => {
      const cid = String(childObj.id);
      const view = getChildBillingView(cid);
      if (view.preparedInvoice) existingDrafts[cid] = view.preparedInvoice;
      return {
        _id: cid,
        fullName: view.info?.child?.fullName || childObj.fullName,
        fatherName: view.info?.child?.fatherName || "",
        address: view.info?.child?.address || "",
        package: view.activePackage
          ? {
              _id: view.activePackage._id,
              name: view.activePackage.name,
              price: view.activePackage.price,
              type: "per-month",
            }
          : null,
        discountedPrice: view.activeDiscount > 0 ? view.activeDiscount : null,
      };
    });

    navigation.navigate("CreateNewInvoice", {
      fromSchedule: true,
      multiChildSchedule: true,
      billingMonth: firstSessionMonth,
      existingDrafts,
      scheduleChildren,
    });
  };

  const renderSpecChips = (t) => {
    const specs = [].concat(t.speciality ?? t.specialities ?? t.services ?? []);
    const multi = therapistSupportsMulti(t);
    if (services.length === 0 && !multi) return null;
    return (
      <View style={styles.chipWrap}>
        {specs.map((sid) => {
          const m = serviceMap.get(sid) || {
            label: sid,
            bg: "#E0F2FE",
            color: "#0B4A6F",
          };
          return (
            <View key={sid} style={[styles.chip, { backgroundColor: m.bg }]}>
              <Text style={[styles.chipText, { color: m.color }]}>
                {m.label}
              </Text>
            </View>
          );
        })}
        {multi && (
          <View style={[styles.chip, { backgroundColor: "#E0F2FE" }]}>
            <Text style={[styles.chipText, { color: "#0369A1" }]}>
              Multi-Child
            </Text>
          </View>
        )}
      </View>
    );
  };

  const save = async (skipConflicts = false) => {
    if (!therapistId || !primaryChildId || !sessions.length || busy) return;
    setBusy(true);
    try {
      const childBillingMap = {};
      for (const cid of selectedChildIds) {
        const view = getChildBillingView(cid);
        const isCustomMonthly = Boolean(view.preparedInvoice?.payload?.isCustomPrice);
        childBillingMap[cid] = {
          ...(view.feeType ? { feeType: view.feeType } : {}),
          ...(view.feeType === "per-month" && !isCustomMonthly && view.activePackage
            ? { packageId: view.activePackage._id }
            : {}),
          ...(view.feeType === "per-month" && !isCustomMonthly && view.editedPrice !== ""
            ? { discountedPrice: Number(view.editedPrice) }
            : {}),
          ...(view.feeType === "per-month" && view.preparedInvoice?.payload
            ? { monthlyInvoicePayload: view.preparedInvoice.payload }
            : {}),
        };
      }
      const primaryBilling = childBillingMap[primaryChildId] || {};

      const res = await saveChildCustomSchedule(primaryChildId, {
        therapistId,
        childIds: selectedChildIds,
        childBillingMap,
        mode: plan?.mode || "weekly",
        sessionMinutes: minutes,
        sessions,
        allowPast,
        ...primaryBilling,
        ...(skipConflicts && { skipConflicts: true }),
      });

      if (!res?.success) {
        return Alert.alert(
          "Could not save",
          res?.message || "Please try again.",
        );
      }

      const created = res.data?.created ?? 0;
      const skipped = res.data?.skipped ?? 0;
      const savedInvoices = Array.isArray(res.data?.invoices)
        ? res.data.invoices
        : res.data?.invoice
          ? [res.data.invoice]
          : [];
      const savedInvoice = savedInvoices[0] || null;

      for (const inv of savedInvoices) {
        try {
          await sendInvoiceBroadcast(inv);
        } catch (broadcastErr) {
          console.log("sendInvoiceBroadcast error:", broadcastErr?.message);
        }
      }

      const goDone = () =>
        therapistIdByScreen
          ? navigation.navigate("TherapistSchedule", {
              therapistId: therapistIdByScreen,
            })
          : navigation.goBack();

      const msg = [
        skipped > 0
          ? `${created} session(s) added for ${selectedChildIds.length} child(ren). ${skipped} skipped because of conflicts.`
          : `${created} session(s) added for ${selectedChildIds.length} child(ren).`,
        savedInvoices.length === 1
          ? `Invoice ${savedInvoices[0].invoiceNumber} created & sent.`
          : savedInvoices.length > 1
            ? `${savedInvoices.length} monthly invoices created & sent.`
            : null,
      ]
        .filter(Boolean)
        .join("\n");

      Alert.alert(
        "Appointments created",
        msg,
        savedInvoice
          ? [
              {
                text: "View Invoice",
                onPress: () =>
                  navigation.replace("InvoiceView", {
                    invoiceId: savedInvoice._id,
                  }),
              },
              { text: "Done", onPress: goDone },
            ]
          : [{ text: "OK", onPress: goDone }],
      );
    } catch (e) {
      const data = e?.response?.data;
      if (data?.hasConflicts) {
        setReview({ total: sessions.length, conflicts: data.conflicts || [] });
        return Alert.alert("Conflicts found", data.message);
      }
      Alert.alert("Could not save", data?.message || "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const skipAndCreate = () => {
    if (busy || freeCount === 0) return;
    setShowConflicts(false);
    save(true);
  };

  return (
    <View style={styles.main}>
      <View style={styles.header}>
        {!!headerChildrenLabel && (
          <Text style={styles.headerSub} numberOfLines={2}>
            Appointments for{" "}
            <Text style={styles.headerSub1}>{headerChildrenLabel}</Text>
          </Text>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.label}>Therapist</Text>

        {selectedTherapist && !changingTherapist ? (
          <View style={styles.selectedCard}>
            <View style={styles.selectedTop}>
              <View style={[styles.radio, styles.radioOn]}>
                <View style={styles.radioDot} />
              </View>
              <Text style={styles.therapistName} numberOfLines={1}>
                {selectedTherapist.fullName || selectedTherapist.name}
              </Text>
              <TouchableOpacity
                style={styles.changeBtn}
                onPress={changeTherapist}
                activeOpacity={0.8}
              >
                <Feather name="repeat" size={14} color={colors.primary} />
                <Text style={styles.changeBtnText}>Change</Text>
              </TouchableOpacity>
            </View>
            {renderSpecChips(selectedTherapist)}
          </View>
        ) : (
          <>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={[styles.searchBox, { flex: 1 }]}>
                <Feather name="search" size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search therapist..."
                  placeholderTextColor="#94A3B8"
                  value={search}
                  onChangeText={setSearch}
                />
              </View>
              {changingTherapist && selectedTherapist && (
                <TouchableOpacity
                  style={[styles.changeBtn, { marginBottom: hp(8), height: hp(44), justifyContent: "center" }]}
                  onPress={() => setChangingTherapist(false)}
                >
                  <Text style={styles.changeBtnText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>

            {loadingList ? (
              <ActivityIndicator
                color={colors.primary}
                style={{ marginVertical: 12 }}
              />
            ) : displayedTherapists.length === 0 ? (
              <Text style={styles.muted}>No therapists found.</Text>
            ) : (
              displayedTherapists.map((t) => {
                const id = String(t._id || t.id);
                const isSel = selectedTherapist && String(selectedTherapist._id || selectedTherapist.id) === id;
                return (
                  <TouchableOpacity
                    key={id}
                    style={[
                      styles.therapistRow,
                      isSel && { borderColor: colors.primary, backgroundColor: "#EFF6FF" },
                    ]}
                    onPress={() => pickTherapist(t)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.radio, isSel && styles.radioOn]}>
                      {isSel && <View style={styles.radioDot} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text style={styles.therapistName} numberOfLines={1}>
                          {t.fullName || t.name}
                        </Text>
                        {isSel && (
                          <View style={[styles.chip, { backgroundColor: "#DBEAFE" }]}>
                            <Text style={[styles.chipText, { color: "#1D4ED8" }]}>Selected</Text>
                          </View>
                        )}
                      </View>
                      {renderSpecChips(t)}
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </>
        )}

        {/* Dynamic Single-Select or Multi-Select Child Selector based on Therapist's Service */}
        {!!selectedTherapist && (
          <>
            <View style={styles.childSectionHead}>
              <Text style={styles.label}>
                {isMultiAllowed ? "Children (Multi-Select)" : "Child (Single Select)"}
              </Text>
              <View
                style={[
                  styles.modePill,
                  { backgroundColor: isMultiAllowed ? "#E0F2FE" : "#F1F5F9" },
                ]}
              >
                <Text
                  style={[
                    styles.modePillText,
                    { color: isMultiAllowed ? "#0369A1" : "#475569" },
                  ]}
                >
                  {isMultiAllowed ? "Multi-Child Service" : "1 Child Only"}
                </Text>
              </View>
            </View>

            <View style={styles.selectedCard}>
              {selectedChildren.length > 0 ? (
                <View style={styles.selectedChildChips}>
                  {selectedChildren.map((c) => (
                    <View key={c.id} style={styles.selectedChildChip}>
                      <Text style={styles.selectedChildChipText} numberOfLines={1}>
                        {c.fullName}
                      </Text>
                      {(isMultiAllowed || selectedChildren.length > 1) && (
                        <TouchableOpacity
                          onPress={() => removeSelectedChild(c.id)}
                          hitSlop={8}
                        >
                          <Feather name="x" size={14} color="#0369A1" />
                        </TouchableOpacity>
                      )}
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.muted}>No child selected yet.</Text>
              )}

              <TouchableOpacity
                style={styles.pickChildTrigger}
                onPress={() => {
                  setChildSearch("");
                  setChildPickerOpen(true);
                }}
                activeOpacity={0.8}
              >
                <Feather
                  name={isMultiAllowed ? "user-plus" : "user"}
                  size={15}
                  color={colors.primary}
                />
                <Text style={styles.changeBtnText}>
                  {isMultiAllowed
                    ? selectedChildren.length
                      ? `Add / Manage Children (${selectedChildren.length})`
                      : "Select Children"
                    : selectedChildren.length
                      ? "Change Child"
                      : "Select Child"}
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        <Text style={styles.label}>Session length</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {DURATIONS.map((m) => (
            <TouchableOpacity
              key={m}
              style={[
                styles.durBtn,
                {
                  width: isSmallDevice ? "40%" : "18%",
                },
                minutes === m && styles.durBtnOn,
              ]}
              onPress={() => pickMinutes(m)}
              activeOpacity={0.8}
            >
              <Text
                style={[styles.durText, minutes === m && styles.durTextOn]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
              >
                {m} min
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
          
        <Text style={styles.label}>Slot time gap (before searching slots)</Text>
        <Text style={[styles.hint, { marginBottom: 8 }]}>
          Controls slot start interval (e.g. 15 min shows 1:00-2:00, 1:15-2:15, 1:30-2:30, 1:45-2:45).
        </Text>
        <View style={styles.gapRow}>
          {SLOT_GAPS.map((g) => (
            <TouchableOpacity
              key={g}
              style={[styles.gapBtn, slotGap === g && styles.durBtnOn]}
              onPress={() => pickSlotGap(g)}
              activeOpacity={0.8}
            >
              <Text style={[styles.durText, slotGap === g && styles.durTextOn]}>
                {g} min
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Allow Past / Old Appointments Checkbox */}
        <TouchableOpacity
          style={styles.pastCheckRow}
          onPress={toggleAllowPast}
          activeOpacity={0.8}
        >
          <View style={[styles.checkboxBox, allowPast && styles.checkboxBoxOn]}>
            {allowPast && <Feather name="check" size={14} color="#FFFFFF" />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.pastCheckTitle}>Allow past / old appointments</Text>
            <Text style={styles.pastCheckSub}>
              Check this box to select previous dates and create old appointments.
            </Text>
          </View>
        </TouchableOpacity>

        {!!therapistId && !!primaryChildId && (
          <CustomSlotPicker
            key={`${therapistId}|${selectedChildIdsKey}|${minutes}|${slotGap}|${allowPast}`}
            childId={primaryChildId}
            childIds={selectedChildIds}
            therapistId={therapistId}
            minutes={minutes}
            slotGap={slotGap}
            allowPast={allowPast}
            onSlotGapChange={pickSlotGap}
            onChange={handlePlan}
          />
        )}
        {sessions.length > 0 && selectedChildren.length > 0 ? (
          <>
            <Text style={styles.label}>
              {selectedChildren.length > 1
                ? `Billing Mode (${selectedChildren.length} Children)`
                : `Fee type ${getChildBillingView(primaryChildId).isFeeCompulsory ? "*" : "(Optional)"}`}
            </Text>

            {/* 3-option quick billing bar when multiple children are selected */}
            {selectedChildren.length > 1 && (
              <View style={styles.multiModeRow}>
                {(isSingleDay
                  ? [{ id: "all-per-session", label: "All Per Session" }]
                  : [
                      { id: "all-per-session", label: "All Per Session" },
                      { id: "all-per-month", label: "All Per Month" },
                      { id: "custom", label: "Custom" },
                    ]
                ).map((opt) => {
                  const active = multiBillingMode === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.multiModeBtn, active && styles.multiModeBtnOn]}
                      onPress={() => applyMultiBillingMode(opt.id)}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[styles.multiModeText, active && styles.multiModeTextOn]}
                        numberOfLines={1}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* BULK VIEW 1: All Per Session */}
            {selectedChildren.length > 1 && multiBillingMode === "all-per-session" && (() => {
              const firstView = getChildBillingView(primaryChildId);
              const rate = firstView.perSessionFee;
              return (
                <View style={styles.feeCard}>
                  {rate === null ? (
                    <Text style={styles.feeWarn}>
                      No fee set for {minutes} min. Add the system session fee in Settings.
                    </Text>
                  ) : (
                    <>
                      <Text style={styles.feeLine}>
                        Rs {Number(rate).toLocaleString()} per session / child
                      </Text>
                      <Text style={styles.feeSub}>
                        {selectedChildren.length} children × {sessions.length} session(s) = Rs{" "}
                        {(rate * sessions.length * selectedChildren.length).toLocaleString()} total
                      </Text>
                    </>
                  )}
                </View>
              );
            })()}

            {/* BULK VIEW 2: All Per Month (One-click batch invoice generation) */}
            {selectedChildren.length > 1 && multiBillingMode === "all-per-month" && (() => {
              const eligible = selectedChildren.filter(
                (c) => !getChildBillingView(c.id).hasFirstMonthInvoice,
              );
              const alreadyInvoiced = selectedChildren.filter(
                (c) => getChildBillingView(c.id).hasFirstMonthInvoice,
              );
              const preparedCount = eligible.filter(
                (c) => Boolean(getChildBillingView(c.id).preparedInvoice),
              ).length;
              const allPrepared = eligible.length > 0 && preparedCount === eligible.length;
              const combinedTotal = eligible.reduce((sum, c) => {
                const inv = getChildBillingView(c.id).preparedInvoice;
                return sum + Number(inv?.preview?.totalAmount || 0);
              }, 0);

              return (
                <View style={styles.feeCard}>
                  {alreadyInvoiced.map((c) => {
                    const inv = getChildBillingView(c.id).info?.firstMonthInvoice;
                    return (
                      <View
                        key={`existing-${c.id}`}
                        style={[
                          styles.feeRow,
                          {
                            padding: 8,
                            borderRadius: 10,
                            backgroundColor: "#EFF6FF",
                            marginBottom: 8,
                          },
                        ]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.feeLine, { fontSize: fontSize(13), color: "#1E40AF" }]}>
                            {c.fullName} — Invoice exists ({firstSessionMonth})
                          </Text>
                          {!!inv && (
                            <Text style={styles.feeSub}>
                              {inv.invoiceNumber} · Rs {Number(inv.totalAmount || 0).toLocaleString()} ({inv.status})
                            </Text>
                          )}
                        </View>
                        {!!inv && (
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={() => navigation.navigate("InvoiceView", { invoiceId: inv._id })}
                          >
                            <Feather name="eye" size={15} color={colors.primary} />
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}

                  {eligible.map((c) => {
                    const view = getChildBillingView(c.id);
                    return (
                      <View key={`elig-${c.id}`} style={styles.batchChildRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.feeLine} numberOfLines={1}>
                            {c.fullName}
                          </Text>
                          <Text style={styles.feeSub} numberOfLines={1}>
                            {view.preparedInvoice
                              ? `Ready · Rs ${Number(view.preparedInvoice.preview?.totalAmount || 0).toLocaleString()}`
                              : view.activePackage
                                ? `${view.activePackage.name} · Rs ${Number(view.activePackage.price || 0).toLocaleString()}`
                                : "No package (set package or custom price in invoice)"}
                          </Text>
                        </View>
                        {view.preparedInvoice ? (
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={() =>
                              navigation.navigate("InvoiceView", {
                                previewInvoice: view.preparedInvoice.preview,
                              })
                            }
                          >
                            <Feather name="eye" size={15} color={colors.primary} />
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={() => setPackagePickerChildId(String(c.id))}
                          >
                            <Text style={styles.changeBtnText}>
                              {view.activePackage ? "Change" : "Package"}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}

                  {eligible.length > 0 && (
                    !allPrepared ? (
                      <View style={styles.invoicePromptBox}>
                        <View style={styles.invoicePromptHeader}>
                          <Feather name="info" size={15} color="#B45309" />
                          <Text style={styles.invoicePromptText}>
                            Tap below to review packages &amp; generate all{" "}
                            <Text style={{ fontFamily: fonts.bold }}>
                              {eligible.length} monthly invoice(s)
                            </Text>{" "}
                            for {firstSessionMonth} in one step.
                          </Text>
                        </View>
                        <TouchableOpacity
                          style={styles.generateInvoiceBtn}
                          onPress={openCreateBatchMonthlyInvoices}
                          activeOpacity={0.85}
                        >
                          <Feather name="file-plus" size={16} color="#FFFFFF" />
                          <Text style={styles.generateInvoiceBtnText}>
                            Generate Monthly Invoices ({eligible.length} Children)
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.feeCard,
                          {
                            marginTop: 10,
                            borderColor: "#0D9488",
                            backgroundColor: "#F0FDFA",
                          },
                        ]}
                      >
                        <View style={styles.feeRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.feeLine, { color: "#0F766E" }]}>
                              All {eligible.length} Invoices Ready (Saves with Schedule)
                            </Text>
                            <Text style={styles.feeSub}>
                              {firstSessionMonth} · Combined Total: Rs {combinedTotal.toLocaleString()}
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={openCreateBatchMonthlyInvoices}
                          >
                            <Feather name="edit-2" size={14} color={colors.primary} />
                            <Text style={styles.changeBtnText}>Edit All</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )
                  )}
                </View>
              );
            })()}

            {/* SINGLE CHILD OR CUSTOM PER-CHILD MODE */}
            {(selectedChildren.length === 1 || multiBillingMode === "custom") &&
              selectedChildren.map((childObj) => {
              const cid = String(childObj.id);
              const view = getChildBillingView(cid);
              return (
                <View
                  key={cid}
                  style={
                    selectedChildren.length > 1
                      ? styles.multiChildBillingBox
                      : undefined
                  }
                >
                  {selectedChildren.length > 1 && (
                    <View style={styles.multiChildBillingHead}>
                      <Text style={styles.multiChildBillingName} numberOfLines={1}>
                        {childObj.fullName}
                      </Text>
                      <View
                        style={[
                          styles.chip,
                          {
                            backgroundColor: view.ready ? "#DCFCE7" : "#FEF3C7",
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: view.ready ? "#15803D" : "#B45309" },
                          ]}
                        >
                          {view.ready ? "Ready" : "Required"}
                        </Text>
                      </View>
                    </View>
                  )}

                  {!isSingleDay &&
                    view.hasFirstMonthInvoice &&
                    view.info?.firstMonthInvoice && (
                      <View
                        style={[
                          styles.feeCard,
                          {
                            marginTop: 0,
                            marginBottom: 10,
                            backgroundColor: "#EFF6FF",
                            borderColor: "#BFDBFE",
                          },
                        ]}
                      >
                        <View style={styles.feeRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.feeLine, { color: "#1E40AF" }]}>
                              Monthly invoice already exists ({firstSessionMonth})
                            </Text>
                            <Text style={styles.feeSub}>
                              {view.info.firstMonthInvoice.invoiceNumber} · Rs{" "}
                              {Number(
                                view.info.firstMonthInvoice.totalAmount || 0,
                              ).toLocaleString()}{" "}
                              ({view.info.firstMonthInvoice.status})
                            </Text>
                          </View>
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={() =>
                              navigation.navigate("InvoiceView", {
                                invoiceId: view.info.firstMonthInvoice._id,
                              })
                            }
                          >
                            <Feather name="eye" size={16} color={colors.primary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}

                  <View style={styles.feeTypeRow}>
                    {view.visibleFeeOptions.map((o) => (
                      <TouchableOpacity
                        key={o.key}
                        style={[
                          styles.feeTypeBtn,
                          view.feeType === o.key && styles.feeTypeBtnOn,
                        ]}
                        onPress={() => chooseFeeTypeForChild(cid, o.key)}
                        activeOpacity={0.8}
                      >
                        <Text
                          style={[
                            styles.feeTypeText,
                            view.feeType === o.key && styles.feeTypeTextOn,
                          ]}
                        >
                          {o.text}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  {view.feeType === "per-session" && (
                    <View style={styles.feeCard}>
                      {view.perSessionFee === null ? (
                        <Text style={styles.feeWarn}>
                          No fee set for {minutes} min. Add the system session fee in
                          Settings.
                        </Text>
                      ) : (
                        <>
                          <Text style={styles.feeLine}>
                            Rs {Number(view.perSessionFee).toLocaleString()} per session
                          </Text>
                          <Text style={styles.feeSub}>
                            {sessions.length} session(s) = Rs{" "}
                            {(view.perSessionFee * sessions.length).toLocaleString()}
                          </Text>
                        </>
                      )}
                    </View>
                  )}

                  {view.feeType === "per-month" && (
                    <View style={styles.feeCard}>
                      {view.activePackage ? (
                        <View style={styles.feeRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.feeLine}>{view.activePackage.name}</Text>
                            <Text style={styles.feeSub}>
                              Rs {Number(view.activePackage.price || 0).toLocaleString()}/month
                              {view.activeDiscount > 0
                                ? ` · Discount: Rs ${view.activeDiscount.toLocaleString()} · Net: Rs ${view.effectiveMonthlyPrice.toLocaleString()}`
                                : ""}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => setPackagePickerChildId(cid)}
                            style={styles.changeBtn}
                          >
                            <Text style={styles.changeBtnText}>Change</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={styles.feeRow}
                          onPress={() => setPackagePickerChildId(cid)}
                        >
                          <Feather
                            name="plus-circle"
                            size={18}
                            color={colors.primary}
                          />
                          <Text
                            style={[
                              styles.feeLine,
                              { marginLeft: 8, color: colors.primary },
                            ]}
                          >
                            Select a package (or set custom price in invoice)
                          </Text>
                        </TouchableOpacity>
                      )}

                      {!view.preparedInvoice ? (
                        <View style={styles.invoicePromptBox}>
                          <View style={styles.invoicePromptHeader}>
                            <Feather name="info" size={15} color="#B45309" />
                            <Text style={styles.invoicePromptText}>
                              Action required: Tap{" "}
                              <Text style={{ fontFamily: fonts.bold }}>
                                Generate Monthly Invoice
                              </Text>{" "}
                              below to prepare {childObj.fullName}'s {firstSessionMonth} invoice before
                              saving.
                            </Text>
                          </View>

                          <TouchableOpacity
                            style={styles.generateInvoiceBtn}
                            onPress={() => openCreateMonthlyInvoiceForChild(childObj)}
                            activeOpacity={0.85}
                          >
                            <Feather name="file-plus" size={16} color="#FFFFFF" />
                            <Text style={styles.generateInvoiceBtnText}>
                              Generate Monthly Invoice ({firstSessionMonth})
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.feeCard,
                            {
                              marginTop: 12,
                              borderColor: "#0D9488",
                              backgroundColor: "#F0FDFA",
                            },
                          ]}
                        >
                          <View style={styles.feeRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.feeLine, { color: "#0F766E" }]}>
                                Invoice Ready (Saves with Schedule)
                              </Text>
                              <Text style={styles.feeSub}>
                                {firstSessionMonth} · Total: Rs{" "}
                                {Number(
                                  view.preparedInvoice.preview?.totalAmount || 0,
                                ).toLocaleString()}
                              </Text>
                            </View>

                            <TouchableOpacity
                              style={styles.changeBtn}
                              onPress={() =>
                                navigation.navigate("InvoiceView", {
                                  previewInvoice: view.preparedInvoice.preview,
                                })
                              }
                            >
                              <Feather name="eye" size={16} color={colors.primary} />
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.changeBtn, { marginLeft: 6 }]}
                              onPress={() => openCreateMonthlyInvoiceForChild(childObj)}
                            >
                              <Feather name="edit-2" size={14} color={colors.primary} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </>
        ) : (
          !!therapistId && (
            <Text style={[styles.hint, { marginTop: 10 }]}>
              {!primaryChildId
                ? "Select child(ren) above to pick dates and times."
                : "Select session date(s) above to see fee options."}
            </Text>
          )
        )}
      </ScrollView>

      <View style={styles.footer}>
        {review && (
          <Text
            style={[
              styles.reviewNote,
              conflicts.length > 0 && { color: "#B91C1C" },
            ]}
          >
            {conflicts.length > 0
              ? `${conflicts.length} of ${review.total} session(s) have a conflict.`
              : `No conflicts. ${review.total} session(s) are ready to save.`}
          </Text>
        )}
        {!review && sessions.length > 0 && !feeReady && (
          <View style={styles.footerHintRow}>
            <Feather name="alert-circle" size={14} color="#B45309" />
            <Text style={styles.footerHintText}>
              Complete fee type &amp; monthly invoice selection for all selected child(ren) above to continue.
            </Text>
          </View>
        )}
        {!review ? (
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              (!sessions.length || busy || !feeReady) && { opacity: 0.5 },
            ]}
            disabled={!sessions.length || busy || !feeReady}
            onPress={startReview}
          >
            {busy ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.primaryText}>Review schedule</Text>
            )}
          </TouchableOpacity>
        ) : conflicts.length > 0 ? (
          <TouchableOpacity
            style={[styles.dangerBtn, busy && { opacity: 0.6 }]}
            disabled={busy}
            onPress={() => {
              if (busy) return;
              setShowConflicts(true);
            }}
          >
            {busy ? (
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
              >
                <ActivityIndicator color="#FFF" size="small" />
                <Text style={styles.primaryText}>Saving sessions...</Text>
              </View>
            ) : (
              <Text style={styles.primaryText}>
                View conflicts ({conflicts.length})
              </Text>
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.primaryBtn, (busy || !feeReady) && { opacity: 0.6 }]}
            disabled={busy || !feeReady}
            onPress={() => save(false)}
          >
            {busy ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.primaryText}>Save sessions</Text>
            )}
          </TouchableOpacity>
        )}
      </View>

      {/* conflicts list */}
      <Modal
        visible={showConflicts && !busy}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!busy) setShowConflicts(false);
        }}
      >
        <View style={styles.overlay}>
          <View style={[styles.sheet, { paddingBottom: 26 + insets.bottom }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Conflicts</Text>
              <TouchableOpacity onPress={() => setShowConflicts(false)}>
                <Feather name="x" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.hint}>
              These sessions will be skipped. The other {freeCount} session(s)
              will be created.
            </Text>

            <ScrollView showsVerticalScrollIndicator={false}>
              {conflicts.map((c) => (
                <View
                  key={`${c.date}-${c.startTime}`}
                  style={styles.conflictCard}
                >
                  <Text style={styles.conflictName}>
                    {prettyFull(c.date)} · {label(c)}
                  </Text>
                  {(c.reasons || []).map((r) => (
                    <Text key={r} style={styles.conflictReason}>
                      {r}
                    </Text>
                  ))}
                </View>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[
                styles.primaryBtn,
                { marginTop: 14 },
                (freeCount === 0 || busy) && { opacity: 0.5 },
              ]}
              disabled={freeCount === 0 || busy}
              onPress={skipAndCreate}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryText}>
                {freeCount === 0
                  ? "All sessions have conflicts"
                  : `Skip conflicts and create ${freeCount}`}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <PackagePickerModal
        visible={!!packagePickerChildId}
        selectedId={
          packagePickerChildId
            ? getChildBillingView(packagePickerChildId).activePackage?._id
            : null
        }
        onClose={() => setPackagePickerChildId(null)}
        onSelect={(pkg) => {
          if (packagePickerChildId) {
            updateChildBilling(packagePickerChildId, {
              pickedPackage: { _id: pkg._id, name: pkg.name, price: pkg.price },
              preparedInvoice: null,
            });
          }
          setPackagePickerChildId(null);
        }}
      />

      {/* Child Multi/Single Picker Modal */}
      <Modal
        visible={childPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setChildPickerOpen(false)}
      >
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "padding"}
        >
          <View style={styles.overlay}>
            <View style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
              <View style={styles.sheetHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sheetTitle}>
                    {isMultiAllowed ? "Select Children" : "Select Child"}
                  </Text>
                  <Text style={styles.hint}>
                    {isMultiAllowed
                      ? "This service supports multiple children in a single session."
                      : "This service allows 1 child per session."}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setChildPickerOpen(false)}>
                  <Feather name="x" size={22} color="#64748B" />
                </TouchableOpacity>
              </View>

              <View style={[styles.searchBox, { marginTop: 8 }]}>
                <Feather name="search" size={16} color="#94A3B8" />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search child..."
                  placeholderTextColor="#94A3B8"
                  value={childSearch}
                  onChangeText={setChildSearch}
                />
              </View>

              {loadingChildren ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 14 }} />
              ) : displayedChildOptions.length === 0 ? (
                <Text style={styles.muted}>No children found.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 340 }} keyboardShouldPersistTaps="handled">
                  {displayedChildOptions.map((c) => {
                    const cid = String(c._id || c.id);
                    const checked = selectedChildIds.includes(cid);
                    return (
                      <TouchableOpacity
                        key={cid}
                        style={[
                          styles.therapistRow,
                          checked && { borderColor: colors.primary, backgroundColor: "#EFF6FF" },
                        ]}
                        onPress={() => toggleChildOption(c)}
                        activeOpacity={0.8}
                      >
                        {isMultiAllowed ? (
                          <View style={[styles.checkboxBox, checked && styles.checkboxBoxOn]}>
                            {checked && <Feather name="check" size={13} color="#FFFFFF" />}
                          </View>
                        ) : (
                          <View style={[styles.radio, checked && styles.radioOn]}>
                            {checked && <View style={styles.radioDot} />}
                          </View>
                        )}
                        <Text style={styles.therapistName} numberOfLines={1}>
                          {c.fullName || c.name}
                        </Text>
                        {checked && (
                          <View style={[styles.chip, { backgroundColor: "#DBEAFE" }]}>
                            <Text style={[styles.chipText, { color: "#1D4ED8" }]}>Selected</Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              {isMultiAllowed && (
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: 12 }]}
                  onPress={() => setChildPickerOpen(false)}
                >
                  <Text style={styles.primaryText}>
                    Done ({selectedChildren.length} selected)
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  main: { flex: 1, backgroundColor: "#F8FAFC" },
  header: {
    paddingHorizontal: wp(16),
    paddingTop: hp(12),
    paddingBottom: hp(0),
  },

  headerSub: {
    fontSize: fontSize(17),
    fontFamily: fonts.medium,
    color: "#0F172A",
    lineHeight: fontSize(27),
  },
  headerSub1: {
    fontSize: fontSize(18),
    fontFamily: fonts.bold,
    color: "#0F172A",
    lineHeight: fontSize(27),
  },

  content: {
    paddingHorizontal: wp(16),
    paddingTop: 0,
    paddingBottom: hp(154),
  },

  label: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    marginTop: hp(8),
    marginBottom: hp(8),
  },

  hint: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    lineHeight: 18,
  },
  muted: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#94A3B8",
    marginVertical: 8,
  },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    paddingHorizontal: wp(12),
    height: hp(48),
    marginBottom: hp(8),
  },
  searchInput: { flex: 1, fontSize: fontSize(14), color: "#0F172A" },

  therapistRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: wp(12),
    marginBottom: hp(8),
    borderRadius: wp(14),
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  therapistName: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  radio: {
    width: wp(20),
    height: hp(20),
    borderRadius: wp(10),
    borderWidth: 2,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: "#0B4A6F" },
  radioDot: {
    width: wp(10),
    height: hp(10),
    borderRadius: wp(5),
    backgroundColor: "#0B4A6F",
  },

  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  durBtn: {
    height: 44,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    flexShrink: 0,
  },
  durBtnOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  durText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },
  durTextOn: { color: "#FFFFFF" },

  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: wp(16),
    paddingBottom: hp(24),
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  reviewNote: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: "#15803D",
    marginBottom: 8,
  },
  primaryBtn: {
    height: hp(50),
    borderRadius: wp(12),
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  dangerBtn: {
    height: 50,
    borderRadius: 12,
    backgroundColor: "#B91C1C",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { fontSize: 15, fontFamily: fonts.semiBold, color: "#FFFFFF" },
  secondaryBtn: {
    height: 50,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontSize: 15,
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 8 },
  chip: { borderRadius: wp(20), paddingHorizontal: wp(10), paddingVertical: 4 },
  chipText: { fontSize: fontSize(11), fontFamily: fonts.semiBold },
  selectedCard: {
    padding: wp(12),
    borderRadius: wp(14),
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#0B4A6F",
  },
  selectedTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  changeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: wp(12),
    paddingVertical: 6,
    borderRadius: wp(20),
    backgroundColor: "#E8F2FC",
  },
  changeBtnText: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.primary,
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
    padding: 20,
    maxHeight: "90%",
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  sheetTitle: { fontSize: 19, fontFamily: fonts.semiBold, color: "#0F172A" },
  conflictCard: {
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  conflictName: { fontSize: 14, fontFamily: fonts.semiBold, color: "#991B1B" },
  conflictReason: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: "#7F1D1D",
    marginTop: 2,
  },
  feeTypeRow: { flexDirection: "row", gap: 10 },
  feeTypeBtn: {
    flex: 1,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  feeTypeBtnOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  feeTypeText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },
  feeTypeTextOn: { color: "#FFFFFF" },
  feeCard: {
    marginTop: 10,
    padding: wp(12),
    borderRadius: wp(14),
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  feeRow: { flexDirection: "row", alignItems: "center" },
  feeLine: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  feeSub: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  feeWarn: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#B91C1C",
  },
    invoicePromptBox: {
    marginTop: 12,
    padding: wp(12),
    borderRadius: wp(12),
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  invoicePromptHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 10,
  },
  invoicePromptText: {
    flex: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#92400E",
    lineHeight: 18,
  },
  generateInvoiceBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.primary,
  },
  generateInvoiceBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },
  footerHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
    backgroundColor: "#FFFBEB",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  footerHintText: {
    flex: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#92400E",
  },
    gapRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 4,
  },
  gapBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  pastCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#94A3B8",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxBoxOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  pastCheckTitle: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  pastCheckSub: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 2,
  },
  childSectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: hp(8),
  },
  modePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  modePillText: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
  },
  selectedChildChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  selectedChildChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: "#E0F2FE",
  },
  selectedChildChipText: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#0369A1",
    maxWidth: 180,
  },
  pickChildTrigger: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#E8F2FC",
  },
  multiChildBillingBox: {
    marginBottom: 14,
    padding: wp(12),
    borderRadius: wp(14),
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  multiChildBillingHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    gap: 8,
  },
  multiChildBillingName: {
    flex: 1,
    fontSize: fontSize(14),
    fontFamily: fonts.bold,
    color: "#0F172A",
  },
  multiModeRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  multiModeBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  multiModeBtnOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  multiModeText: {
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },
  multiModeTextOn: {
    color: "#FFFFFF",
  },
  batchChildRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },
});
