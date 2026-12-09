// Profil resimleri (avatar) üreticisi. Lina ve arkadaşları, uygulamanın kağıt kolaj diliyle
// (yanlis-raf rig'indeki kolaj.js) çizilir ve constants/avatarArt.ts dosyasına düz yol verisi
// olarak yazılır. Çalışma anında XML ayrıştırma, süzgeç ya da kırpma maskesi YOKTUR: her parça
// burada dönüştürülür, diskin içine/üstüne kırpılır ve hazır "M..L..Z" yolu olarak çıkar.
//
// Çerçeve (viewBox -60 -76 120 132): disk merkezi (0,0), dış yarıçap 50, iç yarıçap 45.5.
// Karakter y0 çizgisinin ÜSTÜNDE serbesttir (yaprak, şapka diskten dışarı taşar), ALTINDA iç
// diske kırpılır (halka önde kalır). Taşma + halka + düşen gölge birlikte derinlik hissini verir.
//
// Çalıştırma: node scripts/avatar-uret.mjs [onizleme.svg]
// Rig klasörünün (KIOXIA, video hub) takılı olması gerekir; rig dosyalarına DOKUNULMAZ.
import { readFileSync, writeFileSync } from "node:fs";
import { duzlestir } from "./duzlestir.mjs";

const RIG = "/Volumes/KIOXIA/Dev/SaaS/AI VIDEO EDITOR/isler/PureScanFoods/yanlis-raf/assets/rig";
(0, eval)(readFileSync(`${RIG}/kolaj.js`, "utf8"));
const K = globalThis.Kolaj;
const INK = K.INK, WHITE = K.WHITE;
const D2R = Math.PI / 180;

// ---------- Çerçeve ----------
const VB = { x: -60, y: -76, w: 120, h: 132 };
const R_DIS = 50, R_IC = 45.5;
const DIS = K.ell(0, 0, R_DIS, R_DIS, 72);
const IC = K.ell(0, 0, R_IC, R_IC, 72);
// ---------- Geometri ----------
const alan = (p) => {
    let a = 0;
    for (let i = 0; i < p.length; i++) {
        const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
        a += x1 * y2 - x2 * y1;
    }
    return a / 2;
};
/** Sutherland-Hodgman: herhangi bir çokgeni DIŞBÜKEY kırpma çokgenine kırpar. */
function klip(sub, clip) {
    const s = Math.sign(alan(clip)) || 1;
    let out = sub;
    for (let i = 0; i < clip.length && out.length; i++) {
        const A = clip[i], B = clip[(i + 1) % clip.length];
        const yan = (p) => s * ((B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]));
        const inp = out;
        out = [];
        for (let j = 0; j < inp.length; j++) {
            const p = inp[j], q = inp[(j + 1) % inp.length];
            const dp = yan(p), dq = yan(q);
            if (dp >= 0) out.push(p);
            if ((dp >= 0) !== (dq >= 0)) {
                const t = dp / (dp - dq);
                out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
            }
        }
    }
    return out;
}
const CERCEVE = [[VB.x, VB.y], [VB.x + VB.w, VB.y], [VB.x + VB.w, VB.y + VB.h], [VB.x, VB.y + VB.h]];
/** Serbest bölge: verilen çizginin (y0 ya da iki noktalı kiriş) üst tarafı, çerçeveyle sınırlı. */
const UST = (y0, kiris) => {
    const [a, b] = kiris ? (kiris[0][0] < kiris[1][0] ? kiris : [kiris[1], kiris[0]]) : [[VB.x, y0], [VB.x + VB.w, y0]];
    const e = (b[1] - a[1]) / (b[0] - a[0]);
    const A = [a[0] - 500, a[1] - 500 * e], B = [b[0] + 500, b[1] + 500 * e];
    return klip(CERCEVE, [A, B, [B[0], B[1] - 2000], [A[0], A[1] - 2000]]);
};
/** Merkezi c, yarıçapı r olan çemberin iç diskle kesişim noktaları (kiriş). */
const kesisim = (c, r) => {
    const d = Math.hypot(c[0], c[1]), a = (R_IC * R_IC - r * r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, R_IC * R_IC - a * a));
    const ux = c[0] / d, uy = c[1] / d;
    return [[a * ux - h * uy, a * uy + h * ux], [a * ux + h * uy, a * uy - h * ux]];
};

const f1 = (n) => {
    const v = Math.round(n * 10) / 10;
    return (Object.is(v, -0) ? 0 : v).toString();
};
/** Kompakt yol: koordinatlar 10 kat tamsayı, ilk nokta mutlak, gerisi göreli ("M x y l dx dy ... z"). */
const OLCEK = 10;
const dYol = (pts) => {
    const q = [];
    for (const p of pts) {
        const x = Math.round(p[0] * OLCEK), y = Math.round(p[1] * OLCEK);
        const s = q[q.length - 1];
        if (!s || s[0] !== x || s[1] !== y) q.push([x, y]);
    }
    if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
    if (q.length < 3) return "";
    let d = `M${q[0][0]} ${q[0][1]}l`;
    for (let i = 1; i < q.length; i++) d += `${i > 1 ? " " : ""}${q[i][0] - q[i - 1][0]} ${q[i][1] - q[i - 1][1]}`;
    return d + "z";
};
const yonDuzelt = (p) => (alan(p) < 0 ? p.slice().reverse() : p);

