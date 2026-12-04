import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";

import { createPackage, getAllPackages } from "../../../api/admin/api"; 
import { colors, fonts } from "../../../styles/theme";                  
import { fontSize, hp } from "../../../utils/responsive";                   

const PKG_LIMIT = 5;
export default function PackagePickerModal({ visible, selectedId, onClose, onSelect }) {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const requestIdRef = useRef(0);
  const loadingMoreRef = useRef(false);

  // create-new-package state
  const [mode, setMode] = useState("list"); // "list" | "create"
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [creating, setCreating] = useState(false);

  const fetchResults = async (pageNum, term) => {
    const requestId = ++requestIdRef.current;
    const isFirst = pageNum === 1;

    if (isFirst) {
      loadingMoreRef.current = false;
      setLoadingMore(false);
      setLoading(true);
    } else {
      loadingMoreRef.current = true;
      setLoadingMore(true);
    }

    try {
      const res = await getAllPackages(pageNum, PKG_LIMIT, term.trim(),'per-month');
      if (requestId !== requestIdRef.current) return;

      if (res?.success) {
        const list = res.data || [];
        setResults((prev) =>
          isFirst
            ? list
            : [...prev, ...list.filter((i) => !prev.some((p) => p._id === i._id))],
        );
        setPage(pageNum);
        setHasMore(Boolean(res.hasMore));
      }
    } catch (error) {
      if (requestId === requestIdRef.current) {
        console.log("Failed to fetch packages:", error);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
        loadingMoreRef.current = false;
      }
    }
  };

  useEffect(() => {
    if (visible) {
      setSearch("");
      setResults([]);
      setHasMore(true);
      setMode("list");
      setNewName("");
      setNewRate("");
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || mode !== "list") return;
    const t = setTimeout(() => fetchResults(1, search), 300);
    return () => clearTimeout(t);
  }, [search, visible, mode]);

  const onEndReached = () => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    fetchResults(page + 1, search);
  };

  const handleCreate = async () => {
    if (creating) return;

    const price = Number(newRate);
    if (!newName.trim()) {
      Alert.alert("Validation", "Package name is required.");
      return;
    }
    if (!newRate.trim() || !Number.isFinite(price) || price <= 0) {
      Alert.alert("Validation", "Please enter a valid monthly rate.");
      return;
    }

    try {
      setCreating(true);
      const res = await createPackage({
        name: newName.trim(),
        type: "per-month",
        price,
      });

      if (!res?.success) {
        Alert.alert("Error", res?.message || "Failed to create package.");
        return;
      }

      const created = res.data;
      const createdId = created?._id || created?.id;

      if (createdId) {
        // auto-select the new package and close the picker
        onSelect({
          _id: createdId,
          name: created?.name ?? newName.trim(),
          price: created?.price ?? price,
        });
      } else {
        // backend didn't return the doc: go back to the list and reload it
        setMode("list");
        setSearch("");
        fetchResults(1, "");
      }
    } catch (error) {
      Alert.alert(
        "Error",
        error?.response?.data?.message || "Failed to create package.",
      );
    } finally {
      setCreating(false);
    }
  };

  const isCreate = mode === "create";

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={isCreate ? () => setMode("list") : onClose}>
      <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "padding"}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.pickerContent}>
              <View style={styles.modalHeader}>
                {isCreate && (
                  <TouchableOpacity onPress={() => setMode("list")} style={{ marginRight: 10 }}>
                    <Feather name="arrow-left" size={22} color="#64748B" />
                  </TouchableOpacity>
                )}
                <Text style={[styles.modalTitle, { flex: 1 }]}>
                  {isCreate ? "New Package" : "Select Package"}
                </Text>
                <TouchableOpacity onPress={onClose}>
                  <Feather name="x" size={22} color="#64748B" />
                </TouchableOpacity>
              </View>

              {isCreate ? (
                <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                  <Text style={styles.fieldLabelFirst}>Package Name</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g., Behavioral Therapy Basic"
                    placeholderTextColor="#94A3B8"
                    value={newName}
                    onChangeText={setNewName}
                  />

                  <Text style={styles.fieldLabel}>Monthly Rate (PKR)</Text>
                  <TextInput
                    style={styles.formInput}
                    placeholder="e.g., 15000"
                    placeholderTextColor="#94A3B8"
                    keyboardType="numeric"
                    value={newRate}
                    onChangeText={(t) => setNewRate(t.replace(/[^0-9.]/g, ""))}
                  />

                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 0, marginTop: 20 }, creating && { opacity: 0.6 }]}
                    onPress={handleCreate}
                    disabled={creating}
                    activeOpacity={0.85}
                  >
                    {creating ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryBtnText}>Create & Select</Text>
                    )}
                  </TouchableOpacity>
                </ScrollView>
              ) : (
                <>
                  <View style={styles.pickerSearchBox}>
                    <Feather name="search" size={18} color="#94A3B8" />
                    <TextInput
                      style={styles.pickerSearchInput}
                      placeholder="Search packages..."
                      placeholderTextColor="#94A3B8"
                      value={search}
                      onChangeText={setSearch}
                    />
                  </View>

                  <TouchableOpacity
                    style={styles.createPackageRow}
                    activeOpacity={0.8}
                    onPress={() => {
                      setNewName(search.trim());
                      setMode("create");
                    }}
                  >
                    <Feather name="plus-circle" size={18} color={colors.primary} />
                    <Text style={styles.createPackageText}>Create new package</Text>
                  </TouchableOpacity>

                  {loading ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.primary}
                      style={{ marginVertical: 30 }}
                    />
                  ) : (
                    <FlatList
                      data={results}
                      keyExtractor={(item) => String(item._id)}
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                      onEndReached={onEndReached}
                      onEndReachedThreshold={0.3}
                      ListEmptyComponent={
                        <Text style={styles.pickerEmpty}>
                          {search ? "No packages match your search." : "No packages created yet."}
                        </Text>
                      }
                      ListFooterComponent={
                        loadingMore ? (
                          <ActivityIndicator
                            size="small"
                            color={colors.primary}
                            style={{ marginVertical: 12 }}
                          />
                        ) : null
                      }
                      renderItem={({ item }) => {
                        const on = selectedId === item._id;
                        return (
                          <TouchableOpacity
                            style={[styles.packageOption, on && styles.packageOptionOn]}
                            activeOpacity={0.8}
                            onPress={() => onSelect(item)}
                          >
                            <View style={[styles.radio, on && styles.radioOn]}>
                              {on && <View style={styles.radioDot} />}
                            </View>
                            <Text style={styles.packageOptionName} numberOfLines={1}>
                              {item.name}
                            </Text>
                            <Text style={styles.packageOptionPrice}>
                              PKR {Number(item.price || 0).toLocaleString()}/mo
                            </Text>
                          </TouchableOpacity>
                        );
                      }}
                    />
                  )}
                </>
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.4)",
    justifyContent: "flex-end",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  modalTitle: { fontSize: fontSize(18), fontFamily:fonts.semiBold, color: "#0F172A" },
  pickerContent: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
    height: "70%",
  },
  pickerSearchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 46,
    paddingHorizontal: 14,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F8FAFC",
  },
  pickerSearchInput: { flex: 1, fontSize: fontSize(14), color: "#0F172A" },
  pickerEmpty: { textAlign: "center", marginTop: 30, fontSize: fontSize(14), color: "#64748B" },
  packageOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    marginTop: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
  },
  packageOptionOn: { borderColor: "#0B4A6F", backgroundColor: "#FFFFFF" },
  packageOptionName: { flex: 1, fontSize: fontSize(14), fontFamily: fonts.semiBold, color: "#0F172A" },
  packageOptionPrice: { fontSize: fontSize(12), fontFamily: fonts.regular, color: "#475569" },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: "#0B4A6F" },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#0B4A6F" },
  docMetaPending: { color: "#B45309" },
  createPackageRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  createPackageText: { fontSize: fontSize(14), fontFamily: fonts.semiBold, color: colors.primary },
  fieldLabel: {
    fontSize: fontSize(13),
    fontFamily:fonts.semiBold,
    color: "#475569",
    marginBottom: 6,
    marginTop: 14,
  },
  fieldLabelFirst: {
    fontSize: fontSize(13),
    fontFamily:fonts.semiBold,
    color: "#475569",
    marginBottom: 6,
  },
  formInput: {
      backgroundColor: "#F8FAFC",
      borderWidth: 1,
      borderColor: "#CBD5E1",
      borderRadius: 12,
      paddingHorizontal: 14,
      height: hp(46),
      fontSize: fontSize(14),
      color: "#0F172A",
  },
  primaryBtn: {
      flex: 1.4,
      height: 48,
      borderRadius: 12,
      backgroundColor: "#0B4A6F",
      alignItems: "center",
      justifyContent: "center",
    },
  primaryBtnText: { color: "#FFFFFF", fontSize: fontSize(15), fontFamily: fonts.semiBold },
})