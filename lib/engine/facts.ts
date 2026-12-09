// Ham girdiyi (yapay zeka çıktısı, OpenFoodFacts kaydı, eski geçmiş kaydı) ProductFacts'e çevirir.
// Kural: bilinmeyen değer YOK sayılır, asla 0'a çevrilmez. Her değer kaynağıyla birlikte saklanır.
import type { AllergenType } from "../allergens";
import { getAdditiveInfo } from "../../constants/additives";
import {
    CONSISTENCY, ENGINE_VERSION, KCAL_PER_G, KJ_PER_KCAL, NUT_BASED_MIN_PERCENT, OFF_STALE_YEARS, SALT_PER_SODIUM,
} from "./thresholds";
import {
    INGREDIENT_TAGS, ORIGINS, PRODUCT_CATEGORIES,
    type IngredientFact, type IngredientTag, type NsGroup, type NutrientKey, type NutrientSource,
    type NutrientValue, type NutritionFacts, type Origin, type Per100, type ProductCategory, type ProductFacts, type QualityNote,
} from "./types";
import { allergensFromOffTags, allergensFromText, parseStatements, tagsFromText, UPF_MARKER_TERMS } from "./lexicon";
import { fold, hasTerm } from "./text";
import { detectSupplement, supplementOffTags } from "./supplement";

const ALLERGEN_SET = new Set<string>([
    "GLUTEN", "CRUSTACEANS", "EGGS", "FISH", "PEANUTS", "SOYBEANS", "MILK", "TREE_NUTS", "CELERY", "MUSTARD",
    "SESAME", "SULPHITES", "LUPIN", "MOLLUSCS", "CORN", "NIGHTSHADES", "COCONUT", "BANANA", "AVOCADO", "KIWI",
    "LATEX_FRUITS", "NICKEL",
]);
const TAG_SET = new Set<string>(INGREDIENT_TAGS);
const ORIGIN_SET = new Set<string>(ORIGINS);
const CATEGORY_SET = new Set<string>(PRODUCT_CATEGORIES);

/** Sonlu sayı ise döner, değilse null. Sayı biçimli metin ("12,5") de kabul edilir. */
export function num(v: unknown): number | null {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
        const s = v.trim().replace(",", ".");
        if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
        const n = Number(s);
        return Number.isFinite(n) ? n : null;
    }
    return null;
}
const nonNeg = (v: unknown): number | null => {
    const n = num(v);
    return n != null && n >= 0 ? n : null;
};
const arr = <T = any>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const allergenList = (v: unknown): AllergenType[] =>
    arr(v).map((x) => String(x).toUpperCase()).filter((x) => ALLERGEN_SET.has(x)) as AllergenType[];
const uniq = <T,>(xs: T[]): T[] => Array.from(new Set(xs));

/* ───────────── Katkı kodları ───────────── */
/** "en:e322i" / "E 341 iii" / "e450" -> veritabanındaki kod ("E322", "E341", "E450"); yoksa null. */
export const resolveAdditiveCode = (raw: unknown): string | null => {
    const c = String(raw ?? "").replace(/^[a-z]{2}:/i, "").toUpperCase().replace(/[\s-]/g, "");
    if (!c) return null;
    if (getAdditiveInfo(c)) return c;
    const base = c.match(/^E\d{3,4}/)?.[0];
    return base && getAdditiveInfo(base) ? base : null;
};

function collectAdditives(aiAdditives: unknown, offTags: unknown, fullText: string): string[] {
    const codes = new Set<string>();
    const off = arr(offTags);
    const source = off.length ? off : arr(aiAdditives).map((a: any) => a?.code);
    for (const raw of source) {
        const code = resolveAdditiveCode(raw);
        if (code) codes.add(code);
    }
    // Yapay zeka listesi her zaman eklenir: OFF etiketi eksik olabilir.
    for (const a of arr(aiAdditives)) {
        const code = resolveAdditiveCode((a as any)?.code);
        if (code) codes.add(code);
    }
    const re = /\bE\s?-?\s?(\d{3,4}[a-z]{0,3})\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(fullText)) !== null) {
        const code = resolveAdditiveCode("E" + m[1]);
        if (code) codes.add(code);
    }
    return Array.from(codes).sort();
}

/* ───────────── Besin değerleri ───────────── */
type RawNutrition = Partial<Record<NutrientKey, number | null>>;

/** Tutarlılık denetimi: geçemeyen tablo ölçülmüş veri sayılmaz. */
export function nutritionConsistent(v: RawNutrition): boolean {
    const t = CONSISTENCY.tolerance;
    const { energyKcal, fat, satFat, carbs, sugar, fiber, protein, salt } = v;
    if (sugar != null && carbs != null && sugar > carbs + t) return false;
    if (satFat != null && fat != null && satFat > fat + t) return false;
    // Lif toplama katılmaz: ABD tipi veride (OFF'ta sık) karbonhidrat lifi zaten içerir, iki kez sayılırdı.
    const sum = (fat ?? 0) + (carbs ?? 0) + (protein ?? 0) + (salt ?? 0);
    if (sum > CONSISTENCY.maxMacroSum) return false;
    if (energyKcal != null && fat != null && carbs != null && protein != null && energyKcal >= CONSISTENCY.energyMinKcal) {
        const calc = KCAL_PER_G.fat * fat + KCAL_PER_G.carbs * carbs + KCAL_PER_G.protein * protein + KCAL_PER_G.fiber * (fiber ?? 0);
        const rel = Math.abs(energyKcal - calc) / Math.max(energyKcal, calc);
        if (rel > CONSISTENCY.energyRelDiff) return false;
    }
    return true;
}

