// Profil uyumu: her kural "uygun değil / dikkat / bilinmiyor / uygun" döner, gerekçesi ve veri kaynağıyla.
// İlkeler:
//  1. Anahtar kelimenin BULUNMAMASI uygunluk kanıtı değildir. "Uygun" için içerik listesinin tam okunmuş ve
//     her içeriğin yapay zeka tarafından sınıflandırılmış olması (ya da ölçülmüş değer) gerekir.
//  2. Miktar kuralları ölçülmüş değer ister. Tahmin en fazla "dikkat" üretir, asla "uygun" üretmez.
//  3. Profil kararı en kötü kuraldır. Ortalama yoktur.
import type { AllergenType } from "../allergens";
import type { DietType } from "../diets";
import type { LifeStageType } from "../lifestages";
import { ambiguousGluten } from "./lexicon";
import { fold, hasTerm } from "./text";
import {
    BUDGET_SHARE, CARB_BUDGET_G, EU_CLAIMS, SOUTHAMPTON_COLOURS, STATUS_SCORE, UK_FOP_HIGH, UK_FOP_LOW_SALT,
} from "./thresholds";
import type {
    IngredientFact, IngredientTag, MemberReport, NutrientKey, ProductFacts, ProfileInput, ProfileStatus, RuleResult, RuleVerdict,
} from "./types";

export type T = (key: string, options?: Record<string, unknown>) => string;

const EU14 = new Set<AllergenType>([
    "GLUTEN", "CRUSTACEANS", "EGGS", "FISH", "PEANUTS", "SOYBEANS", "MILK", "TREE_NUTS", "CELERY", "MUSTARD",
    "SESAME", "SULPHITES", "LUPIN", "MOLLUSCS",
]);

