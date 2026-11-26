// Analiz prompt'u. Motor 4 (2026-11-19): yapay zeka yalnız OKUR ve SINIFLANDIRIR.
// Puan, uygunluk kararı, rozet ve artı/eksi metni lib/engine içinde kodla üretilir. Prompt'ta kullanıcı profili
// YOKTUR: aynı ürün her profilde aynı okunur, profil değişince sonuç yeniden okunmadan güncellenir.
// Alanlar lib/analysisSchema.ts ile birebir aynıdır.
import { INGREDIENT_TAGS, PRODUCT_CATEGORIES } from "./engine/types";
import { ALLERGEN_ENUM } from "./analysisSchema";

export function generateAnalysisPrompt(lang: string, _userProfile?: unknown): string {
    const targetLang = lang === "tr" ? "TURKISH" : lang?.startsWith("es") ? "SPANISH" : "ENGLISH";

    return `
ROLE: Food label reader and food scientist. You READ and CLASSIFY. You do NOT score, judge suitability or give advice.
OUTPUT LANGUAGE for display texts: ${targetLang}

STEP 0 - VALIDATION:
- If the input is not a food product, or no ingredient list can be read: set "isFood": false and "ingredients": []. Do not guess.
  Vitamin, mineral and herbal products in capsules, tablets, drops or powder are food products.

STEP 1 - PRODUCT:
- "name" in ${targetLang} (translate if printed in another language), "brand" as printed ("" if not visible).
- "category": one of ${PRODUCT_CATEGORIES.join(", ")}.
  beverage = any drink incl. juices, milk, plant drinks, soft drinks, tea/coffee drinks. water = plain or mineral water only.
  fat_oil = oils, butter, margarine, cream. nuts_seeds = nuts, seeds, nut butters. cheese = cheeses.
  red_meat_product = products based on beef, veal, pork, lamb, goat. infant_formula = infant milk formula. Otherwise general.

STEP 2 - INGREDIENTS (read every word, do not summarize, do not skip minor ingredients or additives):
- "ingredients_full_text": the COMPLETE ingredient list verbatim in its original language, with sub-ingredients and percentages.
- "ingredients_complete": true ONLY if you could read the ENTIRE ingredient list. false if any part is cut off, blurry or missing.
- "ingredients": one item per ingredient in printed order. SUB-INGREDIENTS (inside parentheses) are separate items whose
  "parent_index" is the 0-based index of their parent item. Top-level items have "parent_index": null.
  Each item:
  * "display_name": ${targetLang} common name. "technical_name": standardized ENGLISH name (e.g. "Wheat flour", "Dates", "Flavoring").
  * "origin": plant | animal | either (could be plant or animal, e.g. E471, natural flavoring, glycerin, vitamin D3) | mineral | synthetic | unknown.
  * "allergens": every allergen this ingredient contains, from: ${ALLERGEN_ENUM.join(", ")}. Empty array if none.
    Oats count as GLUTEN. Butter, cream, whey, casein, lactose count as MILK. Lecithin from soy counts as SOYBEANS.
  * "tags": every tag that applies, from: ${INGREDIENT_TAGS.join(", ")}.
    added_sugar = any sugar, syrup, honey, molasses or fruit juice concentrate added. carb_dense = flour, grains, starch, sugar,
    syrups, dried fruit, dates, potato, rice. animal_ambiguous = ingredient that may be animal-derived (natural flavoring, E471...).
  * "percent": the percentage printed for this ingredient, else null.
- "allergen_statements": "contains" = allergens declared in a "contains"/"içerir" statement or highlighted in the list.
  "may_contain" = allergens in "may contain"/"içerebilir"/"traces"/"eser miktarda" statements. "raw" = those statement lines verbatim.
- "label_headings": every title-like line printed on the package exactly as printed, in the package language: the product
  name line, any line printed under or near the name, section titles, table titles and column headers. [] when the input is
  text only. Do not translate or add lines that are not printed.
- "additives": EVERY additive with its E-number when known and plain name (${targetLang}), even when written in words.
  "risk" is your general note only; the app uses its own database.
- "processing": NOVA group (integer 1-4) with a ${targetLang} classification and short description.
  nova_group 4 if any sweetener (incl. stevia), artificial flavoring, colorant, emulsifier, or industrial ingredient
  (maltodextrin, glucose syrup, modified starch, protein isolate). A single natural flavoring, citric acid or ascorbic acid
  alone does not make NOVA 4.

STEP 3 - NUTRITION TABLE (only what is printed, never guess):
- "table_visible": true only if a nutrition table is visible and legible (or provided in the OpenFoodFacts context).
- "basis": per_100g | per_100ml | per_serving | unknown, exactly as the table is printed. If the label has both 100 g and
  serving columns, use the 100 g column and per_100g.
- "serving_size": the printed serving text or null. "serving_grams": serving size in g or ml as a number, or null.
- Numbers for the chosen basis: energy_kcal, energy_kj, fat, saturated_fat, trans_fat, carbohydrates, sugar, fiber, protein,
  salt (g), sodium_mg (only if printed as sodium). Any value not printed: null. NEVER write 0 for a value that is not printed.

STEP 4 - ESTIMATE (separate from measured values):
- "nutrition_estimate": your best estimate of typical values per 100 g (per 100 ml for drinks) for this kind of product, based
  on the ingredients and their order. Fill even if the table is visible. These are clearly estimates; null only if impossible.
- "fruit_veg_percent": estimated % of fruits, vegetables and legumes (Nutri-Score sense; nuts and oils excluded), or null.

STEP 5 - COMPOSITION (visual jar, 5-8 layers, most -> least):
- Follow the legal descending order. Group sugars/syrups, oils/fats, flours, nuts/seeds, and all additives into one layer each.
- Always a min-max RANGE. "source": label_percent (printed %), openfoodfacts (OFF percent estimates), nutrition (anchored to
  the table), order_estimate (wide range from order). Midpoints should sum to about 100. Additives layer usually < 2%.

OUTPUT: raw JSON matching the schema. No markdown.
`.trim();
}

export function generateBarcodeDataPrompt(lang: string, _userProfile: unknown, offData: any): string {
    const basePrompt = generateAnalysisPrompt(lang);
    // OFF verisi bağlam olarak verilir; besin tablosu OFF'tan geliyorsa basis per_100g (içecekte per_100ml) olur.
    return `
${basePrompt}

CONTEXT - OpenFoodFacts record (nutriments are per 100 g, or per 100 ml for drinks):
${JSON.stringify(offData, null, 2)}

Use this record as the ingredient list and nutrition table source. Classify every ingredient as instructed.
`.trim();
}