function toPer100(raw: RawNutrition, source: NutrientSource): Per100 {
    const out: Per100 = {};
    for (const [k, v] of Object.entries(raw) as [NutrientKey, number | null | undefined][]) {
        if (v != null && Number.isFinite(v) && v >= 0) out[k] = { value: Math.round(v * 100) / 100, source };
    }
    return out;
}

/** OFF nutriments -> 100 g/ml değerleri. */
function readOffNutriments(n: any): RawNutrition {
    if (!n || typeof n !== "object") return {};
    const kcal = nonNeg(n["energy-kcal_100g"]);
    const kj = nonNeg(n["energy-kj_100g"]) ?? nonNeg(n["energy_100g"]);
    const sodium = nonNeg(n["sodium_100g"]);
    const salt = nonNeg(n["salt_100g"]);
    return {
        energyKcal: kcal ?? (kj != null ? kj / KJ_PER_KCAL : null),
        fat: nonNeg(n["fat_100g"]),
        satFat: nonNeg(n["saturated-fat_100g"]),
        transFat: nonNeg(n["trans-fat_100g"]),
        carbs: nonNeg(n["carbohydrates_100g"]),
        sugar: nonNeg(n["sugars_100g"]),
        fiber: nonNeg(n["fiber_100g"]),
        protein: nonNeg(n["proteins_100g"]),
        salt: salt ?? (sodium != null ? sodium * SALT_PER_SODIUM : null),
    };
}

/** Yapay zekanın etiketten okuduğu tablo -> ham değerler (taban dönüştürülmeden). */
function readAiTable(nf: any): RawNutrition {
    if (!nf || typeof nf !== "object") return {};
    const kcal = nonNeg(nf.energy_kcal);
    const kj = nonNeg(nf.energy_kj);
    const salt = nonNeg(nf.salt);
    const sodiumMg = nonNeg(nf.sodium_mg ?? nf.sodium);
    return {
        energyKcal: kcal ?? (kj != null ? kj / KJ_PER_KCAL : null),
        fat: nonNeg(nf.fat),
        satFat: nonNeg(nf.saturated_fat),
        transFat: nonNeg(nf.trans_fat),
        carbs: nonNeg(nf.carbohydrates),
        sugar: nonNeg(nf.sugar),
        fiber: nonNeg(nf.fiber),
        protein: nonNeg(nf.protein),
        salt: salt ?? (sodiumMg != null ? (sodiumMg / 1000) * SALT_PER_SODIUM : null),
    };
}

const hasAny = (r: RawNutrition) => Object.values(r).some((v) => v != null);

function scale(r: RawNutrition, factor: number): RawNutrition {
    const out: RawNutrition = {};
    for (const [k, v] of Object.entries(r) as [NutrientKey, number | null][]) out[k] = v == null ? null : v * factor;
    return out;
}

/** "30 g", "250ml", "1 bar (45 g)" -> gram/ml; bulunamazsa null. */
export function parseServingGrams(label: unknown): number | null {
    const s = str(label).toLowerCase().replace(",", ".");
    const m = s.match(/(\d+(?:\.\d+)?)\s*(g|gr|gram|grams|ml|mililitre|milliliter)\b/);
    if (!m) return null;
    const v = Number(m[1]);
    return v > 0 && v < 5000 ? v : null;
}

function buildNutrition(ai: any, off: any, isBeverage: boolean, quality: QualityNote[]): NutritionFacts {
    const basis: NutritionFacts["basis"] = isBeverage ? "per100ml" : "per100g";
    const nf = ai?.nutrition_facts || {};
    const servingLabel = str(nf.serving_size || off?.serving_size) || null;
    const servingGrams = nonNeg(nf.serving_grams) ?? nonNeg(off?.serving_quantity) ?? parseServingGrams(servingLabel);

    let measured: RawNutrition = {};
    let measuredSource: NutrientSource = "label";
    let servingUnresolved = false;
    let inconsistent = false;

    const offRaw = readOffNutriments(off?.nutriments);
    if (hasAny(offRaw)) {
        measured = offRaw;
        measuredSource = "off";
    } else if (nf.table_visible !== false) {
        const table = readAiTable(nf);
        if (hasAny(table)) {
            const b = str(nf.basis);
            if (b === "per_100g" || b === "per_100ml") measured = table;
            else if (b === "per_serving") {
                if (servingGrams) measured = scale(table, 100 / servingGrams);
                else servingUnresolved = true;
            } else {
                // Taban okunamadı: değerler tahmin olarak kullanılır, ölçülmüş sayılmaz.
                servingUnresolved = true;
            }
            if (servingUnresolved) quality.push("nutrition_serving_unknown");
        }
    }

    if (hasAny(measured) && !nutritionConsistent(measured)) {
        inconsistent = true;
        quality.push("nutrition_inconsistent");
    }

    const per100: Per100 = {};
    const estRaw = readAiTable(ai?.nutrition_estimate);
    Object.assign(per100, toPer100(estRaw, "estimate"));
    if (servingUnresolved && !hasAny(measured)) Object.assign(per100, toPer100(readAiTable(nf), "estimate"));
    if (hasAny(measured)) Object.assign(per100, toPer100(measured, inconsistent ? "estimate" : measuredSource));

    const measuredCount = Object.values(per100).filter((x) => x && x.source !== "estimate").length;
    if (measuredCount === 0) quality.push(Object.keys(per100).length ? "nutrition_estimated" : "nutrition_missing");

    return { basis, per100, servingGrams, servingLabel, servingUnresolved, inconsistent };
}

