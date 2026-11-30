// Paylaşım kartı: bağlantı WhatsApp, X ya da iMessage'a yapıştırılınca önizlemede görünen 1200x630 görselin SVG'si.
// SAF fonksiyon: yazı ölçümü ve simge dışarıdan verilir, PNG'ye çevirme shareCardPng.ts içindedir.
// Karttaki her metin kullanıcıdan ya da etiket okumadan gelir: hepsi esc() ile kaçışlanır, denetim karakterleri silinir.
// (SVG çizicileri <image href> ile yerel dosya okuyabilir; kaçışlanmamış bir ürün adı dosya okutma açığı olurdu.)
import { COLOR, DIAL_W, T, dialMarkup, esc, levelOf, type ShareDoc } from "./share";

export const CARD_W = 1200;
export const CARD_H = 630;

export const CARD_SERIF = "DM Serif Display";
export const CARD_SANS = "Inter";

/** Verilen yazının piksel genişliği. Sunucuda gömülü yazı tipiyle ölçülür, testte yaklaşık değer verilir. */
export type Measure = (text: string, family: string, size: number, weight: number) => number;

/** Gömülü yazı tiplerinin (Inter, DM Serif Display) çizebildiği harfler: Latin ve genişletilmiş Latin, noktalama. */
const DRAWABLE = /^[ -~ -ɏ‐-‧‰-⁞€™]*$/;
const clean = (v: unknown): string => String(v ?? "").replace(/[\u0000-\u001F\u007F-\u009F]/g, " ").replace(/\s+/g, " ").trim();

/** Kart bu metinlerle çizilebilir mi. Çizilemeyen yazı sistemi (Kiril, Arapça, CJK) kutucuk olarak çıkar; o zaman genel kart sunulur. */
export const cardDrawable = (doc: ShareDoc): boolean => DRAWABLE.test(clean(doc.name)) && DRAWABLE.test(clean(doc.brand));

const ELLIPSIS = "…";

/** Tek satırı genişliğe sığdırır: sığmazsa sondan kısaltıp üç nokta koyar. */
function fitLine(text: string, maxW: number, width: (t: string) => number): string {
    if (width(text) <= maxW) return text;
    let cut = text;
    while (cut.length > 1 && width(cut + ELLIPSIS) > maxW) cut = cut.slice(0, -1).trimEnd();
    return cut + ELLIPSIS;
}

/** Yazıyı kelime kelime satırlara böler. Tek başına sığmayan kelime kısaltılır. */
function wrap(text: string, maxW: number, width: (t: string) => number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ").filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (width(next) <= maxW) line = next;
        else {
            if (line) lines.push(line);
            line = width(word) <= maxW ? word : fitLine(word, maxW, width);
        }
    }
    if (line) lines.push(line);
    return lines;
}

const NAME_SIZES = [74, 64, 54, 46];
const NAME_MAX_LINES = 3;

/** Ürün adı: en büyük puntodan başlar, üç satıra sığan ilk puntoyu seçer. En küçükte de sığmazsa üçüncü satır kısaltılır. */
function layoutName(name: string, maxW: number, measure: Measure): { size: number; lines: string[] } {
    // Her kelime bir kez ölçülür (100 puntoda), satır genişliği puntoyla orantılanır: kart başına ölçüm sayısı küçük kalır.
    const cache = new Map<string, number>();
    const base = (t: string): number => {
        let w = cache.get(t);
        if (w == null) { w = measure(t, CARD_SERIF, 100, 400); cache.set(t, w); }
        return w;
    };
    const space = Math.max(0, base("a a") - 2 * base("a"));
    const widthAt = (size: number) => (t: string): number => {
        const words = t.split(" ").filter(Boolean);
        return (words.reduce((sum, w) => sum + base(w), 0) + space * Math.max(0, words.length - 1)) * (size / 100);
    };
    const words = name.split(" ").filter(Boolean);
    for (const size of NAME_SIZES) {
        const w = widthAt(size);
        // Tek başına sığmayan kelime varsa önce punto küçültülür; kısaltma son çaredir.
        if (words.some((word) => w(word) > maxW)) continue;
        const lines = wrap(name, maxW, w);
        if (lines.length <= NAME_MAX_LINES) return { size, lines };
    }
    const size = NAME_SIZES[NAME_SIZES.length - 1];
    const w = widthAt(size);
    const lines = wrap(name, maxW, w);
    const kept = lines.slice(0, NAME_MAX_LINES);
    kept[NAME_MAX_LINES - 1] = fitLine(`${kept[NAME_MAX_LINES - 1]} ${lines.slice(NAME_MAX_LINES).join(" ")}`, maxW, w);
    return { size, lines: kept };
}

/**
 * Kartın SVG'si. Solda marka ve ürün adı, sağda uygulamadaki puan kadranı.
 * `icon`: uygulama simgesinin data: adresi. Metin çizilemeyecekse null döner (çağıran genel kartı sunar).
 */
