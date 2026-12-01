// Hediye rozeti sahneleri: kutu + Lina TEK SVG içinde (kolaj kesim stiliyle), katman sırası doğru:
// arka lid -> Lina (kutunun içinde) -> ön panel + kurdele. Kapalı kutu ayrı statik sahne.
import { readFileSync, writeFileSync } from "node:fs";
import { duzlestir } from "./duzlestir.mjs";
const RIG = "/Volumes/KIOXIA/Dev/SaaS/AI VIDEO EDITOR/isler/PureScanFoods/yanlis-raf/assets/rig";
(0, eval)(readFileSync(`${RIG}/kolaj.js`, "utf8"));
(0, eval)(readFileSync(`${RIG}/lina.js`, "utf8"));
const K = globalThis.Kolaj, Lina = globalThis.Lina;

const BOX = "#E2550B", BOX_DARK = "#C44708", RIBBON = "#FFF3E4";
const rect = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const strip = (s) => duzlestir(s.replace(/ filter="url\(#[^"]+\)"/g, ""));

// viewBox 0 0 120 120. Kutu: ön panel y=64..110, x=24..96.
const onPanel =
    K.piece("rozet-kutu-on", rect(24, 64, 72, 46), BOX, 0, { kenar: 1 }) +
    K.piece("rozet-kurdele", rect(54, 64, 12, 46), RIBBON, 0, { seg: 6, amt: 0.4 }) +
    K.piece("rozet-kutu-golge", rect(24, 64, 72, 7), BOX_DARK, 0, { seg: 6, amt: 0.4, op: 0.85 });
// Açık kapak: kutunun sağ arka köşesinden YUKARI devrik. Eski hali (rotate 32, 64 uzunluk)
// viewBox'tan taşıp kesik görünüyordu (Ahmet "kesik"i daha önce reddetti); tüm köşeler 0..120 içinde.
const acikKapak = `<g transform="translate(88 66) rotate(-78)">` +
    K.piece("rozet-kapak-acik", rect(-4, -12, 50, 12), BOX, 0, { kenar: 1 }) +
    K.piece("rozet-kapak-acik-kurdele", rect(18, -12, 10, 12), RIBBON, 0, { seg: 5, amt: 0.3 }) + `</g>`;
// Kapalı kapak: üstte düz, hafif taşkın.
const kapaliKapak =
    K.piece("rozet-kapak-kapali", rect(18, 52, 84, 15), BOX, 0, { kenar: 1 }) +
    K.piece("rozet-kapak-kurdele", rect(54, 52, 12, 15), RIBBON, 0, { seg: 5, amt: 0.3 }) +
    K.piece("rozet-fiyonk-sol", K.ell(52, 46, 9, 6.5), RIBBON, 0, { seg: 4, amt: 0.4 }) +
    K.piece("rozet-fiyonk-sag", K.ell(68, 46, 9, 6.5), RIBBON, 0, { seg: 4, amt: 0.4 }) +
    K.piece("rozet-fiyonk-orta", K.ell(60, 47, 3.5, 3.2), BOX_DARK, 0, { seg: 3, amt: 0.2 });

const sahne = (ic) => `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${duzlestir(ic)}</svg>`;
// s 0.27 + y 81..84: yaprağın tepesi de canvas içinde kalır (0.3'te y<0'a taşıp kırpılıyordu).
const linaIcinde = (st) => strip(Lina.svg({ x: 60, s: 0.27, golge: 0, ...st }));

// Aktif kareler: Lina kutunun içinde, hafif yükselip alçalır ve etrafa bakınır.
const aktifDurumlar = [
    { y: 84, goz: "acik", look: [-0.7, -0.2], agiz: "kucuk" },
    { y: 81, goz: "mutlu", agiz: "gulus" },
    { y: 82, goz: "acik", look: [0.7, -0.25], agiz: "kucuk" },
    { y: 84, goz: "acik", look: [0, -0.1], agiz: "kapali" },
];
const aktif = aktifDurumlar.map((st) => sahne(acikKapak + linaIcinde(st) + onPanel));
const kapali = sahne(onPanel + kapaliKapak);

const ts = `// OTOMATİK ÜRETİLDİ, ELLE DÜZENLEME: scripts/rozet-uret.mjs ile üretildi
// (yanlis-raf rig'i kolaj.js + lina.js; çalıştırmak için rig klasörünün takılı olması gerekir).
export const LINA_BADGE_ACTIVE: string[] = [
${aktif.map((s) => `    ${JSON.stringify(s)},`).join("\n")}
];

export const LINA_BADGE_CLOSED: string = ${JSON.stringify(kapali)};
`;
writeFileSync("/Volumes/KIOXIA/Dev/SaaS/PureScanFoods/components/wheel/linaBadge.ts", ts);
console.log("rozet sahneleri üretildi,", Math.round(ts.length / 1024), "KB");
