/* Push bildirim gönderimi (Expo Push API).
 * Token kaynağı installs/{kurulum} belgeleridir (pushToken, lang, platform, premium).
 * Gönderim 100'lük gruplarla yapılır. Sonuç push_sends/{id} belgesine yazılır.
 * Makbuzlar sonradan denetlenir: DeviceNotRegistered gelen token silinir (kurulum kaldırılmış sayılır). */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { istanbulDay } from "./usage";

const EXPO_SEND = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS = "https://exp.host/--/api/v2/push/getReceipts";
const CHUNK = 100;

export type Localized = Record<string, string>;

export interface PushAudience {
    platform?: "ios" | "android" | "all";
    lang?: string;
    plan?: "premium" | "free" | "all";
    /** Tek kullanıcıya gönderim (deneme ya da destek). */
    uid?: string;
    /** Yalnız bu sürümdekiler; boşsa hepsi. */
    appVersion?: string;
    /** true: yalnız kampanya ve duyuru bildirimine uygulama içinde onay verenler. Tanıtım gönderiminde zorunludur. */
    marketingOnly?: boolean;
}

export interface PushContent {
    title: Localized;
    body: Localized;
    /** Uygulama içi derin bağlantı, ör. "/(tabs)/history". Boş olabilir. */
    link?: string;
}

export interface PushTarget {
    installId: string;
    token: string;
    lang: string;
    platform: string;
}

export function isExpoToken(v: unknown): v is string {
    return typeof v === "string" && /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/.test(v);
}

/** Dile göre metin: istenen dil yoksa İngilizce, o da yoksa ilk dolu değer. */
export function pickLocalized(text: Localized, lang: string): string {
    const l = String(lang || "").slice(0, 2).toLowerCase();
    return (text[l] || text.en || Object.values(text).find((x) => !!x) || "").trim();
}

export function cleanLocalized(v: unknown, max: number): Localized {
    const out: Localized = {};
    if (v && typeof v === "object") {
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
            if (/^[a-z]{2}$/.test(k) && typeof val === "string" && val.trim()) out[k] = val.trim().slice(0, max);
        }
    }
    return out;
}

/** Uygulama içi yol: yalnız "/" ile başlayan, şema içermeyen kısa yol kabul edilir. */
export function cleanLink(v: unknown): string {
    return typeof v === "string" && /^\/[A-Za-z0-9_()\-/?=&.%]{0,180}$/.test(v) ? v : "";
}

export function matchesAudience(install: Record<string, unknown>, a: PushAudience): boolean {
    if (a.uid && install.uid !== a.uid) return false;
    if (a.platform && a.platform !== "all" && install.platform !== a.platform) return false;
    if (a.lang && String(install.lang || "").slice(0, 2) !== a.lang) return false;
    if (a.appVersion && install.appVersion !== a.appVersion) return false;
    if (a.plan === "premium" && install.premium !== true) return false;
    if (a.plan === "free" && install.premium === true) return false;
    if (a.marketingOnly && install.marketing !== true) return false;
    return true;
}

export function buildMessages(targets: PushTarget[], content: PushContent): Array<Record<string, unknown>> {
    return targets.map((t) => ({
        to: t.token,
        title: pickLocalized(content.title, t.lang),
        body: pickLocalized(content.body, t.lang),
        sound: "default",
        channelId: "default",
        priority: "high",
        data: content.link ? { link: content.link } : {},
    }));
}

/** `skip`: gönderim dışı kalacak kurulumlar (test cihazları). Tek kullanıcıya gönderimde uygulanmaz. */
export async function resolveTargets(db: Firestore, audience: PushAudience, skip?: Set<string>): Promise<PushTarget[]> {
    const base = audience.uid ? db.collection("installs").where("uid", "==", audience.uid) : db.collection("installs");
    const snap = await base.get();
    const seen = new Set<string>();
    const out: PushTarget[] = [];
    for (const doc of snap.docs) {
        const d = doc.data();
        const token = d.pushToken;
        if (!isExpoToken(token) || seen.has(token)) continue;
        if (!audience.uid && skip?.has(doc.id)) continue;
        if (!matchesAudience(d, audience)) continue;
        seen.add(token);
        out.push({ installId: doc.id, token, lang: String(d.lang || "en"), platform: String(d.platform || "") });
    }
    return out;
}