// ---------- Çizim yardımcıları (rig birimi: gövde yarıçapı ~100, merkez 0,0) ----------
const P = (id, pts, fill, o = {}) => K.piece(id, pts, fill, 0, { seg: 11, ...o });
const C = (cx, cy, r, n = 48) => K.ell(cx, cy, r, r, n);
const G = (tr, ic) => `<g transform="${tr}">${ic}</g>`;
const kutu = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const yildiz = (cx, cy, n, ro, ri, sy = 1, faz = -90) => {
    const o = [];
    for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? ri : ro, th = (faz + (i * 180) / n) * D2R;
        o.push([cx + r * Math.cos(th), cy + r * Math.sin(th) * sy]);
    }
    return o;
};
const zincir = (...b) => b.flatMap(([p0, p1, p2, p3, n]) => K.bez(p0, p1, p2, p3, n ?? 24));
const kalp = (cx, cy, k) => {
    const o = [];
    for (let i = 0; i < 40; i++) {
        const t = (i / 40) * 2 * Math.PI;
        o.push([cx + 16 * Math.sin(t) ** 3 * k, cy - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * k]);
    }
    return o;
};

/** Yüz: göz, ağız, yanak. Göz durumu sol/sağ ayrı verilebilir (göz kırpma). */
function yuz(id, o = {}) {
    const { k = 1, ex = 37, ey = 22, my = 50, goz = "acik", gozL, gozR, look, agiz = "kapali", lid = "#F58A1F", yanak = 0.72, blush = "#EE5536", bx = 68, by = 50, dx = 0, dy = 0 } = o;
    let s = "";
    if (yanak > 0) {
        s += P(id + "bl", K.ell(-bx * k, by * k, 14 * k, 8.5 * k, 20), blush, { op: yanak, seg: 6, amt: 0.3 });
        s += P(id + "br", K.ell(bx * k, by * k, 14 * k, 8.5 * k, 20), blush, { op: yanak, seg: 6, amt: 0.3 });
    }
    const tek = (yan, x, d) => {
        if (d === "yok") return "";
        if (d === "kalp") return P(id + "kalp" + yan, kalp(x, ey * k + 2 * k, 1.25 * k), "#E5354B", { seg: 4, amt: 0.25 }) + `<circle cx="${f1(x - 7 * k)}" cy="${f1(ey * k - 7 * k)}" r="${f1(3.6 * k)}" fill="${WHITE}"/>`;
        return K.goz(id + "e" + yan, x, ey * k, d, look, k, lid);
    };
    s += tek("L", -ex * k, gozL ?? goz) + tek("R", ex * k, gozR ?? goz);
    s += K.agiz(id + "m", 0, my * k, agiz, k);
    return dx || dy ? G(`translate(${dx} ${dy})`, s) : s;
}

/** Dışbükey gövde: koyu kenar hilali + üst sol parlak hilal (kağıt katmanları). */
function golgeli(id, S, c, o = {}) {
    const { hi = 0.9, kay = [-7, -13] } = o;
    const govde = klip(K.mv(S, kay[0], kay[1]), S);
    const H = K.sc(S, hi);
    return P(id + "lo", S, c.lo, { amt: 0.5 }) + P(id + "b", govde, c.body, { amt: 0.45 }) + P(id + "hi", H, c.hi, { amt: 0.5, op: 0.9 }) + P(id + "hb", klip(K.mv(H, 16, 20), govde), c.body, { amt: 0.45 });
}

// ---------- Lina ----------
const LC = { body: "#F58A1F", hi: "#FFAD52", lo: "#DC640F", pore: "#E27410", leaf: "#49B878", leafLo: "#27895A", leafHi: "#8ADCA6", blush: "#EE5536" };
function yaprak(id, deg, o = {}) {
    const { x = -2, y = -96, s = 1, c = LC } = o;
    const P0 = [0, 0], P3 = [79, -79];
    const down = K.bez(P3, [86, -29], [50, 4], P0);
    const whole = K.bez(P0, [-7, -46], [29, -79], P3).concat(down);
    const half = [P0, ...K.bez(P0, [20, -30], [50, -58], P3, 12), P3].concat(down);
    const vein = [[4, -3], [66, -68], [70, -64], [8, -1]];
    return G(`translate(${x} ${y}) rotate(${deg}) scale(${s})`, P(id + "lf", whole, c.leaf) + P(id + "lf-lo", half, c.leafLo, { amt: 0.4 }) + P(id + "lf-v", vein, c.leafHi, { amt: 0.3, seg: 14 }));
}
function linaGovde() {
    let s = P("lina-body", K.ell(0, 0, 100, 100), LC.body);
    s += P("lina-hi", K.sc(K.crescent([0, 0], 0.9, [0.16, 0.2], 0.9), 100), LC.hi, { amt: 0.5, op: 0.9 });
    s += P("lina-lo", K.sc(K.crescent([0, 0], 0.985, [-0.07, -0.13], 0.99), 100), LC.lo, { amt: 0.5, op: 0.85 });
    for (const [px, py] of [[-52, -58], [-22, -72], [18, -66], [50, -48], [70, -18], [-74, -22]]) s += `<circle cx="${px}" cy="${py}" r="2.1" fill="${LC.pore}"/>`;
    return s;
}
/** arka: yaprağın da arkasında. orta: gövde ile yüz arasında. ust: en üstte (gözlük). */
function lina(id, o = {}) {
    const { yap = 0, arka = "", orta = "", ust = "", f = {}, yaprakOnde = false } = o;
    const lf = yaprak(id, -yap);
    return arka + (yaprakOnde ? "" : lf) + linaGovde() + orta + (yaprakOnde ? lf : "") + yuz(id, f) + ust;
}

