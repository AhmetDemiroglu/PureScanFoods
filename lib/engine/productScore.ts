// Profilsiz ürün puanı: beslenme niteliği (Nutri-Score 2023) ile içerik kalitesinin ağırlıklı ortalaması.
// Kişisel uyum burada YOKTUR. Veri güvenilirliği puana ceza değil, ayrı göstergedir (confidence).
import { computeNutriScore } from "./nutriscore";
import { upfMarkers } from "./facts";
import { computeIngredientQuality } from "./ingredientQuality";
import { CLASS_BANDS, KJ_PER_KCAL, SCORE_FLOOR, SCORE_MAX, SCORE_WEIGHTS } from "./thresholds";
import type { Confidence, NutrientKey, NutriScoreResult, ProductFacts, ProductScore, TableState } from "./types";

const CORE: NutrientKey[] = ["energyKcal", "sugar", "satFat", "salt", "protein"];
/** Bu üçü ölçülmüşse beslenme puanı sınıfın orta değerine sabitlenmez. */
const PIN_FREE: NutrientKey[] = ["energyKcal", "sugar", "satFat"];
const NO_TABLE: TableState = { state: "none", missing: [], absent: [], fromLabel: false };

/** Nutri-Score puanını sınıf bandı içinde 0-100'e çevirir. */
export function nutriScoreTo100(ns: NutriScoreResult): number {
    const set = ns.group === "beverage" ? "beverage" : ns.group === "fat_nut" ? "fat_nut" : "food";
    if (ns.group === "water") return 100;
    // Her sınıfın puan aralığı [en iyi, en kötü]
    const ranges: Record<string, Record<string, [number, number]>> = {
        food: { A: [-10, 0], B: [1, 2], C: [3, 10], D: [11, 18], E: [19, 35] },
        fat_nut: { A: [-16, -6], B: [-5, 2], C: [3, 10], D: [11, 18], E: [19, 35] },
        beverage: { A: [0, 0], B: [-8, 2], C: [3, 6], D: [7, 9], E: [10, 25] },
    };
    const [best, worst] = ranges[set][ns.grade];
    const [lo, hi] = CLASS_BANDS[ns.grade];
    if (worst === best) return hi;
    const p = Math.min(Math.max(ns.points, best), worst);
    const frac = (p - best) / (worst - best); // 0 en iyi, 1 en kötü
    return Math.round(hi - frac * (hi - lo));
}

