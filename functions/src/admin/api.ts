/* Yönetim paneli API'si: tek çağrılabilir fonksiyon, eylem adıyla yönlendirilir ("users.list" gibi).
 * Yetki denetimi index.ts içinde, her eylemden ÖNCE yapılır. Değiştiren her eylem admin_audit'e yazılır.
 * Panel Firestore'a doğrudan erişmez: firestore.rules değişmedi, bütün okuma ve yazma buradan geçer. */
import { HttpsError } from "firebase-functions/v2/https";
import type { Auth } from "firebase-admin/auth";
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { normalizeCampaignCode } from "../campaignCode";
import { parseCampaign } from "../campaigns";
import { parseWheelConfig, weekKey } from "../wheel";
import { audit, type Actor } from "./auth";
import { cleanLink, cleanLocalized, resolveTargets, sendToTargets, type PushAudience } from "./push";
import { adDaily, adWindows, parseAdCampaign, parseAdReading } from "./ads";
import { allAuthUsers, buildDay, dropAuthCache, liteOf, type AuthUserLite } from "./rollup";
import { groupDevices } from "./stores";
import { loadTestInfo, markTest, recordReleases } from "./testing";
import { addDays, dayStart, istanbulDay, parsePricing } from "./usage";

export interface AdminCtx {
    db: Firestore;
    auth: Auth;
    actor: Actor;
}

type Params = Record<string, any>;
type Handler = (ctx: AdminCtx, p: Params) => Promise<unknown>;

const bad = (msg: string): never => {
    throw new HttpsError("invalid-argument", msg);
};

/** Firestore değerlerini JSON'a uygun hale getirir (Timestamp -> epoch ms). */
export function plain(v: unknown): unknown {
    if (v === null || v === undefined) return v ?? null;
    if (v instanceof Timestamp) return v.toMillis();
    if (v instanceof Date) return v.getTime();
    if (Array.isArray(v)) return v.map(plain);
    if (typeof v === "object") {
        const out: Record<string, unknown> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = plain(val);
        return out;
    }
    return v;
}

const dayRe = /^\d{4}-\d{2}-\d{2}$/;
function range(p: Params, defDays = 30, maxDays = 400): { from: string; to: string } {
    const to = dayRe.test(p.to) ? p.to : istanbulDay();
    let from = dayRe.test(p.from) ? p.from : addDays(to, -(defDays - 1));
    if (from > to) from = to;
    if (dayStart(to).getTime() - dayStart(from).getTime() > maxDays * 86400000) from = addDays(to, -(maxDays - 1));
    return { from, to };
}
const uidOf = (p: Params): string => (typeof p.uid === "string" && /^[A-Za-z0-9]{6,128}$/.test(p.uid) ? p.uid : bad("uid gerekli"));
const intIn = (v: unknown, min: number, max: number, def: number): number =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.floor(v))) : def;
const semverRe = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

async function docsInRange(db: Firestore, collection: string, from: string, to: string): Promise<unknown[]> {
    const snap = await db.collection(collection).where("day", ">=", from).where("day", "<=", to).get();
    return snap.docs.map((d) => plain(d.data()));
}

/* ───── Kampanya belgesi kurma (panel formundan) ───── */

/** Panel formundan gelen veriyi Firestore belgesine çevirir. Sonuç parseCampaign'den geçmelidir. */
export function buildCampaignDoc(input: Params): Record<string, unknown> {
    const ts = (v: unknown): Timestamp | null => {
        if (v === null || v === undefined || v === "") return null;
        const ms = typeof v === "number" ? v : Date.parse(String(v));
        if (!Number.isFinite(ms)) return bad("Tarih okunamadı");
        return Timestamp.fromMillis(ms);
    };
    const type = input.type === "store_offer" || input.type === "scan_credits" ? input.type : bad("Tür geçersiz");
    const platforms = (Array.isArray(input.platforms) ? input.platforms : ["ios", "android"]).filter((x: unknown) => x === "ios" || x === "android");
    if (platforms.length === 0) bad("En az bir platform seçilmeli");
    const description: Record<string, string> = {};
    for (const lang of ["tr", "en", "es"]) {
        const text = typeof input.description?.[lang] === "string" ? input.description[lang].trim().slice(0, 500) : "";
        if (text) description[lang] = text;
    }
    const doc: Record<string, unknown> = {
        active: input.active === true,
        type,
        startAt: ts(input.startAt),
        endAt: ts(input.endAt),
        maxRedemptions: input.maxRedemptions === null || input.maxRedemptions === undefined || input.maxRedemptions === ""
            ? null
            : intIn(Number(input.maxRedemptions), 1, 10_000_000, 1),
        allowWhenPremium: input.allowWhenPremium === true,
        stackable: input.stackable === true,
        platforms,
        description,
        partner: typeof input.partner === "string" ? input.partner.trim().slice(0, 80) : "",
        note: typeof input.note === "string" ? input.note.trim().slice(0, 500) : "",
    };
    const r = (input.reward || {}) as Params;
    if (type === "scan_credits") {
        doc.reward = { credits: intIn(Number(r.credits), 1, 1000, 1) };
    } else {
        const reward: Record<string, unknown> = {};
        const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
        if (s(r.ios?.offerCode)) reward.ios = { offerCode: s(r.ios.offerCode) };
        if (s(r.android?.productId) || s(r.android?.basePlanId) || s(r.android?.offerId)) {
            reward.android = { productId: s(r.android.productId), basePlanId: s(r.android.basePlanId), offerId: s(r.android.offerId) };
        }
        doc.reward = reward;
    }
    if (doc.startAt && doc.endAt && (doc.startAt as Timestamp).toMillis() >= (doc.endAt as Timestamp).toMillis()) bad("Bitiş, başlangıçtan sonra olmalı");
    return doc;
}

async function campaignSummary(db: Firestore, id: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
    const parsed = parseCampaign(id, data);
    const now = Date.now();
    const start = (data.startAt as Timestamp | null)?.toMillis?.() ?? null;
    const end = (data.endAt as Timestamp | null)?.toMillis?.() ?? null;
    const count = Number(data.redemptionCount || 0);
    const max = typeof data.maxRedemptions === "number" ? data.maxRedemptions : null;
    let state = "active";
    if (!parsed) state = "invalid";
    else if (data.active !== true) state = "stopped";
    else if (start && now < start) state = "scheduled";
    else if (end && now > end) state = "expired";
    else if (max !== null && count >= max) state = "cap_reached";
    return { id, state, valid: !!parsed, ...(plain(data) as object), redemptionCount: count };
}

