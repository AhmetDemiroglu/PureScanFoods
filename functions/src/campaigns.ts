/* Kampanya kodu kullanımı: tipler, savunmacı kampanya ayrıştırma ve redeemCode akışı.
 * Veri modeli (hepsini sunucu yazar, istemciye kapalı):
 *   campaigns/{KOD}                      kampanya tanımı + redemptionCount sayacı (konsoldan elle düzenlenir)
 *   campaigns/{KOD}/redemptions/{uid}    hesap bazlı tek kullanım kilidi (reserved | granted)
 *   campaigns/{KOD}/devices/{hash}       cihaz bazlı tek kullanım kilidi
 *   reward_ledger/{autoId}               ortak ödül defteri (kupon ve ileride çark)
 *   redeem_attempts/{uid}                günlük deneme sayacı
 *   store_offer_claims/u_{uid} ve d_{hash}  ÖMÜR BOYU tek mağaza ödülü kilidi (kampanyalar arası)
 * Kampanyalar arası kilit (Ahmet 2026-12-01): mağaza ödülü veren kampanyalar (ücretsiz ay) hesap ve
 * cihaz başına ömür boyu BİR kez kullanılır; farklı kampanyaların kodları sırayla zincirlenemez.
 * Play'de developer-determined offer için tekrar denetimi bize bırakılmıştır, bu kilit onu kapatır.
 * Kampanya belgesinde `stackable: true` yazılırsa o kampanya kilide girmez (ör. indirim kampanyası).
 * Kampanya dokümanı elle düzenlendiği için her alan savunmacı okunur; bozuk doküman "invalid" sayılır. */
import { createHash } from "node:crypto";
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { CAMPAIGN_APP, appleRedeemUrl } from "./campaignConfig";
import { normalizeCampaignCode } from "./campaignCode";

export type RedeemPlatform = "ios" | "android";
export type RedeemStage = "preview" | "redeem" | "confirm";

export type RedeemErrorReason =
    | "invalid"
    | "expired"
    | "cap_reached"
    | "already_used"
    | "already_premium"
    | "not_signed_in"
    | "too_many_attempts";

export type RedeemResult =
    | { status: "ok"; stage: "preview"; campaign: { id: string; type: CampaignType; credits?: number; autoRenews: boolean; description: Record<string, string> } }
    | { status: "ok"; stage: "redeem"; granted: { type: "scan_credits"; credits: number } }
    | { status: "ok"; stage: "redeem"; handoff: { ios?: { redeemUrl: string }; android?: { productId: string; basePlanId: string; offerId: string } } }
    | { status: "ok"; stage: "confirm" }
    | { status: "error"; reason: RedeemErrorReason };

type CampaignType = "store_offer" | "scan_credits";

interface Campaign {
    id: string;
    active: boolean;
    type: CampaignType;
    startAt: Date | null;
    endAt: Date | null;
    maxRedemptions: number | null;
    allowWhenPremium: boolean;
    /** true ise kampanyalar arası tek ödül kilidine girmez. */
    stackable: boolean;
    platforms: RedeemPlatform[];
    description: Record<string, string>;
    credits: number;
    ios: { offerCode: string; appId: string } | null;
    android: { productId: string; basePlanId: string; offerId: string } | null;
}

function asDate(v: unknown): Date | null {
    if (v instanceof Timestamp) return v.toDate();
    return null;
}

function asBoundedInt(v: unknown, min: number, max: number): number | null {
    return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
}

function asIdString(v: unknown): string | null {
    return typeof v === "string" && /^[A-Za-z0-9._:-]{1,80}$/.test(v) ? v : null;
}

/** Konsoldan elle girilen kampanya dokümanını ayrıştırır; kullanılabilir değilse null.
 * Alan VARSA ama tipi bozuksa kampanya tümden geçersiz sayılır (kapalı kalır): yazım hatası
 * tavanı ya da tarih penceresini sessizce kaldırmasın. Alan hiç yoksa varsayılan geçerlidir. */
