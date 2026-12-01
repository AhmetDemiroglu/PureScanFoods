// Paylaşılan ürün sonucu: veri denetimi, bağlantı kodu ve herkese açık web sayfası. SAF fonksiyonlar (Firebase yok).
// Sayfaya yazılan her metin kullanıcıdan ya da etiket okumadan gelir; hepsi esc() ile kaçışlanır.
import { randomInt } from "node:crypto";

export const SHARE_ORIGIN = "https://purescan-foods.web.app";
export const SHARE_MAX_BYTES = 300_000;
export const SHARE_DAILY_LIMIT = 40;
const APP_STORE_URL = "https://apps.apple.com/app/id6778348937";
const APP_STORE_ID = "6778348937";
const PLAY_URL = "https://play.google.com/store/apps/details?id=com.purescan.foods";
const APP_SCHEME = "purescanfoods";

/** Karıştırılabilen harfler (i, l, o, 0, 1) yok. */
const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const SHARE_CODE_RE = /^[a-hj-km-np-z2-9]{8}$/;

export type ShareLang = "tr" | "en" | "es";

export interface ShareSummary {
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

export interface ShareDoc {
    lang: ShareLang;
    name: string;
    brand: string;
    slug: string;
    summary: ShareSummary;
    /** İçindekiler adları (sayfada gösterilir). */
    ingredients: string[];
    /** Uygulamanın açtığı tam veri (JSON metni). */
    dataJson: string;
}

export function newShareCode(): string {
    let out = "";
    for (let i = 0; i < 8; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    return out;
}

/** Bağlantının okunur kısmı: "Hurmalı Çikolata %70" -> "hurmali-cikolata-70". */
export function slugify(name: string): string {
    const folded = String(name || "")
        .toLowerCase()
        .replace(/ı/g, "i")
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    if (!folded) return "urun";
    if (folded.length <= 40) return folded;
    const cut = folded.slice(0, 40);
    const at = cut.lastIndexOf("-");
    return (at >= 12 ? cut.slice(0, at) : cut).replace(/-+$/g, "");
}

/** "hurmali-cikolata-k7qm2xpa" ya da "k7qm2xpa" -> kod. */
export function codeFromSegment(segment: string): string | null {
    const code = String(segment || "").toLowerCase().split("-").pop() || "";
    return SHARE_CODE_RE.test(code) ? code : null;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const score = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null;
const lines = (v: unknown): string[] =>
    (Array.isArray(v) ? v : []).map((s) => text(s, 240)).filter(Boolean).slice(0, 6);

export type ShareCheck = { ok: true; doc: ShareDoc } | { ok: false; reason: "too_large" | "invalid" };

/** İstemciden gelen paylaşım verisini denetler ve saklanacak belgeyi kurar. Tanımadığı alanı saklamaz. */
export function checkSharePayload(payload: any): ShareCheck {
    if (!payload || typeof payload !== "object" || payload.v !== 1) return { ok: false, reason: "invalid" };
    const data = payload.data;
    if (!data || typeof data !== "object") return { ok: false, reason: "invalid" };
    const facts = data.facts;
    if (!facts || typeof facts !== "object" || typeof facts.v !== "number" || !Array.isArray(facts.ingredients)) {
        return { ok: false, reason: "invalid" };
    }
    if (facts.ingredients.length > 400) return { ok: false, reason: "invalid" };
    if (!data.details || typeof data.details !== "object" || !Array.isArray(data.details.ingredients)) {
        return { ok: false, reason: "invalid" };
    }
    // Yalnız bilinen üst düzey alanlar saklanır: kişisel karar taşıyan eski alanlar (scores, keto_analysis) gelse de düşer.
    const clean: Record<string, unknown> = {
        product: data.product && typeof data.product === "object" ? data.product : {},
        details: data.details,
        composition: Array.isArray(data.composition) ? data.composition.slice(0, 20) : [],
        facts,
        engineVersion: typeof data.engineVersion === "number" ? data.engineVersion : facts.v,
    };
    if (data.override && typeof data.override.supplement === "boolean") clean.override = { supplement: data.override.supplement };
    const dataJson = JSON.stringify(clean);
    if (dataJson.length > SHARE_MAX_BYTES) return { ok: false, reason: "too_large" };

    const name = text(payload.name, 160) || text(facts.name, 160);
    const s = payload.summary || {};
    const lang: ShareLang = payload.lang === "tr" || payload.lang === "es" ? payload.lang : "en";
    const ingredients = (facts.ingredients as any[])
        .filter((i) => i && i.parent == null)
        .map((i) => text(i.name, 80))
        .filter(Boolean)
        .slice(0, 40);
    return {
        ok: true,
        doc: {
            lang,
            name,
            brand: text(payload.brand, 120),
            slug: slugify(name),
            summary: {
                score: s.kind === "supplement" ? null : score(s.score),
                kind: s.kind === "supplement" ? "supplement" : "food",
                confidence: text(s.confidence, 20),
                nutrition: score(s.nutrition),
                ingredient: score(s.ingredient),
                grade: /^[A-E]$/.test(String(s.grade || "")) ? String(s.grade) : null,
                nova: [1, 2, 3, 4].includes(s.nova) ? s.nova : null,
                cons: lines(s.cons),
                pros: lines(s.pros),
            },
            ingredients,
            dataJson,
        },
    };
}

export const shareUrl = (slug: string, code: string): string => `${SHARE_ORIGIN}/s/${slug}-${code}`;

/* ───────────── Web sayfası ───────────── */

export function esc(v: unknown): string {
    return String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export type Level = "hazardous" | "poor" | "average" | "good" | "excellent" | "unknown";
export const levelOf = (s: number | null): Level =>
    s == null ? "unknown" : s >= 80 ? "excellent" : s >= 60 ? "good" : s >= 40 ? "average" : s >= 20 ? "poor" : "hazardous";
export const COLOR: Record<Level, string> = {
    excellent: "#10B981", good: "#65A30D", average: "#F59E0B", poor: "#EA580C", hazardous: "#EF4444", unknown: "#94A3B8",
};

export const T: Record<ShareLang, Record<string, string>> = {
    tr: {
        score: "Ürün puanı", nutrition: "Beslenme", ingredient: "İçerik", estimated: "tahmini", unknown: "bilinmiyor",
        supplement: "Takviye", supplement_note: "Takviye edici gıdalar puanlanmaz.",
        hazardous: "Çok zayıf", poor: "Zayıf", average: "Orta", good: "İyi", excellent: "Çok iyi",
        cons: "Dikkat edilecekler", pros: "Artılar", ingredients: "İçindekiler",
        open: "Uygulamada aç", ios: "App Store'dan indir", android: "Google Play'den indir",
        lead: "Bu ürün PureScan Foods ile tarandı ve seninle paylaşıldı.",
        cta: "İçindekilerin ayrıntısı, katkılar ve kendi ailene göre uyum uygulamada.",
        note: "Bu sayfa bir kullanıcının paylaştığı ürün analizidir. Sağlık tavsiyesi değildir.",
        desc: "Ürün puanı {score}/100 ({level}). İçindekiler ve puanın dökümü PureScan Foods'ta.",
        desc_plain: "İçindekiler ve ürün analizi PureScan Foods'ta.",
        missing_title: "Bu paylaşım bulunamadı", missing_body: "Bağlantı hatalı ya da kaldırılmış olabilir.",
        home: "PureScan Foods'u incele",
        card_tag: "Etiketi tara, içindekileri ve ürün puanını gör",
        promo_title: "Kampanya kodun hazır",
        promo_lead: "Kodu kopyala ve PureScan Foods'ta kullan.",
        promo_steps: "Uygulama yüklüyse Uygulamada aç düğmesi kodu otomatik getirir. Yeni indiriyorsan uygulamayı aç, Ayarlar bölümündeki Kampanya kodum var alanına kodu yapıştır.",
        promo_missing: "Bu kampanya şu anda aktif değil.",
    },
    en: {
        score: "Product score", nutrition: "Nutrition", ingredient: "Ingredients", estimated: "estimated", unknown: "unknown",
        supplement: "Supplement", supplement_note: "Food supplements are not scored.",
        hazardous: "Very poor", poor: "Poor", average: "Average", good: "Good", excellent: "Excellent",
        cons: "Watch out for", pros: "Positives", ingredients: "Ingredients",
        open: "Open in the app", ios: "Download on the App Store", android: "Get it on Google Play",
        lead: "This product was scanned with PureScan Foods and shared with you.",
        cta: "Ingredient details, additives and compatibility for your own family are in the app.",
        note: "This page is a product analysis shared by a user. It is not health advice.",
        desc: "Product score {score}/100 ({level}). Ingredients and the score breakdown are on PureScan Foods.",
        desc_plain: "Ingredients and product analysis on PureScan Foods.",
        missing_title: "This share was not found", missing_body: "The link may be wrong or may have been removed.",
        home: "See PureScan Foods",
        card_tag: "Scan the label, see the ingredients and the score",
        promo_title: "Your campaign code is ready",
        promo_lead: "Copy the code and redeem it in PureScan Foods.",
        promo_steps: "If the app is installed, Open in the app brings the code automatically. If you are installing now, open the app and paste the code into I have a campaign code under Settings.",
        promo_missing: "This campaign is not active right now.",
    },
    es: {
        score: "Puntuación", nutrition: "Nutrición", ingredient: "Ingredientes", estimated: "estimado", unknown: "desconocido",
        supplement: "Suplemento", supplement_note: "Los complementos alimenticios no se puntúan.",
        hazardous: "Muy bajo", poor: "Bajo", average: "Medio", good: "Bueno", excellent: "Excelente",
        cons: "A tener en cuenta", pros: "Puntos a favor", ingredients: "Ingredientes",
        open: "Abrir en la app", ios: "Descargar en App Store", android: "Descargar en Google Play",
        lead: "Este producto se escaneó con PureScan Foods y se compartió contigo.",
        cta: "El detalle de ingredientes, los aditivos y la compatibilidad con tu familia están en la app.",
        note: "Esta página es un análisis de producto compartido por un usuario. No es un consejo de salud.",
        desc: "Puntuación {score}/100 ({level}). Ingredientes y desglose de la puntuación en PureScan Foods.",
        desc_plain: "Ingredientes y análisis del producto en PureScan Foods.",
        missing_title: "No se encontró este contenido", missing_body: "El enlace puede ser incorrecto o haberse eliminado.",
        home: "Ver PureScan Foods",
        card_tag: "Escanea la etiqueta, mira ingredientes y puntuación",
        promo_title: "Tu código de campaña está listo",
        promo_lead: "Copia el código y canjéalo en PureScan Foods.",
        promo_steps: "Si la app está instalada, Abrir en la app trae el código automáticamente. Si la estás instalando ahora, abre la app y pega el código en Tengo un código de campaña dentro de Ajustes.",
        promo_missing: "Esta campaña no está activa en este momento.",
    },
};

const STYLE = `
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#FFFAF5;color:#2A1F18;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;line-height:1.45}
.wrap{max-width:520px;margin:0 auto;padding:20px 18px 40px}
.top{display:flex;align-items:center;gap:10px;margin-bottom:18px;text-decoration:none;color:inherit}
.top img{width:36px;height:36px;border-radius:9px}
.top b{font-family:Georgia,"Times New Roman",serif;font-size:19px;font-weight:700}
.card{background:#fff;border:1px solid rgba(42,31,24,.07);border-radius:24px;padding:22px 18px;box-shadow:0 8px 28px rgba(42,31,24,.06)}
.brand{font-size:11px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#8A8178;margin:0}
h1{font-family:Georgia,"Times New Roman",serif;font-size:25px;line-height:1.2;margin:4px 0 0;overflow-wrap:anywhere}
.lead{font-size:13px;color:#8A8178;margin:8px 0 0}
.dial{display:block;margin:14px auto 0;width:220px;max-width:100%;height:auto}
.cap{font-size:10px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#8A8178;text-align:center;margin:-4px 0 0}
.parts{display:flex;gap:10px;margin-top:16px}
.part{flex:1;min-width:0;background:#FBF7F2;border:1px solid rgba(42,31,24,.05);border-radius:16px;padding:10px 12px}
.part .row{display:flex;align-items:flex-end;justify-content:space-between;gap:8px}
.part .lb{font-size:10px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#8A8178;padding-bottom:3px}
.part .val{font-family:Georgia,"Times New Roman",serif;font-size:22px;font-weight:700;line-height:26px}
.bar{height:6px;border-radius:3px;background:rgba(42,31,24,.07);margin-top:6px;overflow:hidden}
.bar i{display:block;height:6px;border-radius:3px}
.part .sub{font-size:11px;font-weight:600;color:#8A8178;margin-top:6px}
h2{font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8A8178;margin:22px 0 8px}
ul{margin:0;padding:0;list-style:none}
li{position:relative;padding:5px 0 5px 18px;font-size:14px;overflow-wrap:anywhere}
li:before{content:"";position:absolute;left:2px;top:12px;width:7px;height:7px;border-radius:50%}
.cons li:before{background:#EA580C}
.pros li:before{background:#10B981}
.ing{font-size:14px;color:#4A3F37;margin:0;overflow-wrap:anywhere}
.note{font-size:13px;color:#4A3F37;margin:16px 0 0;text-align:center}
.btns{display:flex;flex-direction:column;gap:10px;margin-top:20px}
.btn{display:block;text-align:center;text-decoration:none;font-weight:700;font-size:15px;border-radius:16px;padding:14px 16px}
.primary{background:#E8580B;color:#fff}
.ghost{background:#fff;color:#2A1F18;border:1px solid rgba(42,31,24,.14)}
.fine{font-size:12px;color:#8A8178;text-align:center;margin:22px 6px 0}
`;

export const DIAL_W = 204;
export const DIAL_H = 196;

/**
 * Puan kadranının çizimi (sarmalayıcı <svg> olmadan): uygulamadaki ile aynı geometri (250 derece yay, beş renkli dilim).
 * Web sayfası tarayıcının yazı tiplerini, paylaşım kartı (shareCard.ts) sunucuya gömülü yazı tiplerini verir.
 */
export function dialMarkup(s: number | null, centerLabel: string, levelLabel: string, font: { serif: string; serifWeight: number; sans?: string }): string {
    const size = DIAL_W, sw = 15, arc = 250;
    const r = (size - sw - 10) / 2, C = 2 * Math.PI * r, c = size / 2;
    const arcLen = (arc / 360) * C, rot = 90 + (360 - arc) / 2;
    const capA = ((sw / 2) / C) * 360, fr = rot + capA, full = arcLen - sw, sweep = arc - 2 * capA;
    const segLen = arcLen / 5, segDash = segLen - sw - 4, segA = arc / 5, segOff = ((sw / 2 + 2) / C) * 360;
    const color = COLOR[levelOf(s)];
    const n = (v: number) => v.toFixed(2);
    const serif = `font-family="${font.serif}" font-weight="${font.serifWeight}"`;
    const sans = font.sans ? ` font-family="${font.sans}"` : "";
    let out = "";
    [10, 30, 50, 70, 90].forEach((mid, i) => {
        const col = s == null ? "#2A1F18" : COLOR[levelOf(mid)];
        out += `<circle cx="${c}" cy="${c}" r="${n(r)}" fill="none" stroke="${col}" stroke-opacity="${s == null ? 0.08 : 0.2}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${n(segDash)} ${n(C)}" transform="rotate(${n(rot + i * segA + segOff)} ${c} ${c})"/>`;
    });
    if (s != null) {
        const fill = (s / 100) * full;
        out += `<circle cx="${c}" cy="${c}" r="${n(r)}" fill="none" stroke="${color}" stroke-opacity="0.18" stroke-width="${sw + 10}" stroke-linecap="round" stroke-dasharray="${n(fill)} ${n(C - fill)}" transform="rotate(${n(fr)} ${c} ${c})"/>`;
        out += `<circle cx="${c}" cy="${c}" r="${n(r)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${n(fill)} ${n(C - fill)}" transform="rotate(${n(fr)} ${c} ${c})"/>`;
        const ka = ((fr + (s / 100) * sweep) * Math.PI) / 180;
        out += `<circle cx="${n(c + r * Math.cos(ka))}" cy="${n(c + r * Math.sin(ka))}" r="10.5" fill="#fff" stroke="${color}" stroke-width="4"/>`;
        out += `<text x="${c}" y="94" text-anchor="middle" ${serif} font-size="62" fill="${color}">${s}</text>`;
        out += `<text x="${c}" y="122" text-anchor="middle"${sans} font-size="12" font-weight="600" fill="#A39A90">/100</text>`;
        out += `<rect x="${c - 44}" y="132" width="88" height="24" rx="12" fill="${color}" fill-opacity="0.13"/>`;
        out += `<text x="${c}" y="148.5" text-anchor="middle"${sans} font-size="12" font-weight="800" fill="${color}">${esc(levelLabel)}</text>`;
    } else {
        out += `<text x="${c}" y="112" text-anchor="middle" ${serif} font-size="30" fill="#6B5F55">${esc(centerLabel)}</text>`;
    }
    return out;
}

function dialSvg(s: number | null, centerLabel: string, levelLabel: string): string {
    return `<svg class="dial" viewBox="0 0 ${DIAL_W} ${DIAL_H}" role="img" aria-label="${esc(centerLabel)}">`
        + dialMarkup(s, centerLabel, levelLabel, { serif: "Georgia,'Times New Roman',serif", serifWeight: 700 })
        + "</svg>";
}

/** Bağlantı önizlemesinde (WhatsApp, X, iMessage) görünen kartın adresi. `v` kart tasarımı değişince artırılır. */
export const CARD_VERSION = 1;
export const shareCardUrl = (code: string): string => `${SHARE_ORIGIN}/og/${code}.png?v=${CARD_VERSION}`;

function head(lang: ShareLang, title: string, desc: string, url: string | null, appArgument: string | null, card?: { url: string; alt: string }): string {
    const image = card?.url ?? `${SHARE_ORIGIN}/og.png`;
    return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PureScan Foods">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:locale" content="${lang === "tr" ? "tr_TR" : lang === "es" ? "es_ES" : "en_US"}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
${card ? `<meta property="og:image:alt" content="${esc(card.alt)}">` : ""}
${url ? `<meta property="og:url" content="${esc(url)}">\n<link rel="canonical" href="${esc(url)}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="apple-itunes-app" content="app-id=${APP_STORE_ID}${appArgument ? `, app-argument=${esc(appArgument)}` : ""}">
<meta name="theme-color" content="#FFFAF5">
<link rel="icon" href="/icon.png">
<style>${STYLE}</style>
</head>`;
}

const topBar = `<a class="top" href="/"><img src="/icon.png" alt="" width="36" height="36"><b>PureScan Foods</b></a>`;

function part(label: string, value: number | null, sub: string): string {
    const color = COLOR[levelOf(value)];
    return `<div class="part"><div class="row"><span class="lb">${esc(label)}</span><span class="val" style="color:${color}">${value == null ? "?" : value}</span></div>`
        + `<div class="bar"><i style="width:${value ?? 0}%;background:${color}"></i></div><div class="sub">${esc(sub)}</div></div>`;
}

/** Paylaşılan sonucun herkese açık sayfası. */
export function renderSharePage(doc: ShareDoc, code: string): string {
    const t = T[doc.lang] || T.en;
    const s = doc.summary;
    const isSupplement = s.kind === "supplement";
    const level = levelOf(s.score);
    const name = doc.name || "PureScan Foods";
    const url = shareUrl(doc.slug, code);
    const title = s.score != null ? `${name}: ${s.score}/100 | PureScan Foods` : `${name} | PureScan Foods`;
    const desc = s.score != null
        ? t.desc.replace("{score}", String(s.score)).replace("{level}", t[level])
        : isSupplement ? t.supplement_note : t.desc_plain;
    const estimated = s.confidence === "estimated";

    let body = `<body><div class="wrap">${topBar}<div class="card">`;
    if (doc.brand) body += `<p class="brand">${esc(doc.brand)}</p>`;
    body += `<h1>${esc(name)}</h1><p class="lead">${esc(t.lead)}</p>`;
    body += dialSvg(s.score, isSupplement ? t.supplement : "?", level === "unknown" ? "" : t[level]);
    body += `<p class="cap">${esc(t.score)}</p>`;
    if (isSupplement) {
        body += `<p class="note">${esc(t.supplement_note)}</p>`;
    } else if (s.nutrition != null || s.ingredient != null) {
        const nSub = s.grade ? `Nutri-Score ${s.grade}${estimated ? ` · ${t.estimated}` : ""}` : t.unknown;
        const iSub = s.nova != null ? `NOVA ${s.nova}` : t.unknown;
        body += `<div class="parts">${part(t.nutrition, s.nutrition, nSub)}${part(t.ingredient, s.ingredient, iSub)}</div>`;
    }
    if (s.cons.length) body += `<h2>${esc(t.cons)}</h2><ul class="cons">${s.cons.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    if (s.pros.length) body += `<h2>${esc(t.pros)}</h2><ul class="pros">${s.pros.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    if (doc.ingredients.length) body += `<h2>${esc(t.ingredients)}</h2><p class="ing">${esc(doc.ingredients.join(", "))}</p>`;
    body += `</div><p class="note">${esc(t.cta)}</p><div class="btns">`
        + `<a class="btn primary" href="${APP_SCHEME}://s/${code}">${esc(t.open)}</a>`
        + `<a class="btn ghost" href="${APP_STORE_URL}">${esc(t.ios)}</a>`
        + `<a class="btn ghost" href="${PLAY_URL}">${esc(t.android)}</a>`
        + `</div><p class="fine">${esc(t.note)}</p></div></body></html>`;
    const alt = s.score != null ? `${name}: ${t.score} ${s.score}/100` : name;
    return head(doc.lang, title, desc, url, url, { url: shareCardUrl(code), alt }) + body;
}

/** Kampanya derin bağlantısının herkese açık sayfası: kod + mağaza düğmeleri (JS yok, veri yok). */
export function renderCampaignPage(acceptLanguage: string | undefined, code: string, description: Record<string, string>): string {
    const al = String(acceptLanguage || "").toLowerCase();
    const lang: ShareLang = al.startsWith("tr") ? "tr" : al.startsWith("es") ? "es" : "en";
    const t = T[lang];
    const descText = description[lang] || description.en || Object.values(description)[0] || "";
    const title = `${t.promo_title} | PureScan Foods`;
    let body = `<body><div class="wrap">${topBar}<div class="card">`;
    body += `<h1>${esc(t.promo_title)}</h1><p class="lead">${esc(t.promo_lead)}</p>`;
    body += `<p style="text-align:center;margin:18px 0"><code style="display:inline-block;padding:14px 26px;border:2px dashed #F2600C;border-radius:16px;font-size:26px;font-weight:800;letter-spacing:3px;color:#2A1F18;background:#FFF4EA">${esc(code)}</code></p>`;
    if (descText) body += `<p class="note">${esc(descText)}</p>`;
    body += `</div><p class="note">${esc(t.promo_steps)}</p><div class="btns">`
        + `<a class="btn primary" href="${APP_SCHEME}://c/${esc(code)}">${esc(t.open)}</a>`
        + `<a class="btn ghost" href="${APP_STORE_URL}">${esc(t.ios)}</a>`
        + `<a class="btn ghost" href="${PLAY_URL}">${esc(t.android)}</a>`
        + `</div></div></body></html>`;
    return head(lang, title, t.promo_lead, null, `${SHARE_ORIGIN}/c/${code}`) + body;
}

/** Aktif olmayan kampanya sayfası. */
export function renderCampaignMissingPage(acceptLanguage: string | undefined): string {
    const al = String(acceptLanguage || "").toLowerCase();
    const lang: ShareLang = al.startsWith("tr") ? "tr" : al.startsWith("es") ? "es" : "en";
    const t = T[lang];
    return head(lang, `${t.promo_title} | PureScan Foods`, t.promo_missing, null, null)
        + `<body><div class="wrap">${topBar}<div class="card"><h1>${esc(t.promo_title)}</h1><p class="lead">${esc(t.promo_missing)}</p></div>`
        + `<div class="btns"><a class="btn primary" href="/">${esc(t.home)}</a></div></div></body></html>`;
}

/** Bulunamayan paylaşım: tarayıcının diline göre. */
export function renderMissingPage(acceptLanguage: string | undefined): string {
    const al = String(acceptLanguage || "").toLowerCase();
    const lang: ShareLang = al.startsWith("tr") ? "tr" : al.startsWith("es") ? "es" : "en";
    const t = T[lang];
    return head(lang, `${t.missing_title} | PureScan Foods`, t.missing_body, null, null)
        + `<body><div class="wrap">${topBar}<div class="card"><h1>${esc(t.missing_title)}</h1><p class="lead">${esc(t.missing_body)}</p></div>`
        + `<div class="btns"><a class="btn primary" href="/">${esc(t.home)}</a></div></div></body></html>`;
}
