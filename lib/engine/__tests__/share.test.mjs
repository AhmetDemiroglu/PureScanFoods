// Sonuç paylaşımı: herkese açık veriye kişisel bilgi girmez, web sayfası kaçışlanır, bağlantı kodu iki tarafta aynıdır.
import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, factsOf } from "../facts.ts";
import { buildDecision, legacyFields } from "../decision.ts";
import { computeProductScore } from "../productScore.ts";
import { buildSharePayload, parseShareData, shareCodeFrom, SHARE_CODE_RE } from "../../sharePayload.ts";
import {
    checkSharePayload, codeFromSegment, newShareCode, renderMissingPage, renderSharePage, slugify, shareUrl,
    SHARE_CODE_RE as SERVER_CODE_RE, SHARE_MAX_BYTES, shareCardUrl,
} from "../../../functions/src/share.ts";
import { buildCardSvg, cardDrawable } from "../../../functions/src/shareCard.ts";
import { makeT, aiResult, ing } from "./_helpers.mjs";

const t = makeT("tr");
const ingredients = [
    ing("Hurma", "Dates", "plant", { tags: ["dried_fruit", "carb_dense"] }),
    ing("Badem", "Almonds", "plant", { allergens: ["TREE_NUTS"], tags: ["nut"] }),
    ing("Şeker", "Sugar"),
];
const table = { basis: "per_100g", energy_kcal: 380, fat: 12, saturated_fat: 1.2, carbohydrates: 62, sugar: 50, fiber: 7, protein: 6, salt: 0.05 };

/** Sonuç ekranındaki `data` nesnesi: kişisel karar taşıyan eski alanlar ve hesap bilgisi de üstünde. */
function resultData() {
    const ai = aiResult({ name: "Hurmalı Bar", ingredients, table, nova: 3 });
    const facts = buildFacts({ ai, method: "camera" });
    const members = [
        { id: "main_user", name: "Zeynepnur", profile: { diet: "KETO", allergens: ["TREE_NUTS"], lifeStage: "ADULT" } },
        { id: "m2", name: "Kerimcan", profile: { diet: "VEGAN", allergens: [], lifeStage: "CHILD_3_12" } },
    ];
    const decision = buildDecision(facts, members, t);
    const data = {
        product: { name: "Hurmalı Bar", brand: "Marka", category: "general", isFood: true, image_url: "https://example.test/u/UID123/p.jpg" },
        details: { ...ai.details, nutritional_highlights: decision.highlights, private_note: "Zeynepnur icin not" },
        composition: [{ display_name: "Hurma", type: "fruit", percent_min: 50, percent_max: 70, source: "order_estimate" }],
        facts,
        engineVersion: 5,
        scanId: "SCAN_ID_123",
        imageUrl: "https://storage.test/scans/UID123/1.jpg",
        generatedImageUrl: "https://storage.test/generated/UID123/2.jpg",
    };
    Object.assign(data, legacyFields(facts, decision));
    return { data, facts, decision };
}

test("Paylaşım verisi beyaz listedir: aile, profil, kişisel karar, fotoğraf ve hesap kimliği gitmez", () => {
    const { data, facts, decision } = resultData();
    // Ön koşul: kişisel karar gerçekten sonuç nesnesinin üstünde duruyor (test boşa geçmesin).
    assert.ok(decision.owner && decision.owner.status !== "none");
    assert.ok(JSON.stringify(data).includes(decision.owner.title));
    assert.ok(data.keto_analysis.reasoning.length > 0);

    const pub = buildDecision(facts, [], t);
    const payload = buildSharePayload({ data, facts, product: pub.product, highlights: pub.highlights, lang: "tr-TR", name: "Hurmalı Bar", brand: "Marka" });
    const json = JSON.stringify(payload);
    for (const secret of ["Zeynepnur", "Kerimcan", "UID123", "SCAN_ID_123", "KETO", "VEGAN", "keto_analysis", "scores", "generatedImageUrl", "imageUrl", "image_url", "private_note", "nutritional_highlights"]) {
        assert.ok(!json.includes(secret), `paylaşım verisinde "${secret}" var`);
    }
    assert.ok(!json.includes(data.keto_analysis.reasoning), "diyet gerekçesi sızdı");
    assert.deepEqual(Object.keys(payload.data).sort(), ["composition", "details", "engineVersion", "facts", "product"]);
    assert.equal(payload.lang, "tr");
    assert.equal(payload.summary.score, pub.product.score);
    assert.equal(payload.summary.kind, "food");
});

