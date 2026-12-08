import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import { useCameraPermissions } from "expo-camera";
import { View, Pressable, StyleSheet, TextInput, Modal, ScrollView, Keyboard, useWindowDimensions } from "react-native";
import { useBottomTabBarHeight } from "@react-navigation/bottom-tabs";
import { Text } from "../../components/ui/AppText";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { AppColors } from "../../constants/colors";
import Header from "../../components/ui/Header";
import Hero from "../../components/ui/Hero";
import ScanActionCard from "../../components/home/ScanActionCard";
import ActionTile from "../../components/home/ActionTile";
import TypeEntrySheet, { type TypeMode } from "../../components/home/TypeEntrySheet";
import LastScanStrip from "../../components/home/LastScanStrip";
import { getScanHistoryFromDB, type ScanResult } from "../../lib/firestore";
import { scanToResultData } from "../../lib/scanHistory";
import { computeHomeLayout, LAST_SCAN_STRIP_SPACE } from "../../lib/heroLayout";
import { callGemini } from "../../lib/api";
import { reportEmptyScan, reportError } from "../../lib/telemetry";
import { withPickerRetry } from "../../lib/pickerRetry";
import { classifyScanFailure, type EmptyScanReason, type ScanMethod } from "../../lib/scanFailure";
import { TempStore } from "../../lib/tempStore";
import { generateAnalysisPrompt, generateBarcodeDataPrompt } from "../../lib/prompt";
import { endpointFor, extractText, jsonConfig, imageMimeFor } from "../../lib/aiModels";
import { ANALYSIS_SCHEMA } from "../../lib/analysisSchema";
import { readIngredientLabel, labelToAnalysisInput } from "../../lib/labelReader";
import { getIngredientsByBarcode, offPromptContext, type FoodProduct } from "../../lib/openFoodFacts";
import { buildFacts, buildDecision, legacyFields, ENGINE_VERSION } from "../../lib/engine";
import { prepareDetails } from "../../lib/engine/display";
import * as Localization from "expo-localization";
import { useIsFocused } from "@react-navigation/native";
import { useTour, useTourTarget } from "../../components/tour/TourContext";
import { HOME_TOUR } from "../../components/tour/tours";
import * as ImagePicker from "expo-image-picker";
import * as ScreenOrientation from "expo-screen-orientation";
import ScanCamera, { type CameraShot } from "../../components/scan/ScanCamera";
import { cropShot, type Shot } from "../../components/scan/cropShot";
import { useUser } from "../../context/UserContext";
import { useLocalSearchParams } from "expo-router";
import { useShell } from '../../context/ShellContext';
import * as haptics from '../../lib/haptics';
import LimitWarningModal from "../../components/ui/LimitWarningModal";
import { ScanFailGraphic } from "../../components/ui/ScanFailGraphic";
import PaywallModal from "../../components/ui/PaywallModal";
import ProcessingView, { ProcessingMode, PROCESSING_DONE } from "../../components/ui/ProcessingView";
import { useTheme } from "../../context/ThemeContext";
import { DISPLAY_FONT_SCALE_CAP, FONT_SCALE_CAP, Radii, shadow } from "../../constants/design";

type ScanTab = "camera" | "barcode" | "text";

// Barkod / metin / fotoğraf analizi: 3.5 Flash-Lite, düşünme "low", şemalı JSON.
// "minimal" uzun içerik listelerinde madde atlıyordu (2026-11-15, 12 ürün ölçümü).
const analysisRequest = (parts: any[]) => ({
  contents: [{ role: "user", parts }],
  generationConfig: jsonConfig("low", ANALYSIS_SCHEMA),
});

// Şemalı istekte cevap doğrudan JSON'dur; eski model (yedek yol) metne JSON gömebilir.
const parseAnalysisJson = (apiResult: any) => {
  const rawText = extractText(apiResult);
  try {
    return JSON.parse(rawText);
  } catch {
    const startIndex = rawText.indexOf("{");
    const endIndex = rawText.lastIndexOf("}");
    if (startIndex === -1 || endIndex === -1) throw new Error("JSON bulunamadı");
    return JSON.parse(rawText.substring(startIndex, endIndex + 1));
  }
};