/* ───────────── Yardımcılar ───────────── */
interface Ctx {
    f: ProductFacts;
    t: T;
    unit: string;
    drink: boolean;
    /** Liste tam okundu ve her içerik sınıflandırıldı: içerik tabanlı "uygun" için şart. */
    allClassified: boolean;
    /** Takviye edici gıda: miktar ve beslenme düzeni kuralları yorum yapmaz, yalnız içerik varlığına bakılır. */
    supplement: boolean;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const measured = (c: Ctx, k: NutrientKey): number | null => {
    const v = c.f.nutrition.per100[k];
    return v && v.source !== "estimate" ? v.value : null;
};
const estimated = (c: Ctx, k: NutrientKey): number | null => {
    const v = c.f.nutrition.per100[k];
    return v ? v.value : null;
};
const withTags = (c: Ctx, tags: IngredientTag[], filter?: (i: IngredientFact) => boolean): IngredientFact[] =>
    c.f.ingredients.filter((i) => i.tags.some((t) => tags.includes(t)) && (!filter || filter(i)));
const names = (xs: IngredientFact[]) => Array.from(new Set(xs.map((x) => x.name))).slice(0, 3).join(", ");
const rule = (
    ruleId: string, kind: RuleResult["kind"], verdict: RuleVerdict, message: string,
    basis: RuleResult["basis"], evidence: string[] = [],
): RuleResult => ({ ruleId, kind, verdict, message, basis, evidence });

/* ───────────── Karbonhidrat diyetleri ───────────── */
function carbRule(c: Ctx, diet: "KETO" | "ATKINS" | "LOW_CARB"): RuleResult {
    const id = `diet:${diet}`;
    const budget = CARB_BUDGET_G[diet];
    const dietName = c.t(`diets.${diet}`);
    // Takviyede miktar yorumu yok: 100 g değeri günlük birkaç gramlık dozu anlatmaz.
    if (c.supplement) return rule(id, "diet", "unknown", c.t("engine.rule.supp_amount"), "none");
    const carbs = measured(c, "carbs");
    if (carbs != null) {
        const net = Math.max(0, carbs - (measured(c, "fiber") ?? 0));
        const share = net / budget;
        const verdict: RuleVerdict = share > BUDGET_SHARE.violated ? "violated" : share > BUDGET_SHARE.caution ? "caution" : "satisfied";
        return rule(id, "diet", verdict, c.t("engine.rule.carb_measured", {
            unit: c.unit, net: r1(net), budget, pct: Math.round(share * 100), diet: dietName,
        }), "measured", [`${r1(net)} g`]);
    }
    const estCarbs = estimated(c, "carbs");
    if (estCarbs != null) {
        const net = Math.max(0, estCarbs - (estimated(c, "fiber") ?? 0));
        const share = net / budget;
        if (share > BUDGET_SHARE.caution) {
            return rule(id, "diet", "caution", c.t("engine.rule.carb_estimated_high", { unit: c.unit, net: Math.round(net), diet: dietName }), "estimated", [`~${Math.round(net)} g`]);
        }
        return rule(id, "diet", "unknown", c.t("engine.rule.carb_estimated_low", { diet: dietName }), "estimated");
    }
    // İçerik sırasına göre: ilk üç içerikte karbonhidrat yoğun bileşen varsa muhtemelen yüksek.
    const top = c.f.ingredients.filter((i) => i.parent == null).slice(0, 3);
    const dense = top.filter((i) => i.tags.includes("carb_dense"));
    if (dense.length) {
        return rule(id, "diet", "caution", c.t("engine.rule.carb_ingredients", { items: names(dense), diet: dietName }), "ingredients", dense.map((d) => d.name));
    }
    return rule(id, "diet", "unknown", c.t("engine.rule.carb_unknown"), "none");
}

function dukanRule(c: Ctx): RuleResult {
    const id = "diet:DUKAN";
    if (c.supplement) return rule(id, "diet", "unknown", c.t("engine.rule.supp_amount"), "none");
    const bad = withTags(c, ["added_sugar", "refined_grain", "whole_grain", "starch", "dried_fruit", "palm_oil", "vegetable_oil", "animal_fat"]);
    if (bad.length) return rule(id, "diet", "caution", c.t("engine.rule.dukan_caution", { items: names(bad) }), "ingredients", bad.map((b) => b.name));
    const fat = measured(c, "fat");
    if (fat != null && fat > 10) return rule(id, "diet", "caution", c.t("engine.rule.dukan_fat", { unit: c.unit, fat: r1(fat) }), "measured");
    const carbs = measured(c, "carbs");
    if (carbs != null && fat != null && carbs <= 5 && fat <= 3) return rule(id, "diet", "satisfied", c.t("engine.rule.dukan_ok"), "measured");
    return rule(id, "diet", "unknown", c.t("engine.rule.carb_unknown"), "none");
}

/* ───────────── Şekersiz, az tuzlu ───────────── */
function sugarFreeRule(c: Ctx): RuleResult {
    const id = "diet:SUGAR_FREE";
    const added = withTags(c, ["added_sugar", "honey", "fruit_juice"]);
    if (added.length) return rule(id, "diet", "violated", c.t("engine.rule.sugar_added", { items: names(added) }), "ingredients", added.map((a) => a.name));
    const sugar = c.supplement ? null : measured(c, "sugar");
    const low = c.drink ? EU_CLAIMS.lowSugarsLiquid : EU_CLAIMS.lowSugarsSolid;
    if (sugar != null) {
        if (sugar <= EU_CLAIMS.sugarsFree) return rule(id, "diet", "satisfied", c.t("engine.rule.sugar_measured_free", { unit: c.unit, sugar: r1(sugar) }), "measured");
        if (sugar > low) return rule(id, "diet", "caution", c.t("engine.rule.sugar_measured_high", { unit: c.unit, sugar: r1(sugar) }), "measured");
        if (c.allClassified) return rule(id, "diet", "satisfied", c.t("engine.rule.sugar_ok_ingredients"), "ingredients");
        return rule(id, "diet", "unknown", c.t("engine.rule.sugar_unknown"), "none");
    }
    const sweetFruit = withTags(c, ["dried_fruit"]);
    if (sweetFruit.length) return rule(id, "diet", "caution", c.t("engine.rule.sugar_dried_fruit", { items: names(sweetFruit) }), "ingredients", sweetFruit.map((s) => s.name));
    if (c.allClassified) return rule(id, "diet", "satisfied", c.t("engine.rule.sugar_ok_ingredients"), "ingredients");
    return rule(id, "diet", "unknown", c.t("engine.rule.sugar_unknown"), "none");
}

function lowSodiumRule(c: Ctx): RuleResult {
    const id = "diet:LOW_SODIUM";
    if (c.supplement) return rule(id, "diet", "unknown", c.t("engine.rule.supp_amount"), "none");
    const high = c.drink ? UK_FOP_HIGH.drink.salt : UK_FOP_HIGH.food.salt;
    const salt = measured(c, "salt");
    if (salt != null) {
        if (salt <= EU_CLAIMS.lowSodium * 2.5 || salt <= UK_FOP_LOW_SALT) return rule(id, "diet", "satisfied", c.t("engine.rule.salt_low", { unit: c.unit, salt: r1(salt) }), "measured");
        if (salt > high) return rule(id, "diet", "violated", c.t("engine.rule.salt_high", { unit: c.unit, salt: r1(salt), limit: high }), "measured");
        return rule(id, "diet", "caution", c.t("engine.rule.salt_mid", { unit: c.unit, salt: r1(salt) }), "measured");
    }
    const est = estimated(c, "salt");
    if (est != null && est > high) return rule(id, "diet", "caution", c.t("engine.rule.salt_estimated_high"), "estimated");
    const salty = withTags(c, ["salt", "msg", "processed_meat"]);
    if (salty.length) return rule(id, "diet", "caution", c.t("engine.rule.salt_ingredients", { items: names(salty) }), "ingredients", salty.map((s) => s.name));
    return rule(id, "diet", "unknown", c.t("engine.rule.salt_unknown"), "none");
}

/* ───────────── İçerik dışlamalı diyetler ───────────── */
interface Exclusion {
    violated: IngredientTag[];
    caution: IngredientTag[];
    animalOrigin?: "violated" | "caution";   // köken "animal" olan içerik
    eitherOrigin?: boolean;                   // köken "either" -> dikkat
    certified?: boolean;                      // helal/koşer: uygun metni sertifika uyarısı taşır
    violatedFilter?: (i: IngredientFact) => boolean;
}

const EXCLUSIONS: Partial<Record<DietType, Exclusion>> = {
    VEGAN: {
        violated: ["meat", "red_meat", "pork", "poultry", "processed_meat", "fish", "shellfish", "dairy", "lactose", "egg", "honey", "gelatin", "animal_fat", "insect_derived", "rennet", "liver"],
        caution: ["animal_ambiguous"], animalOrigin: "violated", eitherOrigin: true,
    },
    VEGETARIAN: {
        violated: ["meat", "red_meat", "pork", "poultry", "processed_meat", "fish", "shellfish", "gelatin", "animal_fat", "insect_derived", "liver"],
        caution: ["rennet", "animal_ambiguous"], eitherOrigin: false,
    },
    PESCATARIAN: {
        violated: ["meat", "red_meat", "pork", "poultry", "processed_meat", "animal_fat", "liver"],
        caution: ["gelatin", "rennet"],
    },
    HALAL: {
        violated: ["pork", "alcohol"],
        caution: ["gelatin", "animal_fat", "rennet", "meat", "insect_derived", "animal_ambiguous"],
        certified: true,
    },
    KOSHER: {
        violated: ["pork", "shellfish"],
        caution: ["gelatin", "animal_fat", "rennet", "insect_derived"],
        certified: true,
    },
    PALEO: {
        violated: ["gluten_grain", "refined_grain", "whole_grain", "legume", "peanut", "dairy", "sweetener_artificial", "maltodextrin", "modified_starch", "added_sugar"],
        caution: ["vegetable_oil", "starch", "flavoring", "colorant", "emulsifier", "preservative"],
        violatedFilter: (i) => !(i.tags.includes("honey") && i.tags.every((t) => ["honey", "added_sugar", "carb_dense"].includes(t))),
    },
    WHOLE30: {
        violated: ["added_sugar", "honey", "sweetener_artificial", "sweetener_polyol", "stevia", "alcohol", "gluten_grain", "refined_grain", "whole_grain", "legume", "peanut", "dairy", "msg"],
        caution: ["flavoring", "thickener"],
    },
};

function exclusionRule(c: Ctx, diet: DietType, ex: Exclusion): RuleResult {
    const id = `diet:${diet}`;
    const dietName = c.t(`diets.${diet}`);
    let violated = withTags(c, ex.violated, ex.violatedFilter);
    if (ex.animalOrigin === "violated") violated = violated.concat(c.f.ingredients.filter((i) => i.origin === "animal" && !violated.includes(i)));
    if (diet === "KOSHER") {
        const meat = withTags(c, ["meat", "red_meat", "poultry"]);
        const dairy = withTags(c, ["dairy"]);
        if (meat.length && dairy.length) return rule(id, "diet", "violated", c.t("engine.rule.kosher_mix"), "ingredients", [...meat, ...dairy].map((x) => x.name));
    }
    if (violated.length) return rule(id, "diet", "violated", c.t("engine.rule.excl_violated", { items: names(violated), diet: dietName }), "ingredients", violated.map((v) => v.name));
    let caution = withTags(c, ex.caution);
    if (ex.eitherOrigin) caution = caution.concat(c.f.ingredients.filter((i) => i.origin === "either" && !caution.includes(i)));
    if (caution.length) return rule(id, "diet", "caution", c.t("engine.rule.excl_caution", { items: names(caution), diet: dietName }), "ingredients", caution.map((x) => x.name));
    if (!c.allClassified) return rule(id, "diet", "unknown", c.t("engine.rule.excl_unknown"), "none");
    return rule(id, "diet", "satisfied", c.t(ex.certified ? "engine.rule.excl_ok_cert" : "engine.rule.excl_ok", { diet: dietName }), "ingredients");
}

function glutenFreeRule(c: Ctx): RuleResult {
    const r = allergenRule(c, "GLUTEN");
    return { ...r, ruleId: "diet:GLUTEN_FREE", kind: "diet" };
}

function lactoseFreeRule(c: Ctx): RuleResult {
    const id = "diet:LACTOSE_FREE";
    const explicit = c.f.ingredients.filter((i) => hasTerm(fold(`${i.tech} ${i.name}`), "lactose") || hasTerm(fold(`${i.tech} ${i.name}`), "laktoz") || hasTerm(fold(`${i.tech} ${i.name}`), "lactosa"));
    if (c.f.claims.lactoseFree && !explicit.length) return rule(id, "diet", "satisfied", c.t("engine.rule.lactose_claim"), "statement");
    const strong = withTags(c, ["lactose"]).concat(c.f.ingredients.filter((i) => /milk|süt|sut|leche/.test(fold(i.tech + " " + i.name)) && i.tags.includes("dairy")));
    const uniqStrong = Array.from(new Set(strong));
    if (uniqStrong.length) return rule(id, "diet", "violated", c.t("engine.rule.lactose_violated", { items: names(uniqStrong) }), "ingredients", uniqStrong.map((s) => s.name));
    const weak = withTags(c, ["dairy"]);
    if (weak.length) return rule(id, "diet", "caution", c.t("engine.rule.lactose_caution", { items: names(weak) }), "ingredients", weak.map((w) => w.name));
    if (c.f.statements.contains.includes("MILK")) return rule(id, "diet", "caution", c.t("engine.rule.allergen_statement", { allergen: c.t("allergens.MILK") }), "statement");
    if (!c.allClassified) return rule(id, "diet", "unknown", c.t("engine.rule.excl_unknown"), "none");
    return rule(id, "diet", "satisfied", c.t("engine.rule.excl_ok", { diet: c.t("diets.LACTOSE_FREE") }), "ingredients");
}

function dairyFreeRule(c: Ctx): RuleResult {
    const r = allergenRule(c, "MILK");
    return { ...r, ruleId: "diet:DAIRY_FREE", kind: "diet" };
}

function mediterraneanRule(c: Ctx): RuleResult {
    const id = "diet:MEDITERRANEAN";
    if (c.supplement) return rule(id, "diet", "unknown", c.t("engine.rule.supp_pattern"), "none");
    const top3 = c.f.ingredients.filter((i) => i.parent == null).slice(0, 3);
    const flagged = withTags(c, ["hydrogenated_partial", "palm_oil", "processed_meat"]).concat(top3.filter((i) => i.tags.includes("added_sugar")));
    if (flagged.length) return rule(id, "diet", "caution", c.t("engine.rule.med_caution", { items: names(flagged) }), "ingredients", flagged.map((x) => x.name));
    const sat = measured(c, "satFat");
    const satHigh = c.drink ? UK_FOP_HIGH.drink.satFat : UK_FOP_HIGH.food.satFat;
    if (sat != null && sat > satHigh) return rule(id, "diet", "caution", c.t("engine.rule.med_satfat", { unit: c.unit, satFat: r1(sat) }), "measured");
    if (c.f.nova.group === 4) return rule(id, "diet", "caution", c.t("engine.rule.med_upf"), "ingredients");
    if (!c.allClassified) return rule(id, "diet", "unknown", c.t("engine.rule.excl_unknown"), "none");
    return rule(id, "diet", "satisfied", c.t("engine.rule.med_ok"), "ingredients");
}

const COOKED_TERMS = ["roasted", "baked", "fried", "pasteurized", "pasteurised", "cooked", "toasted", "kavrulmuş", "fırınlanmış", "kızartılmış", "pastörize", "pişmiş", "tostado", "horneado", "frito", "pasteurizado", "cocido"];
function rawFoodRule(c: Ctx): RuleResult {
    const id = "diet:RAW_FOOD";
    if (c.supplement) return rule(id, "diet", "unknown", c.t("engine.rule.supp_pattern"), "none");
    const cooked = c.f.ingredients.filter((i) => COOKED_TERMS.some((term) => hasTerm(fold(`${i.tech} ${i.name}`), term)));
    if (cooked.length) return rule(id, "diet", "violated", c.t("engine.rule.raw_violated", { items: names(cooked) }), "ingredients", cooked.map((x) => x.name));
    if (c.f.nova.group === 3 || c.f.nova.group === 4) return rule(id, "diet", "caution", c.t("engine.rule.raw_caution"), "ingredients");
    return rule(id, "diet", "unknown", c.t("engine.rule.raw_unknown"), "none");
}

function fodmapRule(c: Ctx): RuleResult {
    const id = "diet:FODMAP";
    const flagged = withTags(c, ["fodmap_high", "sweetener_polyol", "honey", "lactose", "legume"])
        .concat(c.f.ingredients.filter((i) => /wheat|rye|bugday|cavdar|trigo|centeno|fructose syrup|fruktoz surubu|high fructose/.test(fold(i.tech + " " + i.name))));
    const uniqFlagged = Array.from(new Set(flagged));
    if (uniqFlagged.length) return rule(id, "diet", "caution", c.t("engine.rule.fodmap_caution", { items: names(uniqFlagged) }), "ingredients", uniqFlagged.map((x) => x.name));
    if (!c.allClassified) return rule(id, "diet", "unknown", c.t("engine.rule.excl_unknown"), "none");
    return rule(id, "diet", "satisfied", c.t("engine.rule.fodmap_ok"), "ingredients");
}

function dietRule(c: Ctx, diet: DietType): RuleResult {
    switch (diet) {
        case "KETO": case "ATKINS": case "LOW_CARB": return carbRule(c, diet);
        case "DUKAN": return dukanRule(c);
        case "SUGAR_FREE": return sugarFreeRule(c);
        case "LOW_SODIUM": return lowSodiumRule(c);
        case "GLUTEN_FREE": return glutenFreeRule(c);
        case "LACTOSE_FREE": return lactoseFreeRule(c);
        case "DAIRY_FREE": return dairyFreeRule(c);
        case "MEDITERRANEAN": return mediterraneanRule(c);
        case "RAW_FOOD": return rawFoodRule(c);
        case "FODMAP": return fodmapRule(c);
        default: {
            const ex = EXCLUSIONS[diet];
            if (ex) return exclusionRule(c, diet, ex);
            return rule(`diet:${diet}`, "diet", "unknown", c.t("engine.rule.excl_unknown"), "none");
        }
    }
}

/* ───────────── Alerjenler ───────────── */
const ALLERGEN_TAGS: Partial<Record<AllergenType, IngredientTag[]>> = {
    GLUTEN: ["gluten_grain"], MILK: ["dairy", "lactose"], EGGS: ["egg"], FISH: ["fish"], PEANUTS: ["peanut"],
};

function allergenRule(c: Ctx, a: AllergenType): RuleResult {
    const id = `allergen:${a}`;
    const label = c.t(`allergens.${a}`);
    const tagHits = ALLERGEN_TAGS[a] ? withTags(c, ALLERGEN_TAGS[a]!) : [];
    const hits = Array.from(new Set([...c.f.ingredients.filter((i) => i.allergens.includes(a)), ...tagHits]));
    // Glutensiz etiketli üründe yulaf tek başına kesin ihlal değildir (glutensiz yulaf).
    const glutenFreeOatOnly = a === "GLUTEN" && c.f.claims.glutenFree && hits.length > 0
        && hits.every((h) => /\boat|yulaf|avena/.test(fold(h.tech + " " + h.name)));
    if (hits.length && !glutenFreeOatOnly) return rule(id, "allergen", "violated", c.t("engine.rule.allergen_violated", { allergen: label, items: names(hits) }), "ingredients", hits.map((h) => h.name));
    if (c.f.statements.contains.includes(a)) return rule(id, "allergen", "violated", c.t("engine.rule.allergen_statement", { allergen: label }), "statement");
    if (c.f.statements.mayContain.includes(a)) return rule(id, "allergen", "caution", c.t("engine.rule.allergen_trace", { allergen: label }), "statement");
    if (glutenFreeOatOnly) return rule(id, "allergen", "caution", c.t("engine.rule.allergen_gluten_ambiguous", { items: names(hits) }), "ingredients", hits.map((h) => h.name));
    if (a === "GLUTEN" && !c.f.claims.glutenFree) {
        const amb = c.f.ingredients.filter((i) => ambiguousGluten(i.tech, i.name));
        if (amb.length) return rule(id, "allergen", "caution", c.t("engine.rule.allergen_gluten_ambiguous", { items: names(amb) }), "ingredients", amb.map((x) => x.name));
    }
    if (!c.allClassified) return rule(id, "allergen", "unknown", c.t("engine.rule.allergen_unknown", { allergen: label }), "none");
    return rule(id, "allergen", "satisfied", c.t(EU14.has(a) ? "engine.rule.allergen_ok" : "engine.rule.allergen_ok_non_eu", { allergen: label }), "ingredients");
}

/* ───────────── Yaşam evreleri ───────────── */
interface LifeCheck { tags: IngredientTag[]; verdict: "violated" | "caution"; key: string; filter?: (i: IngredientFact) => boolean }

const isEnergyDrink = (i: IngredientFact) => /energy drink|enerji icecegi|bebida energetica|taurine|taurin/.test(fold(i.tech + " " + i.name));

const LIFE_CHECKS: Partial<Record<LifeStageType, LifeCheck[]>> = {
    INFANT_6_12: [
        { tags: ["honey"], verdict: "violated", key: "honey_infant" },
        { tags: ["alcohol"], verdict: "violated", key: "alcohol" },
        { tags: ["caffeine"], verdict: "violated", key: "caffeine" },
        { tags: ["raw", "unpasteurized"], verdict: "violated", key: "raw" },
        { tags: ["whole_nut_piece"], verdict: "violated", key: "whole_nut" },
        { tags: ["high_mercury_fish"], verdict: "violated", key: "mercury" },
        { tags: ["added_sugar"], verdict: "caution", key: "added_sugar_child" },
        { tags: ["salt", "msg"], verdict: "caution", key: "salt_child" },
        { tags: ["sweetener_artificial", "sweetener_polyol", "stevia"], verdict: "caution", key: "sweetener_child" },
        { tags: ["processed_meat"], verdict: "caution", key: "processed_meat" },
    ],
    TODDLER_1_3: [
        { tags: ["alcohol"], verdict: "violated", key: "alcohol" },
        { tags: ["caffeine"], verdict: "violated", key: "energy_drink", filter: isEnergyDrink },
        { tags: ["caffeine"], verdict: "caution", key: "caffeine" },
        { tags: ["whole_nut_piece"], verdict: "caution", key: "whole_nut" },
        { tags: ["raw", "unpasteurized"], verdict: "caution", key: "raw" },
        { tags: ["high_mercury_fish"], verdict: "caution", key: "mercury" },
        { tags: ["added_sugar"], verdict: "caution", key: "added_sugar_child" },
        { tags: ["sweetener_artificial", "sweetener_polyol"], verdict: "caution", key: "sweetener_child" },
        { tags: ["processed_meat"], verdict: "caution", key: "processed_meat" },
    ],
    CHILD_3_12: [
        { tags: ["alcohol"], verdict: "violated", key: "alcohol" },
        { tags: ["caffeine"], verdict: "violated", key: "energy_drink", filter: isEnergyDrink },
        { tags: ["caffeine"], verdict: "caution", key: "caffeine" },
    ],
    TEEN: [
        { tags: ["alcohol"], verdict: "violated", key: "alcohol" },
        { tags: ["caffeine"], verdict: "caution", key: "energy_drink", filter: isEnergyDrink },
    ],
    ELDERLY: [
        { tags: ["unpasteurized", "raw"], verdict: "caution", key: "raw" },
        { tags: ["soft_cheese"], verdict: "caution", key: "soft_cheese" },
    ],
    PREGNANT: [
        { tags: ["alcohol"], verdict: "violated", key: "alcohol" },
        { tags: ["raw", "unpasteurized"], verdict: "violated", key: "raw" },
        { tags: ["high_mercury_fish"], verdict: "violated", key: "mercury" },
        { tags: ["liver"], verdict: "caution", key: "liver" },
        { tags: ["soft_cheese"], verdict: "caution", key: "soft_cheese" },
        { tags: ["processed_meat"], verdict: "caution", key: "processed_meat" },
        { tags: ["caffeine"], verdict: "caution", key: "caffeine" },
    ],
    BREASTFEEDING: [
        { tags: ["alcohol"], verdict: "caution", key: "alcohol" },
        { tags: ["high_mercury_fish"], verdict: "caution", key: "mercury" },
        { tags: ["caffeine"], verdict: "caution", key: "caffeine" },
    ],
};
const CHILD_STAGES: LifeStageType[] = ["TODDLER_1_3", "CHILD_3_12", "TEEN"];
const SALT_STAGES: LifeStageType[] = ["TODDLER_1_3", "CHILD_3_12", "TEEN", "ELDERLY", "PREGNANT"];

function lifeStageRule(c: Ctx, stage: LifeStageType): RuleResult {
    const id = `life:${stage}`;
    if (c.supplement) return supplementLifeStageRule(c, stage);
    if (stage === "INFANT_0_6") {
        if (c.f.category === "infant_formula") {
            return c.allClassified
                ? rule(id, "lifestage", "satisfied", c.t("engine.rule.life_formula"), "ingredients")
                : rule(id, "lifestage", "unknown", c.t("engine.rule.life_unknown"), "none");
        }
        return rule(id, "lifestage", "violated", c.t("engine.rule.life_infant_only_milk"), "ingredients");
    }
    const hits: RuleResult[] = [];
    for (const check of LIFE_CHECKS[stage] || []) {
        const found = withTags(c, check.tags, check.filter);
        if (found.length) hits.push(rule(id, "lifestage", check.verdict, c.t(`engine.rule.life_${check.key}`, { items: names(found) }), "ingredients", found.map((x) => x.name)));
    }
    if (CHILD_STAGES.includes(stage) || stage === "INFANT_6_12") {
        const colours = c.f.additives.filter((code) => SOUTHAMPTON_COLOURS.includes(code));
        if (colours.length) hits.push(rule(id, "lifestage", "caution", c.t("engine.rule.life_southampton", { items: colours.join(", ") }), "ingredients", colours));
    }
    const high = c.drink ? UK_FOP_HIGH.drink : UK_FOP_HIGH.food;
    if (CHILD_STAGES.includes(stage)) {
        const sugar = measured(c, "sugar");
        if (sugar != null && sugar > high.sugar) hits.push(rule(id, "lifestage", "caution", c.t("engine.rule.life_high_sugar", { unit: c.unit, sugar: r1(sugar) }), "measured"));
    }
    if (SALT_STAGES.includes(stage)) {
        const salt = measured(c, "salt");
        if (salt != null && salt > high.salt) hits.push(rule(id, "lifestage", "caution", c.t("engine.rule.life_high_salt", { unit: c.unit, salt: r1(salt) }), "measured"));
    }
    if (hits.length) {
        hits.sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]);
        const worst = hits[0];
        return { ...worst, evidence: hits.flatMap((h) => h.evidence), message: hits.map((h) => h.message).join(" ") };
    }
    if (!c.allClassified) return rule(id, "lifestage", "unknown", c.t("engine.rule.life_unknown"), "none");
    return rule(id, "lifestage", "satisfied", c.t("engine.rule.life_ok"), "ingredients");
}

