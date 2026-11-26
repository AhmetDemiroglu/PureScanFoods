// Ürün analizi için yapılandırılmış çıktı şeması (Gemini responseJsonSchema).
// lib/prompt.ts içindeki "OUTPUT FORMAT" ile birebir aynı alanlar. Prompt değişirse burası da değişir.
// Motor 4 (2026-11-19): yapay zeka yalnız OKUR ve SINIFLANDIRIR. Puan, karar, rozet ve uygunluk metni
// kodda üretilir (lib/engine). Bu yüzden scores, badges, keto_analysis ve nutritional_highlights kaldırıldı.
import { INGREDIENT_TAGS, ORIGINS, PRODUCT_CATEGORIES } from "./engine/types";

const str = { type: "string" };
const num = { type: "number" };
const bool = { type: "boolean" };
const nullableNum = { type: ["number", "null"] };
const nullableInt = { type: ["integer", "null"] };
const nullableStr = { type: ["string", "null"] };

const LAYER_TYPES = [
    "base_grain", "sugar", "syrup_honey", "fat_oil", "flour", "nuts_seeds", "dried_fruit", "fruit",
    "dairy", "water", "cocoa", "protein", "fiber", "salt", "additives", "other",
];

export const ALLERGEN_ENUM = [
    "GLUTEN", "CRUSTACEANS", "EGGS", "FISH", "PEANUTS", "SOYBEANS", "MILK", "TREE_NUTS", "CELERY", "MUSTARD",
    "SESAME", "SULPHITES", "LUPIN", "MOLLUSCS", "CORN", "NIGHTSHADES", "COCONUT", "BANANA", "AVOCADO", "KIWI",
    "LATEX_FRUITS", "NICKEL",
];

const allergenArray = { type: "array", items: { type: "string", enum: ALLERGEN_ENUM } };

const NUTRIENTS = {
    energy_kcal: nullableNum,
    energy_kj: nullableNum,
    fat: nullableNum,
    saturated_fat: nullableNum,
    trans_fat: nullableNum,
    carbohydrates: nullableNum,
    sugar: nullableNum,
    fiber: nullableNum,
    protein: nullableNum,
    salt: nullableNum,
    sodium_mg: nullableNum,
};

export const ANALYSIS_SCHEMA = {
    type: "object",
    properties: {
        product: {
            type: "object",
            properties: {
                name: str,
                brand: str,
                category: { type: "string", enum: [...PRODUCT_CATEGORIES] },
                isFood: bool,
            },
            required: ["name", "brand", "category", "isFood"],
        },
        details: {
            type: "object",
            properties: {
                ingredients_full_text: str,
                ingredients_complete: bool,
                label_headings: { type: "array", items: str },
                ingredients: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            display_name: str,
                            technical_name: str,
                            origin: { type: "string", enum: [...ORIGINS] },
                            allergens: allergenArray,
                            tags: { type: "array", items: { type: "string", enum: [...INGREDIENT_TAGS] } },
                            percent: nullableNum,
                            parent_index: nullableInt,
                        },
                        required: ["display_name", "technical_name", "origin", "allergens", "tags", "percent", "parent_index"],
                    },
                },
                additives: {
                    type: "array",
                    items: {
                        type: "object",
                        properties: {
                            code: str,
                            name: str,
                            risk: { type: "string", enum: ["Hazardous", "Caution", "Safe"] },
                            description: str,
                        },
                        required: ["code", "name", "risk", "description"],
                    },
                },
                processing: {
                    type: "object",
                    properties: { classification: str, nova_group: { type: "integer" }, description: str },
                    required: ["classification", "nova_group", "description"],
                },
                allergen_statements: {
                    type: "object",
                    properties: {
                        contains: allergenArray,
                        may_contain: allergenArray,
                        raw: { type: "array", items: str },
                    },
                    required: ["contains", "may_contain", "raw"],
                },
            },
            required: ["ingredients_full_text", "ingredients_complete", "label_headings", "ingredients", "additives", "processing", "allergen_statements"],
        },
        nutrition_facts: {
            type: "object",
            properties: {
                table_visible: bool,
                basis: { type: "string", enum: ["per_100g", "per_100ml", "per_serving", "unknown"] },
                serving_size: nullableStr,
                serving_grams: nullableNum,
                ...NUTRIENTS,
            },
            required: ["table_visible", "basis", "serving_size", "serving_grams", ...Object.keys(NUTRIENTS)],
        },
        nutrition_estimate: {
            type: "object",
            properties: {
                energy_kcal: nullableNum,
                fat: nullableNum,
                saturated_fat: nullableNum,
                carbohydrates: nullableNum,
                sugar: nullableNum,
                fiber: nullableNum,
                protein: nullableNum,
                salt: nullableNum,
            },
            required: ["energy_kcal", "fat", "saturated_fat", "carbohydrates", "sugar", "fiber", "protein", "salt"],
        },
        fruit_veg_percent: nullableNum,
        composition: {
            type: "array",
            items: {
                type: "object",
                properties: {
                    display_name: str,
                    type: { type: "string", enum: LAYER_TYPES },
                    percent_min: num,
                    percent_max: num,
                    source: { type: "string", enum: ["label_percent", "nutrition", "openfoodfacts", "order_estimate"] },
                },
                required: ["display_name", "type", "percent_min", "percent_max", "source"],
            },
        },
    },
    required: ["product", "details", "nutrition_facts", "nutrition_estimate", "fruit_veg_percent", "composition"],
};
