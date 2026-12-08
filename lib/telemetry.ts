// Uygulamanın sunucuya gönderdiği izleme kayıtları: kurulum (günde bir) ve hata.
// Hiçbir çağrı kullanıcı akışını bozmaz: hata olursa sessizce geçilir.
// Kişisel içerik gönderilmez: cihaz kimliği sunucuda karmaya çevrilir, tarama içeriği kayda girmez.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import { getLocales } from "expo-localization";
import { httpsCallable } from "firebase/functions";
import { Platform } from "react-native";
import { auth, functions } from "./firebase";
import i18n from "./i18n";

const INSTALL_ID_KEY = "@purescan_install_id";
const INSTALL_SYNC_KEY = "@purescan_install_sync";

const registerInstallFn = httpsCallable(functions, "registerInstall");
const reportErrorFn = httpsCallable(functions, "reportError");
const unregisterPushFn = httpsCallable(functions, "unregisterPush");
const deleteMyTelemetryFn = httpsCallable(functions, "deleteMyTelemetry");

let installIdCache: string | null = null;

/** Kurulum kimliği: uygulama silinince AsyncStorage ile birlikte silinir, yeniden kurulumda yenisi üretilir. */
export async function getInstallId(): Promise<string> {
    if (installIdCache) return installIdCache;
    let id = await AsyncStorage.getItem(INSTALL_ID_KEY).catch(() => null);
    if (!id) {
        id = Crypto.randomUUID();
        await AsyncStorage.setItem(INSTALL_ID_KEY, id).catch(() => {});
    }
    installIdCache = id;
    return id;
}

function appInfo() {
    return {
        platform: Platform.OS,
        appVersion: Application.nativeApplicationVersion || "",
        build: Application.nativeBuildVersion || "",
    };
}

const today = () => new Date().toISOString().slice(0, 10);

export interface InstallSyncOptions {
    deviceId: string | null;
    premium: boolean;
    /** Verilirse sunucuya yazılır. null: dokunulmaz. */
    pushToken?: string | null;
    /** Kullanıcı bildirimi kapattıysa sunucudaki token silinir. */
    pushOff?: boolean;
    /** Kampanya ve duyuru bildirimi onayı (Ayarlar'daki anahtar). */
    marketing?: boolean;
    /** Bildirim onay ekranının durumu (panelde kaç kişinin kabul ya da ret ettiğini görmek için). */
    optIn?: { status: string; asks: number } | null;
}

/** Kurulum kaydı. Aynı gün, aynı kullanıcı, aynı sürüm ve aynı bildirim durumunda yeniden gönderilmez. */
export async function syncInstall(opts: InstallSyncOptions): Promise<void> {
    try {
        const user = auth.currentUser;
        if (!user) return;
        const info = appInfo();
        if (info.platform !== "ios" && info.platform !== "android") return;
        const installId = await getInstallId();
        const stamp = [today(), user.uid, info.appVersion, info.build, opts.premium ? "p" : "f", opts.pushToken ? opts.pushToken.slice(-12) : opts.pushOff ? "off" : "-", opts.marketing ? "m" : "n", opts.optIn ? `${opts.optIn.status}${opts.optIn.asks}` : "-"].join("|");
        const last = await AsyncStorage.getItem(INSTALL_SYNC_KEY).catch(() => null);
        if (last === stamp) return;
        const locale = getLocales()[0];
        await registerInstallFn({
            installId,
            deviceId: opts.deviceId || undefined,
            ...info,
            osVersion: String(Platform.Version ?? ""),
            lang: (i18n.language || locale?.languageCode || "").slice(0, 2),
            region: locale?.regionCode || "",
            model: Platform.OS === "android" ? String((Platform.constants as any)?.Model || "") : "",
            premium: opts.premium,
            pushToken: opts.pushToken || undefined,
            pushOff: opts.pushOff === true,
            marketing: opts.marketing === true,
            pushOptIn: opts.optIn?.status || undefined,
            pushOptInAsks: opts.optIn?.asks || undefined,
        });
        await AsyncStorage.setItem(INSTALL_SYNC_KEY, stamp).catch(() => {});
    } catch (e) {
        if (__DEV__) console.warn("[telemetry] syncInstall:", e);
    }
}

