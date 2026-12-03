/* Yapay zeka kullanım kaydı: token sayıları ve maliyet hesabı.
 * Her geminiProxy çağrısı ai_usage/{id} belgesine yazılır, günlük toplam ai_daily/{gün} belgesinde tutulur.
 * Fiyatlar koda gömülmez: config/pricing belgesinden okunur, panelden düzenlenir. */
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";

export interface UsageNumbers {
    prompt: number;
    output: number;
    thoughts: number;
    cached: number;
    total: number;
}

export interface ModelPrice {
    /** Milyon giriş tokenı başına USD. */
    inputPerM: number;
    /** Milyon çıkış tokenı başına USD (düşünme tokenları dahil). */
    outputPerM: number;
}

export interface Pricing {
    usdTry: number;
    models: Record<string, ModelPrice>;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

/** Gemini yanıtındaki usageMetadata alanını okur. Alan yoksa sıfır döner. */
export function readUsage(resp: unknown): UsageNumbers {
    const u = ((resp as any)?.usageMetadata || {}) as Record<string, unknown>;
    const prompt = num(u.promptTokenCount);
    const output = num(u.candidatesTokenCount);
    const thoughts = num(u.thoughtsTokenCount);
    return { prompt, output, thoughts, cached: num(u.cachedContentTokenCount), total: num(u.totalTokenCount) || prompt + output + thoughts };
}

/** "gemini-3.5-flash-lite:generateContent" -> "gemini-3.5-flash-lite" */
export function modelOf(endpoint: string): string {
    return String(endpoint || "").split(":")[0].slice(0, 80);
}

/** Firestore alan adı için model anahtarı: nokta ve tire alt çizgiye döner. */
export function modelKey(model: string): string {
    return String(model || "unknown").toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 80) || "unknown";
}

/** İstemcinin gönderdiği amaç etiketi (4.4.0 ve sonrası). Eski sürümlerde modelden tahmin edilir. */
export function purposeOf(raw: unknown, model: string): string {
    if (typeof raw === "string" && /^[a-z_]{1,24}$/.test(raw)) return raw;
    if (/image/.test(model)) return "image";
    return "unknown";
}

export function parsePricing(data: Record<string, unknown> | undefined): Pricing {
    const out: Pricing = { usdTry: 0, models: {} };
    if (!data) return out;
    if (typeof data.usdTry === "number" && data.usdTry > 0 && data.usdTry < 100000) out.usdTry = data.usdTry;
    const models = (data.models && typeof data.models === "object" ? data.models : {}) as Record<string, any>;
    for (const [k, v] of Object.entries(models)) {
        if (!/^[a-z0-9_]{1,80}$/.test(k) || !v || typeof v !== "object") continue;
        const i = typeof v.inputPerM === "number" && v.inputPerM >= 0 ? v.inputPerM : 0;
        const o = typeof v.outputPerM === "number" && v.outputPerM >= 0 ? v.outputPerM : 0;
        out.models[k] = { inputPerM: i, outputPerM: o };
    }
    return out;
}

/** Fiyatı tanımlı olmayan model 0 döner; panel bunu "fiyat tanımsız" diye gösterir. */
export function costUsd(pricing: Pricing, model: string, tokens: { prompt: number; output: number; thoughts?: number }): number {
    const p = pricing.models[modelKey(model)];
    if (!p) return 0;
    return (tokens.prompt / 1e6) * p.inputPerM + ((tokens.output + (tokens.thoughts || 0)) / 1e6) * p.outputPerM;
}

/** İstanbul takvim günü: "2026-12-03". */
export function istanbulDay(d: Date = new Date()): string {
    return d.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

/** İstanbul gününün başlangıcı (UTC+3 sabit). */
export function dayStart(day: string): Date {
    return new Date(`${day}T00:00:00+03:00`);
}

export function addDays(day: string, n: number): string {
    return istanbulDay(new Date(dayStart(day).getTime() + n * 86400000 + 3600000));
}

export interface AiUsageRecord {
    uid: string;
    anonymous: boolean;
    model: string;
    purpose: string;
    ok: boolean;
    status: number;
    ms: number;
    usage: UsageNumbers;
    error?: string;
}

const KEEP_DAYS = 120;

/** Tek çağrı kaydı ve günlük toplam. Hata fırlatmaz: kayıt düşse de kullanıcının taraması sürer. */
export async function recordAiUsage(db: Firestore, r: AiUsageRecord): Promise<void> {
    const day = istanbulDay();
    const key = modelKey(r.model);
    const inc = FieldValue.increment;
    const u = r.usage;
    const bucket = {
        calls: inc(1),
        errors: inc(r.ok ? 0 : 1),
        prompt: inc(u.prompt),
        output: inc(u.output),
        thoughts: inc(u.thoughts),
        ms: inc(r.ms),
    };
    await Promise.all([
        db.collection("ai_usage").add({
            uid: r.uid,
            anonymous: r.anonymous,
            model: r.model,
            purpose: r.purpose,
            ok: r.ok,
            status: r.status,
            ms: r.ms,
            prompt: u.prompt,
            output: u.output,
            thoughts: u.thoughts,
            cached: u.cached,
            total: u.total,
            ...(r.error ? { error: r.error.slice(0, 300) } : {}),
            day,
            createdAt: FieldValue.serverTimestamp(),
            // Firestore TTL politikası bu alana bağlanır: ham kayıt 120 gün sonra silinir, günlük toplam kalır.
            expireAt: Timestamp.fromMillis(Date.now() + KEEP_DAYS * 86400000),
        }),
        db.doc(`ai_daily/${day}`).set(
            { day, ...bucket, models: { [key]: { name: r.model, ...bucket } }, purposes: { [r.purpose]: { ...bucket } } },
            { merge: true },
        ),
    ]);
}