// ---------- Kılıklar ----------
function gunesGozlugu(id) {
    const cam = (sx) => {
        const o = [];
        for (let i = 0; i < 44; i++) {
            const th = (i / 44) * 2 * Math.PI, c = Math.cos(th), s = Math.sin(th);
            o.push([sx * 39 + 32 * Math.sign(c) * Math.abs(c) ** 0.62, 20 + 25 * Math.sign(s) * Math.abs(s) ** 0.62]);
        }
        return o;
    };
    let s = P(id + "kl", [[-66, 6], [-101, -6], [-101, 4], [-66, 17]], INK, { seg: 6, amt: 0.3 }) + P(id + "kr", [[66, 6], [101, -6], [101, 4], [66, 17]], INK, { seg: 6, amt: 0.3 });
    s += P(id + "kop", kutu(-12, 6, 12, 15), INK, { seg: 5, amt: 0.2 });
    s += P(id + "cl", cam(-1), "#2B1B12", { seg: 5, amt: 0.3 }) + P(id + "cr", cam(1), "#2B1B12", { seg: 5, amt: 0.3 });
    // cam yansıması: iki eğik şerit
    for (const sx of [-1, 1]) {
        const x = sx * 39;
        s += P(id + "y1" + sx, [[x - 20, 6], [x - 8, 6], [x - 20, 32], [x - 26, 26]], "#8FD3F4", { seg: 5, amt: 0.2, op: 0.55 });
        s += P(id + "y2" + sx, [[x - 2, 6], [x + 4, 6], [x - 12, 38], [x - 17, 36]], "#8FD3F4", { seg: 5, amt: 0.2, op: 0.4 });
    }
    return s;
}
function sefSapkasi(id) {
    const B = "#FFF8EE", GLG = "#E6D8C0";
    let s = P(id + "p1", C(-46, -132, 40), B) + P(id + "p3", C(46, -132, 40), B) + P(id + "p2", C(0, -150, 50), B);
    s += P(id + "pg1", K.band(-46, -132, 37, 37, 6, 80, 170), GLG, { seg: 5, amt: 0.3 }) + P(id + "pg3", K.band(46, -132, 37, 37, 6, 300, 400), GLG, { seg: 5, amt: 0.3 }) + P(id + "pg2", K.band(0, -150, 46, 46, 6, 310, 420), GLG, { seg: 5, amt: 0.3 });
    s += P(id + "bant", K.band(0, 0, 122, 122, 40, 232, 308), B);
    s += P(id + "bantg", K.band(0, 0, 124, 124, 6, 232, 308), GLG, { seg: 6, amt: 0.3 });
    return s;
}
function kulaklik(id) {
    const KOL = "#3B3F58", KUP = "#2BA6A0", KUPK = "#1B7F7A";
    let s = P(id + "kol", K.band(0, 0, 118, 118, 14, 200, 340), KOL);
    for (const sx of [-1, 1]) {
        s += P(id + "ped" + sx, K.ell(sx * 97, 8, 13, 31, 28), KOL, { seg: 6, amt: 0.3 });
        s += P(id + "kup" + sx, K.ell(sx * 111, 8, 19, 36, 32), KUP, { seg: 6, amt: 0.4 });
        s += P(id + "kupg" + sx, K.ell(sx * 116, 12, 9, 24, 24), KUPK, { seg: 6, amt: 0.3 });
    }
    return s;
}
function tac(id) {
    const A = "#F7C531", AK = "#E0A21A", AP = "#FFE382";
    let s = P(id + "t", [[-58, -70], [-68, -140], [-34, -106], [0, -156], [34, -106], [68, -140], [58, -70]], A);
    s += P(id + "tb", [[-58, -70], [58, -70], [61, -92], [-61, -92]], AK, { amt: 0.4 });
    s += P(id + "tp", [[-58, -100], [-64, -134], [-40, -110], [-44, -96]], AP, { amt: 0.3, op: 0.8 });
    for (const [x, y] of [[-68, -142], [0, -158], [68, -142]]) s += P(id + "u" + x, C(x, y, 8, 20), AP, { seg: 4, amt: 0.25 });
    s += P(id + "j0", C(0, -81, 7.5, 20), "#E5354B", { seg: 4, amt: 0.2 });
    s += P(id + "j1", C(-33, -81, 5.5, 18), "#2BA6A0", { seg: 4, amt: 0.2 }) + P(id + "j2", C(33, -81, 5.5, 18), "#2BA6A0", { seg: 4, amt: 0.2 });
    return G("rotate(-9)", s);
}

// ---------- Kayıt ----------
const AVATARLAR = [];
/** meta: g grup, t zemin tonu, n [tr,en,es], k ölçek, cx/cy konum, rot, y0 serbest bölge sınırı. */
const ekle = (id, meta, svg) => AVATARLAR.push({ id, k: 0.4, cx: 0, cy: 7, rot: 0, y0: 0, ...meta, svg });