type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface SendSummary {
    targeted: number;
    accepted: number;
    failed: number;
    removed: number;
    receiptIds: string[];
    errors: Record<string, number>;
}

async function dropToken(db: Firestore, installId: string): Promise<void> {
    await db.doc(`installs/${installId}`).set(
        { pushToken: FieldValue.delete(), pushGoneAt: FieldValue.serverTimestamp(), pushGoneDay: istanbulDay() },
        { merge: true },
    );
}

export async function sendToTargets(db: Firestore, targets: PushTarget[], content: PushContent, fetcher: Fetcher = fetch as any): Promise<SendSummary> {
    const summary: SendSummary = { targeted: targets.length, accepted: 0, failed: 0, removed: 0, receiptIds: [], errors: {} };
    for (let i = 0; i < targets.length; i += CHUNK) {
        const slice = targets.slice(i, i + CHUNK);
        let tickets: any[] = [];
        try {
            const res = await fetcher(EXPO_SEND, {
                method: "POST",
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                body: JSON.stringify(buildMessages(slice, content)),
            });
            const json = await res.json();
            tickets = Array.isArray(json?.data) ? json.data : [];
            if (!res.ok && tickets.length === 0) throw new Error(`HTTP ${res.status}`);
        } catch (error: any) {
            summary.failed += slice.length;
            const k = `request:${String(error?.message || error).slice(0, 60)}`;
            summary.errors[k] = (summary.errors[k] || 0) + slice.length;
            continue;
        }
        for (let j = 0; j < slice.length; j++) {
            const t = tickets[j];
            if (t?.status === "ok") {
                summary.accepted++;
                if (typeof t.id === "string") summary.receiptIds.push(`${t.id}|${slice[j].installId}`);
                continue;
            }
            summary.failed++;
            const code = String(t?.details?.error || t?.message || "unknown").slice(0, 60);
            summary.errors[code] = (summary.errors[code] || 0) + 1;
            if (t?.details?.error === "DeviceNotRegistered") {
                await dropToken(db, slice[j].installId);
                summary.removed++;
            }
        }
    }
    return summary;
}

/** Bekleyen makbuzları denetler. Gönderimden en az 15 dakika sonra çalışmalıdır. */
export async function checkReceipts(db: Firestore, fetcher: Fetcher = fetch as any, now: number = Date.now()): Promise<number> {
    const snap = await db.collection("push_sends").where("receiptsPending", "==", true).limit(20).get();
    let processed = 0;
    for (const doc of snap.docs) {
        const createdMs = doc.get("createdAt")?.toMillis?.() || 0;
        if (now - createdMs < 15 * 60 * 1000) continue;
        const pairs: string[] = doc.get("receiptIds") || [];
        const byId = new Map(pairs.map((p) => p.split("|") as [string, string]));
        const ids = [...byId.keys()];
        let delivered = 0;
        let failed = 0;
        let removed = 0;
        const errors: Record<string, number> = {};
        for (let i = 0; i < ids.length; i += 300) {
            try {
                const res = await fetcher(EXPO_RECEIPTS, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Accept: "application/json" },
                    body: JSON.stringify({ ids: ids.slice(i, i + 300) }),
                });
                const data = ((await res.json())?.data || {}) as Record<string, any>;
                for (const [id, r] of Object.entries(data)) {
                    if (r?.status === "ok") {
                        delivered++;
                        continue;
                    }
                    failed++;
                    const code = String(r?.details?.error || r?.message || "unknown").slice(0, 60);
                    errors[code] = (errors[code] || 0) + 1;
                    const installId = byId.get(id);
                    if (r?.details?.error === "DeviceNotRegistered" && installId) {
                        await dropToken(db, installId);
                        removed++;
                    }
                }
            } catch (error: any) {
                errors[`receipts:${String(error?.message || error).slice(0, 40)}`] = 1;
            }
        }
        await doc.ref.update({
            receiptsPending: false,
            receiptIds: FieldValue.delete(),
            delivered,
            receiptFailed: failed,
            receiptRemoved: removed,
            receiptErrors: errors,
            receiptsAt: FieldValue.serverTimestamp(),
        });
        processed++;
    }
    return processed;
}