/**
 * Takviyede yaş dönemi: içerikte bilinen bir tehlike (alkol, kafein, 1 yaş altında bal, Southampton renkleri) varsa
 * uyarı kalır. Yoksa "bilinmiyor": takviyenin bu dönemde uygunluğu ve dozu kişiye özeldir, "uygun" denmez.
 * 0-6 ayda "yalnız anne sütü ya da formül" ihlali takviyeye uygulanmaz (ör. bebeklere verilen D vitamini damlası).
 */
function supplementLifeStageRule(c: Ctx, stage: LifeStageType): RuleResult {
    const id = `life:${stage}`;
    const checks = LIFE_CHECKS[stage === "INFANT_0_6" ? "INFANT_6_12" : stage] || [];
    const hits: RuleResult[] = [];
    for (const check of checks) {
        const found = withTags(c, check.tags, check.filter);
        if (found.length) hits.push(rule(id, "lifestage", check.verdict, c.t(`engine.rule.life_${check.key}`, { items: names(found) }), "ingredients", found.map((x) => x.name)));
    }
    if (CHILD_STAGES.includes(stage) || stage === "INFANT_6_12" || stage === "INFANT_0_6") {
        const colours = c.f.additives.filter((code) => SOUTHAMPTON_COLOURS.includes(code));
        if (colours.length) hits.push(rule(id, "lifestage", "caution", c.t("engine.rule.life_southampton", { items: colours.join(", ") }), "ingredients", colours));
    }
    if (hits.length) {
        hits.sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]);
        const worst = hits[0];
        return { ...worst, evidence: hits.flatMap((h) => h.evidence), message: hits.map((h) => h.message).join(" ") };
    }
    return rule(id, "lifestage", "unknown", c.t("engine.rule.life_supplement"), "none");
}