test("Paylaşılan veri alıcıda aynı ürün puanını verir; bozuk veri reddedilir", () => {
    const { data, facts } = resultData();
    const pub = buildDecision(facts, [], t);
    const payload = buildSharePayload({ data, facts, product: pub.product, highlights: pub.highlights, lang: "en", name: "Hurmalı Bar", brand: "Marka" });
    const checked = checkSharePayload(JSON.parse(JSON.stringify(payload)));
    assert.equal(checked.ok, true);
    const served = { v: 1, lang: checked.doc.lang, data: JSON.parse(checked.doc.dataJson) };
    const parsed = parseShareData(served);
    assert.ok(parsed);
    assert.equal(computeProductScore(factsOf(parsed)).score, computeProductScore(facts).score);
    assert.equal(buildDecision(factsOf(parsed), [], t).owner?.status ?? "none", "none");

    assert.equal(parseShareData(null), null);
    assert.equal(parseShareData({ data: {} }), null);
    assert.equal(parseShareData({ data: { facts: { v: 3, ingredients: [] }, product: {}, details: { ingredients: [] } } }), null);
    assert.equal(parseShareData({ data: { facts: { v: 5, ingredients: [], nutrition: { per100: {} } }, product: {}, details: {} } }), null);
});

test("Sunucu denetimi: bilinmeyen alan saklanmaz, büyük ve bozuk veri reddedilir", () => {
    const { data, facts } = resultData();
    const pub = buildDecision(facts, [], t);
    const payload = buildSharePayload({ data, facts, product: pub.product, highlights: pub.highlights, lang: "tr", name: "Hurmalı Bar", brand: "Marka" });
    // Eski ya da değiştirilmiş bir istemci kişisel alan gönderse de saklanmaz.
    const tampered = JSON.parse(JSON.stringify(payload));
    tampered.data.scores = { compatibility: { verdict: "GIZLI_KARAR" } };
    tampered.data.keto_analysis = { reasoning: "GIZLI_GEREKCE" };
    tampered.summary.score = 9999;
    const c = checkSharePayload(tampered);
    assert.equal(c.ok, true);
    assert.ok(!c.doc.dataJson.includes("GIZLI"));
    assert.equal(c.doc.summary.score, 100);
    assert.equal(c.doc.slug, "hurmali-bar");
    assert.deepEqual(c.doc.ingredients, ["Hurma", "Badem", "Şeker"]);

    const big = JSON.parse(JSON.stringify(payload));
    big.data.details.ingredients_full_text = "x".repeat(SHARE_MAX_BYTES + 10);
    assert.deepEqual(checkSharePayload(big), { ok: false, reason: "too_large" });
    assert.deepEqual(checkSharePayload({ v: 2 }), { ok: false, reason: "invalid" });
    assert.deepEqual(checkSharePayload({ v: 1, data: { facts: { v: 5 } } }), { ok: false, reason: "invalid" });
    assert.deepEqual(checkSharePayload(null), { ok: false, reason: "invalid" });
});

