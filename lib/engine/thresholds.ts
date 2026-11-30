// Motorun bütün sayıları tek yerde. Her sayının yanında kaynağı ya da "TASARIM SEÇİMİ" notu durur.
// Kaynaklı sayı değiştirilmeden önce kaynak yeniden okunur. Tasarım seçimi değişirse testler güncellenir.

/** Motor sürümü. Kayıtlara yazılır; eski kayıtlar okunurken buna göre geçiş yapılır. */
// 5 (2026-11-30): ürün puanı beslenme + içerik kalitesi ağırlıklı ortalaması oldu. Kayıtlı facts (v >= 4) aynen okunur.
export const ENGINE_VERSION = 5;

/* ───────────── Birim dönüşümleri ───────────── */
// AB 1169/2011 Ek I madde 11: tuz = sodyum x 2,5.
export const SALT_PER_SODIUM = 2.5;
// AB 1169/2011 Ek XIV: 1 kcal = 4,184 kJ.
export const KJ_PER_KCAL = 4.184;
// Atwater katsayıları (AB 1169/2011 Ek XIV): karbonhidrat 4, protein 4, yağ 9, lif 2 kcal/g.
export const KCAL_PER_G = { carbs: 4, protein: 4, fat: 9, fiber: 2 };

/* ───────────── Besin tablosu tutarlılık denetimi (TASARIM SEÇİMİ) ───────────── */
export const CONSISTENCY = {
    tolerance: 0.5,        // g: şeker <= karbonhidrat + 0,5 gibi karşılaştırmalarda yuvarlama payı
    maxMacroSum: 105,      // g/100 g: yağ + karbonhidrat + protein + tuz toplamı (lif hariç)
    energyRelDiff: 0.25,   // beyan enerji ile Atwater hesabı arasında en fazla %25 fark
    energyMinKcal: 40,     // bunun altındaki enerjilerde oran denetimi yapılmaz (çok küçük sayılar)
};

/* ───────────── Kuruyemiş ağırlıklı ürün (TASARIM SEÇİMİ) ───────────── */
// İlk içeriği kuruyemiş ya da tohum olan ve (oran yazıyorsa) en az bu kadarını içeren ürün "yağ, kuruyemiş, tohum"
// kümesinde puanlanır.
export const NUT_BASED_MIN_PERCENT = 40;

/* ───────────── OpenFoodFacts kayıt eskiliği (TASARIM SEÇİMİ) ───────────── */
export const OFF_STALE_YEARS = 3;

/* ───────────── AB 1924/2006 Ek: beslenme beyanı koşulları (100 g / 100 ml) ───────────── */
// legislation.gov.uk/eur/2006/1924/annex
export const EU_CLAIMS = {
    sugarsFree: 0.5,            // g/100 g veya 100 ml
    lowSugarsSolid: 5,          // g/100 g
    lowSugarsLiquid: 2.5,       // g/100 ml
    lowFatSolid: 3,             // g/100 g
    lowFatLiquid: 1.5,          // g/100 ml
    lowSodium: 0.12,            // g sodyum/100 g veya 100 ml
    highFibre: 6,               // g/100 g
    highProteinEnergyShare: 0.2 // enerjinin en az %20'si proteinden
};

/* ───────────── İngiltere ön yüz etiket kılavuzu (2016), "yüksek" sınırları ───────────── */
// Yiyecek 100 g: şeker > 22,5 g, tuz > 1,5 g, yağ > 17,5 g, doymuş yağ > 5 g.
// İçecek 100 ml: yiyecek sınırlarının yarısı. Kaynak: DH/FSA "Guide to creating a front of pack nutrition label", 2016.
export const UK_FOP_HIGH = {
    food: { sugar: 22.5, salt: 1.5, fat: 17.5, satFat: 5 },
    drink: { sugar: 11.25, salt: 0.75, fat: 8.75, satFat: 2.5 },
};
// Aynı kılavuz, "düşük" tuz: <= 0,3 g/100 g.
export const UK_FOP_LOW_SALT = 0.3;

/* ───────────── Karbonhidrat diyetleri ───────────── */
// Günlük net karbonhidrat sınırları (g/gün):
//  - Ketojenik 20-50 g, düşük karbonhidrat 50-129 g: Volek ve ark. 2024, Frontiers in Nutrition, uzlaşı tanımı.
//  - Atkins başlangıç evresi 20 g: diyetin kendi tanımı.
//  - AB 1924/2006 ekinde karbonhidrat beyanı YOKTUR: bu bantlar yönetmelik değil literatür tanımıdır.
// Kural tek ürünün 100 gramını (içecekte 100 ml) günlük bütçeyle kıyaslar:
//  bütçenin %50'sinden fazlası "uygun değil", %20'sinden fazlası "dikkat". Oranlar TASARIM SEÇİMİ.
export const CARB_BUDGET_G: Record<"KETO" | "ATKINS" | "LOW_CARB", number> = {
    KETO: 30,      // TASARIM SEÇİMİ: 20-50 g aralığının içinden
    ATKINS: 20,
    LOW_CARB: 100, // TASARIM SEÇİMİ: 50-129 g aralığının içinden
};
export const BUDGET_SHARE = { violated: 0.5, caution: 0.2 };

