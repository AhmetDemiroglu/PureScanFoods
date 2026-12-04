/* Gelir kaynakları: RevenueCat webhook olayları ve AdMob günlük raporu.
 *   rc_events/{olayKimliği}   ham olay özeti (yinelenen olay ikinci kez sayılmaz)
 *   rev_daily/{gün}           { usd, events: { TÜR: adet }, products: { ürün: usd } }
 *   users/{uid}.rc            abonelik özeti (subscriptionStatus alanına DOKUNULMAZ: o alan elle verilen premium içindir)
 *   admob_daily/{gün}         { usd, impressions, clicks, requests }
 * Deneme ortamı (SANDBOX) olayları kaydedilir ama gelire katılmaz. */
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { istanbulDay } from "./usage";

export interface RcEvent {
    id: string;
    type: string;
    uid: string;
    productId: string;
    store: string;
    environment: string;
    periodType: string;
    priceUsd: number;
    currency: string;
    eventMs: number;
    expirationMs: number | null;
    entitlementIds: string[];
    cancelReason: string;
}

const REVENUE_TYPES = new Set(["INITIAL_PURCHASE", "RENEWAL", "NON_RENEWING_PURCHASE", "PRODUCT_CHANGE"]);
const ENDED_TYPES = new Set(["EXPIRATION"]);

/** RevenueCat webhook gövdesini savunmacı okur; kullanılamıyorsa null. Saf fonksiyon. */
export function parseRcEvent(body: unknown): RcEvent | null {
    const e = (body as any)?.event;
    if (!e || typeof e !== "object") return null;
    const id = typeof e.id === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(e.id) ? e.id : null;
    const type = typeof e.type === "string" && /^[A-Z_]{3,40}$/.test(e.type) ? e.type : null;
    if (!id || !type) return null;
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const s = (v: unknown, max = 80) => (typeof v === "string" ? v.slice(0, max) : "");
    return {
        id,
        type,
        uid: s(e.app_user_id, 128),
        productId: s(e.product_id),
        store: s(e.store, 30),
        environment: s(e.environment, 20),
        periodType: s(e.period_type, 20),
        priceUsd: n(e.price),
        currency: s(e.currency, 8),
        eventMs: n(e.event_timestamp_ms) || Date.now(),
        expirationMs: n(e.expiration_at_ms) || null,
        entitlementIds: Array.isArray(e.entitlement_ids) ? e.entitlement_ids.filter((x: unknown) => typeof x === "string").slice(0, 10) : [],
        cancelReason: s(e.cancel_reason || e.expiration_reason, 40),
    };
}

/** Olay gelire katılır mı? Deneme ortamı ve ücretsiz deneme dönemi katılmaz. */
export function countsAsRevenue(e: RcEvent): boolean {
    return e.environment === "PRODUCTION" && REVENUE_TYPES.has(e.type) && e.priceUsd > 0;
}

/** Olayı işler. Aynı olay ikinci kez gelirse hiçbir sayaç artmaz. `true`: yeni olay işlendi. */
export async function applyRcEvent(db: Firestore, e: RcEvent): Promise<boolean> {
    const ref = db.doc(`rc_events/${e.id}`);
    try {
        await ref.create({
            type: e.type, uid: e.uid, productId: e.productId, store: e.store, environment: e.environment,
            periodType: e.periodType, priceUsd: e.priceUsd, currency: e.currency,
            eventAt: Timestamp.fromMillis(e.eventMs),
            expiresAt: e.expirationMs ? Timestamp.fromMillis(e.expirationMs) : null,
            cancelReason: e.cancelReason,
            day: istanbulDay(new Date(e.eventMs)),
            createdAt: FieldValue.serverTimestamp(),
        });
    } catch (error: any) {
        if (error?.code === 6 || error?.code === "already-exists") return false;
        throw error;
    }

    const production = e.environment === "PRODUCTION";
    if (production) {
        const day = istanbulDay(new Date(e.eventMs));
        const inc = FieldValue.increment;
        const revenue = countsAsRevenue(e) ? e.priceUsd : 0;
        const product = (e.productId || "unknown").replace(/[^A-Za-z0-9_]/g, "_").slice(0, 60);
        await db.doc(`rev_daily/${day}`).set(
            { day, usd: inc(revenue), events: { [e.type]: inc(1) }, ...(revenue ? { products: { [product]: inc(revenue) } } : {}) },
            { merge: true },
        );
    }

    // Abonelik özeti yalnız gerçek Firebase kullanıcısı için yazılır (RevenueCat anonim kimlikleri "$RCAnonymousID:" ile başlar).
    if (e.uid && /^[A-Za-z0-9]{20,40}$/.test(e.uid)) {
        const entitled = ENDED_TYPES.has(e.type) ? false : e.expirationMs ? e.expirationMs > Date.now() : !ENDED_TYPES.has(e.type);
        await db.doc(`users/${e.uid}`).set(
            {
                rc: {
                    entitled,
                    productId: e.productId,
                    store: e.store,
                    periodType: e.periodType,
                    environment: e.environment,
                    lastEvent: e.type,
                    willRenew: e.type === "CANCELLATION" ? false : e.type === "UNCANCELLATION" || REVENUE_TYPES.has(e.type) ? true : FieldValue.delete(),
                    expiresAt: e.expirationMs ? Timestamp.fromMillis(e.expirationMs) : null,
                    updatedAt: FieldValue.serverTimestamp(),
                },
            },
            { merge: true },
        );
    }
    return true;
}