// --- Lina yüzleri ve kılıkları ---
ekle("lina", { g: "lina", t: "nane", n: ["Lina", "Lina", "Lina"], y0: 30 }, lina("a1", { f: { goz: "mutlu", agiz: "gulus" } }));
ekle("lina-goz-kirpan", { g: "lina", t: "gok", n: ["Göz kırpan Lina", "Winking Lina", "Lina guiñando"], y0: 30 }, lina("a2", { yap: 8, f: { gozL: "acik", gozR: "kapali", agiz: "acik", look: [0.3, -0.2] } }));
ekle("lina-havali", { g: "lina", t: "gece", n: ["Havalı Lina", "Cool Lina", "Lina con estilo"], y0: 30 }, lina("a3", { yap: -6, f: { goz: "yok", agiz: "kapali", my: 56, yanak: 0.5 }, ust: gunesGozlugu("a3") }));
ekle("lina-sef", { g: "lina", t: "turkuaz", n: ["Şef Lina", "Chef Lina", "Lina chef"], k: 0.365, cy: 12, y0: 30 }, lina("a4", { yap: -34, orta: sefSapkasi("a4"), f: { goz: "acik", agiz: "gulus", look: [0, -0.3] } }));
ekle("lina-muzik", { g: "lina", t: "lila", n: ["Müzik dinleyen Lina", "Music Lina", "Lina con música"], k: 0.365, cy: 8, y0: 36 }, lina("a5", { yap: 4, yaprakOnde: true, orta: kulaklik("a5"), f: { goz: "mutlu", agiz: "acik" } }));
ekle("lina-kralice", { g: "lina", t: "orman", n: ["Taçlı Lina", "Royal Lina", "Lina con corona"], k: 0.375, cy: 12, y0: 30 }, lina("a6", { yap: -38, orta: tac("a6"), f: { goz: "kisik", agiz: "kapali", yanak: 0.8 } }));

