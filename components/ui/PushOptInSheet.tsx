// Bildirim onay ekranı. Kampanya ve duyuru bildirimi için uygulama içi açık onay burada alınır
// (App Store kuralı 4.5.4: onay metni uygulamanın arayüzünde görünmeli, kapatma yolu uygulamada olmalı).
//
// Zamanlama (önemli, daha önce "izin penceresi çıkmadı" reddi alındı):
//  - Ekran yalnız açılış animasyonu, sözleşme ve takip izni bittikten SONRA açılır.
//  - Sistem izin penceresi "Bildirimleri aç" düğmesine basılınca, sayfa AÇIKKEN istenir. O anda uygulama etkindir
//    ve ekranda geçiş animasyonu yoktur: iOS'un pencereyi sessizce düşürdüğü durum oluşmaz.
//  - Sayfa ancak sistem penceresi cevaplandıktan sonra kapanır.
// Gösterim kuralı lib/pushOptIn.ts içindedir (herkese bir kez, "şimdi değil" diyene 30 gün sonra bir kez daha).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, Linking, Pressable, StyleSheet, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Text } from "./AppText";
import AppBottomSheet from "./AppBottomSheet";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import * as haptics from "../../lib/haptics";
import { askPushPermission, currentPushState, getMarketingConsent, loadOptInState, saveOptInState, setMarketingConsent } from "../../lib/push";
import { nextOptInState, shouldShowOptIn, type OptInState, type OptInStatus } from "../../lib/pushOptIn";
import { syncInstall } from "../../lib/telemetry";

type Props = {
  /** Açılış, sözleşme ve takip izni bitti mi? */
  ready: boolean;
  /** Ekran gösterilmeyecekse ya da kapandıysa çağrılır (tanıtım turu bundan sonra başlar). */
  onSettled: () => void;
};

/** Uygulama etkin olana kadar bekler, sonra kısa bir pay bırakır (takip izni penceresinin kapanış animasyonu). */
function whenActive(delayMs: number): Promise<void> {
  return new Promise((resolve) => {
    const settle = () => setTimeout(resolve, delayMs);
    if (AppState.currentState === "active") return settle();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") {
        sub.remove();
        settle();
      }
    });
  });
}

export default function PushOptInSheet({ ready, onSettled }: Props) {
  const { t } = useTranslation();
  const { colors, isDark } = useTheme();
  const { deviceId, isPremium, user } = useAuth();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const prev = useRef<OptInState | null>(null);
  const answered = useRef(false);
  const settled = useRef(false);
  const hasUser = !!user;

  const settle = useCallback(() => {
    if (settled.current) return;
    settled.current = true;
    onSettled();
  }, [onSettled]);

  // Oturum açılamadıysa (ör. ilk açılışta bağlantı yok) ekran beklenmez: tanıtım turu kilitli kalmasın.
  useEffect(() => {
    if (!ready || hasUser) return;
    const timer = setTimeout(settle, 6000);
    return () => clearTimeout(timer);
  }, [ready, hasUser, settle]);

  // Gösterilecek mi? Bir kez değerlendirilir.
  const evaluated = useRef(false);
  useEffect(() => {
    if (!ready || !hasUser || evaluated.current) return;
    evaluated.current = true;
    let cancelled = false;
    (async () => {
      await whenActive(700);
      if (cancelled) return;
      const [state, push, consent] = await Promise.all([loadOptInState(), currentPushState(), getMarketingConsent()]);
      prev.current = state;
      if (shouldShowOptIn(state, Date.now(), !!push.token && consent)) setOpen(true);
      else settle();
    })().catch(() => settle());
    return () => {
      cancelled = true;
    };
  }, [ready, hasUser, settle]);

  const finish = async (status: OptInStatus, token: string | null, denied: boolean, settleNow = true) => {
    answered.current = true;
    const next = nextOptInState(prev.current, status, Date.now());
    await saveOptInState(next);
    await setMarketingConsent(status === "accepted");
    setOpen(false);
    // Düğmeyle kapanışta sayfanın onClose'u çağrılmaz: tanıtım turu buradan serbest bırakılır.
    if (settleNow) settle();
    await syncInstall({ deviceId, premium: isPremium, pushToken: token, pushOff: denied, marketing: status === "accepted", optIn: next });
  };

  const accept = async () => {
    if (busy) return;
    setBusy(true);
    haptics.selection();
    try {
      // Sistem penceresi sayfa açıkken istenir; sayfa cevap gelince kapanır.
      const state = await askPushPermission();
      if (state.token || !state.denied) {
        await finish("accepted", state.token, false);
        return;
      }
      // Sistem izni reddedildi ya da daha önce kapatılmış: telefon ayarlarına yönlendirilir.
      await finish("denied", null, true, false);
      Alert.alert(t("settings.push_denied_title"), t("settings.push_denied_body"), [
        { text: t("pushOptIn.later"), style: "cancel", onPress: settle },
        { text: t("settings.push_open_settings"), onPress: () => { settle(); Linking.openSettings().catch(() => {}); } },
      ], { cancelable: true, onDismiss: settle });
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    if (busy || answered.current) return;
    const push = await currentPushState();
    await finish("declined", push.token, push.denied);
  };

  return (
    <AppBottomSheet
      visible={open}
      // Perdeye dokunma, sürükleme ve geri tuşu "Şimdi değil" sayılır.
      onClose={() => {
        if (!answered.current) void decline();
        settle();
      }}
      dismissable={!busy}
      avoidKeyboard={false}
      contentStyle={styles.sheet}
      header={
        <View style={styles.header}>
          <View style={styles.icon}>
            <Ionicons name="notifications" size={22} color={colors.primary} />
          </View>
          <Text variant="display" style={styles.title} numberOfLines={2}>{t("pushOptIn.title")}</Text>
        </View>
      }
    >
      <Text style={styles.body}>{t("pushOptIn.body")}</Text>
      <Pressable
        style={({ pressed }) => [styles.cta, pressed && styles.pressed, busy && { opacity: 0.7 }]}
        onPress={accept}
        disabled={busy}
        accessibilityRole="button"
      >
        <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
          <Text style={styles.ctaText}>{t("pushOptIn.cta")}</Text>
        </LinearGradient>
      </Pressable>
      <Pressable style={({ pressed }) => [styles.later, pressed && { opacity: 0.6 }]} onPress={decline} disabled={busy} accessibilityRole="button">
        <Text style={styles.laterText}>{t("pushOptIn.later")}</Text>
      </Pressable>
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    sheet: { paddingHorizontal: 18 },
    header: { paddingHorizontal: 18, marginBottom: 6, flexDirection: "row", alignItems: "center", gap: 12 },
    icon: {
      width: 44,
      height: 44,
      borderRadius: Radii.control,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "rgba(242,96,12,0.10)",
    },
    title: { flex: 1, fontSize: 20, lineHeight: 25, color: colors.text },
    body: { fontSize: 14, lineHeight: 20, color: colors.textMuted },
    cta: { borderRadius: Radii.control + 2, marginTop: 16, overflow: "hidden" },
    ctaInner: { height: 52, borderRadius: Radii.control + 2, alignItems: "center", justifyContent: "center" },
    ctaText: { color: "#FFF", fontSize: 16, fontWeight: "700" },
    pressed: { opacity: 0.92, transform: [{ scale: 0.98 }] },
    later: { alignItems: "center", paddingVertical: 12, marginTop: 2 },
    laterText: { fontSize: 13, fontWeight: "600", color: isDark ? colors.gray[500] : colors.gray[400] },
  });
