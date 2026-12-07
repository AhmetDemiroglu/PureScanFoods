/* Lina çarkı: haftalık tek çevirme, ödül seçimi SUNUCUDA.
 * Ekonomi kuralları (Ahmet 2026-12-01): haftalık haklar bilinçli sınırlı, çark onları şişirmez.
 *  - Küçük ödül en çok +1 tarama; bonus bakiye tavanı var (üstündeyse +1 havuzdan çıkarılır).
 *  - Orta ödül süreli: 1 hafta reklamsız + 10 tarama (boost), hafta bitince kendiliğinden ölür, birikmez.
 *  - Büyük ödüller mağaza kuponu (1 ay ücretsiz abonelik): bedava hak değil, abone adayı üretir.
 *  - Premium havuzu (Ahmet 2026-12-01): sık ödül +1 AI görsel hakkı (bekleyen bonus tavanlı, birikmez),
 *    boş dilim ve çok seyrek arkadaşa hediye kuponu. Her hafta hediye kuponu vermek reddedildi.
 *  - Güncelleme (Ahmet 2026-12-07): tarama dilimi +1 ile +10 arası kademeli, çarkta boş çıkmaz.
 *    Uygun olmayan dilim (tavan dolu, boost aktif, kupon kullanılmış) artık boşa değil, havuzun en küçük
 *    ödüllü dilimine (teselli) döner. Boş, yalnız havuza bilerek "boş dilim" konursa çıkar.
 * Havuz ve ağırlıklar config/wheel belgesinden okunur: Ahmet panelden oynar, kod değişmez.
 * Haftalık kilit takvim haftasına (Pazartesi, İstanbul) ve CİHAZA bağlıdır; hesap da ayrıca
 * işaretlenir ki çıkış/giriş ya da ikinci cihazla tekrar çevrilmesin. Anonim kullanıcı da çevirir.
 *
 * Veri:
 *   config/wheel                               havuz tanımı (elle düzenlenir, savunmacı okunur)
 *   wheel_spins/{hafta}_{cihazKarması} ve .../{hafta}_u{uid}   haftalık kilit
 *   reward_ledger/{autoId}                     ödül defteri (kuponla ortak)
 *   users/{uid}.bonusScanCredits / .bonusImageCredits / .boost   hak tanımları (yalnız sunucu kurar)
 */
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { deviceHashOf } from "./campaigns";

/** "none": düşük olasılıklı boş dilim. Ödül vermez ama haftalık hakkı tüketir; Lina üzülür,
 * kullanıcı haftaya yine gelir. Ekonomi emniyeti: büyük ödül yüzdesini düşük tutmayı kolaylaştırır. */
export type WheelRewardType = "scan_credits" | "image_credits" | "boost_week" | "coupon" | "none";

export interface WheelReward {
    id: string;
    type: WheelRewardType;
    weight: number;
    credits: number;
    scans: number;
    days: number;
    /** coupon: campaigns koleksiyonundaki kod (kullanıcıya da bu kod gösterilir). */
    campaignId: string;
}

interface WheelConfig {
    free: WheelReward[];
    premium: WheelReward[];
    bonusCap: number;
    /** Bekleyen AI görsel bonusu bu tavana ulaşınca görsel dilimi boşa döner (birikme olmaz). */
    imageBonusCap: number;
}

export type SpinResult =
    | { status: "ok"; stage: "status"; canSpin: boolean; nextSpinAt: number; pool: Array<{ id: string; type: WheelRewardType; credits?: number; scans?: number; days?: number; percent: number }> }
    | { status: "ok"; stage: "spin"; reward: { id: string; type: WheelRewardType; credits?: number; scans?: number; days?: number; campaignId?: string }; expiresAt?: number }
    | { status: "error"; reason: "already_spun" | "unavailable" | "invalid" };

export const SCAN_CREDITS_MAX = 10;
export const IMAGE_CREDITS_MAX = 5;

