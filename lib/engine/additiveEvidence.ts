// Ürün puanında "yüksek kaygı" cezası alan katkıların düzenleyici dayanağı.
// Burada kaydı olmayan HAZARDOUS katkı puanda CAUTION gibi sayılır (bir alt kademe).
// CAUTION katkılar küçük ceza alır (thresholds.ADDITIVE_PENALTY): TASARIM SEÇİMİ.

export const HAZARDOUS_EVIDENCE: Record<string, string> = {
    E171: "AB 2022/63: gıdada kullanımı yasak (EFSA 2021, genotoksisite şüphesi giderilemedi).",
    E249: "EFSA 2017 nitrit yeniden değerlendirmesi: işlenmiş ette nitrozamin oluşumu. IARC: işlenmiş et Grup 1.",
    E250: "EFSA 2017 nitrit yeniden değerlendirmesi: işlenmiş ette nitrozamin oluşumu. IARC: işlenmiş et Grup 1.",
    E251: "EFSA 2017 nitrat yeniden değerlendirmesi: nitrite dönüşüm. AB 2023/2108 sınırları düşürdü.",
    E252: "EFSA 2017 nitrat yeniden değerlendirmesi: nitrite dönüşüm. AB 2023/2108 sınırları düşürdü.",
    E127: "AB 1333/2008 Ek II: yalnız kokteyl kirazında izinli. ABD FDA 2025'te gıdada iznini kaldırdı.",
    E131: "ABD'de gıdada izinli değil. AB'de izinli (EFSA 2013 kabul edilebilir günlük alım 5 mg/kg).",
    E143: "AB'de gıda katkısı olarak izinli değil.",
    E924: "Potasyum bromat: AB'de izinli değil, IARC Grup 2B.",
    E925: "Klor: AB'de gıda katkısı olarak izinli değil.",
    E926: "Klor dioksit: AB'de gıda katkısı olarak izinli değil.",
};

/** Puan için etkin risk kademesi. */
export function scoringRisk(code: string, dbRisk: "HAZARDOUS" | "CAUTION" | "SAFE" | undefined): "HAZARDOUS" | "CAUTION" | "SAFE" {
    if (dbRisk === "HAZARDOUS") return HAZARDOUS_EVIDENCE[code] ? "HAZARDOUS" : "CAUTION";
    return dbRisk || "SAFE";
}
