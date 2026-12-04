/* Günlük özet: stats_daily/{gün}. Panel grafikleri bu belgelerden okur, her açılışta koleksiyon taramaz.
 * Kaynaklar: Firebase Auth (kullanıcı, kayıt tarihi, son etkinlik), users/*\/scans, installs, ai_daily,
 * link_hits, rev_daily, admob_daily, error_log, feedback, wheel_spins.
 * Geçmiş günler için "etkin kullanıcı" hesaplanamaz (Auth yalnız bugünkü son etkinliği tutar): null yazılır. */
import type { Auth, UserRecord } from "firebase-admin/auth";
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { purgeUserTelemetry } from "./telemetry";
import { loadTestInfo } from "./testing";
import { addDays, dayStart, istanbulDay, parsePricing, costUsd } from "./usage";

export interface AuthUserLite {
    uid: string;
    email: string;
    name: string;
    anonymous: boolean;
    providers: string[];
    createdMs: number;
    lastSignInMs: number;
    lastActiveMs: number;
    disabled: boolean;
}

export function liteOf(u: UserRecord): AuthUserLite {
    const providers = u.providerData.map((p) => p.providerId);
    const t = (s: string | null | undefined) => (s ? Date.parse(s) || 0 : 0);
    const lastSignIn = t(u.metadata.lastSignInTime);
    return {
        uid: u.uid,
        email: u.email || u.providerData.find((p) => p.email)?.email || "",
        name: u.displayName || u.providerData.find((p) => p.displayName)?.displayName || "",
        anonymous: providers.length === 0,
        providers,
        createdMs: t(u.metadata.creationTime),
        lastSignInMs: lastSignIn,
        // Belirteç uygulama kullanıldıkça yenilenir: son yenileme zamanı son etkinliğe en yakın değerdir.
        lastActiveMs: Math.max(t(u.metadata.lastRefreshTime), lastSignIn),
        disabled: u.disabled,
    };
}

let authCache: { at: number; users: AuthUserLite[] } | null = null;
const AUTH_CACHE_MS = 3 * 60 * 1000;

/** Bütün Auth kullanıcıları (1000'lik sayfalarla). Aynı işlem örneğinde 3 dakika önbellekte kalır. */
export async function allAuthUsers(auth: Auth, fresh = false): Promise<AuthUserLite[]> {
    if (!fresh && authCache && Date.now() - authCache.at < AUTH_CACHE_MS) return authCache.users;
    const users: AuthUserLite[] = [];
    let token: string | undefined;
    do {
        const page = await auth.listUsers(1000, token);
        for (const u of page.users) users.push(liteOf(u));
        token = page.pageToken;
    } while (token);
    authCache = { at: Date.now(), users };
    return users;
}

export function dropAuthCache(): void {
    authCache = null;
}

export interface UserCounts {
    total: number;
    registered: number;
    anonymous: number;
    google: number;
    apple: number;
    password: number;
    newTotal: number;
    newRegistered: number;
    newAnonymous: number;
    active1: number | null;
    active7: number | null;
    active30: number | null;
    activeRegistered7: number | null;
}

/** Bir günün kullanıcı sayıları. Saf fonksiyon (test edilir).
 * `live` yalnız bugün ya da dün için true olmalı: etkinlik sayıları ancak o zaman anlamlıdır. */
