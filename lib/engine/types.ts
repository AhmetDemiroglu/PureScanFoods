// Motorun veri sözleşmesi. Ekran, geçmiş, karşılaştırma ve asistan yalnız bu tiplerden okur.
import type { AllergenType } from "../allergens";
import type { DietType } from "../diets";
import type { LifeStageType } from "../lifestages";

/* ───────────── İçerik etiketleri (yapay zekanın kapalı listesi + sözlük) ───────────── */
export const INGREDIENT_TAGS = [
    "added_sugar", "honey", "sweetener_artificial", "sweetener_polyol", "stevia",
    "refined_grain", "whole_grain", "gluten_grain", "starch", "maltodextrin", "modified_starch",
    "dried_fruit", "fruit", "fruit_juice", "vegetable", "legume", "nut", "peanut", "seed",
    "dairy", "lactose", "egg", "meat", "red_meat", "processed_meat", "pork", "poultry",
    "fish", "shellfish", "gelatin", "animal_fat", "insect_derived", "rennet",
    "alcohol", "caffeine", "cocoa", "salt", "msg", "palm_oil", "hydrogenated_partial",
    "hydrogenated_full", "vegetable_oil", "flavoring", "colorant", "emulsifier", "thickener",
    "preservative", "protein_isolate", "raw", "unpasteurized", "liver", "high_mercury_fish",
    "soft_cheese", "fodmap_high", "whole_nut_piece", "carb_dense", "animal_ambiguous",
] as const;
export type IngredientTag = (typeof INGREDIENT_TAGS)[number];

export const ORIGINS = ["plant", "animal", "either", "mineral", "synthetic", "unknown"] as const;
export type Origin = (typeof ORIGINS)[number];

