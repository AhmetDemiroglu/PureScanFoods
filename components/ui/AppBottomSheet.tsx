// Ortak alttan açılan sayfa (bottom sheet). Tüm sheet'lerin paylaştığı davranışı tek yerde toplar:
//  - Giriş/çıkış yay animasyonu (Springs.smooth), azaltılmış harekette yalnız solma.
//  - Tutamaç ve başlık bölgesinden sürükleyip kapatma (hız + mesafe eşiği); içerik kaydırması
//    sürüklemeyle KARIŞMAZ çünkü sürükleme yalnız tutamaç/başlık bölgesindedir.
//  - Klavye takibi: sayfa klavyeyle birlikte transformla kalkar (iOS'ta klavye süresiyle eş),
//    sayfanın altındaki uzatma katmanı klavyenin yuvarlak köşelerinin arkasını sayfa rengiyle
//    doldurur (köşelerde karanlık arka plan görünmez).
//  - Perde (backdrop) dokunuşu ve Android geri tuşu kapatır; dismissable=false ikisini de kilitler.
// Görünüm kararları çocuklara bırakılır: yatay dolguyu içerik kendi verir, başlık header prop'uyla gelir.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Keyboard,
  KeyboardEvent,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { Springs } from "../../constants/motion";
import { useTheme } from "../../context/ThemeContext";

interface AppBottomSheetProps {
  visible: boolean;
  /** Kapanış animasyonu bittikten sonra çağrılır (perde, sürükleme, geri tuşu ve programatik kapanışta). */
  onClose: () => void;
  children: React.ReactNode;
  /** Tutamacın hemen altında duran, sürüklenebilir başlık bölgesi. */
  header?: React.ReactNode;
  /** false: perde dokunuşu, sürükleme ve geri tuşu kapatmaz (işlem sürerken). */
  dismissable?: boolean;
  /** Klavye açılınca sayfanın yukarı kalkması. Girişi olmayan sayfada etkisi yoktur. */
  avoidKeyboard?: boolean;
  maxWidth?: number;
  /** İçerik sarmalayıcısına ek stil (yatay dolgu gibi). */
  contentStyle?: StyleProp<ViewStyle>;
}

const CLOSE_DISTANCE = 110;
const CLOSE_VELOCITY = 0.8;
/** Sayfanın altına uzanan dolgu: klavye yüksekliğinden büyük olmalı. */
const UNDERLAY_H = 900;

