// Geçmiş simgesi: uygulamaya özel, kağıt kolaj kesimli saat. Geçen zaman bir narenciye dilimi
// olarak boyanır (çark dilimleri ve logodaki dilimle aynı motif), akrep ve yelkovan kağıt şerittir.
// Stok simge (MCI history, Ionicons time-outline) iki kez reddedildi: karaktersiz ve komşu
// düğmelerden küçük kalıyordu (Ahmet 2026-12-01). Bu simge avatarla aynı çapta dolu bir disktir.
import React, { useMemo } from "react";
import Svg, { Path } from "react-native-svg";
import { cutPath, ellPts, wedgePts } from "../wheel/kolajLite";
import { useTheme } from "../../context/ThemeContext";

export default function HistoryGlyph({ size = 28 }: { size?: number }) {
  const { colors, isDark } = useTheme();
  // Kesimler deterministik (aynı kimlik hep aynı kenar): bir kez hesaplanır.
  const d = useMemo(
    () => ({
      disk: cutPath("gecmis-disk", ellPts(14, 14, 13.2, 13.2, 44), 3.2, 0.32),
      dilim: cutPath("gecmis-dilim", wedgePts(14, 14, 10.2, 0, 122), 2.6, 0.28),
      gobek: cutPath("gecmis-gobek", ellPts(14, 14, 2.1, 2.1, 10), 1.6, 0.18),
    }),
    [],
  );
  // Zemin krem olduğu için disk bir ton koyu: kenarı okunmazsa simge komşularından küçük görünür.
  const kagit = isDark ? "#4A3626" : "#F4D2B0";
  const murekkep = isDark ? "#FFF8EE" : "#2A1F18";
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      <Path d={d.disk} fill={kagit} />
      <Path d={d.dilim} fill={colors.primary} />
      {/* Yelkovan 12'de, akrep dilimin bittiği yerde: dilim "geçen süre" olarak okunur. */}
      <Path d="M14 14 L14 5.4" stroke={murekkep} strokeWidth={2.1} strokeLinecap="round" />
      <Path d="M14 14 L19.6 17.5" stroke={murekkep} strokeWidth={2.1} strokeLinecap="round" />
      <Path d={d.gobek} fill={murekkep} />
    </Svg>
  );
}
