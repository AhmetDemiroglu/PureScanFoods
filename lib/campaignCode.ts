/* Kampanya kodu normalizasyonu. Saf fonksiyon, Firebase'e bağlı değil.
 * BİREBİR KOPYASI: functions/src/campaignCode.ts (iki ayrı paket; değişiklik ikisine birden işlenir,
 * ayna testler kaymayı yakalar: functions/src/__tests__/campaignCode.test.ts ve lib/__tests__/campaignCode.test.mjs). */

/** Kullanıcının yazdığı kodu kampanya kimliğine çevirir; geçersiz biçimde null döner.
 * TR klavye gerçeği: INDIRIM yazmak İNDİRİM üretir. NFD ayrıştırması İ'yi I + nokta işaretine
 * böler, işaret silinir; locale'siz toUpperCase hem i hem ı için I üretir. Ö/Ü/Ç/Ş/Ğ da ASCII'ye iner. */
export function normalizeCampaignCode(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const folded = raw
        .replace(/\s+/g, "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toUpperCase();
    return /^[A-Z0-9]{4,32}$/.test(folded) ? folded : null;
}
