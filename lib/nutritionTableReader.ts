// Sonuç ekranında sonradan eklenen besin tablosu fotoğrafını okur. Yalnız tabloyu okur, yorum yapmaz.
// Çıktı analiz şemasındaki `nutrition_facts` ile aynı biçimdedir ve lib/engine `applyNutritionTable` ile sonuca işlenir.
// Ek olarak karedeki başlık satırlarını ve "tablo var ama besin tablosu değil" bilgisini döner (2026-12-09):
// takviyenin etken madde tablosu çekildiğinde "okunamadı" denmez, başlıklar takviye tanımaya gider.
import * as ImageManipulator from "expo-image-manipulator";
import { callGemini } from "./api";
import { endpointFor, extractText, jsonConfig } from "./aiModels";
import { ANALYSIS_SCHEMA } from "./analysisSchema";

const MAX_EDGE = 1600;

const TABLE_PROMPT = `You read the NUTRITION TABLE printed on a food package photo. Read only; never guess or calculate.
- "table_visible": true only if a nutrition table is visible and legible in the photo.
- "basis": how the returned values are printed: per_100g, per_100ml, per_serving or unknown.
  If the table has both a 100 g / 100 ml column and a serving column, return the 100 g / 100 ml column.
- "serving_size": the printed serving text, or null. "serving_grams": the serving size as a number in g or ml, or null.
- Values in grams (energy in kcal and kJ): energy_kcal, energy_kj, fat, saturated_fat, trans_fat, carbohydrates, sugar, fiber,
  protein, salt. Fill "sodium_mg" only if the label prints sodium.
- Any value that is not printed is null. Never write 0 for a missing value. A decimal comma is a decimal ("12,5" = 12.5).
- "other_table": true when a table is legible in the photo but it is NOT a nutrition declaration: it has no energy, fat,
  carbohydrate or protein rows (for example the active-ingredient table of a food supplement that lists vitamins, minerals
  or plant extracts per dose). In that case "table_visible" is false and every value is null. Otherwise false.
- "headings": every title-like line visible in the photo exactly as printed, in the package language: table titles, column
  headers and lines printed directly above or under the table. Do not translate, summarize or add lines that are not printed.`;

// Analiz şemasındaki `nutrition_facts` alanlarına yalnız bu okuyucunun kullandığı iki alan eklenir.
// Ortak şema değişmez: ana analiz isteği bu alanları görmez.
const BASE = ANALYSIS_SCHEMA.properties.nutrition_facts;
const TABLE_SCHEMA = {
    ...BASE,
    properties: { ...BASE.properties, other_table: { type: "boolean" }, headings: { type: "array", items: { type: "string" } } },
    required: [...BASE.required, "other_table", "headings"],
};

/** Fotoğrafı en uzun kenarı 1600 px olacak şekilde küçültür ve base64 döndürür. */
async function toBase64(uri: string, width?: number, height?: number): Promise<string | null> {
    const actions: ImageManipulator.Action[] = [];
    const w = width ?? 0, h = height ?? 0;
    if (Math.max(w, h) > MAX_EDGE) actions.push(w >= h ? { resize: { width: MAX_EDGE } } : { resize: { height: MAX_EDGE } });
    const out = await ImageManipulator.manipulateAsync(uri, actions, {
        compress: 0.75,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
    });
    return out.base64 ?? null;
}

/** Okunacak tablo fotoğrafı: galeriden seçilen dosya ya da kameranın çerçeveye kırpıp hazırladığı kare. */
export type TablePhoto = { uri: string; width?: number; height?: number } | { base64: string };

/** Tablo fotoğrafını okur. Dönüş: `nutrition_facts` biçiminde nesne (+ `other_table`, `headings`); okunamazsa null. Ağ hatasında fırlatır. */
export async function readNutritionTable(photo: TablePhoto): Promise<any | null> {
    const base64 = "base64" in photo ? photo.base64 : await toBase64(photo.uri, photo.width, photo.height);
    if (!base64) return null;
    const apiResult: any = await callGemini(endpointFor("labelReader"), {
        contents: [{
            role: "user",
            parts: [{ text: TABLE_PROMPT }, { inlineData: { mimeType: "image/jpeg", data: base64 } }],
        }],
        generationConfig: jsonConfig("low", TABLE_SCHEMA),
    }, "nutrition");
    const text = extractText(apiResult);
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}