export function buildCardSvg(doc: ShareDoc, opts: { measure: Measure; icon: string }): string | null {
    if (!cardDrawable(doc)) return null;
    const t = T[doc.lang] || T.en;
    const s = doc.summary;
    const isSupplement = s.kind === "supplement";
    const level = levelOf(s.score);
    const accent = COLOR[level];
    const name = clean(doc.name) || "PureScan Foods";
    const brand = clean(doc.brand).toLocaleUpperCase(doc.lang);
    const upper = (v: string) => v.toLocaleUpperCase(doc.lang);

    const LEFT = 76, TEXT_W = 610;
    const PANEL_X = 752, PANEL_W = 372, PANEL_Y = 64, PANEL_H = 502;
    const cx = PANEL_X + PANEL_W / 2;

    // Marka satırı (harf aralığıyla): genişlik yaklaşık hesaplanır, taşarsa kısaltılır.
    const BRAND_SIZE = 22, BRAND_GAP = 2.6;
    const brandLine = brand
        ? fitLine(brand, TEXT_W, (x) => opts.measure(x, CARD_SANS, BRAND_SIZE, 600) + BRAND_GAP * x.length)
        : "";

    const { size, lines } = layoutName(name, TEXT_W, opts.measure);
    const lineH = Math.round(size * 1.14);
    // Ad bloğu, marka satırıyla birlikte üst başlık ile alt satır arasındaki alanda dikey ortalanır.
    const blockH = (brandLine ? 40 : 0) + lines.length * lineH;
    const top = 178 + Math.max(0, (300 - blockH) / 2);
    let y = top;

    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${CARD_H}" viewBox="0 0 ${CARD_W} ${CARD_H}" font-family="${CARD_SANS}">`;
    out += `<defs><clipPath id="ic"><rect x="${LEFT}" y="64" width="64" height="64" rx="15"/></clipPath></defs>`;
    out += `<rect width="${CARD_W}" height="${CARD_H}" fill="#FFFAF5"/>`;
    // Renk şeridi: küçük önizlemede puanın düzeyi ilk bakışta görünür.
    out += `<rect y="${CARD_H - 14}" width="${CARD_W}" height="14" fill="${accent}"/>`;

    // Başlık: simge ve ad
    out += `<image href="${esc(opts.icon)}" x="${LEFT}" y="64" width="64" height="64" clip-path="url(#ic)"/>`;
    out += `<text x="${LEFT + 82}" y="108" font-family="${CARD_SERIF}" font-size="35" fill="#2A1F18">PureScan Foods</text>`;

    if (brandLine) {
        out += `<text x="${LEFT}" y="${Math.round(y + 24)}" font-size="${BRAND_SIZE}" font-weight="600" letter-spacing="${BRAND_GAP}" fill="#8A8178">${esc(brandLine)}</text>`;
        y += 40;
    }
    lines.forEach((line, i) => {
        out += `<text x="${LEFT}" y="${Math.round(y + size * 0.86 + i * lineH)}" font-family="${CARD_SERIF}" font-size="${size}" fill="#2A1F18">${esc(line)}</text>`;
    });

    // Alt satır: uygulamanın ne yaptığı ve adres
    out += `<text x="${LEFT}" y="528" font-size="23" font-weight="600" fill="#6B5F55">${esc(fitLine(t.card_tag, TEXT_W, (x) => opts.measure(x, CARD_SANS, 23, 600)))}</text>`;
    out += `<text x="${LEFT}" y="564" font-size="21" font-weight="600" fill="#A39A90">purescan-foods.web.app</text>`;

    // Sağ panel: puan kadranı
    out += `<rect x="${PANEL_X}" y="${PANEL_Y}" width="${PANEL_W}" height="${PANEL_H}" rx="40" fill="#FFFFFF" stroke="#2A1F18" stroke-opacity="0.07" stroke-width="2"/>`;
    const k = 1.62;
    const dialX = cx - (DIAL_W * k) / 2;
    out += `<g transform="translate(${dialX.toFixed(1)} ${PANEL_Y + 34}) scale(${k})">`
        + dialMarkup(s.score, isSupplement ? t.supplement : "?", level === "unknown" ? "" : t[level], { serif: CARD_SERIF, serifWeight: 400, sans: CARD_SANS })
        + "</g>";
    // Takviye puanlanmaz: kadranın altına "ürün puanı" yazılmaz.
    if (!isSupplement) out += `<text x="${cx}" y="${PANEL_Y + 384}" text-anchor="middle" font-size="20" font-weight="700" letter-spacing="2.6" fill="#8A8178">${esc(upper(t.score))}</text>`;

    // Kadranın altı: Nutri-Score sınıfı ve NOVA grubu (varsa)
    const chips: string[] = [];
    if (!isSupplement && s.grade) chips.push(`Nutri-Score ${s.grade}`);
    if (!isSupplement && s.nova != null) chips.push(`NOVA ${s.nova}`);
    if (chips.length) {
        const CH = 44, PAD = 20, GAP = 12, FS = 21;
        const widths = chips.map((c) => Math.ceil(opts.measure(c, CARD_SANS, FS, 600)) + PAD * 2);
        let x = cx - (widths.reduce((a, b) => a + b, 0) + GAP * (chips.length - 1)) / 2;
        const cy = PANEL_Y + 414;
        chips.forEach((c, i) => {
            out += `<rect x="${x.toFixed(1)}" y="${cy}" width="${widths[i]}" height="${CH}" rx="${CH / 2}" fill="#2A1F18" fill-opacity="0.06"/>`;
            out += `<text x="${(x + widths[i] / 2).toFixed(1)}" y="${cy + 29}" text-anchor="middle" font-size="${FS}" font-weight="600" fill="#4A3F37">${esc(c)}</text>`;
            x += widths[i] + GAP;
        });
    }
    return out + "</svg>";
}