// --- Meyveler ---
{
    const c = { body: "#F7D43B", hi: "#FCEB93", lo: "#DFB01C" };
    const S = K.rot(K.ell(0, 0, 102, 84, 80), -14);
    const uc = (sx) => P("limon-uc" + sx, K.rot(K.ell(sx * 103, 0, 13, 11, 20), -14), c.lo, { seg: 5, amt: 0.3 });
    const svg = uc(-1) + uc(1) + yaprak("limon", 18, { x: 6, y: -78, s: 0.78 }) + golgeli("limon", S, c) + yuz("limon", { goz: "kisik", agiz: "kucuk", lid: c.body, blush: "#F29A2E", yanak: 0.7, k: 0.95 });
    ekle("limon", { g: "meyve", t: "gok", n: ["Limon", "Lemon", "Limón"], k: 0.4, cy: 6, y0: 26 }, svg);
}
{
    const c = { body: "#E8364D", hi: "#F6708A", lo: "#BE1F38" };
    const S = zincir([[0, -80], [55, -80], [106, -62], [100, -8]], [[100, -8], [94, 50], [42, 104], [0, 114]], [[0, 114], [-42, 104], [-94, 50], [-100, -8]], [[-100, -8], [-106, -62], [-55, -80], [0, -80]]);
    let svg = golgeli("cilek", S, c);
    for (const [x, y, r] of [[-64, -40, -18], [-26, -56, -6], [26, -58, 8], [66, -38, 20], [-82, 6, -10], [84, 4, 12], [-56, 70, -14], [54, 72, 14], [0, 92, 0], [-24, 76, -6], [28, 82, 6]]) svg += P("cilek-c" + x + y, K.mv(K.rot(K.ell(0, 0, 3.6, 5.6, 12), r), x, y), "#FFE7A6", { seg: 3, amt: 0.15 });
    svg += P("cilek-sap", [[-6, -84], [7, -84], [13, -126], [0, -128]], "#2F7A47", { seg: 6, amt: 0.3 });
    svg += P("cilek-y", yildiz(0, -80, 7, 74, 26, 0.5), "#3F9B5C", { seg: 6, amt: 0.4 }) + P("cilek-y2", yildiz(0, -84, 7, 40, 14, 0.5, -64), "#74C98C", { seg: 5, amt: 0.3 });
    svg += yuz("cilek", { goz: "acik", agiz: "gulus", lid: c.body, blush: "#FF9AA8", yanak: 0.75, k: 0.9, ey: 6, my: 36, by: 36, bx: 66, look: [0, -0.2] });
    ekle("cilek", { g: "meyve", t: "krem", n: ["Çilek", "Strawberry", "Fresa"], k: 0.385, cy: 1, y0: 24 }, svg);
}
{
    const KAB = "#3C7A3E", KEN = "#A9CC5C", ET = "#E6EC9E", CEK = "#8A5A2B", CEKP = "#B07C42";
    const S = zincir([[0, -122], [50, -122], [94, -30], [94, 32]], [[94, 32], [94, 90], [52, 120], [0, 120]], [[0, 120], [-52, 120], [-94, 90], [-94, 32]], [[-94, 32], [-94, -30], [-50, -122], [0, -122]]);
    let svg = P("avo-k", S, KAB) + P("avo-kk", K.mv(K.sc(S, 0.91), 0, 1), KEN, { amt: 0.5 }) + P("avo-e", K.mv(K.sc(S, 0.82), 0, 2), ET, { amt: 0.5 });
    svg += P("avo-c", C(0, 56, 37), CEK, { seg: 6 }) + P("avo-cp", K.mv(K.sc(K.crescent([0, 0], 0.86, [0.2, 0.24], 0.86), 37), 0, 56), CEKP, { amt: 0.3, op: 0.9 });
    svg += yuz("avo", { goz: "mutlu", agiz: "kucuk", lid: ET, blush: "#F2A65A", yanak: 0.7, k: 0.74, ey: -44, my: -30, by: -28, bx: 62 });
    ekle("avokado", { g: "meyve", t: "seftali", n: ["Avokado", "Avocado", "Aguacate"], k: 0.385, cy: -3, rot: 7, y0: 10 }, svg);
}
{
    const KAB = "#2F8F4E", AK = "#E4F4C8", ET = "#F04A5D", ETP = "#FF8593";
    const yay = (r) => K.ell(0, -44, r, r, 60, 0, 180);
    let svg = P("karpuz-k", yay(116), KAB) + P("karpuz-a", yay(102), AK, { amt: 0.5 }) + P("karpuz-e", yay(92), ET, { amt: 0.5 });
    svg += P("karpuz-p", [[-84, -44], [84, -44], [78, -30], [-78, -30]], ETP, { amt: 0.4, op: 0.8 });
    for (const [x, y, r] of [[-52, 4, -20], [52, 2, 20], [-26, 30, -10], [28, 30, 10], [0, 40, 0]]) svg += P("karpuz-c" + x, K.mv(K.rot([[0, -7], [4.6, 2], [0, 6], [-4.6, 2]], r), x, y), INK, { seg: 3, amt: 0.2 });
    svg += yuz("karpuz", { goz: "acik", agiz: "gulus", lid: ET, blush: "#C92A40", yanak: 0.45, k: 0.78, ey: -14, my: 8, by: 6, bx: 70, look: [0.3, -0.2] });
    ekle("karpuz", { g: "meyve", t: "gok", n: ["Karpuz", "Watermelon", "Sandía"], k: 0.43, cy: -3, rot: -10, kiris: (tr) => kesisim(tr([0, -44]), 116 * 0.43) }, svg);
}
{
    const c = { body: "#4B5AA3", hi: "#8493DA", lo: "#333E82" };
    let svg = golgeli("mersin", K.ell(0, 0, 100, 100, 80), c);
    svg += P("mersin-t", yildiz(0, -70, 5, 34, 15, 0.62), "#27306B", { seg: 5, amt: 0.3 }) + P("mersin-t2", C(0, -70, 7, 14), "#4B5AA3", { seg: 3, amt: 0.2 });
    svg += yuz("mersin", { goz: "kapali", agiz: "kucuk", lid: c.body, blush: "#E66A9A", yanak: 0.7 });
    ekle("yaban-mersini", { g: "meyve", t: "limon", n: ["Yaban mersini", "Blueberry", "Arándano"], k: 0.4, cy: 4, y0: 30 }, svg);
}
{
    const c = { body: "#D3223F", hi: "#F0627A", lo: "#A3142E" };
    const sap = (p0, p1, p2, p3, w) => {
        const a = K.bez(p0, p1, p2, p3, 22).concat([p3]);
        return a.map((p) => [p[0] - w, p[1]]).concat(a.map((p) => [p[0] + w, p[1]]).reverse());
    };
    let svg = P("kiraz-sap", sap([4, -70], [0, -120], [20, -168], [60, -190], 4.5), "#6B4A2A", { seg: 6, amt: 0.3 });
    svg += yaprak("kiraz", 62, { x: 56, y: -186, s: 0.8 });
    svg += G("translate(0 14)", golgeli("kiraz", K.ell(0, 0, 96, 92, 80), c) + P("kiraz-cukur", K.ell(4, -76, 20, 7, 18), c.lo, { seg: 4, amt: 0.2 }) + yuz("kiraz", { goz: "saskin", agiz: "yuvarlak", lid: c.body, blush: "#FF8FA0", yanak: 0.6, k: 0.95, ey: 10, my: 38, by: 40 }));
    ekle("kiraz", { g: "meyve", t: "nane", n: ["Kiraz", "Cherry", "Cereza"], k: 0.365, cy: 8, y0: 30 }, svg);
}