/* ───── AdMob ───── */

export interface AdmobRow {
    day: string;
    usd: number;
    impressions: number;
    clicks: number;
    requests: number;
}

/** AdMob networkReport:generate yanıtını güne göre toplar. Kazanç mikro birimdedir (1.000.000 = 1). Saf fonksiyon.
 * Rapor uygulama boyutuyla (APP) istenir: aynı günün her uygulaması ayrı satır gelir, burada tek satıra toplanır.
 * `appIds` verilirse yalnız o uygulamaların satırları sayılır (istekteki süzgecin ikinci güvencesi). */
export function parseAdmobReport(payload: unknown, appIds?: string[]): AdmobRow[] {
    const byDay = new Map<string, AdmobRow>();
    if (!Array.isArray(payload)) return [];
    const allowed = appIds && appIds.length ? new Set(appIds) : null;
    for (const item of payload) {
        const row = (item as any)?.row;
        if (!row) continue;
        const date = String(row.dimensionValues?.DATE?.value || "");
        if (!/^\d{8}$/.test(date)) continue;
        const app = row.dimensionValues?.APP?.value;
        if (allowed && typeof app === "string" && !allowed.has(app)) continue;
        const m = row.metricValues || {};
        const int = (v: any) => Number(v?.integerValue || 0);
        const day = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
        const cur = byDay.get(day) || { day, usd: 0, impressions: 0, clicks: 0, requests: 0 };
        cur.usd += Number(m.ESTIMATED_EARNINGS?.microsValue || 0) / 1e6;
        cur.impressions += int(m.IMPRESSIONS);
        cur.clicks += int(m.CLICKS);
        cur.requests += int(m.AD_REQUESTS);
        byDay.set(day, cur);
    }
    return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function ymd(day: string): { year: number; month: number; day: number } {
    const [y, m, d] = day.split("-").map(Number);
    return { year: y, month: m, day: d };
}

/** AdMob raporunu çeker ve admob_daily belgelerine yazar. AdMob API servis hesabı kabul etmez:
 * yayıncı hesabının OAuth yenileme belirteci gerekir (gizli değer olarak saklanır). */
export async function syncAdmob(
    db: Firestore,
    cfg: { clientId: string; clientSecret: string; refreshToken: string; publisherId: string; appIds: string[] },
    fromDay: string,
    toDay: string,
): Promise<number> {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: cfg.refreshToken, grant_type: "refresh_token",
        }).toString(),
    });
    const token = ((await tokenRes.json()) as any)?.access_token;
    if (!token) throw new Error(`AdMob token alınamadı (${tokenRes.status})`);

    const res = await fetch(`https://admob.googleapis.com/v1/accounts/${encodeURIComponent(cfg.publisherId)}/networkReport:generate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
            reportSpec: {
                dateRange: { startDate: ymd(fromDay), endDate: ymd(toDay) },
                // AdMob hesabı birden çok uygulama içerir (Foods, Cosmetics): rapor yalnız bu uygulamanın
                // AdMob uygulama kimliklerine süzülür. Süzgeçsiz rapor bütün uygulamaların gelirini toplar.
                dimensions: ["DATE", "APP"],
                dimensionFilters: [{ dimension: "APP", matchesAny: { values: cfg.appIds } }],
                metrics: ["ESTIMATED_EARNINGS", "IMPRESSIONS", "CLICKS", "AD_REQUESTS"],
                // Kazanç hesabın para biriminde gelir; USD istenir ki abonelik geliriyle aynı birimde toplansın.
                localizationSettings: { currencyCode: "USD" },
            },
        }),
    });
    if (!res.ok) throw new Error(`AdMob raporu alınamadı (${res.status}): ${(await res.text()).slice(0, 200)}`);
    if (cfg.appIds.length === 0) throw new Error("AdMob uygulama kimliği tanımlı değil");
    const rows = parseAdmobReport(await res.json(), cfg.appIds);
    const seen = new Set(rows.map((r) => r.day));
    for (const r of rows) {
        await db.doc(`admob_daily/${r.day}`).set({ ...r, updatedAt: FieldValue.serverTimestamp() });
    }
    // Aralıkta rapor satırı olmayan günler sıfırlanır: önceki (süzgeçsiz) çekimden kalan değer durmasın.
    for (let t = Date.parse(`${fromDay}T12:00:00Z`); t <= Date.parse(`${toDay}T12:00:00Z`); t += 86400000) {
        const day = new Date(t).toISOString().slice(0, 10);
        if (!seen.has(day)) await db.doc(`admob_daily/${day}`).set({ day, usd: 0, impressions: 0, clicks: 0, requests: 0, updatedAt: FieldValue.serverTimestamp() });
    }
    return rows.length;
}