/* ───────────── Profil raporu ───────────── */
export const VERDICT_RANK: Record<RuleVerdict, number> = { satisfied: 0, unknown: 1, caution: 2, violated: 3 };
export const STATUS_COLOR: Record<ProfileStatus, string> = {
    satisfied: "#10B981", caution: "#F59E0B", violated: "#EF4444", unknown: "#64748B", none: "#64748B",
};
const STATUS_TITLE_KEY: Record<ProfileStatus, string> = {
    satisfied: "results.analysis.status.safe",
    caution: "results.analysis.status.risk",
    violated: "results.analysis.status.avoid",
    unknown: "results.analysis.status.uncertain",
    none: "results.analysis.findings.no_profile_title",
};

export function hasProfileInput(p: ProfileInput | undefined | null): boolean {
    return !!p && (!!p.diet || (p.allergens?.length ?? 0) > 0 || (!!p.lifeStage && p.lifeStage !== "ADULT"));
}

export function makeContext(f: ProductFacts, t: T): Ctx {
    const drink = f.nutrition.basis === "per100ml";
    return {
        f, t, drink,
        unit: drink ? "ml" : "g",
        allClassified: f.ingredientsComplete && f.ingredients.length > 0 && f.ingredients.every((i) => i.classified),
        supplement: !!f.supplement?.is,
    };
}

