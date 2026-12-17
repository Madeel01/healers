import React, {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import Feather from '@expo/vector-icons/Feather';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  createInvoiceApi,
  getInvoiceChildrenApi,
} from '../../api/admin/api';
import {
  colors,
  commonStyles,
  fonts,
} from '../../styles/theme';
import { sendInvoiceBroadcast } from '../../utils/invoiceBroadcast';
import {
  fontSize,
  hp,
  wp,
} from '../../utils/responsive';
import PackagePickerModal from './components/PackagePickerModal';

const CHILD_LIMIT = 5;
const SELECTED_CHILDREN_PREVIEW_LIMIT = 3;

const getStartOfToday = () => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
};

const formatDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

// Display format: DD-MM-YYYY
const formatDisplayDate = (dateString) => {
  if (!dateString || typeof dateString !== "string") return "";
  const parts = dateString.split("-");
  if (parts.length !== 3) return dateString;
  const [year, month, day] = parts;
  return `${day}-${month}-${year}`;
};

const parseDate = (dateString) => {
  if (!dateString || typeof dateString !== "string") return getStartOfToday();
  const [year, month, day] = dateString.split("-").map(Number);
  if (!year || !month || !day) return getStartOfToday();
  const d = new Date(year, month - 1, day);
  d.setHours(0, 0, 0, 0);
  return d;
};

const getTodayDate = () => formatDate(getStartOfToday());

const getDefaultDueDate = () => {
  const date = getStartOfToday();
  date.setDate(date.getDate() + 7);
  return formatDate(date);
};
const getCurrentMonthKey = () => formatDate(getStartOfToday()).slice(0, 7);

const shiftMonthKey = (monthKey, delta) => {
  const [y, m] = String(monthKey || getCurrentMonthKey()).split("-").map(Number);
  const d = new Date(y, (m - 1) + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const formatBillingMonthLabel = (monthKey) => {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || "";
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
};
const getInitials = (name = "") => {
  if (!name) return "C";
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
};

const formatMoney = (value) => {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return "0";
  const rounded = Math.round(num * 100) / 100;
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.001;
  return (isWhole ? Math.round(rounded) : rounded).toLocaleString("en-PK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: isWhole ? 0 : 2,
  });
};

const toCleanNumericString = (value, fallback = "0") => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num * 100) / 100;
  return String(
    Math.abs(rounded - Math.round(rounded)) < 0.001
      ? Math.round(rounded)
      : rounded
  );
};

