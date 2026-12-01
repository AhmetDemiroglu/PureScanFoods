/* Kampanya kodu kullanımı: Cloud Function `redeemCode` sarmalayıcıları (lib/share.ts deseni).
 * Üç aşama: preview (yalnız kontrol, otomatik yenileme notu burada gösterilir), redeem (tek kullanım
 * kilidi + ödül ya da mağaza yönlendirmesi), confirm (mağaza akışı bitince rezervasyonu kesinleştirir). */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";

const call = httpsCallable(functions, "redeemCode");

export type CampaignType = "store_offer" | "scan_credits";

export type CampaignErrorReason =
    | "invalid"
    | "expired"
    | "cap_reached"
    | "already_used"
    | "already_premium"
    | "not_signed_in"
    | "too_many_attempts"
    | "network";

export interface CampaignPreview {
    id: string;
    type: CampaignType;
    credits?: number;
    autoRenews: boolean;
    /** Dil kodu -> açıklama metni (konsoldan {tr, en, es} girilir). */
    description: Record<string, string>;
}

/** Kampanya açıklamasını arayüz diline göre seçer. */
export function campaignDescription(c: CampaignPreview, lang: string): string {
    const short = (lang || "en").slice(0, 2).toLowerCase();
    return c.description[short] || c.description.en || Object.values(c.description)[0] || "";
}

export interface AndroidOfferHandoff {
    productId: string;
    basePlanId: string;
    offerId: string;
}

export type PreviewResult = { ok: true; campaign: CampaignPreview } | { ok: false; reason: CampaignErrorReason };
export type RedeemResult =
    | { ok: true; kind: "credits"; credits: number }
    | { ok: true; kind: "ios_store"; redeemUrl: string }
    | { ok: true; kind: "android_store"; offer: AndroidOfferHandoff }
    | { ok: false; reason: CampaignErrorReason };

const platform = Platform.OS === "ios" ? "ios" : "android";

async function callStage(stage: "preview" | "redeem" | "confirm", code: string, deviceId: string, clientPremium: boolean): Promise<any> {
    const res: any = await call({ code, deviceId, platform, clientPremium, stage });
    return res?.data ?? null;
}

function errorOf(data: any): CampaignErrorReason {
    const reason = data?.reason;
    const known: CampaignErrorReason[] = ["invalid", "expired", "cap_reached", "already_used", "already_premium", "not_signed_in", "too_many_attempts"];
    return known.includes(reason) ? reason : "network";
}

/** Kodu kontrol eder, hiçbir şey tüketmez. */
export async function previewCampaignCode(code: string, deviceId: string, clientPremium: boolean): Promise<PreviewResult> {
    try {
        const data = await callStage("preview", code, deviceId, clientPremium);
        if (data?.status === "ok" && data.campaign?.id) {
            return {
                ok: true,
                campaign: {
                    id: String(data.campaign.id),
                    type: data.campaign.type === "scan_credits" ? "scan_credits" : "store_offer",
                    credits: typeof data.campaign.credits === "number" ? data.campaign.credits : undefined,
                    autoRenews: data.campaign.autoRenews === true,
                    description: data.campaign.description && typeof data.campaign.description === "object" ? data.campaign.description : {},
                },
            };
        }
        return { ok: false, reason: errorOf(data) };
    } catch (e: any) {
        if (__DEV__) console.warn("Kampanya kodu kontrolü başarısız:", e?.message || e);
        return { ok: false, reason: "network" };
    }
}

/** Kodu kullanır: krediyi tanımlar ya da mağaza yönlendirmesini döndürür. */
export async function redeemCampaignCode(code: string, deviceId: string, clientPremium: boolean): Promise<RedeemResult> {
    try {
        const data = await callStage("redeem", code, deviceId, clientPremium);
        if (data?.status === "ok") {
            if (data.granted?.type === "scan_credits") return { ok: true, kind: "credits", credits: Number(data.granted.credits || 0) };
            if (typeof data.handoff?.ios?.redeemUrl === "string") return { ok: true, kind: "ios_store", redeemUrl: data.handoff.ios.redeemUrl };
            const a = data.handoff?.android;
            if (a?.productId && a?.basePlanId && a?.offerId) {
                return { ok: true, kind: "android_store", offer: { productId: String(a.productId), basePlanId: String(a.basePlanId), offerId: String(a.offerId) } };
            }
        }
        return { ok: false, reason: errorOf(data) };
    } catch (e: any) {
        if (__DEV__) console.warn("Kampanya kodu kullanılamadı:", e?.message || e);
        return { ok: false, reason: "network" };
    }
}

/** Mağaza akışı tamamlanınca rezervasyonu kesinleştirir (en iyi çaba; ödülün kendisi mağazada). */
export async function confirmCampaignCode(code: string, deviceId: string): Promise<void> {
    try {
        await callStage("confirm", code, deviceId, false);
    } catch (e: any) {
        if (__DEV__) console.warn("Kampanya onayı gönderilemedi:", e?.message || e);
    }
}

/* Mağaza adımı bekleyen kod. iOS'ta kullanıcı App Store'a gider; dönmeden uygulamayı kapatırsa ya da
 * pencereyi kapatırsa kesinleştirme kaybolmasın diye kod kalıcı saklanır. Premium açıldığı an
 * (hangi ekranda olursa olsun) PendingPromoConfirm bunu sunucuya bildirir ve siler. */
const PENDING_STORE_CODE_KEY = "promo_pending_store_code";

export async function setPendingStoreCode(code: string | null): Promise<void> {
    try {
        if (code) await AsyncStorage.setItem(PENDING_STORE_CODE_KEY, code);
        else await AsyncStorage.removeItem(PENDING_STORE_CODE_KEY);
    } catch {}
}

export async function getPendingStoreCode(): Promise<string | null> {
    try {
        return await AsyncStorage.getItem(PENDING_STORE_CODE_KEY);
    } catch {
        return null;
    }
}
