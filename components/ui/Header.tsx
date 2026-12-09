// Ana ekran üst barı: solda üyelik rozeti (Premium / Ücretsiz), sağda profil ve geçmiş tek cam kapsülde.
// Rozet camın DIŞINDA: camın içindeki animasyon cam katmanını yeniden çizdirip düğmeleri titretiyordu.
// Dil ve tema Ayarlar'a taşındı ("Görünüm ve dil" kartı).
import { View, Pressable, StyleSheet } from "react-native";
import { useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { AppColors } from "../../constants/colors";
import { useAuth } from "../../context/AuthContext";
import AuthModal from "../profile/AuthModal";
import { useTourTarget } from "../tour/TourContext";
import { useTheme } from "../../context/ThemeContext";
import GlassSurface from "./GlassSurface";
import PlanBadge from "./PlanBadge";
import GiftBadge from "../wheel/GiftBadge";
import HistoryGlyph from "./HistoryGlyph";
import Avatar from "./Avatar";
import WheelSheet from "../wheel/WheelSheet";
import { useWheel } from "../../context/WheelContext";

interface HeaderProps {
  onHistoryPress?: () => void;
}

export default function Header({ onHistoryPress }: HeaderProps) {
  const { isPremium, user, userProfile } = useAuth();
  const { colors, isDark } = useTheme();
  const { status: wheelStatus } = useWheel();
  const [showAuth, setShowAuth] = useState(false);
  const [showWheel, setShowWheel] = useState(false);
  const historyTarget = useTourTarget("home.history");
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const isLoggedIn = user && !user.isAnonymous;

  return (
    <View style={styles.header}>
      <PlanBadge premium={!!isPremium} onPress={() => setShowAuth(true)} />
      <GlassSurface radius={26} elevation="sm" contentStyle={styles.capsule}>
        {/* Lina kutusu kapsülde, profil ve geçmişle aynı boyda (Ahmet 2026-12-01). Kare animasyonu
            SvgXml değişimiyle olur, cam katmanını titreten transform animasyonu içermez. */}
        <GiftBadge plain active={!!wheelStatus?.canSpin} onPress={() => setShowWheel(true)} />

        <View style={styles.divider} />

        {/* İsim topbar'da YAZILMAZ: uzun ad kapsülü taşırıp düzeni kaydırıyordu, kesmek de
            istenmedi (Ahmet 2026-12-01). Ad yalnız profil sayfasında durur; burada avatar yeter. */}
        <Pressable
          style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
          onPress={() => setShowAuth(true)}
          accessibilityRole="button"
          accessibilityLabel={isLoggedIn ? userProfile?.displayName || user?.email || "Profile" : "Profile"}
        >
          {isLoggedIn ? (
            // Disk komşularıyla aynı çapta (28); yaprak ve şapka diskten taşar ama düğmenin (40)
            // ve kapsülün içinde kalır, düzen kaymaz. Hareketsizdir: camı yeniden çizdirmez.
            <Avatar avatarId={userProfile?.avatarId} tone={userProfile?.avatarTone} size={28} />
          ) : (
            // Oturumsuz kullanıcıda da aynı çapta disk: kapsüldeki üç öğe eş boyda kalır.
            <View style={[styles.avatarMini, styles.avatarGuest]}>
              <Ionicons name="person" size={15} color={colors.secondary} />
            </View>
          )}
        </Pressable>

        <View style={styles.divider} />

        <View {...historyTarget}>
          <Pressable
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            onPress={onHistoryPress}
            accessibilityRole="button"
            accessibilityLabel="History"
          >
            {/* Uygulamaya özel kolaj saat: avatarla aynı çap (28), stok simge değil. */}
            <HistoryGlyph size={28} />
          </Pressable>
        </View>
      </GlassSurface>

      <AuthModal visible={showAuth} onClose={() => setShowAuth(false)} />
      <WheelSheet visible={showWheel} onClose={() => setShowWheel(false)} />
    </View>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    header: {
      flexDirection: "row",
      justifyContent: "flex-end",
      alignItems: "center",
      gap: 10,
      paddingHorizontal: 20,
      marginTop: 10,
      zIndex: 10,
    },
    capsule: {
      flexDirection: "row",
      alignItems: "center",
      padding: 4,
      gap: 2,
    },
    pressed: {
      opacity: 0.8,
      transform: [{ scale: 0.95 }],
    },
    premiumBadge: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: isDark ? "rgba(251,191,36,0.14)" : "rgba(253,230,138,0.45)",
    },
    /* Kapsüldeki üç öğe (hediye kutusu, profil, geçmiş) AYNI çapta: 28. Yalnız hareketli Lina
       sahnesi daha büyüktür (34), o bilinçli istisna. */
    avatarMini: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarGuest: {
      backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(42,31,24,0.08)",
    },
    divider: {
      width: StyleSheet.hairlineWidth,
      height: 22,
      backgroundColor: isDark ? "rgba(255,255,255,0.14)" : "rgba(42,31,24,0.14)",
      marginHorizontal: 2,
    },
    iconButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
    },
  });
