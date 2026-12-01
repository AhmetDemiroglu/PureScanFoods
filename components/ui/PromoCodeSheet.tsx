// Kampanya kodu penceresi: alttan açılan küçük sayfa. Kod sunucuda doğrulanır (redeemCode fonksiyonu),
// ödül tipine göre üç yol: tarama kredisi sunucuda tanımlanır; iOS mağaza teklifi App Store'un kod
// kullanım sayfasına yönlendirir; Android teklifi uygulama içinde Google ödeme sayfasıyla alınır.
// Kod girmeyen kullanıcı için paywall değişmez; bu sayfa yalnız bağlantıdan açılır.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import AppBottomSheet from "./AppBottomSheet";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import { Text } from "./AppText";
import { AppColors } from "../../constants/colors";
import { FONT_SCALE_CAP, Radii } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { normalizeCampaignCode } from "../../lib/campaignCode";
import {
  CampaignErrorReason,
  CampaignPreview,
  campaignDescription,
  confirmCampaignCode,
  previewCampaignCode,
  redeemCampaignCode,
  setPendingStoreCode,
} from "../../lib/campaigns";
import { purchaseCampaignOffer, syncAfterStoreRedemption } from "../../lib/revenuecat";

interface PromoCodeSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Misafir için giriş akışı. Verilmezse yerleşik giriş penceresi açılır (PaywallModal deseni). */
  onAuthRequired?: () => void;
  /** Derin bağlantıdan gelen kod: açılışta kutu dolu gelir ve kontrol kendiliğinden başlar. */
  initialCode?: string;
  /** Premium açıldığında çağrılır: açan ekran paywall'ı da kapatabilir. */
  onRedeemed?: () => void;
}

type Step = "input" | "signin" | "checking" | "confirm" | "redeeming" | "waitingStore" | "successCredits" | "successPremium";

// AuthModal, PaywallModal'ı içe aktarıyor; döngü olmasın diye yalnız ilk açılışta yüklenir.
function LazyAuthModal(props: { visible: boolean; onClose: () => void }) {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AuthModal = require("../profile/AuthModal").default as React.ComponentType<{ visible: boolean; onClose: () => void }>;
  return <AuthModal {...props} />;
}