export function evaluateRules(f: ProductFacts, profile: ProfileInput, t: T): RuleResult[] {
    const c = makeContext(f, t);
    const rules: RuleResult[] = [];
    for (const a of profile.allergens || []) rules.push(allergenRule(c, a));
    if (profile.diet) rules.push(dietRule(c, profile.diet));
    if (profile.lifeStage && profile.lifeStage !== "ADULT") rules.push(lifeStageRule(c, profile.lifeStage));
    return rules;
}

export function statusScore(status: ProfileStatus, rules: RuleResult[]): number | null {
    const count = (v: RuleVerdict) => rules.filter((r) => r.verdict === v).length;
    if (status === "violated") return Math.max(STATUS_SCORE.violatedMin, STATUS_SCORE.violatedBase - STATUS_SCORE.violatedStep * (count("violated") - 1));
    if (status === "caution") return Math.max(STATUS_SCORE.cautionMin, STATUS_SCORE.cautionBase - STATUS_SCORE.cautionStep * (count("caution") - 1));
    if (status === "satisfied") return STATUS_SCORE.satisfied;
    return null;
}

export function evaluateProfile(f: ProductFacts, profile: ProfileInput | undefined | null, t: T): MemberReport {
    if (!hasProfileInput(profile)) {
        return {
            status: "none", score: null, title: t(STATUS_TITLE_KEY.none), summary: t("results.analysis.findings.no_profile_summary"),
            color: STATUS_COLOR.none, rules: [],
        };
    }
    const rules = evaluateRules(f, profile!, t).sort((a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]);
    const worst = rules[0]?.verdict ?? "unknown";
    const status: ProfileStatus = worst;
    const lead = rules.filter((r) => r.verdict === worst);
    let summary: string;
    if (status === "satisfied") summary = t(f.supplement?.is ? "engine.summary.satisfied_supplement" : "engine.summary.satisfied");
    else {
        const others = rules.filter((r) => r.verdict !== "satisfied").length - 1;
        summary = lead[0].message + (others > 0 ? ` ${t("engine.summary.more", { count: others })}` : "");
    }
    return { status, score: statusScore(status, rules), title: t(STATUS_TITLE_KEY[status]), summary, color: STATUS_COLOR[status], rules };
}