/* ───────────── Sonradan eklenen besin tablosu ───────────── */
const NUTRITION_NOTES: QualityNote[] = ["nutrition_missing", "nutrition_estimated", "nutrition_serving_unknown", "nutrition_inconsistent"];

export type TableApplyResult =
    | { ok: true; facts: ProductFacts }
    | { ok: false; reason: "unreadable" | "not_nutrition" | "serving_unknown" | "inconsistent" };

const MAX_LABEL_HEADINGS = 60;

/**
 * Tablo fotoğrafındaki basılı başlıklar ürünün başlıklarına eklenir ve takviye kararı yeniden verilir.
 * Ürün bu başlıklarla takviye oluyorsa yeni facts döner, olmuyorsa null. Elle verilmiş karar (override) değişmez.
 */
function supplementFromTablePhoto(f: ProductFacts, nf: any): ProductFacts | null {
    if (f.supplement?.is || f.supplement?.source === "override") return null;
    const added = arr(nf?.headings).map((h) => str(h).trim().slice(0, 200)).filter(Boolean).slice(0, 30);
    if (!added.length) return null;
    const base = f.label || { names: [], headings: [], offTags: [] };
    const label = { ...base, headings: uniq([...base.headings, ...added]).slice(0, MAX_LABEL_HEADINGS) };
    const supplement = detectSupplement({ ...f, statements: f.statements || { contains: [], mayContain: [], raw: [] }, label });
    return supplement.is ? { ...f, label, supplement } : null;
}

/**
 * Kullanıcının sonradan çektiği besin tablosunu AYNI sonuca işler: içerikler, beyanlar ve NOVA değişmez, yalnız besin
 * değerleri ölçülmüş olur. Tablo okunamadıysa, porsiyon tabanlı olup gramı bilinmiyorsa ya da değerler birbiriyle
 * tutarsızsa sonuç değişmez ve nedeni döner. `nf` analiz şemasındaki `nutrition_facts` biçimindedir; tablo okuyucu
 * buna `headings` (karedeki basılı başlıklar) ve `other_table` (tablo var ama besin tablosu değil) alanlarını ekler.
 *
 * Çekilen kare ürünün takviye olduğunu gösteriyorsa (yasal ad ya da etken madde tablosu + doz) ürün takviyeye döner:
 * takviyenin besin tablosu olmaz, kullanıcı tabloyu tekrar tekrar çekmek zorunda kalmaz (2026-12-09 geri bildirimi).
 * Tablo okunuyor ama besin değeri taşımıyorsa neden "not_nutrition" olur, "okunamadı" denmez.
 */
export function applyNutritionTable(f: ProductFacts, nf: any): TableApplyResult {
    if (!nf || typeof nf !== "object") return { ok: false, reason: "unreadable" };
    const asSupplement = supplementFromTablePhoto(f, nf);
    if (asSupplement) return { ok: true, facts: asSupplement };
    const table = readAiTable(nf);
    const tooFew = Object.values(table).filter((v) => v != null).length < 3;
    if (nf.table_visible === false || tooFew) return { ok: false, reason: nf.other_table === true ? "not_nutrition" : "unreadable" };

    const servingLabel = str(nf.serving_size) || f.nutrition.servingLabel;
    const servingGrams = nonNeg(nf.serving_grams) ?? parseServingGrams(nf.serving_size) ?? f.nutrition.servingGrams;
    const basis = str(nf.basis);
    let measured: RawNutrition;
    if (basis === "per_100g" || basis === "per_100ml") measured = table;
    else if (basis === "per_serving" && servingGrams) measured = scale(table, 100 / servingGrams);
    else return { ok: false, reason: "serving_unknown" };
    if (!nutritionConsistent(measured)) return { ok: false, reason: "inconsistent" };

    // Tabloda olmayan değerler için tablodan ÖNCEKİ değer (çoğunlukla tahmin) kalır, tablodaki değerler ölçülmüş olarak
    // üstüne yazılır. İkinci bir tablo fotoğrafı ilkinin üstüne eklenmez, onun yerine geçer: taban hep `before`dur.
    const before: Per100 = {};
    for (const [k, v] of Object.entries(f.nutrition.before ?? f.nutrition.per100) as [NutrientKey, NutrientValue | undefined][]) {
        if (v) before[k] = v;
    }
    const per100: Per100 = { ...before, ...toPer100(measured, "label") };
    const nutrition: NutritionFacts = {
        basis: f.nutrition.basis, per100, servingGrams: servingGrams ?? null, servingLabel: servingLabel || null,
        servingUnresolved: false, inconsistent: false, before,
    };
    return { ok: true, facts: { ...f, nutrition, quality: f.quality.filter((q) => !NUTRITION_NOTES.includes(q)) } };
}