/* ───── Kullanıcılar ───── */

async function premiumUidSet(db: Firestore): Promise<{ vip: Set<string>; rc: Set<string>; trial: Set<string>; until: Map<string, number | null> }> {
    const [vip, rc, grants] = await Promise.all([
        db.collection("users").where("subscriptionStatus", "==", "premium").select().get(),
        db.collection("users").where("rc.entitled", "==", true).select("rc.periodType").get(),
        db.collection("premium_grants").select("until").get(),
    ]);
    const until = new Map<string, number | null>(grants.docs.map((d) => [d.id, (d.get("until") as Timestamp | null)?.toMillis?.() ?? null]));
    // Ücretsiz deneme dönemindeki abonelik (mağaza teklifi ya da kampanya kodu) ücretli aboneden ayrı sayılır.
    const trial = new Set(rc.docs.filter((d) => String(d.get("rc.periodType") || "").toUpperCase() === "TRIAL").map((d) => d.id));
    return { vip: new Set(vip.docs.map((d) => d.id)), rc: new Set(rc.docs.map((d) => d.id)), trial, until };
}

function userRow(u: AuthUserLite, doc: Record<string, any> | undefined, sets: { vip: Set<string>; rc: Set<string>; trial: Set<string>; until: Map<string, number | null> }): Record<string, unknown> {
    return {
        uid: u.uid,
        email: u.email || doc?.email || "",
        name: u.name || doc?.displayName || "",
        anonymous: u.anonymous,
        providers: u.providers,
        createdMs: u.createdMs,
        lastActiveMs: u.lastActiveMs,
        disabled: u.disabled,
        vip: sets.vip.has(u.uid),
        rc: sets.rc.has(u.uid),
        trial: sets.trial.has(u.uid),
        premiumUntil: sets.until.get(u.uid) ?? null,
        platform: doc?.platform || "",
        appVersion: doc?.appVersion || "",
        lang: doc?.lang || "",
        bonusScanCredits: Number(doc?.bonusScanCredits || 0),
    };
}

async function deleteAll(db: Firestore, refs: FirebaseFirestore.DocumentReference[]): Promise<number> {
    for (let i = 0; i < refs.length; i += 400) {
        const batch = db.batch();
        refs.slice(i, i + 400).forEach((r) => batch.delete(r));
        await batch.commit();
    }
    return refs.length;
}

const CONFIG_NAMES = new Set(["app", "limits", "pricing"]);

function cleanConfig(name: string, data: Params): Record<string, unknown> {
    if (name === "app") {
        const out: Record<string, string> = {};
        for (const k of ["iosMin", "iosLatest", "androidMin", "androidLatest"]) {
            if (!semverRe.test(String(data[k] || ""))) bad(`${k} "4.3.0" biçiminde olmalı`);
            out[k] = String(data[k]);
        }
        return out;
    }
    if (name === "limits") {
        const n = (k: string, max: number) => (typeof data[k] === "number" ? intIn(data[k], 0, max, 0) : bad(`${k} sayı olmalı`));
        return {
            deviceScan: n("deviceScan", 1000), userScan: n("userScan", 1000),
            deviceChat: n("deviceChat", 1000), userChat: n("userChat", 1000),
            premiumImage: n("premiumImage", 1000),
        };
    }
    const pricing = parsePricing(data);
    if (!(pricing.usdTry > 0)) bad("USD/TRY kuru girilmeli");
    const models: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(pricing.models)) {
        models[k] = { ...v, name: typeof data.models?.[k]?.name === "string" ? data.models[k].name.slice(0, 80) : k };
    }
    return { usdTry: pricing.usdTry, models, source: typeof data.source === "string" ? data.source.slice(0, 300) : "" };
}