// --- Sebzeler ---
{
    const Y = "#4FA44A", YK = "#37853A", YA = "#86CC6E", SAP = "#B5D98A", SAPK = "#93C169";
    let svg = P("brok-sap", zincir([[-44, -10], [-44, 50], [-50, 96], [-20, 112]], [[-20, 112], [-8, 118], [8, 118], [20, 112]], [[20, 112], [50, 96], [44, 50], [44, -10]]), SAP);
    svg += P("brok-sapk", [[18, 0], [44, 0], [46, 60], [30, 104], [20, 108], [30, 60]], SAPK, { amt: 0.4, op: 0.8 });
    const top = [[-62, -30, 46], [62, -30, 46], [-30, -78, 44], [32, -80, 46], [0, -40, 52], [-88, 2, 26], [88, 2, 26]];
    for (const [x, y, r] of top) svg += P("brok-k" + x + y, C(x + 4, y + 6, r), YK, { seg: 7 });
    for (const [x, y, r] of top) svg += P("brok-t" + x + y, C(x, y, r), Y, { seg: 7 });
    for (const [x, y, r] of [[-70, -44, 16], [-34, -94, 15], [24, -98, 16], [60, -50, 14], [-6, -62, 17]]) svg += P("brok-a" + x, C(x, y, r, 20), YA, { seg: 5, amt: 0.4, op: 0.85 });
    svg += yuz("brok", { goz: "acik", agiz: "gulus", lid: SAP, blush: "#F2A65A", yanak: 0.7, k: 0.72, ey: 60, my: 84, by: 84, bx: 50, ex: 30, look: [0, -0.4] });
    ekle("brokoli", { g: "sebze", t: "gul", n: ["Brokoli", "Broccoli", "Brócoli"], k: 0.385, cy: 4, y0: 24 }, svg);
}
{
    const c = { body: "#EA4630", hi: "#F88468", lo: "#C22D1E" };
    let svg = golgeli("domates", K.ell(0, 0, 106, 94, 80), c);
    svg += P("domates-sap", [[-6, -84], [7, -84], [14, -124], [1, -127]], "#2F7A47", { seg: 6, amt: 0.3 });
    svg += P("domates-y", yildiz(0, -82, 6, 66, 20, 0.46), "#3F9B5C", { seg: 6, amt: 0.4 }) + P("domates-y2", yildiz(0, -85, 6, 34, 12, 0.46, -60), "#74C98C", { seg: 5, amt: 0.3 });
    svg += yuz("domates", { goz: "acik", agiz: "acik", lid: c.body, blush: "#FFB08A", yanak: 0.6, look: [-0.4, -0.2] });
    ekle("domates", { g: "sebze", t: "nane", n: ["Domates", "Tomato", "Tomate"], k: 0.395, cy: 6, y0: 28 }, svg);
}
{
    const KIR = "#E5453A", KIRK = "#BF2A26", SAP = "#FBEBD3", SAPK = "#EBD3B0";
    let svg = P("mantar-sap", zincir([[-50, -6], [-58, 60], [-52, 104], [-20, 112]], [[-20, 112], [-8, 116], [8, 116], [20, 112]], [[20, 112], [52, 104], [58, 60], [50, -6]]), SAP);
    svg += P("mantar-sapk", [[24, 0], [50, 0], [54, 62], [36, 106], [22, 110], [34, 60]], SAPK, { amt: 0.4, op: 0.85 });
    const sapka = K.ell(0, 2, 122, 104, 60, 180, 360).concat(K.bez([122, 2], [96, 26], [-96, 26], [-122, 2], 24));
    svg += P("mantar-s", sapka, KIRK) + P("mantar-s2", klip(K.mv(sapka, -6, -9), sapka), KIR, { amt: 0.4 });
    for (const [x, y, rx, ry] of [[-62, -40, 19, 17], [6, -70, 23, 20], [70, -34, 17, 15], [-18, -18, 12, 10], [34, -8, 10, 8]]) svg += P("mantar-n" + x, K.ell(x, y, rx, ry, 22), WHITE, { seg: 5, amt: 0.4 });
    svg += yuz("mantar", { goz: "mutlu", agiz: "kapali", lid: SAP, blush: "#F5957A", yanak: 0.75, k: 0.74, ey: 62, my: 86, by: 86, bx: 52, ex: 30 });
    ekle("mantar", { g: "sebze", t: "orman", n: ["Mantar", "Mushroom", "Seta"], k: 0.375, cy: 2, y0: 16 }, svg);
}

// --- Mutfak ---
{
    const AK = "#FFF8EE", AKK = "#E9DCC6", SARI = { body: "#F9B920", hi: "#FFDC6E", lo: "#E0920F" };
    const dalga = (k, dx = 0, dy = 0) => {
        const o = [];
        for (let i = 0; i < 90; i++) {
            const th = (i / 90) * 2 * Math.PI, r = (106 + 13 * Math.sin(3 * th + 0.7) + 7 * Math.sin(5 * th + 2)) * k;
            o.push([dx + r * Math.cos(th), dy + r * Math.sin(th)]);
        }
        return o;
    };
    let svg = P("yum-ak2", dalga(1, 4, 6), AKK) + P("yum-ak", dalga(1), AK);
    svg += G("translate(4 2)", golgeli("yum-s", K.ell(0, 0, 64, 64, 64), SARI, { kay: [-5, -8] }) + yuz("yum", { goz: "acik", agiz: "gulus", lid: SARI.body, blush: "#F2702E", yanak: 0.7, k: 0.62, ey: 12, my: 42, by: 44, bx: 70 }));
    ekle("yumurta", { g: "mutfak", t: "turkuaz", n: ["Sahanda yumurta", "Fried egg", "Huevo frito"], k: 0.365, cy: 1, y0: -14 }, svg);
}

// ---------- Zemin tonları (kağıt renkleri) ----------
const TONLAR = {
    nane: ["#C9EED9", "#86D2AB", "#A4DDBE"],
    gok: ["#C5E4F7", "#84C2EA", "#A3D1F0"],
    lila: ["#DDD3F6", "#B19EE8", "#C5B6EE"],
    gul: ["#FAD0D6", "#F099A8", "#F4B3BE"],
    krem: ["#FFE8C2", "#F6C583", "#FAD6A1"],
    limon: ["#FBF0A8", "#EDD252", "#F4E17C"],
    seftali: ["#FFD3B0", "#F8A56F", "#FBBB8E"],
    turkuaz: ["#8FDDD6", "#35AFA8", "#63C7C0"],
    mercan: ["#FF9D8A", "#EC6A52", "#F5836D"],
    gece: ["#2F3765", "#535FA6", "#232A4F"],
    orman: ["#25604A", "#4C9B79", "#1B4937"],
    komur: ["#3C2D24", "#7A6252", "#2A1F18"],
};