/* ───────────── Ürün türü ───────────── */
function categoryFromOff(tags: unknown): ProductCategory | null {
    const t = arr(tags).map((x) => String(x).toLowerCase());
    if (!t.length) return null;
    const has = (...keys: string[]) => keys.some((k) => t.includes(k));
    if (has("en:waters", "en:spring-waters", "en:mineral-waters", "en:natural-mineral-waters")) return "water";
    if (has("en:infant-formulas", "en:baby-milks")) return "infant_formula";
    if (has("en:cheeses")) return "cheese";
    if (has("en:fats", "en:vegetable-oils", "en:olive-oils", "en:butters", "en:margarines")) return "fat_oil";
    if (has("en:nuts", "en:seeds", "en:nuts-and-their-products")) return "nuts_seeds";
    if (has("en:beverages", "en:milks", "en:plant-based-milk-alternatives") && !has("en:alcoholic-beverages")) return "beverage";
    if (has("en:beef", "en:pork", "en:lamb-meat", "en:veal-meat", "en:red-meats")) return "red_meat_product";
    return null;
}

function nsGroupFor(cat: ProductCategory): NsGroup {
    switch (cat) {
        case "beverage": return "beverage";
        case "water": return "water";
        case "fat_oil":
        case "nuts_seeds": return "fat_nut";
        case "cheese": return "cheese";
        case "red_meat_product": return "red_meat";
        default: return "general";
    }
}

/* ───────────── NOVA ───────────── */
const ARTIFICIAL_FLAVOR_TERMS = [
    "artificial flavor", "artificial flavour", "artificial flavoring", "artificial flavouring", "nature-identical",
    "vanillin", "ethyl vanillin", "yapay aroma", "doğaya özdeş", "vanilin", "etil vanilin",
    "aroma artificial", "saborizante artificial", "vainillina",
];
const COSMETIC_CATEGORIES = new Set(["sweetener", "colorant", "emulsifier", "flavor_enhancer"]);

const MARKER_TAGS = ["sweetener_artificial", "sweetener_polyol", "stevia", "colorant", "emulsifier", "maltodextrin", "modified_starch", "protein_isolate"];

/**
 * NOVA 4 işaretleri: işareti taşıyan içerik adları ve katkı kodları. Boşsa işaret yok.
 * İşaret yalnız SÖZLÜKTEN, katkı veritabanından ve içerik metninden gelir. Yapay zekanın tek başına verdiği
 * etiket NOVA 4 yapmaz (2026-11-19: hindiba lifi ya da shea yağına yanlış etiket sade ürünü NOVA 4 yapıyordu).
 * Aroma tek başına işaret değildir (TASARIM SEÇİMİ); yalnız açıkça yapay aroma sayılır.
 */
export function upfMarkers(ingredients: IngredientFact[], additives: string[], fullText: string): string[] {
    const out: string[] = [];
    for (const i of ingredients) {
        const dict = tagsFromText(i.tech, i.name);
        const artificialFlavor = ARTIFICIAL_FLAVOR_TERMS.some((term) => hasTerm(fold(`${i.tech} ${i.name}`), term));
        if (artificialFlavor || dict.some((t) => MARKER_TAGS.includes(t))) out.push(i.name);
    }
    for (const c of additives) if (COSMETIC_CATEGORIES.has(String(getAdditiveInfo(c)?.category))) out.push(c);
    const ft = fold(fullText);
    for (const t of UPF_MARKER_TERMS) if (hasTerm(ft, t)) out.push(t);
    return Array.from(new Set(out));
}
export type MarkerClass = "sweetener" | "colorant" | "emulsifier" | "flavoring" | "industrial";
const CLASS_TAGS: Record<Exclude<MarkerClass, "flavoring">, IngredientTag[]> = {
    sweetener: ["sweetener_artificial", "sweetener_polyol", "stevia"],
    colorant: ["colorant"],
    emulsifier: ["emulsifier"],
    industrial: ["maltodextrin", "modified_starch", "protein_isolate"],
};
const ADDITIVE_CLASS: Record<string, MarkerClass> = {
    sweetener: "sweetener", colorant: "colorant", emulsifier: "emulsifier", flavor_enhancer: "industrial",
};

/**
 * Ultra işlenmişlik işaretlerini SINIF sınıf döndürür (her sınıf bir kez, dayandığı içerik adlarıyla).
 * Sınıf sayısı içerik kalitesindeki işlenmişlik cezasını kademelendirir. Kaynak yine yalnız sözlük, katkı
 * veritabanı ve içerik metnidir. Aroma (yapay olduğu yazmıyorsa) başka bir sınıf varsa sayılır, tek başına sayılmaz.
 */
export function upfMarkerClasses(ingredients: IngredientFact[], additives: string[], fullText: string): { cls: MarkerClass; evidence: string[] }[] {
    const found = new Map<MarkerClass, Set<string>>();
    const add = (cls: MarkerClass, name: string) => { if (!found.has(cls)) found.set(cls, new Set()); found.get(cls)!.add(name); };
    const weakFlavor: string[] = [];
    for (const i of ingredients) {
        const dict = tagsFromText(i.tech, i.name);
        for (const [cls, tags] of Object.entries(CLASS_TAGS) as [Exclude<MarkerClass, "flavoring">, IngredientTag[]][]) {
            if (dict.some((t) => tags.includes(t))) add(cls, i.name);
        }
        if (ARTIFICIAL_FLAVOR_TERMS.some((term) => hasTerm(fold(`${i.tech} ${i.name}`), term))) add("flavoring", i.name);
        else if (dict.includes("flavoring")) weakFlavor.push(i.name);
    }
    for (const c of additives) {
        const cls = ADDITIVE_CLASS[String(getAdditiveInfo(c)?.category)];
        if (cls && !found.has(cls)) add(cls, c);
    }
    const ft = fold(fullText);
    for (const t of UPF_MARKER_TERMS) if (hasTerm(ft, t)) add("industrial", t);
    if (found.size > 0) for (const n of weakFlavor) add("flavoring", n);
    return Array.from(found.entries()).map(([cls, set]) => ({ cls, evidence: Array.from(set).slice(0, 3) }));
}

