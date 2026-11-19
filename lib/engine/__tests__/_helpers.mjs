// Testlerde gerçek çeviri dosyasıyla çalışan t() ve sabit veri üreticileri.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const loadLocale = (lang) => JSON.parse(readFileSync(join(here, "../../../locales", `${lang}.json`), "utf8"));

export function makeT(lang = "tr") {
    const dict = loadLocale(lang);
    return (key, options = {}) => {
        const val = key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), dict);
        if (typeof val !== "string") return `[missing:${key}]`;
        return val.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (options[k] !== undefined ? String(options[k]) : `{{${k}}}`));
    };
}

/** Yapay zeka analiz çıktısı (yeni şema) üretici. */
export function aiResult({
    name = "Test",
    category = "general",
    ingredients = [],
    complete = true,
    table = null,          // { basis, energy_kcal, fat, saturated_fat, carbohydrates, sugar, fiber, protein, salt, serving_grams }
    estimate = null,
    statements = { contains: [], may_contain: [], raw: [] },
    additives = [],
    nova = null,
    fullText,
    fruitVeg = null,
} = {}) {
    return {
        product: { name, brand: "Marka", category, isFood: true },
        details: {
            ingredients_full_text: fullText ?? ingredients.map((i) => i.display_name).join(", "),
            ingredients_complete: complete,
            ingredients,
            additives,
            processing: { classification: "", nova_group: nova, description: "" },
            allergen_statements: statements,
        },
        nutrition_facts: table ? { table_visible: true, serving_size: null, ...table } : { table_visible: false, basis: "unknown" },
        nutrition_estimate: estimate,
        fruit_veg_percent: fruitVeg,
        composition: [],
    };
}

export const ing = (display_name, technical_name, origin = "plant", { allergens = [], tags = [], parent_index = null, percent = null } = {}) =>
    ({ display_name, technical_name, origin, allergens, tags, parent_index, percent });