export function computeProductScore(f: ProductFacts): ProductScore {
    const v = f.nutrition.per100;
    const get = (k: NutrientKey) => v[k]?.value ?? null;

    // Güven: beş zorunlu değer (AB 1169/2011 beyanı) ölçülmüşse "measured".
    const coreKnown = CORE.every((k) => v[k] != null);
    const coreMeasured = coreKnown && CORE.every((k) => v[k]!.source !== "estimate");
    let confidence: Confidence = coreKnown ? (coreMeasured ? "measured" : "estimated") : "unknown";
    if (f.nsGroup === "water") confidence = f.method === "legacy" ? "estimated" : "measured";
    const isMeasured = (k: NutrientKey) => v[k] != null && v[k]!.source !== "estimate";
    const missing = CORE.filter((k) => !isMeasured(k));
    const table: TableState = {
        state: missing.length === 0 ? "complete" : missing.length === CORE.length ? "none" : "partial",
        missing,
        absent: CORE.filter((k) => v[k] == null),
        fromLabel: Object.values(v).some((x) => x?.source === "label"),
    };
    // Puanı aşağı çeken üç ana değer ölçülmüşse sınıf içindeki konum güvenilirdir (eksik kalan tuz ya da protein tahminle girer).
    const mainMeasured = PIN_FREE.every(isMeasured);

    let nutriscore: NutriScoreResult | null = null;
    let nutrition: number | null = null;
    if (coreKnown || f.nsGroup === "water") {
        // Lif beyanı zorunlu değil, meyve-sebze oranı etikette hiç yazmaz: ölçülmüş değer yoksa tahmin kullanılır.
        // İki yolda da aynı kural geçerlidir, böylece besin tablosu eklemek bu iki girdiyi sıfıra düşürmez.
        const fiber = v.fiber ? v.fiber.value : 0;
        const fv = f.fruitVegPercent ? f.fruitVegPercent.value : 0;
        const sweetener = f.ingredients.some((i) => i.tags.includes("sweetener_artificial") || i.tags.includes("stevia") || i.tags.includes("sweetener_polyol"));
        nutriscore = computeNutriScore(f.nsGroup, {
            energyKj: (get("energyKcal") ?? 0) * KJ_PER_KCAL,
            sugar: get("sugar") ?? 0,
            satFat: get("satFat") ?? 0,
            fat: get("fat"),
            salt: get("salt") ?? 0,
            protein: get("protein") ?? 0,
            fiber,
            fruitVeg: fv,
            sweetener,
        });
        // Tahmini değerlerle bant içi konum güvenilir değil (aynı ürün taramadan taramaya 31 / 34 çıkıyordu):
        // tahminde puan sınıfın orta değerine sabitlenir. Ölçülmüş veride bant içi konum korunur.
        nutrition = confidence === "estimated" && !mainMeasured && nutriscore.group !== "water"
            ? Math.round((CLASS_BANDS[nutriscore.grade][0] + CLASS_BANDS[nutriscore.grade][1]) / 2)
            : nutriScoreTo100(nutriscore);
    }

    // İçerik kalitesi: işlenmişlik, eklenmiş şeker, katkı riski, trans yağ (her bulgu bir kez).
    const nova = f.nova.group;
    const ingredient = computeIngredientQuality(f);
    const { hazardous, caution } = ingredient;

    // Takviye edici gıda: puan yok. Nutri-Score 100 g içindir, takviyenin günlük dozu birkaç gramdır.
    // NOVA da gıda için tanımlıdır. Katkı listeleri bilgi olarak kalır (kartta ve eksilerde).
    if (f.supplement?.is) {
        return {
            kind: "supplement",
            supplementEvidence: f.supplement.evidence,
            score: null,
            confidence: "unknown",
            nutriscore: null,
            parts: { nutrition: null, ingredient: ingredient.score },
            weights: SCORE_WEIGHTS,
            ingredient,
            nova: null,
            novaMarkers: [],
            hazardous,
            caution,
            breakdown: `takviye: puanlanmaz (${f.supplement.source}: ${f.supplement.evidence.join(" + ")})`,
            dataSource: "none",
            table: NO_TABLE,
        };
    }

    // Ürün puanı = beslenme niteliği ile içerik kalitesinin ağırlıklı ortalaması.
    let score: number | null = null;
    if (nutrition != null) {
        const raw = SCORE_WEIGHTS.nutrition * nutrition + SCORE_WEIGHTS.ingredient * ingredient.score;
        score = Math.round(Math.max(SCORE_FLOOR, Math.min(SCORE_MAX, raw)));
    } else if (f.method === "legacy" && typeof f.legacyScore === "number") {
        score = Math.round(f.legacyScore);
        confidence = "legacy";
    }

    const breakdown = nutriscore
        ? `beslenme ${nutrition} (NS ${nutriscore.grade} ${nutriscore.points}) x${SCORE_WEIGHTS.nutrition} + icerik ${ingredient.score} x${SCORE_WEIGHTS.ingredient} [${ingredient.items.map((i) => `${i.key} ${i.points}`).join(", ")}] = ${score} [${confidence}]`
        : `beslenme verisi yok; icerik ${ingredient.score} [${confidence}]`;

    return {
        kind: "food",
        supplementEvidence: [],
        score,
        confidence,
        nutriscore,
        parts: { nutrition, ingredient: ingredient.score },
        weights: SCORE_WEIGHTS,
        ingredient,
        nova,
        novaMarkers: nova === 4 ? upfMarkers(f.ingredients, f.additives, f.fullText).slice(0, 4) : [],
        hazardous,
        caution,
        breakdown,
        dataSource: confidence === "unknown" || confidence === "legacy"
            ? "none"
            : confidence === "estimated" ? "estimate" : (CORE.some((k) => v[k]?.source === "off") ? "off" : "label"),
        table: confidence === "legacy" || f.nsGroup === "water" ? NO_TABLE : table,
    };
}