const hasUpfMarker = (ingredients: IngredientFact[], additives: string[], fullText: string): boolean =>
    upfMarkers(ingredients, additives, fullText).length > 0;

/**
 * NOVA 3 kanıtı: işlenmiş gıdayı az işlenmişten ayıran içerikler. NOVA'da 3. grup, 1. grup gıdalara 2. grup
 * maddelerin (tuz, şeker, yağ, nişasta) eklenmesiyle ya da konserve, tütsü, mayalama gibi işlemlerle oluşur.
 * Yalnız 1. grup gıdaların karışımı (kuru meyve ve kuruyemiş, şekersiz ve yağsız granola) 1. grupta kalır.
 * Buradaki liste o eklenen maddeleri ve işlem izlerini arar. Sözlük ve yapay zeka etiketinden biri yeter:
 * kanıt bulunursa karar zaten yapay zekanın 3'üyle aynıdır, bulunmazsa 3 dayanaksız kalır.
 */
const PROCESSED_TAGS: IngredientTag[] = [
    "added_sugar", "honey", "salt", "vegetable_oil", "palm_oil", "animal_fat", "hydrogenated_partial", "hydrogenated_full",
    "starch", "alcohol", "processed_meat", "flavoring", "thickener", "preservative", "msg", "gelatin", "rennet", "soft_cheese",
];
const PROCESSED_TERMS = [
    // ayrıştırılmış yağlar (etiketi olmayanlar)
    "cocoa butter", "kakao yağı", "manteca de cacao", "shea butter", "shea yağı", "manteca de karité", "coconut oil",
    "hindistan cevizi yağı", "aceite de coco", "olive oil", "zeytinyağı", "zeytin yağı", "aceite de oliva", "butter", "tereyağı", "mantequilla",
    // ayrıştırılmış lif ve şurup
    "inulin", "inülin", "inulina", "chicory root fiber", "chicory root fibre", "hindiba kökü lifi", "hindiba lifi", "oligofructose", "oligofruktoz",
    // işlem izleri
    "yeast", "maya", "levadura", "smoked", "tütsülenmiş", "füme", "ahumado", "vinegar", "sirke", "vinagre", "brine", "salamura", "salmuera",
];
/** Yağ adı geçen ama kendisi 1. grup olan içerikler ("peanut butter" bir ezmedir, yağ değildir). */
const PROCESSED_TERM_EXCEPTIONS = ["peanut butter", "nut butter", "almond butter", "hazelnut butter", "fıstık ezmesi", "mantequilla de cacahuete"];

/** NOVA 3 kanıtı olan içerik adları ve katkı kodları (en çok 4). Boşsa kanıt yok. */
export function processedEvidence(ingredients: IngredientFact[], additives: string[]): string[] {
    const out: string[] = [];
    for (const i of ingredients) {
        let text = fold(`${i.tech} ${i.name}`);
        for (const ex of PROCESSED_TERM_EXCEPTIONS) text = text.split(fold(ex)).join(" ");
        const tags = new Set<IngredientTag>([...i.tags, ...tagsFromText(i.tech, i.name)]);
        if (PROCESSED_TAGS.some((t) => tags.has(t)) || PROCESSED_TERMS.some((term) => hasTerm(text, term))) out.push(i.name);
    }
    out.push(...additives);
    return Array.from(new Set(out)).slice(0, 4);
}

/** Yapay zekanın NOVA 3'ü: kanıt varsa ya da liste eksikse durur; liste tam ve kanıt yoksa grup 1 olur. */
function novaFromAi(aiGroup: 1 | 2 | 3, ingredients: IngredientFact[], additives: string[], category: ProductCategory, complete: boolean): ProductFacts["nova"] {
    // Peynir ve et ürünü, içindekilerde iz bırakmayan işlemle (mayalama, kürleme) de 3. gruptur.
    const byProcess = category === "cheese" || category === "red_meat_product";
    if (aiGroup === 3 && complete && !byProcess && ingredients.length > 0 && processedEvidence(ingredients, additives).length === 0) {
        return { group: 1, source: "ingredients" };
    }
    return { group: aiGroup, source: "ai" };
}

/**
 * NOVA: işaret varsa 4 (yalnız YÜKSELTİR: OpenFoodFacts kaydı 3 dese de lesitin ya da vanilin varsa 4).
 * İşaret yoksa OFF değeri; o da yoksa yapay zekanın değeri, en çok 3 (NOVA 4 kanıtlanabilir işaret ister).
 * Yapay zekanın 3'ü de kanıt ister (2026-11-30: gerekçesiz "NOVA 3" kullanıcıya açıklanamıyordu).
 */
