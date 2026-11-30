// Paylaşılan sonucun verisi. SAF fonksiyonlar: React, Firebase ve ağ yok (node testinde çalışır).
// Paylaşım herkese açık bir bağlantıdır, bu yüzden veri BEYAZ LİSTE ile kurulur: yalnız ürünün kendisi gider.
// Giden: ürün adı ve markası, içindekiler, katkılar, bileşim, doğrulanmış bulgular (facts), ürün puanı özeti.
// GİTMEZ: aile üyeleri, profil, kişisel uyum kararı ve gerekçesi, fotoğraf (dosya yolu hesap kimliğini taşır),
// tarama kimliği. `data` hiçbir zaman olduğu gibi kopyalanmaz: eski alanlar (scores, keto_analysis) kullanıcının
// uyum kararını ve diyet gerekçesini taşır.
import type { ProductFacts, ProductScore } from "./engine/types";

export const SHARE_HOST = "purescan-foods.web.app";
export const SHARE_ORIGIN = `https://${SHARE_HOST}`;
/** Paylaşım kodu: 8 karakter, karıştırılabilen harfler (i, l, o, 0, 1) yok. */
export const SHARE_CODE_RE = /^[a-hj-km-np-z2-9]{8}$/;

export interface ShareSummary {
    /** Ürün puanı; bilinmiyorsa null. */
    score: number | null;
    kind: "food" | "supplement";
    confidence: string;
    nutrition: number | null;
    ingredient: number | null;
    grade: string | null;
    nova: number | null;
    cons: string[];
    pros: string[];
}

export interface ShareData {
    product: Record<string, unknown>;
    details: Record<string, unknown>;
    composition: unknown[];
    facts: ProductFacts;
    engineVersion: number;
    override?: { supplement: boolean };
}

export interface SharePayload {
    v: 1;
    lang: "tr" | "en" | "es";
    name: string;
    brand: string;
    summary: ShareSummary;
    data: ShareData;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

function pick(src: any, keys: string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (!src || typeof src !== "object") return out;
    for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
    return out;
}

const PRODUCT_KEYS = ["name", "brand", "category", "isFood", "nutriscore_grade", "nutriscore_score"];
const INGREDIENT_KEYS = ["display_name", "name", "technical_name", "origin", "allergens", "tags", "percent", "parent_index"];
const ADDITIVE_KEYS = ["code", "name", "risk", "description", "function", "category"];
const DETAIL_KEYS = ["ingredients_full_text", "ingredients_complete", "ingredients_source", "processing", "allergen_statements"];

export interface ShareInput {
    data: any;
    facts: ProductFacts;
    product: ProductScore;
    highlights: { pros: string[]; cons: string[] };
    lang: string;
    name: string;
    brand: string;
}

/** Sonuç ekranındaki veriden herkese açık paylaşım verisini kurar. */
export function buildSharePayload(x: ShareInput): SharePayload {
    const lang = x.lang?.startsWith("tr") ? "tr" : x.lang?.startsWith("es") ? "es" : "en";
    const details: Record<string, unknown> = pick(x.data?.details, DETAIL_KEYS);
    details.ingredients = list(x.data?.details?.ingredients).map((i) => pick(i, INGREDIENT_KEYS));
    details.additives = list(x.data?.details?.additives).map((a) => pick(a, ADDITIVE_KEYS));

    const data: ShareData = {
        product: pick(x.data?.product, PRODUCT_KEYS),
        details,
        composition: list(x.data?.composition),
        facts: x.facts,
        engineVersion: typeof x.data?.engineVersion === "number" ? x.data.engineVersion : x.facts.v,
    };
    const ov = x.data?.override?.supplement;
    if (ov === true || ov === false) data.override = { supplement: ov };

    const p = x.product;
    return {
        v: 1,
        lang,
        name: str(x.name, 160),
        brand: str(x.brand, 120),
        summary: {
            score: p.score,
            kind: p.kind === "supplement" ? "supplement" : "food",
            confidence: p.confidence,
            nutrition: p.parts?.nutrition ?? null,
            ingredient: p.parts?.ingredient ?? null,
            grade: p.nutriscore?.grade ?? null,
            nova: p.nova ?? null,
            cons: list(x.highlights?.cons).slice(0, 6).map((s) => str(s, 240)),
            pros: list(x.highlights?.pros).slice(0, 6).map((s) => str(s, 240)),
        },
        data,
    };
}

/** Bağlantıdaki son parçadan paylaşım kodunu çıkarır: "hurmali-cikolata-k7qm2xpa" -> "k7qm2xpa". */
export function shareCodeFrom(param: unknown): string | null {
    const raw = String(Array.isArray(param) ? param[0] : param ?? "").trim().toLowerCase();
    const code = raw.split("-").pop() || "";
    return SHARE_CODE_RE.test(code) ? code : null;
}

/** Sunucudan gelen paylaşım verisini sonuç ekranına vermeden önce denetler. Uygun değilse null. */
export function parseShareData(json: any): ShareData | null {
    const d = json?.data;
    if (!d || typeof d !== "object") return null;
    const f = d.facts;
    if (!f || typeof f !== "object" || typeof f.v !== "number" || f.v < 4 || !Array.isArray(f.ingredients)) return null;
    if (!f.nutrition || typeof f.nutrition !== "object" || !f.nutrition.per100) return null;
    if (!d.product || typeof d.product !== "object") return null;
    if (!d.details || typeof d.details !== "object" || !Array.isArray(d.details.ingredients)) return null;
    return {
        product: d.product,
        details: { ...d.details, additives: list(d.details.additives) },
        composition: list(d.composition),
        facts: f,
        engineVersion: typeof d.engineVersion === "number" ? d.engineVersion : f.v,
        ...(d.override && typeof d.override.supplement === "boolean" ? { override: { supplement: d.override.supplement } } : {}),
    };
}
