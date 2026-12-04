import React, { useState, useRef, useEffect, useMemo } from "react";
import { View, StyleSheet, ScrollView, TouchableOpacity, Dimensions, Modal, Pressable, PanResponder, Animated, GestureResponderEvent, Linking, NativeSyntheticEvent, NativeScrollEvent, Alert, Share, ActivityIndicator } from "react-native";
import { StatusBar } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import GlassSurface from "../components/ui/GlassSurface";
import BrandLogo from "../components/brand/BrandLogo";
import { EDGE_SAFE_INSET } from "../constants/design";
import { Image } from "expo-image";
import { Text } from "../components/ui/AppText";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { AppColors } from "../constants/colors";
import { Ionicons } from "@expo/vector-icons";
import { getDietDefinition } from "../lib/diets";
import { getAllergenDefinition, AllergenType } from "../lib/allergens";
import ScoreHero from "../components/product/ScoreHero";
import * as ImagePicker from "expo-image-picker";
import { useIsFocused } from "@react-navigation/native";
import { useTour, useTourScroll, useTourTarget } from "../components/tour/TourContext";
import { RESULT_TOUR } from "../components/tour/tours";
import { TempStore } from "../lib/tempStore";
import DetailCards from "../components/product/DetailCards";
import { enrichAdditives } from "../lib/additiveEnrichment";
import { getScoreColor, formatScore } from "../lib/scoreLevel";
import { useGuru } from "../context/GuruContext";
import ComparePickerSheet from "../components/product/ComparePickerSheet";
import { useTheme } from "../context/ThemeContext";
import { useUser } from "../context/UserContext";
import { buildDecision, factsOf, legacyFields, applyNutritionTable, ENGINE_VERSION, type Decision, type FamilyMemberRef, type MemberReport, type ProductFacts, type RuleResult } from "../lib/engine";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { saveScanResultToDB, updateScanAnalysis } from "../lib/firestore";
import { askPushPermission, getMarketingConsent, shouldAskAfterScan } from "../lib/push";
import { reportError, syncInstall } from "../lib/telemetry";
import { withPickerRetry } from "../lib/pickerRetry";
import { readNutritionTable, type TablePhoto } from "../lib/nutritionTableReader";
import { useCameraPermissions } from "expo-camera";
import ScanCamera, { type CameraShot } from "../components/scan/ScanCamera";
import { cropShot, type Shot } from "../components/scan/cropShot";
import { registerScanUpdate } from "../lib/scanHistory";
import { createShareLink } from "../lib/share";
import { uploadImage } from "../lib/storageHelper";
import { useAuth } from "../context/AuthContext";
import { consumeBonusScanCredit, consumeBoostScan, incrementScanCount } from "../lib/firestore";
import { useLocalSearchParams } from "expo-router";
import { NutriScoreGraphic } from "../components/ui/NutriScoreAssets";
import { getLifeStageDefinition, LifeStageType } from "../lib/lifestages";
import { showInterstitialAd, isInterstitialReady, loadInterstitialAd } from "../lib/admob";
import ReviewPromptModal from "../components/ui/ReviewPromptModal";
import { recordSuccessfulScan, shouldShowSoftPrompt, markSoftPromptShown, markRated, markSnoozed, markDismissedForever, requestNativeReview } from "../lib/reviewManager";
import ConsumptionReveal from "../components/product/ConsumptionReveal";
import PaywallModal from "../components/ui/PaywallModal";
import * as haptics from "../lib/haptics";
import FeedbackModal from "../components/feedback/FeedbackModal";
import { sendFeedback, type FeedbackReason } from "../lib/feedback";

const IMAGE_HEIGHT = 280;
/** Alttaki sabit eylem çubuğunun yüksekliği (Guru'ya Sor, Karşılaştır, Tekrar Çek). */
const ACTION_BAR_H = 64;

// Negatif review akışında geri bildirim için (settings.tsx ile aynı kanal)
const SUPPORT_EMAIL = "info@septimuslab.com";

const VERDICT_COLOR: Record<RuleResult["verdict"], string> = {
    violated: "#EF4444",
    caution: "#F59E0B",
    unknown: "#64748B",
    satisfied: "#10B981",
};

/** Ana profilin ve aile üyelerinin girdisi: karar her çizimde güncel profille yeniden üretilir (önbellek yok). */
const memberRefs = (familyMembers: any[], profilesData: Record<string, any>): FamilyMemberRef[] =>
    familyMembers.map((m) => ({ id: m.id, name: m.name, profile: profilesData[m.id] }));

// Sadeleştirilmiş badge config - sadece kritik olanlar
const getBadgeConfig = (colors: AppColors, isDark: boolean): Record<string, {
    icon: keyof typeof Ionicons.glyphMap;
    color: string;
    bg: string;
    labelKey: string;
}> => ({
    EU_BANNED: { icon: "close-circle", color: "#DC2626", bg: isDark ? "rgba(220,38,38,0.18)" : "#FEF2F2", labelKey: "results.badges.eu_banned" },
    FDA_WARN: { icon: "warning", color: "#D97706", bg: isDark ? "rgba(217,119,6,0.18)" : "#FFFBEB", labelKey: "results.badges.fda_warn" },
    HAZARDOUS_ADDITIVE: { icon: "skull", color: "#7C3AED", bg: isDark ? "rgba(124,58,237,0.18)" : "#F3E8FF", labelKey: "results.badges.fda_warn" },
    CONTAINS_ALLERGENS: { icon: "alert-circle", color: "#DC2626", bg: isDark ? "rgba(220,38,38,0.18)" : "#FEF2F2", labelKey: "results.badges.contains_allergens" },
    HIGH_SUGAR: { icon: "flame", color: "#DC2626", bg: isDark ? "rgba(220,38,38,0.18)" : "#FEF2F2", labelKey: "results.badges.high_sugar" },
    HIGH_SODIUM: { icon: "water", color: "#EA580C", bg: isDark ? "rgba(234,88,12,0.18)" : "#FFF7ED", labelKey: "results.badges.high_sodium" },
    HIGH_FAT: { icon: "fast-food", color: "#EA580C", bg: isDark ? "rgba(234,88,12,0.18)" : "#FFF7ED", labelKey: "results.badges.high_fat" },
    NO_ADDITIVES: { icon: "leaf", color: "#16A34A", bg: isDark ? "rgba(22,163,74,0.18)" : "#F0FDF4", labelKey: "results.badges.no_additives" },
    HIGH_PROTEIN: { icon: "barbell", color: "#2563EB", bg: isDark ? "rgba(37,99,235,0.18)" : "#EFF6FF", labelKey: "results.badges.high_protein" },
    SUGAR_FREE: { icon: "heart", color: "#0891B2", bg: isDark ? "rgba(8,145,178,0.18)" : "#ECFEFF", labelKey: "results.badges.sugar_free" },
    WHOLE_GRAIN: { icon: "nutrition", color: "#16A34A", bg: isDark ? "rgba(22,163,74,0.18)" : "#F0FDF4", labelKey: "results.badges.whole_grain" },
    HIGH_FIBER: { icon: "leaf", color: "#16A34A", bg: isDark ? "rgba(22,163,74,0.18)" : "#F0FDF4", labelKey: "results.badges.high_fiber" },
    LOW_FAT: { icon: "heart", color: "#0891B2", bg: isDark ? "rgba(8,145,178,0.18)" : "#ECFEFF", labelKey: "results.badges.low_fat" },
    LOW_SODIUM: { icon: "heart", color: "#0891B2", bg: isDark ? "rgba(8,145,178,0.18)" : "#ECFEFF", labelKey: "results.badges.low_sodium" },
    ORGANIC: { icon: "sparkles", color: "#16A34A", bg: isDark ? "rgba(22,163,74,0.18)" : "#F0FDF4", labelKey: "results.badges.organic" },
    VEGAN: { icon: "leaf", color: "#16A34A", bg: isDark ? "rgba(22,163,74,0.18)" : "#F0FDF4", labelKey: "results.badges.vegan" },
    VEGETARIAN: { icon: "nutrition", color: "#22C55E", bg: isDark ? "rgba(34,197,94,0.18)" : "#F0FDF4", labelKey: "results.badges.vegetarian" },
    GLUTEN_FREE: { icon: "checkmark-circle", color: "#0891B2", bg: isDark ? "rgba(8,145,178,0.18)" : "#ECFEFF", labelKey: "results.badges.gluten_free" },
    LACTOSE_FREE: { icon: "checkmark-circle", color: "#0891B2", bg: isDark ? "rgba(8,145,178,0.18)" : "#ECFEFF", labelKey: "results.badges.lactose_free" },
    DEFAULT: { icon: "information-circle", color: colors.gray[600], bg: colors.gray[100], labelKey: "results.badges.general" }
});

