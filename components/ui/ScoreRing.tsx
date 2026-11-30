// Puan halkası. Yay UI thread'de (reanimated) dolar, ortadaki sayı aynı sürede sayarak yükselir.
// Renkler tek kaynaktan (lib/scoreLevel.ts). Props önceki sürümle aynı.
// variant="dial" (sonuç ekranının tek puan kadranı): iz beş renkli dilime bölünür (ölçeğin kendisi görünür),
// dolgunun ucunda parlayan bir düğme durur, sayının altında düzey adı (caption) yazar. Varsayılan görünüm değişmez.
import React, { useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Stop } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Text } from "./AppText";
import { useTheme } from "../../context/ThemeContext";
import { getScoreColor, getScoreGradient } from "../../lib/scoreLevel";

interface ScoreRingProps {
  /** null: puan bilinmiyor. Halka gri iz olarak kalır, ortada "?" yazar. */
  score: number | null;
  size?: number;
  strokeWidth?: number;
  label: string;
  type?: "safety" | "compatibility";
  arcDegrees?: number; // 360 = tam daire, 240 = gösterge yayı
  showOutOf?: boolean;
  /** Sayı yerine ortada kısa bir ad (ör. takviyede "Takviye"). Verilirse puan gösterilmez, halka gri iz kalır. */
  centerLabel?: string;
  /** "dial": dilimli iz, uç düğmesi ve hale. Varsayılan "ring" eski görünümdür. */
  variant?: "ring" | "dial";
  /** Yalnız dial: sayının altındaki kısa düzey adı ("Orta", "İyi"). */
  caption?: string;
}

/** Dilimli izde her dilimin temsil ettiği puan bandının orta değeri (renk için). */
const BAND_MIDS = [10, 30, 50, 70, 90];
/** Dilimler arası görünen boşluk (px). */
const SEGMENT_GAP = 4;

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const DURATION = 1200;

/** Sayıyı yay ile aynı sürede ve aynı eğriyle yükseltir (JS tarafında, kısa süreli ve hafif). */
function useCountUp(target: number, enabled: boolean) {
  const [value, setValue] = useState(enabled ? 0 : target);
  useEffect(() => {
    if (!enabled) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - start) / DURATION);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, enabled]);
  return value;
}

