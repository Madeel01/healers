import React, { useCallback, useEffect, useMemo, useState } from "react";

import {
  ActivityIndicator,
  Alert,
  Modal,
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
  const { childId, childName, therapistIdByScreen } = route.params;
  const insets = useSafeAreaInsets();
  const [selectingTherapist, setSelectingTherapist] = useState(false);
  const { width } = useWindowDimensions();
  const isSmallDevice = width < 380;
  const [autoSelectTherapist, setAutoSelectTherapist] =
    useState(!!therapistIdByScreen);

  const [selectedTherapist, setSelectedTherapist] = useState(null);
  const [search, setSearch] = useState("");
  const [therapists, setTherapists] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  const [therapistId, setTherapistId] = useState(therapistIdByScreen ?? null);
  const [minutes, setMinutes] = useState(60);
  const [services, setServices] = useState([]);

  const [plan, setPlan] = useState(null);
  const [review, setReview] = useState(null);
  const [showConflicts, setShowConflicts] = useState(false);
  const [busy, setBusy] = useState(false);

  const [feeType, setFeeType] = useState(null);
  const [feeInfo, setFeeInfo] = useState(null);
  const [pickedPackage, setPickedPackage] = useState(null);
  const [packagePickerOpen, setPackagePickerOpen] = useState(false);

  const [preparedInvoice, setPreparedInvoice] = useState(null);
  const [editedPrice, setEditedPrice] = useState("");
  const [editingPrice, setEditingPrice] = useState(false);

  const [slotGap, setSlotGap] = useState(60);
  const [allowPast, setAllowPast] = useState(false);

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

  // any change in the selection invalidates the last review
  const handlePlan = useCallback((p) => {
    setPlan(p);
    setReview(null);
  }, []);

  const pickTherapist = (t) => {
    const id = t._id || t.id;
    if (id === therapistId) return;
    setSelectedTherapist(t);
    setTherapistId(id);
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
    setSelectedTherapist(null);
    setTherapistId(null);
    setAutoSelectTherapist(false);
    setPlan(null);
    setReview(null);
    setSearch("");
  };

  const sessions = plan?.sessions || [];
  const conflicts = review?.conflicts || [];
  const freeCount = review ? review.total - conflicts.length : 0;

  const startReview = async () => {
    if (!therapistId || !sessions.length || busy) return;
    setBusy(true);
    try {
      const res = await previewChildCustomSchedule(childId, {
        therapistId,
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
  useEffect(() => {
    if (!therapistId) {
      setFeeInfo(null);
      return;
    }
    // console.log(childId,"therapistId",therapistId,firstSessionMonth);
    let alive = true;
    getSessionFeeInfo(childId, therapistId, firstSessionMonth)
      .then((res) => {
        if (alive && res?.success) setFeeInfo(res.data);
      })
      .catch(() => {});
    
    return () => {
      alive = false;
    };
  }, [childId, therapistId, firstSessionMonth]);
  const perSessionFee = useMemo(() => {
    if (!feeInfo) return null;
    const mine = feeInfo.therapistFees?.[String(minutes)];
    if (mine !== null && mine !== undefined) return mine;
    const system = Number(feeInfo.systemFees?.[String(minutes)]);
    return system > 0 ? system : null;
  }, [feeInfo, minutes]);

  const activePackage = pickedPackage || feeInfo?.package || null;

  const renderSpecChips = (t) => {
    const specs = [].concat(t.speciality ?? t.specialities ?? t.services ?? []);
    if (services.length === 0 || specs.length === 0) return null;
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
      </View>
    );
  };
  

  const isSingleDay = plan?.mode === "single";
  
  
  useEffect(() => {
    if (route.params?.preparedMonthlyInvoice) {
      setPreparedInvoice(route.params.preparedMonthlyInvoice);
      navigation.setParams({ preparedMonthlyInvoice: undefined });
    }
  }, [route.params?.preparedMonthlyInvoice, navigation]);

  useEffect(() => {
    if (feeInfo?.package) {
      setEditedPrice(
        feeInfo.package.discountedPrice != null
          ? String(feeInfo.package.discountedPrice)
          : "",
      );
    }
  }, [feeInfo?.package]);

  const hasFirstMonthInvoice = Boolean(feeInfo?.hasFirstMonthInvoice);
  const canChangePackage = feeInfo?.canChangePackage !== false;

  const visibleFeeOptions = useMemo(() => {
    if (isSingleDay) return [{ key: "per-session", text: "Per Session" }];
    if (hasFirstMonthInvoice)
      return [{ key: "per-session", text: "Per Session" }];
    return [
      { key: "per-month", text: "Per Month" },
      { key: "per-session", text: "Per Session" },
    ];
  }, [isSingleDay, hasFirstMonthInvoice]);

  const isFeeCompulsory = isSingleDay ? true : !hasFirstMonthInvoice;

  useEffect(() => {
    if (isSingleDay) {
      if (feeType !== "per-session") {
        setFeeType("per-session");
        setPreparedInvoice(null);
      }
      return;
    }
    if (feeType && !visibleFeeOptions.some((o) => o.key === feeType)) {
      setFeeType(null);
      setPreparedInvoice(null);
    }
  }, [isSingleDay, visibleFeeOptions, feeType]);

  useEffect(() => {
    setPreparedInvoice(null);
  }, [therapistId, activePackage?._id, editedPrice, firstSessionMonth]);

  const activeDiscount = useMemo(() => {
    if (!activePackage) return 0;
    const pkgPrice = Number(activePackage.price || 0);
    if (!canChangePackage) {
      const d = editedPrice === "" ? 0 : Number(editedPrice);
      return Number.isFinite(d) && d > 0 ? Math.min(d, pkgPrice) : 0;
    }
    if (!pickedPackage && feeInfo?.package?.discountedPrice != null) {
      const d = Number(feeInfo.package.discountedPrice);
      return Number.isFinite(d) && d > 0 ? Math.min(d, pkgPrice) : 0;
    }
    return 0;
  }, [
    activePackage,
    canChangePackage,
    editedPrice,
    pickedPackage,
    feeInfo?.package,
  ]);

  const effectiveMonthlyPrice = useMemo(() => {
    if (!activePackage) return 0;
    return Math.max(Number(activePackage.price || 0) - activeDiscount, 0);
  }, [activePackage, activeDiscount]);
  const feeReady = useMemo(() => {
    if (!sessions.length) return false;
    if (!feeType) return !isFeeCompulsory; // only allowed when Multi-Day + hasFirstMonthInvoice
    if (feeType === "per-session") return perSessionFee !== null;
    if (feeType === "per-month") {
      // Rule 4: must generate monthly invoice first before saving
      return Boolean(activePackage) && Boolean(preparedInvoice);
    }
    return false;
  }, [
    sessions.length,
    feeType,
    isFeeCompulsory,
    perSessionFee,
    activePackage,
    preparedInvoice,
  ]);
  const chooseFeeType = (type) => {
    // Allow unselecting ONLY when optional (Multi-Day + already has firstSessionMonth invoice)
    if (feeType === type && !isFeeCompulsory) {
      setFeeType(null);
      setPreparedInvoice(null);
      return;
    }
    setFeeType(type);
    setPreparedInvoice(null);
    if (type === "per-session" && feeInfo && perSessionFee === null) {
      Alert.alert(
        "System fee missing",
        `No fee is set for ${minutes} minute sessions. Please add the system session fee in Settings first.`,
      );
    }
  };
    const openCreateMonthlyInvoice = () => {
    if (!activePackage) {
      return Alert.alert("Select Package", "Please select a monthly package first.");
    }
    if (!firstSessionMonth) {
      return Alert.alert("Select Sessions", "Please select schedule sessions first.");
    }
    if (!canChangePackage && editedPrice !== "" && Number(editedPrice) >= Number(activePackage.price || 0)) {
      return Alert.alert(
        "Invalid Discount",
        `Discount must be less than the package rate (Rs ${Number(activePackage.price || 0).toLocaleString()}).`
      );
    }
    navigation.navigate("CreateNewInvoice", {
      fromSchedule: true,
      billingMonth: firstSessionMonth,
      existingDraft: preparedInvoice,
      scheduleChild: {
        _id: childId,
        fullName: feeInfo?.child?.fullName || childName,
        fatherName: feeInfo?.child?.fatherName || "",
        address: feeInfo?.child?.address || "",
        package: {
          _id: activePackage._id,
          name: activePackage.name,
          price: activePackage.price,
          type: "per-month",
        },
        discountedPrice: activeDiscount > 0 ? activeDiscount : null,
      },
    });
  };
  const save = async (skipConflicts = false) => {
    console.log();
    if (!therapistId || !sessions.length || busy) return;
    setBusy(true);
    try {
      const res = await saveChildCustomSchedule(childId, {
        therapistId,
        mode: plan?.mode || "weekly",
        sessionMinutes: minutes,
        sessions,
        allowPast,
        ...(feeType ? { feeType } : {}),
        ...(feeType === "per-month" &&
          activePackage && { packageId: activePackage._id }),
        ...(feeType === "per-month" &&
          !canChangePackage && {
            discountedPrice: editedPrice === "" ? null : Number(editedPrice),
          }),
        ...(feeType === "per-month" &&
          preparedInvoice?.payload && {
            monthlyInvoicePayload: preparedInvoice.payload,
          }),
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
      const savedInvoice = res.data?.invoice || null;

      if (savedInvoice) {
        try {
          await sendInvoiceBroadcast(savedInvoice);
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
          ? `${created} session(s) added. ${skipped} skipped because of conflicts.`
          : `${created} session(s) added.`,
        savedInvoice
          ? `Invoice ${savedInvoice.invoiceNumber} created & sent.`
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
        {!!childName && (
          <Text style={styles.headerSub} numberOfLines={2}>
            Appointments for{" "}
            <Text style={styles.headerSub1}>{childName.trim()}</Text>
          </Text>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.label}>Therapist</Text>

        {selectedTherapist ? (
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
            <View style={styles.searchBox}>
              <Feather name="search" size={16} color="#94A3B8" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search therapist..."
                placeholderTextColor="#94A3B8"
                value={search}
                onChangeText={setSearch}
              />
            </View>

            {loadingList ? (
              <ActivityIndicator
                color={colors.primary}
                style={{ marginVertical: 12 }}
              />
            ) : therapists.length === 0 ? (
              <Text style={styles.muted}>No therapists found.</Text>
            ) : (
              therapists.map((t) => {
                const id = t._id || t.id;
                return (
                  <TouchableOpacity
                    key={id}
                    style={styles.therapistRow}
                    onPress={() => pickTherapist(t)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.radio} />
                    <Text style={styles.therapistName} numberOfLines={1}>
                      {t.fullName || t.name}
                    </Text>
                    {renderSpecChips(t)}
                  </TouchableOpacity>
                );
              })
            )}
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

        {!!therapistId && (
          <CustomSlotPicker
            key={`${therapistId}|${minutes}|${slotGap}|${allowPast}`}
            childId={childId}
            therapistId={therapistId}
            minutes={minutes}
            slotGap={slotGap}
            allowPast={allowPast}
            onSlotGapChange={pickSlotGap}
            onChange={handlePlan}
          />
        )}
        {sessions.length > 0 ? (
          <>
            <Text style={styles.label}>
              Fee type {isFeeCompulsory ? "*" : "(Optional)"}
            </Text>

            {/* Rule 2: Show existing monthly invoice card + Eye button when multi-day & already invoiced */}
            {!isSingleDay &&
              hasFirstMonthInvoice &&
              feeInfo?.firstMonthInvoice && (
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
                        {feeInfo.firstMonthInvoice.invoiceNumber} · Rs{" "}
                        {Number(
                          feeInfo.firstMonthInvoice.totalAmount || 0,
                        ).toLocaleString()}{" "}
                        ({feeInfo.firstMonthInvoice.status})
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.changeBtn}
                      onPress={() =>
                        navigation.navigate("InvoiceView", {
                          invoiceId: feeInfo.firstMonthInvoice._id,
                        })
                      }
                    >
                      <Feather name="eye" size={16} color={colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}

            {/* Dynamic fee options from Rules 1, 2, 3 */}
            <View style={styles.feeTypeRow}>
              {visibleFeeOptions.map((o) => (
                <TouchableOpacity
                  key={o.key}
                  style={[
                    styles.feeTypeBtn,
                    feeType === o.key && styles.feeTypeBtnOn,
                  ]}
                  onPress={() => chooseFeeType(o.key)}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.feeTypeText,
                      feeType === o.key && styles.feeTypeTextOn,
                    ]}
                  >
                    {o.text}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Per-Session info (Rule 4: NO Generate Invoice button here) */}
            {feeType === "per-session" && (
              <View style={styles.feeCard}>
                {perSessionFee === null ? (
                  <Text style={styles.feeWarn}>
                    No fee set for {minutes} min. Add the system session fee in
                    Settings.
                  </Text>
                ) : (
                  <>
                    <Text style={styles.feeLine}>
                      Rs {Number(perSessionFee).toLocaleString()} per session
                    </Text>
                    <Text style={styles.feeSub}>
                      {sessions.length} session(s) = Rs{" "}
                      {(perSessionFee * sessions.length).toLocaleString()}
                    </Text>
                  </>
                )}
              </View>
            )}

            {/* Per-Month card (Rule 4 Generate Invoice + Eye preview, Rule 5 Lock Package / Edit Price) */}
            {feeType === "per-month" && (
              <View style={styles.feeCard}>
                {activePackage ? (
                  <>
                    <View style={styles.feeRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.feeLine}>{activePackage.name}</Text>
                        <Text style={styles.feeSub}>
                          Rs {Number(activePackage.price || 0).toLocaleString()}/month
                          {activeDiscount > 0
                            ? ` · Discount: Rs ${activeDiscount.toLocaleString()} · Net: Rs ${effectiveMonthlyPrice.toLocaleString()}`
                            : ""}
                        </Text>
                      </View>

                      {canChangePackage ? (
                        <TouchableOpacity
                          onPress={() => setPackagePickerOpen(true)}
                          style={styles.changeBtn}
                        >
                          <Text style={styles.changeBtnText}>Change</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={() => setEditingPrice((v) => !v)}
                          style={styles.changeBtn}
                        >
                          <Feather name="edit-2" size={13} color={colors.primary} />
                          <Text style={styles.changeBtnText}>
                            {editingPrice ? "Done" : "Edit Discount"}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {!canChangePackage && (
                      <Text style={[styles.hint, { marginTop: 6, color: "#B45309" }]}>
                        Package cannot be changed while child has active sessions. You can only edit the discount.
                      </Text>
                    )}

                    {!canChangePackage && editingPrice && (
                      <View style={{ marginTop: 10 }}>
                        <Text style={styles.feeSub}>Child Discount Amount (PKR)</Text>
                        <TextInput
                          style={[styles.searchBox, { marginTop: 4, marginBottom: 0 }]}
                          keyboardType="numeric"
                          value={editedPrice}
                          onChangeText={(t) => setEditedPrice(t.replace(/[^0-9.]/g, ""))}
                          placeholder="Enter discount amount (e.g. 2000)"
                          placeholderTextColor="#94A3B8"
                        />
                      </View>
                    )}


                    {/* Rule 4: Generate Monthly Invoice -> CreateNewInvoice -> Preview via Eye button */}
                                        {/* Rule 4: Clear instruction + Generate Monthly Invoice button */}
                    {!preparedInvoice ? (
                      <View style={styles.invoicePromptBox}>
                        <View style={styles.invoicePromptHeader}>
                          <Feather
                            name="info"
                            size={15}
                            color="#B45309"
                          />
                          <Text style={styles.invoicePromptText}>
                            Action required: Tap{" "}
                            <Text style={{ fontFamily: fonts.bold }}>
                              Generate Monthly Invoice
                            </Text>{" "}
                            below to prepare the {firstSessionMonth} invoice before
                            you can review and save this schedule.
                          </Text>
                        </View>

                        <TouchableOpacity
                          style={styles.generateInvoiceBtn}
                          onPress={openCreateMonthlyInvoice}
                          activeOpacity={0.85}
                        >
                          <Feather
                            name="file-plus"
                            size={16}
                            color="#FFFFFF"
                          />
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
                            <Text
                              style={[styles.feeLine, { color: "#0F766E" }]}
                            >
                              Invoice Ready (Saves with Schedule)
                            </Text>
                            <Text style={styles.feeSub}>
                              {firstSessionMonth} · Total: Rs{" "}
                              {Number(
                                preparedInvoice.preview?.totalAmount || 0,
                              ).toLocaleString()}
                            </Text>
                          </View>

                          {/* Eye button: preview formatted invoice before saving */}
                          <TouchableOpacity
                            style={styles.changeBtn}
                            onPress={() =>
                              navigation.navigate("InvoiceView", {
                                previewInvoice: preparedInvoice.preview,
                              })
                            }
                          >
                            <Feather
                              name="eye"
                              size={16}
                              color={colors.primary}
                            />
                          </TouchableOpacity>

                          {/* Edit button: reopen CreateNewInvoice */}
                          <TouchableOpacity
                            style={[styles.changeBtn, { marginLeft: 6 }]}
                            onPress={openCreateMonthlyInvoice}
                          >
                            <Feather
                              name="edit-2"
                              size={14}
                              color={colors.primary}
                            />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.feeRow}
                    onPress={() => setPackagePickerOpen(true)}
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
                      Select or create a package
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </>
        ) : (
          !!therapistId && (
            <Text style={[styles.hint, { marginTop: 10 }]}>
              Select session date(s) above to see fee options.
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
              {feeType === "per-month" && !activePackage
                ? "Select a monthly package above to continue."
                : feeType === "per-month" && activePackage && !preparedInvoice
                ? `Tap "Generate Monthly Invoice (${firstSessionMonth})" above to enable Review.`
                : "Select a fee type above to continue."}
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
        visible={packagePickerOpen}
        selectedId={activePackage?._id}
        onClose={() => setPackagePickerOpen(false)}
        onSelect={(pkg) => {
          setPickedPackage({ _id: pkg._id, name: pkg.name, price: pkg.price });
          setPackagePickerOpen(false);
        }}
      />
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
});
