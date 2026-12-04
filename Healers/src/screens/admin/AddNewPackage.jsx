import React, {
  useCallback,
  useEffect,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Feather } from '@expo/vector-icons';

import {
  createPackage,
  getPackageById,
  updatePackage,
  getAvailablePackageServices,
} from '../../api/admin/api';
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

export default function AddNewPackageScreen({
  navigation,
  route,
}) {
  const packageId = route?.params?.packageId;
  const isEditMode = route?.params?.mode === "edit" && Boolean(packageId);

  const [packageName, setPackageName] = useState("");
  const [rate, setRate] = useState("");
  const [saving, setSaving] = useState(false);
  const [loadingPackage, setLoadingPackage] = useState(false);

  const [type, setType] = useState("per-month");
  const [services, setServices] = useState([]);
  const [selectedService, setSelectedService] = useState(null);
  const [loadingServices, setLoadingServices] = useState(false);

  const isSession = type === "per-session";

  useEffect(() => {
    if (isEditMode) return;
    (async () => {
      try {
        setLoadingServices(true);
        const res = await getAvailablePackageServices();
        if (res?.success) setServices(res.data || []);
      } catch (e) {
        Alert.alert("Error", "Failed to load services.");
      } finally {
        setLoadingServices(false);
      }
    })();
  }, [isEditMode]);

  const fetchPackage = useCallback(async () => {
    if (!isEditMode) {
      return;
    }

    try {
      setLoadingPackage(true);

      const response = await getPackageById(packageId);

      if (!response?.success || !response?.data) {
        Alert.alert(
          "Error",
          response?.message || "Package not found.",
        );
        return;
      }

      setPackageName(response.data.name || "");
      setRate(
        response.data.price != null
          ? String(response.data.price)
          : "",
      );
      setType(response.data.type || "per-month");
      if (response.data.serviceId) {
        setSelectedService({
          id: response.data.serviceId._id,
          label: response.data.serviceId.label,
          color: response.data.serviceId.color,
          bg: response.data.serviceId.bg,
        });
      }
    } catch (error) {
      console.log(
        "getPackageById error:",
        error?.response?.data || error?.message,
      );

      Alert.alert(
        "Error",
        error?.response?.data?.message || "Failed to load package.",
      );
    } finally {
      setLoadingPackage(false);
    }
  }, [isEditMode, packageId]);

  useEffect(() => {
    fetchPackage();
  }, [fetchPackage]);

  const validateForm = () => {
    if (!isSession && !packageName.trim()) {
      Alert.alert("Validation", "Package name is required.");
      return false;
    }
    if (isSession && !selectedService) {
      Alert.alert("Validation", "Please select a service.");
      return false;
    }
    const price = Number(rate);
    if (!rate.trim() || !Number.isFinite(price) || price <= 0) {
      Alert.alert("Validation", "Please enter a valid rate.");
      return false;
    }
    return true;
  };

  const handleSavePackage = async () => {
    if (saving || !validateForm()) {
      return;
    }

    try {
      setSaving(true);

      const payload = isSession
            ? { type, serviceId: selectedService.id, price: Number(rate) }
            : { type, name: packageName.trim(), price: Number(rate) };

      const response = isEditMode
        ? await updatePackage(packageId, payload)
        : await createPackage(payload);

      if (response?.success) {
        Alert.alert(
          "Success",
          response.message
            || (isEditMode
              ? "Package updated successfully."
              : "Package created successfully."),
          [
            {
              text: "OK",
              onPress: () => navigation.goBack(),
            },
          ],
        );
      }
    } catch (error) {
      console.log(
        isEditMode ? "updatePackage error:" : "createPackage error:",
        error?.response?.data || error?.message,
      );

      Alert.alert(
        "Error",
        error?.response?.data?.message
          || (isEditMode
            ? "Failed to update package."
            : "Failed to create package."),
      );
    } finally {
      setSaving(false);
    }
  };

  if (isEditMode && loadingPackage) {
    return (
      <View style={[styles.container, commonStyles.container]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading package...</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, commonStyles.container]}>
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          {!isEditMode && (
            <>
              <Text style={styles.inputLabel}>Package Type</Text>
              <View style={styles.typeRow}>
                {[
                  { label: "Per Month", value: "per-month" },
                  { label: "Per Session", value: "per-session" },
                ].map((opt) => {
                  const on = type === opt.value;
                  return (
                    <TouchableOpacity
                      key={opt.value}
                      style={[styles.typeChip, on && styles.typeChipOn]}
                      onPress={() => {
                        setType(opt.value);
                        setSelectedService(null);
                      }}
                    >
                      <Text style={[styles.typeChipText, on && styles.typeChipTextOn]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}
          {isSession ? (
            <>
              <Text style={styles.inputLabel}>Service</Text>
              {isEditMode ? (
                <View style={[styles.serviceBadge, { backgroundColor: selectedService?.bg }]}>
                  <Text style={[styles.serviceBadgeText, { color: selectedService?.color }]}>
                    {selectedService?.label}
                  </Text>
                </View>
              ) : loadingServices ? (
                <ActivityIndicator color={colors.primary} />
              ) : services.length === 0 ? (
                <Text style={styles.helperText}>
                  Every active service already has a per-session package.
                </Text>
              ) : (
                <View style={styles.serviceWrap}>
                  {services.map((s) => {
                    const on = selectedService?.id === s.id;
                    return (
                      <TouchableOpacity
                        key={s.id}
                        onPress={() => setSelectedService(s)}
                        style={[
                          styles.serviceBadge,
                          { backgroundColor: s.bg, borderColor: on ? s.color : "transparent" },
                        ]}
                      >
                        <Text style={[styles.serviceBadgeText, { color: s.color }]}>{s.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          ) : (
            <>
              <Text style={styles.inputLabel}>Package Name</Text>
              <TextInput
                style={styles.textInput}
                placeholder="e.g., Behavioral Therapy Basic"
                placeholderTextColor="#94A3B8"
                value={packageName}
                onChangeText={setPackageName}
              />
            </>
          )}

          <Text style={styles.inputLabel}>
            {isSession ? "Rate per Session (PKR)" : "Monthly Rate (PKR)"}
          </Text>

          <View style={styles.rateInputContainer}>
            <Text style={styles.currencyPrefix}>Rs.</Text>
            <TextInput
              style={styles.rateTextInput}
              placeholder="0.00"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              value={rate}
              onChangeText={setRate}
            />
            <Text style={styles.rateSuffix}>{isSession ? "/ session" : "/ month"}</Text>
          </View>

          <Text style={styles.helperText}>
            You can give a child a discount price when you assign this package to them from the Children page.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={styles.cancelBtn}
              disabled={saving}
              onPress={() => navigation.goBack()}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
              disabled={saving}
              onPress={handleSavePackage}
            >
              {saving
                ? <ActivityIndicator size="small" color="#FFFFFF" />
                : (
                  <>
                    <Feather
                      name={isEditMode ? "check" : "save"}
                      size={fontSize(16)}
                      color="#FFFFFF"
                      style={{ marginRight: wp(6) }}
                    />

                    <Text style={styles.saveBtnText}>
                      {isEditMode ? "Update Package" : "Save Package"}
                    </Text>
                  </>
                )}
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },

  scrollArea: {
    flex: 1,
  },

  scrollContent: {
    paddingHorizontal: wp(16),
    paddingTop: wp(20),
    paddingBottom: hp(24),
  },

  loadingContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  loadingText: {
    marginTop: 10,
    fontSize: fontSize(14),
    color: colors.blackFont,
    fontFamily: fonts.regular,
  },

  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: wp(16),
    padding: wp(18),
    marginBottom: hp(16),
    borderWidth: 1,
    borderColor: "#F1F5F9",
  },

  inputLabel: {
    fontSize: fontSize(16),
    fontFamily: fonts.semiBold,
    color: colors.blackFont,
    lineHeight: 20,
    marginBottom: 6,
    marginTop: 4,
  },

  textInput: {
    backgroundColor: "#F7FAFD",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    paddingHorizontal: wp(14),
    paddingVertical: hp(12),
    fontSize: fontSize(14),
    color: "#0F172A",
    marginBottom: 14,
    fontFamily: fonts.regular,
    height: hp(50),
  },

  rateInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F7FAFD",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    paddingHorizontal: wp(14),
    fontSize: fontSize(14),
    height: hp(50),
    marginBottom: 10,
  },

  currencyPrefix: {
    fontSize: fontSize(14),
    color: colors.blackFont,
    fontFamily: fonts.regular,
    marginRight: 8,
  },

  rateTextInput: {
    flex: 1,
    fontSize: fontSize(14),
    color: "#0F172A",
    padding: 0,
    fontFamily: fonts.regular,
  },

  rateSuffix: {
    fontSize: fontSize(13),
    color: "#64748B",
    fontFamily: fonts.regular,
    marginLeft: 8,
  },

  helperText: {
    fontSize: fontSize(12),
    lineHeight: 18,
    color: "#64748B",
    fontFamily: fonts.regular,
  },

  buttonRow: {
    flexDirection: "row",
    gap: 12,
  },

  cancelBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: wp(12),
    paddingVertical: hp(10),
    alignItems: "center",
    justifyContent: "center",
  },

  cancelBtnText: {
    fontSize: fontSize(14),
    fontFamily: fonts.regular,
    color: colors.primary,
    lineHeight: 24,
  },

  saveBtn: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.primary,
    borderRadius: wp(12),
    paddingVertical: hp(10),
    alignItems: "center",
    justifyContent: "center",
  },

  saveBtnDisabled: {
    opacity: 0.6,
  },

  saveBtnText: {
    fontSize: fontSize(12),
    fontFamily: fonts.regular,
    color: "#FFFFFF",
    lineHeight: 24,
  },
  typeRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  typeChip: {
    paddingHorizontal: wp(16), paddingVertical: 9, borderRadius: wp(20),
    backgroundColor: "#F1F5F9", borderWidth: 1, borderColor: "#E2E8F0",
  },
  typeChipOn: { backgroundColor: "#0B4A6F", borderColor: "#0B4A6F" },
  typeChipText: { fontSize: fontSize(12), fontFamily: fonts.medium, color: "#475569" },
  typeChipTextOn: { color: "#FFFFFF" },
  serviceWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  serviceBadge: {
    alignSelf: "flex-start", borderRadius: wp(20), borderWidth: 2,
    borderColor: "transparent", paddingHorizontal: wp(12), paddingVertical: hp(6),
  },
  serviceBadgeText: { fontSize: fontSize(12), fontFamily: fonts.semiBold, lineHeight: 16 },
});
