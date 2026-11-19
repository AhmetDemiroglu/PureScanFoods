// Nutri-Score 2023 (FSAm-NPS güncellemesi). Puan tabloları Nutri-Score Bilim Komitesi raporlarından birebir:
//  - "Update of the Nutri-Score algorithm", 2022 (genel yiyecek, peynir, kırmızı et, yağ-kuruyemiş-tohum)
//  - "Update of the Nutri-Score algorithm for beverages", 2023 (içecek, su)
// Eşikler "> değer" biçimindedir: değer eşiği AŞARSA o puan verilir.
import type { NsGroup, NutriScoreResult } from "./types";

export interface NsInput {
    energyKj: number;
    sugar: number;
    satFat: number;
    fat: number | null;       // yalnız yağ-kuruyemiş kümesinde doymuş/toplam yağ oranı için
    salt: number;
    protein: number;
    fiber: number;
    fruitVeg: number;         // %
    sweetener: boolean;       // yalnız içecek: besleyici olmayan tatlandırıcı varlığı
}

/** Değerin aştığı eşik sayısı = puan. */
const pts = (v: number, thresholds: number[]): number => {
    let p = 0;
    for (const t of thresholds) if (v > t) p++;
    return p;
};

// Genel yiyecek (2022 raporu, ek "Algorithm modifications - recap" 1.1-1.2)
const G_ENERGY = [335, 670, 1005, 1340, 1675, 2010, 2345, 2680, 3015, 3350];
const G_SUGAR = [3.4, 6.8, 10, 14, 17, 20, 24, 27, 31, 34, 37, 41, 44, 48, 51];
const G_SATFAT = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const G_SALT = [0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.2, 3.4, 3.6, 3.8, 4];
const G_PROTEIN = [2.4, 4.8, 7.2, 9.6, 12, 14, 17];
const G_FIBER = [3.0, 4.1, 5.2, 6.3, 7.4];
const fvPointsFood = (fv: number) => (fv > 80 ? 5 : fv > 60 ? 2 : fv > 40 ? 1 : 0);

// Yağ, kuruyemiş ve tohum (2022 raporu, 2.2-2.4)
const F_ENERGY_SAT = [120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200]; // kJ = doymuş yağ x 37
const F_RATIO = [10, 16, 22, 28, 34, 40, 46, 52, 58, 64]; // doymuş/toplam yağ %, "< 16" -> 1 ... ">= 64" -> 10
const ratioPoints = (r: number) => {
    // Tabloda 0: < 10, 1: < 16, ..., 9: < 64, 10: >= 64
    let p = 0;
    for (const t of F_RATIO) if (r >= t) p++;
    return p;
};

// İçecek (2023 raporu, "Recap of the update algorithm for beverages")
const B_ENERGY = [30, 90, 150, 210, 240, 270, 300, 330, 360, 390];
const B_SUGAR = [0.5, 2, 3.5, 5, 6, 7, 8, 9, 10, 11];
const B_PROTEIN = [1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0];
const fvPointsBeverage = (fv: number) => (fv > 80 ? 6 : fv > 60 ? 4 : fv > 40 ? 2 : 0);

/** Sınıf eşikleri: [A üst, B üst, C üst, D üst]; üstü E. */
const CLASS_CUTS: Record<"food" | "fat_nut" | "beverage", [number, number, number, number]> = {
    food: [0, 2, 10, 18],
    fat_nut: [-6, 2, 10, 18],
    beverage: [-Infinity, 2, 6, 9], // içecekte A yalnız sudur
};

export function gradeFor(points: number, set: "food" | "fat_nut" | "beverage"): "A" | "B" | "C" | "D" | "E" {
    const [a, b, c, d] = CLASS_CUTS[set];
    if (points <= a) return "A";
    if (points <= b) return "B";
    if (points <= c) return "C";
    if (points <= d) return "D";
    return "E";
}

export function computeNutriScore(group: NsGroup, x: NsInput): NutriScoreResult {
    if (group === "water") return { group, points: 0, grade: "A", negative: 0, positive: 0 };

    if (group === "beverage") {
        const negative = pts(x.energyKj, B_ENERGY) + pts(x.sugar, B_SUGAR) + pts(x.satFat, G_SATFAT) + pts(x.salt, G_SALT) + (x.sweetener ? 4 : 0);
        const positive = pts(x.protein, B_PROTEIN) + pts(x.fiber, G_FIBER) + fvPointsBeverage(x.fruitVeg);
        const points = negative - positive;
        return { group, points, grade: gradeFor(points, "beverage"), negative, positive };
    }

    if (group === "fat_nut") {
        const ratio = x.fat && x.fat > 0 ? (x.satFat / x.fat) * 100 : 0;
        const negative = pts(x.satFat * 37, F_ENERGY_SAT) + pts(x.sugar, G_SUGAR) + ratioPoints(ratio) + pts(x.salt, G_SALT);
        const proteinPts = pts(x.protein, G_PROTEIN);
        const fiberPts = pts(x.fiber, G_FIBER);
        const fv = fvPointsFood(x.fruitVeg);
        const positive = negative >= 7 ? fiberPts + fv : proteinPts + fiberPts + fv;
        const points = negative - positive;
        return { group, points, grade: gradeFor(points, "fat_nut"), negative, positive };
    }

    // general, cheese, red_meat
    const negative = pts(x.energyKj, G_ENERGY) + pts(x.sugar, G_SUGAR) + pts(x.satFat, G_SATFAT) + pts(x.salt, G_SALT);
    let proteinPts = pts(x.protein, G_PROTEIN);
    if (group === "red_meat") proteinPts = Math.min(proteinPts, 2); // kırmızı ette protein en çok 2 puan
    const fiberPts = pts(x.fiber, G_FIBER);
    const fv = fvPointsFood(x.fruitVeg);
    const countProtein = negative < 11 || group === "cheese";
    const positive = countProtein ? proteinPts + fiberPts + fv : fiberPts + fv;
    const points = negative - positive;
    return { group, points, grade: gradeFor(points, "food"), negative, positive };
}
