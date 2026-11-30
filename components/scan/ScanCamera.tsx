// Uygulamanın tek kamera penceresi. Ana ekranın taraması (fotoğraf ve barkod) ve sonuç ekranındaki
// "besin tablosunu ekle" aynı pencereyi açar: logolu başlık, tutuşa göre dönen çerçeve, flaş, deklanşör, galeri.
// Çekilen kareyle ne yapılacağına çağıran ekran karar verir (onShot); pencere yalnız çeker.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Modal, Pressable, StyleSheet, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { CameraView } from "expo-camera";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Text } from "../ui/AppText";
import BrandLogo from "../brand/BrandLogo";
import CaptureFrame, { TurnSpin, type CaptureFrameLabels } from "./CaptureFrame";
import type { Frame, Turn } from "./captureGeometry";
import { SHOT_QUALITY } from "./cropShot";
import { useTheme } from "../../context/ThemeContext";
import { AppColors } from "../../constants/colors";
import * as haptics from "../../lib/haptics";

/** Deklanşör anı: ham fotoğraf, o andaki çerçeve ve telefonun tutuşu. Kırpma cropShot ile yapılır. */
export type CameraShot = {
  photo: { uri: string; width?: number; height?: number };
  frame: Frame | null;
  turn: Turn;
};

type Props = {
  visible: boolean;
  /** photo: çerçeveli fotoğraf çekimi. barcode: sabit çerçeve, barkod kendiliğinden okunur. */
  mode: "photo" | "barcode";
  /** Üst güvenli alan. Modal ayrı native pencereye taşındığı için içindeki SafeAreaView güvenilmez
   *  (aralıklı 0); değer ana ağaçta hesaplanıp buraya verilir, kapatma düğmesi çentiğin altında kalmaz. */
  topInset: number;
  /** Çağıran ekran kareyi işlerken deklanşör kilitlenir. */
  busy?: boolean;
  onClose: () => void;
  /** Fotoğraf çekildi. Dönen söz bitene kadar deklanşör yeniden çalışmaz. */
  onShot: (shot: CameraShot) => Promise<void> | void;
  /** Çekim ya da onShot hata verdi. */
  onShotError?: (error: unknown) => void;
  onGallery: () => void;
  /** Verilmezse kamera barkod aramaz (besin tablosunun yanındaki barkod çekimi bölmesin). */
  onBarcodeScanned?: (result: { type: string; data: string }) => void;
  /** Fotoğraf çerçevesinin yazıları. Verilmezse içindekiler listesi için olan varsayılanlar. */
  frameLabels?: CaptureFrameLabels;
};

