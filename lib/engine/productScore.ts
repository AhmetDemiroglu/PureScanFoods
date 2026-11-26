// Profilsiz ürün puanı: beslenme niteliği (Nutri-Score 2023) + işlenmişlik + katkı riski.
// Kişisel uyum burada YOKTUR. Veri güvenilirliği puana ceza değil, ayrı göstergedir (confidence).
import { getAdditiveInfo } from "../../constants/additives";
import { scoringRisk } from "./additiveEvidence";
import { computeNutriScore } from "./nutriscore";
import { upfMarkers } from "./facts";
import {
    ADDITIVE_PENALTY, CLASS_BANDS, KJ_PER_KCAL, NOVA_ADJUST, SCORE_FLOOR, SCORE_MAX,
    TRANS_FAT_MEASURED_MIN, TRANS_FAT_PENALTY,
} from "./thresholds";
import type { Confidence, NutrientKey, NutriScoreResult, ProductFacts, ProductScore } from "./types";

const CORE: NutrientKey[] = ["energyKcal", "sugar", "satFat", "salt", "protein"];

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

    let nutriscore: NutriScoreResult | null = null;
    let nutrition: number | null = null;
    if (coreKnown || f.nsGroup === "water") {
        // Lif ve meyve-sebze beyanı zorunlu değil: ölçülmüş yoksa 0 sayılır (Nutri-Score uygulaması).
        // Tahmin yolunda tahmini değerleri de kullanırız.
        const fiber = v.fiber && (confidence === "estimated" || v.fiber.source !== "estimate") ? v.fiber.value : 0;
        const fv = f.fruitVegPercent && (confidence === "estimated" || f.fruitVegPercent.source !== "estimate") ? f.fruitVegPercent.value : 0;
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
        nutrition = confidence === "estimated" && nutriscore.group !== "water"
            ? Math.round((CLASS_BANDS[nutriscore.grade][0] + CLASS_BANDS[nutriscore.grade][1]) / 2)
            : nutriScoreTo100(nutriscore);
    }

    // İşlenmişlik
    const nova = f.nova.group;
    const novaAdj = nova ? NOVA_ADJUST[nova] : 0;

    // Katkı riski (tek eksen: katkı). Tatlandırıcı, palm vb. için ayrıca kelime cezası YOK.
    const hazardous: string[] = [];
    const caution: string[] = [];
    for (const code of f.additives) {
        const risk = scoringRisk(code, getAdditiveInfo(code)?.risk);
        if (risk === "HAZARDOUS") hazardous.push(code);
        else if (risk === "CAUTION") caution.push(code);
    }
    const additiveAdj = -(
        Math.min(hazardous.length * ADDITIVE_PENALTY.hazardous, ADDITIVE_PENALTY.hazardousMax)
        + Math.min(caution.length * ADDITIVE_PENALTY.caution, ADDITIVE_PENALTY.cautionMax)
    );

    // Trans yağ: ölçülmüş değer varsa o, yoksa "kısmen hidrojenize" içerik. Tek ceza.
    const trans = v.transFat && v.transFat.source !== "estimate" ? v.transFat.value : null;
    const partial = f.ingredients.some((i) => i.tags.includes("hydrogenated_partial"));
    const transAdj = (trans != null ? trans > TRANS_FAT_MEASURED_MIN : partial) ? -TRANS_FAT_PENALTY : 0;

    // Takviye edici gıda: puan yok. Nutri-Score 100 g içindir, takviyenin günlük dozu birkaç gramdır.
    // NOVA da gıda için tanımlıdır. Katkı listeleri bilgi olarak kalır (kartta ve eksilerde).
    if (f.supplement?.is) {
        return {
            kind: "supplement",
            supplementEvidence: f.supplement.evidence,
            score: null,
            confidence: "unknown",
            nutriscore: null,
            parts: { nutrition: null, nova: 0, additives: 0, transFat: 0 },
            nova: null,
            novaMarkers: [],
            hazardous,
            caution,
            breakdown: `takviye: puanlanmaz (${f.supplement.source}: ${f.supplement.evidence.join(" + ")})`,
            dataSource: "none",
        };
    }

    let score: number | null = null;
    if (nutrition != null) {
        score = Math.round(Math.max(SCORE_FLOOR, Math.min(SCORE_MAX, nutrition + novaAdj + additiveAdj + transAdj)));
    } else if (f.method === "legacy" && typeof f.legacyScore === "number") {
        score = Math.round(f.legacyScore);
        confidence = "legacy";
    }

    const breakdown = nutriscore
        ? `NS ${nutriscore.grade} (${nutriscore.points}) -> ${nutrition}; NOVA ${nova ?? "?"} ${novaAdj}; katki ${additiveAdj}; trans ${transAdj} = ${score} [${confidence}]`
        : `beslenme verisi yok [${confidence}]`;

    return {
        kind: "food",
        supplementEvidence: [],
        score,
        confidence,
        nutriscore,
        parts: { nutrition, nova: novaAdj, additives: additiveAdj, transFat: transAdj },
        nova,
        novaMarkers: nova === 4 ? upfMarkers(f.ingredients, f.additives, f.fullText).slice(0, 4) : [],
        hazardous,
        caution,
        breakdown,
        dataSource: confidence === "unknown" || confidence === "legacy"
            ? "none"
            : confidence === "estimated" ? "estimate" : (CORE.some((k) => v[k]?.source === "off") ? "off" : "label"),
    };
}