export const handlers: Record<string, Handler> = {
    /* ───── Özet ───── */
    "stats.overview": async ({ db, auth }, p) => {
        const { from, to } = range(p, 30);
        const today = istanbulDay();
        const days = (await docsInRange(db, "stats_daily", from, to)) as Array<Record<string, any>>;
        // Bugünün özeti yoksa ya da 10 dakikadan eskiyse yeniden hesaplanır.
        let live = days.find((d) => d.day === today) || null;
        if (to >= today && (!live || Date.now() - Number(live.updatedAt || 0) > 10 * 60 * 1000)) {
            live = plain(await buildDay(db, auth, today, { live: true })) as Record<string, any>;
            live.updatedAt = Date.now();
            const i = days.findIndex((d) => d.day === today);
            if (i >= 0) days[i] = live;
            else days.push(live);
        }
        const [deviceCount, premium] = await Promise.all([db.collection("device_limits").count().get(), premiumUidSet(db)]);
        return {
            from, to, today, days: days.sort((a, b) => String(a.day).localeCompare(String(b.day))),
            devices: deviceCount.data().count,
            premium: { vip: premium.vip.size, rc: premium.rc.size, trial: premium.trial.size, paid: premium.rc.size - premium.trial.size, total: new Set([...premium.vip, ...premium.rc]).size },
        };
    },
    "stats.rebuild": async ({ db, auth, actor }, p) => {
        const { from, to } = range(p, 30, 400);
        const today = istanbulDay();
        const users = await allAuthUsers(auth, true);
        let n = 0;
        for (let day = from; day <= to; day = addDays(day, 1)) {
            await buildDay(db, auth, day, { live: day >= addDays(today, -1), users });
            n++;
        }
        await audit(db, actor, "stats.rebuild", "stats_daily", { from, to, days: n });
        return { days: n };
    },

    /* ───── Kullanıcılar ───── */
    "users.list": async ({ db, auth }, p) => {
        const everyone = await allAuthUsers(auth);
        const sets = await premiumUidSet(db);
        // Test hesapları (simülatör, emülatör, mağaza incelemesi) yalnız "test" sekmesinde görünür, sayılara girmez.
        const test = await loadTestInfo(db);
        const testUsers = everyone.filter((u) => test.uids.has(u.uid));
        const all = everyone.filter((u) => !test.uids.has(u.uid));
        const q = typeof p.q === "string" ? p.q.trim().toLowerCase().slice(0, 100) : "";
        const kind = String(p.kind || "all");
        let rows = (kind === "test" ? testUsers : all).filter((u) => {
            if (kind === "registered" && u.anonymous) return false;
            if (kind === "anonymous" && !u.anonymous) return false;
            if (kind === "premium" && !sets.vip.has(u.uid) && !sets.rc.has(u.uid)) return false;
            if (!q) return true;
            return u.uid.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q);
        });
        const sortKey: keyof AuthUserLite = p.sort === "active" ? "lastActiveMs" : "createdMs";
        rows = rows.sort((a, b) => (p.dir === "asc" ? 1 : -1) * (Number(a[sortKey]) - Number(b[sortKey])));
        const pageSize = intIn(p.pageSize, 10, 200, 50);
        const page = intIn(p.page, 0, 100000, 0);
        const slice = rows.slice(page * pageSize, (page + 1) * pageSize);
        const docs = slice.length ? await db.getAll(...slice.map((u) => db.doc(`users/${u.uid}`))) : [];
        return {
            total: rows.length,
            page,
            pageSize,
            counts: { all: all.length, registered: all.filter((u) => !u.anonymous).length, anonymous: all.filter((u) => u.anonymous).length, premium: [...new Set([...sets.vip, ...sets.rc])].filter((id) => !test.uids.has(id)).length, test: testUsers.length },
            rows: slice.map((u, i) => ({ ...userRow(u, docs[i]?.data(), sets), test: test.uids.has(u.uid) })),
        };
    },
    "users.get": async ({ db, auth }, p) => {
        const uid = uidOf(p);
        const record = await auth.getUser(uid).catch(() => null);
        const userRef = db.doc(`users/${uid}`);
        const [userSnap, weekly, scans, scanCount, ledger, installs, usage, attempts, claim, family, campaigns] = await Promise.all([
            userRef.get(),
            userRef.collection("stats").doc("weekly").get(),
            userRef.collection("scans").orderBy("createdAt", "desc").limit(25).get(),
            userRef.collection("scans").count().get(),
            db.collection("reward_ledger").where("uid", "==", uid).limit(100).get(),
            db.collection("installs").where("uid", "==", uid).get(),
            db.collection("ai_usage").where("uid", "==", uid).limit(500).get(),
            db.doc(`redeem_attempts/${uid}`).get(),
            db.doc(`store_offer_claims/u_${uid}`).get(),
            userRef.collection("family_members").count().get(),
            db.collection("campaigns").select().get(),
        ]);
        const redemptionSnaps = campaigns.size ? await db.getAll(...campaigns.docs.map((c) => c.ref.collection("redemptions").doc(uid))) : [];
        const redemptions = redemptionSnaps.filter((s) => s.exists).map((s) => ({ campaign: s.ref.parent.parent?.id, ...(plain(s.data()) as object) }));
        const wheelSnap = await db.doc(`wheel_spins/${weekKey()}_u${uid}`).get();
        const pricing = parsePricing((await db.doc("config/pricing").get()).data());
        let aiCalls = 0;
        let aiTokens = 0;
        let aiCost = 0;
        for (const d of usage.docs) {
            const m = pricing.models[String(d.get("model") || "").toLowerCase().replace(/[^a-z0-9]/g, "_")];
            const prompt = Number(d.get("prompt") || 0);
            const out = Number(d.get("output") || 0) + Number(d.get("thoughts") || 0);
            aiCalls++;
            aiTokens += prompt + out;
            if (m) aiCost += (prompt / 1e6) * m.inputPerM + (out / 1e6) * m.outputPerM;
        }
        const data = userSnap.data() || {};
        const grant = (await db.doc(`premium_grants/${uid}`).get()).data() || null;
        const testInfo = await loadTestInfo(db);
        return {
            uid,
            test: testInfo.uids.has(uid),
            testManual: testInfo.settings.uids.includes(uid),
            grant: plain(grant),
            auth: record ? liteOf(record) : null,
            profile: plain(data),
            weekly: plain(weekly.data() || null),
            scanCount: scanCount.data().count,
            familyCount: family.data().count,
            scans: scans.docs.map((d) => ({
                id: d.id, productName: d.get("productName") || "", brand: d.get("brand") || "", score: d.get("score") ?? null,
                verdict: d.get("verdict") || "", imageUrl: d.get("imageUrl") || "", createdAt: plain(d.get("createdAt") ?? null),
            })),
            ledger: ledger.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) })).sort((a: any, b: any) => Number(b.createdAt || 0) - Number(a.createdAt || 0)),
            installs: installs.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object), pushToken: d.get("pushToken") ? true : false })),
            ai: { calls: aiCalls, tokens: aiTokens, costUsd: Number(aiCost.toFixed(6)), usdTry: pricing.usdTry },
            locks: {
                attempts: plain(attempts.data() || null),
                storeClaim: plain(claim.data() || null),
                wheelThisWeek: plain(wheelSnap.data() || null),
                redemptions,
            },
        };
    },
    "users.setPremium": async ({ db, actor }, p) => {
        const uid = uidOf(p);
        const days = p.days === null || p.days === undefined ? null : intIn(Number(p.days), 1, 3650, 30);
        const ref = db.doc(`users/${uid}`);
        const before = (await ref.get()).data() || {};
        const until = days === null ? null : Timestamp.fromMillis(Date.now() + days * 86400000);
        // Süre ve not kullanıcı belgesine YAZILMAZ: kullanıcı kendi belgesini düzenleyebilir, bitiş tarihini silip
        // premium'u kalıcı yapabilirdi. Kayıt yalnız sunucunun eriştiği premium_grants/{uid} belgesinde durur.
        await db.doc(`premium_grants/${uid}`).set({
            until,
            note: typeof p.note === "string" ? p.note.slice(0, 300) : "",
            grantedAt: FieldValue.serverTimestamp(),
            grantedBy: actor.uid,
        });
        await ref.set({ subscriptionStatus: "premium" }, { merge: true });
        await audit(db, actor, "users.setPremium", `users/${uid}`, { days, before: before.subscriptionStatus || "free" });
        return { ok: true, until: until ? until.toMillis() : null };
    },
    "users.revokePremium": async ({ db, actor }, p) => {
        const uid = uidOf(p);
        const ref = db.doc(`users/${uid}`);
        const before = (await ref.get()).data() || {};
        const grantRef = db.doc(`premium_grants/${uid}`);
        const grant = (await grantRef.get()).data() || null;
        await ref.set({ subscriptionStatus: "free" }, { merge: true });
        await grantRef.delete();
        await audit(db, actor, "users.revokePremium", `users/${uid}`, { before: before.subscriptionStatus || "free", until: plain(grant?.until ?? null) });
        return { ok: true };
    },
    "users.addCredits": async ({ db, actor }, p) => {
        const uid = uidOf(p);
        const scan = intIn(Number(p.scan || 0), -1000, 1000, 0);
        const image = intIn(Number(p.image || 0), -1000, 1000, 0);
        if (scan === 0 && image === 0) bad("Eklenecek hak girilmeli");
        const ref = db.doc(`users/${uid}`);
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const curScan = Number(snap.get("bonusScanCredits") || 0);
            const curImage = Number(snap.get("bonusImageCredits") || 0);
            tx.set(ref, { bonusScanCredits: Math.max(0, curScan + scan), bonusImageCredits: Math.max(0, curImage + image) }, { merge: true });
            if (scan > 0 || image > 0) {
                tx.create(db.collection("reward_ledger").doc(), {
                    uid, source: "admin", type: scan > 0 ? "scan_credits" : "image_credits", credits: scan > 0 ? scan : image,
                    status: "granted", createdAt: FieldValue.serverTimestamp(),
                });
            }
        });
        await audit(db, actor, "users.addCredits", `users/${uid}`, { scan, image });
        return { ok: true };
    },
    "users.unlock": async ({ db, actor }, p) => {
        const uid = uidOf(p);
        const kind = String(p.kind || "");
        const removed: string[] = [];
        if (kind === "attempts") {
            await db.doc(`redeem_attempts/${uid}`).delete();
            removed.push(`redeem_attempts/${uid}`);
        } else if (kind === "wheel") {
            const week = weekKey();
            const userDoc = db.doc(`wheel_spins/${week}_u${uid}`);
            const deviceDocs = await db.collection("wheel_spins").where("uid", "==", uid).get();
            const refs = [userDoc, ...deviceDocs.docs.filter((d) => d.id.startsWith(`${week}_`)).map((d) => d.ref)];
            const unique = [...new Map(refs.map((r) => [r.path, r])).values()];
            await deleteAll(db, unique);
            removed.push(...unique.map((r) => r.path));
        } else if (kind === "store_claim") {
            const deviceDocs = await db.collection("store_offer_claims").where("uid", "==", uid).get();
            const refs = [db.doc(`store_offer_claims/u_${uid}`), ...deviceDocs.docs.map((d) => d.ref)];
            const unique = [...new Map(refs.map((r) => [r.path, r])).values()];
            await deleteAll(db, unique);
            removed.push(...unique.map((r) => r.path));
        } else if (kind === "campaign") {
            const code = normalizeCampaignCode(p.code) || bad("Kampanya kodu gerekli");
            const campaignRef = db.doc(`campaigns/${code}`);
            const redemptionRef = campaignRef.collection("redemptions").doc(uid);
            await db.runTransaction(async (tx) => {
                const snap = await tx.get(redemptionRef);
                if (!snap.exists) return;
                const hash = snap.get("deviceHash");
                tx.delete(redemptionRef);
                removed.push(redemptionRef.path);
                if (typeof hash === "string" && hash) {
                    tx.delete(campaignRef.collection("devices").doc(hash));
                    removed.push(`${campaignRef.path}/devices/${hash}`);
                }
                tx.update(campaignRef, { redemptionCount: FieldValue.increment(-1) });
            });
        } else bad("Kilit türü geçersiz");
        await audit(db, actor, "users.unlock", `users/${uid}`, { kind, code: p.code || null, removed });
        return { ok: true, removed: removed.length };
    },

    /* ───── Kampanyalar ───── */
    "campaigns.list": async ({ db }, p) => {
        const snap = await db.collection("campaigns").get();
        const { from, to } = range(p, 30);
        const hits = await db.collection("link_hits").where("day", ">=", from).where("day", "<=", to).get();
        const byKey: Record<string, Record<string, number>> = {};
        for (const h of hits.docs) {
            const k = String(h.get("key"));
            byKey[k] = byKey[k] || { visit: 0, preview: 0, store_ios: 0, store_android: 0 };
            for (const f of ["visit", "preview", "store_ios", "store_android"]) byKey[k][f] += Number(h.get(f) || 0);
        }
        const rows = await Promise.all(snap.docs.map((d) => campaignSummary(db, d.id, d.data())));
        return { from, to, rows: rows.map((r) => ({ ...r, hits: byKey[String(r.id)] || null })) };
    },
    "campaigns.get": async ({ db, auth }, p) => {
        const code = normalizeCampaignCode(p.code) || bad("Kod geçersiz");
        const ref = db.doc(`campaigns/${code}`);
        const snap = await ref.get();
        if (!snap.exists) throw new HttpsError("not-found", "Kampanya bulunamadı.");
        const [redemptions, hits] = await Promise.all([
            ref.collection("redemptions").limit(500).get(),
            db.collection("link_hits").where("key", "==", code).get(),
        ]);
        const users = new Map((await allAuthUsers(auth)).map((u) => [u.uid, u]));
        return {
            campaign: await campaignSummary(db, code, snap.data() || {}),
            redemptions: redemptions.docs
                .map((d) => ({ uid: d.id, email: users.get(d.id)?.email || "", ...(plain(d.data()) as object) }))
                .sort((a: any, b: any) => Number(b.reservedAt || 0) - Number(a.reservedAt || 0)),
            hits: hits.docs.map((d) => plain(d.data())).sort((a: any, b: any) => String(a.day).localeCompare(String(b.day))),
        };
    },
    "campaigns.save": async ({ db, actor }, p) => {
        const code = normalizeCampaignCode(p.code) || bad("Kod 4-32 karakter, yalnız harf ve rakam olmalı");
        const doc = buildCampaignDoc(p.data || {});
        if (!parseCampaign(code, doc)) bad("Kampanya alanları eksik ya da hatalı (ödül tanımını denetle)");
        const ref = db.doc(`campaigns/${code}`);
        if (p.create === true) {
            try {
                await ref.create({ ...doc, redemptionCount: 0, createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid });
            } catch (error: any) {
                if (error?.code === 6 || error?.code === "already-exists") throw new HttpsError("already-exists", "Bu kod zaten var.");
                throw error;
            }
            await audit(db, actor, "campaigns.create", ref.path, { type: doc.type, max: doc.maxRedemptions });
        } else {
            const before = await ref.get();
            if (!before.exists) throw new HttpsError("not-found", "Kampanya bulunamadı.");
            // Tür değişmez: kilit ve defter kayıtları eski türe göre yazıldı.
            if (before.get("type") !== doc.type) bad("Var olan kampanyanın türü değiştirilemez");
            await ref.update({ ...doc, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
            await audit(db, actor, "campaigns.update", ref.path, {
                before: { active: before.get("active"), max: before.get("maxRedemptions") ?? null, endAt: plain(before.get("endAt") ?? null) },
                after: { active: doc.active, max: doc.maxRedemptions, endAt: plain(doc.endAt) },
            });
        }
        return { ok: true, code };
    },
    "campaigns.setActive": async ({ db, actor }, p) => {
        const code = normalizeCampaignCode(p.code) || bad("Kod geçersiz");
        const ref = db.doc(`campaigns/${code}`);
        if (!(await ref.get()).exists) throw new HttpsError("not-found", "Kampanya bulunamadı.");
        await ref.update({ active: p.active === true, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
        await audit(db, actor, "campaigns.setActive", ref.path, { active: p.active === true });
        return { ok: true };
    },
    "campaigns.delete": async ({ db, actor }, p) => {
        const code = normalizeCampaignCode(p.code) || bad("Kod geçersiz");
        const ref = db.doc(`campaigns/${code}`);
        const snap = await ref.get();
        if (!snap.exists) throw new HttpsError("not-found", "Kampanya bulunamadı.");
        // Kullanılmış kampanya silinmez: kilit ve defter kayıtları ona bağlı. Yalnız durdurulur.
        if (Number(snap.get("redemptionCount") || 0) > 0) throw new HttpsError("failed-precondition", "Kullanılmış kampanya silinemez, durdurulabilir.");
        const sub = await ref.collection("redemptions").limit(1).get();
        if (!sub.empty) throw new HttpsError("failed-precondition", "Kullanım kaydı var, silinemez.");
        await ref.delete();
        await audit(db, actor, "campaigns.delete", ref.path, { data: plain(snap.data()) });
        return { ok: true };
    },

    /* ───── Çark ───── */
    "wheel.get": async ({ db }) => {
        const snap = await db.doc("config/wheel").get();
        return { config: plain(snap.data() || null), valid: !!parseWheelConfig(snap.data()) };
    },
    "wheel.save": async ({ db, actor }, p) => {
        const cfg = (p.config || {}) as Params;
        const doc = {
            free: Array.isArray(cfg.free) ? cfg.free : [],
            premium: Array.isArray(cfg.premium) ? cfg.premium : [],
            bonusCap: intIn(Number(cfg.bonusCap), 1, 20, 3),
            imageBonusCap: intIn(Number(cfg.imageBonusCap), 1, 20, 2),
        };
        const parsed = parseWheelConfig(doc);
        if (!parsed) bad("Ücretsiz havuzda en az bir geçerli dilim olmalı");
        if (parsed!.free.length !== doc.free.length || (doc.premium.length > 0 && parsed!.premium.length !== doc.premium.length)) {
            bad("Bazı dilimler geçersiz (kimlik, tür, ağırlık ya da kupon kodu hatalı)");
        }
        const ref = db.doc("config/wheel");
        const before = (await ref.get()).data() || null;
        await ref.set({ ...doc, updatedAt: FieldValue.serverTimestamp() });
        await audit(db, actor, "wheel.save", "config/wheel", { before: plain(before), after: doc });
        return { ok: true };
    },
    "wheel.stats": async ({ db }, p) => {
        const weeks = intIn(Number(p.weeks), 1, 26, 8);
        const since = Timestamp.fromMillis(Date.now() - weeks * 7 * 86400000);
        const snap = await db.collection("wheel_spins").where("createdAt", ">=", since).select("rewardId", "createdAt").get();
        const byWeek: Record<string, Record<string, number>> = {};
        for (const d of snap.docs) {
            const m = /^(\d{4}-W\d{2})_u/.exec(d.id);
            if (!m) continue;
            byWeek[m[1]] = byWeek[m[1]] || {};
            const r = String(d.get("rewardId") || "?");
            byWeek[m[1]][r] = (byWeek[m[1]][r] || 0) + 1;
        }
        return { weeks: Object.entries(byWeek).map(([week, rewards]) => ({ week, rewards })).sort((a, b) => a.week.localeCompare(b.week)) };
    },

    /* ───── Ayarlar ───── */
    // Sınırlar config/app belgesinin "limits" alanında durur: o belge istemciye açık (sürüm kapısı da oradan okur),
    // ayrı belge için kural değişikliği gerekmez. Fiyat tablosu (config/pricing) istemciye kapalıdır.
    "config.get": async ({ db }, p) => {
        const name = CONFIG_NAMES.has(p.name) ? String(p.name) : bad("Ayar adı geçersiz");
        if (name === "limits") {
            const app = (await db.doc("config/app").get()).data() || {};
            return { name, data: app.limits ? plain({ ...app.limits, updatedAt: app.limitsUpdatedAt ?? null }) : null };
        }
        const data = (await db.doc(`config/${name}`).get()).data() || null;
        if (name === "app" && data) {
            const { limits: _l, limitsUpdatedAt: _u, ...rest } = data;
            return { name, data: plain(rest) };
        }
        return { name, data: plain(data) };
    },
    "config.save": async ({ db, actor }, p) => {
        const name = CONFIG_NAMES.has(p.name) ? String(p.name) : bad("Ayar adı geçersiz");
        const doc = cleanConfig(name, p.data || {});
        const ref = db.doc(name === "limits" ? "config/app" : `config/${name}`);
        const before = (await ref.get()).data() || null;
        if (name === "limits") await ref.set({ limits: doc, limitsUpdatedAt: FieldValue.serverTimestamp() }, { merge: true });
        else if (name === "app") {
            await ref.set({ ...doc, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
            // Güncel sürüm yükseldiyse o sürümün yayın günü yazılır: daha önce açılan kurulumlar test sayılır.
            await recordReleases(db, before, doc);
        }
        else await ref.set({ ...doc, updatedAt: FieldValue.serverTimestamp() });
        await audit(db, actor, "config.save", name === "limits" ? "config/app.limits" : ref.path, { before: plain(name === "limits" ? before?.limits ?? null : before), after: doc });
        return { ok: true };
    },

    /* ───── Geri bildirim ve hatalar ───── */
    "feedback.list": async ({ db }, p) => {
        const snap = await db.collection("feedback").orderBy("createdAt", "desc").limit(intIn(Number(p.limit), 10, 500, 200)).get();
        return {
            rows: snap.docs.map((d) => {
                const { payloadJson, ...rest } = d.data();
                return { id: d.id, hasPayload: !!payloadJson, ...(plain(rest) as object) };
            }),
        };
    },
    "feedback.get": async ({ db }, p) => {
        const id = typeof p.id === "string" && /^[A-Za-z0-9]{6,40}$/.test(p.id) ? p.id : bad("Kimlik geçersiz");
        const snap = await db.doc(`feedback/${id}`).get();
        if (!snap.exists) throw new HttpsError("not-found", "Kayıt bulunamadı.");
        return { id, ...(plain(snap.data()) as object) };
    },
    "feedback.update": async ({ db, actor }, p) => {
        const id = typeof p.id === "string" && /^[A-Za-z0-9]{6,40}$/.test(p.id) ? p.id : bad("Kimlik geçersiz");
        const adminStatus = p.adminStatus === "resolved" || p.adminStatus === "open" ? p.adminStatus : bad("Durum geçersiz");
        await db.doc(`feedback/${id}`).update({
            adminStatus, adminNote: typeof p.adminNote === "string" ? p.adminNote.slice(0, 1000) : "", adminAt: FieldValue.serverTimestamp(),
        });
        await audit(db, actor, "feedback.update", `feedback/${id}`, { adminStatus });
        return { ok: true };
    },
    "errors.list": async ({ db }, p) => {
        const snap = await db.collection("error_log").orderBy("createdAt", "desc").limit(intIn(Number(p.limit), 10, 1000, 300)).get();
        return { rows: snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) })) };
    },

    /* ───── Yapay zeka ───── */
    "ai.stats": async ({ db }, p) => {
        const { from, to } = range(p, 30);
        const [days, pricing, topDays] = await Promise.all([
            docsInRange(db, "ai_daily", from, to),
            db.doc("config/pricing").get(),
            db.collection("stats_daily").where("day", ">=", from).where("day", "<=", to).select("day", "ai.topUsers", "scans").get(),
        ]);
        return {
            from, to, days,
            pricing: plain(pricing.data() || null),
            scans: topDays.docs.map((d) => ({ day: d.get("day"), scans: d.get("scans") ?? null })),
            topUsers: topDays.docs.map((d) => ({ day: d.get("day"), users: d.get("ai.topUsers") || [] })),
        };
    },
    "ai.recent": async ({ db }, p) => {
        const snap = await db.collection("ai_usage").orderBy("createdAt", "desc").limit(intIn(Number(p.limit), 10, 500, 100)).get();
        return { rows: snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) })) };
    },

    /* ───── Kurulumlar, bağlantılar, gelir ───── */
    "installs.list": async ({ db }, p) => {
        const snap = await db.collection("installs").orderBy("lastSeenAt", "desc").limit(intIn(Number(p.limit), 10, 1000, 300)).get();
        const total = await db.collection("installs").count().get();
        const test = await loadTestInfo(db);
        return {
            total: total.data().count,
            test: test.installs.size,
            latest: test.settings.latest,
            releases: test.settings.releases,
            rows: snap.docs.map((d) => {
                const { pushToken, deviceHash, uids, ...rest } = d.data();
                return { id: d.id, push: !!pushToken, accounts: Array.isArray(uids) ? uids.length : 1, test: test.reasons.get(d.id) || "", ...(plain(rest) as object) };
            }),
        };
    },
    "test.mark": async ({ db, actor }, p) => {
        const kind = p.kind === "uid" ? "uid" : "install";
        const id = typeof p.id === "string" && /^[A-Za-z0-9-]{6,128}$/.test(p.id) ? p.id : bad("Kimlik gerekli");
        await markTest(db, kind, id, p.on === true);
        await audit(db, actor, "test.mark", `admin_settings/testing`, { kind, id, on: p.on === true });
        return { ok: true };
    },
    "links.stats": async ({ db }, p) => {
        const { from, to } = range(p, 30);
        return { from, to, rows: await docsInRange(db, "link_hits", from, to) };
    },
    "revenue.stats": async ({ db }, p) => {
        const { from, to } = range(p, 30);
        const [rev, ads, events] = await Promise.all([
            docsInRange(db, "rev_daily", from, to),
            docsInRange(db, "admob_daily", from, to),
            db.collection("rc_events").orderBy("createdAt", "desc").limit(100).get(),
        ]);
        return { from, to, rev, ads, events: events.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) })) };
    },

    /* ───── Reklam takibi ───── */
    "ads.get": async ({ db }, p) => {
        const snap = await db.collection("ad_campaigns").orderBy("startDay", "desc").limit(50).get();
        const campaigns = snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as Params) })) as Params[];
        const current = campaigns.find((c) => c.id === p.id) || campaigns[0] || null;
        const sync = plain((await db.doc("ad_sync/status").get()).data() || null);
        if (!current) return { campaigns, id: null, window: null, daily: [], sync };
        const window = adWindows(current.startDay, current.endDay, istanbulDay());
        if (!window) return { campaigns, id: current.id, window: null, daily: [], sync };
        const [stores, installs, test] = await Promise.all([
            docsInRange(db, "store_daily", window.beforeFrom, window.to),
            db.collection("installs").where("firstSeenDay", ">=", window.beforeFrom).where("firstSeenDay", "<=", window.to).select("firstSeenDay", "region", "platform").get(),
            loadTestInfo(db),
        ]);
        const mine = installs.docs
            .filter((d) => d.get("platform") === "ios" && !test.installs.has(d.id))
            .map((d) => ({ day: String(d.get("firstSeenDay")), region: String(d.get("region") || "") }));
        return { campaigns, id: current.id, window, daily: adDaily(window, current.countries || [], stores as any[], mine), sync };
    },
    "ads.saveCampaign": async ({ db, actor }, p) => {
        const parsed = parseAdCampaign(p);
        if (typeof parsed === "string") return bad(parsed);
        const id = typeof p.id === "string" && /^[A-Za-z0-9]{6,40}$/.test(p.id) ? p.id : null;
        const ref = id ? db.doc(`ad_campaigns/${id}`) : db.collection("ad_campaigns").doc();
        if (id && !(await ref.get()).exists) return bad("Kampanya bulunamadı");
        await ref.set({ ...parsed, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        await audit(db, actor, "ads.saveCampaign", `ad_campaigns/${ref.id}`, { ...parsed });
        return { id: ref.id };
    },
    "ads.saveReading": async ({ db, actor }, p) => {
        const id = typeof p.id === "string" && /^[A-Za-z0-9]{6,40}$/.test(p.id) ? p.id : bad("Kampanya gerekli");
        const day = dayRe.test(p.day) && p.day <= istanbulDay() ? String(p.day) : bad("Gün geçersiz");
        const ref = db.doc(`ad_campaigns/${id}`);
        const snap = await ref.get();
        if (!snap.exists) return bad("Kampanya bulunamadı");
        if (day < String(snap.get("startDay"))) return bad("Gün kampanya başlangıcından önce olamaz");
        // remove: true kaydı siler, aksi halde o günün toplamı yazılır.
        const reading = p.remove === true ? null : parseAdReading(p);
        if (typeof reading === "string") return bad(reading);
        await ref.update({ [`readings.${day}`]: reading ?? FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
        await audit(db, actor, "ads.saveReading", `ad_campaigns/${id}`, { day, reading });
        return { ok: true };
    },

    /* ───── Mağaza rakamları ───── */
    "stores.stats": async ({ db }, p) => {
        const { from, to } = range(p, 30);
        // Karşılaştırma için kendi rakamlarımız: yeni misafir hesap (her yeni kurulum bir misafir hesabı açar) ve kurulum kaydı.
        // Asıl karşılaştırma ölçüsü: ilk taramasını yapan cihaz. device_limits belgesi cihazın ilk tarama ya da
        // sohbetinde oluşur, kimliği platformu verir. Misafir hesap sayısı şişiktir (her çıkış yeni misafir hesap açar,
        // mağaza inceleme cihazları da hesap açar), bu yüzden yalnız yan bilgi olarak döner.
        const [stores, deviceSnap, ours] = await Promise.all([
            docsInRange(db, "store_daily", from, to),
            db.collection("device_limits").select().get(),
            db.collection("stats_daily").where("day", ">=", from).where("day", "<=", to).select("day", "users.newTotal", "users.newAnonymous", "users.newRegistered", "installs.newCount", "installs.newByPlatform").get(),
        ]);
        const devices = groupDevices(deviceSnap.docs.map((d) => ({ id: d.id, createdMs: d.createTime?.toMillis?.() ?? 0 })));
        return {
            from, to, stores,
            devices: devices.days.filter((d) => d.day >= from && d.day <= to),
            deviceTotals: devices.totals,
            ours: ours.docs.map((d) => ({
                day: d.get("day"), newUsers: d.get("users.newTotal") ?? 0, newGuests: d.get("users.newAnonymous") ?? 0, newRegistered: d.get("users.newRegistered") ?? 0,
                installs: d.get("installs.newCount") ?? 0, installsByPlatform: d.get("installs.newByPlatform") || {},
            })),
        };
    },

    /* ───── Push ───── */
    "push.stats": async ({ db }) => {
        const snap = await db.collection("installs").select("pushToken", "platform", "lang", "premium", "appVersion", "marketing", "pushOptIn", "pushOptInAsks", "pushGoneAt").get();
        const add = (m: Record<string, number>, k: string) => { m[k || "?"] = (m[k || "?"] || 0) + 1; };
        const test = await loadTestInfo(db);
        const out = {
            installs: 0,
            /** Sayılmayan test kurulumu. */
            testInstalls: 0,
            /** Sistem bildirim izni açık (token var): hizmet bildirimi bu cihazlara ulaşır. */
            tokens: 0,
            /** Sistem izni açık VE kampanya onayı açık: kampanya bildirimi bu cihazlara ulaşır. */
            reachMarketing: 0,
            /** Kampanya onayı açık ama sistem izni yok (bildirim ulaşmaz). */
            consentNoToken: 0,
            /** Sistem izni açık ama kampanya onayı yok (yalnız hizmet bildirimi alır). */
            tokenNoConsent: 0,
            marketing: 0,
            premium: 0,
            /** Onay ekranının sonucu. none: henüz sorulmadı (eski sürüm ya da ekranı görmedi). */
            optIn: { accepted: 0, declined: 0, denied: 0, none: 0, declinedTwice: 0 },
            removed: 0,
            platform: {} as Record<string, number>,
            lang: {} as Record<string, number>,
            version: {} as Record<string, number>,
            reachPlatform: {} as Record<string, number>,
            reachLang: {} as Record<string, number>,
        };
        const seenTokens = new Set<string>();
        for (const d of snap.docs) {
            if (test.installs.has(d.id)) {
                out.testInstalls++;
                continue;
            }
            out.installs++;
            const token = !!d.get("pushToken");
            const consent = d.get("marketing") === true;
            const status = String(d.get("pushOptIn") || "");
            if (status === "accepted") out.optIn.accepted++;
            else if (status === "declined") {
                out.optIn.declined++;
                if (Number(d.get("pushOptInAsks") || 0) >= 2) out.optIn.declinedTwice++;
            } else if (status === "denied") out.optIn.denied++;
            else out.optIn.none++;
            if (d.get("pushGoneAt")) out.removed++;
            if (consent) out.marketing++;
            if (consent && !token) out.consentNoToken++;
            if (!token) continue;
            // Aynı telefon yeniden kurulunca eski kurulum kaydı da aynı bildirim adresini taşır: gönderim adres başına
            // bir kez yapılır (resolveTargets), sayım da öyle olmalı.
            const tokenValue = String(d.get("pushToken"));
            if (seenTokens.has(tokenValue)) continue;
            seenTokens.add(tokenValue);
            out.tokens++;
            add(out.platform, String(d.get("platform") || ""));
            add(out.lang, String(d.get("lang") || ""));
            add(out.version, String(d.get("appVersion") || ""));
            if (d.get("premium") === true) out.premium++;
            if (consent) {
                out.reachMarketing++;
                add(out.reachPlatform, String(d.get("platform") || ""));
                add(out.reachLang, String(d.get("lang") || ""));
            } else out.tokenNoConsent++;
        }
        return out;
    },
    "push.preview": async ({ db }, p) => {
        const audience = cleanAudience(p.audience);
        if (p.kind !== "service") audience.marketingOnly = true;
        const targets = await resolveTargets(db, audience, (await loadTestInfo(db)).installs);
        return { count: targets.length };
    },
    "push.send": async ({ db, actor }, p) => {
        const title = cleanLocalized(p.title, 80);
        const body = cleanLocalized(p.body, 240);
        if (Object.keys(title).length === 0 || Object.keys(body).length === 0) bad("Başlık ve metin en az bir dilde girilmeli");
        const audience = cleanAudience(p.audience);
        // Tür: "marketing" (kampanya, duyuru) yalnız uygulama içinde onay verenlere gider. "service" (hesap, abonelik,
        // güvenlik gibi kullanıcının işiyle ilgili bildirim) bildirim izni olan herkese gider. Belirtilmezse tanıtım sayılır.
        const kind = p.kind === "service" ? "service" : "marketing";
        // Deneme gönderimi: yalnız gönderen yöneticinin kendi cihazları (onay süzgeci uygulanmaz).
        if (p.test === true) audience.uid = actor.uid;
        else if (kind === "marketing") audience.marketingOnly = true;
        const link = cleanLink(p.link);
        const targets = await resolveTargets(db, audience, (await loadTestInfo(db)).installs);
        if (targets.length === 0) throw new HttpsError("failed-precondition", "Bu kitlede bildirim alabilecek cihaz yok.");
        const summary = await sendToTargets(db, targets, { title, body, link });
        const ref = await db.collection("push_sends").add({
            title, body, link, audience, kind, test: p.test === true,
            targeted: summary.targeted, accepted: summary.accepted, failed: summary.failed, removed: summary.removed,
            errors: summary.errors, receiptIds: summary.receiptIds.slice(0, 20000), receiptsPending: summary.receiptIds.length > 0,
            sentBy: actor.uid, day: istanbulDay(), createdAt: FieldValue.serverTimestamp(),
        });
        await audit(db, actor, "push.send", ref.path, { test: p.test === true, kind, audience, targeted: summary.targeted, accepted: summary.accepted });
        return { id: ref.id, targeted: summary.targeted, accepted: summary.accepted, failed: summary.failed, removed: summary.removed, errors: summary.errors };
    },
    "push.history": async ({ db }, p) => {
        const snap = await db.collection("push_sends").orderBy("createdAt", "desc").limit(intIn(Number(p.limit), 5, 200, 50)).get();
        return {
            rows: snap.docs.map((d) => {
                const { receiptIds, ...rest } = d.data();
                return { id: d.id, ...(plain(rest) as object) };
            }),
        };
    },

    /* ───── Yöneticiler ve işlem kaydı ───── */
    "admins.list": async ({ db }) => {
        const [admins, invites] = await Promise.all([db.collection("admins").get(), db.collection("admin_invites").get()]);
        return {
            admins: admins.docs.map((d) => ({ uid: d.id, ...(plain(d.data()) as object) })),
            invites: invites.docs.map((d) => ({ email: d.id, ...(plain(d.data()) as object) })),
        };
    },
    "admins.add": async ({ db, auth, actor }, p) => {
        const email = typeof p.email === "string" ? p.email.trim().toLowerCase() : "";
        if (!/^[^@\s]{1,64}@[^@\s]{1,190}$/.test(email)) bad("E-posta geçersiz");
        const existing = await auth.getUserByEmail(email).catch(() => null);
        if (existing && existing.emailVerified) {
            await auth.setCustomUserClaims(existing.uid, { ...(existing.customClaims || {}), admin: true });
            await db.doc(`admins/${existing.uid}`).set({ email, addedAt: FieldValue.serverTimestamp(), addedBy: actor.uid });
            await audit(db, actor, "admins.add", `admins/${existing.uid}`, { email });
            return { ok: true, pending: false };
        }
        // Hesap yoksa davet yazılır: kişi panele bu e-postayla ilk girişinde yetkiyi alır.
        await db.doc(`admin_invites/${email}`).set({ addedAt: FieldValue.serverTimestamp(), addedBy: actor.uid });
        await audit(db, actor, "admins.invite", `admin_invites/${email}`, { email });
        return { ok: true, pending: true };
    },
    "admins.remove": async ({ db, auth, actor }, p) => {
        if (typeof p.email === "string" && p.email.includes("@")) {
            const email = p.email.trim().toLowerCase();
            await db.doc(`admin_invites/${email}`).delete();
            await audit(db, actor, "admins.cancel_invite", `admin_invites/${email}`, { email });
            return { ok: true };
        }
        const uid = uidOf(p);
        const admins = await db.collection("admins").get();
        if (!admins.docs.some((d) => d.id === uid)) throw new HttpsError("not-found", "Yönetici bulunamadı.");
        if (admins.size <= 1) throw new HttpsError("failed-precondition", "Son yönetici çıkarılamaz. Önce yeni yönetici ekleyin.");
        const record = await auth.getUser(uid).catch(() => null);
        if (record) {
            const { admin: _drop, ...rest } = (record.customClaims || {}) as Record<string, unknown>;
            await auth.setCustomUserClaims(uid, rest);
            await auth.revokeRefreshTokens(uid);
        }
        await db.doc(`admins/${uid}`).delete();
        await audit(db, actor, "admins.remove", `admins/${uid}`, { self: uid === actor.uid });
        return { ok: true };
    },
    "audit.list": async ({ db }, p) => {
        const snap = await db.collection("admin_audit").orderBy("createdAt", "desc").limit(intIn(Number(p.limit), 10, 500, 200)).get();
        return { rows: snap.docs.map((d) => ({ id: d.id, ...(plain(d.data()) as object) })) };
    },
};

function cleanAudience(v: unknown): PushAudience {
    const a = (v && typeof v === "object" ? v : {}) as Params;
    const out: PushAudience = {};
    if (a.platform === "ios" || a.platform === "android") out.platform = a.platform;
    if (typeof a.lang === "string" && /^[a-z]{2}$/.test(a.lang)) out.lang = a.lang;
    if (a.plan === "premium" || a.plan === "free") out.plan = a.plan;
    if (typeof a.uid === "string" && /^[A-Za-z0-9]{6,128}$/.test(a.uid)) out.uid = a.uid;
    if (typeof a.appVersion === "string" && semverRe.test(a.appVersion)) out.appVersion = a.appVersion;
    return out;
}

export async function handleAdmin(ctx: AdminCtx, action: unknown, params: unknown): Promise<unknown> {
    const name = typeof action === "string" ? action : "";
    const handler = Object.prototype.hasOwnProperty.call(handlers, name) ? handlers[name] : null;
    if (!handler) throw new HttpsError("invalid-argument", "Bilinmeyen eylem.");
    const result = await handler(ctx, (params && typeof params === "object" ? params : {}) as Params);
    if (name.startsWith("admins.")) dropAuthCache();
    return result;
}
