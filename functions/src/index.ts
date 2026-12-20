import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { timingSafeEqual } from "node:crypto";
import { createTransport } from "nodemailer";
import { feedbackSubject, feedbackText } from "./feedbackMail";
import {
    SHARE_DAILY_LIMIT, SHARE_MAX_BYTES, checkSharePayload, codeFromSegment, newShareCode, renderMissingPage,
    renderSharePage, shareUrl, type ShareDoc,
} from "./share";
import {
    renderCampaignMissingPage, renderCampaignPage,
} from "./share";
import { handleRedeemCode, parseCampaign } from "./campaigns";
import { normalizeCampaignCode } from "./campaignCode";
import { handleSpinWheel } from "./wheel";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { parseAppleAdsCredentials, syncAppleAds } from "./admin/appleAds";
import { handleAdmin } from "./admin/api";
import { checkSession, requireAdmin } from "./admin/auth";
import { checkReceipts } from "./admin/push";
import { applyRcEvent, parseRcEvent, syncAdmob } from "./admin/revenue";
import { getStorage } from "firebase-admin/storage";
import { syncStores, type BucketReader } from "./admin/stores";
import { expirePremium, runDailyRollup } from "./admin/rollup";
import {
    dropPushToken, logServerError, parseErrorReport, parseInstall, purgeUserTelemetry, registerInstall as saveInstall, reportClientError,
} from "./admin/telemetry";
import { cleanKey, isBot, recordHit, storeUrl } from "./admin/track";
import { addDays, istanbulDay, modelOf, purposeOf, readUsage, recordAiUsage } from "./admin/usage";

initializeApp();

interface GeminiRequest {
    endpoint: string;
    body: unknown;
    /** Çağrının amacı (4.4.0 ve sonrası): analysis, label, guru, image gibi. Maliyet kırılımı için. */
    purpose?: unknown;
}

const REGION = "europe-west1";

// Yalnız Gemini model çağrısı forward edilir; başka API yolu (ör. dosya/ayar uçları) geçemez.
const ENDPOINT_PATTERN = /^gemini-[a-z0-9.-]+:generateContent$/;