const sanitizeAmountInput = (text = "") => {
  const cleaned = String(text).replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join("").slice(0, 2)}`;
};

const formatPackageType = (type = "") => {
  if (!type) return "";
  return type
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const createEmptyItem = (childId = null) => ({
  id: Date.now().toString(),
  packageId: null,
  package: "Custom Therapy Fee",
  packageType: "per-month",
  packagePrice: "",
  discount: "0",
  childID: childId,
});

const SelectedChildRow = ({ entry, index }) => {
  const child = entry.child || {};
  const isPackage = entry.priceMode === "package" && Boolean(entry.packageObj);

  return (
    <View style={styles.selectedChildCard}>
      {child.profileImage ? (
        <Image source={{ uri: child.profileImage }} style={styles.compactAvatar} />
      ) : (
        <View style={styles.compactAvatarFallback}>
          <Text style={styles.avatarFallbackText}>
            {getInitials(child.fullName)}
          </Text>
        </View>
      )}

      <View style={styles.childInfo}>
        <Text style={styles.compactChildName} numberOfLines={1}>
          {index + 1}. {child.fullName || "Child"}
        </Text>

        {!!child.fatherName && (
          <Text style={styles.childSubtext} numberOfLines={1}>
            Father: {child.fatherName}
          </Text>
        )}

        <View
          style={[
            styles.packageBadge,
            !isPackage && styles.customPriceBadge,
          ]}
        >
          <Feather
            name={isPackage ? "package" : "edit-3"}
            size={fontSize(11)}
            color={isPackage ? "#0369A1" : "#B45309"}
          />
          <Text
            style={[
              styles.packageBadgeText,
              !isPackage && styles.customPriceBadgeText,
            ]}
            numberOfLines={1}
          >
            {isPackage
              ? `${entry.packageObj.name} · PKR ${formatMoney(entry.packageObj.price)}`
              : entry.packagePrice
                ? `Custom · PKR ${formatMoney(entry.packagePrice)}`
                : "Custom Price"}
          </Text>
        </View>
      </View>

      <Feather
        name="check-circle"
        size={fontSize(18)}
        color="#059669"
        style={styles.checkIcon}
      />
    </View>
  );
};

const MultiChildServiceCard = ({
  entry,
  index,
  onSwitchMode,
  onOpenPackagePicker,
  onUpdateEntry,
}) => {
  const rateVal = Number(entry.packagePrice) || 0;
  const discVal = Math.min(Math.max(Number(entry.discount) || 0, 0), rateVal);
  const childNet = Math.max(rateVal - discVal, 0);

  return (
    <View style={styles.card}>
      <View style={styles.multiServiceHeader}>
        <View style={styles.indexPill}>
          <Text style={styles.indexPillText}>{index + 1}</Text>
        </View>
        <View style={styles.multiServiceHeaderInfo}>
          <Text style={styles.multiServiceChildName} numberOfLines={1}>
            {entry.child?.fullName || "Child"}
          </Text>
          <Text style={styles.multiServiceSubtitle} numberOfLines={1}>
            Services &amp; Items
          </Text>
        </View>
        <View
          style={[
            styles.modeStatusPill,
            entry.priceMode === "custom" && styles.modeStatusPillCustom,
          ]}
        >
          <Text
            style={[
              styles.modeStatusPillText,
              entry.priceMode === "custom" && styles.modeStatusPillTextCustom,
            ]}
            numberOfLines={1}
          >
            {entry.priceMode === "package" ? "Package" : "Custom"}
          </Text>
        </View>
      </View>

      <View style={styles.priceModeRow}>
        <TouchableOpacity
          style={[
            styles.priceModeBtn,
            entry.priceMode === "package" && styles.priceModeBtnActive,
          ]}
          activeOpacity={0.8}
          onPress={() => onSwitchMode(entry, "package")}
        >
          <Feather
            name="package"
            size={fontSize(13)}
            color={entry.priceMode === "package" ? "#FFFFFF" : colors.primary}
          />
          <Text
            style={[
              styles.priceModeText,
              entry.priceMode === "package" && styles.priceModeTextActive,
            ]}
            numberOfLines={1}
          >
            Package Price
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.priceModeBtn,
            entry.priceMode === "custom" && styles.priceModeBtnActive,
          ]}
          activeOpacity={0.8}
          onPress={() => onSwitchMode(entry, "custom")}
        >
          <Feather
            name="edit-3"
            size={fontSize(13)}
            color={entry.priceMode === "custom" ? "#FFFFFF" : colors.primary}
          />
          <Text
            style={[
              styles.priceModeText,
              entry.priceMode === "custom" && styles.priceModeTextActive,
            ]}
            numberOfLines={1}
          >
            Custom Price
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.itemBox}>
        {entry.priceMode === "package" ? (
          <>
            <View style={styles.itemHeaderRow}>
              <Text style={styles.itemSectionLabel} numberOfLines={1}>
                Service Package
              </Text>
              <TouchableOpacity
                style={styles.inlineEditChip}
                activeOpacity={0.8}
                onPress={() => onOpenPackagePicker(entry.childId)}
              >
                <Feather name="repeat" size={fontSize(12)} color={colors.primary} />
                <Text style={styles.inlineEditChipText} numberOfLines={1}>
                  {entry.packageObj ? "Change Package" : "Select Package"}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.packageDisplay}>
              <View style={styles.packageIcon}>
                <Feather name="package" size={fontSize(16)} color="#0369A1" />
              </View>
              <View style={styles.packageDisplayInfo}>
                <Text
                  style={[
                    styles.packageName,
                    !entry.packageObj && styles.packageEmpty,
                  ]}
                  numberOfLines={1}
                >
                  {entry.packageObj?.name || "No package selected"}
                </Text>
                <Text style={styles.packageType} numberOfLines={1}>
                  Per Month
                </Text>
              </View>
            </View>

            {!!entry.packageObj && (
              <View style={[styles.row, { marginTop: 4, marginBottom: 4 }]}>
                <View style={styles.halfColumn}>
                  <Text style={styles.fieldLabel} numberOfLines={1}>
                    Package Price
                  </Text>
                  <View style={styles.readOnlyInput}>
                    <Text
                      style={styles.readOnlyInputText}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                    >
                      PKR {formatMoney(rateVal)}
                    </Text>
                  </View>
                </View>

                <View style={styles.halfColumn}>
                  <Text style={styles.fieldLabel} numberOfLines={1}>
                    Discount
                  </Text>
                  <TextInput
                    style={styles.textInput}
                    keyboardType="numeric"
                    value={String(entry.discount ?? "0")}
                    onChangeText={(text) =>
                      onUpdateEntry(entry.childId, {
                        discount: sanitizeAmountInput(text),
                      })
                    }
                    placeholder="0"
                    placeholderTextColor="#94A3B8"
                  />
                </View>
              </View>
            )}
          </>
        ) : (
          <View style={[styles.row, { marginBottom: 4 }]}>
            <View style={styles.halfColumn}>
              <Text style={styles.fieldLabel} numberOfLines={1}>
                Custom Price
              </Text>
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={String(entry.packagePrice ?? "")}
                onChangeText={(text) =>
                  onUpdateEntry(entry.childId, {
                    packagePrice: sanitizeAmountInput(text),
                  })
                }
                placeholder="e.g. 15000"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View style={styles.halfColumn}>
              <Text style={styles.fieldLabel} numberOfLines={1}>
                Discount
              </Text>
              <TextInput
                style={styles.textInput}
                keyboardType="numeric"
                value={String(entry.discount ?? "0")}
                onChangeText={(text) =>
                  onUpdateEntry(entry.childId, {
                    discount: sanitizeAmountInput(text),
                  })
                }
                placeholder="0"
                placeholderTextColor="#94A3B8"
              />
            </View>
          </View>
        )}

        <View style={styles.summaryDivider} />
        <View style={styles.summaryTotalRow}>
          <Text style={styles.totalLabel} numberOfLines={1}>
            Child Invoice Total
          </Text>
          <Text
            style={styles.totalValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
          >
            PKR {formatMoney(childNet)}
          </Text>
        </View>
      </View>
    </View>
  );
};

export default function CreateNewInvoiceScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const fromSchedule = Boolean(route?.params?.fromSchedule);
  const scheduleChild = route?.params?.scheduleChild || null;
  const scheduleChildren = Array.isArray(route?.params?.scheduleChildren)
    ? route.params.scheduleChildren
    : [];
  const isMultiSchedule = fromSchedule && Boolean(route?.params?.multiChildSchedule) && scheduleChildren.length > 0;
  const existingDrafts = route?.params?.existingDrafts || {};
  const scheduleBillingMonth = route?.params?.billingMonth || null;
  const existingDraft = route?.params?.existingDraft || null;
  const regenerateFromInvoice = route?.params?.regenerateFromInvoice || null;
  const initialBillingMonth =
    scheduleBillingMonth ||
    regenerateFromInvoice?.billingMonth ||
    getCurrentMonthKey();

  const [multiEntries, setMultiEntries] = useState([]);
  const [pkgPickerTargetCid, setPkgPickerTargetCid] = useState(null);
  const [showAllSelectedChildren, setShowAllSelectedChildren] = useState(false);

  const [allowOldMonth, setAllowOldMonth] = useState(
    Boolean(initialBillingMonth < getCurrentMonthKey())
  );
  const [childSearch, setChildSearch] = useState("");
  const [children, setChildren] = useState([]);
  const [selectedChild, setSelectedChild] = useState(null);
  const [childrenLoading, setChildrenLoading] = useState(false);
  const [childrenLoadingMore, setChildrenLoadingMore] = useState(false);
  const [childPage, setChildPage] = useState(1);
  const [childHasMore, setChildHasMore] = useState(false);
  const [billingMonth, setBillingMonth] = useState(initialBillingMonth);
  const [invoiceDate, setInvoiceDate] = useState(getTodayDate());
  const [dueDate, setDueDate] = useState(getDefaultDueDate());
  const [showInvoiceDatePicker, setShowInvoiceDatePicker] = useState(false);
  const [showDueDatePicker, setShowDueDatePicker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [priceMode, setPriceMode] = useState("package");
  

  const [items, setItems] = useState([
    {
      id: "1",
      packageId: null,
      package: "",
      packageType: "",
      discount: "0",
      packagePrice: "0",
      childID: null,
    },
  ]);
    const todayMinDate = getStartOfToday();
  const parsedInvoiceDate = parseDate(invoiceDate);
  const invoiceDateMin = allowOldMonth ? undefined : todayMinDate;
  const dueDateMinDate = allowOldMonth
    ? parsedInvoiceDate
    : parsedInvoiceDate > todayMinDate
      ? parsedInvoiceDate
      : todayMinDate;

  const toggleAllowOldMonth = () => {
    setAllowOldMonth((prev) => {
      const next = !prev;
      if (!next) {
        const curMonth = getCurrentMonthKey();
        if (billingMonth < curMonth) setBillingMonth(curMonth);
        if (parseDate(invoiceDate) < todayMinDate) {
          const todayStr = getTodayDate();
          setInvoiceDate(todayStr);
          if (parseDate(dueDate) < todayMinDate) {
            setDueDate(getDefaultDueDate());
          }
        }
      }
      return next;
    });
  };

  const openInvoiceDatePicker = () => {
    setShowDueDatePicker(false);
    setShowInvoiceDatePicker(true);
  };

  const openDueDatePicker = () => {
    setShowInvoiceDatePicker(false);
    setShowDueDatePicker(true);
  };

  const handleInvoiceDateChange = (event, selectedDate) => {
    if (Platform.OS === "android") {
      setShowInvoiceDatePicker(false);
    }
    if (event?.type === "dismissed" || !selectedDate) return;

    const picked = new Date(selectedDate);
    picked.setHours(0, 0, 0, 0);
    const safePicked = !allowOldMonth && picked < todayMinDate ? todayMinDate : picked;
    const formatted = formatDate(safePicked);
    setInvoiceDate(formatted);

    // Sync billingMonth to picked invoiceDate month when not locked to scheduleBillingMonth
    if (!scheduleBillingMonth && !regenerateFromInvoice?.billingMonth) {
      setBillingMonth(formatted.slice(0, 7));
    }

    // Keep Due Date >= Invoice Date
    if (parseDate(dueDate) < safePicked) {
      setDueDate(formatted);
    }
  };

  const handleDueDateChange = (event, selectedDate) => {
    if (Platform.OS === "android") {
      setShowDueDatePicker(false);
    }
    if (event?.type === "dismissed" || !selectedDate) return;

    const picked = new Date(selectedDate);
    picked.setHours(0, 0, 0, 0);
    const safePicked = picked < dueDateMinDate ? dueDateMinDate : picked;
    setDueDate(formatDate(safePicked));
  };

  const buildPackageItem = (child) => {
    const pkgPrice = Number(child?.package?.price) || 0;
    const discountAmt =
      child?.discountedPrice !== null && child?.discountedPrice !== undefined
        ? Math.min(Math.max(Number(child.discountedPrice) || 0, 0), pkgPrice)
        : 0;

    return {
      id: Date.now().toString(),
      packageId: child.package._id || null,
      packagePrice: toCleanNumericString(pkgPrice, "0"),
      package: child.package.name || "",
      packageType: child.package.type || "per-month",
      discount: toCleanNumericString(discountAmt, "0"),
      childID: child._id || child.id || null,
    };
  };

  const handleSwitchPriceMode = (mode) => {
    if (mode === "package") {
      if (!selectedChild?.package) {
        Alert.alert(
          "No Package Assigned",
          "This child does not have a package assigned. Use Custom Price instead."
        );
        return;
      }
      setPriceMode("package");
      setItems([buildPackageItem(selectedChild)]);
      return;
    }

    setPriceMode("custom");
    setItems((prev) => {
      const current = prev[0] || createEmptyItem(selectedChild?._id || null);
      return [
        {
          ...current,
          packageId: null,
          package: current.package || "Monthly Fee",
          packagePrice:
            current.packagePrice !== undefined &&
            current.packagePrice !== null &&
            Number(current.packagePrice) > 0
              ? String(current.packagePrice)
              : "",
          discount: String(current.discount || "0"),
          packageType: "per-month",
        },
      ];
    });
  };

  const updateFirstItemField = (field, value) => {
    setItems((prev) => {
      const current = prev[0] || createEmptyItem(selectedChild?._id || null);
      return [{ ...current, [field]: value }];
    });
  };
  const searchTimerRef = useRef(null);
  const requestIdRef = useRef(0);

  const loadChildren = useCallback(
    async ({ search = "", page = 1, append = false } = {}) => {
      const requestId = ++requestIdRef.current;

      try {
        if (append) {
          setChildrenLoadingMore(true);
        } else {
          setChildrenLoading(true);
        }

        const response = await getInvoiceChildrenApi({
          search: search.trim(),
          page,
          limit: CHILD_LIMIT,
        });

        if (requestId !== requestIdRef.current) {
          return;
        }

        const result = response;

        if (!result?.success) {
          if (!append) {
            setChildren([]);
          }
          setChildHasMore(false);
          return;
        }

        const newChildren = Array.isArray(result.data)
          ? result.data
          : [];

        if (append) {
          setChildren(
            (previous) => {
              const existingIds = new Set(
                previous.map((child) => String(child._id || child.id)),
              );

              const uniqueChildren = newChildren.filter(
                (child) => !existingIds.has(String(child._id || child.id)),
              );

              return [
                ...previous,
                ...uniqueChildren,
              ];
            },
          );
        } else {
          setChildren(newChildren);
        }
        setChildPage(Number(result?.pagination?.page) || page);
        setChildHasMore(Boolean(result?.pagination?.hasMore));
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }

        console.log(
          "getInvoiceChildren error:",
          error?.response?.data || error?.message || error,
        );

        if (!append) {
          setChildren([]);
        }
        setChildHasMore(false);
      } finally {
        if (requestId === requestIdRef.current) {
          setChildrenLoading(false);
          setChildrenLoadingMore(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (fromSchedule) return undefined;
    loadChildren({ search: "", page: 1 });

    return () => {
      requestIdRef.current += 1;

      if (
        searchTimerRef.current
      ) {
        clearTimeout(searchTimerRef.current);
      }
    };
  }, [loadChildren]);

  useEffect(() => {
    if (selectedChild || fromSchedule) {
      return undefined;
    }

    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
    }

    searchTimerRef.current = setTimeout(() => {
      setChildPage(1);

      loadChildren({
        search: childSearch,
        page: 1,
      });
    }, 500);

    return () => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current);
      }
    };
  }, [childSearch, selectedChild, loadChildren]);
    useEffect(() => {
    if (!fromSchedule || !scheduleChild) return;

    setSelectedChild(scheduleChild);

    if (scheduleBillingMonth) {
      setBillingMonth(scheduleBillingMonth);
      if (scheduleBillingMonth < getCurrentMonthKey()) {
        setAllowOldMonth(true);
      }
    }
    if (existingDraft?.payload) {
      const draftInvDate = existingDraft.payload.invoiceDate || getTodayDate();
      const draftDueDate = existingDraft.payload.dueDate || getDefaultDueDate();
      const isOld =
        (existingDraft.payload.billingMonth || scheduleBillingMonth || "") <
        getCurrentMonthKey();
      setInvoiceDate(
        !isOld && parseDate(draftInvDate) < getStartOfToday()
          ? getTodayDate()
          : draftInvDate
      );
      setDueDate(
        !isOld && parseDate(draftDueDate) < getStartOfToday()
          ? getDefaultDueDate()
          : draftDueDate
      );

      const first = existingDraft.payload.items?.[0];
      if (first) {
        const isCustomDraft =
          !scheduleChild.package ||
          Number(first.rate) !== Number(scheduleChild.package.price) ||
          first.serviceName !== scheduleChild.package.name;

        setPriceMode(isCustomDraft ? "custom" : "package");
        setItems([
          {
            id: "1",
            packageId: scheduleChild.package?._id || null,
            packagePrice: String(Number(first.rate) || 0),
            package: first.serviceName || scheduleChild.package?.name || "",
            packageType: "per-month",
            discount: String(Number(first.discount) || 0),
            childID: scheduleChild._id,
          },
        ]);
      }
      return;
    }

    if (scheduleChild.package) {
      setPriceMode("package");
      setItems([buildPackageItem(scheduleChild)]);
    } else {
      setPriceMode("custom");
      setItems([createEmptyItem(scheduleChild._id)]);
    }
  }, [fromSchedule, scheduleChild, existingDraft]);
    useEffect(() => {
    if (!regenerateFromInvoice?.childId) return;
    let alive = true;

    (async () => {
      try {
        setChildrenLoading(true);
        const res = await getInvoiceChildrenApi({
          search: regenerateFromInvoice.childName || "",
          page: 1,
          limit: 20,
        });
        if (!alive || !res?.success) return;

        const match = (res.data || []).find(
          (c) => String(c._id || c.id) === String(regenerateFromInvoice.childId)
        );
        if (match) {
          handleSelectChild(match);
        }
      } catch (err) {
        console.log("regenerate prefill error:", err?.message);
      } finally {
        if (alive) setChildrenLoading(false);
      }
    })();

    return () => { alive = false; };
  }, [regenerateFromInvoice]);

  const handleLoadMoreChildren = () => {
    if (childrenLoading || childrenLoadingMore || !childHasMore) {
      return;
    }

    loadChildren({
      search: childSearch,
      page: childPage + 1,
      append: true,
    });
  };

  const handleSelectChild = (child) => {
    requestIdRef.current += 1;

    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
    }

    setSelectedChild(child);
    setChildSearch("");
    setChildren([]);
    setChildHasMore(false);
    setChildrenLoading(false);
    setChildrenLoadingMore(false);

    if (child?.package) {
      setPriceMode("package");
      setItems([buildPackageItem(child)]);
    } else {
      setPriceMode("custom");
      setItems([createEmptyItem(child?._id || child?.id || null)]);
    }
  };

  const handleChangeChild = () => {
    requestIdRef.current += 1;

    setSelectedChild(null);
    setPriceMode("package");
    setChildSearch("");
    setChildPage(1);
    setChildHasMore(false);

    setItems([
      {
        id: "1",
        packageId: null,
        package: "",
        packageType: "",
        discount: "0",
        packagePrice: "0",
        childID: null,
      },
    ]);

    loadChildren({
      search: "",
      page: 1,
    });
  };

  const subtotal = items.reduce((sum, item) => {
    const packagePrice = Number(item.packagePrice) || 0;
    const discount = Math.max(Number(item.discount) || 0, 0);
    const discountAmount = Math.min(discount, packagePrice);
    const finalPrice = packagePrice - discountAmount;
    return sum + finalPrice;
  }, 0);

  const taxPercentage = 0;
  const tax = subtotal * (taxPercentage / 100);
  const totalAmount = subtotal + tax;

  const validateForm = () => {
    if (!selectedChild) {
      Alert.alert(
        "Select Child",
        "Please select a child.",
      );

      return false;
    }

    if (!invoiceDate.trim()) {
      Alert.alert(
        "Invoice Date",
        "Please enter the invoice date.",
      );

      return false;
    }

    if (!dueDate.trim()) {
      Alert.alert(
        "Due Date",
        "Please enter the due date.",
      );

      return false;
    }

        for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const rate = Number(item.packagePrice);
      const discount = Number(item.discount || 0);

      if (priceMode === "package" && !String(item.package || "").trim()) {
        Alert.alert(
          "Package Required",
          "No package is assigned to this child. Switch to Custom Price to enter a price."
        );
        return false;
      }

      if (Number.isNaN(rate) || rate <= 0) {
        Alert.alert(
          "Invalid Price",
          "Please enter a valid price greater than 0."
        );
        return false;
      }

      if (Number.isNaN(discount) || discount < 0 || discount > rate) {
        Alert.alert(
          "Invalid Discount",
          "Discount must be between 0 and the entered price."
        );
        return false;
      }
    }

    return true;
  };

    const buildInvoicePayload = (status = "Pending") => {
    const childId = selectedChild?._id || selectedChild?.id;
    const isCustom = priceMode === "custom";

    return {
      childId,
      invoiceDate,
      dueDate,
      isCustomPrice: isCustom,
      billingMonth:
        scheduleBillingMonth ||
        regenerateFromInvoice?.billingMonth ||
        billingMonth ||
        invoiceDate.slice(0, 7),

      items: items.map((item) => {
        const rate = Number(item.packagePrice) || 0;
        const discount = Math.min(Math.max(Number(item.discount) || 0, 0), rate);
        const quantity = 1;
        const amount = Math.max(rate * quantity - discount, 0);

        return {
          packageId: isCustom ? null : item.packageId || null,
          serviceName: isCustom
            ? "Monthly Fee"
            : String(item.package || "").trim(),
          description: isCustom
            ? "Monthly Fee"
            : item.packageType
            ? formatPackageType(item.packageType)
            : "",
          quantity,
          rate,
          discount,
          amount: Number(amount.toFixed(2)),
          durationUnit:
            !isCustom && item.packageType === "per-session"
              ? "session"
              : "month",
        };
      }),

      clinicalSummary: "",
      notes: "Thanks for your business.",
      termsAndConditions: "",
      status,
    };
  };

  useEffect(() => {
    if (!isMultiSchedule) return;
    if (scheduleBillingMonth) {
      setBillingMonth(scheduleBillingMonth);
      if (scheduleBillingMonth < getCurrentMonthKey()) {
        setAllowOldMonth(true);
      }
    }
    const firstExisting = Object.values(existingDrafts || {}).find((d) => d?.payload);
    if (firstExisting?.payload) {
      const isOld =
        (firstExisting.payload.billingMonth || scheduleBillingMonth || "") <
        getCurrentMonthKey();
      const dInv = firstExisting.payload.invoiceDate || getTodayDate();
      const dDue = firstExisting.payload.dueDate || getDefaultDueDate();
      setInvoiceDate(!isOld && parseDate(dInv) < getStartOfToday() ? getTodayDate() : dInv);
      setDueDate(!isOld && parseDate(dDue) < getStartOfToday() ? getDefaultDueDate() : dDue);
    }

    const built = scheduleChildren.map((child) => {
      const cid = String(child._id || child.id);
      const draft = existingDrafts?.[cid];
      const firstItem = draft?.payload?.items?.[0];
      if (firstItem) {
        const isCustomDraft = Boolean(draft?.payload?.isCustomPrice) || !child.package;
        const pkg = draft?.selectedPackage || child.package || null;
        return {
          child,
          childId: cid,
          priceMode: isCustomDraft ? "custom" : "package",
          packageObj: pkg,
          packagePrice: toCleanNumericString(firstItem.rate, "0"),
          discount: toCleanNumericString(firstItem.discount, "0"),
        };
      }
      if (child.package) {
        const pkgPrice = Number(child.package.price) || 0;
        const disc =
          child.discountedPrice != null
            ? Math.min(Math.max(Number(child.discountedPrice) || 0, 0), pkgPrice)
            : 0;
        return {
          child,
          childId: cid,
          priceMode: "package",
          packageObj: child.package,
          packagePrice: toCleanNumericString(pkgPrice, "0"),
          discount: toCleanNumericString(disc, "0"),
        };
      }
      return {
        child,
        childId: cid,
        priceMode: "custom",
        packageObj: null,
        packagePrice: "",
        discount: "0",
      };
    });
    setMultiEntries(built);
  }, [isMultiSchedule, scheduleBillingMonth]);

  const updateMultiEntry = (cid, patch) => {
    setMultiEntries((prev) =>
      prev.map((e) => (e.childId === String(cid) ? { ...e, ...patch } : e))
    );
  };

  const handleMultiSwitchMode = (entry, mode) => {
    if (mode === "package") {
      if (!entry.packageObj) {
        setPkgPickerTargetCid(entry.childId);
        return;
      }
      updateMultiEntry(entry.childId, {
        priceMode: "package",
        packagePrice: toCleanNumericString(entry.packageObj.price, "0"),
      });
      return;
    }
    updateMultiEntry(entry.childId, {
      priceMode: "custom",
    });
  };

  const handleSubmitMultiScheduleInvoices = () => {
    if (submitting || !multiEntries.length) return;
    if (!invoiceDate || !dueDate) {
      Alert.alert("Missing Dates", "Please select invoice date and due date.");
      return;
    }

    const draftsMap = {};
    const targetMonth = scheduleBillingMonth || billingMonth || invoiceDate.slice(0, 7);

    for (const entry of multiEntries) {
      const name = entry.child?.fullName || "Child";
      const isCustom = entry.priceMode === "custom";
      const rate = Number(entry.packagePrice);
      const discount = Number(entry.discount || 0);

      if (!isCustom && !entry.packageObj) {
        Alert.alert("Package Missing", `Please select a package or choose Custom Price for ${name}.`);
        return;
      }
      if (Number.isNaN(rate) || rate <= 0) {
        Alert.alert("Invalid Price", `Please enter a valid price greater than 0 for ${name}.`);
        return;
      }
      if (Number.isNaN(discount) || discount < 0 || discount > rate) {
        Alert.alert("Invalid Discount", `Discount must be between 0 and the price for ${name}.`);
        return;
      }

      const amount = Number(Math.max(rate - discount, 0).toFixed(2));
      const itemObj = {
        packageId: isCustom ? null : (entry.packageObj?._id || null),
        serviceName: isCustom ? "Monthly Fee" : String(entry.packageObj?.name || "Monthly Package").trim(),
        description: isCustom ? "Monthly Fee" : "Per Month",
        quantity: 1,
        rate,
        discount,
        amount,
        durationUnit: "month",
      };

      const payload = {
        childId: entry.childId,
        invoiceDate,
        dueDate,
        isCustomPrice: isCustom,
        billingMonth: targetMonth,
        items: [itemObj],
        clinicalSummary: "",
        notes: "Thanks for your business.",
        termsAndConditions: "",
        status: "Pending",
      };

      const preview = {
        invoiceNumber: "PREVIEW",
        childId: entry.child,
        invoiceDate,
        dueDate,
        billingMonth: targetMonth,
        status: "Draft",
        items: [itemObj],
        subTotal: rate,
        discountAmount: discount,
        taxPercentage: 0,
        taxAmount: 0,
        totalAmount: amount,
        paidAmount: 0,
        balanceDue: amount,
        notes: payload.notes,
      };

      draftsMap[entry.childId] = {
        childId: entry.childId,
        selectedPackage: !isCustom && entry.packageObj
          ? {
              _id: entry.packageObj._id,
              name: entry.packageObj.name,
              price: entry.packageObj.price,
            }
          : null,
        payload,
        preview,
      };
    }

    navigation.popTo(
      "ChildCustomAppointment",
      { preparedMonthlyInvoicesMap: draftsMap },
      { merge: true }
    );
  };

  const handleSubmitInvoice = async (status = "Pending") => {
    if (isMultiSchedule) {
      handleSubmitMultiScheduleInvoices();
      return;
    }
    if (!validateForm() || submitting) {
      return;
    }

    let createdInvoice = null;

    try {
      setSubmitting(true);

      const payload = buildInvoicePayload(status);
      if (fromSchedule) {
        const firstItem = payload.items[0];
        const preview = {
          invoiceNumber: "PREVIEW",
          childId: scheduleChild,
          invoiceDate: payload.invoiceDate,
          dueDate: payload.dueDate,
          billingMonth: scheduleBillingMonth,
          status: "Draft",
          items: payload.items,
          subTotal: Number(firstItem?.rate || 0),
          discountAmount: Number(firstItem?.discount || 0),
          taxPercentage: 0,
          taxAmount: 0,
          totalAmount: Number(totalAmount.toFixed(2)),
          paidAmount: 0,
          balanceDue: Number(totalAmount.toFixed(2)),
          notes: payload.notes,
        };
        navigation.popTo(
          "ChildCustomAppointment",
          {
            preparedMonthlyInvoice: {
              childId: String(scheduleChild?._id || ""),
              payload: { ...payload, isCustomPrice: priceMode === "custom" },
              preview,
            },
          },
          {
            merge: true,
          }
        );
        return;
      }

      const response = await createInvoiceApi(payload);

      const result = response?.data?.success
        ? response.data
        : response;

      if (!result?.success) {
        throw new Error(
          result?.message || "Unable to create invoice.",
        );
      }

      createdInvoice = result.data;

      let notificationSent = false;

      if (status === "Pending") {
        try {
          await sendInvoiceBroadcast({
            ...createdInvoice,
            childId: payload.childId,
          });

          notificationSent = true;
        } catch (broadcastError) {
          console.error(
            "Invoice broadcast error:",
            broadcastError?.response?.data
              || broadcastError?.message,
          );
        }
      }

      Alert.alert(
        status === "Draft" ? "Draft Saved" : "Invoice Created",
        status === "Draft"
          ? "Invoice draft saved successfully."
          : notificationSent
          ? "Invoice created and notification sent successfully."
          : "Invoice created successfully, but notification could not be sent.",
        [
          {
            text: "View Invoice",
            onPress: () => {
              navigation.replace("InvoiceView", {
                invoiceId: createdInvoice._id,
              });
            },
          },
          {
            text: "Done",
            onPress: () => navigation.goBack(),
          },
        ],
      );
    } catch (error) {
      Alert.alert(
        "Error",
        error?.response?.data?.message
          || error?.message
          || "Unable to create invoice.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const visibleSelectedChildren = showAllSelectedChildren
    ? multiEntries
    : multiEntries.slice(0, SELECTED_CHILDREN_PREVIEW_LIMIT);
  const hiddenChildrenCount = Math.max(
    multiEntries.length - SELECTED_CHILDREN_PREVIEW_LIMIT,
    0
  );
  const multiGrandTotal = multiEntries.reduce((sum, entry) => {
    const rate = Number(entry.packagePrice) || 0;
    const disc = Math.min(Math.max(Number(entry.discount) || 0, 0), rate);
    return sum + Math.max(rate - disc, 0);
  }, 0);

  return (
    <View style={[styles.mainContainer, commonStyles.container]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "padding"}
      >
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: hp(28) + insets.bottom },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Feather
                name="user-check"
                size={fontSize(18)}
                color={colors.primary}
              />

              <Text style={styles.cardHeaderTitle} numberOfLines={1}>
                {isMultiSchedule
                  ? `Selected Children (${multiEntries.length})`
                  : "Client Selection"}
              </Text>
            </View>

            {isMultiSchedule ? (
              <View style={styles.selectedChildrenStack}>
                {visibleSelectedChildren.map((entry, idx) => (
                  <SelectedChildRow
                    key={entry.childId}
                    entry={entry}
                    index={idx}
                  />
                ))}

                {hiddenChildrenCount > 0 && (
                  <TouchableOpacity
                    style={styles.seeMoreBtn}
                    activeOpacity={0.75}
                    onPress={() => setShowAllSelectedChildren((prev) => !prev)}
                  >
                    <Text style={styles.seeMoreBtnText}>
                      {showAllSelectedChildren
                        ? "Show Less"
                        : `See More (+${hiddenChildrenCount} more)`}
                    </Text>
                    <Feather
                      name={showAllSelectedChildren ? "chevron-up" : "chevron-down"}
                      size={fontSize(15)}
                      color={colors.primary}
                    />
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <>
                <Text style={styles.inputLabel}>
                  Select Child
                </Text>

                {!selectedChild
              ? (
                <>
                  <View style={styles.searchContainer}>
                    <Feather
                      name="search"
                      size={fontSize(18)}
                      color="#64748B"
                      style={styles.searchIcon}
                    />

                    <TextInput
                      style={styles.searchInput}
                      value={childSearch}
                      onChangeText={setChildSearch}
                      placeholder="Search child by name, email, phone or father..."
                      placeholderTextColor="#94A3B8"
                      autoCorrect={false}
                      autoCapitalize="none"
                    />

                    {childrenLoading
                      ? (
                        <ActivityIndicator
                          size="small"
                          color={colors.primary}
                        />
                      )
                      : childSearch
                      ? (
                        <TouchableOpacity
                          onPress={() => setChildSearch("")}
                        >
                          <Feather
                            name="x"
                            size={fontSize(18)}
                            color="#94A3B8"
                          />
                        </TouchableOpacity>
                      )
                      : null}
                  </View>

                  <View style={styles.childrenList}>
                    {childrenLoading && children.length === 0
                      ? (
                        <View style={styles.childLoadingContainer}>
                          <ActivityIndicator
                            size="small"
                            color={colors.primary}
                          />

                          <Text style={styles.childLoadingText}>
                            Loading children...
                          </Text>
                        </View>
                      )
                      : children.length === 0
                      ? (
                        <View style={styles.noChildrenContainer}>
                          <View style={styles.emptyIconCircle}>
                            <Feather
                              name="users"
                              size={fontSize(24)}
                              color="#94A3B8"
                            />
                          </View>

                          <Text style={styles.noChildrenTitle}>
                            No children found
                          </Text>

                          <Text style={styles.noChildrenText}>
                            Try another name, email, phone, father name or CNIC.
                          </Text>
                        </View>
                      )
                      : (
                        <>
                          {children.map((child) => {
                            const childId = child._id || child.id;

                            return (
                              <TouchableOpacity
                                key={String(childId)}
                                style={styles.childSearchItem}
                                activeOpacity={0.7}
                                onPress={() => handleSelectChild(child)}
                              >
                                {child.profileImage
                                  ? (
                                    <Image
                                      source={{ uri: child.profileImage }}
                                      style={styles.searchAvatar}
                                    />
                                  )
                                  : (
                                    <View style={styles.avatarFallback}>
                                      <Text style={styles.avatarFallbackText}>
                                        {getInitials(child.fullName)}
                                      </Text>
                                    </View>
                                  )}

                                <View style={styles.childSearchInfo}>
                                  <Text
                                    style={styles.childSearchName}
                                    numberOfLines={1}
                                  >
                                    {child.fullName}
                                  </Text>

                                  <Text
                                    style={styles.childSearchMeta}
                                    numberOfLines={1}
                                  >
                                    {child.fatherName
                                      ? `Father: ${child.fatherName}`
                                      : "Father information not available"}
                                  </Text>

                                  <Text
                                    style={styles.childSearchEmail}
                                    numberOfLines={1}
                                  >
                                    {child.email || child.phone || "No contact information"}
                                  </Text>

                                  {child.package && (
                                    <Text
                                      style={styles.packageSearchText}
                                      numberOfLines={1}
                                    >
                                      Package: {child.package.name}
                                      {" • "}
                                      PKR {formatMoney(
                                        // child.discountedPrice !== null && child.discountedPrice !== undefined;  ? child.discountedPrice
                                        child.package.price,
                                      )}
                                    </Text>
                                  )}
                                </View>

                                <Feather
                                  name="chevron-right"
                                  size={fontSize(20)}
                                  color="#94A3B8"
                                />
                              </TouchableOpacity>
                            );
                          })}

                          {childHasMore && (
                            <TouchableOpacity
                              style={styles.loadMoreChildrenBtn}
                              activeOpacity={0.7}
                              disabled={childrenLoadingMore}
                              onPress={handleLoadMoreChildren}
                            >
                              {childrenLoadingMore
                                ? (
                                  <ActivityIndicator
                                    size="small"
                                    color={colors.primary}
                                  />
                                )
                                : (
                                  <>
                                    <Feather
                                      name="plus-circle"
                                      size={fontSize(16)}
                                      color={colors.primary}
                                    />

                                    <Text style={styles.loadMoreChildrenText}>
                                      Load More
                                    </Text>
                                  </>
                                )}
                            </TouchableOpacity>
                          )}
                        </>
                      )}
                  </View>
                </>
              )
              : (
                <View style={styles.selectedChildCard}>
                  {selectedChild.profileImage
                    ? (
                      <Image
                        source={{
                          uri: selectedChild.profileImage,
                        }}
                        style={styles.avatar}
                      />
                    )
                    : (
                      <View style={styles.selectedAvatarFallback}>
                        <Text style={styles.avatarFallbackText}>
                          {getInitials(selectedChild.fullName)}
                        </Text>
                      </View>
                    )}

                  <View style={styles.childInfo}>
                    <Text
                      style={styles.childName}
                      numberOfLines={1}
                    >
                      {selectedChild.fullName}
                    </Text>

                    <Text
                      style={styles.childSubtext}
                      numberOfLines={1}
                    >
                      {selectedChild.fatherName
                        ? `Father: ${selectedChild.fatherName}`
                        : "Father information not available"}
                    </Text>

                    {!!selectedChild.fatherCnic && (
                      <Text
                        style={styles.childEmail}
                        numberOfLines={1}
                      >
                        CNIC: {selectedChild.fatherCnic}
                      </Text>
                    )}

                    {!!selectedChild.email && (
                      <Text
                        style={styles.childEmail}
                        numberOfLines={1}
                      >
                        {selectedChild.email}
                      </Text>
                    )}

                    {!!selectedChild.package && (
                      <View
                        style={styles.packageBadge}
                      >
                        <Feather
                          name="package"
                          size={fontSize(12)}
                          color="#0369A1"
                        />

                        <Text
                          style={styles.packageBadgeText}
                          numberOfLines={1}
                        >
                          {selectedChild.package.name}
                        </Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.selectedActions}>
                    <Feather
                      name="check-circle"
                      size={fontSize(20)}
                      color="#059669"
                    />
                    {!fromSchedule && (
                      <TouchableOpacity
                        style={styles.changeChildBtn}
                        onPress={handleChangeChild}
                      >
                        <Feather
                          name="edit-2"
                          size={fontSize(14)}
                          color={colors.primary}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
              </>
            )}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Feather
                name="file-text"
                size={fontSize(18)}
                color={colors.primary}
              />
              <Text style={styles.cardHeaderTitle}>Billing Details</Text>
            </View>
            <TouchableOpacity
              style={styles.oldMonthCheckRow}
              onPress={toggleAllowOldMonth}
              activeOpacity={0.8}
            >
              <View style={[styles.checkboxBox, allowOldMonth && styles.checkboxBoxOn]}>
                {allowOldMonth && <Feather name="check" size={14} color="#FFFFFF" />}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.oldMonthTitle}>Create old / past month invoice</Text>
                <Text style={styles.oldMonthSub}>
                  Check to select a previous billing month and past invoice dates.
                </Text>
              </View>
            </TouchableOpacity>

            {/* Billing Month Selector */}
            <View style={{ marginBottom: hp(12) }}>
              <Text style={styles.inputLabel}>Billing Month</Text>
              <View style={styles.monthStepper}>
                <TouchableOpacity
                  style={[
                    styles.monthStepBtn,
                    (!allowOldMonth && billingMonth <= getCurrentMonthKey()) ||
                    Boolean(scheduleBillingMonth)
                      ? { opacity: 0.35 }
                      : null,
                  ]}
                  disabled={
                    Boolean(scheduleBillingMonth) ||
                    (!allowOldMonth && billingMonth <= getCurrentMonthKey())
                  }
                  onPress={() => setBillingMonth((m) => shiftMonthKey(m, -1))}
                >
                  <Feather name="chevron-left" size={fontSize(18)} color={colors.primary} />
                </TouchableOpacity>

                <Text style={styles.monthStepText}>
                  {formatBillingMonthLabel(billingMonth)}
                </Text>

                <TouchableOpacity
                  style={[
                    styles.monthStepBtn,
                    Boolean(scheduleBillingMonth) ? { opacity: 0.35 } : null,
                  ]}
                  disabled={Boolean(scheduleBillingMonth)}
                  onPress={() => setBillingMonth((m) => shiftMonthKey(m, 1))}
                >
                  <Feather name="chevron-right" size={fontSize(18)} color={colors.primary} />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.row}>
              {/* Invoice Date */}
              <View style={styles.halfColumn}>
                <Text style={styles.fieldLabel} numberOfLines={1}>
                  Invoice Date
                </Text>
                <TouchableOpacity
                  style={styles.dateInput}
                  activeOpacity={0.7}
                  onPress={openInvoiceDatePicker}
                >
                  <Text
                    style={styles.dateText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {formatDisplayDate(invoiceDate)}
                  </Text>
                  <Feather
                    name="calendar"
                    size={fontSize(15)}
                    color={colors.primary}
                  />
                </TouchableOpacity>
              </View>

              {/* Due Date */}
              <View style={styles.halfColumn}>
                <Text style={styles.fieldLabel} numberOfLines={1}>
                  Due Date
                </Text>
                <TouchableOpacity
                  style={styles.dateInput}
                  activeOpacity={0.7}
                  onPress={openDueDatePicker}
                >
                  <Text
                    style={styles.dateText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    {formatDisplayDate(dueDate)}
                  </Text>
                  <Feather
                    name="calendar"
                    size={fontSize(15)}
                    color={colors.primary}
                  />
                </TouchableOpacity>
              </View>
            </View>

            {/* Separate Invoice Date Picker */}
            {showInvoiceDatePicker &&
              (Platform.OS === "ios" ? (
                <Modal
                  transparent
                  animationType="slide"
                  visible={showInvoiceDatePicker}
                  onRequestClose={() => setShowInvoiceDatePicker(false)}
                >
                  <View style={styles.dateModalOverlay}>
                    <View style={styles.dateModalSheet}>
                      <View style={styles.dateModalHeader}>
                        <Text style={styles.dateModalTitle}>
                          Select Invoice Date
                        </Text>
                        <TouchableOpacity
                          onPress={() => setShowInvoiceDatePicker(false)}
                        >
                          <Text style={styles.dateModalDone}>Done</Text>
                        </TouchableOpacity>
                      </View>
                      <DateTimePicker
                        key={`inv-date-${allowOldMonth ? "past" : "future"}`}
                        value={
                          invoiceDateMin && parsedInvoiceDate < invoiceDateMin
                            ? invoiceDateMin
                            : parsedInvoiceDate
                        }
                        mode="date"
                        display={Platform.OS === "ios" ? "spinner" : "default"}
                        minimumDate={invoiceDateMin}
                        onValueChange={handleInvoiceDateChange}
                      />
                    </View>
                  </View>
                </Modal>
              ) : (
                <DateTimePicker
                        key={`inv-date-${allowOldMonth ? "past" : "future"}`}
                        value={
                          invoiceDateMin && parsedInvoiceDate < invoiceDateMin
                            ? invoiceDateMin
                            : parsedInvoiceDate
                        }
                        mode="date"
                        display={Platform.OS === "ios" ? "spinner" : "default"}
                        minimumDate={invoiceDateMin}
                        onValueChange={handleInvoiceDateChange}
                />
              ))}

            {/* Separate Due Date Picker */}
            {showDueDatePicker &&
              (Platform.OS === "ios" ? (
                <Modal
                  transparent
                  animationType="slide"
                  visible={showDueDatePicker}
                  onRequestClose={() => setShowDueDatePicker(false)}
                >
                  <View style={styles.dateModalOverlay}>
                    <View style={styles.dateModalSheet}>
                      <View style={styles.dateModalHeader}>
                        <Text style={styles.dateModalTitle}>
                          Select Due Date
                        </Text>
                        <TouchableOpacity
                          onPress={() => setShowDueDatePicker(false)}
                        >
                          <Text style={styles.dateModalDone}>Done</Text>
                        </TouchableOpacity>
                      </View>
                      <DateTimePicker
                        value={
                          parseDate(dueDate) < dueDateMinDate
                            ? dueDateMinDate
                            : parseDate(dueDate)
                        }
                        mode="date"
                        display="spinner"
                        minimumDate={dueDateMinDate}
                        onValueChange={handleDueDateChange}
                      />
                    </View>
                  </View>
                </Modal>
              ) : (
                <DateTimePicker
                  value={
                    parseDate(dueDate) < dueDateMinDate
                      ? dueDateMinDate
                      : parseDate(dueDate)
                  }
                  mode="date"
                  display="default"
                  minimumDate={dueDateMinDate}
                  onValueChange={handleDueDateChange}
                />
              ))}
          </View>

          {isMultiSchedule ? (
            <>
              {multiEntries.map((entry, idx) => (
                <MultiChildServiceCard
                  key={`svc-${entry.childId}`}
                  entry={entry}
                  index={idx}
                  onSwitchMode={handleMultiSwitchMode}
                  onOpenPackagePicker={setPkgPickerTargetCid}
                  onUpdateEntry={updateMultiEntry}
                />
              ))}

              <View style={styles.grandTotalCard}>
                <View style={styles.summaryTotalRow}>
                  <View style={styles.grandTotalLabelWrap}>
                    <Text style={styles.grandTotalTitle} numberOfLines={1}>
                      Grand Total
                    </Text>
                    <Text style={styles.grandTotalSubtitle} numberOfLines={1}>
                      {multiEntries.length}{" "}
                      {multiEntries.length === 1 ? "Invoice" : "Invoices"}
                    </Text>
                  </View>
                  <Text
                    style={styles.grandTotalValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.82}
                  >
                    PKR {formatMoney(multiGrandTotal)}
                  </Text>
                </View>
              </View>
            </>
          ) : (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Feather
                name="shopping-bag"
                size={fontSize(18)}
                color={colors.primary}
              />
              <Text style={styles.cardHeaderTitle}>Services &amp; Items</Text>
            </View>

            {/* Package Price vs Custom Price Toggle */}
            {selectedChild && (
              <View style={styles.priceModeRow}>
                <TouchableOpacity
                  style={[
                    styles.priceModeBtn,
                    priceMode === "package" && styles.priceModeBtnActive,
                    !selectedChild?.package && styles.priceModeBtnDisabled,
                  ]}
                  activeOpacity={0.8}
                  disabled={!selectedChild?.package}
                  onPress={() => handleSwitchPriceMode("package")}
                >
                  <Feather
                    name="package"
                    size={fontSize(14)}
                    color={
                      priceMode === "package"
                        ? "#FFFFFF"
                        : !selectedChild?.package
                        ? "#94A3B8"
                        : colors.primary
                    }
                  />
                  <Text
                    style={[
                      styles.priceModeText,
                      priceMode === "package" && styles.priceModeTextActive,
                      !selectedChild?.package && { color: "#94A3B8" },
                    ]}
                    numberOfLines={1}
                  >
                    Package Price
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.priceModeBtn,
                    priceMode === "custom" && styles.priceModeBtnActive,
                  ]}
                  activeOpacity={0.8}
                  onPress={() => handleSwitchPriceMode("custom")}
                >
                  <Feather
                    name="edit-3"
                    size={fontSize(13)}
                    color={priceMode === "custom" ? "#FFFFFF" : colors.primary}
                  />
                  <Text
                    style={[
                      styles.priceModeText,
                      priceMode === "custom" && styles.priceModeTextActive,
                    ]}
                    numberOfLines={1}
                  >
                    Custom Price
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {items.map((item) => {
              const rateVal = Number(item.packagePrice) || 0;
              const discVal = Math.min(
                Math.max(Number(item.discount) || 0, 0),
                rateVal
              );

              return (
                <View key={item.id} style={styles.itemBox}>
                  {priceMode === "package" ? (
                    <>
                      <View style={styles.itemHeaderRow}>
                        <Text style={styles.itemSectionLabel} numberOfLines={1}>
                          Service Package
                        </Text>
                        {selectedChild && (
                          <TouchableOpacity
                            style={styles.inlineEditChip}
                            onPress={() => handleSwitchPriceMode("custom")}
                          >
                            <Feather
                              name="edit-2"
                              size={fontSize(12)}
                              color={colors.primary}
                            />
                            <Text style={styles.inlineEditChipText} numberOfLines={1}>
                              Edit Price
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={styles.packageDisplay}>
                        <View style={styles.packageIcon}>
                          <Feather
                            name="package"
                            size={fontSize(17)}
                            color="#0369A1"
                          />
                        </View>
                        <View style={styles.packageDisplayInfo}>
                          <Text
                            style={[
                              styles.packageName,
                              !item.package && styles.packageEmpty,
                            ]}
                            numberOfLines={1}
                          >
                            {item.package || "No package assigned"}
                          </Text>
                          {!!item.packageType && (
                            <Text style={styles.packageType}>
                              {formatPackageType(item.packageType)}
                            </Text>
                          )}
                        </View>
                      </View>

                      {selectedChild?.package && (
                        <View style={styles.priceInfoBox}>
                          <View style={styles.priceInfoRow}>
                            <Text style={styles.priceInfoLabel}>
                              Package Price
                            </Text>
                            <Text style={styles.priceInfoValue}>
                              PKR {formatMoney(rateVal)}
                            </Text>
                          </View>

                          {discVal > 0 && (
                            <View style={styles.priceInfoRow}>
                              <Text style={styles.discountPriceLabel}>
                                Child Discount
                              </Text>
                              <Text style={styles.discountPriceValue}>
                                - PKR {formatMoney(discVal)}
                              </Text>
                            </View>
                          )}
                        </View>
                      )}
                    </>
                  ) : (
                    <View style={[styles.row, { marginBottom: 4 }]}>
                      <View style={styles.halfColumn}>
                        <Text style={styles.fieldLabel} numberOfLines={1}>
                          Custom Price
                        </Text>
                        <TextInput
                          style={styles.textInput}
                          keyboardType="numeric"
                          value={String(item.packagePrice ?? "")}
                          onChangeText={(text) =>
                            updateFirstItemField(
                              "packagePrice",
                              sanitizeAmountInput(text)
                            )
                          }
                          placeholder="e.g. 15000"
                          placeholderTextColor="#94A3B8"
                        />
                      </View>

                      <View style={styles.halfColumn}>
                        <Text style={styles.fieldLabel} numberOfLines={1}>
                          Discount
                        </Text>
                        <TextInput
                          style={styles.textInput}
                          keyboardType="numeric"
                          value={String(item.discount ?? "0")}
                          onChangeText={(text) =>
                            updateFirstItemField(
                              "discount",
                              sanitizeAmountInput(text)
                            )
                          }
                          placeholder="0"
                          placeholderTextColor="#94A3B8"
                        />
                      </View>
                    </View>
                  )}

                  <View style={styles.summaryDivider} />

                  <View style={styles.summaryTotalRow}>
                    <Text style={styles.totalLabel} numberOfLines={1}>
                      Total Amount
                    </Text>
                    <Text
                      style={styles.totalValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                    >
                      PKR {formatMoney(totalAmount)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
          )}
          {!fromSchedule && (
            <TouchableOpacity
              style={[
                styles.draftBtn,
                submitting && styles.disabledButton,
              ]}
              activeOpacity={0.8}
              disabled={submitting}
              onPress={() => handleSubmitInvoice("Draft")}
            >
              {submitting
                ? (
                  <ActivityIndicator
                    size="small"
                    color="#00497B"
                  />
                )
                : (
                  <Text style={styles.draftBtnText}>
                    Save as Draft
                  </Text>
                )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={[
              styles.generateBtn,
              submitting && styles.disabledButton,
            ]}
            activeOpacity={0.8}
            disabled={submitting}
            onPress={() => handleSubmitInvoice("Pending")}
          >
            {submitting
              ? (
                <ActivityIndicator
                  size="small"
                  color="#FFFFFF"
                />
              )
              : (
                <>
                  <Feather
                    name="send"
                    size={fontSize(16)}
                    color="#FFFFFF"
                  />

                  <Text
                    style={styles.generateBtnText}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {isMultiSchedule
                      ? `Generate ${multiEntries.length} ${multiEntries.length === 1 ? "Invoice" : "Invoices"} & Return`
                      : fromSchedule
                        ? "Prepare & Return to Schedule"
                        : "Generate Invoice"}
                  </Text>
                </>
              )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      <PackagePickerModal
        visible={!!pkgPickerTargetCid}
        selectedId={
          multiEntries.find((e) => e.childId === pkgPickerTargetCid)?.packageObj?._id || null
        }
        onClose={() => setPkgPickerTargetCid(null)}
        onSelect={(pkg) => {
          if (pkgPickerTargetCid) {
            updateMultiEntry(pkgPickerTargetCid, {
              priceMode: "package",
              packageObj: { _id: pkg._id, name: pkg.name, price: pkg.price, type: "per-month" },
              packagePrice: toCleanNumericString(pkg.price, "0"),
              discount: "0",
            });
          }
          setPkgPickerTargetCid(null);
        }}
      />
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
    paddingHorizontal: wp(14),
    paddingTop: hp(14),
    paddingBottom: hp(28),
  },
  card: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: wp(14),
    padding: wp(14),
    marginBottom: hp(14),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
    elevation: 1,
    shadowColor: "#0F172A",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },

  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: hp(12),
    gap: 8,
  },

  cardHeaderTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: colors.primary,
    lineHeight: 22,
  },
  inputLabel: {
    fontSize: fontSize(13),
    fontFamily: fonts.medium,
    color: colors.blackFont,
    marginBottom: hp(6),
    lineHeight: 19,
  },
  fieldLabel: {
    fontSize: fontSize(12),
    fontFamily: fonts.medium,
    color: "#475569",
    marginBottom: hp(5),
    lineHeight: 17,
  },
  itemSectionLabel: {
    flexShrink: 1,
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#334155",
    lineHeight: 18,
  },

  selectedChildrenStack: {
    gap: 8,
  },
  seeMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: hp(9),
    paddingHorizontal: wp(12),
    borderRadius: wp(10),
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    marginTop: 2,
  },
  seeMoreBtnText: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },

  multiServiceHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: hp(12),
    gap: 10,
  },
  indexPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#E0F2FE",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  indexPillText: {
    fontSize: fontSize(12),
    fontFamily: fonts.bold,
    color: colors.primary,
  },
  multiServiceHeaderInfo: {
    flex: 1,
    minWidth: 0,
  },
  multiServiceChildName: {
    fontSize: fontSize(14.5),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    lineHeight: 20,
  },
  multiServiceSubtitle: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    lineHeight: 15,
  },
  modeStatusPill: {
    paddingHorizontal: wp(8),
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: "#E0F2FE",
    flexShrink: 0,
  },
  modeStatusPillCustom: {
    backgroundColor: "#FEF3C7",
  },
  modeStatusPillText: {
    fontSize: fontSize(10.5),
    fontFamily: fonts.semiBold,
    color: "#0369A1",
  },
  modeStatusPillTextCustom: {
    color: "#B45309",
  },

  searchContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F7FAFD",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    paddingHorizontal: wp(12),
    minHeight: hp(46),
    marginBottom: hp(10),
  },

  searchIcon: {
    marginRight: wp(8),
  },

  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(13.5),
    color: "#181C1E",
    fontFamily: fonts.regular,
    paddingVertical: hp(0),
  },

  childrenList: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
  },

  childSearchItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: wp(12),
    paddingVertical: hp(10),
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
  },

  searchAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 10,
    backgroundColor: "#F1F5F9",
    flexShrink: 0,
  },

  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 10,
    backgroundColor: "#E2E8F0",
    flexShrink: 0,
  },

  compactAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
    backgroundColor: "#E2E8F0",
    flexShrink: 0,
  },

  avatarFallback: {
    width: 42,
    height: 42,
    borderRadius: 21,
    marginRight: 10,
    backgroundColor: "#DDECF5",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },

  selectedAvatarFallback: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 10,
    backgroundColor: "#DDECF5",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },

  compactAvatarFallback: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
    backgroundColor: "#DDECF5",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },

  avatarFallbackText: {
    fontSize: fontSize(13),
    color: colors.primary,
    fontFamily: fonts.bold,
  },

  childSearchInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: 8,
  },

  childSearchName: {
    fontSize: fontSize(13.5),
    lineHeight: 19,
    color: "#0F172A",
    fontFamily: fonts.semiBold,
  },

  childSearchMeta: {
    marginTop: 2,
    fontSize: fontSize(11),
    lineHeight: 15,
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  childSearchEmail: {
    marginTop: 1,
    fontSize: fontSize(10.5),
    lineHeight: 15,
    color: "#94A3B8",
    fontFamily: fonts.regular,
  },

  packageSearchText: {
    marginTop: 3,
    fontSize: fontSize(10.5),
    lineHeight: 15,
    color: "#0369A1",
    fontFamily: fonts.semiBold,
  },

  childLoadingContainer: {
    paddingVertical: hp(26),
    alignItems: "center",
    justifyContent: "center",
  },

  childLoadingText: {
    marginTop: 8,
    fontSize: fontSize(12),
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  noChildrenContainer: {
    paddingVertical: hp(24),
    paddingHorizontal: wp(16),
    alignItems: "center",
  },

  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },

  noChildrenTitle: {
    marginTop: 10,
    fontSize: fontSize(14),
    color: "#334155",
    fontFamily: fonts.semiBold,
  },

  noChildrenText: {
    marginTop: 4,
    fontSize: fontSize(11),
    lineHeight: 16,
    textAlign: "center",
    color: "#94A3B8",
    fontFamily: fonts.regular,
  },

  loadMoreChildrenBtn: {
    height: hp(44),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: "#F8FAFC",
  },

  loadMoreChildrenText: {
    fontSize: fontSize(12),
    color: colors.primary,
    fontFamily: fonts.semiBold,
  },

  selectedChildCard: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: wp(12),
    padding: wp(10),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
  },

  childInfo: {
    flex: 1,
    minWidth: 0,
  },

  childName: {
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: colors.primary,
    lineHeight: 20,
  },

  compactChildName: {
    fontSize: fontSize(13.5),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
    lineHeight: 19,
  },

  childSubtext: {
    marginTop: 1,
    fontSize: fontSize(11.5),
    color: "#475569",
    fontFamily: fonts.regular,
    lineHeight: 16,
  },

  childEmail: {
    marginTop: 2,
    fontSize: fontSize(10.5),
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  packageBadge: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    marginTop: 5,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: wp(8),
    paddingVertical: 3,
    borderRadius: 16,
    backgroundColor: "#E0F2FE",
  },

  customPriceBadge: {
    backgroundColor: "#FEF3C7",
  },

  packageBadgeText: {
    flexShrink: 1,
    fontSize: fontSize(10.5),
    color: "#0369A1",
    fontFamily: fonts.semiBold,
  },

  customPriceBadgeText: {
    color: "#B45309",
  },

  checkIcon: {
    marginLeft: 8,
    flexShrink: 0,
  },

  selectedActions: {
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginLeft: 8,
    flexShrink: 0,
  },

  changeChildBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },

  dateInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    height: hp(44),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },

  dateText: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12.5),
    color: "#0F172A",
    fontFamily: fonts.medium,
  },

  row: {
    flexDirection: "row",
    gap: wp(10),
    marginBottom: hp(10),
  },

  halfColumn: {
    flex: 1,
    minWidth: 0,
  },

  textInput: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    height: hp(44),
    fontSize: fontSize(13.5),
    color: "#0F172A",
    fontFamily: fonts.medium,
  },

  readOnlyInput: {
    width: "100%",
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    height: hp(44),
    justifyContent: "center",
  },

  readOnlyInputText: {
    fontSize: fontSize(13),
    color: "#334155",
    fontFamily: fonts.semiBold,
  },

  itemBox: {
    position: "relative",
    backgroundColor: "#F8FAFC",
    borderRadius: wp(12),
    padding: wp(12),
    borderWidth: 1,
    borderColor: "#E2E8F0",
    overflow: "hidden",
  },
  itemNumber: {
    fontSize: fontSize(12),
    color: "#94A3B8",
    fontFamily: fonts.semiBold,
    marginBottom: hp(8),
  },
  packageDisplay: {
    minHeight: hp(50),
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    paddingVertical: hp(8),
    marginBottom: hp(8),
  },

  packageIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#E0F2FE",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
    flexShrink: 0,
  },

  packageDisplayInfo: {
    flex: 1,
    minWidth: 0,
  },

  packageName: {
    fontSize: fontSize(13.5),
    color: "#0F172A",
    fontFamily: fonts.semiBold,
  },

  packageEmpty: {
    color: "#94A3B8",
    fontFamily: fonts.regular,
  },

  packageType: {
    marginTop: 1,
    fontSize: fontSize(10.5),
    color: "#64748B",
    fontFamily: fonts.regular,
  },
  priceInfoBox: {
    backgroundColor: "#EFF6FF",
    borderRadius: wp(9),
    paddingHorizontal: wp(10),
    paddingVertical: hp(8),
    marginBottom: hp(8),
  },

  priceInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginVertical: 2,
  },

  priceInfoLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(11.5),
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  priceInfoValue: {
    flexShrink: 0,
    fontSize: fontSize(12),
    color: "#334155",
    fontFamily: fonts.semiBold,
  },

  discountPriceLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(11.5),
    color: "#BA1A1A",
    fontFamily: fonts.semiBold,
  },

  discountPriceValue: {
    flexShrink: 0,
    fontSize: fontSize(12),
    color: "#BA1A1A",
    fontFamily: fonts.bold,
  },

  addItemBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#00497B",
    borderStyle: "dashed",
    borderRadius: wp(12),
    paddingVertical: hp(12),
    gap: 8,
  },

  addItemBtnText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#00497B",
  },

  summaryDivider: {
    height: 1,
    backgroundColor: "#CBD5E1",
    marginVertical: 10,
  },

  summaryTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 10,
  },

  totalLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(13.5),
    fontFamily: fonts.semiBold,
    color: "#00497B",
  },

  totalValue: {
    flexShrink: 0,
    fontSize: fontSize(15.5),
    fontFamily: fonts.bold,
    color: "#00497B",
    textAlign: "right",
  },

  grandTotalCard: {
    width: "100%",
    backgroundColor: "#F0F9FF",
    borderRadius: wp(14),
    padding: wp(14),
    marginBottom: hp(14),
    borderWidth: 1,
    borderColor: "#BAE6FD",
    overflow: "hidden",
  },
  grandTotalLabelWrap: {
    flex: 1,
    minWidth: 0,
  },
  grandTotalTitle: {
    fontSize: fontSize(14.5),
    fontFamily: fonts.bold,
    color: "#00497B",
  },
  grandTotalSubtitle: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.medium,
    color: "#0369A1",
    marginTop: 1,
  },
  grandTotalValue: {
    flexShrink: 0,
    fontSize: fontSize(17),
    fontFamily: fonts.bold,
    color: "#00497B",
    textAlign: "right",
  },

  draftBtn: {
    width: "100%",
    borderWidth: 1,
    borderColor: "#00497B",
    borderRadius: wp(12),
    minHeight: hp(48),
    paddingHorizontal: wp(14),
    alignItems: "center",
    justifyContent: "center",
    marginBottom: hp(10),
  },

  draftBtnText: {
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#00497B",
    lineHeight: 18,
  },

  generateBtn: {
    width: "100%",
    flexDirection: "row",
    backgroundColor: "#00497B",
    borderRadius: wp(12),
    minHeight: hp(50),
    paddingHorizontal: wp(14),
    alignItems: "center",
    justifyContent: "center",
    marginBottom: hp(12),
    gap: 8,
  },

  generateBtnText: {
    flexShrink: 1,
    fontSize: fontSize(14),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
    lineHeight: 18,
    textAlign: "center",
  },

  disabledButton: {
    opacity: 0.6,
  },
  priceModeRow: {
    flexDirection: "row",
    gap: wp(8),
    marginBottom: hp(10),
  },
  priceModeBtn: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    height: hp(40),
    paddingHorizontal: wp(8),
    borderRadius: wp(10),
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
  },
  priceModeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  priceModeBtnDisabled: {
    backgroundColor: "#F1F5F9",
    borderColor: "#E2E8F0",
  },
  priceModeText: {
    flexShrink: 1,
    fontSize: fontSize(12),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },
  priceModeTextActive: {
    color: "#FFFFFF",
  },
  itemHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: hp(8),
  },
  inlineEditChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: wp(10),
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: "#E0F2FE",
    flexShrink: 0,
  },
  inlineEditChipText: {
    fontSize: fontSize(11),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },
  dateModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "flex-end",
  },
  dateModalSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: hp(24),
  },
  dateModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: wp(18),
    paddingVertical: hp(14),
    borderBottomWidth: 1,
    borderBottomColor: "#E2E8F0",
  },
  dateModalTitle: {
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  dateModalDone: {
    fontSize: fontSize(15),
    fontFamily: fonts.semiBold,
    color: colors.primary,
  },
  oldMonthCheckRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: wp(10),
    marginBottom: hp(12),
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: "#94A3B8",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkboxBoxOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  oldMonthTitle: {
    fontSize: fontSize(12.5),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
  oldMonthSub: {
    fontSize: fontSize(11),
    fontFamily: fonts.regular,
    color: "#64748B",
    marginTop: 1,
    lineHeight: 15,
  },
  monthStepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 8,
    height: hp(44),
  },
  monthStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  monthStepText: {
    flex: 1,
    minWidth: 0,
    textAlign: "center",
    fontSize: fontSize(13.5),
    fontFamily: fonts.semiBold,
    color: "#0F172A",
  },
});