test("Web sayfası: kullanıcıdan gelen her metin kaçışlanır, sayfada betik ve tire yok", () => {
    const { data, facts } = resultData();
    const pub = buildDecision(facts, [], t);
    const payload = buildSharePayload({ data, facts, product: pub.product, highlights: pub.highlights, lang: "tr", name: "x", brand: "y" });
    payload.name = `<script>alert(1)</script>"><img src=x onerror=alert(2)>`;
    payload.brand = `</p><script>brand()</script>`;
    payload.summary.cons = [`"><svg onload=alert(3)>`, "Eklenmiş şeker ilk sırada"];
    payload.data.facts.ingredients[0].name = `<b onmouseover=alert(4)>Hurma</b>`;
    const c = checkSharePayload(payload);
    assert.equal(c.ok, true);
    const html = renderSharePage(c.doc, "k7qm2xpa");
    assert.ok(!/<script/i.test(html), "sayfada script etiketi var");
    assert.ok(!/<img src=x/i.test(html) && !/<svg onload/i.test(html) && !/<b onmouseover/i.test(html));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(html.includes(`href="purescanfoods://s/k7qm2xpa"`));
    assert.ok(html.includes(`<meta property="og:image" content="https://purescan-foods.web.app/og/k7qm2xpa.png?v=1">`));
    assert.ok(html.includes(`<meta name="robots" content="noindex">`));
    assert.ok(!/[—–]/.test(html), "sayfada uzun tire var");
    for (const lang of ["tr", "en", "es"]) {
        assert.ok(!/[—–]/.test(renderSharePage({ ...c.doc, lang }, "k7qm2xpa")));
        assert.ok(!/<script/i.test(renderMissingPage(lang)));
    }
    // Takviye: puan yok, kadranda ad yazar.
    const sup = renderSharePage({ ...c.doc, name: "Balık yağı", summary: { ...c.doc.summary, kind: "supplement", score: null } }, "k7qm2xpa");
    assert.ok(sup.includes("Takviye") && !sup.includes("/100</text>"));
});

test("Bağlantı: okunur ad ve kısa kod; kod kuralı uygulamada ve sunucuda aynı", () => {
    assert.equal(SHARE_CODE_RE.source, SERVER_CODE_RE.source);
    for (let i = 0; i < 300; i++) assert.match(newShareCode(), SHARE_CODE_RE);
    assert.equal(slugify("Hurmalı Çikolata %70 Kakao"), "hurmali-cikolata-70-kakao");
    assert.equal(slugify("ŞEKERSİZ Öğün İÇECEĞİ"), "sekersiz-ogun-icecegi");
    assert.equal(slugify("  ***  "), "urun");
    assert.ok(slugify("a".repeat(30) + " " + "b".repeat(30)).length <= 40);
    assert.equal(shareUrl("hurmali-bar", "k7qm2xpa"), "https://purescan-foods.web.app/s/hurmali-bar-k7qm2xpa");
    assert.equal(shareCodeFrom("hurmali-bar-k7qm2xpa"), "k7qm2xpa");
    assert.equal(shareCodeFrom(["Hurmali-Bar-K7QM2XPA"]), "k7qm2xpa");
    assert.equal(shareCodeFrom("k7qm2xpa"), "k7qm2xpa");
    assert.equal(shareCodeFrom("hurmali-bar"), null);
    assert.equal(shareCodeFrom("../../etc/passwd"), null);
    assert.equal(shareCodeFrom(undefined), null);
    assert.equal(codeFromSegment("hurmali-bar-k7qm2xpa"), "k7qm2xpa");
    assert.equal(codeFromSegment("k7qm2xp0"), null);
});

// Testte yazı ölçümü yaklaşık: sunucuda gömülü yazı tipiyle ölçülür (functions/src/shareCardPng.ts).
const roughMeasure = (text, _family, size) => text.length * size * 0.56;
const cardDoc = (over = {}) => ({
    lang: "tr", name: "Hurma ve Fındıklı Meyve Barı", brand: "Örnek Marka", slug: "hurma-ve-findikli-meyve-bari",
    summary: { score: 60, kind: "food", confidence: "measured", nutrition: 40, ingredient: 90, grade: "C", nova: 3, cons: [], pros: [] },
    ingredients: [], dataJson: "{}", ...over,
});
const card = (over) => buildCardSvg(cardDoc(over), { measure: roughMeasure, icon: "data:image/png;base64,AAAA" });