export function countUsers(users: AuthUserLite[], day: string, live: boolean): UserCounts {
    const start = dayStart(day).getTime();
    const end = start + 86400000;
    const c: UserCounts = {
        total: 0, registered: 0, anonymous: 0, google: 0, apple: 0, password: 0,
        newTotal: 0, newRegistered: 0, newAnonymous: 0,
        active1: live ? 0 : null, active7: live ? 0 : null, active30: live ? 0 : null, activeRegistered7: live ? 0 : null,
    };
    for (const u of users) {
        if (u.createdMs >= end) continue;
        c.total++;
        if (u.anonymous) c.anonymous++;
        else {
            c.registered++;
            if (u.providers.includes("google.com")) c.google++;
            if (u.providers.includes("apple.com")) c.apple++;
            if (u.providers.includes("password")) c.password++;
        }
        if (u.createdMs >= start) {
            c.newTotal++;
            if (u.anonymous) c.newAnonymous++;
            else c.newRegistered++;
        }
        if (live && u.lastActiveMs < end) {
            if (u.lastActiveMs >= end - 86400000) c.active1!++;
            if (u.lastActiveMs >= end - 7 * 86400000) {
                c.active7!++;
                if (!u.anonymous) c.activeRegistered7!++;
            }
            if (u.lastActiveMs >= end - 30 * 86400000) c.active30!++;
        }
    }
    return c;
}

async function countOf(q: FirebaseFirestore.Query): Promise<number> {
    try {
        return (await q.count().get()).data().count;
    } catch {
        // Dizin eksikse sayım düşer: özet yine yazılır, alan -1 kalır (panel "ölçülemedi" gösterir).
        return -1;
    }
}

function bump(map: Record<string, number>, key: string, n = 1): void {
    const k = key || "?";
    map[k] = (map[k] || 0) + n;
}

interface InstallAgg {
    total: number;
    newCount: number;
    active1: number;
    active7: number;
    active30: number;
    push: number;
    platform: Record<string, number>;
    version: Record<string, number>;
    lang: Record<string, number>;
    region: Record<string, number>;
    /** O gün ilk kez görülen kurulumların platforma göre dağılımı (mağaza rakamlarıyla karşılaştırma için). */
    newByPlatform: Record<string, number>;
    /** Sayılmayan test kurulumu (simülatör, emülatör, mağaza incelemesi). Yukarıdaki sayılara dahil değildir. */
    test: number;
}

async function aggregateInstalls(db: Firestore, day: string, testInstalls: Set<string>): Promise<InstallAgg> {
    const agg: InstallAgg = { total: 0, newCount: 0, active1: 0, active7: 0, active30: 0, push: 0, platform: {}, version: {}, lang: {}, region: {}, newByPlatform: {}, test: 0 };
    const d7 = addDays(day, -6);
    const d30 = addDays(day, -29);
    const snap = await db.collection("installs").select("firstSeenDay", "lastSeenDay", "platform", "appVersion", "lang", "region", "pushToken").get();
    for (const doc of snap.docs) {
        const first = String(doc.get("firstSeenDay") || "");
        if (first > day) continue;
        if (testInstalls.has(doc.id)) {
            agg.test++;
            continue;
        }
        const last = String(doc.get("lastSeenDay") || "");
        agg.total++;
        if (first === day) {
            agg.newCount++;
            bump(agg.newByPlatform, String(doc.get("platform") || ""));
        }
        if (last === day) agg.active1++;
        if (last >= d7 && last <= day) agg.active7++;
        if (last >= d30 && last <= day) {
            agg.active30++;
            bump(agg.platform, String(doc.get("platform") || ""));
            bump(agg.version, String(doc.get("appVersion") || ""));
            bump(agg.lang, String(doc.get("lang") || ""));
            bump(agg.region, String(doc.get("region") || ""));
        }
        if (doc.get("pushToken")) agg.push++;
    }
    return agg;
}

