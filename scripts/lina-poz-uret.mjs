// yanlis-raf rig'ini (kolaj.js + lina.js) çalıştırıp uygulama için statik Lina pozları VE
// film hareketlerinin (zıplama, yuvarlanma) kare dizilerini üretir. Filtreler sıyrılır.
import { readFileSync, writeFileSync } from "node:fs";

const RIG = "/Volumes/KIOXIA/Dev/SaaS/AI VIDEO EDITOR/isler/PureScanFoods/yanlis-raf/assets/rig";
(0, eval)(readFileSync(`${RIG}/kolaj.js`, "utf8"));
(0, eval)(readFileSync(`${RIG}/lina.js`, "utf8"));
const Lina = globalThis.Lina;

// Tek canvas: zıplamanın tepesinde de yaprak sığar; statik pozlar da aynı oranda kalır.
const VIEWBOX = "-135 -385 270 391";
const uret = (st) => {
    let svg = Lina.svg({ x: 0, y: 0, s: 1, golge: 0, ...st });
    svg = svg.replace(/ filter="url\(#[^"]+\)"/g, "");
    return `<svg viewBox="${VIEWBOX}" xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
};

const POZLAR = {
    notr: { goz: "acik", agiz: "kapali" },
    mutlu: { goz: "mutlu", agiz: "gulus" },
    saskin: { goz: "saskin", agiz: "yuvarlak" },
    uzgun: { goz: "uzgun", agiz: "uzgun", yaprak: -16, yanak: 0.45 },
    kararli: { goz: "kisik", agiz: "duz" },
    merakli: { goz: "acik", look: [0.7, -0.35], agiz: "kucuk" },
};

// Film paftasındaki hareketler (10 fps hissi: her kare çağrı yerinde ~100 ms gösterilir).
// Zıplama: hazırlık, kalkış, tepe, iniş, çarpma, toparlanma (ezilme ve uzama rig'den).
const zipla = [
    { sq: 0.84, goz: "kisik", agiz: "kapali" },
    { sq: 0.8, goz: "kisik", agiz: "kapali" },
    { sq: 1.16, lift: 42, goz: "acik", agiz: "kucuk" },
    { sq: 1.06, lift: 80, goz: "acik", agiz: "gulus" },
    { sq: 1.0, lift: 96, goz: "mutlu", agiz: "gulus" },
    { sq: 1.04, lift: 74, goz: "acik", agiz: "gulus" },
    { sq: 1.12, lift: 34, goz: "acik", agiz: "yuvarlak" },
    { sq: 0.78, goz: "kapali", agiz: "gulus" },
    { sq: 1.06, goz: "mutlu", agiz: "gulus" },
    { sq: 1.0, goz: "mutlu", agiz: "gulus" },
];
// Yuvarlanma: gövde döner, yüz dik kalır, yaprak altta kısalır (hepsi rig'in kendi kuralı).
const yuvarlan = [0, 45, 90, 135, 180, 225, 270, 315].map((rot) => ({ rot, goz: "acik", agiz: "kucuk" }));

const poses = Object.fromEntries(Object.entries(POZLAR).map(([k, v]) => [k, uret(v)]));
const anims = { zipla: zipla.map(uret), yuvarlan: yuvarlan.map(uret) };

const ts = `// OTOMATİK ÜRETİLDİ: yanlis-raf rig'inden (kolaj.js + lina.js). Elle düzenleme;
// güncellemek için scratchpad'deki lina-poz-uret.mjs benzeri üreticiyi çalıştır (hafıza notunda).
// Kağıt doku filtreleri mobilde sıyrıldı; geometri, ifadeler ve hareketler filmlerle birebir aynı.
export type LinaPose = ${Object.keys(poses).map((k) => `"${k}"`).join(" | ")};
export type LinaAnim = ${Object.keys(anims).map((k) => `"${k}"`).join(" | ")};

export const LINA_POSES: Record<LinaPose, string> = {
${Object.entries(poses).map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`).join("\n")}
};

export const LINA_ANIMS: Record<LinaAnim, string[]> = {
${Object.entries(anims).map(([k, v]) => `    ${k}: [\n${v.map((f) => `        ${JSON.stringify(f)},`).join("\n")}\n    ],`).join("\n")}
};
`;
writeFileSync("/Volumes/KIOXIA/Dev/SaaS/PureScanFoods/components/wheel/linaPoses.ts", ts);
console.log("pozlar:", Object.keys(poses).join(","), "| hareketler:", Object.entries(anims).map(([k, v]) => `${k}(${v.length})`).join(","), "| toplam", Math.round(ts.length / 1024), "KB");
