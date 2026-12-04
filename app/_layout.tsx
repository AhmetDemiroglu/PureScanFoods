import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Stack, useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { I18nextProvider } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  requestTrackingPermissionsAsync,
  getTrackingPermissionsAsync,
  PermissionStatus,
} from "expo-tracking-transparency";
import i18n from "../lib/i18n";
import { AuthProvider } from "../context/AuthContext";
import { UserProvider } from "../context/UserContext";
import { GuruProvider } from "../context/GuruContext";
import { preloadAds } from "../lib/admob";
import { AgreementScreen } from "../components/ui/AgreementScreen";
import UpdateGate from "../components/ui/UpdateGate";
import PendingPromoConfirm from "../components/ui/PendingPromoConfirm";
import { ThemeProvider, useTheme } from "../context/ThemeContext";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import AnimatedSplash from "../components/brand/AnimatedSplash";
import { TourProvider } from "../components/tour/TourContext";
import { ShellProvider } from "../context/ShellContext";
import { WheelProvider } from "../context/WheelContext";
import AppShellSidebar from "../components/shell/AppShellSidebar";
import ErrorBoundary from "../components/ui/ErrorBoundary";
import PushOptInSheet from "../components/ui/PushOptInSheet";
import { configurePush, linkOf, markUiSettled } from "../lib/push";
import { installGlobalErrorHandler } from "../lib/telemetry";

// Yakalanmamış hatalar kaydedilir; ön plandaki bildirimler görünür olur. İzin burada İSTENMEZ.
installGlobalErrorHandler();
configurePush();

// Yerel açılış ekranı, hareketli açılışın ilk karesi çizilene kadar kalır (geçiş görünmesin).
SplashScreen.preventAutoHideAsync().catch(() => {});
// Hareketli açılış ilk karesi yerel ekranla aynı: solarak kapanma yerine anında kapansın
// (Android varsayılanı 400 ms solma, o sırada sabit logo hareketli çubuğun üstünde kalıyordu).
SplashScreen.setOptions({ duration: 0, fade: false });

const APP_ONBOARDING_ACCEPTED_KEY = "@app_onboarding_disclaimer_accepted_v1";
export const ATT_STATUS_KEY = "@purescan_att_status";

// ATT sistem dialogu YALNIZCA uygulama "active" durumdayken ve ekranda başka bir
// modal geçiş halinde değilken gösterilir. Onboarding modal'ı kapanırken ATT
// istenirse iOS dialogu sessizce düşürür (Apple 2.1 reddinin sebebi buydu).
// Bu helper: app active olana kadar bekler + modal'ın tam kapanması için kısa gecikme verir.
function waitForActiveAndSettle(delayMs = 700): Promise<void> {
  return new Promise((resolve) => {
    const settle = () => setTimeout(resolve, delayMs);
    if (AppState.currentState === "active") {
      settle();
      return;
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        sub.remove();
        settle();
      }
    });
  });
}

// iOS App Tracking Transparency: izin durumunu sor ve AsyncStorage'a yansıt.
// AdMob bu değeri okur ve personalized ad isteğini buna göre ayarlar.
async function ensureTrackingDecision(): Promise<void> {
  if (Platform.OS !== "ios") return;

  try {
    const current = await getTrackingPermissionsAsync();
    let status = current.status;

    if (current.canAskAgain && status === PermissionStatus.UNDETERMINED) {
      // App active + modal tam kapandıktan sonra iste, yoksa dialog hiç görünmez.
      await waitForActiveAndSettle();
      const result = await requestTrackingPermissionsAsync();
      status = result.status;
    }

    const persisted =
      status === PermissionStatus.GRANTED ? "granted" : "denied";
    await AsyncStorage.setItem(ATT_STATUS_KEY, persisted);
  } catch (err) {
    if (__DEV__) console.warn("[ATT] tracking decision failed:", err);
  }
}