export default function ScanCamera({ visible, mode, topInset, busy = false, onClose, onShot, onShotError, onGallery, onBarcodeScanned, frameLabels }: Props) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();

  const cameraRef = useRef<CameraView>(null);
  const [flashOn, setFlashOn] = useState(false);
  // Telefonun fiziksel tutuşu (CaptureFrame yerçekiminden okur). Arayüz dikey kilitli kalır,
  // çerçeve ve düğme simgeleri buna göre döner.
  const [camTurn, setCamTurn] = useState<Turn>(0);
  // Deklanşör anındaki çerçeve: fotoğraf buna göre kırpılır.
  const captureGeoRef = useRef<Frame | null>(null);
  // Deklanşöre iki kez basılmasını engelleyen senkron kilit (busy async güncellenir).
  const shootLockRef = useRef(false);
  const scanLineAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let scanLoop: Animated.CompositeAnimation | null = null;
    let pulseLoop: Animated.CompositeAnimation | null = null;

    if (visible) {
      scanLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(scanLineAnim, { toValue: 1, duration: 2000, useNativeDriver: true }),
          Animated.timing(scanLineAnim, { toValue: 0, duration: 2000, useNativeDriver: true }),
        ])
      );
      scanLoop.start();

      pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.1, duration: 1000, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 1000, useNativeDriver: true }),
        ])
      );
      pulseLoop.start();
    }

    return () => {
      scanLoop?.stop();
      pulseLoop?.stop();
      scanLineAnim.stopAnimation();
      pulseAnim.stopAnimation();
    };
  }, [visible]);

  // Kamera kapanınca tutuş sıfırlanır: bir sonraki açılışta eski yönden başlamaz.
  useEffect(() => {
    if (!visible) {
      setCamTurn(0);
      captureGeoRef.current = null;
      shootLockRef.current = false;
    }
  }, [visible]);

  const shoot = async () => {
    const cam = cameraRef.current;
    if (!cam || shootLockRef.current || busy) return;
    shootLockRef.current = true;

    const frame = captureGeoRef.current;
    const turn = camTurn;

    try {
      haptics.impactMedium();
      // skipProcessing KULLANILMAZ: Android'de yön düzeltmesi piksellere işlenmeden gelir ve
      // bildirilen en/boy ham sensör ölçüsü olur; kırpma o zaman yanlış yerden keser.
      const photo = await cam.takePictureAsync({ quality: SHOT_QUALITY, shutterSound: false });
      await onShot({ photo, frame, turn });
    } catch (e) {
      onShotError?.(e);
    } finally {
      shootLockRef.current = false;
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      supportedOrientations={["portrait"]}
      onRequestClose={onClose}
    >
      <View style={styles.cameraContainer}>
        {/* Kamera */}
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          ref={cameraRef}
          enableTorch={flashOn}
          // iOS: arayüz dikey kilitli olsa da fotoğraf telefonun fiziksel yönüne göre çekilir.
          // Eşiği (0.75 g) captureGeometry'deki turnFromGravity ile aynı; çerçeve ile fotoğraf ayrışmaz.
          responsiveOrientationWhenOrientationLocked
          onBarcodeScanned={onBarcodeScanned}
          barcodeScannerSettings={onBarcodeScanned ? {
            barcodeTypes: [
              "qr",
              "ean13", "ean8",
              "upc_e", "upc_a",
              "code39", "code128",
              "pdf417", "aztec", "datamatrix"
            ],
          } : undefined}
        />
        {/* Üst Gradient Overlay */}
        <LinearGradient
          pointerEvents="none"
          colors={["rgba(0,0,0,0.7)", "transparent"]}
          style={styles.topOverlay}
        />

        {/* Alt Gradient Overlay */}
        <LinearGradient
          pointerEvents="none"
          colors={["transparent", "rgba(0,0,0,0.8)"]}
          style={styles.bottomOverlay}
        />

        {/* Header. Simgeler yan tutuşta kullanıcıya döner, logo düz kalır. */}
        <View style={[styles.cameraHeaderNew, { paddingTop: topInset + 8 }]}>
          <TouchableOpacity
            style={styles.closeButtonNew}
            onPress={onClose}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <TurnSpin turn={camTurn}>
              <Ionicons name="close" size={24} color={colors.white} />
            </TurnSpin>
          </TouchableOpacity>
          <View style={styles.headerTitle}>
            <BrandLogo variant="compact" height={22} tone="dark" />
          </View>
          <View style={{ width: 40 }} />
        </View>

        {mode === "photo" ? (
          /* Fotoğraf: çerçeve telefonun fiziksel tutuşuna göre şekillenir, köşelerinden
             boyutlandırılır ve fotoğraf tam o alandan kırpılır. */
          <CaptureFrame
            live={!busy}
            topOffset={topInset + 52}
            bottomOffset={142}
            geoRef={captureGeoRef}
            onTurnChange={setCamTurn}
            labels={frameLabels}
          />
        ) : (
          /* Barkod: barkod her yönde okunduğu için sabit çerçeve yeterli. */
          <>
            <View
              pointerEvents="none"
              style={[
                styles.scanFrameContainer,
                {
                  width: width * 0.85,
                  height: 180,
                  marginLeft: -(width * 0.85) / 2,
                  marginTop: -90,
                },
              ]}
            >
              <View style={[styles.corner, styles.cornerTL]} />
              <View style={[styles.corner, styles.cornerTR]} />
              <View style={[styles.corner, styles.cornerBL]} />
              <View style={[styles.corner, styles.cornerBR]} />

              <Animated.View
                style={[
                  styles.scanLine,
                  {
                    transform: [
                      {
                        translateY: scanLineAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, 160],
                        }),
                      },
                    ],
                  },
                ]}
              />

              <View style={styles.centerIcon}>
                <Ionicons name="barcode-outline" size={32} color="rgba(255,255,255,0.3)" />
              </View>
            </View>

            <View pointerEvents="none" style={styles.guidanceContainer}>
              <Text style={styles.guidanceTitle}>{t("scan.barcodeFrameTitle")}</Text>
              <Text style={styles.guidanceSubtitle}>{t("scan.barcodeFrameHint")}</Text>
            </View>
          </>
        )}

        {/* Alt Kontroller (Modal İçi). Simgeler yan tutuşta kullanıcıya döner. */}
        <View style={styles.cameraControls}>
          {/* Flash Toggle */}
          <TouchableOpacity
            style={[styles.controlButton, flashOn && styles.controlButtonActive]}
            onPress={() => setFlashOn(!flashOn)}
          >
            <TurnSpin turn={camTurn}>
              <Ionicons
                name={flashOn ? "flash" : "flash-off-outline"}
                size={24}
                color={flashOn ? colors.primary : colors.white}
              />
            </TurnSpin>
          </TouchableOpacity>

          {/* Ana Çekim Butonu */}
          {mode === "photo" && (
            <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
              <Pressable style={styles.captureButtonNew} onPress={shoot}>
                {busy ? (
                  <ActivityIndicator size="large" color={colors.primary} />
                ) : (
                  <View style={styles.captureButtonInner}>
                    <TurnSpin turn={camTurn}>
                      <Ionicons name="scan" size={28} color={colors.white} />
                    </TurnSpin>
                  </View>
                )}
              </Pressable>
            </Animated.View>
          )}

          {/* Barkod Modunda Bilgilendirme Metni */}
          {mode === "barcode" && (
            <View style={{ alignItems: 'center', justifyContent: 'center', width: 80, height: 80 }}>
              <Text style={{ color: 'white', fontSize: 12, textAlign: 'center' }}>
                {t("scan.alignBarcode")}
              </Text>
            </View>
          )}

          {/* Galeri */}
          <TouchableOpacity
            style={styles.controlButton}
            onPress={onGallery}
          >
            <TurnSpin turn={camTurn}>
              <Ionicons name="images-outline" size={24} color={colors.white} />
            </TurnSpin>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const createStyles = (colors: AppColors) => StyleSheet.create({
  cameraContainer: {
    flex: 1,
    backgroundColor: "black",
  },
  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 150,
    zIndex: 1,
  },
  bottomOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 200,
    zIndex: 1,
  },
  cameraHeaderNew: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    zIndex: 20,
    elevation: 6,
  },
  closeButtonNew: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 21,
  },
  headerTitle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.4)",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  scanFrameContainer: {
    position: "absolute",
    top: "50%",
    left: "50%",
  },
  corner: {
    position: "absolute",
    width: 40,
    height: 40,
    borderColor: colors.primary,
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 16,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 16,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 16,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 16,
  },
  scanLine: {
    position: "absolute",
    left: 10,
    right: 10,
    height: 2,
    backgroundColor: colors.primary,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
  },
  centerIcon: {
    position: "absolute",
    top: "50%",
    left: "50%",
    marginLeft: -16,
    marginTop: -16,
  },
  guidanceContainer: {
    position: "absolute",
    bottom: 180,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 40,
  },
  guidanceTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 8,
  },
  guidanceSubtitle: {
    color: "rgba(255,255,255,0.7)",
    fontSize: 14,
    textAlign: "center",
    lineHeight: 20,
  },
  cameraControls: {
    position: "absolute",
    bottom: 50,
    left: 0,
    right: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 40,
    zIndex: 20,
    elevation: 6,
  },
  controlButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  captureButtonNew: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
  },
  captureButtonInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.3)",
    alignItems: "center",
    justifyContent: "center",
  },
  controlButtonActive: {
    backgroundColor: "rgba(255,255,255,0.3)",
  },
});
