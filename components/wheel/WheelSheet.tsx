// Lina çarkı sayfası: haftada 1 ücretsiz çevirme. Ödül SUNUCUDA seçilir (spinWheel); burada
// yalnız animasyon oynar ve sonuç gösterilir. Parayla ekstra çevirme YOKTUR ve eklenmez.
// "Ödüller ve olasılıklar" bölümü Play'in gamified loyalty koşulu gereği havuzu ve yüzdeleri açıklar.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, GestureResponderEvent, PanResponder, Pressable, Share, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import * as haptics from "../../lib/haptics";
import { cutPath, ellPts, wedgePts } from "./kolajLite";
import { Text } from "../ui/AppText";
import AppBottomSheet from "../ui/AppBottomSheet";
import PromoCodeSheet from "../ui/PromoCodeSheet";
import LinaFigure, { LinaPose } from "./LinaFigure";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { useWheel } from "../../context/WheelContext";
import { WheelPoolItem, WheelRewardResult, spinWheel } from "../../lib/wheel";
import { currentLanguage } from "../../lib/language";

interface WheelSheetProps {
  visible: boolean;
  onClose: () => void;
}

type Phase = "ready" | "spinning" | "result";

const WHEEL = 230;
const SEG_COLORS = ["#F2600C", "#F59E0B", "#10B981", "#8B5CF6", "#0EA5E9", "#EF4444"];
/** Fırlatma sayılacak en düşük açısal hız (derece/sn). */
const FLING_MIN = 170;
/** Çarkıfelek tırtıkları: ibre her tırtıkta tık diye atar. */
const PEG_STEP = 18;
const RIM = "#FBE8D7";
const RIM_DARK = "#E8CFB4";

/** Çarkın üstünde yay boyunca salınan tutamaç: "parmağınla çevir" ipucu.
    Nokta izi ile top AYNI yarıçapta ve AYNI açı aralığında durur; kutu çarkla eş boyutlu
    olduğundan tam üstüne oturur (eski sürümde tam genişliğe yayılıp sola kayıyordu). */