export default function PromoCodeSheet({ visible, onClose, onAuthRequired, initialCode, onRedeemed }: PromoCodeSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user, deviceId, isPremium, refreshPremiumStatus } = useAuth();
  const loggedIn = !!user && !user.isAnonymous;

  const [step, setStep] = useState<Step>("input");
  const [code, setCode] = useState("");
  const [campaign, setCampaign] = useState<CampaignPreview | null>(null);
  const [grantedCredits, setGrantedCredits] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  // App Store'dan dönüşte hangi kod bekleniyordu (kesinleştirme için).
  const pendingStoreCode = useRef<string | null>(null);
  const checkingStore = useRef(false);
  const storeUrl = useRef<string | null>(null);
  // Mağaza dönüşü denetimi: "checking" düğmede dönen işaret, "notYet" açıklama kutusu gösterir.
  // Eskiden denetim sessizdi: premium açılmamışsa düğme hiçbir şey yapmıyor gibi görünüyordu.
  const [storeCheck, setStoreCheck] = useState<"idle" | "checking" | "notYet">("idle");

  useEffect(() => {
    // Sıfırlama AÇILIŞTA yapılır: kapanış animasyonu sırasında içerik değişip titremesin.
    if (visible) {
      setStep("input");
      setCampaign(null);
      setErrorKey(null);
      setShowAuth(false);
      pendingStoreCode.current = null;
      storeUrl.current = null;
      setStoreCheck("idle");
      setCode(initialCode || "");
    }
  }, [visible, initialCode]);

  const errorOf = (reason: CampaignErrorReason): string => {
    switch (reason) {
      case "expired": return "promo.err_expired";
      case "cap_reached": return "promo.err_capReached";
      case "already_used": return "promo.err_alreadyUsed";
      case "already_premium": return "promo.err_alreadyPremium";
      case "too_many_attempts": return "promo.err_tooMany";
      case "network": return "promo.err_network";
      case "not_signed_in": return "promo.signInRequired";
      default: return "promo.err_invalid";
    }
  };

  const runPreview = useCallback(async (rawCode: string) => {
    const normalized = normalizeCampaignCode(rawCode);
    if (!normalized) {
      setErrorKey("promo.err_invalid");
      setStep("input");
      return;
    }
    if (!loggedIn) {
      setStep("signin");
      setErrorKey(null);
      return;
    }
    setStep("checking");
    setErrorKey(null);
    const res = await previewCampaignCode(normalized, deviceId || "", isPremium);
    if (res.ok) {
      setCampaign(res.campaign);
      setStep("confirm");
    } else {
      setErrorKey(errorOf(res.reason));
      setStep(res.reason === "not_signed_in" ? "signin" : "input");
    }
  }, [loggedIn, deviceId, isPremium]);

  // Giriş tamamlanınca bekleyen kodla kontrol kendiliğinden tekrarlanır (kod state'te durur).
  useEffect(() => {
    if (visible && step === "signin" && loggedIn) {
      setShowAuth(false);
      runPreview(code);
    }
  }, [visible, step, loggedIn, code, runPreview]);

  // Derin bağlantıdan gelen kod: pencere açılır açılmaz kontrol başlar.
  useEffect(() => {
    if (visible && initialCode && step === "input" && !errorKey) {
      runPreview(initialCode);
    }
    // Yalnız açılışta çalışsın: runPreview bağımlılığı bilinçli dışarıda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialCode]);

  // App Store'dan dönüş: mağaza işlemleri eşitlenir, premium açıldıysa kesinleştirilir.
  const checkStoreReturn = useCallback(async () => {
    if (checkingStore.current || !pendingStoreCode.current) return;
    checkingStore.current = true;
    setStoreCheck("checking");
    try {
      const premium = await syncAfterStoreRedemption();
      if (premium) {
        await confirmCampaignCode(pendingStoreCode.current, deviceId || "");
        pendingStoreCode.current = null;
        setPendingStoreCode(null);
        await refreshPremiumStatus();
        setStoreCheck("idle");
        setStep("successPremium");
        onRedeemed?.();
      } else {
        setStoreCheck("notYet");
      }
    } catch {
      setStoreCheck("notYet");
    } finally {
      checkingStore.current = false;
    }
  }, [deviceId, refreshPremiumStatus, onRedeemed]);

  useEffect(() => {
    if (step !== "waitingStore") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") checkStoreReturn();
    });
    return () => sub.remove();
  }, [step, checkStoreReturn]);

  const handleRedeem = useCallback(async () => {
    const normalized = normalizeCampaignCode(code);
    if (!normalized || !campaign) return;
    setStep("redeeming");
    setErrorKey(null);
    const res = await redeemCampaignCode(normalized, deviceId || "", isPremium);
    if (!res.ok) {
      setErrorKey(errorOf(res.reason));
      setStep("input");
      return;
    }
    if (res.kind === "credits") {
      // Bakiye users/{uid} dinleyicisiyle kendiliğinden gelir; burada yalnız sonuç gösterilir.
      setGrantedCredits(res.credits);
      setStep("successCredits");
      return;
    }
    if (res.kind === "ios_store") {
      pendingStoreCode.current = normalized;
      storeUrl.current = res.redeemUrl;
      // Kalıcı kayıt: pencere ya da uygulama kapansa da premium açıldığında kesinleştirilir.
      setPendingStoreCode(normalized);
      setStoreCheck("idle");
      setStep("waitingStore");
      try {
        await Linking.openURL(res.redeemUrl);
      } catch {
        setErrorKey("promo.err_network");
        setStep("confirm");
      }
      return;
    }
    // Android: Google ödeme sayfası uygulama içinde açılır.
    const purchase = await purchaseCampaignOffer(res.offer.productId, res.offer.basePlanId, res.offer.offerId);
    if (purchase.success) {
      await confirmCampaignCode(normalized, deviceId || "");
      await refreshPremiumStatus();
      setStep("successPremium");
      onRedeemed?.();
    } else if (purchase.cancelled) {
      setStep("confirm");
    } else {
      setErrorKey("promo.err_generic");
      setStep("confirm");
    }
  }, [code, campaign, deviceId, isPremium, refreshPremiumStatus, onRedeemed]);

  const handleSignIn = useCallback(() => {
    if (onAuthRequired) onAuthRequired();
    else setShowAuth(true);
  }, [onAuthRequired]);

  const busy = step === "checking" || step === "redeeming";

  return (
    <AppBottomSheet
      visible={visible}
      onClose={onClose}
      dismissable={!busy}
      contentStyle={styles.content}
      header={
        <View style={styles.header}>
          <View style={styles.headerIcon}>
            <MaterialCommunityIcons name="ticket-percent-outline" size={20} color={colors.primary} />
          </View>
          <Text variant="display" style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {t("promo.title")}
          </Text>
          <Pressable onPress={busy ? undefined : onClose} hitSlop={12} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t("common.close", "Close")}>
            <Ionicons name="close" size={18} color={colors.gray[500]} />
          </Pressable>
        </View>
      }
    >
      <>
          {(step === "input" || step === "signin" || step === "checking") && (
            <>
              <View style={styles.inputRow}>
                <TextInput
                  maxFontSizeMultiplier={FONT_SCALE_CAP}
                  style={styles.input}
                  value={code}
                  onChangeText={(v) => { setCode(v); setErrorKey(null); }}
                  placeholder={t("promo.inputPlaceholder")}
                  placeholderTextColor={colors.gray[300]}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  autoComplete="off"
                  editable={step !== "checking"}
                  returnKeyType="done"
                  onSubmitEditing={() => runPreview(code)}
                  accessibilityLabel={t("promo.title")}
                />
              </View>

              {errorKey && (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={15} color={colors.error} />
                  <Text style={styles.errorText}>{t(errorKey)}</Text>
                </View>
              )}

              {step === "signin" ? (
                <>
                  <Text style={styles.note}>{t("promo.signInRequired")}</Text>
                  <Pressable style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaPressed]} onPress={handleSignIn}>
                    <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaGradient}>
                      <Text style={styles.ctaText}>{t("promo.signInCta")}</Text>
                    </LinearGradient>
                  </Pressable>
                </>
              ) : (
                <Pressable
                  style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaPressed, !code.trim() && styles.ctaDisabled]}
                  onPress={() => runPreview(code)}
                  disabled={step === "checking" || !code.trim()}
                >
                  <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaGradient}>
                    {step === "checking" ? (
                      <ActivityIndicator size="small" color="#FFF" />
                    ) : (
                      <Text style={styles.ctaText}>{t("promo.submit")}</Text>
                    )}
                  </LinearGradient>
                </Pressable>
              )}
            </>
          )}

          {(step === "confirm" || step === "redeeming") && campaign && (
            <>
              <View style={styles.rewardBox}>
                <MaterialCommunityIcons
                  name={campaign.type === "scan_credits" ? "barcode-scan" : "crown"}
                  size={22}
                  color={colors.primary}
                />
                <View style={styles.rewardTextWrap}>
                  <Text style={styles.rewardTitle}>
                    {campaign.type === "scan_credits"
                      ? t("promo.rewardCredits", { credits: campaign.credits || 0 })
                      : t("promo.rewardPremium")}
                  </Text>
                  {!!campaignDescription(campaign, i18n.language) && (
                    <Text style={styles.rewardDesc}>{campaignDescription(campaign, i18n.language)}</Text>
                  )}
                </View>
              </View>

              {errorKey && (
                <View style={styles.errorBox}>
                  <Ionicons name="alert-circle" size={15} color={colors.error} />
                  <Text style={styles.errorText}>{t(errorKey)}</Text>
                </View>
              )}

              {campaign.autoRenews && <Text style={styles.note}>{t("promo.autoRenewNote")}</Text>}

              <Pressable
                style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaPressed]}
                onPress={handleRedeem}
                disabled={step === "redeeming"}
              >
                <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaGradient}>
                  {step === "redeeming" ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.ctaText}>
                      {campaign.type === "store_offer" && Platform.OS === "ios" ? t("promo.openStore") : t("promo.useCode")}
                    </Text>
                  )}
                </LinearGradient>
              </Pressable>
            </>
          )}

          {step === "waitingStore" && (
            <>
              <View style={styles.waitingBox}>
                <View style={styles.waitingIcon}>
                  <Ionicons name="bag-check-outline" size={22} color={colors.primary} />
                </View>
                <Text style={styles.waitingText}>{t("promo.waitingStore")}</Text>
              </View>

              {storeCheck === "notYet" && (
                <View style={styles.infoBox}>
                  <Ionicons name="time-outline" size={16} color={colors.textMuted} />
                  <Text style={styles.infoText}>{t("promo.notYet")}</Text>
                </View>
              )}

              <Pressable
                style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaPressed]}
                onPress={checkStoreReturn}
                disabled={storeCheck === "checking"}
              >
                <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaGradient}>
                  {storeCheck === "checking" ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.ctaText}>{t("promo.retryCheck")}</Text>
                  )}
                </LinearGradient>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.linkButton, pressed && { opacity: 0.6 }]}
                onPress={() => { if (storeUrl.current) Linking.openURL(storeUrl.current).catch(() => {}); }}
                accessibilityRole="link"
              >
                <Text style={styles.linkText}>{t("promo.reopenStore")}</Text>
              </Pressable>
            </>
          )}

          {(step === "successCredits" || step === "successPremium") && (
            <>
              <View style={styles.successIconWrap}>
                <LinearGradient colors={["#10B981", "#059669"]} style={styles.successIcon}>
                  <Ionicons name="checkmark" size={32} color="#FFF" />
                </LinearGradient>
              </View>
              <Text style={styles.successText}>
                {step === "successCredits"
                  ? t("promo.successCredits", { credits: grantedCredits })
                  : t("promo.successPremium")}
              </Text>
              <Pressable style={({ pressed }) => [styles.ctaButton, pressed && styles.ctaPressed]} onPress={onClose}>
                <LinearGradient colors={[colors.primary, colors.primaryDeep]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.ctaGradient}>
                  <Text style={styles.ctaText}>{t("promo.done")}</Text>
                </LinearGradient>
              </Pressable>
            </>
          )}
      </>
      {showAuth ? <LazyAuthModal visible onClose={() => setShowAuth(false)} /> : null}
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
  content: {
    paddingHorizontal: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 18,
    marginBottom: 12,
  },
  headerIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "rgba(242,96,12,0.10)",
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 20,
    lineHeight: 25,
    color: colors.text,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? colors.gray[200] : colors.gray[100],
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: colors.gray[200],
    borderRadius: Radii.control,
    backgroundColor: isDark ? colors.gray[100] : colors.gray[50],
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 13 : 6,
    marginBottom: 10,
  },
  input: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: colors.text,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: isDark ? "rgba(248,113,113,0.14)" : "#FEF2F2",
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 10,
  },
  errorText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: "600",
    color: colors.error,
  },
  note: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.gray[400],
    textAlign: "center",
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  rewardBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 1.5,
    borderColor: colors.primary,
    backgroundColor: isDark ? "rgba(255,139,61,0.12)" : "#FFF4EA",
    borderRadius: Radii.control,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  rewardTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  rewardTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
  },
  rewardDesc: {
    fontSize: 12,
    lineHeight: 16,
    color: colors.textMuted,
    marginTop: 2,
  },
  /* Dikey ve ortalı: yatay dizilimde uzun metin dönen işareti pencerenin dışına itiyordu. */
  waitingBox: {
    alignItems: "center",
    gap: 10,
    paddingTop: 4,
    paddingBottom: 12,
  },
  waitingIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "rgba(242,96,12,0.10)",
  },
  waitingText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
    color: colors.text,
    textAlign: "center",
    paddingHorizontal: 8,
  },
  infoBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: isDark ? colors.gray[100] : colors.gray[50],
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    marginBottom: 12,
  },
  infoText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textMuted,
  },
  linkButton: {
    alignItems: "center",
    paddingVertical: 12,
  },
  linkText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.gray[400],
  },
  successIconWrap: {
    alignItems: "center",
    marginBottom: 10,
  },
  successIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  successText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.text,
    textAlign: "center",
    marginBottom: 12,
    paddingHorizontal: 8,
  },
  ctaButton: {
    borderRadius: Radii.control + 2,
    marginBottom: 2,
  },
  ctaPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.98 }],
  },
  ctaDisabled: {
    opacity: 0.5,
  },
  ctaGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: Radii.control + 2,
    gap: 8,
  },
  ctaText: {
    color: "#FFF",
    fontSize: 15,
    fontWeight: "700",
    flexShrink: 1,
  },
});
