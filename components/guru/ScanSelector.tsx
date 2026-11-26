import React, { useMemo } from "react";
import { View, ScrollView, Pressable, StyleSheet } from "react-native";
import { Image } from "expo-image";
import { Text } from "../ui/AppText";
import { useTranslation } from "react-i18next";
import { AppColors } from "../../constants/colors";
import { ScanResult } from "../../lib/firestore";
import { useTheme } from "../../context/ThemeContext";
import { getScoreColor } from "../../lib/scoreLevel";
import ScoreValue from "../ui/ScoreValue";
import { scanSummary } from "../../lib/scanHistory";
import { useUser } from "../../context/UserContext";

interface ScanSelectorProps {
  scans: ScanResult[];
  onSelect: (scan: ScanResult) => void;
  isLoading: boolean;
}

export const ScanSelector = ({ scans, onSelect, isLoading }: ScanSelectorProps) => {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const { profilesData } = useUser();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  if (isLoading || scans.length === 0) return null;

  const getDisplayName = (scan: ScanResult) => scan.productName?.trim() || scan.brand?.trim() || "Bilinmeyen Ürün";

  return (
    <View style={styles.container}>
      <Text upper style={styles.title}>{t("guru.recentScans", { defaultValue: "Son Taramalar" })}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {scans.map((scan) => {
          const { score, supplement } = scanSummary(scan, profilesData["main_user"], t, i18n.language);
          const scoreColor = getScoreColor(score);
          const displayName = getDisplayName(scan);

          return (
            <Pressable key={scan.id} style={styles.card} onPress={() => onSelect(scan)}>
              <Image source={scan.imageUrl ? { uri: scan.imageUrl } : require("../../assets/placeholder.png")} style={styles.image} contentFit="cover" cachePolicy="memory-disk" transition={200} recyclingKey={scan.id} />
              <View style={[styles.scoreChip, { backgroundColor: scoreColor }]}>
                <ScoreValue score={score} supplement={supplement} style={styles.scoreText} />
              </View>
              <Text style={styles.name} numberOfLines={1}>{displayName}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    container: {
      paddingHorizontal: 16,
      paddingTop: 10,
    },
    title: {
      fontSize: 12,
      color: colors.textMuted,
      marginBottom: 8,
      fontWeight: "700",
    },
    scrollContent: {
      gap: 10,
      paddingRight: 12,
    },
    card: {
      width: 88,
      borderRadius: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 6,
      alignItems: "center",
    },
    image: {
      width: 74,
      height: 54,
      borderRadius: 8,
      backgroundColor: colors.gray[100],
      marginBottom: 6,
    },
    scoreChip: {
      position: "absolute",
      top: 8,
      right: 8,
      borderRadius: 8,
      minWidth: 24,
      height: 20,
      justifyContent: "center",
      alignItems: "center",
      paddingHorizontal: 6,
    },
    scoreText: {
      fontSize: 10,
      color: colors.white,
      fontWeight: "800",
    },
    name: {
      fontSize: 11,
      color: colors.text,
      fontWeight: "600",
      width: "100%",
      textAlign: "center",
    },
  });