// ---------- Dönüştür, kırp, yaz ----------
function cozumle(svg) {
    const flat = duzlestir(svg.replace(/ filter="url\(#[^"]+\)"/g, ""));
    const out = [];
    for (const tok of flat.match(/<[^>]+>/g) || []) {
        const fill = (tok.match(/ fill="([^"]*)"/) || [])[1];
        const op = parseFloat((tok.match(/ opacity="([^"]*)"/) || [])[1] ?? "1");
        if (!fill || !(op > 0)) continue;
        if (tok.startsWith("<path")) {
            const d = tok.match(/ d="([^"]*)"/)[1];
            out.push({ pts: [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => [+m[1], +m[2]]), fill, op });
        } else if (tok.startsWith("<ellipse")) {
            const num = (ad) => Number((tok.match(new RegExp(` ${ad}="([^"]*)"`)) || [0, 0])[1]);
            out.push({ pts: K.ell(num("cx"), num("cy"), num("rx"), num("ry"), 14), fill, op });
        }
    }
    return out;
}
function avatarYap(a) {
    const c = Math.cos(a.rot * D2R), s = Math.sin(a.rot * D2R);
    const tr = (p) => [(p[0] * c - p[1] * s) * a.k + a.cx, (p[0] * s + p[1] * c) * a.k + a.cy];
    const ust = UST(a.y0, a.kiris?.(tr));
    const parts = [], golge = [];
    for (const pc of cozumle(a.svg)) {
        const pts = pc.pts.map(tr);
        if (pts.length < 3) continue;
        const icte = pts.every((p) => Math.hypot(p[0], p[1]) <= R_IC);
        const ustte = klip(pts, ust).length === pts.length && pts.every((p) => klip([p, p, p], ust).length === 3);
        const d = icte || ustte ? dYol(pts) : dYol(klip(pts, ust)) + dYol(klip(pts, IC));
        if (!d) continue;
        parts.push(pc.op < 1 ? [d, pc.fill, pc.op] : [d, pc.fill]);
        // Düşen gölge: yalnız büyük ve opak parçalar; iç diskte zemine, serbest bölgede halkaya düşer.
        if (pc.op >= 0.85 && Math.abs(alan(pts)) > 420) {
            const g = yonDuzelt(pts.filter((_, i) => i % 3 === 0).map((p) => [p[0] + 2.2, p[1] + 3.2]));
            golge.push(dYol(klip(g, IC)) + dYol(klip(klip(g, DIS), ust)));
        }
    }
    return { id: a.id, g: a.g, t: a.t, n: a.n, s: golge.join(""), p: parts };
}

const sonuc = AVATARLAR.map(avatarYap);
const disk = {
    ring: dYol(K.ell(0, 0, R_DIS, R_DIS, 90)),
    bg: dYol(K.ell(0, 0, R_IC, R_IC, 84)),
    // Halkanın iç üst kenarına düşen gölge: zemin "oyuk" görünür.
    shade: dYol(K.crescent([0, 0], R_IC - 0.2, [1.5, 7], R_IC - 0.2, 120)),
    // Halkanın alt ön kenarındaki ışık: halka karakterin önünde durur.
    lip: dYol(K.band(0, 0, R_DIS - 0.6, R_DIS - 0.6, 1.7, 28, 152, 40)),
};

const ts = `// OTOMATİK ÜRETİLDİ, ELLE DÜZENLEME: scripts/avatar-uret.mjs ile üretilir
// (kağıt kolaj rig'i kolaj.js; çalıştırmak için rig klasörünün takılı olması gerekir).
// Her parça hazır yol verisidir: [d, dolgu, opaklık?]. Kırpma ve taşma üreticide çözülür.
export type AvatarPart = [d: string, fill: string, opacity?: number];
export type AvatarGroup = "lina" | "meyve" | "sebze" | "mutfak";
export interface AvatarArt {
    id: string;
    g: AvatarGroup;
    /** Varsayılan zemin tonu (AVATAR_TONES anahtarı). */
    t: string;
    /** Ad: [tr, en, es]. */
    n: [string, string, string];
    /** Düşen gölge yolu (siyah, düşük opaklık). */
    s: string;
    p: AvatarPart[];
}

/** Çerçeve: disk merkezi (0,0), çap 100. Üstte ve yanlarda taşma payı vardır. */
export const AVATAR_FRAME = ${JSON.stringify({ x: VB.x * OLCEK, y: VB.y * OLCEK, w: VB.w * OLCEK, h: VB.h * OLCEK, disc: R_DIS * 2 * OLCEK })};

export const AVATAR_DISC = ${JSON.stringify(disk)};

/** Zemin tonları: [zemin, halka, iç gölge]. */
export const AVATAR_TONES: Record<string, [string, string, string]> = ${JSON.stringify(TONLAR)};

export const AVATAR_ART: AvatarArt[] = [
${sonuc.map((a) => "    " + JSON.stringify(a) + ",").join("\n")}
];
`;
const HEDEF = new URL("../constants/avatarArt.ts", import.meta.url).pathname;
writeFileSync(decodeURIComponent(HEDEF), ts);
console.log(`avatar: ${sonuc.length} adet, ${Math.round(ts.length / 1024)} KB, ortalama ${Math.round(ts.length / 1024 / sonuc.length * 10) / 10} KB`);