export function parseCampaign(id: string, data: Record<string, unknown> | undefined): Campaign | null {
    if (!data) return null;
    const type = data.type === "store_offer" || data.type === "scan_credits" ? data.type : null;
    if (!type) return null;

    // Bozuk alan kampanyayı kapatır: null özel değeri "yok" demektir, o geçerlidir.
    const missing = (v: unknown) => v === undefined || v === null;
    if (!missing(data.maxRedemptions) && asBoundedInt(data.maxRedemptions, 1, 10_000_000) === null) return null;
    if (!missing(data.startAt) && asDate(data.startAt) === null) return null;
    if (!missing(data.endAt) && asDate(data.endAt) === null) return null;
    if (!missing(data.platforms) && !Array.isArray(data.platforms)) return null;

    const platformsRaw = Array.isArray(data.platforms) ? data.platforms : ["ios", "android"];
    const platforms = platformsRaw.filter((p): p is RedeemPlatform => p === "ios" || p === "android");
    if (platforms.length === 0) return null;

    const reward = (data.reward && typeof data.reward === "object" ? data.reward : {}) as Record<string, unknown>;
    let credits = 0;
    let ios: Campaign["ios"] = null;
    let android: Campaign["android"] = null;
    if (type === "scan_credits") {
        const c = asBoundedInt(reward.credits, 1, 1000);
        if (c === null) return null;
        credits = c;
    } else {
        const iosRaw = (reward.ios && typeof reward.ios === "object" ? reward.ios : null) as Record<string, unknown> | null;
        const androidRaw = (reward.android && typeof reward.android === "object" ? reward.android : null) as Record<string, unknown> | null;
        const offerCode = iosRaw ? asIdString(iosRaw.offerCode) : null;
        if (offerCode) ios = { offerCode, appId: asIdString(iosRaw?.appId) ?? CAMPAIGN_APP.appleAppId };
        const productId = androidRaw ? asIdString(androidRaw.productId) : null;
        const basePlanId = androidRaw ? asIdString(androidRaw.basePlanId) : null;
        const offerId = androidRaw ? asIdString(androidRaw.offerId) : null;
        if (productId && basePlanId && offerId) android = { productId, basePlanId, offerId };
        // store_offer en az bir platform tanımı ister; platform listesi de tanımlı tarafla sınırlanır.
        if (!ios && !android) return null;
    }

    return {
        id,
        active: data.active === true,
        type,
        startAt: asDate(data.startAt),
        endAt: asDate(data.endAt),
        maxRedemptions: asBoundedInt(data.maxRedemptions, 1, 10_000_000),
        allowWhenPremium: data.allowWhenPremium === true,
        stackable: data.stackable === true,
        platforms,
        description: parseDescription(data.description),
        credits,
        ios,
        android,
    };
}

/** Açıklama üç dilde gösterilir: {tr, en, es} haritası beklenir; düz metin üç dile birden sayılır. */
function parseDescription(v: unknown): Record<string, string> {
    if (typeof v === "string") {
        const s = v.slice(0, 500);
        return { tr: s, en: s, es: s };
    }
    if (v && typeof v === "object") {
        const out: Record<string, string> = {};
        for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
            if (typeof val === "string" && /^[a-z]{2}$/.test(k)) out[k] = val.slice(0, 500);
        }
        return out;
    }
    return {};
}

/** Cihaz kimliğini karmaya çevirir; biçimsiz değerde null (yalnız hesap kilidiyle devam edilir, akış kesilmez). */
export function deviceHashOf(deviceId: unknown): string | null {
    if (typeof deviceId !== "string" || !/^[A-Za-z0-9._-]{8,128}$/.test(deviceId)) return null;
    return createHash("sha256").update(deviceId).digest("hex");
}

function storeHandoff(campaign: Campaign, platform: RedeemPlatform): RedeemResult {
    if (platform === "ios" && campaign.ios) {
        return { status: "ok", stage: "redeem", handoff: { ios: { redeemUrl: appleRedeemUrl(campaign.ios.offerCode, campaign.ios.appId) } } };
    }
    if (platform === "android" && campaign.android) {
        return { status: "ok", stage: "redeem", handoff: { android: campaign.android } };
    }
    return { status: "error", reason: "invalid" };
}

/** Kampanyalar arası kilit belgesi bu isteği engelliyor mu?
 * Aynı kullanıcının aynı kampanyası engellemez (yarıda kalan akış devam eder). Önceki kampanya artık
 * kullanılamıyorsa (kapalı ya da süresi dolmuş) VE mağaza adımı hiç kesinleşmemişse kilit devredilir:
 * yarıda bırakıp kampanyası biten dürüst kullanıcı sonsuza dek kilitli kalmasın. */