export default function ProductResultScreen() {
    const { t, i18n } = useTranslation();
    const { colors, isDark } = useTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const badgeConfig = useMemo(() => getBadgeConfig(colors, isDark), [colors, isDark]);
    const isTr = i18n.language === "tr";
    const isEs = i18n.language?.startsWith("es");

    const router = useRouter();
    const { familyMembers, profilesData } = useUser();
    const { setActiveProduct } = useGuru();
    const [showComparePicker, setShowComparePicker] = useState(false);
    const { user, deviceId, userProfile, isPremium, usageStats } = useAuth();
    const [showNutriInfo, setShowNutriInfo] = useState(false);
    const [showFeedback, setShowFeedback] = useState(false);
    // Sonradan eklenen besin tablosu: aynı sonuç güncellenir, yeni tarama sayılmaz.
    const [tableBusy, setTableBusy] = useState(false);
    const [tableMessage, setTableMessage] = useState<{ text: string; ok: boolean } | null>(null);
    const [tableRev, setTableRev] = useState(0);
    const [showTableCam, setShowTableCam] = useState(false);
    const [cameraPermission, requestCameraPermission] = useCameraPermissions();
    const tableAttemptsRef = useRef(0);
    const pendingTableSaveRef = useRef<Parameters<typeof updateScanAnalysis>[2] | null>(null);
    const [focusSection, setFocusSection] = useState<{ key: string; n: number } | undefined>(undefined);
    const detailYRef = useRef(0);

    const insets = useSafeAreaInsets();
    const params = useLocalSearchParams();
    const isHistoryView = params.viewMode === 'history';
    // Paylaşılan sonuç (bağlantıyla açıldı): yalnız görüntüleme. Kaydedilmez, tarama hakkı düşmez, kişisel uyum
    // ve aile bölümü gösterilmez.
    const isShared = params.viewMode === 'shared';
    const isReadOnly = isHistoryView || isShared;

    // Sonuç ekran açılırken BİR KEZ okunur. TempStore tek bir paylaşılan alandır: bu ekran yığında dururken
    // geçmişten ya da paylaşım bağlantısından başka bir sonuç açılırsa alan değişir. Her çizimde yeniden okunsaydı
    // alttaki ekran geri dönüldüğünde o yabancı sonucu kendi taraması gibi kaydeder ve tarama hakkı düşerdi.
    const [tempResult] = useState(() => TempStore.getResult());
    const data = tempResult?.data;
    const imageUri = tempResult?.image || undefined;
    const source = tempResult?.meta?.source as "camera" | "barcode" | "text" | "shared" | undefined;
    // Paylaşım bağlantısı: bir kez üretilir, aynı sonuç için yeniden kullanılır. Paylaşılan sonuçta gelen bağlantıdır.
    const [shareBusy, setShareBusy] = useState(false);
    const shareUrlRef = useRef<string | null>(tempResult?.meta?.shareUrl || null);
    const isBarcodeSource = source === "barcode";

    const [currentData, setCurrentData] = useState<any>(data);
    const [isAdLoading, setIsAdLoading] = useState(true);
    const [savedScanId, setSavedScanId] = useState<string | null>(null);
    const [showResultPaywall, setShowResultPaywall] = useState(false);

    // --- Review (yorum) prompt state ---
    const [showReviewPrompt, setShowReviewPrompt] = useState(false);
    const [reviewDecided, setReviewDecided] = useState(false);
    const reviewWantsRef = useRef(false);
    const reviewProcessedRef = useRef(false);
    const reviewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const [selectedMemberReport, setSelectedMemberReport] = useState<{ member: any, report: MemberReport } | null>(null);
    const [showDetailModal, setShowDetailModal] = useState(false);

    // Kullanım turu: ilk sonuçta puan, özet, aile, ayrıntı ve Guru vurgulanır.
    const isFocused = useIsFocused();
    const tourScroll = useTourScroll("result");
    const scoreTarget = useTourTarget("result.score");
    const summaryTarget = useTourTarget("result.summary");
    const consumptionTarget = useTourTarget("result.consumption");
    const detailsTarget = useTourTarget("result.details");
    const familyTarget = useTourTarget("result.family");
    const actionsTarget = useTourTarget("result.actions");
    // Durum çubuğu: fotoğrafın üstünde açık renk; beyaz sayfa üste gelince (açık temada) koyu.
    const [sheetAtTop, setSheetAtTop] = useState(false);
    const onResultScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        tourScroll.onScroll(e);
        const atTop = e.nativeEvent.contentOffset.y > IMAGE_HEIGHT - 60;
        if (atTop !== sheetAtTop) setSheetAtTop(atTop);
    };
    // Yorum isteme penceresi turun üstüne binmesin: karar verilene ve (gösterilecekse) pencere kapanana kadar tur bekler.
    const [reviewSeen, setReviewSeen] = useState(false);
    useEffect(() => {
        if (showReviewPrompt) setReviewSeen(true);
    }, [showReviewPrompt]);
    const reviewBlocking = !reviewDecided || (reviewWantsRef.current && (!reviewSeen || showReviewPrompt));
    useTour("result", RESULT_TOUR, {
        ready: !isShared && isFocused && !(isAdLoading && !isPremium) && !reviewBlocking && !showResultPaywall && !showComparePicker && !showDetailModal && !showNutriInfo && !showFeedback,
        delay: 900,
    });

    const screenHeight = Dimensions.get('window').height;
    // Alt sayfaların kayma değerleri. Her sayfanın kendi değeri var ve JS sürücüsüyle canlanır:
    // native sürücüde kapanış animasyonu değeri ekranın altında bırakıyordu; ikinci açılışta sıfırlama
    // native tarafa geçmiyor, karartma gelip sayfa ekran dışında kalıyordu (ekran kilitleniyordu).
    // Açılışta değer, sayfa çizilmeden ÖNCE sıfırlanır.
    const panY = useRef(new Animated.Value(0)).current;
    const nutriY = useRef(new Animated.Value(0)).current;

    const closeWithAnimation = () => {
        Animated.timing(panY, {
            toValue: screenHeight,
            duration: 240,
            useNativeDriver: false,
        }).start(() => setShowDetailModal(false));
    };

    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gestureState) => gestureState.dy > 5,
            onPanResponderMove: (_, gestureState) => {
                if (gestureState.dy > 0) panY.setValue(gestureState.dy);
            },
            onPanResponderRelease: (_, gestureState) => {
                if (gestureState.dy > 100 || gestureState.vy > 0.6) {
                    closeWithAnimation();
                } else {
                    Animated.spring(panY, {
                        toValue: 0,
                        bounciness: 4,
                        useNativeDriver: false,
                    }).start();
                }
            },
        })
    ).current;

    const openNutriInfo = () => {
        nutriY.stopAnimation();
        nutriY.setValue(0);
        setShowNutriInfo(true);
    };

    const closeNutriWithAnimation = () => {
        Animated.timing(nutriY, {
            toValue: screenHeight,
            duration: 240,
            useNativeDriver: false,
        }).start(() => setShowNutriInfo(false));
    };

    const nutriPanResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gestureState) => gestureState.dy > 5,
            onPanResponderMove: (_, gestureState) => {
                if (gestureState.dy > 0) nutriY.setValue(gestureState.dy);
            },
            onPanResponderRelease: (_, gestureState) => {
                if (gestureState.dy > 100 || gestureState.vy > 0.6) {
                    closeNutriWithAnimation();
                } else {
                    Animated.spring(nutriY, {
                        toValue: 0,
                        bounciness: 4,
                        useNativeDriver: false,
                    }).start();
                }
            },
        })
    ).current;

    if (!data || !currentData) {
        return (
            <View style={styles.errorContainer}>
                <Ionicons name="alert-circle-outline" size={48} color={colors.gray[400]} />
                <Text style={styles.errorText}>{t("results.errorLoad")}</Text>
                <TouchableOpacity style={styles.backButtonSimple} onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}>
                    <Text style={styles.backButtonText}>{t("common.back")}</Text>
                </TouchableOpacity>
            </View>
        );
    }

    // Değer anı: başarılı tarama sayılır + eligibility kontrol edilir (mount'ta bir kez,
    // premium-agnostik). Eligible ise bu taramada interstitial ATLANIR, prompt planlanır.
    useEffect(() => {
        if (isReadOnly) {
            setReviewDecided(true);
            return;
        }
        if (reviewProcessedRef.current) return;
        reviewProcessedRef.current = true;

        (async () => {
            let wants = false;
            try {
                await recordSuccessfulScan();
                wants = await shouldShowSoftPrompt();
            } catch {}
            reviewWantsRef.current = wants;
            if (wants) {
                await markSoftPromptShown().catch(() => {});
                reviewTimerRef.current = setTimeout(() => setShowReviewPrompt(true), 1500);
            }
            setReviewDecided(true);
        })();

        return () => {
            if (reviewTimerRef.current) clearTimeout(reviewTimerRef.current);
        };
    }, [isReadOnly]);

    // Interstitial reklam: review kararı verildikten sonra çalışır. Review-uygun taramada
    // (reviewWantsRef) reklam gösterilmez — reklam + prompt üst üste binmesin.
    useEffect(() => {
        if (isReadOnly) {
            setIsAdLoading(false);
            return;
        }
        if (!reviewDecided) return;
        if (reviewWantsRef.current) {
            setIsAdLoading(false);
            return;
        }
        const handleAd = async () => {
            // Çark boost'u (1 hafta reklamsız) aktifken de reklam gösterilmez.
            if (isPremium || usageStats.adFreeBoost) {
                setIsAdLoading(false);
                return;
            }
            if (!isInterstitialReady()) {
                try {
                    await loadInterstitialAd();
                } catch (e) {
                    setIsAdLoading(false);
                    return;
                }
            }
            await showInterstitialAd();
            setIsAdLoading(false);
        };
        handleAd();
    }, [isPremium, reviewDecided, isReadOnly]);

    useEffect(() => {
        if (params.viewMode === 'history' || params.viewMode === 'shared') return;
        if (!user || !data) return;
        if (TempStore.getSaveState() !== 'idle') return;
        TempStore.markSaving();
        // Hak düşme kararı async kayıt başlamadan alınır. Sıra: önce süresi dolacak olan
        // (çark boost'u), sonra haftalık hak, en son kalıcı bonus kredi.
        const weeklyFull = !isPremium && usageStats.scanCount >= usageStats.scanLimit;
        const useBoost = weeklyFull && (usageStats.boostScans ?? 0) > 0;
        const useBonusCredit = weeklyFull && !useBoost && (usageStats.bonusScanCredits ?? 0) > 0;
        const boostLeft = usageStats.boostScans ?? 0;
        const saveScan = async () => {
            try {
                if (useBoost) await consumeBoostScan(user.uid, boostLeft - 1);
                else if (useBonusCredit) await consumeBonusScanCredit(user.uid);
                else await incrementScanCount(user.uid, deviceId);
                let imageUrl = null;
                if (imageUri) {
                    try {
                        const filename = `scans/${user.uid}/${Date.now()}.jpg`;
                        imageUrl = await uploadImage(imageUri, filename);
                    } catch (imgError) {
                        console.error("Image upload failed:", imgError);
                    }
                }
                // Kayıt anındaki karar eski alanlara yazılır (eski uygulama sürümleri bunları okur).
                // Yeni sürüm geçmişi açarken facts'ten ve güncel profilden kararı yeniden üretir.
                const saveFacts = factsOf(data);
                const saveDecision = buildDecision(saveFacts, memberRefs(familyMembers, profilesData), t);
                const legacy = legacyFields(saveFacts, saveDecision);
                const newScanId = await saveScanResultToDB(user.uid, {
                    productName: data.product?.product_name || data.product?.name || t("results.unknownProduct"),
                    brand: data.product?.brands || data.product?.brand || t("results.unknownBrand"),
                    imageUrl: imageUrl,
                    score: saveDecision.product.score,
                    verdict: saveDecision.owner && saveDecision.owner.status !== "none" ? saveDecision.owner.title : "",
                    badges: legacy.badges,
                    miniData: JSON.stringify({
                        product: data.product,
                        details: data.details,
                        ...legacy,
                        composition: data.composition,
                        facts: saveFacts,
                        engineVersion: ENGINE_VERSION,
                    })
                });
                if (newScanId) setSavedScanId(newScanId);
                TempStore.markSaved();
                // Misafir kullanıcıya bildirim izni ikinci taramadan sonra sorulur (ilk sonuçta tanıtım turu var).
                // Giriş yapmış kullanıcıya girişten sonra sorulur (context/AuthContext.tsx).
                if (user.isAnonymous && (await shouldAskAfterScan())) {
                    setTimeout(async () => {
                        const state = await askPushPermission();
                        await syncInstall({ deviceId, premium: isPremium, pushToken: state.token, pushOff: state.denied, marketing: await getMarketingConsent() });
                    }, 2500);
                }
            } catch (error) {
                console.error("CRITICAL SCAN ERROR:", error);
                void reportError("scan", error, { screen: "product-result", detail: { method: "save" } });
            }
        };
        saveScan();
    }, [user, data, params.viewMode]);

    // Tablo eklenince güncel sonuç aynı tarama belgesine yazılır. İlk kayıt henüz bitmediyse kimlik gelince yazılır.
    useEffect(() => {
        const scanId = savedScanId || (data as any)?.scanId;
        const pending = pendingTableSaveRef.current;
        if (!user || !scanId || !pending) return;
        pendingTableSaveRef.current = null;
        registerScanUpdate(scanId, pending);
        updateScanAnalysis(user.uid, scanId, pending);
    }, [savedScanId, tableRev, user]);

    const MAX_TABLE_ATTEMPTS = 5;
    // Tablo fotoğrafını okur ve AYNI sonuca işler. `fullFrame`: çerçeve tabloyu kesmişse denenecek tam kare.
    const readTable = async (photo: TablePhoto, fullFrame?: () => Promise<TablePhoto | null>) => {
        if (!data || tableBusy) return;
        setTableBusy(true);
        setTableMessage(null);
        try {
            // Tablo daha önce okunduysa yeni fotoğraf onun yerine geçer (lib/engine applyNutritionTable).
            const replacing = Object.values(factsOf(data).nutrition.per100).some((x) => x?.source === "label");
            tableAttemptsRef.current += 1;
            let applied = applyNutritionTable(factsOf(data), await readNutritionTable(photo));
            if (!applied.ok && applied.reason === "unreadable" && fullFrame && tableAttemptsRef.current < MAX_TABLE_ATTEMPTS) {
                const full = await fullFrame();
                if (full) {
                    tableAttemptsRef.current += 1;
                    applied = applyNutritionTable(factsOf(data), await readNutritionTable(full));
                }
            }
            if (!applied.ok) {
                haptics.warning();
                // Okunamayan fotoğraf sonucu değiştirmez: önceki tablo varsa yerinde kalır.
                setTableMessage({ text: t(`results.hero.table_${applied.reason}`) + (replacing ? " " + t("results.hero.table_kept") : ""), ok: false });
                return;
            }
            const nextDecision = buildDecision(applied.facts, memberRefs(familyMembers, profilesData), t);
            const legacy = legacyFields(applied.facts, nextDecision);
            // Ekran, tüketim görseli ve asistan aynı veriyi okur: sonuç nesnesi yerinde güncellenir.
            // Eski alanlar (besin değerleri, şeker, rozetler) da tarama anındaki gibi yeniden doldurulur.
            Object.assign(data, legacy, { facts: applied.facts, engineVersion: ENGINE_VERSION });
            pendingTableSaveRef.current = {
                score: nextDecision.product.score,
                verdict: nextDecision.owner && nextDecision.owner.status !== "none" ? nextDecision.owner.title : "",
                badges: legacy.badges,
                miniData: JSON.stringify({
                    product: data.product,
                    details: data.details,
                    ...legacy,
                    composition: data.composition,
                    facts: applied.facts,
                    engineVersion: ENGINE_VERSION,
                }),
            };
            haptics.success();
            shareUrlRef.current = null; // sonuç değişti, eski bağlantı eski puanı gösterir
            // Tabloda olmayan değer varsa adı kadranın altındaki notta yazar; bu mesaj yalnız işlemin sonucunu söyler.
            // Zorunlu bir değerin tahmini de yoksa puan çıkmaz: "puan güncellendi" denmez.
            if (nextDecision.product.score == null) setTableMessage({ text: t("results.hero.table_no_score"), ok: false });
            else setTableMessage({ text: t(replacing ? "results.hero.table_replaced" : "results.hero.table_added"), ok: true });
            setTableRev((r) => r + 1);
        } catch (e) {
            console.error("Nutrition table read failed:", e);
            setTableMessage({ text: t("results.hero.table_error"), ok: false });
        } finally {
            setTableBusy(false);
        }
    };
    // Kamera penceresi tabloyu çekti: kare çerçeveye kırpılır, pencere kapanır, okuma sonuç ekranında sürer.
    const handleTableShot = async ({ photo, frame, turn }: CameraShot) => {
        setShowTableCam(false);
        let framed: Shot | null = null;
        try {
            framed = await cropShot(photo, frame, turn);
        } catch (err) {
            console.warn("Çerçeveye kırpma başarısız, tam kare kullanılıyor:", err);
        }
        if (!framed) framed = await cropShot(photo, null, turn);
        if (!framed) throw new Error("Fotoğraf hazırlanamadı");
        await readTable(framed, frame ? () => cropShot(photo, null, turn) : undefined);
    };
    const tableShotFailed = (e: unknown) => {
        console.error("Table shot failed:", e);
        setShowTableCam(false);
        setTableMessage({ text: t("results.hero.table_error"), ok: false });
    };
    // Galeri: kamera penceresindeki galeri düğmesi ve kamera izni yokken doğrudan açılan yol.
    const pickTableFromGallery = async () => {
        if (tableBusy) return;
        try {
            const picked = await withPickerRetry(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 }));
            const asset = picked.canceled ? null : picked.assets?.[0];
            if (!asset?.uri) return;
            setShowTableCam(false);
            await readTable({ uri: asset.uri, width: asset.width, height: asset.height });
        } catch (e) {
            console.error("Table gallery pick failed:", e);
            setTableMessage({ text: t("results.hero.table_error"), ok: false });
        }
    };
    // "Besin tablosunu ekle / değiştir": ana ekranın kamerası açılır (çerçeve, flaş, galeri aynı pencerede).
    const handleAddTable = async () => {
        if (tableBusy) return;
        haptics.selection();
        const perm = cameraPermission?.granted ? cameraPermission : await requestCameraPermission();
        if (perm.granted) {
            setTableMessage(null);
            setShowTableCam(true);
            return;
        }
        // Kamera izni yok: kullanıcı yolda kalmasın diye galeri açılır.
        setTableMessage({ text: t("results.hero.camera_denied"), ok: false });
        pickTableFromGallery();
    };
    // Kadranın altındaki bölüm çubukları "Puan nasıl hesaplandı" kartını açar ve oraya kaydırır.
    const openBreakdown = () => {
        haptics.selection();
        setFocusSection((p) => ({ key: "score", n: (p?.n ?? 0) + 1 }));
        tourScroll.ref.current?.scrollTo({ y: Math.max(0, detailYRef.current - insets.top - 12), animated: true });
    };

    const handleRescan = () => {
        TempStore.clear();
        router.replace({ pathname: "/", params: { autoStart: "true" } });
    };

    // --- Review prompt handler'ları ---
    const handleReviewRate = async () => {
        setShowReviewPrompt(false);
        await markRated().catch(() => {});
        // Modal fade'i bittikten sonra native prompt'u tetikle (çakışmasın).
        setTimeout(() => { requestNativeReview(); }, 400);
    };

    const handleReviewFeedback = async () => {
        setShowReviewPrompt(false);
        await markSnoozed().catch(() => {});
        const subject = encodeURIComponent(t("settings.support_subject"));
        setTimeout(() => {
            Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${subject}`).catch(() => {});
        }, 350);
    };

    const handleReviewSnooze = async () => {
        setShowReviewPrompt(false);
        await markSnoozed().catch(() => {});
    };

    const handleReviewNever = async () => {
        setShowReviewPrompt(false);
        await markDismissedForever().catch(() => {});
    };

    const renderDietScoreCard = () => {
        // Kart aynı kuralın çıktısını gösterir: ayrı hesap yapmaz (eskiden üçüncü bir motordu).
        const SUPPORTED_DIETS = ['KETO', 'LOW_CARB', 'ATKINS', 'DUKAN'];
        const mainUserDiet = profilesData['main_user']?.diet;
        if (!mainUserDiet || !SUPPORTED_DIETS.includes(mainUserDiet)) return null;
        // Takviyede karbonhidrat hesabı gösterilmez: kural zaten "?" der, 100 g değeri dozu anlatmaz.
        if (decision.product.kind === "supplement") return null;
        const dietRule = decision.owner?.rules.find((r) => r.ruleId === `diet:${mainUserDiet}`);
        if (!dietRule) return null;

        const per = facts.nutrition.per100;
        const carbs = per.carbs && per.carbs.source !== "estimate" ? per.carbs.value : null;
        const fiber = per.fiber && per.fiber.source !== "estimate" ? per.fiber.value : null;
        const isMathAvailable = carbs != null;
        const netCarb = isMathAvailable ? Math.max(0, carbs! - (fiber ?? 0)) : 0;
        const accentColor = VERDICT_COLOR[dietRule.verdict];
        const isSafe = dietRule.verdict === "satisfied";
        const unit = facts.nutrition.basis === "per100ml" ? "ml" : "g";
        const label = userDietLabel(mainUserDiet);

        return (
            <View style={styles.dietCard}>
                <View style={[styles.dietAccent, { backgroundColor: accentColor }]} />
                <View style={styles.dietContent}>
                    <View style={styles.dietHeader}>
                        <Ionicons name={isSafe ? "leaf" : dietRule.verdict === "unknown" ? "help-circle" : "flame"} size={18} color={accentColor} />
                        <Text style={[styles.dietTitle, { color: colors.text }]}>{label}</Text>
                        <View style={[styles.statusChip, { backgroundColor: accentColor + '18' }]}>
                            <Text style={[styles.statusChipText, { color: accentColor }]}>
                                {t(`engine.chip.${dietRule.verdict}`)}
                            </Text>
                        </View>
                    </View>

                    {!isMathAvailable && (
                        <View style={styles.dietMissing}>
                            <Ionicons name="eye-off-outline" size={13} color={isDark ? '#FBBF24' : '#B45309'} />
                            <Text style={[styles.dietMissingText, { color: isDark ? '#FBBF24' : '#B45309' }]}>{t("results.nutrition_data_missing")}</Text>
                        </View>
                    )}

                    {isMathAvailable && (
                        <View style={styles.macroRow}>
                            <View style={styles.macroItem}>
                                <Text style={styles.macroValue}>{carbs}g</Text>
                                <Text upper style={styles.macroLabel}>{t("results.diet_card.carb")}</Text>
                            </View>
                            <Text style={styles.macroOp}>−</Text>
                            <View style={styles.macroItem}>
                                <Text style={styles.macroValue}>{fiber != null ? `${fiber}g` : "?"}</Text>
                                <Text upper style={styles.macroLabel}>{t("results.diet_card.fiber")}</Text>
                            </View>
                            <Text style={styles.macroOp}>=</Text>
                            <View style={[styles.macroItemResult, { backgroundColor: accentColor + '12' }]}>
                                <Text style={[styles.macroResultValue, { color: accentColor }]}>
                                    {netCarb.toFixed(1)}g
                                </Text>
                                <Text upper style={[styles.macroLabel, { color: accentColor }]}>{t("results.diet_card.net")}</Text>
                            </View>
                        </View>
                    )}
                    {isMathAvailable && (
                        <Text style={styles.dietEstimate}>{t("engine.note.per_100", { unit })}</Text>
                    )}
                    <Text style={styles.dietReason}>{dietRule.message}</Text>
                </View>
            </View>
        );
    };

    const product = data.product || {};
    // TEK KARAR: puan, durum, metin, rozet, renk, aile özeti ve asistan özeti aynı bulgulardan.
    const facts: ProductFacts = factsOf(data);
    const decision: Decision = buildDecision(facts, isShared ? [] : memberRefs(familyMembers, profilesData), t);
    const userDietLabel = (diet: string) => (diet === 'KETO' ? t("results.diet_card.keto_title") : t("results.diet_card.lowcarb_title"));
    // AI katkılarını yerel DB ile zenginleştir (kaçan E-kodlarını ham metinden yakala).
    const langKey: 'tr' | 'en' | 'es' = isTr ? 'tr' : isEs ? 'es' : 'en';
    const enrichedAdditives = enrichAdditives(
        data.details?.additives || [],
        data.details?.ingredients_full_text || "",
        langKey
    );
    const badges = decision.badges.slice(0, 6);
    const criticalBadges = decision.badges.filter((b: string) =>
        ['EU_BANNED', 'FDA_WARN', 'CONTAINS_ALLERGENS'].includes(b)
    );

    const memberById = new Map(familyMembers.map((m) => [m.id, m]));
    const familyAnalysis = decision.members.map((x) => ({ member: (memberById.get(x.member.id) || x.member) as any, report: x.report }));
    const ownerReport = decision.owner;
    const mainHasProfile = !!ownerReport && ownerReport.status !== "none";
    const productScore = decision.product.score;
    // Takviye edici gıda: halkada sayı yerine "Takviye" (lib/engine/supplement.ts).
    const isSupplement = decision.product.kind === "supplement";
    // Deneme sınırı: okunamayan tabloyu sınırsız kez göndermek yapay zeka maliyeti üretir.
    const canAddTable = !isShared && !isSupplement && tableAttemptsRef.current < MAX_TABLE_ATTEMPTS;
    // Eski yöntemle kayıtlı taramada doğrulanmış bulgu yoktur, paylaşılmaz.
    const canShare = facts.method !== "legacy";
    const displayScore = ownerReport?.score ?? null;
    const displayVerdict = ownerReport?.title || t("results.analysis.status.uncertain");
    const displaySummary = ownerReport?.summary || "";
    const scoreColor = mainHasProfile ? (displayScore != null ? getScoreColor(displayScore) : (ownerReport?.color || colors.gray[500])) : colors.gray[500];

    // Kadranın altındaki not satırı: kayıt ve kaynak notları. "Tahmini" bilgisi kadranın kendi bölümünde durur.
    const QUALITY_NOTE_KEYS = ["off_stale", "off_other_country", "nutrition_serving_unknown", "nutrition_inconsistent"];
    const resultNotes: string[] = [];
    if (decision.product.confidence === "legacy" || decision.quality.includes("legacy")) resultNotes.push(t("engine.note.legacy"));
    for (const q of decision.quality) if (QUALITY_NOTE_KEYS.includes(q)) resultNotes.push(t(`engine.note.${q}`));

    // Nutri-Score: ölçülmüş besin değeriyle kodun hesapladığı sınıf (2023 algoritması). Tahminle gösterilmez.
    // Eski kayıtta yalnız saklı OFF notu vardır.
    const nutriGrade: string | null = decision.product.confidence === "measured" && decision.product.nutriscore
        ? decision.product.nutriscore.grade.toLowerCase()
        : (facts.method === "legacy" ? facts.offNutriscore : null);

    // Detay kartları: artı/eksi ve içerik risk etiketleri de aynı karardan.
    const cardData = {
        ...data,
        details: {
            ...(data.details || {}),
            nutritional_highlights: decision.highlights,
            ingredients: (data.details?.ingredients || []).map((ing: any, i: number) => ({ ...ing, riskLevel: decision.ingredientRisk[i] ?? "Safe" })),
        },
    };

    const handleMemberPress = (item: { member: any, report: MemberReport }) => {
        panY.stopAnimation();
        panY.setValue(0);
        setSelectedMemberReport(item);
        setShowDetailModal(true);
    };
    // Pencere açıkken üyeler arası geçiş (başlıktaki oklar): pencere kapanıp açılmaz, içerik değişir.
    const selectedIndex = selectedMemberReport
        ? familyAnalysis.findIndex((f) => f.member.id === selectedMemberReport.member.id && f.member.name === selectedMemberReport.member.name)
        : -1;
    const stepMember = (dir: -1 | 1) => {
        if (familyAnalysis.length < 2 || selectedIndex < 0) return;
        const next = (selectedIndex + dir + familyAnalysis.length) % familyAnalysis.length;
        haptics.selection();
        setSelectedMemberReport(familyAnalysis[next]);
    };

    // Paylaş: yalnız ürünün kendisi gider. Karar profilsiz yeniden kurulur, böylece kişisel uyum ve aile bilgisi
    // paylaşılan veriye hiçbir yoldan giremez (lib/sharePayload.ts beyaz listesi ayrıca korur).
    const handleShare = async () => {
        if (shareBusy) return;
        haptics.selection();
        const name = product.name || t("results.unknownProduct");
        let url = shareUrlRef.current;
        if (!url) {
            setShareBusy(true);
            const pub = buildDecision(facts, [], t);
            const res = await createShareLink({
                data, facts, product: pub.product, highlights: pub.highlights,
                lang: i18n.language || "en", name, brand: product.brand || "",
            });
            setShareBusy(false);
            if (!res.ok) {
                Alert.alert(t("results.share.error_title"), t(res.reason === "limit" ? "results.share.limit" : "results.share.error"));
                return;
            }
            url = res.url;
            shareUrlRef.current = url;
        }
        const line = productScore != null
            ? t("results.share.message", { name, score: productScore })
            : t("results.share.message_plain", { name });
        try {
            await Share.share({ message: `${line}\n${url}` });
        } catch {}
    };
    const goBack = () => (router.canGoBack() ? router.back() : router.replace("/"));

    const handleAskGuru = () => {
        const ingredientNames = (data.details?.ingredients || [])
            .map((i: any) => i.display_name || i.name).filter(Boolean);
        // Asistan da aynı doğrulanmış bulguları alır: ürün puanı, her üyenin kararı ve gerekçesi, veri notları.
        const summary = [
            decision.assistantSummary,
            decision.highlights.cons.length ? `Concerns: ${decision.highlights.cons.join("; ")}` : "",
            decision.highlights.pros.length ? `Positives: ${decision.highlights.pros.join("; ")}` : "",
        ].filter(Boolean).join("\n");
        setActiveProduct({
            id: `scan_${Date.now()}`,
            name: product.name || t("results.unknownProduct"),
            brand: product.brand || t("results.unknownBrand"),
            score: productScore,
            supplement: isSupplement,
            verdict: mainHasProfile ? displayVerdict : "",
            ingredients: ingredientNames,
            imageUrl: imageUri,
            analysisSummary: summary,
            additives: enrichedAdditives.map(a => ({ code: a.code, name: a.name, risk: a.risk })),
        });
        router.push("/(tabs)/guru");
    };

    if (isAdLoading && !isPremium) {
        return <View style={{ flex: 1, backgroundColor: colors.surface }} />;
    }

    return (
        <View style={styles.container}>
            <StatusBar style={sheetAtTop && !isDark ? "dark" : "light"} />
            <ScrollView
                {...tourScroll}
                onScroll={onResultScroll}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: ACTION_BAR_H + Math.max(insets.bottom, 12) + 28 }]}
                showsVerticalScrollIndicator={false}
                bounces={false}
            >
                {/* Image Header */}
                <View style={styles.imageContainer}>
                    {imageUri ? (
                        <>
                            <Image source={{ uri: imageUri }} style={styles.productImage} contentFit="cover" cachePolicy="memory-disk" transition={200} />
                            <LinearGradient colors={["rgba(0,0,0,0.38)", "rgba(0,0,0,0)", "rgba(0,0,0,0.18)"]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
                        </>
                    ) : (
                        // Fotoğraf yoksa (barkod, metin) gri desen yerine marka yüzeyi.
                        <LinearGradient colors={["#FF8A3D", colors.primary, colors.primaryDeep]} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, styles.brandHeader]}>
                            <BrandLogo variant="mark" tone="onBrand" size={96} />
                        </LinearGradient>
                    )}
                </View>

                {/* Pull-up Sheet Card */}
                <View style={styles.sheetCard}>
                    <View style={styles.sheetPill} />

                    {/* Product Identity */}
                    <View style={styles.productIdentity}>
                        <Text upper style={styles.brandLabel}>{product.brand || t("results.unknownBrand")}</Text>
                        <Text variant="display" style={styles.productTitle}>{product.name || t("results.unknownProduct")}</Text>
                    </View>

                    {/* Badge Pills */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.badgesScroll} contentContainerStyle={styles.badgesList}>
                        {product.isFood || isSupplement ? (
                            <View style={[styles.badge, styles.badgeFood]}>
                                <Ionicons name={isSupplement ? "medical" : "leaf"} size={11} color={isDark ? '#34D399' : '#059669'} />
                                <Text style={[styles.badgeText, { color: isDark ? '#34D399' : '#059669' }]}>{t(isSupplement ? "results.badges.supplement" : "results.badges.food")}</Text>
                            </View>
                        ) : (
                            <View style={[styles.badge, styles.badgeNonFood]}>
                                <Ionicons name="close-circle" size={11} color={isDark ? '#F87171' : '#DC2626'} />
                                <Text style={[styles.badgeText, { color: isDark ? '#F87171' : '#DC2626' }]}>{t("results.badges.notFood")}</Text>
                            </View>
                        )}
                        {badges.map((badgeCode: string, index: number) => {
                            const config = badgeConfig[badgeCode] || badgeConfig.DEFAULT;
                            return (
                                <View key={index} style={[styles.badge, { backgroundColor: config.bg }]}>
                                    <Ionicons name={config.icon} size={11} color={config.color} />
                                    <Text style={[styles.badgeText, { color: config.color }]}>
                                        {t(config.labelKey, { defaultValue: badgeCode })}
                                    </Text>
                                </View>
                            );
                        })}
                    </ScrollView>

                    {/* Tek puan: ürün puanı kadranı ve onu oluşturan iki bölüm. Kişisel uyum aşağıda, aile bölümünde. */}
                    <View {...scoreTarget} style={styles.scoreZone}>
                        <ScoreHero
                            product={decision.product}
                            tableBusy={tableBusy}
                            tableMessage={tableMessage}
                            onAddTable={canAddTable ? handleAddTable : undefined}
                            onOpenBreakdown={openBreakdown}
                        />
                    </View>
                    {resultNotes.length > 0 && (
                        <Text style={styles.compatHiddenNote}>{resultNotes.join(" ")}</Text>
                    )}

                    {/* Paylaşılan sonuç: kişisel karar yerine kısa bilgi */}
                    {isShared && (
                        <View style={[styles.summaryCard, { backgroundColor: colors.primary + (isDark ? '1F' : '12'), borderColor: colors.primary + (isDark ? '40' : '30') }]}>
                            <View style={styles.verdictRow}>
                                <Ionicons name="share-social" size={15} color={colors.primary} />
                                <Text style={[styles.verdictTitle, { color: colors.primary }]}>{t("results.shared.title")}</Text>
                            </View>
                            <Text style={styles.summaryText}>{t("results.shared.body")}</Text>
                        </View>
                    )}

                    {/* Verdict + Summary */}
                    {!isShared && (
                    <View {...summaryTarget} style={[styles.summaryCard, { backgroundColor: scoreColor + (isDark ? '1F' : '12'), borderColor: scoreColor + (isDark ? '40' : '30') }]}>
                        <View style={styles.verdictRow}>
                            <View style={[styles.verdictDot, { backgroundColor: scoreColor }]} />
                            <Text style={[styles.verdictTitle, { color: scoreColor }]}>{displayVerdict}</Text>
                        </View>
                        <Text style={styles.summaryText}>{displaySummary || t("results.analysis.findings.no_profile_summary")}</Text>
                        {!!decision.family.line && (
                            <Text style={[styles.summaryText, { color: VERDICT_COLOR[decision.family.status === "violated" ? "violated" : "caution"] }]}>{decision.family.line}</Text>
                        )}
                    </View>
                    )}

                    {/* Nutri-Score Bar */}
                    {nutriGrade ? (
                        <View style={styles.nutriBar}>
                            <NutriScoreGraphic grade={nutriGrade} />
                            <TouchableOpacity onPress={openNutriInfo} hitSlop={8}>
                                <Ionicons name="information-circle-outline" size={18} color={colors.gray[400]} />
                            </TouchableOpacity>
                        </View>
                    ) : null}

                    {/* Gerçekte ne tüketiyorsun? — kompozisyon görseli */}
                    {/* Kartın alt boşluğu tur hedefinin dışında: vurgu karta otursun. */}
                    {!isShared && (
                    <View {...consumptionTarget} style={styles.consumptionSlot}>
                        <ConsumptionReveal
                            data={data}
                            scanId={savedScanId || (data as any)?.scanId || null}
                            isHistoryView={isHistoryView}
                            onRequirePaywall={() => setShowResultPaywall(true)}
                        />
                    </View>
                    )}

                    {/* Critical Alerts */}
                    {criticalBadges.length > 0 && (
                        <View style={styles.alertBox}>
                            <View style={styles.alertHeader}>
                                <View style={styles.alertIconWrap}>
                                    <Ionicons name="shield" size={14} color="#FFF" />
                                </View>
                                <Text upper style={styles.alertTitle}>{t("results.critical_warnings")}</Text>
                            </View>
                            {criticalBadges.map((badge: string, idx: number) => (
                                <View key={idx} style={styles.alertItem}>
                                    <View style={styles.alertBullet} />
                                    <Text style={styles.alertText}>{t(`results.badges.${badge.toLowerCase()}_desc`)}</Text>
                                </View>
                            ))}
                        </View>
                    )}

                    {/* Diet Card */}
                    {!isShared && renderDietScoreCard()}
                </View>

                {/* Family Compatibility */}
                {!isShared && (
                <View {...familyTarget} style={styles.familyZone}>
                    <Text variant="display" style={styles.sectionTitle} numberOfLines={1}>{t("results.family.heading", { defaultValue: "Aile uyumu" })}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.familyList}>
                        {familyAnalysis.map((item) => {
                            const memberHasProfile = item.report.status !== "none";
                            const mScore = item.report.score;
                            const mColor = memberHasProfile ? (mScore != null ? getScoreColor(mScore) : item.report.color) : colors.gray[400];
                            return (
                                <Pressable
                                    key={item.member.id}
                                    style={({ pressed }) => [styles.familyChip, pressed && { transform: [{ scale: 0.96 }] }]}
                                    onPress={() => handleMemberPress(item)}
                                >
                                    <View style={[styles.familyAv, { backgroundColor: item.member.color }]}>
                                        <MaterialCommunityIcons name={item.member.avatarIcon as any} size={18} color="#FFF" />
                                    </View>
                                    <View style={styles.familyMeta}>
                                        <Text style={[styles.familyNum, { color: mColor }]}>{memberHasProfile ? formatScore(mScore) : '-'}</Text>
                                        <Text style={styles.familyLabel} numberOfLines={1}>{item.member.name}</Text>
                                    </View>
                                    <Ionicons name="chevron-forward" size={14} color={colors.gray[400]} />
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                </View>
                )}

                {/* Detailed Analysis */}
                <View {...detailsTarget} style={styles.detailZone} onLayout={(e) => { detailYRef.current = e.nativeEvent.layout.y; }}>
                    <Text variant="display" style={styles.sectionTitle} numberOfLines={1}>{t("results.detailedHeading", { defaultValue: "Detaylı analiz" })}</Text>
                    <DetailCards
                        data={cardData}
                        additives={enrichedAdditives}
                        score={decision.product}
                        ingredientNotes={decision.ingredientNotes}
                        statements={{
                            contains: facts.statements.contains.map((a) => t(`allergens.${a}`)),
                            mayContain: facts.statements.mayContain.map((a) => t(`allergens.${a}`)),
                        }}
                        unit={facts.nutrition.basis === "per100ml" ? "ml" : "g"}
                        onAddTable={canAddTable ? handleAddTable : undefined}
                        tableBusy={tableBusy}
                        focusSection={focusSection}
                    />
                </View>

                {/* Geri bildirim: her sonuçta. Veriler e-postayla geliştiriciye gider (functions/src/index.ts submitFeedback). */}
                {!isShared && (
                <TouchableOpacity
                    style={styles.feedbackRow}
                    onPress={() => { haptics.selection(); setShowFeedback(true); }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                >
                    <Ionicons name="flag-outline" size={16} color={colors.primary} />
                    <Text style={styles.feedbackText}>{t("feedback.link")}</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.gray[400]} />
                </TouchableOpacity>
                )}

                {/* Disclaimer */}
                <View style={styles.footerNote}>
                    <Ionicons name="information-circle-outline" size={16} color={colors.gray[400]} />
                    <View style={{ flex: 1 }}>
                        <Text style={styles.footerNoteTitle}>{t("common.disclaimer.title")}</Text>
                        <Text style={styles.footerNoteText}>{t("common.disclaimer.text")}</Text>
                    </View>
                </View>

                {/* OpenFoodFacts */}
                {isBarcodeSource && (
                    <View style={styles.offNotice}>
                        <View style={styles.offNoticeRow}>
                            <Ionicons name="barcode-outline" size={14} color={colors.gray[500]} />
                            <Text style={styles.offNoticeTitle}>{t("results.openfoodfactsNotice.title")}</Text>
                        </View>
                        <Text style={styles.offNoticeBody}>{t("results.openfoodfactsNotice.body")}</Text>
                        <TouchableOpacity style={styles.offNoticeCta} onPress={() => router.replace({ pathname: "/", params: { autoStart: "true" } })}>
                            <Ionicons name="camera-outline" size={13} color={colors.primary} />
                            <Text style={[styles.offNoticeCtaText, { color: colors.primary }]}>{t("results.openfoodfactsNotice.cta")}</Text>
                        </TouchableOpacity>
                    </View>
                )}

            </ScrollView>

            {/* Geri düğmesi sayfayla kaymaz: sayfanın neresinde olunursa olsun ana ekrana tek dokunuş.
                (Yandan kaydırma da çalışır ama bilmeyen kullanıcı en tepeye çıkmak zorunda kalıyordu.) */}
            <Pressable
                onPress={goBack}
                style={[styles.headerBtn, { top: insets.top + 8 }]}
                accessibilityRole="button"
                accessibilityLabel={t("common.back")}
                hitSlop={8}
            >
                <GlassSurface radius={21} tone="dark" elevation="sm" style={StyleSheet.absoluteFill} contentStyle={styles.headerBtnInner}>
                    <Ionicons name="chevron-back" size={22} color="#FFF" />
                </GlassSurface>
            </Pressable>

            {/* Paylaş: sağ üstte simge + yazı (yalnız simge anlaşılmıyordu). Sağ kenardaki geçmiş şeridinin (24 pt) içinde kalmaz. */}
            {canShare && (
                <Pressable
                    onPress={handleShare}
                    disabled={shareBusy}
                    style={({ pressed }) => [styles.shareBtn, { top: insets.top + 8 }, pressed && { transform: [{ scale: 0.97 }] }]}
                    accessibilityRole="button"
                    accessibilityLabel={t("results.share.button")}
                    hitSlop={8}
                >
                    <GlassSurface radius={21} tone="dark" elevation="sm" style={styles.sharePill} contentStyle={styles.sharePillInner}>
                        {shareBusy ? <ActivityIndicator size="small" color="#FFF" /> : <Ionicons name="share-social" size={18} color="#FFF" />}
                        <Text upper style={styles.shareLabel} numberOfLines={1} maxFontSizeMultiplier={1.15}>{t("results.share.short")}</Text>
                    </GlassSurface>
                </Pressable>
            )}

            {/* Sabit cam eylem çubuğu. Yanlardan EDGE_SAFE_INSET içeride: sağ kenardaki geçmiş şeridi
                (24 pt, AppShellSidebar) "Tekrar Çek"in dış ucunu kapatmasın. */}
            <View
                {...actionsTarget}
                pointerEvents="box-none"
                style={[styles.actionBarWrap, { bottom: Math.max(insets.bottom, 12) + 4 }]}
            >
                <GlassSurface radius={ACTION_BAR_H / 2} dense elevation="lg" style={styles.actionBar} contentStyle={styles.actionBarInner}>
                    {/* Paylaşılan sonuç yalnız görüntülenir: tek eylem kendi ürününü taramaktır. */}
                    <Pressable
                        onPress={isShared ? handleRescan : handleAskGuru}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.actionPrimary, pressed && { transform: [{ scale: 0.97 }] }]}
                    >
                        <LinearGradient colors={["#FF8A3D", colors.primary, colors.primaryDeep]} locations={[0, 0.5, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                        <Ionicons name={isShared ? "scan-outline" : "sparkles"} size={17} color="#FFF" />
                        <Text style={styles.actionPrimaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15}>
                            {isShared ? t("results.shared.scan_own") : t("results.ask_guru")}
                        </Text>
                    </Pressable>
                    {!isShared && (<>
                    <Pressable
                        onPress={() => setShowComparePicker(true)}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.actionSecondary, pressed && { transform: [{ scale: 0.94 }] }]}
                    >
                        <Ionicons name="git-compare-outline" size={20} color={colors.text} />
                        <Text style={[styles.actionSecondaryText, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}>
                            {t("results.actions.compare", { defaultValue: "Karşılaştır" })}
                        </Text>
                    </Pressable>
                    <Pressable
                        onPress={handleRescan}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.actionSecondary, pressed && { transform: [{ scale: 0.94 }] }]}
                    >
                        <Ionicons name="scan-outline" size={20} color={colors.text} />
                        <Text style={[styles.actionSecondaryText, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.1}>
                            {t("results.actions.rescan", { defaultValue: "Tekrar Çek" })}
                        </Text>
                    </Pressable>
                    </>)}
                </GlassSurface>
            </View>

            {/* Detail Modal */}
            <Modal visible={showDetailModal} transparent animationType="fade" onRequestClose={closeWithAnimation}>
                <View style={styles.modalOverlay}>
                    <Pressable style={styles.modalDismiss} onPress={closeWithAnimation} />
                    <Animated.View style={[styles.bottomSheet, { paddingBottom: insets.bottom > 0 ? insets.bottom + 20 : 30 }, { transform: [{ translateY: panY }] }]}>
                        <View style={styles.bottomSheetHandleContainer} {...panResponder.panHandlers}>
                            <View style={styles.bottomSheetHandle} />
                        </View>
                        {selectedMemberReport && familyAnalysis.length > 1 ? (
                            <View style={styles.memberPager}>
                                <Pressable
                                    onPress={() => stepMember(-1)}
                                    hitSlop={10}
                                    accessibilityRole="button"
                                    accessibilityLabel="Previous"
                                    style={({ pressed }) => [styles.pagerBtn, pressed && { transform: [{ scale: 0.9 }] }]}
                                >
                                    <Ionicons name="chevron-back" size={18} color={colors.text} />
                                </Pressable>
                                <View style={styles.pagerDots}>
                                    {familyAnalysis.map((f, i) => (
                                        <View key={`${f.member.id}-${i}`} style={[styles.pagerDot, i === selectedIndex && styles.pagerDotActive]} />
                                    ))}
                                </View>
                                <Pressable
                                    onPress={() => stepMember(1)}
                                    hitSlop={10}
                                    accessibilityRole="button"
                                    accessibilityLabel="Next"
                                    style={({ pressed }) => [styles.pagerBtn, pressed && { transform: [{ scale: 0.9 }] }]}
                                >
                                    <Ionicons name="chevron-forward" size={18} color={colors.text} />
                                </Pressable>
                            </View>
                        ) : null}
                        {selectedMemberReport && (
                            <View style={{ flex: 1 }}>
                                <View style={styles.sheetHeader}>
                                    <View style={styles.sheetHeaderLeft}>
                                        <View style={[styles.modalAvatar, { backgroundColor: selectedMemberReport.member.color }]}>
                                            <MaterialCommunityIcons name={selectedMemberReport.member.avatarIcon as any} size={24} color="#FFF" />
                                        </View>
                                        <View>
                                            <Text style={styles.modalTitle}>{selectedMemberReport.member.name}</Text>
                                            <Text style={[styles.modalSubtitle, { color: selectedMemberReport.report.color }]}>
                                                {selectedMemberReport.report.title}
                                            </Text>
                                        </View>
                                    </View>
                                    <View style={[styles.modalScoreBadge, { backgroundColor: selectedMemberReport.report.status !== "none" ? selectedMemberReport.report.color : colors.gray[400] }]}>
                                        <Text style={styles.modalScoreText}>{selectedMemberReport.report.status !== "none" ? formatScore(selectedMemberReport.report.score) : '-'}</Text>
                                    </View>
                                </View>
                                <View style={styles.divider} />
                                <Text upper style={styles.reasonsTitle}>{t("results.family.reasons")}</Text>
                                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }} showsVerticalScrollIndicator={true}>
                                    {(() => {
                                        const memberId = selectedMemberReport.member.id;
                                        const profile = profilesData[memberId];
                                        const userDiet = profile?.diet;
                                        const userAllergens = profile?.allergens || [];
                                        const dietDef = userDiet ? getDietDefinition(userDiet) : null;
                                        if (!dietDef && userAllergens.length === 0) return null;
                                        return (
                                            <View style={styles.profileSummaryBox}>
                                                <Text style={styles.profileSummaryTitle}>{t("results.family.profile_settings")}</Text>
                                                <View style={styles.tagsContainer}>
                                                    {(() => {
                                                        const lifeStage = profile?.lifeStage;
                                                        if (!lifeStage || lifeStage === 'ADULT') return null;
                                                        const lifeStageDef = getLifeStageDefinition(lifeStage as LifeStageType);
                                                        if (!lifeStageDef) return null;
                                                        const isVulnerable = ['INFANT_0_6', 'INFANT_6_12', 'TODDLER_1_3', 'PREGNANT', 'BREASTFEEDING'].includes(lifeStage);
                                                        const bgColor = isVulnerable ? (isDark ? "rgba(245,158,11,0.15)" : '#FEF3C7') : (isDark ? "rgba(22,163,74,0.15)" : '#F0FDF4');
                                                        const textColor = isVulnerable ? '#B45309' : '#15803D';
                                                        const iconName = lifeStage.includes('INFANT') || lifeStage.includes('TODDLER') ? 'nutrition-outline' : (lifeStage === 'PREGNANT' ? 'heart' : 'person');
                                                        return (
                                                            <View style={[styles.infoChip, { backgroundColor: bgColor }]}>
                                                                <Ionicons name={iconName as any} size={14} color={textColor} />
                                                                <Text style={[styles.infoChipText, { color: textColor }]}>
                                                                    {isTr ? lifeStageDef.nameTr : isEs ? lifeStageDef.nameEs : lifeStageDef.name}
                                                                </Text>
                                                            </View>
                                                        );
                                                    })()}
                                                    {dietDef && (
                                                        <View style={[styles.infoChip, { backgroundColor: isDark ? "rgba(37,99,235,0.15)" : '#EFF6FF' }]}>
                                                            <Ionicons name="restaurant" size={14} color="#2563EB" />
                                                            <Text style={[styles.infoChipText, { color: isDark ? '#93C5FD' : '#1E40AF' }]}>
                                                                {isTr ? dietDef.nameTr : isEs ? dietDef.nameEs : dietDef.name}
                                                            </Text>
                                                        </View>
                                                    )}
                                                    {userAllergens.map((alg: string) => {
                                                        const algDef = getAllergenDefinition(alg as AllergenType);
                                                        if (!algDef) return null;
                                                        return (
                                                            <View key={alg} style={[styles.infoChip, { backgroundColor: isDark ? "rgba(220,38,38,0.15)" : '#FEF2F2' }]}>
                                                                <Ionicons name="hand-left" size={14} color="#DC2626" />
                                                                <Text style={[styles.infoChipText, { color: isDark ? '#FCA5A5' : '#991B1B' }]}>
                                                                    {isTr ? algDef.nameTr : isEs ? algDef.nameEs : algDef.name}
                                                                </Text>
                                                            </View>
                                                        );
                                                    })}
                                                </View>
                                            </View>
                                        );
                                    })()}
                                    {(() => {
                                        // Uygun olmayan, dikkat ve bilinmeyen kurallar ayrı kartlarda; hepsi uygunsa özet.
                                        const open = selectedMemberReport.report.rules.filter((r) => r.verdict !== "satisfied");
                                        if (open.length === 0) {
                                            return (
                                                <View style={styles.emptyStateBox}>
                                                    <Ionicons name={selectedMemberReport.report.status === "none" ? "information-circle" : "checkmark-circle"} size={32} color={selectedMemberReport.report.status === "none" ? colors.gray[400] : colors.success} />
                                                    <Text style={styles.emptyStateText}>{selectedMemberReport.report.summary}</Text>
                                                </View>
                                            );
                                        }
                                        return open.map((rule, index) => {
                                            const c = VERDICT_COLOR[rule.verdict];
                                            const icon = rule.verdict === "violated" ? "close-circle" : rule.verdict === "caution" ? "alert-circle" : "help-circle";
                                            const textColor = rule.verdict === "violated"
                                                ? (isDark ? '#FCA5A5' : '#B91C1C')
                                                : rule.verdict === "caution" ? (isDark ? '#FDBA74' : '#9A3412') : colors.gray[600];
                                            return (
                                                <View key={index} style={[styles.findingCard, { borderLeftColor: c, borderLeftWidth: 3 }]}>
                                                    <Ionicons name={icon as any} size={18} color={c} />
                                                    <Text style={[styles.findingText, { color: textColor }]}>
                                                        {rule.message}
                                                    </Text>
                                                </View>
                                            );
                                        });
                                    })()}
                                </ScrollView>
                            </View>
                        )}
                    </Animated.View>
                </View>
            </Modal>

            {/* Nutri Info Modal */}
            <Modal visible={showNutriInfo} transparent animationType="fade" onRequestClose={closeNutriWithAnimation}>
                <View style={styles.modalOverlay}>
                    <Pressable style={styles.modalDismiss} onPress={closeNutriWithAnimation} />
                    <Animated.View style={[styles.bottomSheet, { height: 'auto' }, { paddingBottom: insets.bottom > 0 ? insets.bottom + 20 : 30 }, { transform: [{ translateY: nutriY }] }]}>
                        <View style={styles.bottomSheetHandleContainer} {...nutriPanResponder.panHandlers}>
                            <View style={styles.bottomSheetHandle} />
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                            <Ionicons name="information-circle" size={28} color={colors.primary} />
                            <Text style={styles.modalTitle}>{t("results.nutriscore.what_is_title")}</Text>
                        </View>
                        <Text style={[styles.modalSubtitle, { fontWeight: '400', lineHeight: 22, color: colors.gray[600] }]}>
                            {t("results.nutriscore.what_is_desc")}
                        </Text>
                    </Animated.View>
                </View>
            </Modal>

            <ComparePickerSheet
                visible={showComparePicker}
                onClose={() => setShowComparePicker(false)}
                current={{ data, image: imageUri || "" }}
            />

            <FeedbackModal
                visible={showFeedback}
                onClose={() => setShowFeedback(false)}
                onSubmit={(reason: FeedbackReason | null, note: string) => sendFeedback({
                    reason,
                    note,
                    scanId: savedScanId || data.scanId || null,
                    lang: langKey,
                    product: { name: product.name || "", brand: product.brand || "" },
                    imageUrl: imageUri || null,
                    facts,
                    decision,
                    members: memberRefs(familyMembers, profilesData),
                })}
            />

            <ReviewPromptModal
                visible={showReviewPrompt}
                onRate={handleReviewRate}
                onFeedback={handleReviewFeedback}
                onSnooze={handleReviewSnooze}
                onNever={handleReviewNever}
            />

            {/* Besin tablosu çekimi: ana ekranın kamera penceresi, barkod okuması kapalı. */}
            <ScanCamera
                visible={showTableCam}
                mode="photo"
                topInset={insets.top}
                busy={tableBusy}
                onClose={() => setShowTableCam(false)}
                onShot={handleTableShot}
                onShotError={tableShotFailed}
                onGallery={pickTableFromGallery}
                frameLabels={{
                    title: t("scan.tableFrameTitle"),
                    hint: t("scan.tableFrameHint"),
                    titleShort: t("scan.tableFrameTitleShort"),
                    sideways: t("scan.tableTurnSideways"),
                }}
            />

            <PaywallModal
                visible={showResultPaywall}
                onClose={() => setShowResultPaywall(false)}
            />
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    // ── Base ──
    container: { flex: 1, backgroundColor: colors.surface },
    errorContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
    errorText: { fontSize: 16, color: colors.gray[500], fontWeight: '600' },
    backButtonSimple: { paddingVertical: 10, paddingHorizontal: 20, backgroundColor: colors.primary, borderRadius: 10 },
    backButtonText: { color: '#FFF', fontWeight: '700' },
    scrollContent: { paddingBottom: 0 },

    // ── Image Header ──
    imageContainer: { height: IMAGE_HEIGHT, position: 'relative' },
    productImage: { width: '100%', height: '100%' },
    imageOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.25)' },
    headerBtn: {
        position: 'absolute', left: EDGE_SAFE_INSET - 4, width: 42, height: 42, borderRadius: 21, zIndex: 5,
    },
    shareBtn: { position: 'absolute', right: EDGE_SAFE_INSET, zIndex: 5 },
    sharePill: { height: 42 },
    sharePillInner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingLeft: 13, paddingRight: 15 },
    shareLabel: { color: '#FFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.9 },
    headerBtnInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    brandHeader: { alignItems: 'center', justifyContent: 'center', paddingBottom: 24 },

    consumptionSlot: { marginBottom: 16 },

    // ── Sabit eylem çubuğu ──
    actionBarWrap: {
        position: 'absolute', left: EDGE_SAFE_INSET, right: EDGE_SAFE_INSET,
        height: ACTION_BAR_H,
    },
    actionBar: { flex: 1 },
    actionBarInner: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 6, gap: 4 },
    actionPrimary: {
        flex: 1.6, height: '100%', borderRadius: (ACTION_BAR_H - 12) / 2, overflow: 'hidden',
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 10,
    },
    // flexShrink: uzun çevirilerde (es: "Pregúntale al Gurú") yazı satırda daralır, adjustsFontSizeToFit küçültür; taşmaz.
    actionPrimaryText: { color: '#FFF', fontSize: 15, fontWeight: '700', flexShrink: 1 },
    actionSecondary: {
        flex: 1, height: '100%', borderRadius: (ACTION_BAR_H - 12) / 2,
        alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2,
    },
    actionSecondaryText: { fontSize: 10.5, fontWeight: '600' },

    // ── Pull-up Sheet ──
    sheetCard: {
        backgroundColor: colors.card,
        borderTopLeftRadius: 28, borderTopRightRadius: 28,
        marginTop: -32,
        paddingHorizontal: 20, paddingTop: 10, paddingBottom: 28,
        ...(isDark ? { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' } : {
            shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
            shadowOpacity: 0.06, shadowRadius: 20, elevation: 12,
        }),
    },
    sheetPill: {
        width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 20,
        backgroundColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)',
    },

    // ── Product Identity ──
    productIdentity: { alignItems: 'center', marginBottom: 16 },
    brandLabel: {
        fontSize: 12, fontWeight: '600', color: colors.gray[400],
        letterSpacing: 1.5, marginBottom: 6,
    },
    productTitle: {
        fontSize: 28, color: colors.text,
        textAlign: 'center', lineHeight: 34,
    },

    // ── Badge Pills ──
    badgesScroll: { marginHorizontal: -20, marginBottom: 16 },
    badgesList: { paddingHorizontal: 20, gap: 6 },
    badge: {
        flexDirection: 'row', alignItems: 'center', gap: 4,
        paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20,
    },
    badgeFood: { backgroundColor: isDark ? 'rgba(16,185,129,0.12)' : '#ECFDF5' },
    badgeNonFood: { backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : '#FEF2F2' },
    badgeText: { fontSize: 11, fontWeight: '700' as const, letterSpacing: 0.2 },

    // ── Score Zone (tek kadran) ──
    scoreZone: {
        paddingTop: 16,
        paddingBottom: 16,
        marginBottom: 16,
        borderTopWidth: 1, borderBottomWidth: 1,
        borderColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
    },
    compatHiddenNote: {
        fontSize: 12,
        color: colors.gray[400],
        textAlign: 'center' as const,
        marginTop: -4,
        marginBottom: 16,
        paddingHorizontal: 24,
    },
    askGuruBtn: {
        flexDirection: 'row' as const,
        alignItems: 'center' as const,
        justifyContent: 'center' as const,
        gap: 8,
        backgroundColor: colors.primary,
        marginHorizontal: 20,
        marginTop: 16,
        paddingVertical: 14,
        borderRadius: 14,
    },
    askGuruText: {
        color: '#FFF',
        fontSize: 14,
        fontWeight: '700' as const,
        letterSpacing: 0.3,
    },

    // ── Verdict + Summary Card ──
    summaryCard: {
        borderWidth: 1, borderRadius: 20, padding: 16, marginBottom: 16,
    },
    verdictRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, marginBottom: 8 },
    verdictDot: { width: 8, height: 8, borderRadius: 4 },
    verdictTitle: { fontSize: 15, fontWeight: '800' as const, letterSpacing: -0.2 },
    summaryText: { fontSize: 14, lineHeight: 22, color: isDark ? colors.gray[600] : colors.gray[600], paddingLeft: 16 },

    // ── Nutri-Score ──
    nutriBar: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingVertical: 14, paddingHorizontal: 16, marginBottom: 16,
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.gray[50],
        borderRadius: 18,
    },


    // ── Alert Box ──
    alertBox: {
        borderRadius: 20, padding: 16, marginBottom: 16,
        backgroundColor: isDark ? 'rgba(239,68,68,0.08)' : '#FEF2F2',
    },
    alertHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    alertIconWrap: {
        width: 26, height: 26, borderRadius: 13,
        backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center',
    },
    alertTitle: {
        fontSize: 13, fontWeight: '800', color: isDark ? '#FCA5A5' : '#B91C1C',
        letterSpacing: 0.5,
    },
    alertItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 8 },
    alertBullet: {
        width: 5, height: 5, borderRadius: 2.5, marginTop: 7,
        backgroundColor: isDark ? '#FCA5A5' : '#EF4444',
    },
    alertText: { fontSize: 13, lineHeight: 20, color: isDark ? '#FCA5A5' : '#7F1D1D', flex: 1 },

    // ── Diet Card ──
    dietCard: {
        flexDirection: 'row', borderRadius: 20, overflow: 'hidden', marginBottom: 16,
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.gray[50],
    },
    dietAccent: { width: 4 },
    dietContent: { flex: 1, padding: 16 },
    dietHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    dietTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
    statusChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
    statusChipText: { fontSize: 11, fontWeight: '700' },
    dietMissing: {
        flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12,
        paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8,
        backgroundColor: isDark ? 'rgba(251,191,36,0.08)' : '#FFFBEB',
    },
    dietMissingText: { fontSize: 12, flex: 1 },
    macroRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    macroItem: { alignItems: 'center' },
    macroValue: { fontSize: 18, fontWeight: '800', color: colors.text, letterSpacing: -0.5 },
    macroLabel: { fontSize: 10, fontWeight: '600', color: colors.gray[400], marginTop: 2 },
    macroOp: { fontSize: 18, fontWeight: '300', color: colors.gray[400] },
    macroItemResult: { alignItems: 'center', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
    macroResultValue: { fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
    dietEstimate: { fontSize: 13, color: colors.gray[500], marginBottom: 12 },
    dietReason: { fontSize: 13, lineHeight: 20, color: colors.gray[500] },

    // ── Section Headers ──
    sectionTitle: {
        fontSize: 22, lineHeight: 28, color: colors.text,
        paddingHorizontal: 20, marginBottom: 12,
    },
    sectionHeader: {
        flexDirection: 'row', alignItems: 'center', gap: 12,
        paddingHorizontal: 24, marginBottom: 16,
    },
    sectionLine: { flex: 1, height: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)' },
    sectionLabel: {
        fontSize: 13, fontWeight: '700', color: colors.gray[400],
        letterSpacing: 1.2,
    },

    // ── Family ──
    familyZone: { marginTop: 24 },
    familyList: { paddingHorizontal: 20, paddingVertical: 6, gap: 10 },
    familyChip: {
        backgroundColor: colors.card, borderRadius: 20,
        paddingVertical: 12, paddingHorizontal: 14,
        flexDirection: 'row', alignItems: 'center', gap: 12,
        ...(isDark ? { borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)' } : {
            shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.04, shadowRadius: 8, elevation: 3,
        }),
    },
    familyAv: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    familyMeta: { flexDirection: 'column' },
    familyNum: { fontSize: 20, fontWeight: '900', letterSpacing: -1, lineHeight: 22 },
    familyLabel: { fontSize: 12, fontWeight: '500', color: colors.gray[500], marginTop: 1 },

    // ── Detail Section ──
    detailZone: { marginTop: 24 },

    // ── Footer Notes ──
    feedbackRow: {
        flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginTop: 16,
        paddingHorizontal: 14, paddingVertical: 13, borderRadius: 14,
        borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card,
    },
    feedbackText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.secondary },
    footerNote: {
        flexDirection: 'row', gap: 10, marginHorizontal: 20, marginTop: 16,
        padding: 14, borderRadius: 14,
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.gray[50],
    },
    footerNoteTitle: { fontSize: 12, fontWeight: '700', color: colors.gray[400], marginBottom: 3 },
    footerNoteText: { fontSize: 11, lineHeight: 17, color: colors.gray[400] },

    // ── OFF Notice ──
    offNotice: {
        marginHorizontal: 20, marginTop: 16, padding: 14, borderRadius: 14,
        backgroundColor: isDark ? 'rgba(59,130,246,0.06)' : '#EFF6FF',
    },
    offNoticeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    offNoticeTitle: { fontSize: 12, fontWeight: '700', color: isDark ? '#93C5FD' : '#1E40AF' },
    offNoticeBody: { fontSize: 12, lineHeight: 18, color: colors.gray[500], marginBottom: 10 },
    offNoticeCta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    offNoticeCtaText: { fontSize: 12, fontWeight: '700' },

    // ── Modals ──
    modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    modalDismiss: { flex: 1 },
    bottomSheet: {
        backgroundColor: colors.card,
        borderTopLeftRadius: 28, borderTopRightRadius: 28,
        paddingHorizontal: 20, paddingTop: 12, height: '70%', maxHeight: '85%',
    },
    bottomSheetHandleContainer: { alignItems: 'center', paddingVertical: 8, marginBottom: 8 },
    memberPager: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        marginTop: -4, marginBottom: 12,
    },
    pagerBtn: {
        width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
        backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : colors.gray[100],
    },
    pagerDots: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    pagerDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(42,31,24,0.16)' },
    pagerDotActive: { width: 18, backgroundColor: colors.primary },
    bottomSheetHandle: {
        width: 40, height: 4, borderRadius: 2,
        backgroundColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)',
    },
    sheetHeader: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16,
    },
    sheetHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    modalAvatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    modalTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
    modalSubtitle: { fontSize: 14, fontWeight: '600', marginTop: 2 },
    modalScoreBadge: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    modalScoreText: { color: '#FFF', fontSize: 18, fontWeight: '800' },
    divider: { height: 1, backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)', marginVertical: 12 },
    reasonsTitle: {
        fontSize: 12, fontWeight: '700', color: colors.gray[400],
        letterSpacing: 0.8, marginBottom: 12,
    },
    profileSummaryBox: {
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.gray[50],
        borderRadius: 14, padding: 14, marginBottom: 16,
    },
    profileSummaryTitle: { fontSize: 11, fontWeight: '700', color: colors.gray[400], marginBottom: 10 },
    tagsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    infoChip: {
        flexDirection: 'row', alignItems: 'center', gap: 6,
        paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20,
    },
    infoChipText: { fontSize: 12, fontWeight: '600' },
    emptyStateBox: { alignItems: 'center', paddingVertical: 40, gap: 12 },
    emptyStateText: { fontSize: 15, fontWeight: '600', color: colors.gray[500], textAlign: 'center' },
    findingCard: {
        flexDirection: 'row', alignItems: 'flex-start', gap: 10,
        backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : colors.gray[50],
        padding: 14, borderRadius: 14, marginBottom: 8,
    },
    findingText: { fontSize: 14, lineHeight: 22, flex: 1 },
});
