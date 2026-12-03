/* Bağlantı ziyareti ve mağaza tıklaması sayacı.
 * Kişisel veri saklanmaz: IP, çerez, tarayıcı kimliği yok. Yalnız gün + anahtar + olay sayısı tutulur.
 *   link_hits/{gün}_{ANAHTAR}   { day, key, visit, preview, store_ios, store_android }
 * Anahtar kampanya kodu ya da kaynak etiketidir (SITE, LANDING, SHARE gibi). */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { istanbulDay } from "./usage";

export type HitEvent = "visit" | "preview" | "store_ios" | "store_android";

export const APP_STORE_URL = "https://apps.apple.com/app/id6778348937";
export const PLAY_URL = "https://play.google.com/store/apps/details?id=com.purescan.foods";

/** Bağlantı önizlemesi çeken robotlar ve tarayıcılar: ziyaret sayılmaz, "preview" sayılır. */
const BOT_RE = /bot|crawl|spider|preview|facebookexternalhit|whatsapp|telegram|slack|discord|twitter|linkedin|pinterest|skype|embedly|quora|vkshare|headless|lighthouse|curl|wget|python|okhttp|go-http|java\/|axios|node-fetch|monitor|uptime/i;

export function isBot(userAgent: unknown): boolean {
    const ua = typeof userAgent === "string" ? userAgent : "";
    return ua.length < 12 || BOT_RE.test(ua);
}

/** Anahtar yalnız harf, rakam, alt çizgi ve tire içerir, en çok 32 karakter. Geçersizse "DIRECT". */
export function cleanKey(raw: unknown): string {
    const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    return /^[A-Z0-9_-]{1,32}$/.test(s) ? s : "DIRECT";
}

export async function recordHit(db: Firestore, key: string, event: HitEvent): Promise<void> {
    const day = istanbulDay();
    await db.doc(`link_hits/${day}_${key}`).set(
        { day, key, [event]: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
    );
}

/** Play bağlantısına kaynak etiketi eklenir (Play konsolundaki edinme raporunda görünür). */
export function storeUrl(platform: "ios" | "android", key: string): string {
    if (platform === "ios") return APP_STORE_URL;
    return `${PLAY_URL}&referrer=${encodeURIComponent(`utm_source=${key.toLowerCase()}&utm_medium=link`)}`;
}