/** Çıkışta çağrılır: bu kurulumun bildirim token'ı sunucudan silinir. */
export async function dropPushRegistration(): Promise<void> {
    try {
        await unregisterPushFn({ installId: await getInstallId() });
        await AsyncStorage.removeItem(INSTALL_SYNC_KEY).catch(() => {});
    } catch (e) {
        if (__DEV__) console.warn("[telemetry] dropPushRegistration:", e);
    }
}

/** Hesap silinmeden önce çağrılır: kullanıcıya bağlı kurulum, hata ve kullanım kayıtları silinir. */
export async function deleteMyTelemetry(): Promise<void> {
    try {
        await deleteMyTelemetryFn({});
        await AsyncStorage.removeItem(INSTALL_SYNC_KEY).catch(() => {});
    } catch (e) {
        if (__DEV__) console.warn("[telemetry] deleteMyTelemetry:", e);
    }
}

export type ErrorKind = "js" | "fatal" | "scan" | "scan_empty" | "ai" | "network" | "purchase" | "push";

const MAX_PER_SESSION = 12;
let sent = 0;
const seen = new Set<string>();

/** Hata kaydı. Oturum başına en çok 12 kayıt, aynı ileti bir kez gönderilir. Sunucuda da günlük sınır vardır. */
export async function reportError(kind: ErrorKind, error: unknown, extra?: { screen?: string; fatal?: boolean; detail?: Record<string, unknown> }): Promise<void> {
    try {
        if (__DEV__) return;
        if (!auth.currentUser || sent >= MAX_PER_SESSION) return;
        const err = error as { message?: unknown; stack?: unknown; code?: unknown } | null;
        const message = String(err?.message ?? error ?? "").slice(0, 500);
        if (!message) return;
        const key = `${kind}:${message.slice(0, 120)}`;
        if (seen.has(key)) return;
        seen.add(key);
        sent++;
        await reportErrorFn({
            kind,
            message,
            stack: typeof err?.stack === "string" ? err.stack.slice(0, 4000) : "",
            screen: extra?.screen || "",
            fatal: extra?.fatal === true,
            installId: await getInstallId(),
            ...appInfo(),
            extra: { ...(extra?.detail || {}), code: typeof err?.code === "string" ? err.code : undefined, lang: i18n.language },
        });
    } catch {
        // Hata kaydı da düşerse yapacak bir şey yok.
    }
}

const EMPTY_SCAN_TEXT = {
    not_food: "Sonuçsuz tarama: görüntüde gıda ürünü bulunamadı",
    unreadable: "Sonuçsuz tarama: içindekiler listesi okunamadı",
} as const;

/**
 * Sonuçsuz biten tarama: hata fırlamadı ama kullanıcı sonuç alamadı ("Analiz Yapılamadı" penceresi).
 * Eskiden hiç kaydedilmiyordu, bu yüzden panelde görünmüyordu. Yalnız neden ve yöntem gider, tarama içeriği gitmez.
 * Oturum başına her neden bir kez kaydedilir (reportError aynı iletiyi tekrar göndermez).
 */
export function reportEmptyScan(reason: keyof typeof EMPTY_SCAN_TEXT, method: string, detail?: Record<string, unknown>): void {
    void reportError("scan_empty", { message: `${EMPTY_SCAN_TEXT[reason]} (${method})` }, { screen: "scan", detail: { ...(detail || {}), method, reason } });
}

let globalHandlerInstalled = false;

/** Yakalanmamış JS hatalarını kaydeder, sonra React Native'in kendi işleyicisine devreder. */
export function installGlobalErrorHandler(): void {
    if (globalHandlerInstalled) return;
    globalHandlerInstalled = true;
    const utils = (globalThis as any).ErrorUtils;
    if (!utils?.getGlobalHandler || !utils?.setGlobalHandler) return;
    const previous = utils.getGlobalHandler();
    utils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
        void reportError(isFatal ? "fatal" : "js", error, { fatal: isFatal === true });
        if (typeof previous === "function") previous(error, isFatal);
    });
}
