/* Uygulamaya özgü kampanya sabitleri. Cosmetics'e taşırken yalnız bu dosya (ve lib/campaignConfig.ts) değişir. */

export const CAMPAIGN_APP = {
    /** App Store uygulama kimliği (redeem URL'inde kullanılır). */
    appleAppId: "6778348937",
    /** Günlük kod deneme sınırı (kullanıcı başına, İstanbul günü). */
    dailyAttemptLimit: 20,
} as const;

/** Apple offer code kullanım adresi. Kod App Store Connect'te tanımlı offer koduna aittir, kampanya koduyla aynı olmak zorunda değildir. */
export function appleRedeemUrl(offerCode: string, appId: string = CAMPAIGN_APP.appleAppId): string {
    return `https://apps.apple.com/redeem?ctx=offercodes&id=${encodeURIComponent(appId)}&code=${encodeURIComponent(offerCode)}`;
}