const HINT_R = WHEEL / 2 - 30;
const HINT_SWEEP = 26;
function HintArc({ color }: { color: string }) {
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }),
        withTiming(0, { duration: 900, easing: Easing.inOut(Easing.quad) }),
      ),
      -1,
      false,
    );
  }, [t]);
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-HINT_SWEEP + t.value * HINT_SWEEP * 2}deg` }],
    opacity: 0.8,
  }));
  const px = (deg: number, axis: "x" | "y") =>
    WHEEL / 2 + HINT_R * (axis === "x" ? Math.cos((deg * Math.PI) / 180) : Math.sin((deg * Math.PI) / 180));
  return (
    <View style={hintStyles.box} pointerEvents="none">
      <Svg width={WHEEL} height={WHEEL} viewBox={`0 0 ${WHEEL} ${WHEEL}`}>
        <Path
          d={`M ${px(-90 - HINT_SWEEP, "x")} ${px(-90 - HINT_SWEEP, "y")} A ${HINT_R} ${HINT_R} 0 0 1 ${px(-90 + HINT_SWEEP, "x")} ${px(-90 + HINT_SWEEP, "y")}`}
          stroke={color}
          strokeOpacity={0.3}
          strokeWidth={3}
          strokeLinecap="round"
          strokeDasharray="1 9"
          fill="none"
        />
      </Svg>
      <Animated.View style={[StyleSheet.absoluteFill, style]}>
        <View style={hintStyles.dotWrap}>
          <View style={[hintStyles.dot, { borderColor: color }]} />
        </View>
      </Animated.View>
    </View>
  );
}

const hintStyles = StyleSheet.create({
  box: { position: "absolute", width: WHEEL, height: WHEEL },
  dotWrap: { position: "absolute", top: WHEEL / 2 - HINT_R - 11, left: 0, right: 0, alignItems: "center" },
  dot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2.5,
    backgroundColor: "rgba(255,255,255,0.55)",
  },
});

export default function WheelSheet({ visible, onClose }: WheelSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { deviceId, isPremium } = useAuth();
  const { status, markSpun, refresh } = useWheel();
  const reduce = useReducedMotion();

  const [phase, setPhase] = useState<Phase>("ready");
  const [reward, setReward] = useState<WheelRewardResult | null>(null);
  const [pose, setPose] = useState<LinaPose>("mutlu");
  const [error, setError] = useState(false);
  const [showOdds, setShowOdds] = useState(false);
  const [showPromo, setShowPromo] = useState(false);
  const rotation = useSharedValue(0);
  /** 1 iken ibre tırtıklara çarpar ve her tıkta titreşim verilir. */
  const spinningFlag = useSharedValue(0);

  const pool = status?.pool || [];
  const canSpin = !!status?.canSpin && phase === "ready";

  // Dilim genişliği kökle yumuşatılmış oran: sıralama korunur (sık ödül geniş, nadir dar) ama
  // %70'lik dilim çarkı yutmaz, %4'lük dilim de okunur kalır. Gerçek yüzdeler yalnız alttaki
  // "Ödüller ve olasılıklar" bölümünde durur; çarkın üstüne yazılmaz (Ahmet 2026-12-01).
  const segs = useMemo(() => {
    const ws = pool.map((p) => Math.sqrt(Math.max(1, p.percent)));
    const total = ws.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    return pool.map((p, i) => {
      const sweep = (ws[i] / total) * 360;
      const out = { item: p, start: acc, sweep };
      acc += sweep;
      return out;
    });
  }, [pool]);

  // Lina hep canlı: bekleme ve hak-yok durumlarında ifade döngüsü; çark dönerken YUVARLANIR,
  // kazanınca ZIPLAR, boş çıkınca üzülür (hepsi film rig'inin kendi hareketleri).
  useEffect(() => {
    if (!visible || phase === "spinning") return;
    if (phase === "result") {
      setPose(reward?.type === "none" ? "uzgun" : "mutlu");
      return;
    }
    const cycle: LinaPose[] = canSpin ? ["mutlu", "merakli", "notr", "mutlu"] : ["notr", "kararli"];
    let i = 0;
    setPose(cycle[0]);
    if (reduce) return;
    const id = setInterval(() => {
      i = (i + 1) % cycle.length;
      setPose(cycle[i]);
    }, 1700);
    return () => clearInterval(id);
  }, [visible, phase, canSpin, reduce, reward?.type]);

  const linaPlay = phase === "spinning" ? "yuvarlan" : phase === "result" && reward && reward.type !== "none" ? "zipla" : null;

  const segLabel = (p: WheelPoolItem): string => {
    if (p.type === "scan_credits") return `+${p.credits || 1}`;
    if (p.type === "image_credits") return t("wheel.segImage", { credits: p.credits || 1 });
    if (p.type === "boost_week") return t("wheel.segBoost", { days: p.days || 7 });
    if (p.type === "none") return t("wheel.segNone");
    return t("wheel.segMonth");
  };

  const rewardText = (r: { type: string; credits?: number; scans?: number; days?: number }): string => {
    if (r.type === "scan_credits") return ((r.credits || 1) === 1 ? t("wheel.rewardScanOne") : t("wheel.rewardScan", { credits: r.credits }));
    if (r.type === "image_credits") return ((r.credits || 1) === 1 ? t("wheel.rewardImageOne") : t("wheel.rewardImage", { credits: r.credits }));
    if (r.type === "boost_week") return t("wheel.rewardBoost", { days: r.days || 7, scans: r.scans || 10 });
    if (r.type === "none") return t("wheel.rewardNone");
    return isPremium ? t("wheel.rewardGift") : t("wheel.rewardCoupon");
  };

  const finishSpin = useCallback((r: WheelRewardResult) => {
    setReward(r);
    setPhase("result");
  }, []);

  // Dönüş: parmakla çevirip bırakınca (oyun hissi) ya da düğmeyle. Ödülü SUNUCU seçer; animasyon
  // fırlatma hızına göre uzar ve hedef dilimin ortasında durur.
  const rotationRef = useRef(0);
  const setRotation = useCallback((v: number) => {
    rotationRef.current = v;
    rotation.value = v;
  }, [rotation]);

  const beginSpin = useCallback(async (speed: number) => {
    if (!deviceId) return;
    setError(false);
    setPhase("spinning");
    // Bırakır bırakmaz dönmeye başla: sunucu cevabı BEKLENMEZ. Eskiden cevap gelene kadar çark
    // donup sonra sıçrıyordu ("bi takılıyor sonra atlıyor", Ahmet). Serbest dönüş uzun tutulur,
    // cevap gelince o anki açıdan hedefe yeniden nişanlanır; geçiş hissedilmez.
    if (!reduce) {
      spinningFlag.value = 1;
      rotation.value = withTiming(rotationRef.current + 720 + speed * 1.2, { duration: 5200, easing: Easing.out(Easing.cubic) });
    }
    const res = await spinWheel(deviceId, isPremium);
    const atNow = reduce ? rotationRef.current : (rotation.value as number);
    if (!res.ok) {
      if (!reduce) {
        // Yumuşak fren: bulunduğu açıdan kısa yolda durur.
        const stop = atNow + 24;
        rotationRef.current = stop;
        rotation.value = withTiming(stop, { duration: 420, easing: Easing.out(Easing.quad) }, () => {
          spinningFlag.value = 0;
        });
      }
      setPhase("ready");
      if (res.reason === "already_spun") {
        markSpun();
        refresh();
      } else {
        setError(true);
      }
      return;
    }
    markSpun();
    const seg = segs.find((s) => s.item.id === res.reward.id) || segs[0];
    const mid = seg ? seg.start + seg.sweep / 2 : 0;
    const align = (360 - ((mid + atNow) % 360) + 360) % 360;
    const turns = 3 + Math.min(3, Math.floor(speed / 420));
    const target = atNow + align + 360 * turns;
    const duration = Math.max(2400, Math.min(4000, 4800 - speed));
    if (reduce) {
      setRotation(target % 360);
      finishSpin(res.reward);
    } else {
      rotationRef.current = target;
      // Çarkıfelek duruşu: hızlı tur + yavaşlarken tık tık, son anda bir sağa bir sola
      // sallanıp hedef dilimde oturur.
      rotation.value = withSequence(
        withTiming(target - 7, { duration, easing: Easing.out(Easing.cubic) }),
        withTiming(target + 3.2, { duration: 150, easing: Easing.inOut(Easing.quad) }),
        withTiming(target - 2.2, { duration: 130, easing: Easing.inOut(Easing.quad) }),
        withTiming(target, { duration: 110, easing: Easing.out(Easing.quad) }, (done) => {
          spinningFlag.value = 0;
          if (done) runOnJS(finishSpin)(res.reward);
        }),
      );
    }
  }, [deviceId, isPremium, segs, reduce, rotation, setRotation, markSpun, refresh, finishSpin, spinningFlag]);

  // Parmakla çevirme: dokunuş çark merkezine göre açı olarak izlenir, bırakınca hız fırlatmaya çevrilir.
  const canSpinRef = useRef(false);
  canSpinRef.current = canSpin;
  const beginSpinRef = useRef(beginSpin);
  beginSpinRef.current = beginSpin;
  const drag = useRef({ acc: 0, lastAngle: 0, lastTime: 0, vel: 0, startRot: 0, lastX: 0, lastY: 0 });
  const angleAt = (e: GestureResponderEvent) =>
    (Math.atan2(e.nativeEvent.locationY - WHEEL / 2, e.nativeEvent.locationX - WHEEL / 2) * 180) / Math.PI;
  const wheelPan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => canSpinRef.current,
      onMoveShouldSetPanResponder: () => canSpinRef.current,
      onPanResponderGrant: (e) => {
        const d = drag.current;
        d.acc = 0;
        d.lastAngle = angleAt(e);
        d.lastTime = Date.now();
        d.vel = 0;
        d.startRot = rotationRef.current;
        d.lastX = e.nativeEvent.locationX;
        d.lastY = e.nativeEvent.locationY;
      },
      onPanResponderMove: (e) => {
        const d = drag.current;
        const a = angleAt(e);
        let delta = a - d.lastAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        const now = Date.now();
        d.vel = (delta / Math.max(1, now - d.lastTime)) * 1000;
        d.lastAngle = a;
        d.lastTime = now;
        d.lastX = e.nativeEvent.locationX;
        d.lastY = e.nativeEvent.locationY;
        d.acc += delta;
        rotationRef.current = d.startRot + d.acc;
        rotation.value = rotationRef.current;
      },
      onPanResponderRelease: (_e, g) => {
        const d = drag.current;
        // İki hız kaynağı: kendi örneklememiz (yavaş sürüklemede sağlam) ve PanResponder'ın
        // bırakma hızı (ani fiskede move örneği az geldiğinde tek güvenilir ölçü; teğet bileşen
        // açısal hıza çevrilir). Ani fiske eskiden örnek azlığından "yavaş bırakış" sayılıyordu.
        const rx = d.lastX - WHEEL / 2;
        const ry = d.lastY - WHEEL / 2;
        const r2 = Math.max(400, rx * rx + ry * ry);
        const omega = (((rx * g.vy - ry * g.vx) * 1000) / r2) * (180 / Math.PI);
        const sampled = Date.now() - d.lastTime < 160 ? d.vel : 0;
        const speed = Math.max(Math.abs(sampled), Math.abs(omega));
        if (speed >= FLING_MIN) {
          beginSpinRef.current(Math.min(2400, speed));
        } else {
          // Yavaş bırakış: çark en yakın duruşuna yumuşakça oturur, hak harcanmaz.
          const settled = d.startRot;
          rotationRef.current = settled;
          rotation.value = withTiming(settled, { duration: 320, easing: Easing.out(Easing.quad) });
        }
      },
    }),
  ).current;

  const wheelStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));

  // İbre: tırtık geçerken geri tepip bırakılır (çarkıfelek tiki), dururken dik.
  const pointerStyle = useAnimatedStyle(() => {
    const phase = ((rotation.value % PEG_STEP) + PEG_STEP) % PEG_STEP;
    const kick = spinningFlag.value * -14 * Math.pow(Math.max(0, Math.sin((phase / PEG_STEP) * Math.PI)), 5);
    return { transform: [{ rotate: `${kick}deg` }] };
  });

  // Her tırtıkta kısa titreşim (yalnız dönüş sırasında; sıklık doğal olarak yavaşlamayla düşer).
  useAnimatedReaction(
    () => (spinningFlag.value ? Math.floor(rotation.value / PEG_STEP) : -1),
    (cur, prev) => {
      if (cur !== prev && cur >= 0 && prev !== null && prev >= 0) runOnJS(haptics.selection)();
    },
  );

  const handleClose = () => {
    if (phase === "spinning") return;
    setPhase("ready");
    setReward(null);
    setShowOdds(false);
    onClose();
  };

  const nextDate = status
    ? new Date(status.nextSpinAt).toLocaleDateString(i18n.language === "tr" ? "tr-TR" : i18n.language === "es" ? "es-ES" : "en-US", { day: "numeric", month: "long" })
    : "";

  const r = WHEEL / 2;

  return (
    <AppBottomSheet
      visible={visible}
      onClose={handleClose}
      dismissable={phase !== "spinning"}
      avoidKeyboard={false}
      contentStyle={styles.content}
      header={
        <View style={styles.header}>
          <Text variant="display" style={styles.title} numberOfLines={1}>{t("wheel.title")}</Text>
          <Pressable onPress={handleClose} hitSlop={12} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t("common.close", "Close")}>
            <Ionicons name="close" size={18} color={colors.gray[500]} />
          </Pressable>
        </View>
      }
    >
      <View style={styles.linaRow}>
        <LinaFigure
          size={86}
          pose={pose}
          play={linaPlay}
          loop={phase === "spinning"}
          animated={visible && phase !== "result"}
        />
        <Text style={styles.greeting}>
          {phase === "result"
            ? reward?.type === "none" ? t("wheel.emptyTitle") : t("wheel.youWon")
            : canSpin ? t("wheel.greeting") : t("wheel.noSpinTitle")}
        </Text>
      </View>

      {!status ? (
        <View style={styles.loadingWrap}><ActivityIndicator size="small" color={colors.primary} /></View>
      ) : phase === "result" && reward ? (
        <View style={styles.resultWrap}>
          <View style={[styles.rewardBox, reward.type === "none" && styles.rewardBoxNone]}>
            <MaterialCommunityIcons
              name={
                reward.type === "scan_credits" ? "barcode-scan"
                : reward.type === "image_credits" ? "image-plus"
                : reward.type === "boost_week" ? "rocket-launch-outline"
                : reward.type === "none" ? "emoticon-sad-outline"
                : "crown"
              }
              size={26}
              color={reward.type === "none" ? colors.gray[400] : colors.primary}
            />
            <Text style={styles.rewardText}>{rewardText(reward)}</Text>
          </View>
          {reward.type === "coupon" && reward.campaignId ? (
            <>
              <View style={styles.codeBox}><Text style={styles.codeText}>{reward.campaignId}</Text></View>
              <Text style={styles.note}>{isPremium ? t("wheel.giftNote") : t("wheel.couponNote")}</Text>
              {isPremium ? (
                <Pressable
                  style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
                  onPress={() => Share.share({ message: t("wheel.giftShareMessage", { code: reward.campaignId, link: `https://purescan-foods.web.app/c/${reward.campaignId}` }) })}
                >
                  <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
                    <Text style={styles.ctaText}>{t("wheel.shareGift")}</Text>
                  </LinearGradient>
                </Pressable>
              ) : (
                <Pressable style={({ pressed }) => [styles.cta, pressed && styles.pressed]} onPress={() => setShowPromo(true)}>
                  <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
                    <Text style={styles.ctaText}>{t("wheel.useCoupon")}</Text>
                  </LinearGradient>
                </Pressable>
              )}
            </>
          ) : null}
          <Pressable style={({ pressed }) => [styles.secondary, pressed && { opacity: 0.6 }]} onPress={handleClose}>
            <Text style={styles.secondaryText}>{t("wheel.done")}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <View style={styles.wheelWrap} {...wheelPan.panHandlers}>
            <Animated.View style={wheelStyle} pointerEvents="none">
              <Svg width={WHEEL} height={WHEEL} viewBox={`0 0 ${WHEEL} ${WHEEL}`}>
                {/* Kasa: kağıt kolaj kesimli halka (Lina sahneleriyle aynı dil). */}
                <Path d={cutPath("cark-kasa", ellPts(r, r, r - 1, r - 1, 110), 9, 1)} fill={isDark ? "#3A2B1F" : RIM} />
                {segs.map((s, i) => {
                  const mid = s.start + s.sweep / 2;
                  const rad = ((mid - 90) * Math.PI) / 180;
                  const lr = s.sweep > 90 ? 0.68 : 0.66;
                  const lx = r + (r - 14) * lr * Math.cos(rad);
                  const ly = r + (r - 14) * lr * Math.sin(rad);
                  const fs = s.sweep > 90 ? 17 : s.sweep > 50 ? 14 : 11;
                  return (
                    <G key={s.item.id}>
                      <Path
                        d={cutPath(`cark-dilim-${s.item.id}`, wedgePts(r, r, r - 12, s.start, s.sweep), 8, 0.9)}
                        fill={s.item.type === "none" ? (isDark ? "#55493F" : "#C9BFB5") : SEG_COLORS[i % SEG_COLORS.length]}
                      />
                      <SvgText
                        x={lx}
                        y={ly}
                        fontSize={fs}
                        fontWeight="800"
                        fill="#FFF"
                        textAnchor="middle"
                        transform={`rotate(${mid} ${lx} ${ly})`}
                      >
                        {segLabel(s.item)}
                      </SvgText>
                    </G>
                  );
                })}
                {/* Tırtıklar: ibre bunların üstünden tık tık geçer (PEG_STEP ile aynı aralık). */}
                {Array.from({ length: 360 / PEG_STEP }).map((_, i) => {
                  const a = ((i * PEG_STEP - 90) * Math.PI) / 180;
                  const px = r + (r - 6) * Math.cos(a);
                  const py = r + (r - 6) * Math.sin(a);
                  return <Path key={i} d={cutPath(`cark-pim-${i}`, ellPts(px, py, 3.4, 3.4, 10), 3, 0.5)} fill={isDark ? "#241A12" : RIM_DARK} />;
                })}
                {/* Göbek: kolaj beyaz daire. */}
                <Path d={cutPath("cark-gobek", ellPts(r, r, 27, 27, 36), 5, 0.8)} fill={isDark ? "#241A12" : "#FFF8EE"} />
              </Svg>
            </Animated.View>
            {/* İbre: tırtıkta geri tepip düşer (çarkıfelek). */}
            <Animated.View style={[styles.pointerWrap, pointerStyle]} pointerEvents="none">
              <View style={styles.pointer} />
            </Animated.View>
            <View style={styles.hub} pointerEvents="none">
              <MaterialCommunityIcons name="gift" size={22} color={colors.primary} />
            </View>
            {/* Sürükleme ipucu: çarkın üstünde yay boyunca gidip gelen tutamaç. */}
            {canSpin && phase === "ready" && !reduce && (
              <HintArc color={isDark ? "#FFF8EE" : "#2A1F18"} />
            )}
          </View>

          {error && <Text style={styles.errorText}>{t("wheel.err")}</Text>}

          {status.canSpin ? (
            <>
              {phase !== "spinning" && <Text style={styles.note}>{t("wheel.flingHint")}</Text>}
              <Pressable style={({ pressed }) => [styles.cta, pressed && styles.pressed]} onPress={() => beginSpin(700)} disabled={phase === "spinning"}>
                <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaInner}>
                  {phase === "spinning" ? <ActivityIndicator size="small" color="#FFF" /> : <Text style={styles.ctaText}>{t("wheel.spin")}</Text>}
                </LinearGradient>
              </Pressable>
            </>
          ) : (
            <Text style={styles.note}>{t("wheel.nextSpin", { date: nextDate })}</Text>
          )}

          <Pressable style={({ pressed }) => [styles.oddsToggle, pressed && { opacity: 0.6 }]} onPress={() => setShowOdds((v) => !v)}>
            <Text style={styles.oddsToggleText}>{t("wheel.oddsTitle")}</Text>
            <Ionicons name={showOdds ? "chevron-up" : "chevron-down"} size={14} color={colors.gray[500]} />
          </Pressable>
          {showOdds && (
            <View style={styles.oddsBox}>
              {pool.map((p) => (
                <View key={p.id} style={styles.oddsRow}>
                  {/* Boş dilim satırda kısa ve nötr yazılır; rewardText'in teselli cümlesi buraya girmez. */}
                  <Text style={styles.oddsLabel}>{p.type === "none" ? t("wheel.oddsNone") : rewardText(p)}</Text>
                  <Text style={styles.oddsPercent}>%{p.percent}</Text>
                </View>
              ))}
              <Text style={styles.oddsRules}>{t("wheel.rules")}</Text>
            </View>
          )}
        </>
      )}
      <PromoCodeSheet
        visible={showPromo}
        onClose={() => setShowPromo(false)}
        initialCode={reward?.campaignId || ""}
        onRedeemed={() => setShowPromo(false)}
      />
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    content: { paddingHorizontal: 18 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 18,
      marginBottom: 2,
    },
    title: { flex: 1, minWidth: 0, fontSize: 20, lineHeight: 25, color: colors.text },
    closeBtn: {
      width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center",
      backgroundColor: isDark ? colors.gray[200] : colors.gray[100],
    },
    linaRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 },
    greeting: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, fontWeight: "600", color: colors.text },
    loadingWrap: { paddingVertical: 36, alignItems: "center" },
    wheelWrap: { alignItems: "center", justifyContent: "center", marginVertical: 8 },
    pointerWrap: {
      position: "absolute", top: -3, zIndex: 2,
    },
    pointer: {
      width: 0, height: 0,
      borderLeftWidth: 10, borderRightWidth: 10, borderTopWidth: 17,
      borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: colors.text,
    },
    hub: { position: "absolute", alignItems: "center", justifyContent: "center" },
    cta: { borderRadius: Radii.control + 2, marginTop: 10 },
    ctaInner: {
      flexDirection: "row", alignItems: "center", justifyContent: "center",
      paddingVertical: 14, borderRadius: Radii.control + 2,
    },
    ctaText: { color: "#FFF", fontSize: 15, fontWeight: "700" },
    pressed: { opacity: 0.92, transform: [{ scale: 0.98 }] },
    note: { fontSize: 12, lineHeight: 17, color: colors.gray[400], textAlign: "center", marginTop: 10, paddingHorizontal: 6 },
    errorText: { fontSize: 12, fontWeight: "600", color: colors.error, textAlign: "center", marginTop: 8 },
    resultWrap: { alignItems: "stretch" },
    rewardBox: {
      flexDirection: "row", alignItems: "center", gap: 12,
      borderWidth: 1.5, borderColor: colors.primary,
      backgroundColor: isDark ? "rgba(255,139,61,0.12)" : "#FFF4EA",
      borderRadius: Radii.control, paddingHorizontal: 14, paddingVertical: 14,
    },
    rewardBoxNone: {
      borderColor: colors.gray[200],
      backgroundColor: isDark ? colors.gray[100] : colors.gray[50],
    },
    rewardText: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "700", color: colors.text },
    codeBox: {
      alignSelf: "center", marginTop: 12, paddingHorizontal: 20, paddingVertical: 10,
      borderRadius: 14, borderWidth: 2, borderStyle: "dashed", borderColor: colors.primary,
      backgroundColor: isDark ? colors.gray[100] : colors.gray[50],
    },
    codeText: { fontSize: 20, fontWeight: "800", letterSpacing: 2, color: colors.text },
    secondary: { alignItems: "center", paddingVertical: 10, marginTop: 4 },
    secondaryText: { fontSize: 13, fontWeight: "600", color: colors.gray[400] },
    oddsToggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingVertical: 10, marginTop: 2 },
    oddsToggleText: { fontSize: 12, fontWeight: "700", color: colors.gray[500] },
    oddsBox: {
      borderRadius: Radii.control, backgroundColor: isDark ? colors.gray[100] : colors.gray[50],
      paddingHorizontal: 14, paddingVertical: 10, gap: 6,
    },
    oddsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
    oddsLabel: { flex: 1, minWidth: 0, fontSize: 12.5, color: colors.text },
    oddsPercent: { fontSize: 12.5, fontWeight: "800", color: colors.primary },
    oddsRules: { fontSize: 11, lineHeight: 15, color: colors.gray[400], marginTop: 4 },
  });