export const PRODUCT_CATEGORIES = [
    "general", "beverage", "water", "fat_oil", "nuts_seeds", "cheese", "red_meat_product",
    "infant_formula",
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/** Nutri-Score algoritma kümesi. */
export type NsGroup = "general" | "beverage" | "water" | "fat_nut" | "cheese" | "red_meat";

export interface IngredientFact {
    name: string;            // basılı ya da çevrilmiş ad (ekranda)
    tech: string;            // İngilizce standart ad
    tags: IngredientTag[];
    allergens: AllergenType[];
    origin: Origin;
    percent: number | null;  // etikette yazıyorsa
    parent: number | null;   // alt bileşense üst içeriğin sırası
    /** Yapay zeka bu içeriği sınıflandırdı mı (köken ve alerjen alanları geldi mi). */
    classified: boolean;
}

/* ───────────── Besin değerleri ───────────── */
export type NutrientKey = "energyKcal" | "fat" | "satFat" | "transFat" | "carbs" | "sugar" | "fiber" | "protein" | "salt";
export const NUTRIENT_KEYS: NutrientKey[] = ["energyKcal", "fat", "satFat", "transFat", "carbs", "sugar", "fiber", "protein", "salt"];
export type NutrientSource = "off" | "label" | "estimate";

export interface NutrientValue { value: number; source: NutrientSource }
/** 100 g ya da 100 ml başına değerler. Bilinmeyen anahtar YOKTUR (0 değil, yok). */
export type Per100 = Partial<Record<NutrientKey, NutrientValue>>;

export interface NutritionFacts {
    basis: "per100g" | "per100ml";
    per100: Per100;
    servingGrams: number | null;
    servingLabel: string | null;
    /** Etiketteki tablo görüldü ama tabanı porsiyon ve porsiyon gramı bilinmiyor. */
    servingUnresolved: boolean;
    /** Tutarlılık denetimini geçemedi: değerler tahmine indirildi. */
    inconsistent: boolean;
    /**
     * Sonradan besin tablosu eklendiyse tablodan ÖNCEKİ değerler. Yeni bir tablo fotoğrafı öncekinin üstüne
     * eklenmez, onun yerine geçer: yeni tablo bu değerlerin üstüne yazılır.
     */
    before?: Per100;
}

export type QualityNote =
    | "nutrition_missing" | "nutrition_estimated" | "nutrition_serving_unknown" | "nutrition_inconsistent"
    | "ingredients_incomplete" | "ingredients_unclassified" | "off_stale" | "off_other_country" | "legacy";

export interface ProductFacts {
    v: number;
    method: "camera" | "barcode" | "text" | "legacy";
    category: ProductCategory;
    nsGroup: NsGroup;
    name: string;
    brand: string;
    ingredients: IngredientFact[];
    ingredientsComplete: boolean;
    fullText: string;
    statements: { contains: AllergenType[]; mayContain: AllergenType[]; raw: string[] };
    nutrition: NutritionFacts;
    additives: string[];                  // DB'de karşılığı olan katkı kodları
    /** source "ingredients": içindekiler tam ve hiçbirinde işlenme kanıtı yok, grup kodla 1 verildi. */
    nova: { group: 1 | 2 | 3 | 4 | null; source: "off" | "ai" | "markers" | "ingredients" | null };
    fruitVegPercent: { value: number; source: NutrientSource } | null;
    offNutriscore: string | null;
    claims: { lactoseFree: boolean; glutenFree: boolean; organic: boolean };
    quality: QualityNote[];
    /** Eski kayıtta saklı güvenlik puanı (yalnız geçiş için). */
    legacyScore?: number | null;
    /** Etikette basılı metin (takviye tanıma için). Etiket okuyucunun basılı adı, başlık satırları, OFF takviye kategorisi. */
    label?: LabelText;
    /** Takviye edici gıda kararı (lib/engine/supplement.ts). Yoksa gıda sayılır. */
    supplement?: SupplementFacts;
}

export interface LabelText {
    names: string[];
    headings: string[];
    offTags: string[];
}

export interface SupplementFacts {
    is: boolean;
    /** Kararın dayandığı basılı metin ("Takviye Edici Gıda") ya da iki işaret ("Yumuşak Kapsül", "1 kapsülde"). */
    evidence: string[];
    source: "name" | "signals" | "override" | null;
}

/* ───────────── Profil ───────────── */
export interface ProfileInput {
    diet: DietType | null;
    allergens: AllergenType[];
    lifeStage?: LifeStageType | null;
}

export type RuleVerdict = "violated" | "caution" | "unknown" | "satisfied";

export interface RuleResult {
    ruleId: string;            // "diet:LOW_CARB", "allergen:MILK", "life:PREGNANT"
    kind: "diet" | "allergen" | "lifestage";
    verdict: RuleVerdict;
    /** Ekranda gösterilen tek cümlelik gerekçe (çevrilmiş). */
    message: string;
    /** Gerekçenin veri kaynağı. */
    basis: "measured" | "estimated" | "ingredients" | "statement" | "none";
    evidence: string[];        // içerik adları ya da değerler
}

export type ProfileStatus = "satisfied" | "caution" | "violated" | "unknown" | "none";

export interface MemberReport {
    status: ProfileStatus;
    score: number | null;
    title: string;
    summary: string;
    color: string;
    rules: RuleResult[];
}

export interface FamilyMemberRef { id: string; name: string; profile: ProfileInput | undefined }

/* ───────────── Ürün puanı ───────────── */
export type Confidence = "measured" | "estimated" | "unknown" | "legacy";

export type NsComponentKey = "energy" | "satEnergy" | "sugar" | "satFat" | "satRatio" | "salt" | "sweetener" | "protein" | "fiber" | "fruitVeg";
export interface NsComponent {
    key: NsComponentKey;
    kind: "neg" | "pos";
    /** Bileşenin girdisi (kJ, g ya da %); tatlandırıcıda 1/0. */
    value: number;
    points: number;
    max: number;
    /** false: bu bileşen kural gereği toplanmadı (ör. olumsuz puan yüksekken protein). */
    counted: boolean;
}

export interface NutriScoreResult {
    group: NsGroup;
    points: number;
    grade: "A" | "B" | "C" | "D" | "E";
    negative: number;
    positive: number;
    components: NsComponent[];
}

export interface IngredientQualityItem {
    key: "processing" | "addedSugar" | "additives" | "transFat";
    /** Negatif sayı: içerik kalitesinden düşen puan. */
    points: number;
    /** Bulgunun dayandığı içerik adları ya da katkı kodları. */
    evidence: string[];
    nova?: 1 | 2 | 3 | 4 | null;
    markerClasses?: ("sweetener" | "colorant" | "emulsifier" | "flavoring" | "industrial")[];
    /** Eklenmiş şekerin içindekiler listesindeki sırası (1'den başlar). */
    position?: number;
}

export interface IngredientQuality {
    /** 0-100: 100 = bulgu yok. */
    score: number;
    items: IngredientQualityItem[];
    hazardous: string[];
    caution: string[];
}

export interface ProductScore {
    /** "supplement": takviye edici gıda, puanlanmaz (Nutri-Score 100 g içindir, takviyenin günlük dozu birkaç gramdır). */
    kind: "food" | "supplement";
    /** Takviye kararının dayandığı basılı metin (kartta gösterilir). */
    supplementEvidence: string[];
    score: number | null;
    confidence: Confidence;
    nutriscore: NutriScoreResult | null;
    /** İki bileşen (0-100). Ürün puanı bunların ağırlıklı ortalamasıdır (thresholds.SCORE_WEIGHTS). */
    parts: { nutrition: number | null; ingredient: number };
    weights: { nutrition: number; ingredient: number };
    /** İçerik kalitesinin dökümü: hangi bulgu kaç puan düşürdü. */
    ingredient: IngredientQuality;
    nova: 1 | 2 | 3 | 4 | null;
    /** NOVA 4 kararının dayandığı içerikler ve katkılar (dökümde gösterilir). */
    novaMarkers: string[];
    hazardous: string[];
    caution: string[];
    breakdown: string;
    /** Besin değerlerinin kaynağı: ekrandaki "veri kaynağı" satırı için. */
    dataSource: "off" | "label" | "estimate" | "none";
    /** Besin tablosunun durumu: ekrandaki "ekle / değiştir" düğmesi ve eksik değer notu buradan gelir. */
    table: TableState;
}

/**
 * Beş zorunlu değerin (enerji, şeker, doymuş yağ, tuz, protein) ne kadarı ölçülmüş.
 * none: hiçbiri; partial: bir kısmı, `missing` tahminle dolduruldu; complete: hepsi.
 */
export interface TableState {
    state: "none" | "partial" | "complete";
    /** Ölçülmüş değeri olmayan zorunlu değerler (tahmin kullanıldı ya da hiç yok). */
    missing: NutrientKey[];
    /** `missing` içinde tahmini de olmayanlar. Doluysa beslenme puanı hesaplanamaz (bilinmeyen değer 0 sayılmaz). */
    absent: NutrientKey[];
    /** En az bir değer paketteki tablodan okundu (taramada ya da sonradan eklenen fotoğrafta). */
    fromLabel: boolean;
}

export interface Decision {
    engineVersion: number;
    product: ProductScore;
    members: { member: { id: string; name: string }; report: MemberReport }[];
    owner: MemberReport | null;
    family: { status: ProfileStatus; affected: string[]; line: string | null };
    badges: string[];
    highlights: { pros: string[]; cons: string[] };
    ingredientRisk: ("High" | "Medium" | "Low" | "Safe")[];
    /** İçerik başına işaretlenme nedenleri (çipe dokununca gösterilir). Boş dizi: bulgu yok. */
    ingredientNotes: string[][];
    quality: QualityNote[];
    assistantSummary: string;
}