/* ───────────── Profil uyum puanı (TASARIM SEÇİMİ) ───────────── */
// Sayı durumdan türer ve lib/scoreLevel.ts bantlarıyla örtüşür:
//  uygun değil 0-15 (kırmızı), dikkat 40-55 (sarı), uygun 100 (yeşil), bilinmiyor = sayı yok.
export const STATUS_SCORE = {
    violatedBase: 15, violatedStep: 5, violatedMin: 0,
    cautionBase: 55, cautionStep: 5, cautionMin: 40,
    satisfied: 100,
};
// Avrupa'da "Southampton renkleri": AB 1333/2008 Ek V, "çocuklarda etkinlik ve dikkat üzerinde olumsuz
// etkisi olabilir" uyarısı zorunlu.
export const SOUTHAMPTON_COLOURS = ["E102", "E104", "E110", "E122", "E124", "E129"];

/* ───────────── Ürün puanı ───────────── */
// Beslenme niteliği: Nutri-Score 2023 (Bilim Komitesi raporları 2022 yiyecek, 2023 içecek) -> 0-100.
// Sınıf bantları uygulamanın beş renk bandına oturur. Bant içi doğrusal: TASARIM SEÇİMİ.
export const CLASS_BANDS: Record<"A" | "B" | "C" | "D" | "E", [number, number]> = {
    A: [80, 100], B: [60, 79], C: [40, 59], D: [20, 39], E: [5, 19],
};
// Ürün puanı iki bileşenin ağırlıklı ortalamasıdır (TASARIM SEÇİMİ, 2026-11-30):
//   beslenme niteliği (Nutri-Score, 100 g'ın besin yoğunluğu) + içerik kalitesi (içindekiler listesinin kendisi).
// Gerekçe: Nutri-Score tek başına şekerle tatlandırılmış sütlü çikolata ile hurmalı katkısız çikolatayı ayırmıyor
// (ikisi de E). İçerik listesi ise her taramada elde olan ve kodla okunan tek veri. Benzer ağırlık örneği: Yuka
// (beslenme %60, katkılar %30, organik %10).
export const SCORE_WEIGHTS = { nutrition: 0.6, ingredient: 0.4 };
// İçerik kalitesi 100'den başlar, aşağıdaki bulgular düşer. Her bulgu yalnız bir kez sayılır.
// İşlenmişlik (TASARIM SEÇİMİ). NOVA 4 ile sağlık sonuçları ilişkisi güçlü ama sınıflandırmanın tekrarlanabilirliği
// orta düzeyde (PubMed 35730561, 40655201). Bu yüzden NOVA 4 tek bir işaretle en ağır cezayı almaz: işaret sınıfı
// sayısıyla kademelenir (tatlandırıcı, renklendirici, emülgatör, aroma, endüstriyel bileşen).
export const PROCESSING_PENALTY = { nova3: 10, nova4Base: 20, perExtraMarker: 8, max: 40, unknown: 10 };
// Eklenmiş (serbest) şeker: DSÖ 2015 kılavuzu serbest şekeri toplam şekerden ayırır (meyvenin kendi şekeri serbest
// şeker değildir). Nutri-Score toplam şekere bakar. Ceza içindekiler sırasına ya da basılı orana göredir (TASARIM SEÇİMİ).
// Sıra hesabında su sayılmaz (içecekte şeker sudan sonra gelir ama asıl bileşendir). Ürünün tamamı eklenmiş şekerse
// (toz şeker, bal, şurup) en ağır ceza uygulanır: içerik listesi "temiz" diye orta puana çıkamaz.
export const ADDED_SUGAR_PENALTY = { only: 60, first: 35, top3: 15, later: 8, percentHigh: 25, percentMid: 10 };
// Katkı riski (TASARIM SEÇİMİ, katkı kademesi constants/additives.ts + additiveEvidence.ts).
export const ADDITIVE_PENALTY = { hazardous: 15, hazardousMax: 30, caution: 5, cautionMax: 15 };
// Kısmen hidrojenize yağ (trans yağ kaynağı). AB 2019/649 trans yağı yağın 100 gramında 2 g ile sınırlar.
export const TRANS_FAT_PENALTY = 10;
export const TRANS_FAT_MEASURED_MIN = 0.2; // g/100 g: bunun üstündeki ölçülmüş trans yağ cezayı tetikler
export const SCORE_FLOOR = 5;
export const SCORE_MAX = 100;
