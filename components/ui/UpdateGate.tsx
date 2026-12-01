// Sürüm kapısı. Firestore `config/app` belgesindeki eşiklere göre:
//  - ZORUNLU (min): kapatılamayan tam ekran; kullanıcı güncellemeden devam edemez.
//  - YUMUŞAK (latest): kapatılabilir hatırlatma, aynı sürüm için bir kez gösterilir.
// Eşikleri Ahmet konsoldan değiştirir, uygulama güncellemesi gerekmez (KAMPANYA_REHBERI.md).
// Belge okunamazsa (internet yok, kural, bozuk değer) kapı AÇIK kalır: kimse kilitlenmez.
// Karar mantığı lib/appVersion.ts içinde ve birim testlidir.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Application from "expo-application";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, getDoc } from "firebase/firestore";
import { useTranslation } from "react-i18next";
import { Text } from "./AppText";
import AppBottomSheet from "./AppBottomSheet";
import BrandLogo from "../brand/BrandLogo";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import { db } from "../../lib/firebase";
import { GateLevel, decideGate, gateConfigFor } from "../../lib/appVersion";

const SOFT_DISMISSED_KEY = "update_soft_dismissed_for";
const RECHECK_MS = 30 * 60 * 1000;
const IOS_STORE = "https://apps.apple.com/app/id6778348937";
const ANDROID_MARKET = "market://details?id=com.purescan.foods";
const ANDROID_WEB = "https://play.google.com/store/apps/details?id=com.purescan.foods";

async function openStore() {
  if (Platform.OS === "ios") {
    Linking.openURL(IOS_STORE).catch(() => {});
    return;
  }
  // Play uygulaması yoksa (bazı cihazlar) web sayfasına düşer.
  Linking.openURL(ANDROID_MARKET).catch(() => Linking.openURL(ANDROID_WEB).catch(() => {}));
}

export default function UpdateGate({ active }: { active: boolean }) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [level, setLevel] = useState<GateLevel>("ok");
  const [softOpen, setSoftOpen] = useState(false);
  const lastCheck = useRef(0);
  const latestRef = useRef("");
  const levelRef = useRef<GateLevel>("ok");
  levelRef.current = level;

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    try {
      const snap = await getDoc(doc(db, "config", "app"));
      const data = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      const cfg = gateConfigFor(Platform.OS, data);
      const next = decideGate(Application.nativeApplicationVersion, cfg);
      setLevel(next);
      if (next === "soft") {
        const latest = String(cfg?.latest || "");
        latestRef.current = latest;
        const dismissed = await AsyncStorage.getItem(SOFT_DISMISSED_KEY).catch(() => null);
        setSoftOpen(dismissed !== latest);
      } else {
        setSoftOpen(false);
      }
    } catch {
      // Okunamadı: kapı açık kalır. Bağlantısı kopan kullanıcı uygulamadan atılmaz.
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    check();
    const sub = AppState.addEventListener("change", (st) => {
      // Zorunlu ekrandayken her dönüşte yeniden bak: mağazadan güncelleyip dönen kullanıcı beklemesin.
      if (st === "active" && (levelRef.current === "force" || Date.now() - lastCheck.current > RECHECK_MS)) check();
    });
    return () => sub.remove();
  }, [active, check]);

  const dismissSoft = () => {
    setSoftOpen(false);
    if (latestRef.current) AsyncStorage.setItem(SOFT_DISMISSED_KEY, latestRef.current).catch(() => {});
  };

  if (!active) return null;

  return (
    <>
      <Modal
        visible={level === "force"}
        animationType="fade"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
          <View style={styles.center}>
            <BrandLogo variant="mark" size={72} />
            <Text variant="display" style={styles.title}>{t("update.forceTitle")}</Text>
            <Text style={styles.body}>{t("update.forceBody")}</Text>
          </View>
          <Pressable style={({ pressed }) => [styles.cta, pressed && styles.pressed]} onPress={openStore} accessibilityRole="button">
            <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
              <Ionicons name="arrow-up-circle-outline" size={20} color="#FFF" />
              <Text style={styles.ctaText}>{t("update.cta")}</Text>
            </LinearGradient>
          </Pressable>
        </SafeAreaView>
      </Modal>

      <AppBottomSheet
        visible={level === "soft" && softOpen}
        onClose={dismissSoft}
        avoidKeyboard={false}
        contentStyle={styles.sheet}
        header={
          <View style={styles.sheetHeader}>
            <Text variant="display" style={styles.sheetTitle} numberOfLines={2}>{t("update.softTitle")}</Text>
          </View>
        }
      >
        <Text style={styles.sheetBody}>{t("update.softBody")}</Text>
        <Pressable style={({ pressed }) => [styles.cta, styles.sheetCta, pressed && styles.pressed]} onPress={() => { dismissSoft(); openStore(); }} accessibilityRole="button">
          <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
            <Text style={styles.ctaText}>{t("update.cta")}</Text>
          </LinearGradient>
        </Pressable>
        <Pressable style={({ pressed }) => [styles.later, pressed && { opacity: 0.6 }]} onPress={dismissSoft} accessibilityRole="button">
          <Text style={styles.laterText}>{t("update.later")}</Text>
        </Pressable>
      </AppBottomSheet>
    </>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.surface, paddingHorizontal: 24, paddingBottom: 16 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 14 },
    title: { fontSize: 26, lineHeight: 32, color: colors.text, textAlign: "center", marginTop: 10 },
    body: { fontSize: 15, lineHeight: 22, color: colors.textMuted, textAlign: "center", maxWidth: 320 },
    cta: { borderRadius: Radii.control + 2 },
    ctaInner: {
      flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
      paddingVertical: 15, borderRadius: Radii.control + 2,
    },
    ctaText: { color: "#FFF", fontSize: 16, fontWeight: "700" },
    pressed: { opacity: 0.92, transform: [{ scale: 0.98 }] },
    sheet: { paddingHorizontal: 18 },
    sheetHeader: { paddingHorizontal: 18, marginBottom: 4 },
    sheetTitle: { fontSize: 20, lineHeight: 25, color: colors.text },
    sheetBody: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
    sheetCta: { marginTop: 16 },
    later: { alignItems: "center", paddingVertical: 12, marginTop: 2 },
    laterText: { fontSize: 13, fontWeight: "600", color: isDark ? colors.gray[500] : colors.gray[400] },
  });
