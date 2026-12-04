// Push bildirimleri (Expo Push). Token sunucuda installs/{kurulum} belgesinde durur (lib/telemetry.ts syncInstall).
// İzin açık istenir (sessiz ya da geçici izin değil) ve yalnız kullanıcı bir düğmeye bastığında:
// bildirim onay ekranındaki "Bildirimleri aç" (components/ui/PushOptInSheet.tsx) ya da Ayarlar'daki anahtar.
// Uygulama kendiliğinden, arka planda izin penceresi AÇMAZ.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { parseOptInState, type OptInState } from "./pushOptIn";

const ASKED_KEY = "@purescan_push_asked";
const OPT_IN_KEY = "@purescan_push_optin";
const MARKETING_KEY = "@purescan_push_marketing";

/** Kampanya ve duyuru bildirimi onayı. Varsayılan KAPALI: kullanıcı Ayarlar'dan açıkça açar (App Store kuralı 4.5.4).
 * Sistem bildirim izni bundan ayrıdır; hesap ve hizmet bildirimleri bu onaya bağlı değildir. */
export async function getMarketingConsent(): Promise<boolean> {
    return (await AsyncStorage.getItem(MARKETING_KEY).catch(() => null)) === "1";
}
export async function setMarketingConsent(value: boolean): Promise<void> {
    await AsyncStorage.setItem(MARKETING_KEY, value ? "1" : "0").catch(() => {});
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PushState = { token: string | null; denied: boolean };

// Arayüz hazır işareti: açılış animasyonu bitti, sözleşme kabul edildi, takip izni (ATT) kararı verildi.
// Bildirim izni penceresi bundan ÖNCE açılmaz: iOS aynı anda iki sistem penceresinden birini sessizce düşürür.
let uiSettled = false;
const settledWaiters: Array<() => void> = [];
export function markUiSettled(): void {
    if (uiSettled) return;
    uiSettled = true;
    settledWaiters.splice(0).forEach((fn) => fn());
}
export function whenUiSettled(): Promise<void> {
    return uiSettled ? Promise.resolve() : new Promise((resolve) => settledWaiters.push(resolve));
}

/** Ön plandayken gelen bildirim de görünür. Uygulama açılışında bir kez çağrılır. */
export function configurePush(): void {
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
        }),
    });
    if (Platform.OS === "android") {
        Notifications.setNotificationChannelAsync("default", {
            name: "PureScan Foods",
            importance: Notifications.AndroidImportance.DEFAULT,
            lightColor: "#F2600C",
        }).catch(() => {});
    }
}

function projectId(): string | null {
    const id = (Constants.expoConfig?.extra as any)?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
    return typeof id === "string" && UUID_RE.test(id) ? id : null;
}

async function tokenIfGranted(): Promise<string | null> {
    const id = projectId();
    // Proje kimliği yoksa token üretilmez (çökme yerine sessiz geçiş).
    if (!id) return null;
    const res = await Notifications.getExpoPushTokenAsync({ projectId: id });
    return typeof res?.data === "string" ? res.data : null;
}

/** İzin verilmişse token'ı döner, izin İSTEMEZ. Her açılışta güvenle çağrılır. */
export async function currentPushState(): Promise<PushState> {
    try {
        const perm = await Notifications.getPermissionsAsync();
        if (perm.granted) return { token: await tokenIfGranted(), denied: false };
        return { token: null, denied: perm.status === "denied" };
    } catch {
        return { token: null, denied: false };
    }
}

/** İzin penceresini açar (daha önce sorulmadıysa ve sistem izin veriyorsa). Sonuçtaki token'ı döner. */
export async function askPushPermission(): Promise<PushState> {
    try {
        const perm = await Notifications.getPermissionsAsync();
        if (perm.granted) return { token: await tokenIfGranted(), denied: false };
        if (!perm.canAskAgain) return { token: null, denied: true };
        await AsyncStorage.setItem(ASKED_KEY, "1").catch(() => {});
        const next = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
        if (next.granted) return { token: await tokenIfGranted(), denied: false };
        return { token: null, denied: true };
    } catch {
        return { token: null, denied: false };
    }
}

/** Bildirim onay ekranının durumu (lib/pushOptIn.ts). */
export async function loadOptInState(): Promise<OptInState | null> {
    return parseOptInState(await AsyncStorage.getItem(OPT_IN_KEY).catch(() => null));
}
export async function saveOptInState(state: OptInState): Promise<void> {
    await AsyncStorage.setItem(OPT_IN_KEY, JSON.stringify(state)).catch(() => {});
}

/** Bildirimin taşıdığı uygulama içi yol. Yalnız "/" ile başlayan yol kabul edilir. */
export function linkOf(response: Notifications.NotificationResponse | null | undefined): string | null {
    const link = (response?.notification?.request?.content?.data as any)?.link;
    return typeof link === "string" && /^\/[A-Za-z0-9_()\-/?=&.%]{0,180}$/.test(link) ? link : null;
}