async function claimBlocks(
    tx: FirebaseFirestore.Transaction,
    db: Firestore,
    snap: FirebaseFirestore.DocumentSnapshot,
    code: string,
    uid: string,
    now: Date,
): Promise<boolean> {
    if (!snap.exists) return false;
    const prevId = String(snap.get("campaignId") || "");
    const prevUid = String(snap.get("uid") || "");
    if (prevId === code && prevUid === uid) return false;
    if (!prevId || !prevUid) return true;
    const prevRef = db.doc(`campaigns/${prevId}`);
    const prev = parseCampaign(prevId, (await tx.get(prevRef)).data());
    const prevRedemption = await tx.get(prevRef.collection("redemptions").doc(prevUid));
    const prevDead = !prev || !prev.active || (!!prev.endAt && now > prev.endAt);
    const prevUnconfirmed = !prevRedemption.exists || prevRedemption.get("status") !== "granted";
    return !(prevDead && prevUnconfirmed);
}

export interface RedeemInput {
    uid: string;
    isAnonymous: boolean;
    code: unknown;
    deviceId: unknown;
    platform: unknown;
    clientPremium: boolean;
    stage: unknown;
}

/** redeemCode akışının tamamı. Beklenen sonuçlar hata fırlatmaz, yapı döner. */
export async function handleRedeemCode(db: Firestore, input: RedeemInput): Promise<RedeemResult> {
    if (input.isAnonymous) return { status: "error", reason: "not_signed_in" };
    const stage: RedeemStage = input.stage === "redeem" || input.stage === "confirm" ? input.stage : "preview";
    const platform: RedeemPlatform | null = input.platform === "ios" || input.platform === "android" ? input.platform : null;
    const code = normalizeCampaignCode(input.code);
    if (!code || !platform) return { status: "error", reason: "invalid" };

    if (stage === "confirm") {
        // Mağaza akışı bitince rezervasyon kesinleştirilir. Kampanya bu arada kapanmış, tavana
        // ulaşmış ya da kullanıcı premium olmuş olabilir: hiçbiri kesinleştirmeyi engellemez,
        // ödülün kendisi zaten mağazada açıldı. Yalnız rezervasyon dokümanına bakılır.
        const redemptionRef = db.doc(`campaigns/${code}`).collection("redemptions").doc(input.uid);
        return db.runTransaction<RedeemResult>(async (tx) => {
            const snap = await tx.get(redemptionRef);
            if (!snap.exists) return { status: "error", reason: "invalid" };
            if (snap.get("status") !== "granted") {
                tx.update(redemptionRef, { status: "granted", confirmedAt: FieldValue.serverTimestamp(), confirmedBy: "client" });
                tx.create(db.collection("reward_ledger").doc(), {
                    uid: input.uid,
                    source: "campaign",
                    campaignId: code,
                    type: snap.get("type") === "scan_credits" ? "scan_credits" : "store_offer",
                    status: "granted",
                    platform,
                    createdAt: FieldValue.serverTimestamp(),
                });
            }
            return { status: "ok", stage: "confirm" };
        });
    }

    // Günlük deneme sınırı: kod tarama saldırısını ve kaba kuvveti keser (share_limits deseni).
    const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    const limitRef = db.doc(`redeem_attempts/${input.uid}`);
    const allowed = await db.runTransaction(async (tx) => {
        const snap = await tx.get(limitRef);
        const cur = snap.exists && snap.get("day") === day ? Number(snap.get("count") || 0) : 0;
        if (cur >= CAMPAIGN_APP.dailyAttemptLimit) return false;
        tx.set(limitRef, { day, count: cur + 1 });
        return true;
    });
    if (!allowed) return { status: "error", reason: "too_many_attempts" };

    const campaignRef = db.doc(`campaigns/${code}`);
    const campaignSnap = await campaignRef.get();
    const campaign = parseCampaign(code, campaignSnap.data());
    if (!campaign || !campaign.active) return { status: "error", reason: "invalid" };
    if (!campaign.platforms.includes(platform)) return { status: "error", reason: "invalid" };
    const now = new Date();
    if (campaign.startAt && now < campaign.startAt) return { status: "error", reason: "invalid" };
    if (campaign.endAt && now > campaign.endAt) return { status: "error", reason: "expired" };

    // Premium kontrolü kod tüketilmeden yapılır (premium kullanıcı kodu boşa harcamasın).
    // Firestore alanı RevenueCat'ten geri kalabilir, istemci ipucu (clientPremium) bu boşluğu kapatır.
    if (!campaign.allowWhenPremium) {
        const userSnap = await db.doc(`users/${input.uid}`).get();
        const serverPremium = userSnap.exists && userSnap.get("subscriptionStatus") === "premium";
        if (serverPremium || input.clientPremium) return { status: "error", reason: "already_premium" };
    }

    const deviceHash = deviceHashOf(input.deviceId);
    const redemptionRef = campaignRef.collection("redemptions").doc(input.uid);
    const deviceRef = deviceHash ? campaignRef.collection("devices").doc(deviceHash) : null;

    return db.runTransaction<RedeemResult>(async (tx) => {
        const freshCampaign = await tx.get(campaignRef);
        const redemptionSnap = await tx.get(redemptionRef);
        const deviceSnap = deviceRef ? await tx.get(deviceRef) : null;

        const parsed = parseCampaign(code, freshCampaign.data());
        if (!parsed || !parsed.active) return { status: "error", reason: "invalid" };

        if (redemptionSnap.exists) {
            if (redemptionSnap.get("status") === "reserved" && parsed.type === "store_offer") {
                // Yarıda kalan mağaza akışı: aynı yönlendirme tekrar verilir, hiçbir sayaç artmaz.
                return stage === "preview"
                    ? { status: "ok", stage: "preview", campaign: { id: parsed.id, type: parsed.type, autoRenews: true, description: parsed.description } }
                    : storeHandoff(parsed, platform);
            }
            return { status: "error", reason: "already_used" };
        }
        if (deviceSnap?.exists && deviceSnap.get("uid") !== input.uid) return { status: "error", reason: "already_used" };

        // Kampanyalar arası kilit: başka bir mağaza ödülü kampanyası bu hesapta ya da cihazda kullanılmışsa
        // reddedilir. Sebep kodu bilinçli olarak "already_used": istemci yalnız bildiği kodları çevirir,
        // yeni kod eklemek uygulama güncellemesi isterdi.
        const claimUserRef = db.doc(`store_offer_claims/u_${input.uid}`);
        const claimDeviceRef = deviceHash ? db.doc(`store_offer_claims/d_${deviceHash}`) : null;
        const lockApplies = parsed.type === "store_offer" && !parsed.stackable;
        if (lockApplies) {
            for (const ref of [claimUserRef, claimDeviceRef]) {
                if (ref && (await claimBlocks(tx, db, await tx.get(ref), code, input.uid, now))) {
                    return { status: "error", reason: "already_used" };
                }
            }
        }

        const count = Number(freshCampaign.get("redemptionCount") || 0);
        if (parsed.maxRedemptions !== null && count >= parsed.maxRedemptions) return { status: "error", reason: "cap_reached" };

        if (stage === "preview") {
            return {
                status: "ok",
                stage: "preview",
                campaign: {
                    id: parsed.id,
                    type: parsed.type,
                    ...(parsed.type === "scan_credits" ? { credits: parsed.credits } : {}),
                    autoRenews: parsed.type === "store_offer",
                    description: parsed.description,
                },
            };
        }

        const base = { platform, type: parsed.type, deviceHash: deviceHash ?? null, reservedAt: FieldValue.serverTimestamp() };
        tx.update(campaignRef, { redemptionCount: FieldValue.increment(1) });
        // set (create değil): Ahmet konsoldan rezervasyonu iade ederse cihaz dokümanı kalmış olabilir,
        // aynı kullanıcının yeniden denemesi ALREADY_EXISTS ile kırılmasın.
        if (deviceRef) tx.set(deviceRef, { uid: input.uid, createdAt: FieldValue.serverTimestamp() });

        if (parsed.type === "scan_credits") {
            tx.set(redemptionRef, { ...base, status: "granted", confirmedAt: FieldValue.serverTimestamp(), confirmedBy: "server" });
            tx.set(db.doc(`users/${input.uid}`), { bonusScanCredits: FieldValue.increment(parsed.credits) }, { merge: true });
            tx.create(db.collection("reward_ledger").doc(), {
                uid: input.uid,
                source: "campaign",
                campaignId: code,
                type: "scan_credits",
                credits: parsed.credits,
                status: "granted",
                platform,
                createdAt: FieldValue.serverTimestamp(),
            });
            return { status: "ok", stage: "redeem", granted: { type: "scan_credits", credits: parsed.credits } };
        }

        // store_offer: tavan rezervasyonda düşer; kesinleşme confirm aşamasında.
        tx.set(redemptionRef, { ...base, status: "reserved" });
        if (lockApplies) {
            const claim = { uid: input.uid, campaignId: code, createdAt: FieldValue.serverTimestamp() };
            tx.set(claimUserRef, claim);
            if (claimDeviceRef) tx.set(claimDeviceRef, claim);
        }
        return storeHandoff(parsed, platform);
    });
}
