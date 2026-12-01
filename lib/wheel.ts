/* Lina çarkı istemci tarafı: spinWheel çağrıları ve ödül defteri okuma.
 * Seçim ve hak tanımlama SUNUCUDADIR (functions/src/wheel.ts); burada yalnız sarmalayıcılar var. */
import { httpsCallable } from "firebase/functions";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db, functions } from "./firebase";

const call = httpsCallable(functions, "spinWheel");

export type WheelRewardType = "scan_credits" | "image_credits" | "boost_week" | "coupon" | "none";

export interface WheelPoolItem {
    id: string;
    type: WheelRewardType;
    percent: number;
    credits?: number;
    scans?: number;
    days?: number;
}

export interface WheelStatus {
    canSpin: boolean;
    nextSpinAt: number;
    pool: WheelPoolItem[];
}

export interface WheelRewardResult {
    id: string;
    type: WheelRewardType;
    credits?: number;
    scans?: number;
    days?: number;
    campaignId?: string;
    expiresAt?: number;
}

export async function getWheelStatus(deviceId: string, clientPremium: boolean): Promise<WheelStatus | null> {
    try {
        const res: any = await call({ deviceId, clientPremium, stage: "status" });
        const d = res?.data;
        if (d?.status !== "ok" || !Array.isArray(d.pool)) return null;
        return { canSpin: d.canSpin === true, nextSpinAt: Number(d.nextSpinAt || 0), pool: d.pool };
    } catch (e: any) {
        if (__DEV__) console.warn("Çark durumu alınamadı:", e?.message || e);
        return null;
    }
}

export type SpinOutcome = { ok: true; reward: WheelRewardResult } | { ok: false; reason: "already_spun" | "unavailable" | "network" };

export async function spinWheel(deviceId: string, clientPremium: boolean): Promise<SpinOutcome> {
    try {
        const res: any = await call({ deviceId, clientPremium, stage: "spin" });
        const d = res?.data;
        if (d?.status === "ok" && d.reward?.id) {
            return { ok: true, reward: { ...d.reward, ...(d.expiresAt ? { expiresAt: Number(d.expiresAt) } : {}) } };
        }
        return { ok: false, reason: d?.reason === "already_spun" ? "already_spun" : "unavailable" };
    } catch (e: any) {
        if (__DEV__) console.warn("Çark çevrilemedi:", e?.message || e);
        return { ok: false, reason: "network" };
    }
}

export interface RewardEntry {
    id: string;
    source: "campaign" | "wheel";
    type: string;
    credits?: number;
    scans?: number;
    days?: number;
    campaignId?: string;
    createdAt?: Date;
    expiresAt?: Date;
}

/** Kullanıcının ödül geçmişi (reward_ledger, kurallar yalnız kendi kayıtlarını açar). */
export async function fetchMyRewards(uid: string): Promise<RewardEntry[]> {
    try {
        // orderBy yok: uid eşitliği tek alan dizinle çalışır, bileşik dizin gerekmez; sıralama aşağıda.
        const q = query(collection(db, "reward_ledger"), where("uid", "==", uid), limit(50));
        const snap = await getDocs(q);
        const rows: RewardEntry[] = snap.docs.map((d) => {
            const v = d.data() as any;
            return {
                id: d.id,
                source: v.source === "wheel" ? ("wheel" as const) : ("campaign" as const),
                type: String(v.type || ""),
                credits: typeof v.credits === "number" ? v.credits : undefined,
                scans: typeof v.scans === "number" ? v.scans : undefined,
                days: typeof v.days === "number" ? v.days : undefined,
                campaignId: typeof v.campaignId === "string" ? v.campaignId : undefined,
                createdAt: v.createdAt?.toDate?.(),
                expiresAt: v.expiresAt?.toDate?.(),
            };
        });
        return rows.sort((a, b) => (b.createdAt?.getTime() || 0) - (a.createdAt?.getTime() || 0)).slice(0, 25);
    } catch (e: any) {
        if (__DEV__) console.warn("Ödül defteri okunamadı:", e?.message || e);
        return [];
    }
}