export default function ScoreRing({
  score,
  label,
  size = 110,
  strokeWidth = 8,
  type = "safety",
  arcDegrees = 360,
  showOutOf = false,
  centerLabel,
  variant = "ring",
  caption,
}: ScoreRingProps) {
  const { colors, isDark } = useTheme();
  const reduce = useReducedMotion();
  const unknown = !!centerLabel || typeof score !== "number" || !Number.isFinite(score);
  const safe = unknown ? 0 : Math.max(0, Math.min(100, score as number));

  const [gradStart, gradEnd] = getScoreGradient(unknown ? null : safe);
  const mainColor = getScoreColor(unknown ? null : safe);
  const isDial = variant === "dial";
  // Dial: hale ve uç düğmesi yaydan 5 px dışarı taşar; çizim alanından kırpılmasın diye yay o kadar içeride durur.
  const radius = (size - strokeWidth - (isDial ? 10 : 0)) / 2;
  const circumference = 2 * Math.PI * radius;
  const gradientId = `grad_${type}`;

  const isPartial = arcDegrees < 360;
  const arcLen = (arcDegrees / 360) * circumference;
  const gapLen = circumference - arcLen;
  // Boşluk altta ortalanır: SVG 0° = saat 3. 240° için dönüş 150.
  const arcRotation = isPartial ? 90 + (360 - arcDegrees) / 2 : -90;
  // Dial: yuvarlak uçlar yayın dışına taşmasın diye dolgu yarım kalınlık içeriden başlar ve o kadar erken biter.
  const capAngle = isDial ? ((strokeWidth / 2) / circumference) * 360 : 0;
  const fillRotation = arcRotation + capAngle;
  const fullLen = isDial ? Math.max(0, arcLen - strokeWidth) : isPartial ? arcLen : circumference;
  const sweepDegrees = isDial ? Math.max(0, arcDegrees - 2 * capAngle) : arcDegrees;
  const segLen = arcLen / BAND_MIDS.length;
  const segDash = Math.max(1, segLen - strokeWidth - SEGMENT_GAP);
  const segAngle = arcDegrees / BAND_MIDS.length;
  const segOffsetAngle = ((strokeWidth / 2 + SEGMENT_GAP / 2) / circumference) * 360;
  const knobSize = strokeWidth + 10;
  // Dial: yayın alt boşluğu kutunun altında boş yer bırakır; etiket o boşluğa, yay uçlarının arasına çekilir.
  const dialTrim = isDial && arcDegrees > 180 && isPartial
    ? Math.max(0, size / 2 - (radius * Math.cos((((360 - arcDegrees) / 2) * Math.PI) / 180) + knobSize / 2) - 4)
    : 0;

  const progress = useSharedValue(reduce ? safe : 0);
  const scale = useSharedValue(reduce ? 1 : 0.9);
  const opacity = useSharedValue(reduce ? 1 : 0);

  useEffect(() => {
    if (reduce) {
      progress.value = safe;
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(safe, { duration: DURATION, easing: Easing.out(Easing.cubic) });
    scale.value = withSpring(1, { damping: 14, stiffness: 160 });
    opacity.value = withTiming(1, { duration: 420 });
  }, [safe, reduce, progress, scale, opacity]);

  // Yay "0 C"den "dolu C-dolu"ya: dashoffset hep 0, dolgu dönüş noktasından başlar (dash sarma hatası yok).
  const arcProps = useAnimatedProps(() => {
    const fill = (progress.value / 100) * fullLen;
    return { strokeDasharray: [fill, circumference - fill] };
  });
  const glowProps = useAnimatedProps(() => {
    const fill = (progress.value / 100) * fullLen;
    return { strokeDasharray: [fill, circumference - fill] };
  });
  const wrapStyle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  // Uç düğmesi: halkayla aynı merkezde dönen bir katmanın sağ kenarında durur, katman dönünce yay boyunca ilerler.
  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${fillRotation + (progress.value / 100) * sweepDegrees}deg` }],
  }));

  const shown = useCountUp(safe, !reduce);
  // Dial: sayı biraz büyür ve içerik yukarı alınır (üstte boşluk kalmasın), "/100" sayıdan açık durur.
  const numberSize = Math.round(size * (isDial ? 0.31 : 0.29));

  return (
    <Animated.View style={[styles.container, wrapStyle]}>
      <View style={[styles.ringOuter, { width: size, height: size, marginBottom: -dialTrim }]}>
        <Svg width={size} height={size} style={styles.svg}>
          <Defs>
            <SvgGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor={gradStart} />
              <Stop offset="100%" stopColor={gradEnd} />
            </SvgGradient>
          </Defs>

          {isDial ? (
            // İz: beş dilim, her biri kendi puan bandının rengiyle (puan bilinmiyorsa gri).
            BAND_MIDS.map((mid, i) => (
              <Circle
                key={mid}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={unknown ? (isDark ? "rgba(255,255,255,0.10)" : "rgba(42,31,24,0.08)") : getScoreColor(mid)}
                strokeOpacity={unknown ? 1 : isDark ? 0.26 : 0.2}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${segDash} ${circumference}`}
                strokeDashoffset={0}
                transform={`rotate(${arcRotation + i * segAngle + segOffsetAngle}, ${size / 2}, ${size / 2})`}
              />
            ))
          ) : (
            /* İz (gri arka yay) */
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={isDark ? "rgba(255,255,255,0.08)" : "rgba(42,31,24,0.07)"}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={isPartial ? `${arcLen} ${gapLen}` : undefined}
              strokeDashoffset={0}
              transform={`rotate(${arcRotation}, ${size / 2}, ${size / 2})`}
            />
          )}

          {/* Hale: dolgunun arkasında aynı yay, daha geniş ve saydam (yalnız dial). */}
          {isDial && !unknown && (
            <AnimatedCircle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={mainColor}
              strokeOpacity={isDark ? 0.28 : 0.18}
              strokeWidth={strokeWidth + 10}
              strokeLinecap="round"
              animatedProps={glowProps}
              strokeDashoffset={0}
              transform={`rotate(${fillRotation}, ${size / 2}, ${size / 2})`}
            />
          )}

          {/* Dolgu */}
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            animatedProps={arcProps}
            strokeDashoffset={0}
            transform={`rotate(${fillRotation}, ${size / 2}, ${size / 2})`}
          />
        </Svg>

        {isDial && !unknown && (
          <Animated.View pointerEvents="none" style={[styles.knobLayer, { width: size, height: size }, knobStyle]}>
            <View
              style={[
                styles.knob,
                {
                  width: knobSize,
                  height: knobSize,
                  borderRadius: knobSize / 2,
                  left: size / 2 + radius - knobSize / 2,
                  top: size / 2 - knobSize / 2,
                  borderColor: mainColor,
                  shadowColor: mainColor,
                  backgroundColor: isDark ? "#1C1612" : "#FFFFFF",
                },
              ]}
            />
          </Animated.View>
        )}

        <View style={[styles.centerContent, isDial && { transform: [{ translateY: -Math.round(size * 0.035) }] }]}>
          {centerLabel ? (
            <Text
              variant="display"
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.1}
              style={[styles.centerLabel, { color: colors.secondary, fontSize: Math.round(size * 0.14), maxWidth: size - strokeWidth * 4 }]}
            >
              {centerLabel}
            </Text>
          ) : (
            <Text
              variant="display"
              maxFontSizeMultiplier={1.1}
              style={[styles.scoreNumber, { color: mainColor, fontSize: numberSize, lineHeight: Math.round(numberSize * 1.12) }]}
            >
              {unknown ? "?" : shown}
            </Text>
          )}
          {showOutOf && !unknown && (
            <Text style={[styles.outOf, isDial && styles.outOfDial, { color: colors.gray[400] }]} maxFontSizeMultiplier={1.1}>
              /100
            </Text>
          )}
          {isDial && !!caption && !unknown && (
            <View style={[styles.captionPill, { backgroundColor: mainColor + (isDark ? "33" : "1F") }]}>
              <Text style={[styles.captionText, { color: mainColor }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {caption}
              </Text>
            </View>
          )}
        </View>
      </View>

      {label ? (
        <Text upper style={[styles.label, { color: colors.gray[500] }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
          {label}
        </Text>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
  },
  ringOuter: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  svg: {
    position: "absolute",
  },
  centerContent: {
    alignItems: "center",
    justifyContent: "center",
  },
  scoreNumber: {
    letterSpacing: -0.5,
  },
  centerLabel: {
    letterSpacing: -0.2,
    textAlign: "center",
  },
  outOf: {
    fontSize: 11,
    fontWeight: "600",
    letterSpacing: 0.2,
    marginTop: -2,
  },
  outOfDial: {
    fontSize: 12,
    marginTop: 4,
  },
  knobLayer: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  knob: {
    position: "absolute",
    borderWidth: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 7,
    elevation: 4,
  },
  captionPill: {
    marginTop: 6,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
  },
  captionText: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  label: {
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 1,
    marginTop: 4,
    textAlign: "center",
  },
});