export default function AppBottomSheet({
  visible,
  onClose,
  children,
  header,
  dismissable = true,
  avoidKeyboard = true,
  maxWidth = 560,
  contentStyle,
}: AppBottomSheetProps) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const screenHeight = Dimensions.get("window").height;

  // visible kapanınca çıkış animasyonu için bir süre daha bağlı kalır.
  const [mounted, setMounted] = useState(visible);
  const panY = useRef(new Animated.Value(screenHeight)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const keyboard = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  // Props callback'leri animasyon tamamlanınca en güncel halleriyle çağrılsın.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissableRef = useRef(dismissable);
  dismissableRef.current = dismissable;

  const animateIn = useCallback(() => {
    closingRef.current = false;
    Animated.timing(backdrop, { toValue: 1, duration: 220, useNativeDriver: true }).start();
    if (reduceMotion) {
      panY.setValue(0);
      return;
    }
    panY.setValue(screenHeight);
    Animated.spring(panY, { toValue: 0, ...Springs.smooth, useNativeDriver: true }).start();
  }, [backdrop, panY, reduceMotion, screenHeight]);

  const animateOut = useCallback((after?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    Keyboard.dismiss();
    Animated.timing(backdrop, { toValue: 0, duration: 180, useNativeDriver: true }).start();
    Animated.timing(panY, { toValue: screenHeight, duration: reduceMotion ? 120 : 230, useNativeDriver: true }).start(() => {
      setMounted(false);
      after?.();
    });
  }, [backdrop, panY, reduceMotion, screenHeight]);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      animateIn();
    } else if (mounted) {
      // Dışarıdan kapatıldı (ör. işlem bitti): çıkış animasyonu oynar, onClose zaten çağrılmıştı.
      animateOut();
    }
    // mounted bilinçli dışarıda: yalnız visible değişimi tetikler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const requestClose = useCallback(() => {
    if (!dismissableRef.current) return;
    animateOut(() => onCloseRef.current());
  }, [animateOut]);

  // Klavye takibi iki platformda da transformla yapılır. Android'de RN Modal'ın penceresi
  // adjustResize'a uymuyor (emülatörde doğrulandı: sayfa klavyenin altında kalıyordu),
  // bu yüzden orada da keyboardDidShow ile elle kaldırılır.
  useEffect(() => {
    if (!avoidKeyboard || !mounted) return;
    const animateTo = (value: number, duration: number) =>
      Animated.timing(keyboard, { toValue: value, duration, useNativeDriver: true }).start();
    if (Platform.OS === "ios") {
      const sub = Keyboard.addListener("keyboardWillChangeFrame", (e: KeyboardEvent) => {
        const height = Math.max(0, Dimensions.get("window").height - e.endCoordinates.screenY);
        animateTo(height, e.duration || 250);
      });
      return () => sub.remove();
    }
    const show = Keyboard.addListener("keyboardDidShow", (e: KeyboardEvent) => animateTo(e.endCoordinates.height, 160));
    const hide = Keyboard.addListener("keyboardDidHide", () => animateTo(0, 160));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [avoidKeyboard, mounted, keyboard]);

  // Sürükleme yalnız tutamaç + başlık bölgesinde: içerik kaydırmasıyla çakışmaz.
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 5,
      onPanResponderMove: (_, g) => {
        if (!dismissableRef.current) return;
        // Yukarı çekişte küçük dirençli esneme, aşağı çekiş birebir izler.
        panY.setValue(g.dy > 0 ? g.dy : g.dy / 12);
      },
      onPanResponderRelease: (_, g) => {
        if (dismissableRef.current && (g.dy > CLOSE_DISTANCE || g.vy > CLOSE_VELOCITY)) {
          animateOut(() => onCloseRef.current());
        } else {
          Animated.spring(panY, { toValue: 0, ...Springs.snappy, useNativeDriver: true }).start();
        }
      },
    }),
  ).current;

  if (!mounted) return null;

  const lift = Animated.subtract(panY, keyboard);

  return (
    <Modal transparent visible animationType="none" onRequestClose={requestClose}>
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: backdrop }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} accessibilityRole="button" />
        </Animated.View>
        <Animated.View style={[styles.sheet, { maxWidth, transform: [{ translateY: lift }] }]}>
          {/* Klavyenin yuvarlak köşelerinin arkasını dolduran uzatma: sayfa kalkınca açılan boşluk hep sayfa renginde. */}
          <View pointerEvents="none" style={styles.underlay} />
          <View {...panResponder.panHandlers} style={styles.dragZone}>
            <View style={styles.grabber} />
            {header}
          </View>
          <View style={[{ paddingBottom: insets.bottom + 14 }, contentStyle]}>{children}</View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: "flex-end",
    },
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: colors.overlay,
    },
    sheet: {
      width: "100%",
      alignSelf: "center",
      backgroundColor: colors.card,
      borderTopLeftRadius: Radii.sheet,
      borderTopRightRadius: Radii.sheet,
      paddingTop: 8,
    },
    underlay: {
      position: "absolute",
      top: "100%",
      left: 0,
      right: 0,
      height: UNDERLAY_H,
      backgroundColor: colors.card,
    },
    dragZone: {
      paddingBottom: 2,
    },
    grabber: {
      alignSelf: "center",
      width: 40,
      height: 5,
      borderRadius: 2.5,
      backgroundColor: isDark ? "rgba(255,255,255,0.15)" : colors.gray[300],
      marginBottom: 8,
    },
  });
