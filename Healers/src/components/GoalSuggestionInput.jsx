import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "@expo/vector-icons/Feather";

import { getProgramGoalSuggestionsApi } from "../api/therapist/api";
import { colors, fonts } from "../styles/theme";
import { fontSize, hp, wp } from "../utils/responsive";

export default function GoalSuggestionInput({
  serviceName = "",
  serviceId = "",
  value = "",
  onChangeText,
  onAddGoal,
  existingGoals = [],
  saving = false,
  placeholder = "Type a goal or pick from suggestions...",
  addButtonLabel = "Add",
  theme = "light", // "light" | "dark"
  autoFocus = false,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [loading, setLoading] = useState(false);
  const reqIdRef = useRef(0);
  const isDark = theme === "dark";

  const excludeKey = useMemo(
    () =>
      (Array.isArray(existingGoals) ? existingGoals : [])
        .map((g) => (typeof g === "string" ? g : g?.title || ""))
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join("||"),
    [existingGoals]
  );

  useEffect(() => {
    const cleanService = String(serviceName || "").trim();
    if (!cleanService && !serviceId) {
      setSuggestions([]);
      return undefined;
    }

    const reqId = ++reqIdRef.current;
    const trimmedQuery = String(value || "").trim();
    const delay = trimmedQuery ? 220 : 0;

    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        const excludeList = excludeKey ? excludeKey.split("||") : [];
        const res = await getProgramGoalSuggestionsApi({
          serviceName: cleanService,
          serviceId: serviceId || "",
          q: trimmedQuery,
          exclude: excludeList,
          limit: trimmedQuery ? 6 : 4,
        });
        if (reqId !== reqIdRef.current) return;
        setSuggestions(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        if (reqId === reqIdRef.current) {
          setSuggestions([]);
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    }, delay);

    return () => {
      clearTimeout(timer);
    };
  }, [serviceName, serviceId, value, excludeKey]);

  const handleManualAdd = () => {
    const clean = String(value || "").trim();
    if (!clean || saving) return;
    onAddGoal?.(clean);
  };

  const handlePickSuggestion = (item) => {
    if (!item?.title || saving) return;
    onAddGoal?.(item.title);
  };

  const isSearching = Boolean(String(value || "").trim());

  return (
    <View style={styles.wrapper}>
      <View style={styles.inputRow}>
        <TextInput
          style={[styles.textInput, isDark && styles.textInputDark]}
          placeholder={placeholder}
          placeholderTextColor={isDark ? "#CBD5E1" : "#94A3B8"}
          value={value}
          onChangeText={onChangeText}
          autoFocus={autoFocus}
          returnKeyType="done"
          onSubmitEditing={handleManualAdd}
        />

        <TouchableOpacity
          style={[
            styles.addBtn,
            isDark && styles.addBtnDark,
            (!String(value || "").trim() || saving) && styles.disabledBtn,
          ]}
          activeOpacity={0.8}
          disabled={!String(value || "").trim() || saving}
          onPress={handleManualAdd}
        >
          {saving ? (
            <ActivityIndicator size="small" color={isDark ? "#004E9F" : "#FFFFFF"} />
          ) : (
            <Text style={[styles.addBtnText, isDark && styles.addBtnTextDark]}>
              {addButtonLabel}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      <View style={[styles.suggestionsBox, isDark && styles.suggestionsBoxDark]}>
        <View style={styles.suggestionsHeader}>
          <View style={styles.suggestionsHeaderLeft}>
            <Feather
              name="zap"
              size={fontSize(12)}
              color={isDark ? "#8BF6D9" : colors.primary}
            />
            <Text
              style={[
                styles.suggestionsHeading,
                isDark && styles.suggestionsHeadingDark,
              ]}
              numberOfLines={1}
            >
              {isSearching
                ? `Matching goals for "${String(value).trim()}"`
                : `Suggested goals${serviceName ? ` · ${serviceName}` : ""}`}
            </Text>
          </View>
          {loading && (
            <ActivityIndicator
              size="small"
              color={isDark ? "#8BF6D9" : colors.primary}
            />
          )}
        </View>

        {!loading && suggestions.length === 0 ? (
          <Text style={[styles.emptyHint, isDark && styles.emptyHintDark]}>
            {isSearching
              ? "No matching suggestions. Tap Add to save your custom goal."
              : "Type a custom goal above to add it."}
          </Text>
        ) : (
          <View style={styles.suggestionList}>
            {suggestions.map((item, idx) => {
              const isRecent = item.tag === "Recent";
              return (
                <TouchableOpacity
                  key={`${item.title}-${idx}`}
                  style={[
                    styles.suggestionRow,
                    isDark && styles.suggestionRowDark,
                  ]}
                  activeOpacity={0.75}
                  disabled={saving}
                  onPress={() => handlePickSuggestion(item)}
                >
                  <Feather
                    name="plus-circle"
                    size={fontSize(15)}
                    color={isDark ? "#8BF6D9" : "#00725E"}
                    style={styles.plusIcon}
                  />
                  <Text
                    style={[
                      styles.suggestionTitle,
                      isDark && styles.suggestionTitleDark,
                    ]}
                    numberOfLines={2}
                  >
                    {item.title}
                  </Text>
                  <View
                    style={[
                      styles.tagPill,
                      isRecent
                        ? isDark
                          ? styles.recentPillDark
                          : styles.recentPill
                        : isDark
                          ? styles.suggestionPillDark
                          : styles.suggestionPill,
                    ]}
                  >
                    <Text
                      style={[
                        styles.tagPillText,
                        isRecent
                          ? isDark
                            ? styles.recentPillTextDark
                            : styles.recentPillText
                          : isDark
                            ? styles.suggestionPillTextDark
                            : styles.suggestionPillText,
                      ]}
                      numberOfLines={1}
                    >
                      {isRecent ? "Recent" : "Suggestion"}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: "100%",
    gap: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  textInput: {
    flex: 1,
    minWidth: 0,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: wp(10),
    paddingHorizontal: wp(12),
    height: hp(44),
    fontSize: fontSize(13),
    fontFamily: fonts.regular,
    color: "#0F172A",
  },
  textInputDark: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderColor: "rgba(255,255,255,0.28)",
    color: "#FFFFFF",
  },
  addBtn: {
    height: hp(44),
    paddingHorizontal: wp(14),
    borderRadius: wp(10),
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  addBtnDark: {
    backgroundColor: "#8BF6D9",
  },
  addBtnText: {
    fontSize: fontSize(13),
    fontFamily: fonts.semiBold,
    color: "#FFFFFF",
  },
  addBtnTextDark: {
    color: "#003C78",
  },
  disabledBtn: {
    opacity: 0.55,
  },
  suggestionsBox: {
    width: "100%",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(12),
    padding: wp(10),
  },
  suggestionsBoxDark: {
    backgroundColor: "rgba(0, 32, 68, 0.45)",
    borderColor: "rgba(255,255,255,0.18)",
  },
  suggestionsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  suggestionsHeaderLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  suggestionsHeading: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(11.5),
    fontFamily: fonts.semiBold,
    color: "#334155",
  },
  suggestionsHeadingDark: {
    color: "#E2E8F0",
  },
  emptyHint: {
    fontSize: fontSize(11.5),
    fontFamily: fonts.regular,
    color: "#64748B",
    paddingVertical: 4,
  },
  emptyHintDark: {
    color: "#CBD5E1",
  },
  suggestionList: {
    gap: 6,
  },
  suggestionRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: wp(10),
    paddingHorizontal: wp(10),
    paddingVertical: hp(8),
    gap: 8,
  },
  suggestionRowDark: {
    backgroundColor: "rgba(255,255,255,0.1)",
    borderColor: "rgba(255,255,255,0.16)",
  },
  plusIcon: {
    flexShrink: 0,
  },
  suggestionTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: fontSize(12.5),
    fontFamily: fonts.medium,
    color: "#0F172A",
    lineHeight: 17,
  },
  suggestionTitleDark: {
    color: "#FFFFFF",
  },
  tagPill: {
    paddingHorizontal: wp(7),
    paddingVertical: 2,
    borderRadius: 10,
    flexShrink: 0,
  },
  recentPill: {
    backgroundColor: "#DCFCE7",
  },
  recentPillDark: {
    backgroundColor: "rgba(139, 246, 217, 0.22)",
  },
  suggestionPill: {
    backgroundColor: "#E0F2FE",
  },
  suggestionPillDark: {
    backgroundColor: "rgba(186, 230, 253, 0.22)",
  },
  tagPillText: {
    fontSize: fontSize(10),
    fontFamily: fonts.semiBold,
  },
  recentPillText: {
    color: "#15803D",
  },
  recentPillTextDark: {
    color: "#8BF6D9",
  },
  suggestionPillText: {
    color: "#0369A1",
  },
  suggestionPillTextDark: {
    color: "#BAE6FD",
  },
});
