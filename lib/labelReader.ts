// Fotoğraftan analiz iki adımdır (GEMINI-MODEL-SECIMI.md, Foods seçenek b; 2026-11-15 ölçümü):
//   1. AI_MODELS.labelReader (3.8 Flash) etiketteki içerik listesini madde madde okur.
//   2. Okunan liste AI_MODELS.analysis (3.5 Flash-Lite) ile metin olarak analiz edilir.
// Liste paragraf olarak birebir istenmez: popüler ürünlerde Google RECITATION filtresi cevabı kesiyor.
// Okuma yine kesilirse (RECITATION, ağ, bozuk JSON) çağıran taraf fotoğrafı tek adımda analiz modeline gönderir.

import { callGemini } from "./api";
import { endpointFor, extractText, jsonConfig } from "./aiModels";
import { emptyScanReason, type EmptyScanReason } from "./scanFailure";

const LABEL_PROMPT = `You read food package labels for an allergy and additive checker.
Read the product name and brand exactly as printed on the package into "product_name" and "brand" ("" if not visible).
Find the INGREDIENT LIST on the image. Return each ingredient as a separate item in "ingredients", in printed order, in the package language.
Keep sub-ingredients inside the item with parentheses, and keep percentages and E-numbers. Do not translate, summarize or skip any ingredient, including minor ones and additives.
List allergen warnings ("may contain", "içerebilir") as items in "allergen_notes".
Vitamin, mineral and herbal products in capsules, tablets, drops or powder are food packages too.
If the image is not a food package or the ingredient list is not legible, set "legible" to false and return empty arrays.
In "headings" copy every title-like line visible on the package exactly as printed, in the package language: the product name line, any line printed under or near the name, section titles, table titles and table column headers. Do not translate, summarize or add lines that are not printed.
If a nutrition table is visible, return every row with its unit as short "name: value unit" items in "nutrition" (e.g. "Carbohydrate: 63 g", "Salt: 0.1 g", "Energy: 1255 kJ / 300 kcal"); otherwise an empty array. Never write a value that is not printed.
In "nutrition_basis" write how the table is printed: per_100g, per_100ml, per_serving or unknown. If both 100 g and serving columns exist, return the 100 g column and per_100g. In "serving_size" write the printed serving text ("" if none).`;

const LABEL_SCHEMA = {
    type: "object",
    properties: {
        isFood: { type: "boolean" },
        legible: { type: "boolean" },
        product_name: { type: "string" },
        brand: { type: "string" },
        ingredients: { type: "array", items: { type: "string" } },
        allergen_notes: { type: "array", items: { type: "string" } },
        nutrition: { type: "array", items: { type: "string" } },
        nutrition_basis: { type: "string", enum: ["per_100g", "per_100ml", "per_serving", "unknown"] },
        serving_size: { type: "string" },
        headings: { type: "array", items: { type: "string" } },
    },
    required: ["isFood", "legible", "product_name", "brand", "ingredients", "allergen_notes", "nutrition", "nutrition_basis", "serving_size", "headings"],
};

export type LabelReadResult =
    | { status: "ok"; productName: string; brand: string; ingredients: string[]; allergenNotes: string[]; nutrition: string[]; nutritionBasis: string; servingSize: string; headings: string[] }
    // reason: görüntüde gıda yok ("not_food") ya da gıda var ama liste okunamadı ("unreadable").
    | { status: "notFood"; reason: EmptyScanReason }
    | { status: "failed"; reason: string };

export const readIngredientLabel = async (base64Image: string, mimeType = "image/jpeg"): Promise<LabelReadResult> => {
    try {
        const apiResult: any = await callGemini(endpointFor("labelReader"), {
            contents: [{
                role: "user",
                parts: [
                    { text: LABEL_PROMPT },
                    { inlineData: { mimeType, data: base64Image } },
                ],
            }],
            generationConfig: jsonConfig("low", LABEL_SCHEMA),
        }, "label");

        const text = extractText(apiResult);
        if (!text) {
            return { status: "failed", reason: apiResult?.candidates?.[0]?.finishReason || "empty" };
        }

        const data = JSON.parse(text);
        const ingredients: string[] = Array.isArray(data.ingredients)
            ? data.ingredients.map((s: unknown) => String(s).trim()).filter(Boolean)
            : [];

        const reason = emptyScanReason({ isFood: data.isFood, legible: data.legible, ingredientCount: ingredients.length });
        if (reason) return { status: "notFood", reason };

        return {
            status: "ok",
            productName: typeof data.product_name === "string" ? data.product_name.trim() : "",
            brand: typeof data.brand === "string" ? data.brand.trim() : "",
            ingredients,
            allergenNotes: Array.isArray(data.allergen_notes) ? data.allergen_notes.map(String) : [],
            nutrition: Array.isArray(data.nutrition) ? data.nutrition.map(String) : [],
            nutritionBasis: typeof data.nutrition_basis === "string" ? data.nutrition_basis : "unknown",
            servingSize: typeof data.serving_size === "string" ? data.serving_size.trim() : "",
            // Basılı başlık satırları: takviye tanıma bunlarda yasal adı arar (lib/engine/supplement.ts).
            headings: Array.isArray(data.headings) ? data.headings.map((h: unknown) => String(h).trim()).filter(Boolean).slice(0, 30) : [],
        };
    } catch (error: any) {
        return { status: "failed", reason: error?.message || "error" };
    }
};

/** Okunan etiketi analiz prompt'una eklenecek metne çevirir. */
export const labelToAnalysisInput = (label: Extract<LabelReadResult, { status: "ok" }>): string => {
    let text = "";
    if (label.productName || label.brand) {
        text += `Product as printed on the package: name "${label.productName}", brand "${label.brand}". Use the brand for product.brand. Use the name for product.name, translated to the OUTPUT LANGUAGE if it is printed in another language.\n\n`;
    }
    text += `Analyze this ingredient list (read item by item from the package photo):\n"${label.ingredients.join(", ")}"`;
    if (label.allergenNotes.length) text += `\nAllergen notes on the package: ${label.allergenNotes.join("; ")}`;
    if (label.nutrition.length) {
        // Taban etiketten okunduğu gibi aktarılır: "100 g başına" varsayımı yapılmaz.
        text += `\n\nNutrition table from the package (basis as printed: ${label.nutritionBasis}${label.servingSize ? `, serving: ${label.servingSize}` : ""}): ${label.nutrition.join("; ")}`;
    } else {
        text += `\n\nNo nutrition table was visible on the photo.`;
    }
    return text;
};