/** Bir günün özetini hesaplar ve stats_daily/{gün} belgesine yazar. */
export async function buildDay(db: Firestore, auth: Auth, day: string, opts: { live: boolean; users?: AuthUserLite[] }): Promise<Record<string, unknown>> {
    const users = opts.users || (await allAuthUsers(auth, true));
    const start = Timestamp.fromDate(dayStart(day));
    const end = Timestamp.fromMillis(start.toMillis() + 86400000);
    const inDay = (q: FirebaseFirestore.Query) => q.where("createdAt", ">=", start).where("createdAt", "<", end);

    const [scans, feedback, aiSnap, revSnap, admobSnap, pricingSnap, linkSnap, errorSnap, wheelSnap, ledgerSnap, usageSnap] = await Promise.all([
        countOf(inDay(db.collectionGroup("scans"))),
        countOf(inDay(db.collection("feedback"))),
        db.doc(`ai_daily/${day}`).get(),
        db.doc(`rev_daily/${day}`).get(),
        db.doc(`admob_daily/${day}`).get(),
        db.doc("config/pricing").get(),
        db.collection("link_hits").where("day", "==", day).get(),
        db.collection("error_log").where("day", "==", day).select("source", "kind").get(),
        inDay(db.collection("wheel_spins")).select("rewardId").get(),
        inDay(db.collection("reward_ledger")).select("source", "type").get(),
        db.collection("ai_usage").where("day", "==", day).select("uid", "model", "prompt", "output", "thoughts").get(),
    ]);

    const pricing = parsePricing(pricingSnap.data());
    const ai = (aiSnap.data() || {}) as Record<string, any>;
    let aiCost = 0;
    for (const m of Object.values((ai.models || {}) as Record<string, any>)) {
        aiCost += costUsd(pricing, String(m.name || ""), { prompt: Number(m.prompt || 0), output: Number(m.output || 0), thoughts: Number(m.thoughts || 0) });
    }

    // En çok harcayan kullanıcılar (o günün ham kayıtlarından).
    const perUser = new Map<string, { calls: number; cost: number; tokens: number }>();
    for (const d of usageSnap.docs) {
        const uid = String(d.get("uid") || "");
        const cur = perUser.get(uid) || { calls: 0, cost: 0, tokens: 0 };
        const t = { prompt: Number(d.get("prompt") || 0), output: Number(d.get("output") || 0), thoughts: Number(d.get("thoughts") || 0) };
        cur.calls++;
        cur.tokens += t.prompt + t.output + t.thoughts;
        cur.cost += costUsd(pricing, String(d.get("model") || ""), t);
        perUser.set(uid, cur);
    }
    const topUsers = [...perUser.entries()]
        .map(([uid, v]) => ({ uid, calls: v.calls, tokens: v.tokens, costUsd: Number(v.cost.toFixed(6)) }))
        .sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls)
        .slice(0, 20);

    const links: Record<string, Record<string, number>> = {};
    for (const d of linkSnap.docs) {
        links[String(d.get("key"))] = {
            visit: Number(d.get("visit") || 0), preview: Number(d.get("preview") || 0),
            store_ios: Number(d.get("store_ios") || 0), store_android: Number(d.get("store_android") || 0),
        };
    }

    const errors: Record<string, number> = {};
    for (const d of errorSnap.docs) bump(errors, `${d.get("source") || "?"}:${d.get("kind") || "?"}`);

    // Her çevirme iki kilit belgesi yazar (cihaz ve hesap): hesap belgeleri sayılır.
    const wheel: Record<string, number> = {};
    let spins = 0;
    for (const d of wheelSnap.docs) {
        if (!/_u[^_]+$/.test(d.id)) continue;
        spins++;
        bump(wheel, String(d.get("rewardId") || ""));
    }

    const rewards: Record<string, number> = {};
    for (const d of ledgerSnap.docs) bump(rewards, `${d.get("source") || "?"}:${d.get("type") || "?"}`);

    // Test cihazları ve o cihazlarda açılan hesaplar sayılmaz (bkz. testing.ts).
    const test = await loadTestInfo(db, true);
    let installs: unknown = await aggregateInstalls(db, day, test.installs);
    const realUsers = users.filter((u) => !test.uids.has(u.uid));
    let userCounts = countUsers(realUsers, day, opts.live);
    if (!opts.live) {
        // Geçmiş gün yeniden hesaplanıyor: etkin kullanıcı ve kurulum etkinliği o gün ölçülmüştü, bugünden
        // yeniden üretilemez. Eski belgede varsa korunur, yoksa null kalır.
        const prev = (await db.doc(`stats_daily/${day}`).get()).data() as Record<string, any> | undefined;
        if (prev?.users && prev.users.active7 !== null && prev.users.active7 !== undefined) {
            userCounts = { ...userCounts, active1: prev.users.active1 ?? null, active7: prev.users.active7, active30: prev.users.active30 ?? null, activeRegistered7: prev.users.activeRegistered7 ?? null };
        }
        if (prev?.installs) installs = prev.installs;
    }
    const rev = (revSnap.data() || {}) as Record<string, any>;
    const admob = (admobSnap.data() || {}) as Record<string, any>;

    const doc: Record<string, unknown> = {
        day,
        live: opts.live,
        users: userCounts,
        testUsers: users.length - realUsers.length,
        scans,
        feedback,
        ai: {
            calls: Number(ai.calls || 0), errors: Number(ai.errors || 0), prompt: Number(ai.prompt || 0),
            output: Number(ai.output || 0), thoughts: Number(ai.thoughts || 0), ms: Number(ai.ms || 0),
            costUsd: Number(aiCost.toFixed(6)), usdTry: pricing.usdTry,
            models: ai.models || {}, purposes: ai.purposes || {}, topUsers,
        },
        installs,
        links,
        errors,
        wheel: { spins, rewards: wheel },
        rewards,
        revenue: {
            usd: Number(rev.usd || 0), events: rev.events || {}, newSubs: Number(rev.events?.INITIAL_PURCHASE || 0),
            renewals: Number(rev.events?.RENEWAL || 0), cancels: Number(rev.events?.CANCELLATION || 0),
        },
        ads: { usd: Number(admob.usd || 0), impressions: Number(admob.impressions || 0), clicks: Number(admob.clicks || 0) },
        updatedAt: FieldValue.serverTimestamp(),
    };
    await db.doc(`stats_daily/${day}`).set(doc);
    return doc;
}