function computeNova(ai: any, off: any, ingredients: IngredientFact[], additives: string[], fullText: string, category: ProductCategory, complete: boolean): ProductFacts["nova"] {
    if (hasUpfMarker(ingredients, additives, fullText)) return { group: 4, source: "markers" };
    const offNova = num(off?.nova_group);
    if (offNova != null && offNova >= 1 && offNova <= 4) return { group: Math.round(offNova) as 1 | 2 | 3 | 4, source: "off" };
    const aiNova = num(ai?.details?.processing?.nova_group);
    const aiGroup = aiNova != null && aiNova >= 1 && aiNova <= 4 ? (Math.round(aiNova) as 1 | 2 | 3 | 4) : null;
    return aiGroup ? novaFromAi(Math.min(aiGroup, 3) as 1 | 2 | 3, ingredients, additives, category, complete) : { group: null, source: null };
}

/** Kuruyemiş ağırlıklı ürün mü (ilk içerik kuruyemiş ya da tohum; oran yazıyorsa en az NUT_BASED_MIN_PERCENT). */
function isNutBased(ingredients: IngredientFact[]): boolean {
    const first = ingredients.find((i) => i.parent == null);
    return !!first && first.tags.some((tg) => tg === "nut" || tg === "peanut" || tg === "seed")
        && (first.percent == null || first.percent >= NUT_BASED_MIN_PERCENT);
}

/* ───────────── İçerikler ───────────── */
/**
 * "Yapay tatlandırıcı" etiketi yalnız sözlükten gelir. Yapay zeka stevialı ya da poliollü tatlandırıcıya da bu etiketi
 * verebiliyordu (2026-11-30: "Stevialı tatlandırıcı" yapay sayıldı). Stevia bitkiden elde edilir, yapay değildir.
 */
function normalizeTags(tags: IngredientTag[], dictTags: IngredientTag[]): IngredientTag[] {
    return dictTags.includes("sweetener_artificial") ? tags : tags.filter((t) => t !== "sweetener_artificial");
}

function buildIngredients(ai: any): IngredientFact[] {
    const list = arr(ai?.details?.ingredients);
    return list.map((raw: any, index: number) => {
        const name = str(raw?.display_name || raw?.name || raw?.text).trim();
        const tech = str(raw?.technical_name || name).trim();
        const aiTags = arr(raw?.tags).map(String).filter((t) => TAG_SET.has(t)) as IngredientTag[];
        const dictTags = tagsFromText(tech, name);
        const aiAllergens = allergenList(raw?.allergens);
        const dictAllergens = allergensFromText(tech, name);
        const origin = ORIGIN_SET.has(str(raw?.origin)) ? (str(raw.origin) as Origin) : "unknown";
        const parentRaw = num(raw?.parent_index);
        const parent = parentRaw != null && parentRaw >= 0 && parentRaw < list.length && parentRaw !== index ? parentRaw : null;
        const tags = normalizeTags(uniq([...aiTags, ...dictTags]), dictTags);
        if (tags.some((t) => ["added_sugar", "dried_fruit", "refined_grain", "whole_grain", "starch", "maltodextrin", "modified_starch", "fruit_juice"].includes(t)) && !tags.includes("carb_dense")) {
            tags.push("carb_dense");
        }
        return {
            name: name || tech,
            tech,
            tags,
            allergens: uniq([...aiAllergens, ...dictAllergens]),
            origin,
            percent: nonNeg(raw?.percent),
            parent,
            classified: Array.isArray(raw?.allergens) && ORIGIN_SET.has(str(raw?.origin)) && str(raw?.origin) !== "unknown",
        };
    });
}

/* ───────────── Ana giriş ───────────── */
export interface BuildFactsInput {
    ai: any;
    off?: any | null;
    method: "camera" | "barcode" | "text";
    /** Kullanıcının bölge kodu (ör. "TR"): OFF kaydı başka ülkeye aitse not düşmek için. */
    region?: string | null;
    now?: number;
    /** Etiket okuyucunun ayrıca yakaladığı alerjen satırları ("içerebilir"...). */
    extraStatements?: string[];
    /** Etiket okuyucunun basılı metni: ürün adı ve tarafsız başlık satırları (takviye tanıma). */
    label?: { printedName?: string | null; headings?: string[] | null } | null;
}

