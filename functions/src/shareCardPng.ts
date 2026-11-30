// Paylaşım kartını PNG'ye çevirir. Yalnız kart isteğinde yüklenir (index.ts içinde require ile): yazı tipleri ve
// yerel çizim kitaplığı, paylaşım sayfasının ve uygulamanın okuduğu verinin açılışını yavaşlatmaz, bozamaz.
import * as fs from "node:fs";
import * as path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { esc, type ShareDoc } from "./share";
import { buildCardSvg, CARD_W, type Measure } from "./shareCard";

// Derlenmiş kod functions/lib altındadır, varlıklar functions/assets altında (tsc kopyalamaz, dağıtım klasörle birlikte yükler).
const ASSETS = path.join(__dirname, "..", "assets");
const FONT = {
    loadSystemFonts: false,
    fontFiles: ["Inter-SemiBold.ttf", "Inter-Bold.ttf", "DMSerifDisplay-Regular.ttf"].map((f) => path.join(ASSETS, "fonts", f)),
    defaultFontFamily: "Inter",
};

let iconHref: string | null = null;
function icon(): string {
    if (!iconHref) iconHref = "data:image/png;base64," + fs.readFileSync(path.join(ASSETS, "icon.png")).toString("base64");
    return iconHref;
}

/** Yazının genişliğini gömülü yazı tipiyle ölçer (çizilmiş şeklin sınır kutusundan). */
const measure: Measure = (text, family, size, weight) => {
    if (!text) return 0;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="8000" height="400"><text x="0" y="300" font-family="${family}" font-size="${size}" font-weight="${weight}">${esc(text)}</text></svg>`;
    const box = new Resvg(svg, { font: FONT }).getBBox();
    return box ? box.x + box.width : 0;
};

/** Kartın PNG'si. Metin gömülü yazı tipleriyle çizilemiyorsa null döner. */
export function renderCardPng(doc: ShareDoc): Buffer | null {
    const svg = buildCardSvg(doc, { measure, icon: icon() });
    if (!svg) return null;
    return new Resvg(svg, { font: FONT, fitTo: { mode: "width", value: CARD_W } }).render().asPng();
}