/** Teselli dilimi: uygun olmayan dilimin yerine verilen en küçük ödül. Önce en az haklı tarama dilimi,
 * yoksa en az haklı görsel dilimi. Bekleyen hak tavanı aşılsa da verilir: tavan büyük dilimleri keser,
 * kullanıcı tavanın üstünde haftada en çok bu küçük ödül kadar biriktirir. İkisi de yoksa null (dilim boşa döner). */
export function consolationOf(pool: WheelReward[]): WheelReward | null {
    for (const type of ["scan_credits", "image_credits"] as const) {
        const best = pool.filter((r) => r.type === type).sort((a, b) => a.credits - b.credits)[0];
        if (best) return best;
    }
    return null;
}

function parseReward(v: unknown): WheelReward | null {
    if (!v || typeof v !== "object") return null;
    const r = v as Record<string, unknown>;
    const type = r.type === "scan_credits" || r.type === "image_credits" || r.type === "boost_week" || r.type === "coupon" || r.type === "none" ? r.type : null;
    const id = typeof r.id === "string" && /^[a-z0-9_-]{1,30}$/.test(r.id) ? r.id : null;
    const weight = typeof r.weight === "number" && r.weight > 0 && r.weight <= 1000 ? r.weight : null;
    if (!type || !id || weight === null) return null;
    const num = (x: unknown, min: number, max: number, def: number) =>
        typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? Math.floor(x) : def;
    const out: WheelReward = {
        id, type, weight,
        // Tarama dilimi en çok +10, AI görsel dilimi en çok +5 (görsel üretimi pahalı).
        credits: num(r.credits, 1, type === "scan_credits" ? SCAN_CREDITS_MAX : IMAGE_CREDITS_MAX, 1),
        scans: num(r.scans, 1, 50, 10),
        days: num(r.days, 1, 30, 7),
        campaignId: typeof r.campaignId === "string" && /^[A-Z0-9]{4,32}$/.test(r.campaignId) ? r.campaignId : "",
    };
    if (type === "coupon" && !out.campaignId) return null;
    return out;
}

export function parseWheelConfig(data: Record<string, unknown> | undefined): WheelConfig | null {
    if (!data) return null;
    const list = (v: unknown) => (Array.isArray(v) ? v.map(parseReward).filter((x): x is WheelReward => !!x) : []);
    const free = list(data.free);
    const premium = list(data.premium);
    if (free.length === 0) return null;
    const bonusCap = typeof data.bonusCap === "number" && data.bonusCap >= 1 && data.bonusCap <= 20 ? Math.floor(data.bonusCap) : 3;
    const imageBonusCap = typeof data.imageBonusCap === "number" && data.imageBonusCap >= 1 && data.imageBonusCap <= 20 ? Math.floor(data.imageBonusCap) : 2;
    return { free, premium: premium.length ? premium : free, bonusCap, imageBonusCap };
}