test("Paylaşım kartı: ürün adı, marka, puan ve düzey kartta; sayfa etiketleri ürüne özel görseli gösterir", () => {
    const svg = card();
    assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"));
    for (const piece of ["PureScan Foods", "ÖRNEK MARKA", ">60<", "İyi", "ÜRÜN PUANI", "Nutri-Score C", "NOVA 3", "purescan-foods.web.app"]) {
        assert.ok(svg.includes(piece), piece);
    }
    assert.ok(svg.includes("Hurma ve Fındıklı") || svg.includes("Hurma ve"), "ürün adı satırlara bölünür");

    const html = renderSharePage(cardDoc(), "k7qm2xpa");
    assert.equal(shareCardUrl("k7qm2xpa"), "https://purescan-foods.web.app/og/k7qm2xpa.png?v=1");
    assert.ok(html.includes('<meta property="og:image" content="https://purescan-foods.web.app/og/k7qm2xpa.png?v=1">'));
    assert.ok(html.includes('<meta name="twitter:image" content="https://purescan-foods.web.app/og/k7qm2xpa.png?v=1">'));
    assert.ok(html.includes('<meta property="og:image:alt" content="Hurma ve Fındıklı Meyve Barı: Ürün puanı 60/100">'));
    assert.ok(html.includes('<meta name="robots" content="noindex">')); // paylaşılan sayfa aramaya açılmaz
});

test("Paylaşım kartı: ürün adından SVG'ye öğe ya da dosya yolu sızmaz", () => {
    const svg = card({
        name: 'Bar"/><image href="file:///etc/passwd" x="0"/><text>',
        brand: "</text><script>alert(1)</script>&amp;",
    });
    assert.ok(svg);
    assert.equal((svg.match(/<image /g) || []).length, 1, "tek görsel uygulama simgesidir");
    assert.ok(!/file:\/\//.test(svg.replace(/&[a-z#0-9]+;/g, "")) || !svg.includes('href="file:'));
    assert.ok(!svg.includes('href="file:'));
    assert.ok(!svg.includes("<script"));
    assert.ok(svg.includes("&lt;image") || svg.includes("&lt;"));
    // Denetim karakterleri silinir.
    assert.ok(!/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(card({ name: "Bar\u0000\u0007 adı" })));
});

test("Paylaşım kartı: uzun ad en çok üç satır, puansız ve takviye ürün çizilir, çizilemeyen yazı genel karta düşer", () => {
    const uzun = card({ name: "Çikolata Kaplı Fındıklı Bademli Yer Fıstıklı Hindistan Cevizli Glutensiz Vegan Protein Barı Ekstra Büyük Aile Boyu Ekonomik Paket", brand: "" });
    const nameLines = (uzun.match(/font-family="DM Serif Display" font-size="(74|64|54|46)"/g) || []).length;
    assert.ok(nameLines >= 1 && nameLines <= 3, String(nameLines));
    assert.ok(uzun.includes("\u2026"), "sığmayan ad üç noktayla biter");

    const puansiz = card({ summary: { ...cardDoc().summary, score: null, grade: null, nova: null } });
    assert.ok(puansiz.includes(">?<") && !puansiz.includes("Nutri-Score"));
    const takviye = card({ summary: { ...cardDoc().summary, score: null, kind: "supplement" } });
    assert.ok(takviye.includes(">Takviye<") && !takviye.includes("ÜRÜN PUANI") && !takviye.includes("Nutri-Score"));

    assert.equal(cardDrawable(cardDoc({ name: "Шоколад" })), false);
    assert.equal(card({ name: "Шоколад" }), null);
    assert.equal(card({ name: "巧克力" }), null);
});