/** Zamanlanmış iş: dünü kesinleştirir, bugünü ara değer olarak yazar. */
export async function runDailyRollup(db: Firestore, auth: Auth, now: Date = new Date()): Promise<void> {
    const today = istanbulDay(now);
    const users = await allAuthUsers(auth, true);
    await purgeOrphans(db, users);
    await buildDay(db, auth, addDays(today, -1), { live: true, users });
    await buildDay(db, auth, today, { live: true, users });
}

/** Hesabı silinmiş kullanıcıların kurulum, hata ve kullanım kayıtlarını siler. Kaç hesabın temizlendiğini döner.
 * Kullanıcı listesi boş gelirse (Auth okunamadıysa) hiçbir şey silinmez. */
export async function purgeOrphans(db: Firestore, users: AuthUserLite[]): Promise<number> {
    if (users.length === 0) return 0;
    const alive = new Set(users.map((u) => u.uid));
    const snap = await db.collection("installs").select("uid").get();
    const gone = new Set<string>();
    for (const d of snap.docs) {
        const uid = String(d.get("uid") || "");
        if (uid && !alive.has(uid)) gone.add(uid);
    }
    for (const uid of gone) await purgeUserTelemetry(db, uid);
    return gone.size;
}

/** Süresi dolan elle verilmiş premium kayıtlarını ücretsize çevirir. Kaç kayıt değiştiğini döner. */
export async function expirePremium(db: Firestore, now: Date = new Date()): Promise<number> {
    // Bitiş tarihi premium_grants/{uid} belgesindedir (istemciye kapalı): kullanıcı onu değiştiremez.
    const snap = await db.collection("premium_grants").where("until", "<=", Timestamp.fromDate(now)).get();
    let n = 0;
    for (const doc of snap.docs) {
        await db.doc(`users/${doc.id}`).set({ subscriptionStatus: "free" }, { merge: true });
        await doc.ref.delete();
        n++;
    }
    return n;
}