function AppShell() {
  const [hasAcceptedDisclaimer, setHasAcceptedDisclaimer] = useState<
    boolean | null
  >(null);
  const [splashDone, setSplashDone] = useState(false);
  // Kullanım turu ATT kararından sonra başlar; ikisi aynı anda ekrana gelmesin.
  const [trackingSettled, setTrackingSettled] = useState(false);
  // Bildirim onay ekranı takip izninden sonra, tanıtım turundan önce gelir: üçü aynı anda ekrana çıkmaz.
  const [pushOptInSettled, setPushOptInSettled] = useState(false);
  const { isDark, isReady } = useTheme();

  // Custom fontlar runtime'da yüklenir (prebuild gerekmez). Türkçe tam destekli.
  const [fontsLoaded] = useFonts({
    "Inter-Regular": require("../assets/fonts/Inter-Regular.ttf"),
    "Inter-Medium": require("../assets/fonts/Inter-Medium.ttf"),
    "Inter-SemiBold": require("../assets/fonts/Inter-SemiBold.ttf"),
    "Inter-Bold": require("../assets/fonts/Inter-Bold.ttf"),
    // Logodaki "PureScan" yazısının yazı tipi (OFL). Başlık ve büyük rakamlar için.
    "DMSerifDisplay-Regular": require("../assets/fonts/DMSerifDisplay-Regular.ttf"),
  });

  useEffect(() => {
    preloadAds();
  }, []);

  // Bildirime dokunulunca taşıdığı ekran açılır. Uygulama kapalıyken dokunulan bildirim (soğuk açılış)
  // açılış animasyonu bittikten sonra işlenir; aynı bildirim iki kez açılmaz.
  const router = useRouter();
  useEffect(() => {
    if (!splashDone || hasAcceptedDisclaimer !== true) return;
    let handled = "";
    const open = (response: Notifications.NotificationResponse | null | undefined) => {
      const id = response?.notification?.request?.identifier || "";
      const link = linkOf(response);
      if (!link || (id && id === handled)) return;
      handled = id;
      try {
        router.push(link as any);
      } catch {
        // Tanınmayan yol: uygulama olduğu ekranda kalır.
      }
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [splashDone, hasAcceptedDisclaimer, router]);

  useEffect(() => {
    let mounted = true;

    AsyncStorage.getItem(APP_ONBOARDING_ACCEPTED_KEY)
      .then(async (value) => {
        if (!mounted) return;
        const accepted = value === "true";
        setHasAcceptedDisclaimer(accepted);
      })
      .catch(() => {
        if (!mounted) return;
        setHasAcceptedDisclaimer(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  // ATT izni yalnız açılış animasyonu bittikten sonra ve onboarding kabul edilmişse sorulur:
  // iOS, ekranda geçiş varken gelen ATT dialogunu sessizce düşürüyor (Apple 2.1 reddi).
  useEffect(() => {
    if (splashDone && hasAcceptedDisclaimer === true) {
      ensureTrackingDecision().finally(() => setTrackingSettled(true));
    }
  }, [splashDone, hasAcceptedDisclaimer]);

  // Bildirim izni ve kurulum kaydı bu işaretten sonra çalışır (context/AuthContext.tsx).
  useEffect(() => {
    if (splashDone && hasAcceptedDisclaimer === true && trackingSettled) markUiSettled();
  }, [splashDone, hasAcceptedDisclaimer, trackingSettled]);

  const handleOnboardingAccept = () => {
    // Ekran ANINDA kapanır, kayıt arkada yazılır (depolama yavaşken düğme tepkisiz kalmasın).
    // ATT izni yukarıdaki effect ile sorulur (kullanıcı uygulama bağlamını anladıktan sonra).
    setHasAcceptedDisclaimer(true);
    AsyncStorage.setItem(APP_ONBOARDING_ACCEPTED_KEY, "true").catch(() => {});
  };

  const appReady = isReady && fontsLoaded;

  const splash = splashDone ? null : (
    <AnimatedSplash
      ready={appReady}
      onFirstFrame={() => {
        // İki kare bekle: SVG'ler çizilmeden yerel ekran kalkarsa boş bir kare görünür.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            SplashScreen.hideAsync().catch(() => {});
          }),
        );
      }}
      onFinish={() => setSplashDone(true)}
    />
  );

  // Açılış bileşeni ağaçta hep aynı yerde durur; uygulama hazır olunca yeniden mount olup baştan başlamaz.
  return (
    <>
      {appReady && (
        <TourProvider gateOpen={splashDone && hasAcceptedDisclaimer === true && trackingSettled && pushOptInSettled}>
          <AppShellSidebar>
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="(tabs)" options={{ gestureEnabled: false }} />
              <Stack.Screen
                name="product-result"
                options={{
                  gestureEnabled: true,
                  gestureDirection: "horizontal",
                  animation: "slide_from_right",
                }}
              />
              <Stack.Screen
                name="compare"
                options={{
                  gestureEnabled: true,
                  gestureDirection: "horizontal",
                  animation: "slide_from_right",
                }}
              />
            </Stack>
          </AppShellSidebar>
          <AgreementScreen
            visible={splashDone && hasAcceptedDisclaimer === false}
            onAccept={handleOnboardingAccept}
          />
          {/* Sürüm kapısı: açılış bittikten sonra bakar; zorunluysa her şeyin üstünde kalır. */}
          <UpdateGate active={splashDone} />
          <PendingPromoConfirm />
          <PushOptInSheet
            ready={splashDone && hasAcceptedDisclaimer === true && trackingSettled}
            onSettled={() => setPushOptInSettled(true)}
          />
        </TourProvider>
      )}
      <StatusBar style={splashDone ? (isDark ? "light" : "dark") : "dark"} />
      {splash}
    </>
  );
}

// AppShell artık AppShellSidebar (X-style history slide-over) ile sarılıdır.

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary>
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <AuthProvider>
            <WheelProvider>
            <UserProvider>
              <GuruProvider>
                <ShellProvider>
                  <AppShell />
                </ShellProvider>
              </GuruProvider>
            </UserProvider>
            </WheelProvider>
          </AuthProvider>
        </ThemeProvider>
      </I18nextProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}
