import React, { useEffect, useRef, useState } from "react";
import { View, StyleSheet, Dimensions, FlatList, TouchableOpacity, ActivityIndicator } from "react-native";
import { Image } from "expo-image";
import { Text } from "../ui/AppText";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import AppBottomSheet from "../ui/AppBottomSheet";
import { useRouter } from "expo-router";
import { AppColors } from "../../constants/colors";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { getScanHistoryFromDB, ScanResult } from "../../lib/firestore";
import { TempStore } from "../../lib/tempStore";
import { getScoreColor } from "../../lib/scoreLevel";
import ScoreValue from "../ui/ScoreValue";
import { scanToResultData, scanSummary } from "../../lib/scanHistory";
import { useUser } from "../../context/UserContext";

interface ComparePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  current: { data: any; image: string }; // ekrandaki mevcut ürün
}

// Geçmiş kaydı -> sonuç verisi: geçmiş çekmecesiyle aynı dönüşüm (tek kaynak, lib/scanHistory).
const parseItem = (item: ScanResult): { data: any; image: string } => ({ data: scanToResultData(item), image: item.imageUrl || "" });

/**
 * Karşılaştırma için geçmiş taramalardan ürün seçtiren bottomsheet.
 * Sürükleme, perde ve animasyon ortak AppBottomSheet'ten gelir; liste kaydırması sürüklemeyle karışmaz.
 */
export default function ComparePickerSheet({ visible, onClose, current }: ComparePickerSheetProps) {
  const { colors, isDark } = useTheme();
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { profilesData } = useUser();
  const router = useRouter();
  const screenHeight = Dimensions.get("window").height;
  const navigatingRef = useRef(false);

  const [history, setHistory] = useState<ScanResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (visible) {
      navigatingRef.current = false;
      loadHistory();
    }
  }, [visible]);

  const loadHistory = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { data } = await getScanHistoryFromDB(user.uid, null, 50);
      setHistory(data);
    } catch (e) {
      console.error("Karşılaştırma geçmişi yüklenemedi:", e);
    } finally {
      setLoading(false);
    }
  };

  const handlePick = (item: ScanResult) => {
    if (navigatingRef.current) return;
    navigatingRef.current = true;
    try {
      const picked = parseItem(item);
      TempStore.setComparison({ a: current, b: picked });
      onClose();
      router.push("/compare");
    } catch (e) {
      console.error("Karşılaştırma ürünü ayrıştırılamadı:", e);
      navigatingRef.current = false;
    }
    setTimeout(() => { navigatingRef.current = false; }, 600);
  };

  const styles = createStyles(colors, isDark);

  const renderItem = ({ item }: { item: ScanResult }) => {
    const summary = scanSummary(item, profilesData["main_user"], t, i18n.language);
    return (
    <TouchableOpacity style={styles.row} onPress={() => handlePick(item)} activeOpacity={0.8}>
      <Image
        source={item.imageUrl ? { uri: item.imageUrl } : require("../../assets/placeholder.png")}
        style={styles.thumb}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={200}
        recyclingKey={item.id}
      />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowName} numberOfLines={1}>{item.productName}</Text>
        {!!summary.verdict && <Text style={styles.rowVerdict} numberOfLines={1}>{summary.verdict}</Text>}
      </View>
      <View style={[styles.scorePill, { backgroundColor: getScoreColor(summary.score) }]}>
        <ScoreValue score={summary.score} supplement={summary.supplement} style={styles.scorePillText} />
      </View>
    </TouchableOpacity>
    );
  };

  return (
    <AppBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={false}
      header={
        <View style={styles.header}>
          <Text style={styles.title}>{t("compare.pickTitle")}</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={20} color={colors.gray[500]} />
          </TouchableOpacity>
        </View>
      }
    >
      {loading && history.length === 0 ? (
        <View style={styles.loadingWrap}><ActivityIndicator size="small" color={colors.primary} /></View>
      ) : history.length === 0 ? (
        <View style={styles.emptyWrap}>
          <Ionicons name="albums-outline" size={28} color={colors.gray[300]} />
          <Text style={styles.emptyText}>{t("compare.empty")}</Text>
        </View>
      ) : (
        <FlatList
          data={history}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          style={{ maxHeight: screenHeight * 0.55 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }}
          showsVerticalScrollIndicator={false}
        />
      )}
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, marginBottom: 8 },
    title: { fontSize: 16, fontWeight: "700", color: colors.text },
    closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.gray[100], alignItems: "center", justifyContent: "center" },
    loadingWrap: { paddingVertical: 40, alignItems: "center" },
    emptyWrap: { paddingVertical: 40, alignItems: "center", gap: 8 },
    emptyText: { fontSize: 13, color: colors.gray[400] },
    row: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 10,
      paddingHorizontal: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.gray[100],
    },
    thumb: { width: 44, height: 44, borderRadius: 10, backgroundColor: colors.gray[100] },
    rowName: { fontSize: 14, fontWeight: "600", color: colors.text },
    rowVerdict: { fontSize: 11, color: colors.gray[500], marginTop: 2 },
    scorePill: { minWidth: 30, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
    scorePillText: { fontSize: 12, fontWeight: "800", color: "#FFF" },
  });