// ---------- Önizleme paftası (isteğe bağlı) ----------
const onizleme = process.argv[2];
if (onizleme) {
    const ciz = (a, x, y, boy, ton) => {
        const [bg, ring, shade] = TONLAR[ton ?? a.t];
        const w = (boy * VB.w) / 100, h = (boy * VB.h) / 100;
        const ox = x - (boy * (-VB.x - 50)) / 100, oy = y - (boy * (-VB.y - 50)) / 100;
        return `<svg x="${f1(ox)}" y="${f1(oy)}" width="${f1(w)}" height="${f1(h)}" viewBox="${VB.x * OLCEK} ${VB.y * OLCEK} ${VB.w * OLCEK} ${VB.h * OLCEK}"><path d="${disk.ring}" fill="${ring}"/><path d="${disk.bg}" fill="${bg}"/><path d="${disk.shade}" fill="${shade}"/><path d="${a.s}" fill="#000" opacity=".2"/>${a.p.map(([d, f, o]) => `<path d="${d}" fill="${f}"${o ? ` opacity="${o}"` : ""}/>`).join("")}<path d="${disk.lip}" fill="#FFF" opacity=".28"/></svg>`;
    };
    const N = sonuc.length, KOL = 8, B = 132, AR = 44;
    const satir = Math.ceil(N / KOL);
    const W = 60 + KOL * (B + AR), izgaraH = satir * (B + 66);
    let s = "", y = 70;
    const baslik = (t, yy, renk = "#2A1F18") => `<text x="40" y="${yy}" font-family="Helvetica Neue, Arial" font-size="20" font-weight="700" fill="${renk}">${t}</text>`;
    s += `<rect width="${W}" height="${izgaraH + 110}" fill="#FFFAF5"/>` + baslik("Örnek set, açık tema (132 px)", 40);
    sonuc.forEach((a, i) => {
        const x = 50 + (i % KOL) * (B + AR), yy = y + 30 + Math.floor(i / KOL) * (B + 66);
        s += ciz(a, x, yy, B) + `<text x="${x + B / 2}" y="${yy + B + 24}" text-anchor="middle" font-family="Helvetica Neue, Arial" font-size="14" fill="#76675A">${a.n[0]}</text>`;
    });
    y = izgaraH + 110;
    // Koyu tema şeridi
    s += `<rect y="${y}" width="${W}" height="${izgaraH + 70}" fill="#17110D"/>` + baslik("Koyu tema", y + 40, "#FFF8EE");
    sonuc.forEach((a, i) => {
        const x = 50 + (i % KOL) * (B + AR), yy = y + 70 + Math.floor(i / KOL) * (B + 66);
        s += ciz(a, x, yy, B);
    });
    y += izgaraH + 70;
    // Boy merdiveni: gerçek kullanım çapları
    s += `<rect y="${y}" width="${W}" height="330" fill="#FFFAF5"/>` + baslik("Gerçek boylar: 28 (üst bar), 44, 50, 60, 96 px", y + 40);
    let x = 50;
    for (const boy of [28, 44, 50, 60, 96]) {
        sonuc.slice(0, 16).forEach((a, i) => {
            s += ciz(a, x + (i % 8) * (boy + 16), y + 80 + Math.floor(i / 8) * (boy + 30), boy);
        });
        x += 8 * (boy + 16) + 30;
        if (x > W - 300 && boy < 96) { /* tek satıra sığmazsa aşağı */ }
    }
    y += 330;
    // Üst bar taslağı: kapsülde hediye kutusu yeri, avatar, geçmiş yeri (3x büyütme)
    s += `<rect y="${y}" width="${W}" height="250" fill="#FFFAF5"/>` + baslik("Üst bar kapsülü (3 kat büyütülmüş): avatar 28 px diskte, taşma kapsülün içinde kalır", y + 40);
    const kaps = (kx, ky, a, koyu) => {
        const z = 3;
        let o = `<rect x="${kx}" y="${ky}" width="${136 * z}" height="${48 * z}" rx="${24 * z}" fill="${koyu ? "#2A2019" : "#FFFFFF"}" stroke="${koyu ? "#4A3A2E" : "#EFE4D8"}" stroke-width="2"/>`;
        o += `<circle cx="${kx + 24 * z}" cy="${ky + 24 * z}" r="${14 * z}" fill="#E2550B" opacity=".9"/>`;
        o += `<rect x="${kx + 46 * z}" y="${ky + 13 * z}" width="2" height="${22 * z}" fill="${koyu ? "#4A3A2E" : "#E5D8CA"}"/>`;
        o += ciz(a, kx + (68 - 14) * z, ky + (24 - 14) * z, 28 * z);
        o += `<rect x="${kx + 90 * z}" y="${ky + 13 * z}" width="2" height="${22 * z}" fill="${koyu ? "#4A3A2E" : "#E5D8CA"}"/>`;
        o += `<circle cx="${kx + 112 * z}" cy="${ky + 24 * z}" r="${14 * z}" fill="${koyu ? "#4A3626" : "#F4D2B0"}"/>`;
        return o;
    };
    s += kaps(50, y + 70, sonuc[0], false) + kaps(500, y + 70, sonuc[3] ?? sonuc[0], false);
    s += `<rect x="930" y="${y + 50}" width="${W - 930}" height="190" fill="#17110D"/>` + kaps(960, y + 70, sonuc[2] ?? sonuc[0], true);
    y += 250;
    writeFileSync(onizleme, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${y}" viewBox="0 0 ${W} ${y}">${s}</svg>`);
    console.log("önizleme:", onizleme, `${W}x${y}`);
}
