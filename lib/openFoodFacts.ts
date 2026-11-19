import { Platform } from "react-native";
import * as Application from "expo-application";

export interface OffIngredientBreakdown {
    text: string;
    percent_estimate?: number;
    percent_min?: number;
    percent_max?: number;
}

export interface FoodProduct {
    found: boolean;
    /** Ağ ya da sunucu hatası: "bulunamadı" ile karıştırılmasın diye ayrı. */
    error?: "network" | "invalid_barcode";
    productName?: string;
    brand?: string;
    ingredients?: string;
    // OFF'un içindekiler sırasından hesapladığı yüzde tahminleri (kompozisyon görseli için).
    ingredientsBreakdown?: OffIngredientBreakdown[];
    image?: string;
    nutriments?: any;
    nutrition_data_per?: string | null;
    serving_size?: string | null;
    serving_quantity?: number | null;
    nutriscore_grade?: string;
    nutriscore_score?: number;
    nutrient_levels?: any;
    /** OFF katkı kodları (ör. "en:e322i"): puanın sabit girdisi */
    additives_tags?: string[];
    /** OFF NOVA grubu */
    nova_group?: number | null;
    allergens_tags?: string[];
    traces_tags?: string[];
    categories_tags?: string[];
    countries_tags?: string[];
    last_modified_t?: number | null;
}

const PLATFORM_LABEL = Platform.OS === "ios" ? "iOS" : Platform.OS === "android" ? "Android" : Platform.OS;
const APP_VERSION = Application.nativeApplicationVersion ?? "1.0";
const USER_AGENT = `PureScanFoods - ${PLATFORM_LABEL} - Version ${APP_VERSION}`;

const FIELDS = [
    "product_name", "product_name_tr", "product_name_en", "product_name_es", "brands", "image_url",
    "ingredients_text", "ingredients_text_tr", "ingredients_text_en", "ingredients_text_es", "ingredients",
    "nutriments", "nutrition_data_per", "serving_size", "serving_quantity",
    "nutriscore_grade", "nutriscore_score", "nutrient_levels", "additives_tags", "nova_group",
    "allergens_tags", "traces_tags", "categories_tags", "countries_tags", "last_modified_t",
].join(",");

/** Yalnız rakam, 6-14 hane (EAN-8, UPC, EAN-13, GTIN-14 ve kısa iç kodlar). */
export const isPlausibleBarcode = (code: string): boolean => /^\d{6,14}$/.test(String(code || "").trim());

const pickLang = (p: any, base: string, lang: string): string | null =>
    p[`${base}_${lang}`] || p[base] || p[`${base}_en`] || p[`${base}_tr`] || null;

export const getIngredientsByBarcode = async (barcode: string, lang: string = "tr"): Promise<FoodProduct> => {
    const code = String(barcode || "").trim();
    if (!isPlausibleBarcode(code)) return { found: false, error: "invalid_barcode" };
    const appLang = lang.startsWith("tr") ? "tr" : lang.startsWith("es") ? "es" : "en";
    const url = `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`;

    let data: any;
    try {
        const response = await fetch(url, {
            method: "GET",
            headers: { "User-Agent": USER_AGENT },
        });
        if (response.status === 404) return { found: false };
        if (!response.ok) return { found: false, error: "network" };
        data = await response.json();
    } catch (error) {
        console.warn("OpenFoodFacts Fetch Error:", error);
        return { found: false, error: "network" };
    }

    if (data?.status !== 1 || !data.product) return { found: false };
    const p = data.product;
    const ingredientsText = pickLang(p, "ingredients_text", appLang);
    if (!ingredientsText) return { found: false };

    const rawGrade = p.nutriscore_grade || null;
    const nutriscoreGrade = typeof rawGrade === "string" ? rawGrade.toLowerCase() : null;

    // OFF parsed ingredients dizisi içindekiler sırasından yüzde tahmini taşır (percent_estimate/min/max).
    // Yalnız üst düzey içerikler; alt bileşenler tam metinde ve yapay zekanın listesinde kalır.
    const ingredientsBreakdown: OffIngredientBreakdown[] | undefined = Array.isArray(p.ingredients)
        ? p.ingredients
            .filter((ing: any) => ing && ing.text)
            .map((ing: any) => ({
                text: String(ing.text),
                percent_estimate: ing.percent_estimate,
                percent_min: ing.percent_min,
                percent_max: ing.percent_max,
            }))
        : undefined;

    return {
        found: true,
        productName: pickLang(p, "product_name", appLang) || "",
        brand: p.brands || "",
        ingredients: ingredientsText,
        ingredientsBreakdown,
        image: p.image_url,
        nutriments: p.nutriments || {},
        nutrition_data_per: p.nutrition_data_per || null,
        serving_size: p.serving_size || null,
        serving_quantity: typeof p.serving_quantity === "number" ? p.serving_quantity : null,
        nutriscore_grade: nutriscoreGrade ?? undefined,
        nutriscore_score: typeof p.nutriscore_score === "number" ? p.nutriscore_score : undefined,
        nutrient_levels: p.nutrient_levels || {},
        additives_tags: Array.isArray(p.additives_tags) ? p.additives_tags : [],
        nova_group: typeof p.nova_group === "number" ? p.nova_group : null,
        allergens_tags: Array.isArray(p.allergens_tags) ? p.allergens_tags : [],
        traces_tags: Array.isArray(p.traces_tags) ? p.traces_tags : [],
        categories_tags: Array.isArray(p.categories_tags) ? p.categories_tags : [],
        countries_tags: Array.isArray(p.countries_tags) ? p.countries_tags : [],
        last_modified_t: typeof p.last_modified_t === "number" ? p.last_modified_t : null,
    };
};

/** Yapay zekaya bağlam olarak giden sade kayıt (gereksiz alanlar ve 100 g dışı besin anahtarları atılır). */
export const offPromptContext = (p: FoodProduct) => {
    const nutriments: Record<string, number> = {};
    for (const [k, v] of Object.entries(p.nutriments || {})) {
        if (k.endsWith("_100g") && typeof v === "number") nutriments[k] = v;
    }
    return {
        productName: p.productName,
        brand: p.brand,
        ingredients: p.ingredients,
        ingredientsBreakdown: p.ingredientsBreakdown?.slice(0, 30),
        nutriments,
        serving_size: p.serving_size,
        allergens_tags: p.allergens_tags,
        traces_tags: p.traces_tags,
        categories_tags: p.categories_tags?.slice(0, 12),
        nova_group: p.nova_group,
    };
};