export function buildFacts({ ai, off, method, region, now, extraStatements, label }: BuildFactsInput): ProductFacts {
    const quality: QualityNote[] = [];
    const offFull = str(off?.ingredients).trim();
    const aiFull = str(ai?.details?.ingredients_full_text).trim();
    const fullText = (offFull || aiFull).slice(0, 4000);

    const ingredients = buildIngredients(ai);
    const aiComplete = ai?.details?.ingredients_complete;
    const ingredientsComplete = ingredients.length > 0 && aiComplete !== false;
    if (!ingredientsComplete) quality.push("ingredients_incomplete");
    if (ingredients.length && ingredients.some((i) => !i.classified)) quality.push("ingredients_unclassified");

    const aiCat = str(ai?.product?.category);
    const category: ProductCategory = categoryFromOff(off?.categories_tags) ?? (CATEGORY_SET.has(aiCat) ? (aiCat as ProductCategory) : "general");
    // Kuruyemiş ezmeleri ve kuruyemiş ağırlıklı kremalar (ilk içerik kuruyemiş ya da tohum, etikette oranı yazıyorsa
    // en az %40) Nutri-Score'un "yağ, kuruyemiş, tohum" kümesinde puanlanır. Küme tanımı işlenmiş kuruyemişi kapsar
    // (2022 raporu, HS 2008). %40 eşiği TASARIM SEÇİMİ: şekeri ilk sırada olan kremalar (ör. kakaolu fındık kreması) girmez.
    const nsGroup = category === "general" && isNutBased(ingredients) ? "fat_nut" : nsGroupFor(category);
    const isBeverage = nsGroup === "beverage" || nsGroup === "water";

    const nutrition = buildNutrition(ai, off, isBeverage, quality);

    const st = ai?.details?.allergen_statements || {};
    const rawStatements = uniq([...arr<string>(st.raw).map(str), ...arr<string>(extraStatements).map(str)]).filter(Boolean);
    // Beyanlar ayrıca kodla da aranır: yapay zeka beyan alanını boş bırakabilir (2026-11-19 simülatör denemesi).
    // Kaynaklar: yapay zekanın beyan satırları, etiket okuyucunun satırları, tam içerik metni.
    const parsed = parseStatements([...rawStatements, fullText, aiFull]);
    const statements = {
        contains: uniq([...allergenList(st.contains), ...allergensFromOffTags(off?.allergens_tags), ...parsed.contains]),
        mayContain: uniq([...allergenList(st.may_contain), ...allergensFromOffTags(off?.traces_tags), ...parsed.mayContain]),
        raw: rawStatements,
    };

    const additives = collectAdditives(ai?.details?.additives, off?.additives_tags, fullText);
    const nova = computeNova(ai, off, ingredients, additives, fullText, category, ingredientsComplete);

    const offFv = nonNeg(off?.nutriments?.["fruits-vegetables-legumes-estimate-from-ingredients_100g"])
        ?? nonNeg(off?.nutriments?.["fruits-vegetables-nuts-estimate-from-ingredients_100g"]);
    const aiFv = nonNeg(ai?.fruit_veg_percent);
    const fruitVegPercent = offFv != null ? { value: offFv, source: "off" as const } : aiFv != null ? { value: aiFv, source: "estimate" as const } : null;

    // OFF kaydının eskiliği ve ülkesi
    const lm = num(off?.last_modified_t);
    if (lm != null) {
        const ageYears = ((now ?? Date.now()) / 1000 - lm) / (365.25 * 24 * 3600);
        if (ageYears > OFF_STALE_YEARS) quality.push("off_stale");
    }
    const countries = arr(off?.countries_tags).map((c) => String(c).toLowerCase());
    if (region && countries.length && !countries.some((c) => regionNames(region).some((n) => c.endsWith(`:${n}`)))) quality.push("off_other_country");

    const nameText = fold(`${str(ai?.product?.name)} ${str(off?.productName)} ${fullText}`);
    const claims = {
        lactoseFree: ["lactose free", "lactose-free", "laktozsuz", "sin lactosa"].some((t) => nameText.includes(fold(t))),
        glutenFree: ["gluten free", "gluten-free", "glutensiz", "sin gluten"].some((t) => nameText.includes(fold(t))),
        organic: ["organic", "organik", "ecológico", "ecologico", "biológico", " bio "].some((t) => ` ${nameText} `.includes(fold(t))),
    };

    const aiName = str(ai?.product?.name).trim();
    const placeholder = /bilinmeyen|unknown|desconocido|isimsiz/i.test(aiName);
    const name = (!aiName || placeholder) ? str(off?.productName).trim() || aiName : aiName;
    const aiBrand = str(ai?.product?.brand).trim();
    const brand = (!aiBrand || /belirsiz|unknown|desconocid/i.test(aiBrand)) ? str(off?.brand).trim() || aiBrand : aiBrand;

    const offNs = str(off?.nutriscore_grade).toLowerCase();

    // Basılı metin: etiket okuyucunun adı ve başlıkları, tek adımlı yolda analiz modelinin tarafsız başlık alanı, OFF adı.
    const labelText = {
        names: uniq([str(label?.printedName).trim(), str(off?.productName).trim()].filter(Boolean)).slice(0, 4),
        headings: uniq([...arr<string>(label?.headings), ...arr<string>(ai?.details?.label_headings)].map((h) => str(h).trim()).filter(Boolean))
            .map((h) => h.slice(0, 200)).slice(0, 30),
        offTags: supplementOffTags(off?.categories_tags),
    };
    const supplement = detectSupplement({ ingredients, fullText, statements, nutrition, label: labelText });

    return {
        v: ENGINE_VERSION,
        method,
        category,
        nsGroup,
        name,
        brand,
        ingredients,
        ingredientsComplete,
        fullText,
        statements,
        nutrition,
        additives,
        nova,
        fruitVegPercent,
        offNutriscore: /^[a-e]$/.test(offNs) ? offNs : null,
        claims,
        quality: uniq(quality),
        label: labelText,
        supplement,
    };
}

const REGION_NAMES: Record<string, string> = {
    TR: "turkey", US: "united-states", GB: "united-kingdom", DE: "germany", FR: "france", ES: "spain",
    IT: "italy", NL: "netherlands", BE: "belgium", MX: "mexico", AR: "argentina", CO: "colombia", CL: "chile",
    AT: "austria", CH: "switzerland", PT: "portugal", PE: "peru",
};
/** OFF ülke etiketi adları (eski ve yeni yazım birlikte). */
function regionNames(code: string): string[] {
    const c = code.toUpperCase();
    if (c === "TR") return ["turkey", "turkiye"];
    return [REGION_NAMES[c] || code.toLowerCase()];
}