export default function ScanScreen() {
  const { t, i18n } = useTranslation();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [activeTab, setActiveTab] = useState<ScanTab>("camera");
  const { user, userProfile, usageStats, isPremium } = useAuth();
  const { familyMembers } = useUser();

  const { width, fontScale } = useWindowDimensions();

  const [permission, requestPermission] = useCameraPermissions();
  const [isScanning, setIsScanning] = useState(false);
  // Barkod tarayıcı SENKRON kilidi: expo-camera onBarcodeScanned aynı barkodu
  // saniyede birçok kez (her kare) tetikler. `isScanning` state'i async güncellendiği
  // için arka arkaya gelen 2 kare guard'ı geçip AI'ya İKİ istek atabiliyordu
  // (aynı ürüne 2 farklı sonuç). Ref anında güncellenir → çift tetikleme imkânsız.
  const scanLockRef = useRef(false);
  const [processingMode, setProcessingMode] = useState<ProcessingMode>("camera");
  // Analiz ekranındaki kademeler gerçek ilerlemeyi izler: sürmekte olan aşamanın sırası.
  // PROCESSING_DONE: sonuç hazır; ekran kalan kademeleri hızla kapatır, sonra sonuç açılır.
  const [processingStage, setProcessingStage] = useState(0);
  const finishResolver = useRef<null | (() => void)>(null);
  // Kademe tarama BİTİNCE sıfırlanır: başlarken sıfırlamak, akışın aynı anda verdiği ilk ilerlemeyi siliyordu.
  useEffect(() => {
    if (!isScanning) setProcessingStage(0);
  }, [isScanning]);
  // Sonuç hazırken kademelerin kapanmasını bekler (en fazla 1,4 sn), sonra döner.
  const waitProcessingDone = () =>
    new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        finishResolver.current = null;
        resolve();
      };
      finishResolver.current = done;
      setProcessingStage(PROCESSING_DONE);
      setTimeout(done, 1400);
    });
  const router = useRouter();

  const [showCamera, setShowCamera] = useState(false);

  const [barcodeInput, setBarcodeInput] = useState("");
  const [textInput, setTextInput] = useState("");
  const { openSidebar } = useShell();
  const tabBarHeight = useBottomTabBarHeight();
  // insets'i ana ağaçta (provider altında) hesapla; kamera Modal'ı ayrı native
  // pencereye portal olduğu için içindeki SafeAreaView güvenilmez (aralıklı 0).
  // Bu değeri Modal'a dışarıdan geçiririz → kapatma butonu hep notch'un altında kalmaz.
  const insets = useSafeAreaInsets();
  // Klavye açılınca input görünür olsun: alt boşluk aç + focus'ta scrollToEnd.
  // Kapalıyken EKSTRA boşluk YOK → ana sayfa dengesi birebir korunur.
  // İçerik tab bar'da bittiği, keyboard yüksekliği ekran altından ölçüldüğü için
  // tabBarHeight çıkarılır (yoksa tab bar kadar fazla boşluk kalır).
  const scrollRef = useRef<ScrollView>(null);

  // Ana ekran kaymadan sığsın: logo, başlık ve kartlar kalan yüksekliğe göre ayarlanır (lib/heroLayout.ts).
  // Yazılı logo hiç gizlenmez; küçük ekranda portakal ve "PureScan | FOODS" yan yana dizilir.
  // Alt bar içeriğin üstünde yüzer: içerik bar kadar (+ taşan tarama düğmesi payı) boşluk bırakır.
  const [viewportH, setViewportH] = useState(0);
  const homeBottomPad = tabBarHeight + 16;
  const layout = useMemo(
    () =>
      computeHomeLayout({
        width,
        available: viewportH - homeBottomPad,
        fontScale,
        bodyCap: FONT_SCALE_CAP,
        displayCap: DISPLAY_FONT_SCALE_CAP,
      }),
    [width, viewportH, homeBottomPad, fontScale],
  );

  // Son tarama şeridi: ana ekran odaklandığında en fazla 30 sn'de bir tek kayıt okunur (tarama dönüşünde
  // de güncellenir). Hata olursa şerit görünmez. Yalnız kamera sekmesinde ve yer varsa çizilir.
  const [lastScan, setLastScan] = useState<ScanResult | null>(null);
  const lastScanLoadedAt = useRef(0);

  // Kullanım turu: ilk girişte tarama yolları, alt çubuk ve geçmiş vurgulanır.
  const isFocused = useIsFocused();
  // "Yazarak" alt penceresi (içindekiler metni ya da barkod numarası).
  const [showTypeSheet, setShowTypeSheet] = useState(false);
  const tabsTarget = useTourTarget("home.tabs");
  const scanTarget = useTourTarget("home.scan");
  useTour("home", HOME_TOUR, { ready: isFocused && !showCamera && !isScanning && !showTypeSheet, delay: 500 });
  useEffect(() => {
    if (!isFocused || !user?.uid) return;
    if (Date.now() - lastScanLoadedAt.current < 30_000) return;
    lastScanLoadedAt.current = Date.now();
    let alive = true;
    getScanHistoryFromDB(user.uid, null, 1)
      .then(({ data }) => {
        if (alive) setLastScan(data[0] ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isFocused, user?.uid]);
  // Yeni tarama başladıysa dönüşte şerit beklemeden yenilensin.
  useEffect(() => {
    if (isScanning) lastScanLoadedAt.current = 0;
  }, [isScanning]);
  const openLastScan = useCallback(() => {
    if (!lastScan) return;
    try {
      TempStore.setResult(scanToResultData(lastScan), lastScan.imageUrl || "");
      haptics.impactLight();
      router.push({ pathname: "/product-result", params: { viewMode: "history" } });
    } catch {}
  }, [lastScan, router]);
  // Kamera her (yeniden) açıldığında tarama kilidini sıfırla → önceki taramanın
  // kilidi yeni taramayı engellemesin. Tüm çıkış yollarını (bulunamadı/hata/geçersiz/
  // başarılı) tek noktadan garantiler.
  useEffect(() => {
    if (showCamera) scanLockRef.current = false;
  }, [showCamera]);
  // Tek dokunuş kartları. Sonuç kaynağı (metin / kamera / barkod) taramada activeTab'den okunuyor;
  // mod önce ayarlanır, analiz bir sonraki çizimde (güncel activeTab ile) başlatılır.
  const [typeMode, setTypeMode] = useState<TypeMode>("text");
  const [pendingAction, setPendingAction] = useState<null | "text" | "barcodeSearch" | "gallery">(null);
  useEffect(() => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    if (action === "text") handleTextAnalyze();
    else if (action === "barcodeSearch") handleBarcodeSearch();
    else handleGalleryPick();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAction]);
  // Kamera ve barkod: eskiden ana düğmenin yaptığı (limit, izin, kamerayı aç). Mod aynı anda ayarlanır,
  // kamera penceresi açılınca güncel modu görür.
  const openCamera = (tab: "camera" | "barcode") => {
    setActiveTab(tab);
    if (!checkLimit()) return;
    if (!permission?.granted) {
      requestPermission();
    } else {
      setShowCamera(true);
    }
  };
  const openGallery = () => {
    setActiveTab("camera");
    setPendingAction("gallery");
  };
  const submitTyped = (mode: TypeMode) => {
    if (mode === "text") {
      setActiveTab("text");
      setPendingAction("text");
    } else {
      setActiveTab("barcode");
      setPendingAction("barcodeSearch");
    }
  };
  const [showNotFoundModal, setShowNotFoundModal] = useState(false);
  const [showLimitModal, setShowLimitModal] = useState(false);
  const [showPaywall, setShowPaywall] = useState(false);
  const [showInvalidScanModal, setShowInvalidScanModal] = useState(false);
  const [invalidReason, setInvalidReason] = useState<EmptyScanReason>("not_food");
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorTitle, setErrorTitle] = useState("");
  const [errorDescription, setErrorDescription] = useState("");
  const params = useLocalSearchParams();


  const checkLimit = () => {
    // Haftalık hak dolu, çark boost'u yok VE bonus kredi de yoksa uyarı açılır.
    if (
      !isPremium &&
      usageStats.scanCount >= usageStats.scanLimit &&
      (usageStats.boostScans ?? 0) <= 0 &&
      (usageStats.bonusScanCredits ?? 0) <= 0
    ) {
      setShowLimitModal(true);
      return false;
    }
    return true;
  };

  const openErrorModal = (title: string, description: string) => {
    setErrorTitle(title);
    setErrorDescription(description);
    setShowErrorModal(true);
  };

  // Teknik hatanın açıklaması: galeri açılamadı, bağlantı yok ya da analiz cevap vermedi.
  // "Okunabilir gıda içeriği bulunamadı" metni yalnız gerçekten sonuçsuz taramada gösterilir;
  // eskiden her hatada o metin çıkıyor, kullanıcı fotoğrafın kötü olduğunu sanıyordu.
  const failureText = (error: unknown) => {
    const kind = classifyScanFailure(error);
    if (kind === "gallery") return t("errors.galleryOpen", { defaultValue: "Galeri açılamadı. Uygulamayı kapatıp yeniden açtıktan sonra tekrar deneyin." });
    if (kind === "network") return t("errors.network", { defaultValue: "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin." });
    return t("errors.analysisUnavailable", { defaultValue: "Analiz şu anda tamamlanamadı. İnternet bağlantınızı kontrol edip biraz sonra tekrar deneyin." });
  };

  // Sonuçsuz tarama: hata yok ama sonuç da yok. Pencere nedeni söyler, kayıt panele gider.
  // "Liste okunamadı" açıklaması yalnız fotoğraf ve galeride anlamlıdır.
  const showEmptyScan = (reason: EmptyScanReason, method: ScanMethod) => {
    setInvalidReason(method === "photo" || method === "gallery" ? reason : "not_food");
    setIsScanning(false);
    setShowInvalidScanModal(true);
    reportEmptyScan(reason, method);
  };

  const handleBarcodeSearch = async () => {
    if (!checkLimit()) return; // EKLENDİ

    if (!barcodeInput || barcodeInput.length < 3) {
      openErrorModal(
        t("common.tryAgain", { defaultValue: "Tekrar Deneyin" }),
        t("scan.enterValidBarcode")
      );
      return;
    }

    setProcessingMode("barcode");
    setIsScanning(true);
    try {
      setProcessingStage(1);
      const productData = await getIngredientsByBarcode(barcodeInput, i18n.language);

      if (!productData.found) {
        setIsScanning(false);
        if (productData.error === "network") {
          openErrorModal(t("errors.generic", { defaultValue: "Bir hata oluştu, lütfen tekrar deneyin." }), t("errors.network", { defaultValue: "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin." }));
        } else if (productData.error === "invalid_barcode") {
          openErrorModal(t("common.tryAgain", { defaultValue: "Tekrar Deneyin" }), t("scan.enterValidBarcode"));
        } else {
          setShowNotFoundModal(true);
        }
        return;
      }

      const systemPrompt = generateBarcodeDataPrompt(i18n.language, null, offPromptContext(productData));

      setProcessingStage(2);
      const apiResult = await callGemini(endpointFor("analysis"), analysisRequest([{ text: systemPrompt }]), "analysis");

      processGeminiResult(apiResult, productData.image || null, productData);

    } catch (error) {
      console.error("Barcode Scan Error:", error);
      void reportError("scan", error, { screen: "scan", detail: { method: "barcode_input" } });
      openErrorModal(
        t("errors.generic", { defaultValue: "Bir hata oluştu, lütfen tekrar deneyin." }),
        failureText(error)
      );
      setIsScanning(false);
    }
  };

  const handleCameraBarcodeScanned = async ({ type, data }: { type: string; data: string }) => {
    // Senkron kilit ÖNCE kontrol edilir: aynı anda gelen 2. kare buradan döner.
    if (scanLockRef.current || activeTab !== "barcode" || !showCamera || isScanning) return;
    scanLockRef.current = true;

    setShowCamera(false);
    setBarcodeInput(data);
    setProcessingMode("barcode");
    setIsScanning(true);

    try {
      setProcessingStage(1);
      const productData = await getIngredientsByBarcode(data, i18n.language);

      if (!productData.found) {
        setIsScanning(false);
        scanLockRef.current = false;
        if (productData.error === "network") {
          openErrorModal(t("errors.generic", { defaultValue: "Bir hata oluştu, lütfen tekrar deneyin." }), t("errors.network", { defaultValue: "Bağlantı kurulamadı. İnternet bağlantınızı kontrol edip tekrar deneyin." }));
        } else {
          setShowNotFoundModal(true);
        }
        return;
      }

      const systemPrompt = generateBarcodeDataPrompt(i18n.language, null, offPromptContext(productData));

      setProcessingStage(2);
      const apiResult = await callGemini(endpointFor("analysis"), analysisRequest([{ text: systemPrompt }]), "analysis");

      processGeminiResult(apiResult, productData.image || null, productData);

    } catch (error) {
      console.error("Camera Barcode Error:", error);
      void reportError("scan", error, { screen: "scan", detail: { method: "barcode_camera" } });
      openErrorModal(
        t("errors.barcodeProcessing"),
        failureText(error)
      );
      setIsScanning(false);
      scanLockRef.current = false;
    }
  };

  const handleTextAnalyze = async () => {
    if (!checkLimit()) return;

    if (!textInput || textInput.length < 10) {
      openErrorModal(
        t("common.tryAgain", { defaultValue: "Tekrar Deneyin" }),
        t("scan.textTooShort", { defaultValue: "Lütfen analiz için yeterli içerik girin." })
      );
      return;
    }

    setProcessingMode("text");
    setIsScanning(true);
    try {
      // Prompt'ta profil yok: uyum kararı kodda, güncel profille verilir.
      const basePrompt = generateAnalysisPrompt(i18n.language);
      const combinedPrompt = `${basePrompt}\n\nAnalyze this ingredient list text:\n"${textInput}"`;

      setProcessingStage(1);
      const apiResult = await callGemini(endpointFor("analysis"), analysisRequest([{ text: combinedPrompt }]), "analysis");

      // Kullanıcının yazdığı metin de beyan kaynağıdır ("eser miktarda ... içerebilir" gibi).
      processGeminiResult(apiResult, null, undefined, { labelAllergenNotes: [textInput] });

    } catch (error) {
      console.error("Text Analyze Error:", error);
      void reportError("scan", error, { screen: "scan", detail: { method: "text" } });
      openErrorModal(
        t("errors.generic", { defaultValue: "Bir hata oluştu." }),
        failureText(error)
      );
      setIsScanning(false);
    }
  };

  const processGeminiResult = (
    apiResult: any,
    imageUri?: string | null,
    offData?: FoodProduct,
    extra?: { labelAllergenNotes?: string[]; label?: { printedName?: string; headings?: string[] }; source?: ScanMethod }
  ) => {
    setProcessingStage(3);
    try {
      const parsedData = parseAnalysisJson(apiResult);

      if (parsedData.product?.isFood === false || !parsedData.details?.ingredients || parsedData.details.ingredients.length === 0) {
        const source: ScanMethod = extra?.source ?? (offData ? "barcode" : activeTab === "text" ? "text" : "photo");
        showEmptyScan(parsedData.product?.isFood === false ? "not_food" : "unreadable", source);
        return;
      }

      // Motor 4: yapay zekanın okuduğu veri + OFF kaydı -> doğrulanmış ProductFacts.
      // Puan, uyum, rozet ve metinler sonuç ekranında bu facts'ten ve güncel profilden üretilir.
      const method = offData ? "barcode" : (activeTab === "text" ? "text" : "camera");
      const lang = i18n.language?.startsWith("tr") ? "tr" : i18n.language?.startsWith("es") ? "es" : "en";
      let region: string | null = null;
      try {
        region = Localization.getLocales?.()?.[0]?.regionCode ?? null;
      } catch {}
      const facts = buildFacts({
        ai: parsedData,
        off: offData || null,
        method,
        region,
        extraStatements: extra?.labelAllergenNotes,
        label: extra?.label,
      });

      const offText = offData?.ingredients ? String(offData.ingredients).trim() : "";
      const details = prepareDetails(parsedData.details, facts, lang);
      details.ingredients_source = offText ? "openfoodfacts" : (activeTab === "text" ? "text" : "pack");

      const result: any = {
        product: {
          ...(parsedData.product || {}),
          name: facts.name,
          brand: facts.brand,
          nutriscore_grade: offData?.nutriscore_grade,
          nutriscore_score: offData?.nutriscore_score,
        },
        details,
        composition: parsedData.composition || [],
        facts,
        engineVersion: ENGINE_VERSION,
      };
      // Eski alanlar (scores, badges, nutrition_facts, keto_analysis, sugar_per_100g) profilsiz kararla doldurulur:
      // sonuç ekranı kendi kararını güncel profille yeniden üretir, bu alanlar eski okuyucular içindir.
      Object.assign(result, legacyFields(facts, buildDecision(facts, [], t)));

      TempStore.setResult(result, imageUri || "", { source: method });
      // Kalan kademeler kapanınca (en fazla 1,4 sn) sonuç açılır: analiz hızlı bitse de akış tamamlanmış görünür.
      waitProcessingDone().then(() => {
        router.push("/product-result");
        setTimeout(() => setIsScanning(false), 500);
      });

    } catch (e) {
      console.error("Parsing Error:", e);
      void reportError("scan", e, { screen: "scan", detail: { method: "parse" } });
      openErrorModal(
        t("errors.analysisFailed"),
        failureText(e)
      );
      setIsScanning(false);
    }
  };

  // Fotoğraf: önce 3.8 Flash etiketi madde madde okur, sonra 3.5 Flash-Lite metin olarak analiz eder.
  // Okuma kesilirse (RECITATION/ağ) fotoğraf tek adımda analiz modeline, o da kesilirse eski 3.1 isteğine gider.
  // getWideImage: çerçeveye kırpılmış kare gönderildiyse, kırpılmamış tam kareyi üreten işlev.
  // Liste çerçeveden taşmışsa okuma kırpılmış karede başarısız olur; o zaman tam kare denenir.
  // Böylece kırpma hiçbir zaman tek başına sonucu belirlemez.
  const analyzeImageWithGemini = async (
    base64Image: string,
    imageUri?: string,
    getWideImage?: () => Promise<Shot | null>,
    // source: kayıt ve açıklama için çekim mi galeri mi. mimeType: galeriden PNG gelebilir (ekran görüntüsü).
    opts?: { source?: "photo" | "gallery"; mimeType?: string }
  ) => {
    const systemPrompt = generateAnalysisPrompt(i18n.language);
    const source = opts?.source ?? "photo";
    const mimeType = imageMimeFor(opts?.mimeType);

    setProcessingStage(1);
    let label = await readIngredientLabel(base64Image, mimeType);
    let wide: Shot | null = null;

    if (label.status !== "ok" && getWideImage) {
      try {
        wide = await getWideImage();
      } catch (err) {
        console.warn("Tam kare hazırlanamadı:", err);
      }
      if (wide) {
        const second = await readIngredientLabel(wide.base64);
        // İki okuma da sonuçsuzsa daha açık olan neden kalır: "gıda var ama liste okunamadı", "gıda yok"tan önce gelir.
        const clearer = label.status === "notFood" && second.status === "notFood" && second.reason === "unreadable";
        if (second.status === "ok" || label.status === "failed" || clearer) label = second;
      }
    }

    // Sonuç ekranında ve geçmişte, analize GİDEN kare görünür: kırpmanın doğru yerden
    // kesip kesmediği cihazda tek bakışta anlaşılır.
    const shownUri = wide?.uri ?? imageUri;
    const imagePart = { inlineData: { mimeType: wide ? "image/jpeg" : mimeType, data: wide?.base64 ?? base64Image } };

    if (label.status === "notFood") {
      showEmptyScan(label.reason, source);
      return;
    }

    setProcessingStage(2);
    if (label.status === "ok") {
      const apiResult = await callGemini(
        endpointFor("analysis"),
        analysisRequest([{ text: `${systemPrompt}\n\n${labelToAnalysisInput(label)}` }]),
        "analysis"
      );
      processGeminiResult(apiResult, shownUri, undefined, {
        labelAllergenNotes: label.allergenNotes,
        label: { printedName: label.productName, headings: label.headings },
        source,
      });
      return;
    }

    console.warn("Label read failed, single-step fallback:", label.reason);
    let apiResult: any = await callGemini(endpointFor("analysis"), analysisRequest([{ text: systemPrompt }, imagePart]), "analysis");
    if (!extractText(apiResult)) {
      apiResult = await callGemini(endpointFor("legacyFallback"), {
        contents: [{ role: "user", parts: [{ text: systemPrompt }, imagePart] }]
      }, "analysis");
    }
    processGeminiResult(apiResult, shownUri, undefined, { source });
  };

  // Kamera penceresi fotoğrafı çekti: çerçeveye kırpılır ve analize gider. Hata (çekim dahil) shotFailed'e düşer.
  const handleShot = async ({ photo, frame, turn }: CameraShot) => {
    setProcessingMode("camera");
    setIsScanning(true);
    setShowCamera(false);

    let framed: Shot | null = null;
    try {
      framed = await cropShot(photo, frame, turn);
    } catch (err) {
      console.warn("Çerçeveye kırpma başarısız, tam kare kullanılıyor:", err);
    }
    if (!framed) framed = await cropShot(photo, null, turn);
    if (!framed) throw new Error("Fotoğraf hazırlanamadı");

    await analyzeImageWithGemini(
      framed.base64,
      framed.uri,
      frame ? () => cropShot(photo, null, turn) : undefined
    );
  };
  const shotFailed = (e: unknown) => {
    console.error("Çekim hatası:", e);
    void reportError("scan", e, { screen: "scan", detail: { method: "photo" } });
    openErrorModal(
      t("errors.generic", { defaultValue: "Bir hata oluştu." }),
      failureText(e)
    );
    setIsScanning(false);
  };

  const handleGalleryPick = async () => {
    if (!checkLimit()) return;

    try {
      const result = await withPickerRetry(() => ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 0.3,
      }));

      if (!result.canceled && result.assets[0].base64) {
        setProcessingMode("camera");
        setIsScanning(true);
        setShowCamera(false); // Modal açıksa kapat

        await analyzeImageWithGemini(result.assets[0].base64, result.assets[0].uri, undefined, {
          source: "gallery",
          mimeType: result.assets[0].mimeType,
        });
      }
    } catch (err) {
      console.error("Galeri Hatası:", err);
      void reportError("scan", err, { screen: "scan", detail: { method: "gallery" } });
      openErrorModal(
        t("errors.imageLoad"),
        failureText(err)
      );
      setIsScanning(false);
    }
  };

  useEffect(() => {
    if (params.autoStart === "true") {
      if (checkLimit()) {
        setShowCamera(true);
        setActiveTab("camera");
      }
    }
  }, [params.autoStart]);

  // Arayüz HER ZAMAN dikey kilitli. Eskiden kamera açılınca kilit açılıyordu; telefonun kendi
  // ekran döndürme kilidi kapalıysa hiçbir şey dönmüyor, açıksa arayüz dönüp çerçeve bozuluyordu.
  // Artık dönen tek şey çekim çerçevesi ve yazılar: telefonun fiziksel tutuşu yerçekiminden okunur,
  // böylece kilit açık da olsa kapalı da olsa kamera aynı davranır.
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
  }, []);

  if (isScanning) {
    return (
      <ProcessingView
        mode={processingMode}
        stage={processingStage}
        onDone={() => finishResolver.current?.()}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.content}>

        {/* 1. Header: Sabit Üstte */}
        <Header onHistoryPress={() => { haptics.impactLight(); openSidebar(); }} />

        {/* 2. Orta Alan: Hero ve Kart'ı kapsar ve ortalar — klavye açılınca input'lar görünür kalsın diye ScrollView */}
        <ScrollView
          ref={scrollRef}
          // marginHorizontal:-20, content'in paddingHorizontal:20'sini iptal eder →
          // ScrollView tam ekran genişliği olur. Kart, contentContainer'ın
          // paddingHorizontal:20'siyle 20px içeride kalır; böylece kartın gölgesi
          // ScrollView'un İÇİNDE render olur ve yanlardan kırpılmaz (bıçak-gölge fix).
          style={{ flex: 1, marginHorizontal: -20 }}
          contentContainerStyle={[styles.centerContainer, { paddingBottom: homeBottomPad, gap: layout.gap }]}
          onLayout={(e) => setViewportH(e.nativeEvent.layout.height)}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Hero
            lockup={layout.lockup}
            inlineWidth={layout.inlineWidth}
            gap={layout.gap}
            markSize={layout.mark}
            wordmarkWidth={layout.word}
            showSubheadline={layout.showSub}
            showHeadline={layout.showHeadline}
          />

          {/* Tek dokunuş eylemleri: sekme yok, her tarama yolu görünür ve tek dokunuşla açılır. */}
          <View style={styles.actions}>
            <View {...scanTarget}>
              <ScanActionCard
                height={layout.scanCardH}
                title={t("home.actions.scanIngredients")}
                hint={t("home.actions.scanHint", { defaultValue: "Paketteki içindekiler listesinin fotoğrafını çek" })}
                active={isFocused && !showCamera && !showTypeSheet}
                onPress={() => openCamera("camera")}
              />
            </View>
            <View {...tabsTarget} style={styles.tileRow}>
              <ActionTile
                tone="dark"
                icon="barcode-outline"
                label={t("home.tabs.barcode")}
                height={layout.tileH}
                onPress={() => openCamera("barcode")}
              />
              <ActionTile
                icon="images-outline"
                label={t("home.tiles.gallery", { defaultValue: "Galeri" })}
                height={layout.tileH}
                onPress={openGallery}
              />
              <ActionTile
                icon="create-outline"
                label={t("home.tiles.type", { defaultValue: "Yazarak" })}
                height={layout.tileH}
                onPress={() => {
                  setTypeMode("text");
                  setShowTypeSheet(true);
                }}
              />
            </View>
          </View>

          {lastScan && layout.spare >= layout.gap + LAST_SCAN_STRIP_SPACE ? (
            <LastScanStrip item={lastScan} onPress={openLastScan} />
          ) : null}
        </ScrollView>
        {/* 2. Kamera penceresi (sonuç ekranındaki besin tablosu ekleme de aynı pencereyi kullanır) */}
        <ScanCamera
          visible={showCamera}
          mode={activeTab === "camera" ? "photo" : "barcode"}
          topInset={insets.top}
          busy={isScanning}
          onClose={() => setShowCamera(false)}
          onShot={handleShot}
          onShotError={shotFailed}
          onGallery={handleGalleryPick}
          onBarcodeScanned={handleCameraBarcodeScanned}
        />

        {/*3. Ürün Bulunamadı Modalı */}
        <Modal
          visible={showNotFoundModal}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowNotFoundModal(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalIconContainer}>
                <Ionicons name="alert-circle" size={48} color={colors.warning} />
              </View>
              <Text style={styles.modalTitle}>
                {t("scan.notFoundTitle")}
              </Text>
              <Text style={styles.modalText}>
                {t("scan.notFoundDesc")}
              </Text>

              <View style={styles.modalButtons}>
                <Pressable
                  style={[styles.modalButton, styles.modalButtonSecondary]}
                  onPress={() => setShowNotFoundModal(false)}
                >
                  <Text style={styles.modalButtonTextSecondary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("common.cancel")}</Text>
                </Pressable>

                <Pressable
                  style={[styles.modalButton, styles.modalButtonPrimary]}
                  onPress={() => {
                    setShowNotFoundModal(false);
                    setActiveTab("camera"); // Tab değiştir
                    setTimeout(() => setShowCamera(true), 300); // Kamerayı aç (hafif gecikme ile)
                  }}
                >
                  <Text style={styles.modalButtonTextPrimary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("home.actions.scanIngredients")}</Text>
                  <Ionicons name="camera" size={18} color={colors.white} />
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      </View >
      <LimitWarningModal
        visible={showLimitModal}
        onClose={() => setShowLimitModal(false)}
        onGoPremium={() => {
          setShowLimitModal(false);
          setShowPaywall(true);
        }}
        stats={usageStats}
        user={{
          ...userProfile,
          familyMembers: familyMembers
        }}
      />
      <PaywallModal
        visible={showPaywall}
        onClose={() => setShowPaywall(false)}
      />
      <TypeEntrySheet
        visible={showTypeSheet}
        mode={typeMode}
        onModeChange={setTypeMode}
        text={textInput}
        onTextChange={setTextInput}
        barcode={barcodeInput}
        onBarcodeChange={setBarcodeInput}
        onClose={() => setShowTypeSheet(false)}
        onSubmit={submitTyped}
      />
      <Modal
        visible={showInvalidScanModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowInvalidScanModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { paddingTop: 32 }]}>

            {/* 1. Yeni Animasyonlu Grafik */}
            <ScanFailGraphic />

            {/* 2. Başlık ve Açıklama */}
            <Text style={[styles.modalTitle, { marginTop: 16, color: colors.secondary }]}>
              {t("scan.invalidScanTitle", { defaultValue: "Hmm, Gıda Bulunamadı" })}
            </Text>

            <Text style={[styles.modalText, { marginBottom: 32, maxWidth: '85%' }]}>
              {invalidReason === "unreadable"
                ? t("scan.listUnreadableDesc", { defaultValue: "İçindekiler listesi okunamadı. Listeyi çerçeveye al, biraz yaklaş ve iyi ışıkta tekrar çek." })
                : t("scan.invalidScanDesc", { defaultValue: "Görüntüde okunabilir bir gıda içeriği tespit edilemedi. Işık açısını değiştirip tekrar deneyebilirsin." })}
            </Text>

            {/* 3. Butonlar */}
            <View style={styles.modalButtons}>
              <Pressable
                style={[styles.modalButton, styles.modalButtonSecondary]}
                onPress={() => setShowInvalidScanModal(false)}
              >
                <Text style={styles.modalButtonTextSecondary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {t("common.cancel", { defaultValue: "Vazgeç" })}
                </Text>
              </Pressable>

              {/* Simgeli ve uzun yazılı düğme daha geniş: büyük yazı boyutunda "Tekrar Deneyin" tam boyda sığar. */}
              <Pressable
                style={[styles.modalButton, styles.modalButtonPrimary, { flex: 1.5 }]}
                onPress={() => {
                  setShowInvalidScanModal(false);
                  if (activeTab === "camera") {
                    setTimeout(() => setShowCamera(true), 300);
                  }
                }}
              >
                <Ionicons name="refresh" size={18} color={colors.white} />
                <Text style={styles.modalButtonTextPrimary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                  {t("common.tryAgain", { defaultValue: "Tekrar Dene" })}
                </Text>
              </Pressable>
            </View>

          </View>
        </View>
      </Modal>
      <Modal
        visible={showErrorModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowErrorModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalIconContainer}>
              <Ionicons name="alert-circle" size={48} color={colors.warning} />
            </View>
            <Text style={styles.modalTitle}>{errorTitle}</Text>
            <Text style={[styles.modalText, { marginBottom: 24 }]}>{errorDescription}</Text>
            <View style={styles.modalButtons}>
              <Pressable
                style={[styles.modalButton, styles.modalButtonPrimary]}
                onPress={() => setShowErrorModal(false)}
              >
                <Text style={styles.modalButtonTextPrimary} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{t("common.ok", { defaultValue: "Tamam" })}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView >
  );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    flex: 1,
    paddingHorizontal: 20,
  },
  actions: {
    gap: 10,
  },
  tileRow: {
    flexDirection: "row",
    gap: 10,
  },
  centerContainer: {
    flexGrow: 1,
    justifyContent: "center",
    gap: 40,
    paddingBottom: 20,
    paddingHorizontal: 20,
  },
  scanCard: {
    backgroundColor: colors.card,
    borderRadius: Radii.sheet - 2,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: isDark ? colors.border : "rgba(42,31,24,0.06)",
    ...shadow("md", isDark),
    width: "100%",
  },
  // Kompakt düzen (küçük ekran). Kazanç lib/heroLayout.ts COMPACT_CARD_SAVING ile uyumlu:
  // kart dolgusu 4 + içerik üstü 6 + düğme üstü 8 + düğme (yan yana simge) ~50 + ayraç 8 = ~76.
  scanCardCompact: {
    padding: 14,
  },
  dynamicContentCompact: {
    marginTop: 10,
  },
  // Gölge dış katmanda, kırpma içteki geçişte (iOS'ta overflow:hidden gölgeyi de keser).
  mainButtonWrapper: {
    marginTop: 16,
    borderRadius: Radii.card - 2,
    ...(isDark ? null : { shadowColor: colors.primaryDeep, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 14 }),
  },
  mainButtonWrapperCompact: {
    marginTop: 8,
  },
  mainButtonSlot: {
    marginTop: 16,
  },
  mainButtonNoMargin: {
    marginTop: 0,
  },
  mainButtonPressed: {
    transform: [{ scale: 0.98 }],
  },
  mainButton: {
    borderRadius: Radii.card - 2,
    overflow: "hidden",
    paddingVertical: 22,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  mainButtonCompact: {
    flexDirection: "row",
    paddingVertical: 16,
    paddingHorizontal: 16,
    gap: 10,
  },
  mainButtonText: {
    fontSize: 17,
    fontWeight: "700",
    color: colors.white,
    textAlign: "center",
    width: "100%",
  },
  mainButtonTextCompact: {
    width: "auto",
    flexShrink: 1,
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 14,
  },
  dividerCompact: {
    marginVertical: 10,
  },
  secondaryPressed: {
    opacity: 0.85,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.gray[200],
  },
  dividerText: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.gray[400],
    marginHorizontal: 12,
  },
  secondaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.gray[100],
    borderRadius: 12,
    paddingVertical: 14,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.gray[600],
  },
  dynamicContent: {
    marginTop: 16,
  },
  inputField: {
    backgroundColor: colors.gray[100],
    borderRadius: 16,
    padding: 16,
    fontSize: 16,
    color: colors.secondary,
    borderWidth: 1,
    borderColor: colors.gray[200],
  },
  textArea: {
    height: 120,
  },
  disclaimerText: {
    fontSize: 11,
    color: colors.gray[400],
    textAlign: "center",
    marginTop: 8,
  },
  inputRow: {
    flexDirection: "row",
    gap: 12,
  },
  smallInput: {
    flex: 1,
    backgroundColor: colors.gray[100],
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 50,
    fontSize: 15,
    borderWidth: 1,
    borderColor: colors.gray[200],
    color: colors.secondary,
  },
  smallSearchButton: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  slimButton: {
    backgroundColor: isDark ? colors.primary : colors.secondary,
    borderRadius: 12,
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  slimButtonText: {
    color: colors.white,
    fontWeight: "600",
    fontSize: 15,
  },
  // Input UX Stilleri
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.gray[100],
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.gray[200],
    paddingRight: 10,
  },
  inputWithIcon: {
    flex: 1,
    height: 48,
    paddingHorizontal: 16,
    fontSize: 15,
    color: colors.secondary,
  },
  clearIcon: {
    padding: 4,
  },
  textAreaWrapper: {
    flexDirection: 'row',
    backgroundColor: colors.gray[100],
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.gray[200],
    padding: 4,
  },
  clearIconTopRight: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 10,
    backgroundColor: colors.gray[100],
    borderRadius: 10,
  },

  // Modal Stilleri
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    backgroundColor: colors.card,
    borderRadius: 24,
    padding: 18,
    width: '90%',
    maxWidth: 400,
    alignItems: 'center',
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.15,
    shadowRadius: 24,
    elevation: 10,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.secondary,
    marginBottom: 8,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  modalText: {
    fontSize: 15,
    color: colors.gray[500],
    textAlign: 'center',
    lineHeight: 22,
    fontWeight: '500',
  },
  modalIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(255, 152, 0, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  modalButton: {
    flex: 1,
    paddingVertical: 14,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  modalButtonPrimary: {
    backgroundColor: colors.primary,
  },
  modalButtonSecondary: {
    backgroundColor: colors.gray[100],
  },
  // flexShrink: yazı simgeyle birlikte düğmeye sığmazsa küçülür, düğmenin dışına taşmaz.
  modalButtonTextPrimary: {
    color: colors.white,
    fontWeight: '600',
    fontSize: 15,
    flexShrink: 1,
    textAlign: 'center',
  },
  modalButtonTextSecondary: {
    color: colors.gray[600],
    fontWeight: '600',
    fontSize: 15,
    flexShrink: 1,
    textAlign: 'center',
  },
});



