// Topbar hediye rozeti (cam kapsül içinde).
// Hak YOKKEN: kapalı kolaj hediye kutusu, kırpılmış viewBox ile ORTALI ve soluk; kapsüldeki
// diğer simgelerle aynı ağırlıkta durur, üstte boşluk kalmaz (Ahmet 2026-12-01).
// Hak GELİNCE: önce kutu küçülüp sahnedeki yerine iner (viewBox karelerle açılır), sonra kapak
// açılır ve Lina kutudan bakar (linaBadge.ts, rig'den üretildi). TÜM hareket SvgXml kare
// değişimiyle olur: cam kapsül içinde transform animasyonu cam katmanını titretir (Header notu).
// Azaltılmış harekette tek sabit kare gösterilir.
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";
import { useReducedMotion } from "react-native-reanimated";
import { AppColors } from "../../constants/colors";
import { useTheme } from "../../context/ThemeContext";
import { LINA_BADGE_ACTIVE, LINA_BADGE_CLOSED } from "./linaBadge";

interface GiftBadgeProps {
  active: boolean;
  onPress: () => void;
  /** Cam kapsül içinde: kendi arka planı olmaz, kapsülün düğme boyutuna uyar. */
  plain?: boolean;
}

const FRAME_MS = 520;
const ENTER_MS = 90;
/** Kapalı kutunun sahnedeki sınırları (x 17..103, y 39..111) ortalayan kare pencere. */
const CROP = { x: 14, y: 37, s: 92 };
const vb = (t: number) =>
  `viewBox="${(CROP.x * (1 - t)).toFixed(1)} ${(CROP.y * (1 - t)).toFixed(1)} ${(CROP.s + (120 - CROP.s) * t).toFixed(1)} ${(CROP.s + (120 - CROP.s) * t).toFixed(1)}"`;
const withVb = (t: number) => LINA_BADGE_CLOSED.replace('viewBox="0 0 120 120"', vb(t));
/** Pasif: kutu pencereyi doldurur. Giriş: pencere tam sahneye açılır, kutu küçülüp yerine iner. */
const CLOSED_CROPPED = withVb(0);
const ENTER_FRAMES = [0.3, 0.6, 0.85, 1].map(withVb);

export default function GiftBadge({ active, onPress, plain = false }: GiftBadgeProps) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const reduce = useReducedMotion();
  const [xml, setXml] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
      setXml(null);
      return;
    }
    if (reduce) {
      setXml(LINA_BADGE_ACTIVE[0]);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>;
    let i = 0;
    const giris = () => {
      if (i < ENTER_FRAMES.length) {
        setXml(ENTER_FRAMES[i]);
        i += 1;
        timer = setTimeout(giris, ENTER_MS);
      } else {
        let j = 0;
        setXml(LINA_BADGE_ACTIVE[0]);
        timer = setInterval(() => {
          j = (j + 1) % LINA_BADGE_ACTIVE.length;
          setXml(LINA_BADGE_ACTIVE[j]);
        }, FRAME_MS);
      }
    };
    giris();
    return () => {
      clearTimeout(timer as ReturnType<typeof setTimeout>);
      clearInterval(timer as ReturnType<typeof setInterval>);
    };
  }, [active, reduce]);

  return (
    <Pressable
      style={({ pressed }) => [plain ? styles.plain : styles.badge, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Lina"
      hitSlop={6}
    >
      {active && xml ? (
        <SvgXml xml={xml} width={34} height={34} />
      ) : (
        <View style={styles.idle}>
          {/* 28: kapsüldeki avatar ve geçmiş simgesiyle aynı çap. */}
          <SvgXml xml={CLOSED_CROPPED} width={28} height={28} />
        </View>
      )}
    </Pressable>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    badge: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "rgba(242,96,12,0.10)",
    },
    plain: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
    },
    /* Soluk kutu: komşu simgelerin gri ağırlığına yaklaşır, dikkat çekmez. */
    idle: {
      opacity: isDark ? 0.6 : 0.5,
    },
    pressed: {
      opacity: 0.8,
      transform: [{ scale: 0.95 }],
    },
  });