/* ───────────── Eski kayıtların geçişi ───────────── */
/**
 * Motor sürümü olmayan (3.6.0 ve öncesi) bir sonuç verisinden facts kurar.
 * Eski kayıtta besin tabanı, alerjen beyanı ve içerik sınıflandırması yoktur: bunlar bilinmiyor sayılır.
 */
export function migrateLegacy(data: any): ProductFacts {
    const quality: QualityNote[] = ["legacy"];
    const details = data?.details || {};
    const ingredients: IngredientFact[] = arr(details.ingredients).map((raw: any) => {
        const name = str(raw?.display_name || raw?.text || raw?.id).trim();
        const tech = str(raw?.technical_name || name).trim();
        const tags = tagsFromText(tech, name);
        return { name: name || tech, tech, tags, allergens: allergensFromText(tech, name), origin: "unknown", percent: null, parent: null, classified: false };
    });
    if (!ingredients.length) quality.push("ingredients_incomplete");
    else quality.push("ingredients_unclassified");

    const nf = data?.nutrition_facts || {};
    const raw: RawNutrition = {
        carbs: nonNeg(nf.carbohydrates),
        sugar: nonNeg(data?.sugar_per_100g) ?? nonNeg(nf.sugar),
        fiber: nonNeg(nf.fiber),
        protein: nonNeg(nf.protein),
        satFat: nonNeg(nf.saturated_fat),
        transFat: nonNeg(nf.trans_fat),
        salt: nonNeg(nf.sodium) != null ? (nonNeg(nf.sodium)! / 1000) * SALT_PER_SODIUM : null,
    };
    const per100 = toPer100(raw, "estimate");
    quality.push(Object.keys(per100).length ? "nutrition_estimated" : "nutrition_missing");
    const fullText = str(details.ingredients_full_text).slice(0, 4000);
    const novaRaw = num(details?.processing?.nova_group);

    return {
        v: 0,
        method: "legacy",
        category: "general",
        nsGroup: "general",
        name: str(data?.product?.name),
        brand: str(data?.product?.brand),
        ingredients,
        ingredientsComplete: false,
        fullText,
        statements: { contains: [], mayContain: [], raw: [] },
        nutrition: {
            basis: "per100g", per100, servingGrams: null, servingLabel: str(nf.serving_size) || null,
            servingUnresolved: false, inconsistent: false,
        },
        additives: collectAdditives(details.additives, null, fullText),
        nova: novaRaw != null && novaRaw >= 1 && novaRaw <= 4 ? { group: Math.round(novaRaw) as 1 | 2 | 3 | 4, source: "ai" } : { group: null, source: null },
        fruitVegPercent: null,
        offNutriscore: /^[a-e]$/.test(str(data?.product?.nutriscore_grade).toLowerCase()) ? str(data.product.nutriscore_grade).toLowerCase() : null,
        claims: { lactoseFree: false, glutenFree: false, organic: false },
        quality,
        legacyScore: num(data?.scores?.safety?.value),
    };
}

/** Sonuç verisinden facts: yeni kayıtta saklı olanı, eskisinde geçiş sonucunu döner. */
export function factsOf(data: any): ProductFacts {
    const f = data?.facts;
    if (f && typeof f === "object" && typeof f.v === "number" && f.v >= 4 && Array.isArray(f.ingredients)) {
        // Kayıtlı facts'in türetilmiş alanları güncel kuralla yeniden hesaplanır: motor düzeltmeleri eski taramalara da yansır.
        const stored = f as ProductFacts;
        // Yapay zekadan gelen (ya da ondan türetilen) grup güncel kanıt kuralından yeniden geçer.
        const aiBased = stored.nova?.source === "markers" || stored.nova?.source === "ingredients"
            || (stored.nova?.source === "ai" && stored.nova.group === 3);
        const nova: ProductFacts["nova"] = hasUpfMarker(stored.ingredients, stored.additives || [], stored.fullText || "")
            ? { group: 4, source: "markers" }
            : aiBased ? novaFromAi(3, stored.ingredients, stored.additives || [], stored.category, !!stored.ingredientsComplete) : stored.nova;
        const nsGroup = stored.category === "general" ? (isNutBased(stored.ingredients) ? "fat_nut" : "general") : stored.nsGroup;
        // Takviye kararı da güncel kuralla yeniden verilir. Firebase'deki tarama belgesinin override alanı kuralın yerine geçer.
        const supplement = detectSupplement({ ...stored, statements: stored.statements || { contains: [], mayContain: [], raw: [] } }, overrideOf(data));
        const ingredients = stored.ingredients.map((i) => {
            const fixed = normalizeTags(i.tags, tagsFromText(i.tech, i.name));
            return fixed.length === i.tags.length ? i : { ...i, tags: fixed };
        });
        return { ...stored, ingredients, nova, nsGroup, supplement };
    }
    const legacy = migrateLegacy(data);
    const override = overrideOf(data);
    return override == null ? legacy : { ...legacy, supplement: detectSupplement(legacy, override) };
}

/** Tarama belgesinin üst düzey `override.supplement` alanı (Firebase'den elle yazılır). */
function overrideOf(data: any): boolean | null {
    const v = data?.override?.supplement;
    return v === true || v === false ? v : null;
}