/** İstanbul takvim haftası anahtarı (Pazartesi başlar): "2026-W49" gibi. */
export function weekKey(now: Date = new Date()): string {
    // İstanbul sabit UTC+3.
    const ist = new Date(now.getTime() + 3 * 3600 * 1000);
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
    const week = Math.ceil(((d.getTime() - yearStart) / 86400000 + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Bir sonraki Pazartesi 00:00 (İstanbul) epoch ms. */
export function nextMondayIstanbul(now: Date = new Date()): number {
    const ist = new Date(now.getTime() + 3 * 3600 * 1000);
    const day = ist.getUTCDay() || 7;
    const next = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + (8 - day));
    return next - 3 * 3600 * 1000;
}

function pickWeighted(pool: WheelReward[], roll: number): WheelReward {
    const total = pool.reduce((a, r) => a + r.weight, 0);
    let x = roll * total;
    for (const r of pool) {
        x -= r.weight;
        if (x < 0) return r;
    }
    return pool[pool.length - 1];
}

export interface SpinInput {
    uid: string;
    deviceId: unknown;
    clientPremium: boolean;
    stage: unknown;
    /** Test edilebilirlik: 0-1 arası zar; üretimde Math.random. */
    roll?: number;
}

export async function handleSpinWheel(db: Firestore, input: SpinInput): Promise<SpinResult> {
    const stage = input.stage === "spin" ? "spin" : "status";
    const cfgSnap = await db.doc("config/wheel").get();
    const cfg = parseWheelConfig(cfgSnap.data());
    if (!cfg) return { status: "error", reason: "unavailable" };

    const userSnap = await db.doc(`users/${input.uid}`).get();
    // Premium: elle verilen (subscriptionStatus) YA DA mağaza aboneliği (RevenueCat webhook'unun yazdığı rc özeti).
    // Eskiden yalnız elle verilen tanınıyordu; mağaza abonesinde uygulamanın bildirdiği değere bakılıyordu, o değer
    // açılışta RevenueCat'ten geç geldiği için ilk istekte ücretsiz havuz dönüyordu (Ahmet 2026-12-07).
    const rc = userSnap.exists ? (userSnap.get("rc") as { entitled?: boolean; expiresAt?: Timestamp | null } | undefined) : undefined;
    const rcPremium = rc?.entitled === true && (!rc.expiresAt || rc.expiresAt.toMillis() > Date.now());
    const serverPremium = userSnap.exists && (userSnap.get("subscriptionStatus") === "premium" || rcPremium);
    const premium = serverPremium || input.clientPremium;
    const basePool = premium ? cfg.premium : cfg.free;

    const week = weekKey();
    const nextSpinAt = nextMondayIstanbul();
    const deviceHash = deviceHashOf(input.deviceId);
    const deviceRef = deviceHash ? db.doc(`wheel_spins/${week}_${deviceHash}`) : null;
    const userRef = db.doc(`wheel_spins/${week}_u${input.uid}`);

    if (stage === "status") {
        const [d, u] = await Promise.all([deviceRef?.get(), userRef.get()]);
        const total = basePool.reduce((a, r) => a + r.weight, 0);
        return {
            status: "ok",
            stage: "status",
            canSpin: !(d?.exists || u.exists),
            nextSpinAt,
            pool: basePool.map((r) => ({
                id: r.id, type: r.type, percent: Math.round((r.weight / total) * 100),
                ...(r.type === "scan_credits" || r.type === "image_credits" ? { credits: r.credits } : {}),
                ...(r.type === "boost_week" ? { scans: r.scans, days: r.days } : {}),
            })),
        };
    }

    // Uygunluk süzgeci: tavan dolmuş +1, aktif boost varken boost, kullanılmış kupon havuzdan düşer.
    const bonus = Number(userSnap.get("bonusScanCredits") || 0);
    const imageBonus = Number(userSnap.get("bonusImageCredits") || 0);
    const boost = userSnap.get("boost") as { expiresAt?: Timestamp } | undefined;
    const boostActive = !!boost?.expiresAt && boost.expiresAt.toMillis() > Date.now();
    const couponUsed = new Map<string, boolean>();
    for (const r of basePool) {
        if (r.type === "coupon" && r.campaignId) {
            const red = await db.doc(`campaigns/${r.campaignId}/redemptions/${input.uid}`).get();
            couponUsed.set(r.campaignId, red.exists);
        }
    }
    // Ücretsiz kullanıcı mağaza ödülünü (ücretsiz ay) başka bir kampanyayla zaten aldıysa çark kuponu
    // işe yaramaz (redeemCode kampanyalar arası kilitle reddeder): dilim boşa döner, boş ödül verilmez.
    // Premium havuzundaki kupon arkadaşa hediyedir, çevirenin kendi kilidi onu etkilemez.
    const selfClaimed = !premium && (await db.doc(`store_offer_claims/u_${input.uid}`).get()).exists;
    const isEligible = (r: WheelReward): boolean => {
        if (r.type === "scan_credits" && bonus >= cfg.bonusCap) return false;
        if (r.type === "image_credits" && imageBonus >= cfg.imageBonusCap) return false;
        if (r.type === "boost_week" && boostActive) return false;
        if (r.type === "coupon" && (couponUsed.get(r.campaignId) || selfClaimed)) return false;
        return true;
    };
    // Uygun olmayan dilim havuzdan ÇIKARILMAZ, yerinde teselli dilimine (en küçük ödül) dönüşür, kendi
    // AĞIRLIĞIYLA: öbür ödüllerin oranı hiç oynamaz. Kalanlara yeniden dağıtılsa tavanı dolan kullanıcıda
    // nadir kuponun oranı %4'ten %33'e fırlar ve yazılı olasılıklar yalan olurdu ("büyük ödüller sürekli
    // çıkmamalı", Ahmet). Teselli dilimi yoksa eski davranış: dilim boşa döner. Hiçbir dilim uygun değilse ve
    // teselli de yoksa hak yakılmaz: unavailable. Mobil çark dönen ödülün kimliğiyle teselli dilimine durur.
    const consolation = consolationOf(basePool);
    const eligible = basePool.filter(isEligible);
    if (!eligible.length && !consolation) return { status: "error", reason: "unavailable" };
    const noneId = basePool.find((r) => r.type === "none")?.id ?? "bos";
    const pool = basePool.map((r) =>
        isEligible(r) ? r : consolation ? { ...consolation, weight: r.weight } : { ...r, id: noneId, type: "none" as const, campaignId: "" },
    );
    const reward = pickWeighted(pool, typeof input.roll === "number" && input.roll >= 0 && input.roll < 1 ? input.roll : Math.random());

    return db.runTransaction<SpinResult>(async (tx) => {
        const [d, u] = await Promise.all([deviceRef ? tx.get(deviceRef) : null, tx.get(userRef)]);
        if (d?.exists || u.exists) return { status: "error", reason: "already_spun" };

        const stamp = { uid: input.uid, rewardId: reward.id, createdAt: FieldValue.serverTimestamp() };
        if (deviceRef) tx.set(deviceRef, stamp);
        tx.set(userRef, stamp);

        let expiresAt: number | undefined;
        if (reward.type === "none") {
            // Boş dilim: hak tüketildi, hiçbir şey tanımlanmaz, deftere de yazılmaz.
            return { status: "ok", stage: "spin", reward: { id: reward.id, type: "none" } };
        }
        if (reward.type === "scan_credits") {
            tx.set(db.doc(`users/${input.uid}`), { bonusScanCredits: FieldValue.increment(reward.credits) }, { merge: true });
        } else if (reward.type === "image_credits") {
            tx.set(db.doc(`users/${input.uid}`), { bonusImageCredits: FieldValue.increment(reward.credits) }, { merge: true });
        } else if (reward.type === "boost_week") {
            expiresAt = Date.now() + reward.days * 86400000;
            tx.set(db.doc(`users/${input.uid}`), {
                boost: { kind: "adfree_scans", scans: reward.scans, expiresAt: Timestamp.fromMillis(expiresAt) },
            }, { merge: true });
        } else {
            // Kupon: hak defterde durur, kullanım normal redeemCode akışından geçer (oturum + tek kullanım orada).
            expiresAt = Date.now() + 30 * 86400000;
        }
        tx.create(db.collection("reward_ledger").doc(), {
            uid: input.uid,
            source: "wheel",
            type: reward.type,
            rewardId: reward.id,
            ...(reward.type === "scan_credits" || reward.type === "image_credits" ? { credits: reward.credits } : {}),
            ...(reward.type === "boost_week" ? { scans: reward.scans, days: reward.days } : {}),
            ...(reward.type === "coupon" ? { campaignId: reward.campaignId } : {}),
            status: "granted",
            ...(expiresAt ? { expiresAt: Timestamp.fromMillis(expiresAt) } : {}),
            createdAt: FieldValue.serverTimestamp(),
        });

        return {
            status: "ok",
            stage: "spin",
            reward: {
                id: reward.id, type: reward.type,
                ...(reward.type === "scan_credits" || reward.type === "image_credits" ? { credits: reward.credits } : {}),
                ...(reward.type === "boost_week" ? { scans: reward.scans, days: reward.days } : {}),
                ...(reward.type === "coupon" ? { campaignId: reward.campaignId } : {}),
            },
            ...(expiresAt ? { expiresAt } : {}),
        };
    });
}
