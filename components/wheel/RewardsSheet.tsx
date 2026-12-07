// Ödüllerim: aktif haklar (bonus tarama, boost) ve ödül geçmişi (reward_ledger).
// Kupon satırındaki düğme kodu Kampanya kodu penceresinde uygulanmış halde açar.
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Text } from "../ui/AppText";
import AppBottomSheet from "../ui/AppBottomSheet";
import PromoCodeSheet from "../ui/PromoCodeSheet";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { RewardEntry, fetchMyRewards } from "../../lib/wheel";

interface RewardsSheetProps {
  visible: boolean;
  onClose: () => void;
}

export default function RewardsSheet({ visible, onClose }: RewardsSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user, usageStats, isPremium } = useAuth();

  const [rows, setRows] = useState<RewardEntry[] | null>(null);
  const [promoCode, setPromoCode] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !user) return;
    setRows(null);
    fetchMyRewards(user.uid).then(setRows);
  }, [visible, user]);

  const dateText = (d?: Date) =>
    d ? d.toLocaleDateString(i18n.language === "tr" ? "tr-TR" : i18n.language === "es" ? "es-ES" : "en-US", { day: "numeric", month: "short" }) : "";

  const rowLabel = (r: RewardEntry): string => {
    if (r.type === "scan_credits") return ((r.credits || 1) === 1 ? t("wheel.rewardScanOne") : t("wheel.rewardScan", { credits: r.credits }));
    if (r.type === "image_credits") return ((r.credits || 1) === 1 ? t("wheel.rewardImageOne") : t("wheel.rewardImage", { credits: r.credits }));
    if (r.type === "boost_week") return t("wheel.rewardBoost", { days: r.days || 7, scans: r.scans || 10 });
    if (r.type === "coupon" || r.type === "store_offer") return t("rewards.coupon");
    return r.type;
  };

  // Ücretsizde bonus tarama ve boost, premiumda bekleyen AI görsel hakkı "aktif" kutusunda durur.
  const activeImages = isPremium ? (usageStats.bonusImageCredits ?? 0) : 0;
  const hasActive =
    activeImages > 0 ||
    (!isPremium && ((usageStats.bonusScanCredits ?? 0) > 0 || (usageStats.boostScans ?? 0) > 0 || usageStats.adFreeBoost));

  return (
    <AppBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={false}
      contentStyle={styles.content}
      header={
        <View style={styles.header}>
          <View style={styles.headerIcon}>
            <MaterialCommunityIcons name="gift-open-outline" size={20} color={colors.primary} />
          </View>
          <Text variant="display" style={styles.title} numberOfLines={1}>{t("rewards.title")}</Text>
          <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t("common.close", "Close")}>
            <Ionicons name="close" size={18} color={colors.gray[500]} />
          </Pressable>
        </View>
      }
    >
      {hasActive && (
        <View style={styles.activeBox}>
          {activeImages > 0 ? (
            <View style={styles.activeRow}>
              <MaterialCommunityIcons name="image-plus" size={17} color={colors.primary} />
              <Text style={styles.activeText}>{t("rewards.activeImage", { credits: activeImages })}</Text>
            </View>
          ) : null}
          {!isPremium && ((usageStats.boostScans ?? 0) > 0 || usageStats.adFreeBoost) ? (
            <View style={styles.activeRow}>
              <MaterialCommunityIcons name="rocket-launch-outline" size={17} color={colors.primary} />
              <Text style={styles.activeText}>{t("rewards.activeBoost", { scans: usageStats.boostScans ?? 0 })}</Text>
            </View>
          ) : null}
          {!isPremium && (usageStats.bonusScanCredits ?? 0) > 0 ? (
            <View style={styles.activeRow}>
              <MaterialCommunityIcons name="barcode-scan" size={17} color={colors.primary} />
              <Text style={styles.activeText}>{t("rewards.activeBonus", { credits: usageStats.bonusScanCredits })}</Text>
            </View>
          ) : null}
        </View>
      )}

      {rows === null ? (
        <View style={styles.loadingWrap}><ActivityIndicator size="small" color={colors.primary} /></View>
      ) : rows.length === 0 ? (
        <View style={styles.emptyWrap}>
          <MaterialCommunityIcons name="gift-outline" size={28} color={colors.gray[300]} />
          <Text style={styles.emptyText}>{t("rewards.empty")}</Text>
        </View>
      ) : (
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
          {rows.map((r) => (
            <View key={r.id} style={styles.row}>
              <View style={styles.rowIcon}>
                <MaterialCommunityIcons
                  name={r.type === "scan_credits" ? "barcode-scan" : r.type === "image_credits" ? "image-plus" : r.type === "boost_week" ? "rocket-launch-outline" : "crown"}
                  size={17}
                  color={colors.primary}
                />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel} numberOfLines={1}>{rowLabel(r)}</Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {(r.source === "wheel" ? t("rewards.fromWheel") : t("rewards.fromCode")) + (r.createdAt ? ` · ${dateText(r.createdAt)}` : "")}
                  {r.expiresAt ? ` · ${t("rewards.until", { date: dateText(r.expiresAt) })}` : ""}
                </Text>
              </View>
              {r.type === "coupon" && r.campaignId ? (
                <Pressable style={({ pressed }) => [styles.useBtn, pressed && { opacity: 0.7 }]} onPress={() => setPromoCode(r.campaignId!)}>
                  <Text style={styles.useBtnText}>{t("wheel.useCoupon")}</Text>
                </Pressable>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}

      <PromoCodeSheet
        visible={!!promoCode}
        onClose={() => setPromoCode(null)}
        initialCode={promoCode || ""}
        onRedeemed={() => setPromoCode(null)}
      />
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    content: { paddingHorizontal: 18 },
    header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, marginBottom: 10 },
    headerIcon: {
      width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center",
      backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "rgba(242,96,12,0.10)",
    },
    title: { flex: 1, minWidth: 0, fontSize: 20, lineHeight: 25, color: colors.text },
    closeBtn: {
      width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center",
      backgroundColor: isDark ? colors.gray[200] : colors.gray[100],
    },
    activeBox: {
      borderRadius: Radii.control, borderWidth: 1.5, borderColor: colors.primary,
      backgroundColor: isDark ? "rgba(255,139,61,0.12)" : "#FFF4EA",
      paddingHorizontal: 12, paddingVertical: 10, gap: 8, marginBottom: 10,
    },
    activeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    activeText: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "700", color: colors.text },
    loadingWrap: { paddingVertical: 32, alignItems: "center" },
    emptyWrap: { paddingVertical: 32, alignItems: "center", gap: 8 },
    emptyText: { fontSize: 13, color: colors.gray[400], textAlign: "center", paddingHorizontal: 12 },
    list: { maxHeight: 340 },
    row: {
      flexDirection: "row", alignItems: "center", gap: 10,
      paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: isDark ? colors.gray[100] : colors.gray[100],
    },
    rowIcon: {
      width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center",
      backgroundColor: isDark ? "rgba(255,139,61,0.14)" : "rgba(242,96,12,0.08)",
    },
    rowText: { flex: 1, minWidth: 0 },
    rowLabel: { fontSize: 13.5, fontWeight: "700", color: colors.text },
    rowMeta: { fontSize: 11, color: colors.gray[400], marginTop: 1 },
    useBtn: {
      paddingHorizontal: 12, paddingVertical: 7, borderRadius: Radii.pill,
      backgroundColor: isDark ? "rgba(255,139,61,0.18)" : "rgba(242,96,12,0.12)",
    },
    useBtnText: { fontSize: 12, fontWeight: "800", color: colors.primary },
  });