export const geminiProxy = onCall(
    {
        region: REGION,
        cors: true,
        secrets: ["GEMINI_API_KEY"],
        timeoutSeconds: 120,
        memory: "512MiB",
    },
    async (request) => {
        try {
            // Uygulama her zaman Firebase'de oturum açar (en az anonim). Oturumsuz istek dışarıdan gelir:
            // açık proxy, API anahtarını herkesin kullanmasına izin veriyordu.
            if (!request.auth) {
                throw new HttpsError("unauthenticated", "Authentication required.");
            }

            const { endpoint, body, purpose } = request.data as GeminiRequest;

            if (!process.env.GEMINI_API_KEY) {
                throw new HttpsError("failed-precondition", "GEMINI_API_KEY is not configured.");
            }

            if (!endpoint) {
                throw new HttpsError("invalid-argument", "Endpoint parameter is required.");
            }

            if (typeof endpoint !== "string" || !ENDPOINT_PATTERN.test(endpoint)) {
                throw new HttpsError("invalid-argument", "Unsupported endpoint.");
            }

            logger.info(`Calling Gemini endpoint: ${endpoint}`);

            // Kullanım kaydı: her çağrının token sayısı ve süresi ai_usage'a yazılır (panel maliyeti buradan hesaplar).
            // Kayıt düşerse çağrı etkilenmez.
            const model = modelOf(endpoint);
            const startedAt = Date.now();
            const track = (ok: boolean, status: number, payload: unknown, error?: string) =>
                recordAiUsage(getFirestore(), {
                    uid: request.auth!.uid,
                    anonymous: request.auth!.token?.firebase?.sign_in_provider === "anonymous",
                    model,
                    purpose: purposeOf(purpose, model),
                    ok,
                    status,
                    ms: Date.now() - startedAt,
                    usage: readUsage(payload),
                    error,
                }).catch((e) => logger.error("ai usage log failed:", e?.message || e));

            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${endpoint}?key=${process.env.GEMINI_API_KEY}`;
            let response: Response;
            try {
                response = await fetch(apiUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(body),
                });
            } catch (netError: any) {
                await track(false, 0, null, String(netError?.message || netError));
                await logServerError(getFirestore(), "ai", `Gemini ağ hatası: ${String(netError?.message || netError)}`, { uid: request.auth.uid, model });
                throw netError;
            }

            if (!response.ok) {
                const errorText = await response.text();
                logger.error(`Gemini API error ${response.status}: ${errorText}`);
                await track(false, response.status, null, errorText);
                await logServerError(getFirestore(), "ai", `Gemini ${response.status}: ${errorText.slice(0, 300)}`, { uid: request.auth.uid, model });
                // Gemini'nin gerçek sebebini de client'a taşı (404 model yok / 400 format / 403 yetki ayrımı için).
                throw new HttpsError(
                    "invalid-argument",
                    `Gemini API error (${response.status}): ${errorText.slice(0, 300)}`,
                );
            }

            const payload = await response.json();
            await track(true, response.status, payload);
            return payload;
        } catch (error: any) {
            logger.error("geminiProxy failed:", error?.message || error);
            if (error instanceof HttpsError) throw error;
            throw new HttpsError("internal", error?.message || "Unknown server error.");
        }
    },
);

/* ───────────── Sonuç geri bildirimi ─────────────
 * Uygulama sonuç ekranından çağırır. Kayıt önce feedback/{id} belgesine yazılır, sonra geliştiriciye e-posta gider.
 * E-posta başarısız olsa da kayıt kalır (status: "mail_failed"). Firestore kuralı gerekmez: yazmayı sunucu yapar.
 * Sırlar: SMTP_HOST ("smtp.ornek.com" ya da "smtp.ornek.com:587"), SMTP_USER, SMTP_PASS.
 */
const FEEDBACK_TO = "info@septimuslab.com";
const FEEDBACK_DAILY_LIMIT = 10;
const FEEDBACK_MAX_BYTES = 400_000;
const FEEDBACK_REASONS = new Set(["type", "ingredients", "score", "other"]);

export const submitFeedback = onCall(
    {
        region: REGION,
        cors: true,
        secrets: ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"],
        timeoutSeconds: 60,
        memory: "256MiB",
    },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const uid = request.auth.uid;
        const payload = (request.data || {}) as any;

        const json = JSON.stringify(payload);
        if (json.length > FEEDBACK_MAX_BYTES) throw new HttpsError("invalid-argument", "Payload too large.");
        const reason = typeof payload.reason === "string" && FEEDBACK_REASONS.has(payload.reason) ? payload.reason : null;
        const note = typeof payload.note === "string" ? payload.note.slice(0, 1000) : "";
        const scanId = typeof payload.scanId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(payload.scanId) ? payload.scanId : null;
        payload.reason = reason;
        payload.note = note;

        const db = getFirestore();

        // Günlük sınır: kullanıcı başına FEEDBACK_DAILY_LIMIT kayıt (İstanbul günü).
        const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
        const limitRef = db.doc(`feedback_limits/${uid}`);
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(limitRef);
            const cur = snap.exists && snap.get("day") === day ? Number(snap.get("count") || 0) : 0;
            if (cur >= FEEDBACK_DAILY_LIMIT) throw new HttpsError("resource-exhausted", "Daily feedback limit reached.");
            tx.set(limitRef, { day, count: cur + 1 });
        });

        // Tarama kaydı bu kullanıcıya aitse fotoğraf bağlantısı oradan alınır.
        let scanPath: string | null = null;
        let imageUrl: string | null = typeof payload.product?.imageUrl === "string" ? payload.product.imageUrl : null;
        if (scanId) {
            const scanSnap = await db.doc(`users/${uid}/scans/${scanId}`).get();
            if (scanSnap.exists) {
                scanPath = scanSnap.ref.path;
                imageUrl = scanSnap.get("imageUrl") || imageUrl;
            }
        }

        let email: string | null = null;
        try {
            email = (await getAuth().getUser(uid)).email ?? null;
        } catch {
            email = null;
        }

        const ref = db.collection("feedback").doc();
        const createdAt = new Date();
        await ref.set({
            uid,
            email,
            createdAt: FieldValue.serverTimestamp(),
            status: "new",
            reason,
            note,
            scanId,
            scanPath,
            imageUrl,
            productName: String(payload.product?.name || "").slice(0, 200),
            kind: payload.result?.kind === "supplement" ? "supplement" : "food",
            appVersion: String(payload.app?.version || ""),
            platform: String(payload.app?.platform || ""),
            // Tam veri tek metin alanında: iç içe alanlar dizinlenmesin, belge sınırı aşılmasın.
            payloadJson: json,
        });

        const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "";
        const mailInput = { feedbackId: ref.id, uid, email, projectId, scanPath, imageUrl, createdAt, payload };
        try {
            const [host, portRaw] = String(process.env.SMTP_HOST || "").split(":");
            const port = Number(portRaw) || 465;
            const transport = createTransport({
                host,
                port,
                secure: port === 465,
                auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
            });
            await transport.sendMail({
                from: `PureScan Geri Bildirim <${process.env.SMTP_USER}>`,
                to: FEEDBACK_TO,
                replyTo: email || undefined,
                subject: feedbackSubject(mailInput),
                text: feedbackText(mailInput),
                attachments: [{ filename: "feedback.json", content: JSON.stringify(payload, null, 2), contentType: "application/json" }],
            });
            await ref.update({ status: "mailed" });
        } catch (error: any) {
            logger.error("submitFeedback mail failed:", error?.message || error);
            await ref.update({ status: "mail_failed", mailError: String(error?.message || error).slice(0, 500) });
        }
        return { ok: true, id: ref.id };
    },
);

/* ───────────── Sonuç paylaşımı ─────────────
 * createShare: uygulama sonuç ekranından çağırır. Yalnız ürünün kendisi saklanır (shares/{kod}); aile, profil, kişisel
 * uyum ve fotoğraf istemcide ayıklanır (lib/sharePayload.ts), burada da bilinmeyen alanlar düşer.
 * share: herkese açık okuma. Hosting /s/** ve /api/share/** isteklerini buraya yönlendirir (firebase.json).
 *   /s/<ad>-<kod>      -> web sayfası (uygulaması olmayan kişi ve bağlantı önizlemesi)
 *   /api/share/<kod>   -> uygulamanın sonucu açtığı veri
 * Firestore kuralı gerekmez: yazmayı ve okumayı sunucu yapar. Belgede hesap kimliği durur ama dışarı verilmez.
 */
export const createShare = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const uid = request.auth.uid;
        const payload = (request.data || {}) as any;
        if (JSON.stringify(payload).length > SHARE_MAX_BYTES + 20_000) throw new HttpsError("invalid-argument", "Payload too large.");
        const checked = checkSharePayload(payload);
        if (!checked.ok) throw new HttpsError("invalid-argument", checked.reason === "too_large" ? "Payload too large." : "Invalid share payload.");

        const db = getFirestore();
        const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
        const limitRef = db.doc(`share_limits/${uid}`);
        await db.runTransaction(async (tx) => {
            const snap = await tx.get(limitRef);
            const cur = snap.exists && snap.get("day") === day ? Number(snap.get("count") || 0) : 0;
            if (cur >= SHARE_DAILY_LIMIT) throw new HttpsError("resource-exhausted", "Daily share limit reached.");
            tx.set(limitRef, { day, count: cur + 1 });
        });

        for (let attempt = 0; attempt < 4; attempt++) {
            const code = newShareCode();
            try {
                await db.doc(`shares/${code}`).create({ v: 1, uid, createdAt: FieldValue.serverTimestamp(), ...checked.doc });
                return { code, url: shareUrl(checked.doc.slug, code) };
            } catch (error: any) {
                // Kod çakıştıysa (ALREADY_EXISTS) yeni kodla yeniden denenir.
                if (error?.code !== 6 && error?.code !== "already-exists") throw new HttpsError("internal", "Share could not be saved.");
            }
        }
        throw new HttpsError("internal", "Share could not be saved.");
    },
);

/* ───────────── Kampanya kodu ─────────────
 * Uygulamadaki "Kampanya kodum var" alanı çağırır. Kampanyalar campaigns/{KOD} belgeleriyle konsoldan yönetilir;
 * doğrulama, tek kullanım kilidi ve sayaç burada işler. Ödülün kendisi tipe göre ayrışır: scan_credits sunucuda
 * tanımlanır, store_offer mağazaya yönlendirir (kilidi mağaza açar). Ayrıntı: campaigns.ts. */
export const redeemCode = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const data = (request.data || {}) as Record<string, unknown>;
        try {
            return await handleRedeemCode(getFirestore(), {
                uid: request.auth.uid,
                isAnonymous: request.auth.token?.firebase?.sign_in_provider === "anonymous",
                code: data.code,
                deviceId: data.deviceId,
                platform: data.platform,
                clientPremium: data.clientPremium === true,
                stage: data.stage,
            });
        } catch (error: any) {
            logger.error("redeemCode failed:", error?.message || error);
            throw new HttpsError("internal", "Redeem failed.");
        }
    },
);

/* ───────────── Lina çarkı ─────────────
 * Haftalık tek çevirme; ödül seçimi ve hak tanımlama sunucuda (wheel.ts). Havuz config/wheel'den.
 * Anonim kullanıcı da çevirir: kilit cihaz + hesap üzerinden. */
export const spinWheel = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const data = (request.data || {}) as Record<string, unknown>;
        try {
            return await handleSpinWheel(getFirestore(), {
                uid: request.auth.uid,
                deviceId: data.deviceId,
                clientPremium: data.clientPremium === true,
                stage: data.stage,
            });
        } catch (error: any) {
            logger.error("spinWheel failed:", error?.message || error);
            throw new HttpsError("internal", "Spin failed.");
        }
    },
);

async function readShare(code: string): Promise<ShareDoc | null> {
    const snap = await getFirestore().doc(`shares/${code}`).get();
    if (!snap.exists) return null;
    const d = snap.data() as any;
    if (!d || typeof d.dataJson !== "string" || !d.summary) return null;
    return {
        lang: d.lang, name: String(d.name || ""), brand: String(d.brand || ""), slug: String(d.slug || "urun"),
        summary: d.summary, ingredients: Array.isArray(d.ingredients) ? d.ingredients : [], dataJson: d.dataJson,
    };
}

export const share = onRequest(
    { region: REGION, timeoutSeconds: 20, memory: "512MiB", maxInstances: 20 },
    async (req, res) => {
        res.set("X-Content-Type-Options", "nosniff");
        res.set("Referrer-Policy", "no-referrer");
        if (req.method !== "GET" && req.method !== "HEAD") {
            res.status(405).send("Method not allowed");
            return;
        }
        const path = String(req.path || "/");
        // Paylaşım kartı (bağlantı önizlemesindeki görsel). Sayfa ve veri yollarından önce ve onlardan bağımsız ele alınır:
        // çizim kitaplığı yalnız burada yüklenir, herhangi bir hata genel karta yönlendirir, öbür yolları etkilemez.
        const card = /^\/og\/([a-z0-9]{8})\.png$/.exec(path);
        if (card) {
            try {
                const code = codeFromSegment(card[1]);
                const doc = code ? await readShare(code) : null;
                const png = doc ? (require("./shareCardPng") as typeof import("./shareCardPng")).renderCardPng(doc) : null;
                if (png) {
                    // Paylaşım belgesi değişmez: kart uzun süre önbellekte kalabilir.
                    res.set("Cache-Control", "public, max-age=86400, s-maxage=2592000");
                    res.set("Content-Type", "image/png");
                    res.set("X-Share-Card", "product");
                    res.status(200).send(png);
                    return;
                }
            } catch (error: any) {
                logger.error("share card failed:", error?.message || error);
            }
            res.set("Cache-Control", "public, max-age=60");
            res.set("X-Share-Card", "generic");
            res.redirect(302, "/og.png");
            return;
        }
        // Kampanya derin bağlantısı: /c/KOD. Kod normalize edilir, kampanya aktifse kod + mağaza
        // düğmeleri gösterilir (partnerin kartındaki bağlantı burasıdır).
        const campaignPage = /^\/c\/([^/]{1,40})\/?$/.exec(path);
        if (campaignPage) {
            const code = normalizeCampaignCode(decodeURIComponent(campaignPage[1]));
            const campaign = code ? parseCampaign(code, (await getFirestore().doc(`campaigns/${code}`).get()).data()) : null;
            res.set("Content-Type", "text/html; charset=utf-8");
            res.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
            // Önbellek kapalı: her ziyaret buraya ulaşsın ki sayılabilsin (kampanya sayfası düşük trafiklidir).
            res.set("Cache-Control", "private, no-store");
            if (campaign && campaign.active) {
                if (req.method === "GET") {
                    await recordHit(getFirestore(), campaign.id, isBot(req.get("user-agent")) ? "preview" : "visit")
                        .catch((e) => logger.error("campaign hit failed:", e?.message || e));
                }
                res.status(200).send(renderCampaignPage(req.get("accept-language"), campaign.id, campaign.description));
            } else {
                res.status(404).send(renderCampaignMissingPage(req.get("accept-language")));
            }
            return;
        }
        const page = /^\/s\/([^/]{1,80})\/?$/.exec(path);
        const api = /^\/api\/share\/([^/]{1,80})\/?$/.exec(path);
        try {
            if (api) {
                const code = codeFromSegment(api[1]);
                const doc = code ? await readShare(code) : null;
                if (!doc) {
                    res.set("Cache-Control", "public, max-age=60");
                    res.status(404).json({ error: "not_found" });
                    return;
                }
                res.set("Cache-Control", "public, max-age=300, s-maxage=600");
                res.set("Content-Type", "application/json; charset=utf-8");
                res.status(200).send(`{"v":1,"lang":${JSON.stringify(doc.lang)},"name":${JSON.stringify(doc.name)},"brand":${JSON.stringify(doc.brand)},"data":${doc.dataJson}}`);
                return;
            }
            const code = page ? codeFromSegment(page[1]) : null;
            const doc = code ? await readShare(code) : null;
            res.set("Content-Type", "text/html; charset=utf-8");
            res.set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
            if (!doc || !code) {
                res.set("Cache-Control", "public, max-age=60");
                res.status(404).send(renderMissingPage(req.get("accept-language")));
                return;
            }
            res.set("Cache-Control", "public, max-age=300, s-maxage=600");
            res.status(200).send(renderSharePage(doc, code));
        } catch (error: any) {
            logger.error("share failed:", error?.message || error);
            res.set("Cache-Control", "no-store");
            res.status(500).send("Server error");
        }
    },
);

/* AdMob raporu için gizli değerler: yayıncı hesabının OAuth istemcisi ve yenileme belirteci
 * (AdMob API servis hesabı kabul etmez). Yayıncı kimliği gizli değildir, uygulama kimliklerinde zaten görünür. */
const ADMOB_SECRETS = ["ADMOB_CLIENT_ID", "ADMOB_CLIENT_SECRET", "ADMOB_REFRESH_TOKEN"];
const ADMOB_PUBLISHER_ID = "pub-5745551393591703";
// Bu uygulamanın AdMob uygulama kimlikleri (Android ve iOS). Aynı AdMob hesabında başka uygulamalar da var:
// rapor yalnız bunlara süzülür. Kimlikler gizli değildir, uygulama yapılandırmasında zaten görünür.
const ADMOB_APP_IDS = ["ca-app-pub-5745551393591703~9022078771", "ca-app-pub-5745551393591703~1249093946"];
function admobConfig() {
    return {
        clientId: String(process.env.ADMOB_CLIENT_ID || ""),
        clientSecret: String(process.env.ADMOB_CLIENT_SECRET || ""),
        refreshToken: String(process.env.ADMOB_REFRESH_TOKEN || ""),
        publisherId: ADMOB_PUBLISHER_ID,
        appIds: ADMOB_APP_IDS,
    };
}

/* Mağaza indirme raporları. App Store: App Store Connect API anahtarı (yalnız "Sales and Reports" yetkili).
 * Play: fonksiyonun kendi servis hesabı Play Console'a "rapor görme" yetkisiyle davetlidir, anahtar dosyası yoktur. */
const STORE_SECRETS = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_PRIVATE_KEY", "ASC_VENDOR_NUMBER"];
const PLAY_REPORT_BUCKET = "pubsite_prod_8552044612219684265";
function appleStoreConfig() {
    return {
        keyId: String(process.env.ASC_KEY_ID || "").trim(),
        issuerId: String(process.env.ASC_ISSUER_ID || "").trim(),
        privateKey: String(process.env.ASC_PRIVATE_KEY || ""),
        vendorNumber: String(process.env.ASC_VENDOR_NUMBER || "").trim(),
    };
}
/* Apple Ads bağlantısı: tek JSON gizli değer. "{}" iken bağlantı yok sayılır. */
const APPLE_ADS_SECRETS = ["APPLE_ADS_CREDENTIALS"];
const appleAdsCredentials = () => parseAppleAdsCredentials(String(process.env.APPLE_ADS_CREDENTIALS || ""));

const readBucket: BucketReader = async (bucket, path) => {
    const file = getStorage().bucket(bucket).file(path);
    const [exists] = await file.exists();
    if (!exists) return null;
    const [data] = await file.download();
    return data;
};

/* ───────────── Yönetim paneli ─────────────
 * Panel (hosting /admin) yalnız bu fonksiyonla konuşur. Yetki: Auth özel yetkisi + admins/{uid} belgesi.
 * "session.check" eylemi yetkisiz de çağrılabilir: girişi denetler, bekleyen davet varsa yetkiyi verir.
 * Ayrıntı: admin/api.ts, admin/auth.ts. */
export const adminApi = onCall(
    { region: REGION, cors: true, timeoutSeconds: 540, memory: "1GiB", maxInstances: 5, secrets: [...ADMOB_SECRETS, ...STORE_SECRETS, ...APPLE_ADS_SECRETS] },
    async (request) => {
        const data = (request.data || {}) as Record<string, unknown>;
        const db = getFirestore();
        try {
            if (data.action === "session.check") return await checkSession(db, getAuth(), request.auth);
            const actor = await requireAdmin(db, request.auth);
            // Reklam gelirini elle çekme (geçmiş dönem için): gizli değerler yalnız bu dosyada okunur.
            if (data.action === "revenue.syncAds") {
                const p = (data.params || {}) as Record<string, unknown>;
                const to = typeof p.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.to) ? p.to : istanbulDay();
                const from = typeof p.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.from) ? p.from : addDays(to, -29);
                return { days: await syncAdmob(db, admobConfig(), from, to) };
            }
            // Mağaza rakamlarını elle çekme (geçmiş dönem için).
            if (data.action === "stores.sync") {
                const p = (data.params || {}) as Record<string, unknown>;
                const to = typeof p.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.to) ? p.to : istanbulDay();
                const from = typeof p.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.from) ? p.from : addDays(to, -29);
                return await syncStores(db, { apple: appleStoreConfig(), playBucket: PLAY_REPORT_BUCKET, read: readBucket }, from, to);
            }
            if (data.action === "ads.sync") {
                const cred = appleAdsCredentials();
                if (!cred) throw new HttpsError("failed-precondition", "Apple Ads anahtarı henüz girilmedi.");
                return await syncAppleAds(db, cred, new Date().toISOString().slice(0, 10));
            }
            const result = await handleAdmin({ db, auth: getAuth(), actor }, data.action, data.params);
            return data.action === "ads.get" ? { ...(result as object), connected: !!appleAdsCredentials() } : result;
        } catch (error: any) {
            if (error instanceof HttpsError) throw error;
            logger.error("adminApi failed:", data.action, error?.message || error);
            throw new HttpsError("internal", String(error?.message || "Admin call failed.").slice(0, 300));
        }
    },
);

/* ───────────── Uygulama kayıtları (4.4.0 ve sonrası) ─────────────
 * registerInstall: açılışta günde bir kez; kurulum, sürüm, dil ve push token. unregisterPush: çıkışta.
 * reportError: yakalanan hatalar ve başarısız taramalar. Ayrıntı: admin/telemetry.ts. */
export const registerInstall = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const input = parseInstall((request.data || {}) as Record<string, unknown>);
        if (!input) throw new HttpsError("invalid-argument", "Invalid install payload.");
        const anonymous = request.auth.token?.firebase?.sign_in_provider === "anonymous";
        return saveInstall(getFirestore(), request.auth.uid, anonymous, input);
    },
);

export const unregisterPush = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        return dropPushToken(getFirestore(), request.auth.uid, (request.data || {}).installId);
    },
);

export const reportError = onCall(
    { region: REGION, cors: true, timeoutSeconds: 30, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        const input = parseErrorReport((request.data || {}) as Record<string, unknown>);
        if (!input) throw new HttpsError("invalid-argument", "Invalid error payload.");
        return reportClientError(getFirestore(), request.auth.uid, input);
    },
);

/* ───────────── Bağlantı sayacı ─────────────
 * /go/ios?c=ANAHTAR ve /go/android?c=ANAHTAR  -> mağaza tıklamasını sayar, mağazaya yönlendirir.
 * /t?c=ANAHTAR                                -> ziyareti sayar (tanıtım sayfasındaki görünmez görsel).
 * Kişisel veri saklanmaz. Ayrıntı: admin/track.ts. */
export const track = onRequest(
    { region: REGION, timeoutSeconds: 15, memory: "256MiB", maxInstances: 10 },
    async (req, res) => {
        res.set("X-Content-Type-Options", "nosniff");
        res.set("Cache-Control", "private, no-store");
        if (req.method !== "GET" && req.method !== "HEAD") {
            res.status(405).send("Method not allowed");
            return;
        }
        const path = String(req.path || "/");
        const key = cleanKey(req.query.c);
        const bot = isBot(req.get("user-agent"));
        const go = /^\/go\/(ios|android)\/?$/.exec(path);
        try {
            if (go) {
                const platform = go[1] as "ios" | "android";
                if (!bot && req.method === "GET") await recordHit(getFirestore(), key, platform === "ios" ? "store_ios" : "store_android");
                res.redirect(302, storeUrl(platform, key));
                return;
            }
            if (/^\/t\/?$/.test(path)) {
                if (req.method === "GET") await recordHit(getFirestore(), key, bot ? "preview" : "visit");
                // 1x1 saydam GIF: farklı alan adındaki sayfadan <img> ile çağrılabilir, CORS gerekmez.
                res.set("Content-Type", "image/gif");
                res.status(200).send(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));
                return;
            }
        } catch (error: any) {
            logger.error("track failed:", error?.message || error);
            if (go) {
                res.redirect(302, storeUrl(go[1] as "ios" | "android", key));
                return;
            }
        }
        res.status(404).send("Not found");
    },
);

/* ───────────── RevenueCat webhook ─────────────
 * RevenueCat panelinde webhook adresi bu fonksiyondur; Authorization başlığı RC_WEBHOOK_AUTH gizli değeriyle eşleşmelidir.
 * Olaylar rc_events'e, günlük gelir rev_daily'ye, abonelik özeti users/{uid}.rc alanına yazılır. */
export const rcWebhook = onRequest(
    { region: REGION, timeoutSeconds: 30, memory: "256MiB", maxInstances: 10, secrets: ["RC_WEBHOOK_AUTH"] },
    async (req, res) => {
        if (req.method !== "POST") {
            res.status(405).send("Method not allowed");
            return;
        }
        const expected = String(process.env.RC_WEBHOOK_AUTH || "");
        const got = String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
        if (!expected || got.length !== expected.length || !timingSafeEqual(Buffer.from(got), Buffer.from(expected))) {
            res.status(401).send("Unauthorized");
            return;
        }
        const event = parseRcEvent(req.body);
        if (!event) {
            res.status(400).send("Bad event");
            return;
        }
        try {
            await applyRcEvent(getFirestore(), event);
            res.status(200).send("ok");
        } catch (error: any) {
            logger.error("rcWebhook failed:", error?.message || error);
            // 5xx: RevenueCat olayı yeniden dener.
            res.status(500).send("error");
        }
    },
);

/* ───────────── Zamanlanmış işler ───────────── */
export const nightlyRollup = onSchedule(
    { region: REGION, schedule: "15 0 * * *", timeZone: "Europe/Istanbul", timeoutSeconds: 540, memory: "1GiB" },
    async () => {
        try {
            await runDailyRollup(getFirestore(), getAuth());
        } catch (error: any) {
            // Zamanlanmış işin hatası panelin Hatalar ekranına düşer; iş yine başarısız sayılır (yeniden denenir).
            await logServerError(getFirestore(), "job", `nightlyRollup: ${String(error?.message || error)}`);
            throw error;
        }
    },
);

/** Reklam geliri: her sabah son 3 gün yeniden çekilir (AdMob tahmini kazancı birkaç gün içinde kesinleştirir). */
export const admobDaily = onSchedule(
    { region: REGION, schedule: "40 9 * * *", timeZone: "Europe/Istanbul", timeoutSeconds: 120, memory: "256MiB", secrets: ADMOB_SECRETS },
    async () => {
        const today = istanbulDay();
        try {
            const n = await syncAdmob(getFirestore(), admobConfig(), addDays(today, -3), today);
            logger.info(`admobDaily: ${n} gün yazıldı`);
        } catch (error: any) {
            await logServerError(getFirestore(), "job", `admobDaily: ${String(error?.message || error)}`);
            throw error;
        }
    },
);

/** Mağaza indirme raporları: her gün son 10 gün yeniden çekilir (Play raporu birkaç gün gecikmeli gelir ve geriye dönük düzelir). */
export const storeDaily = onSchedule(
    { region: REGION, schedule: "10 10 * * *", timeZone: "Europe/Istanbul", timeoutSeconds: 300, memory: "512MiB", secrets: STORE_SECRETS },
    async () => {
        const today = istanbulDay();
        const r = await syncStores(getFirestore(), { apple: appleStoreConfig(), playBucket: PLAY_REPORT_BUCKET, read: readBucket }, addDays(today, -10), today);
        logger.info(`storeDaily: iOS ${r.ios} gün, Android ${r.android} gün`);
        for (const e of r.errors) await logServerError(getFirestore(), "job", `storeDaily: ${e}`);
    },
);

/** Apple Ads toplamları: günde üç kez (Apple raporu birkaç saat gecikir). Anahtar yoksa hiçbir şey yapmaz. */
export const appleAdsSync = onSchedule(
    { region: REGION, schedule: "20 9,15,21 * * *", timeZone: "Europe/Istanbul", timeoutSeconds: 120, memory: "256MiB", secrets: APPLE_ADS_SECRETS },
    async () => {
        const cred = appleAdsCredentials();
        if (!cred) return;
        const r = await syncAppleAds(getFirestore(), cred, new Date().toISOString().slice(0, 10));
        logger.info(`appleAdsSync: ${r.message}`);
        if (!r.ok) await logServerError(getFirestore(), "job", `appleAdsSync: ${r.message}`);
    },
);

export const maintenance = onSchedule(
    { region: REGION, schedule: "every 30 minutes", timeoutSeconds: 300, memory: "512MiB" },
    async () => {
        const db = getFirestore();
        const failed = async (name: string, e: any) => {
            logger.error(`${name} failed:`, e?.message || e);
            await logServerError(db, "job", `${name}: ${String(e?.message || e)}`);
            return 0;
        };
        const expired = await expirePremium(db).catch((e) => failed("expirePremium", e));
        const receipts = await checkReceipts(db).catch((e) => failed("checkReceipts", e));
        if (expired || receipts) logger.info(`maintenance: premium süresi dolan ${expired}, makbuzu denetlenen gönderim ${receipts}`);
    },
);

/** Hesap silme akışında uygulama çağırır (4.4.0 ve sonrası): kullanıcıya bağlı izleme kayıtları (kurulum, hata, kullanım) silinir.
 * Eski sürümden silinen hesapların kayıtlarını gece işi temizler (rollup.ts purgeOrphans). */
export const deleteMyTelemetry = onCall(
    { region: REGION, cors: true, timeoutSeconds: 60, memory: "256MiB" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
        await purgeUserTelemetry(getFirestore(), request.auth.uid);
        return { ok: true };
    },
);
