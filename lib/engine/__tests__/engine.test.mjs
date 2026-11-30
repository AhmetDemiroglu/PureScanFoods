// node --experimental-strip-types --import ./lib/engine/__tests__/_register.mjs --test lib/engine/__tests__/*.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, migrateLegacy, factsOf, applyNutritionTable } from "../facts.ts";
import { buildDecision, legacyFields } from "../decision.ts";
import { evaluateProfile } from "../profileRules.ts";
import { computeProductScore } from "../productScore.ts";
import { computeNutriScore } from "../nutriscore.ts";
import { makeT, aiResult, ing } from "./_helpers.mjs";
import { balikYagiInput } from "./_supplementFixtures.mjs";

const t = makeT("tr");
const ALL_DIETS = ["VEGAN", "VEGETARIAN", "PESCATARIAN", "KETO", "LOW_CARB", "PALEO", "WHOLE30", "MEDITERRANEAN", "DUKAN", "ATKINS", "GLUTEN_FREE", "LACTOSE_FREE", "DAIRY_FREE", "SUGAR_FREE", "LOW_SODIUM", "HALAL", "KOSHER", "RAW_FOOD", "FODMAP"];
const ALL_ALLERGENS = ["GLUTEN", "CRUSTACEANS", "EGGS", "FISH", "PEANUTS", "SOYBEANS", "MILK", "TREE_NUTS", "CELERY", "MUSTARD", "SESAME", "SULPHITES", "LUPIN", "MOLLUSCS", "CORN", "NIGHTSHADES", "COCONUT", "BANANA", "AVOCADO", "KIWI", "LATEX_FRUITS", "NICKEL"];
const ALL_STAGES = ["INFANT_0_6", "INFANT_6_12", "TODDLER_1_3", "CHILD_3_12", "TEEN", "ADULT", "ELDERLY", "PREGNANT", "BREASTFEEDING"];

const hurmaIngredients = [
    ing("Hurma", "Dates", "plant", { tags: ["dried_fruit", "carb_dense"] }),
    ing("Badem", "Almonds", "plant", { allergens: ["TREE_NUTS"], tags: ["nut"] }),
];
const hurmaNoTable = () => buildFacts({ ai: aiResult({ name: "Hurmalı bar", ingredients: hurmaIngredients }), method: "camera" });
const hurmaEstimate = () => buildFacts({
    ai: aiResult({ name: "Hurmalı bar", ingredients: hurmaIngredients, estimate: { energy_kcal: 300, fat: 6, saturated_fat: 0.6, carbohydrates: 65, sugar: 55, fiber: 7, protein: 4, salt: 0.02 }, fruitVeg: 95 }),
    method: "camera",
});
const hurmaTable = () => buildFacts({
    ai: aiResult({ name: "Hurmalı bar", ingredients: hurmaIngredients, table: { basis: "per_100g", energy_kcal: 300, fat: 6, saturated_fat: 0.6, carbohydrates: 75, sugar: 63, fiber: 7, protein: 4, salt: 0.02 } }),
    method: "camera",
});

/* ───────────── Zorunlu regresyon: hurma ───────────── */
test("HURMA: düşük karb, besin tablosu yok -> dikkat, puan <= 59, 100 ve Uyumlu çıkamaz", () => {
    for (const f of [hurmaNoTable(), hurmaEstimate()]) {
        const r = evaluateProfile(f, { diet: "LOW_CARB", allergens: [] }, t);
        assert.equal(r.status, "caution", r.summary);
        assert.ok(r.score != null && r.score <= 59, `puan ${r.score}`);
        assert.notEqual(r.title, t("results.analysis.status.safe"));
        assert.match(r.summary, /tahmin/i);
    }
});

test("HURMA: düşük karb, tablo var (75 g) -> uygun değil, puan <= 19", () => {
    const r = evaluateProfile(hurmaTable(), { diet: "LOW_CARB", allergens: [] }, t);
    assert.equal(r.status, "violated");
    assert.ok(r.score <= 19);
    assert.match(r.summary, /68 g net/); // 75 - 7 lif
});

test("HURMA: keto, Atkins, şekersiz, az tuzlu tablo yokken hiçbiri uygun değil", () => {
    const f = hurmaNoTable();
    for (const diet of ["KETO", "ATKINS", "SUGAR_FREE", "LOW_SODIUM", "DUKAN"]) {
        const r = evaluateProfile(f, { diet, allergens: [] }, t);
        assert.notEqual(r.status, "satisfied", `${diet}: ${r.summary}`);
    }
});

/* ───────────── Değişmezler: her sabit veri x her profil ───────────── */
const FIXTURES = () => [hurmaNoTable(), hurmaEstimate(), hurmaTable(),
    buildFacts({ ai: aiResult({ ingredients: [ing("Su", "Water", "mineral")], category: "water" }), method: "text" }),
    buildFacts({ ai: aiResult({ ingredients: [ing("Süt", "Milk", "animal", { allergens: ["MILK"], tags: ["dairy"] }), ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] })], complete: false }), method: "camera" }),
    migrateLegacy({ product: { name: "Eski" }, details: { ingredients: [{ display_name: "Yulaf", technical_name: "Oats" }] }, scores: { safety: { value: 62 } } }),
    buildFacts(balikYagiInput()),
];
const PROFILES = [
    ...ALL_DIETS.map((diet) => ({ diet, allergens: [] })),
    ...ALL_ALLERGENS.map((a) => ({ diet: null, allergens: [a] })),
    ...ALL_STAGES.map((s) => ({ diet: null, allergens: [], lifeStage: s })),
];

test("Değişmez: metin 'uygun değil' derken puan 59'u geçemez; bilinmiyorsa sayı yok; renk durumdan", () => {
    for (const f of FIXTURES()) {
        for (const p of PROFILES) {
            const r = evaluateProfile(f, p, t);
            if (r.status === "violated" || r.status === "caution") assert.ok(r.score != null && r.score <= 59, JSON.stringify({ p, s: r.score }));
            if (r.status === "unknown" || r.status === "none") assert.equal(r.score, null);
            if (r.status === "satisfied") {
                assert.equal(r.score, 100);
                for (const rule of r.rules) assert.notEqual(rule.basis, "none");
            }
            assert.ok(!r.summary.includes("[missing:"), r.summary);
            for (const rule of r.rules) assert.ok(!rule.message.includes("[missing:") && !rule.message.includes("{{"), rule.message);
        }
    }
});

test("Değişmez: tahmine dayalı miktar kuralı asla 'uygun' değil", () => {
    for (const diet of ["KETO", "LOW_CARB", "ATKINS", "LOW_SODIUM"]) {
        const f = buildFacts({ ai: aiResult({ ingredients: [ing("Peynir", "Cheese", "animal", { allergens: ["MILK"], tags: ["dairy"] })], estimate: { energy_kcal: 350, carbohydrates: 1, sugar: 0.5, fat: 28, saturated_fat: 18, protein: 25, salt: 0.1 } }), method: "camera" });
        const r = evaluateProfile(f, { diet, allergens: [] }, t);
        assert.notEqual(r.status, "satisfied", `${diet}: ${r.summary}`);
    }
});

/* ───────────── Alerjen ve beyanlar ───────────── */
test("Çoğul adlar: 'Eggs', 'Peanuts', 'Oats' sözlükte yakalanır (yapay zeka işaretlemese bile)", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Eggs", "Eggs", "animal"), ing("Peanuts", "Peanuts", "plant"), ing("Oats", "Oats", "plant")] }), method: "text" });
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["EGGS"] }, t).status, "violated");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["PEANUTS"] }, t).status, "violated");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["GLUTEN"] }, t).status, "violated");
});

test("'Eser miktarda fıstık içerebilir' -> fıstık alerjisinde dikkat", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Kakao", "Cocoa", "plant")], statements: { contains: [], may_contain: [], raw: ["Eser miktarda yer fıstığı içerebilir."] } }), method: "camera" });
    const r = evaluateProfile(f, { diet: null, allergens: ["PEANUTS"] }, t);
    assert.equal(r.status, "caution");
    assert.match(r.summary, /eser/i);
});

test("İz uyarısı yapay zeka beyan alanını boş bıraksa da içerik metninden yakalanır", () => {
    const fullText = "Hurma ezmesi (%70), badem (%25), kakao, tuz. Eser miktarda yer fistigi icerebilir.";
    const f = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, fullText }), method: "text" });
    assert.ok(f.statements.mayContain.includes("PEANUTS"));
    const r = evaluateProfile(f, { diet: null, allergens: ["PEANUTS"] }, t);
    assert.equal(r.status, "caution");
    const g = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, fullText: "Hurma, badem" }), method: "text", extraStatements: [fullText] });
    assert.ok(g.statements.mayContain.includes("PEANUTS"));
    // İçerik listesindeki sıradan bir cümle beyan sayılmaz
    assert.deepEqual(buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, fullText: "İçindekiler: hurma, badem." }), method: "text" }).statements.contains, []);
});

test("OFF iz etiketi ve alerjen etiketi beyan sayılır", () => {
    const off = { ingredients: "Kakao", allergens_tags: ["en:milk"], traces_tags: ["en:nuts"], nutriments: {} };
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Kakao", "Cocoa", "plant")] }), off, method: "barcode" });
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["MILK"] }, t).status, "violated");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["TREE_NUTS"] }, t).status, "caution");
});

test("Hindistan cevizi sütü süt alerjisinde ihlal sayılmaz; tam liste + sınıflandırma ile uygun", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Hindistan cevizi sütü", "Coconut milk", "plant"), ing("Su", "Water", "mineral")] }), method: "text" });
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["MILK"] }, t).status, "satisfied");
});

test("Eksik etiket: içerik listesi yarım -> içerik kuralları bilinmiyor, ihlal varsa yine ihlal", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Su", "Water", "mineral")], complete: false }), method: "camera" });
    assert.equal(evaluateProfile(f, { diet: "VEGAN", allergens: [] }, t).status, "unknown");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["MILK"] }, t).status, "unknown");
    const g = buildFacts({ ai: aiResult({ ingredients: [ing("Süt", "Milk", "animal")], complete: false }), method: "camera" });
    assert.equal(evaluateProfile(g, { diet: "VEGAN", allergens: [] }, t).status, "violated");
});

test("Sınıflandırılmamış içerik (eski model yanıtı) 'uygun' üretmez", () => {
    const raw = aiResult({ ingredients: [{ display_name: "Su", technical_name: "Water" }] });
    const f = buildFacts({ ai: raw, method: "camera" });
    assert.equal(evaluateProfile(f, { diet: "VEGAN", allergens: [] }, t).status, "unknown");
});

/* ───────────── Çoklu kısıt ve aile ───────────── */
test("Çoklu kısıt: vegan + gluten + hamile -> en kötü kural kazanır, bulgular ayrı", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Buğday unu", "Wheat flour", "plant", { allergens: ["GLUTEN"], tags: ["gluten_grain", "refined_grain"] }), ing("Bal", "Honey", "animal", { tags: ["honey", "added_sugar"] })] }), method: "text" });
    const r = evaluateProfile(f, { diet: "VEGAN", allergens: ["GLUTEN"], lifeStage: "PREGNANT" }, t);
    assert.equal(r.status, "violated");
    assert.equal(r.rules.filter((x) => x.verdict === "violated").length, 2);
    assert.equal(r.rules.length, 3);
});

test("Aile: 3 üye, biri ihlal -> aile özeti ihlal ve üye adı, ortalama yok", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Süt", "Milk", "animal", { allergens: ["MILK"], tags: ["dairy"] })] }), method: "text" });
    const d = buildDecision(f, [
        { id: "main_user", name: "Ben", profile: { diet: null, allergens: ["EGGS"] } },
        { id: "a", name: "Elif", profile: { diet: null, allergens: ["MILK"] } },
        { id: "b", name: "Can", profile: { diet: null, allergens: [] } },
    ], t);
    assert.equal(d.family.status, "violated");
    assert.deepEqual(d.family.affected, ["Elif"]);
    assert.match(d.family.line, /Elif/);
    assert.equal(d.owner.status, "satisfied");
});

test("Profil değişimi: aynı facts, farklı profil -> farklı karar (önbellek yok)", () => {
    const f = hurmaTable();
    assert.equal(evaluateProfile(f, { diet: null, allergens: [] }, t).status, "none");
    assert.equal(evaluateProfile(f, { diet: "LOW_CARB", allergens: [] }, t).status, "violated");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["TREE_NUTS"] }, t).status, "violated");
});

/* ───────────── Besin tablosu: taban, birim, tutarlılık ───────────── */
test("Porsiyon tabanlı etiket: porsiyon gramı varsa 100 g'a çevrilir, yoksa ölçülmüş sayılmaz", () => {
    const base = { basis: "per_serving", energy_kcal: 150, fat: 5, saturated_fat: 1, carbohydrates: 20, sugar: 10, fiber: 2, protein: 6, salt: 0.3 };
    const a = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, table: { ...base, serving_grams: 50 } }), method: "camera" });
    assert.equal(a.nutrition.per100.carbs.value, 40);
    assert.equal(a.nutrition.per100.carbs.source, "label");
    const b = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, table: { ...base, serving_grams: null } }), method: "camera" });
    assert.ok(b.quality.includes("nutrition_serving_unknown"));
    assert.ok(!b.nutrition.per100.carbs || b.nutrition.per100.carbs.source === "estimate");
});

test("Tuz-sodyum, kJ-kcal dönüşümü ve tutarsız tablo", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, table: { basis: "per_100g", energy_kj: 1255, fat: 10, saturated_fat: 2, carbohydrates: 40, sugar: 5, fiber: 3, protein: 8, sodium_mg: 400 } }), method: "camera" });
    assert.equal(f.nutrition.per100.salt.value, 1);
    assert.ok(Math.abs(f.nutrition.per100.energyKcal.value - 300) < 1);
    const bad = buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, table: { basis: "per_100g", energy_kcal: 300, fat: 2, saturated_fat: 5, carbohydrates: 10, sugar: 30, protein: 5, salt: 0.1 } }), method: "camera" });
    assert.ok(bad.quality.includes("nutrition_inconsistent"));
    assert.equal(bad.nutrition.per100.sugar.source, "estimate");
});

test("Lifi karbonhidrata dahil eden veri (badem) tutarsız sayılmaz", () => {
    const off = { ingredients: "Badem", nutriments: { "energy-kcal_100g": 579, "fat_100g": 49.9, "saturated-fat_100g": 3.8, "carbohydrates_100g": 21.6, "sugars_100g": 4.4, "fiber_100g": 12.5, "proteins_100g": 21.2, "salt_100g": 0 } };
    const f = buildFacts({ ai: aiResult({ category: "nuts_seeds", ingredients: [ing("Badem", "Almonds", "plant", { allergens: ["TREE_NUTS"] })] }), off, method: "barcode" });
    assert.ok(!f.quality.includes("nutrition_inconsistent"));
    const s = computeProductScore(f);
    assert.equal(s.confidence, "measured");
    assert.equal(s.nutriscore.grade, "A");
});

test("OFF: eski kayıt notu, bilinmeyen değer 0 sayılmaz", () => {
    const off = { ingredients: "Su", last_modified_t: Date.UTC(2019, 0, 1) / 1000, nutriments: { "sugars_100g": 0 } };
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Su", "Water", "mineral")] }), off, method: "barcode", now: Date.UTC(2026, 10, 19) });
    assert.ok(f.quality.includes("off_stale"));
    assert.equal(f.nutrition.per100.sugar.value, 0);
    assert.equal(f.nutrition.per100.salt, undefined);
});

/* ───────────── Ürün puanı ───────────── */
test("Nutri-Score 2023: hurma C, su A, içecekte tatlandırıcı +4", () => {
    const ns = computeNutriScore("general", { energyKj: 1255, sugar: 63, satFat: 0.6, fat: 6, salt: 0.02, protein: 4, fiber: 7, fruitVeg: 100, sweetener: false });
    assert.equal(ns.negative, 18);
    assert.equal(ns.grade, "C");
    assert.equal(computeNutriScore("water", { energyKj: 0, sugar: 0, satFat: 0, fat: 0, salt: 0, protein: 0, fiber: 0, fruitVeg: 0, sweetener: false }).grade, "A");
    const diet = computeNutriScore("beverage", { energyKj: 4, sugar: 0, satFat: 0, fat: 0, salt: 0.01, protein: 0, fiber: 0, fruitVeg: 0, sweetener: true });
    assert.equal(diet.points, 4);
    assert.equal(diet.grade, "C");
});

test("Ürün puanı: tablo yoksa ve tahmin yoksa sayı yok; tahminle 'estimated'", () => {
    assert.equal(computeProductScore(hurmaNoTable()).score, null);
    assert.equal(computeProductScore(hurmaNoTable()).confidence, "unknown");
    const est = computeProductScore(hurmaEstimate());
    assert.equal(est.confidence, "estimated");
    // Tahminde beslenme bölümü sınıfın orta puanıdır (C = 50); içerik bölümü listeden kodla gelir.
    assert.equal(est.parts.nutrition, 50);
    assert.equal(est.score, Math.round(0.6 * est.parts.nutrition + 0.4 * est.parts.ingredient));
    const m = computeProductScore(hurmaTable());
    assert.equal(m.confidence, "measured");
    // Meyve oranı bilinmiyorsa Nutri-Score kuralı gereği 0 puan: hurma D sınıfına düşer.
    assert.equal(m.nutriscore.grade, "D");
});

test("Tek ceza: yapay tatlandırıcı katkı olarak bir kez sayılır, kelime cezası yok", () => {
    const f = buildFacts({ ai: aiResult({ category: "beverage", ingredients: [ing("Su", "Water", "mineral"), ing("Aspartam", "Aspartame", "synthetic", { tags: ["sweetener_artificial"] })], additives: [{ code: "E951", name: "Aspartam", risk: "Caution", description: "" }], table: { basis: "per_100ml", energy_kcal: 1, fat: 0, saturated_fat: 0, carbohydrates: 0, sugar: 0, fiber: 0, protein: 0, salt: 0.01 } }), method: "camera" });
    const s = computeProductScore(f);
    const item = (k) => s.ingredient.items.find((i) => i.key === k);
    assert.equal(item("additives").points, -5);
    // NOVA 4, tek işaret sınıfı (tatlandırıcı): taban ceza. Tatlandırıcı ayrıca bir kez daha cezalanmaz.
    assert.equal(item("processing").points, -20);
    assert.deepEqual(item("processing").markerClasses, ["sweetener"]);
    assert.equal(s.ingredient.score, 75);
});

test("Eski kayıt: sürümsüz miniData çökmez, saklı puan 'legacy' olarak taşınır", () => {
    const data = { product: { name: "Eski" }, details: { ingredients: [{ display_name: "Şeker", technical_name: "Sugar" }] }, scores: { safety: { value: 44 } }, nutrition_facts: { data_available: false } };
    const f = factsOf(data);
    assert.ok(f.quality.includes("legacy"));
    const d = buildDecision(f, [{ id: "main_user", name: "Ben", profile: { diet: "LOW_CARB", allergens: [] } }], t);
    assert.equal(d.product.score, 44);
    assert.equal(d.product.confidence, "legacy");
    assert.notEqual(d.owner.status, "satisfied");
});

test("Yeni kayıt eski okuyucuyla açılabilir (3.6.0 alanları dolu)", () => {
    const f = hurmaTable();
    const d = buildDecision(f, [{ id: "main_user", name: "Ben", profile: { diet: "LOW_CARB", allergens: [] } }], t);
    const legacy = legacyFields(f, d);
    // 3.6.0 product-result.tsx: const { product, scores } = data; scores.safety?.value
    assert.equal(typeof legacy.scores.safety.value, "number");
    assert.equal(typeof legacy.scores.compatibility.verdict, "string");
    assert.ok(Array.isArray(legacy.badges));
    assert.equal(legacy.keto_analysis.net_carb_estimate, "HIGH");
    assert.equal(legacy.nutrition_facts.carbohydrates, 75);
});

/* ───────────── Tekrarlanabilirlik ───────────── */
test("Aynı facts + profil + motor sürümü 100 koşuda bayt bayt aynı", () => {
    const f = hurmaEstimate();
    const members = [{ id: "main_user", name: "Ben", profile: { diet: "LOW_CARB", allergens: ["TREE_NUTS"], lifeStage: "PREGNANT" } }];
    const first = JSON.stringify(buildDecision(f, members, t));
    for (let i = 0; i < 100; i++) assert.equal(JSON.stringify(buildDecision(JSON.parse(JSON.stringify(f)), members, t)), first);
});

test("Üç dilde eksik çeviri anahtarı yok", () => {
    for (const lang of ["tr", "en", "es"]) {
        const tl = makeT(lang);
        for (const f of FIXTURES()) {
            for (const p of PROFILES) {
                const r = evaluateProfile(f, p, tl);
                for (const s of [r.title, r.summary, ...r.rules.map((x) => x.message)]) assert.ok(!s.includes("[missing:") && !s.includes("{{"), `${lang}: ${s}`);
            }
            const d = buildDecision(f, [{ id: "main_user", name: "A", profile: { diet: "VEGAN", allergens: ["MILK"] } }, { id: "b", name: "B", profile: { diet: null, allergens: ["MILK"] } }], tl);
            for (const s of [...d.highlights.pros, ...d.highlights.cons, d.family.line || ""]) assert.ok(!s.includes("[missing:") && !s.includes("{{"), `${lang}: ${s}`);
        }
    }
});

/* ───────────── 4.0.1: aroma, kuruyemiş kümesi, döküm ───────────── */
const findikKremasi = (extra = {}) => buildFacts({
    ai: aiResult({
        ingredients: [
            ing("Fındık", "Hazelnuts", "plant", { allergens: ["TREE_NUTS"], tags: ["nut"], percent: 47 }),
            ing("Hurma", "Dates", "plant", { tags: ["dried_fruit"] }),
            ing("Tam yağlı süt tozu", "Whole milk powder", "animal", { allergens: ["MILK"], tags: ["dairy"] }),
            ing("Doğal vanilya aroması", "Natural vanilla flavoring", "plant", { tags: ["flavoring"] }),
        ],
        nova: 4,
        table: { basis: "per_100g", energy_kcal: 560, fat: 41, saturated_fat: 9, carbohydrates: 30, sugar: 22, fiber: 12, protein: 11, salt: 0.1 },
        ...extra,
    }),
    method: "camera",
});

test("Doğal aroma tek başına NOVA 4 yapmaz; yapay aroma ve emülgatör yapar", () => {
    assert.equal(findikKremasi().nova.group, 3);
    const yapay = buildFacts({ ai: aiResult({ ingredients: [ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] }), ing("Yapay aroma", "Artificial flavoring", "synthetic", { tags: ["flavoring"] })], nova: 4 }), method: "text" });
    assert.equal(yapay.nova.group, 4);
    const lesitin = buildFacts({ ai: aiResult({ ingredients: [ing("Kakao", "Cocoa", "plant"), ing("Lesitin", "Soy lecithin", "plant", { tags: ["emulsifier"] })], nova: 3 }), method: "text" });
    assert.equal(lesitin.nova.group, 4);
});

test("İlk içeriği %40+ kuruyemiş olan krema kuruyemiş kümesinde; şekeri ilk sırada olan genel kümede", () => {
    const f = findikKremasi();
    assert.equal(f.nsGroup, "fat_nut");
    const s = computeProductScore(f);
    assert.ok(s.score >= 40, String(s.score));
    const sekerli = buildFacts({ ai: aiResult({ ingredients: [ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] }), ing("Fındık", "Hazelnuts", "plant", { tags: ["nut"], percent: 13 })] }), method: "text" });
    assert.equal(sekerli.nsGroup, "general");
    const azFindik = buildFacts({ ai: aiResult({ ingredients: [ing("Fındık", "Hazelnuts", "plant", { tags: ["nut"], percent: 30 }), ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] })] }), method: "text" });
    assert.equal(azFindik.nsGroup, "general");
});

test("Döküm: bileşen puanları toplamı Nutri-Score puanını, parçalar ürün puanını verir", () => {
    for (const f of [findikKremasi(), hurmaTable(), hurmaEstimate()]) {
        const s = computeProductScore(f);
        const ns = s.nutriscore;
        const neg = ns.components.filter((c) => c.kind === "neg" && c.counted).reduce((a, c) => a + c.points, 0);
        const pos = ns.components.filter((c) => c.kind === "pos" && c.counted).reduce((a, c) => a + c.points, 0);
        assert.equal(neg - pos, ns.points);
        assert.equal(s.ingredient.score, Math.max(0, 100 + s.ingredient.items.reduce((a, i) => a + i.points, 0)));
        assert.equal(s.parts.ingredient, s.ingredient.score);
        assert.equal(s.weights.nutrition + s.weights.ingredient, 1);
        assert.equal(Math.round(Math.max(5, Math.min(100, s.weights.nutrition * s.parts.nutrition + s.weights.ingredient * s.parts.ingredient))), s.score);
    }
});

test("İçerik notu: işaretlenen her içeriğin nedeni var, işaretlenmeyenin yok", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] }), ing("Süt", "Milk", "animal", { allergens: ["MILK"], tags: ["dairy"] }), ing("Su", "Water", "mineral")] }), method: "text" });
    const d = buildDecision(f, [{ id: "main_user", name: "Ben", profile: { diet: null, allergens: ["MILK"] } }], t);
    assert.deepEqual(d.ingredientRisk, ["Medium", "High", "Safe"]);
    assert.ok(d.ingredientNotes[0].length > 0 && d.ingredientNotes[1].length > 0);
    assert.equal(d.ingredientNotes[2].length, 0);
    for (const n of d.ingredientNotes.flat()) assert.ok(!n.includes("[missing:"), n);
});

test("Tahmini besin değeri oynasa da aynı sınıfta puan aynı kalır", () => {
    const mk = (e) => computeProductScore(buildFacts({ ai: aiResult({ ingredients: hurmaIngredients, estimate: e, fruitVeg: 70 }), method: "text" }));
    const a = mk({ energy_kcal: 300, fat: 8, saturated_fat: 0.8, carbohydrates: 55, sugar: 30, fiber: 8, protein: 6, salt: 0.1 });
    const b = mk({ energy_kcal: 330, fat: 10, saturated_fat: 0.9, carbohydrates: 52, sugar: 33, fiber: 7.5, protein: 6, salt: 0.1 });
    assert.equal(a.nutriscore.grade, b.nutriscore.grade);
    assert.notEqual(a.nutriscore.points, b.nutriscore.points);
    assert.equal(a.score, b.score);
});

test("NOVA yalnız yükselir: OFF 3 dese de lesitin varsa 4; kayıtlı facts de güncel kuralla okunur", () => {
    const ai = aiResult({ ingredients: [ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] }), ing("Lesitin", "Lecithin", "plant", { tags: ["emulsifier"] })] });
    const f = buildFacts({ ai, off: { ingredients: "Şeker, lesitin", nova_group: 3, nutriments: {} }, method: "barcode" });
    assert.equal(f.nova.group, 4);
    const stored = { ...f, nova: { group: 3, source: "off" } };
    assert.equal(factsOf({ facts: stored }).nova.group, 4);
    const sade = buildFacts({ ai: aiResult({ ingredients: [ing("Süt", "Milk", "animal")] }), off: { ingredients: "Süt", nova_group: 1, nutriments: {} }, method: "barcode" });
    assert.equal(sade.nova.group, 1);
});

test("Yapay zekanın tek başına verdiği etiket NOVA 4 yapmaz; dökümde işaretin adı görünür", () => {
    const yanlis = buildFacts({ ai: aiResult({ nova: 4, ingredients: [
        ing("Fındık", "Hazelnuts", "plant", { tags: ["nut"], percent: 47 }),
        ing("Hindiba kökü lifi", "Chicory root fiber", "plant", { tags: ["thickener", "emulsifier"] }),
        ing("Shea yağı", "Shea butter", "plant", { tags: ["emulsifier"] }),
        ing("Doğal vanilya aroması", "Natural vanilla flavoring", "plant", { tags: ["flavoring", "colorant"] }),
    ] }), method: "camera" });
    assert.equal(yanlis.nova.group, 3);
    const f = buildFacts({ ai: aiResult({ category: "beverage", ingredients: [ing("Su", "Water", "mineral"), ing("Lesitin", "Soy lecithin", "plant")], table: { basis: "per_100ml", energy_kcal: 10, fat: 0, saturated_fat: 0, carbohydrates: 2, sugar: 2, fiber: 0, protein: 0, salt: 0 } }), method: "camera" });
    const s = computeProductScore(f);
    assert.equal(s.nova, 4);
    assert.deepEqual(s.novaMarkers, ["Lesitin"]);
});

/* ───────────── 4.2.0: beslenme + içerik kalitesi, stevia, sonradan eklenen besin tablosu ───────────── */
const EST_CHOC = { energy_kcal: 545, fat: 34, saturated_fat: 18, carbohydrates: 50, sugar: 45, fiber: 4, protein: 8, salt: 0.2 };
const zuber = () => buildFacts({ ai: aiResult({ nova: 3, estimate: { ...EST_CHOC, sugar: 28, carbohydrates: 38, fiber: 9 }, fruitVeg: 20, ingredients: [
    ing("Kakao kitlesi", "Cocoa mass"), ing("Hurma", "Dates"), ing("Kakao yağı", "Cocoa butter"),
    ing("Tam yağlı süt tozu", "Whole milk powder", "animal", { allergens: ["MILK"] }), ing("Hindiba kökü lifi", "Chicory root fiber"),
    ing("Fındık", "Hazelnuts", "plant", { allergens: ["TREE_NUTS"], percent: 25 }),
] }), method: "camera" });
const sutluCikolata = () => buildFacts({ ai: aiResult({ nova: 4, estimate: EST_CHOC, fruitVeg: 0, ingredients: [
    ing("Şeker", "Sugar"), ing("Kakao yağı", "Cocoa butter"), ing("Tam yağlı süt tozu", "Whole milk powder", "animal", { allergens: ["MILK"] }),
    ing("Kakao kitlesi", "Cocoa mass"), ing("Soya lesitini", "Soy lecithin", "plant", { allergens: ["SOYBEANS"] }), ing("Vanilin", "Vanillin", "synthetic"),
] }), method: "camera" });

test("Aynı beslenme sınıfında içerik fark yaratır: hurmalı katkısız çikolata şekerli sütlü çikolatadan belirgin yüksek", () => {
    const a = computeProductScore(zuber()), b = computeProductScore(sutluCikolata());
    assert.equal(a.nutriscore.grade, "E");
    assert.equal(b.nutriscore.grade, "E");
    assert.equal(a.parts.nutrition, b.parts.nutrition);
    assert.equal(a.ingredient.score, 90);  // yalnız NOVA 3
    assert.equal(b.ingredient.score, 37);  // şeker ilk içerik (-35), NOVA 4 iki işaret sınıfı (-28)
    assert.ok(a.score - b.score >= 15, `${a.score} / ${b.score}`);
    assert.ok(a.score >= 40 && b.score <= 30, `${a.score} / ${b.score}`);
});

test("İşlenmişlik cezası işaret sınıfı sayısıyla kademelenir, tek lesitin en ağır cezayı almaz", () => {
    const mk = (extra) => computeProductScore(buildFacts({ ai: aiResult({ nova: 3, ingredients: [ing("Kakao", "Cocoa"), ing("Tuz", "Salt"), ...extra] }), method: "text" })).ingredient;
    const p = (iq) => iq.items.find((i) => i.key === "processing").points;
    assert.equal(p(mk([])), -10);
    assert.equal(p(mk([ing("Lesitin", "Soy lecithin")])), -20);
    assert.equal(p(mk([ing("Lesitin", "Soy lecithin"), ing("Vanilin", "Vanillin")])), -28);
    assert.equal(p(mk([ing("Lesitin", "Soy lecithin"), ing("Vanilin", "Vanillin"), ing("Aspartam", "Aspartame"), ing("Tartrazin", "Tartrazine"), ing("Maltodekstrin", "Maltodextrin")])), -40);
    // Doğal aroma tek başına işaret değildir; başka işaret varsa sayıya girer.
    assert.equal(p(mk([ing("Doğal aroma", "Natural flavoring")])), -10);
    assert.equal(p(mk([ing("Lesitin", "Soy lecithin"), ing("Doğal aroma", "Natural flavoring")])), -28);
});

test("Eklenmiş şeker: sıraya ya da basılı orana göre; meyvenin kendi şekeri ve yapay zekanın tek başına etiketi sayılmaz", () => {
    const sugar = (ings) => computeProductScore(buildFacts({ ai: aiResult({ nova: 1, ingredients: ings }), method: "text" })).ingredient.items.find((i) => i.key === "addedSugar");
    assert.equal(sugar([ing("Şeker", "Sugar"), ing("Kakao", "Cocoa")]).points, -35);
    assert.equal(sugar([ing("Yulaf", "Oats"), ing("Bal", "Honey")]).points, -15);
    assert.equal(sugar([ing("Yulaf", "Oats"), ing("Fındık", "Hazelnuts"), ing("Kakao", "Cocoa"), ing("Glikoz şurubu", "Glucose syrup")]).points, -8);
    assert.equal(sugar([ing("Yulaf", "Oats"), ing("Fındık", "Hazelnuts"), ing("Kakao", "Cocoa"), ing("Şeker", "Sugar", "plant", { percent: 30 })]).points, -35);
    // Su sıra hesabında sayılmaz: içecekte sudan sonra gelen şeker ilk içerik sayılır, ekranda paketteki sıra yazar.
    const cola = sugar([ing("Su", "Water", "mineral"), ing("Şeker", "Sugar"), ing("Aroma", "Flavoring", "either")]);
    assert.equal(cola.points, -35);
    assert.equal(cola.position, 2);
    // Ürünün tamamı eklenmiş şeker: en ağır ceza.
    assert.equal(sugar([ing("Şeker", "Sugar")]).points, -60);
    assert.equal(sugar([ing("Bal", "Honey")]).points, -60);
    assert.equal(sugar([ing("Su", "Water", "mineral"), ing("Glikoz şurubu", "Glucose syrup")]).points, -60);
    assert.equal(sugar([ing("Hurma", "Dates", "plant", { tags: ["added_sugar"] }), ing("Fındık", "Hazelnuts")]), undefined);
});

test("Sıralama: saf şeker zayıf bantta kalır ve hurmalı katkısız çikolatanın altındadır", () => {
    const sugar = computeProductScore(buildFacts({
        ai: aiResult({ nova: 2, ingredients: [ing("Şeker", "Sugar")], table: { basis: "per_100g", energy_kcal: 400, fat: 0, saturated_fat: 0, carbohydrates: 100, sugar: 100, fiber: 0, protein: 0, salt: 0 } }),
        method: "camera",
    }));
    assert.equal(sugar.confidence, "measured");
    assert.ok(sugar.score < 40, `şeker ${sugar.score}`);
    const z = computeProductScore(zuber()), m = computeProductScore(sutluCikolata());
    assert.ok(z.score - sugar.score >= 10, `${z.score} / ${sugar.score}`);
    assert.ok(m.score <= sugar.score + 5, `${m.score} / ${sugar.score}`);
});

test("Stevia yapay sayılmaz: yapay zekanın 'yapay tatlandırıcı' etiketi sözlük doğrulamazsa düşer", () => {
    const f = buildFacts({ ai: aiResult({ nova: 4, ingredients: [
        ing("Kakao yağı", "Cocoa butter"),
        ing("Stevialı tatlandırıcı", "Stevia sweetener", "plant", { tags: ["sweetener_artificial"] }),
        ing("Eritritol", "Erythritol", "synthetic", { tags: ["sweetener_artificial"], parent_index: 1 }),
    ] }), method: "camera" });
    assert.ok(!f.ingredients.some((i) => i.tags.includes("sweetener_artificial")));
    const d = buildDecision(f, [], t);
    assert.ok(!d.highlights.cons.some((c) => /yapay tatlandırıcı/i.test(c)), d.highlights.cons.join(" | "));
    assert.ok(d.ingredientNotes[1].some((n) => /Stevia/.test(n) && /yapay değil/i.test(n)), d.ingredientNotes[1].join(" | "));
    // Kayıtlı (eski) facts de güncel kuralla okunur.
    const stored = { ...f, ingredients: f.ingredients.map((i, k) => (k === 1 ? { ...i, tags: [...i.tags, "sweetener_artificial"] } : i)) };
    assert.ok(!factsOf({ facts: stored }).ingredients.some((i) => i.tags.includes("sweetener_artificial")));
    // Gerçek yapay tatlandırıcı etiketi korunur.
    const asp = buildFacts({ ai: aiResult({ ingredients: [ing("Aspartam", "Aspartame", "synthetic")] }), method: "text" });
    assert.ok(asp.ingredients[0].tags.includes("sweetener_artificial"));
});

test("Besin tablosu sonradan eklenir: aynı sonuç ölçülmüş olur, içerikler ve içerik kalitesi değişmez", () => {
    const f = zuber();
    const before = computeProductScore(f);
    assert.equal(before.confidence, "estimated");
    const r = applyNutritionTable(f, { table_visible: true, basis: "per_100g", serving_size: null, serving_grams: null, energy_kcal: 552, fat: 38, saturated_fat: 17, carbohydrates: 36, sugar: 27, fiber: 10, protein: 9.5, salt: 0.12 });
    assert.equal(r.ok, true);
    const after = computeProductScore(r.facts);
    assert.equal(after.confidence, "measured");
    assert.equal(after.dataSource, "label");
    assert.deepEqual(r.facts.ingredients, f.ingredients);
    assert.equal(after.ingredient.score, before.ingredient.score);
    assert.equal(r.facts.nutrition.per100.sugar.value, 27);
    assert.ok(!r.facts.quality.includes("nutrition_estimated"));
    assert.equal(f.nutrition.per100.sugar.source, "estimate"); // girdi değişmedi
    // Porsiyon tabanlı tablo: gram biliniyorsa 100 g'a çevrilir, bilinmiyorsa sonuç değişmez.
    const serving = { table_visible: true, basis: "per_serving", serving_size: "1 porsiyon (40 g)", energy_kcal: 220, fat: 15, saturated_fat: 7, carbohydrates: 14, sugar: 11, fiber: 4, protein: 4, salt: 0.05 };
    const s1 = applyNutritionTable(f, serving);
    assert.equal(s1.ok, true);
    assert.equal(s1.facts.nutrition.per100.sugar.value, 27.5);
    assert.deepEqual(applyNutritionTable(f, { ...serving, serving_size: null }), { ok: false, reason: "serving_unknown" });
    assert.deepEqual(applyNutritionTable(f, { table_visible: false }), { ok: false, reason: "unreadable" });
    assert.deepEqual(applyNutritionTable(f, { table_visible: true, basis: "per_100g", energy_kcal: 500, fat: 2, saturated_fat: 9, carbohydrates: 10, sugar: 40, protein: 5, salt: 0.1 }), { ok: false, reason: "inconsistent" });
});

test("Eksilerde 'besin tablosu okunamadı' yok; çip notu puanı düşüren bulguyla aynı kaynaktan", () => {
    const d = buildDecision(sutluCikolata(), [], t);
    assert.ok(!d.highlights.cons.some((c) => /besin tablosu/i.test(c)));
    assert.ok(d.highlights.cons.some((c) => /İlk içerik eklenmiş şeker/.test(c)));
    assert.equal(d.ingredientRisk[0], "Medium");
    assert.ok(d.ingredientNotes[0].length > 0);
    assert.ok(d.ingredientNotes[4].some((n) => /Ultra işlenmiş/.test(n))); // lesitin
    const temiz = buildDecision(zuber(), [], t);
    assert.ok(temiz.highlights.pros.some((p) => /Eklenmiş şeker ve tatlandırıcı yok/.test(p)));
});

const barBase = [
    ing("Hurma", "Dates", "plant", { tags: ["dried_fruit", "carb_dense"] }),
    ing("Fındık", "Hazelnuts", "plant", { tags: ["nut"] }),
    ing("Kakao kitlesi", "Cocoa mass", "plant", { tags: ["cocoa"] }),
];
const barEstimate = { energy_kcal: 400, fat: 15, saturated_fat: 3, carbohydrates: 55, sugar: 45, fiber: 9, protein: 8, salt: 0.05 };
const tuzsuzTablo = { table_visible: true, basis: "per_100g", energy_kcal: 395, carbohydrates: 48, sugar: 37, fiber: 13, fat: 17, saturated_fat: 2.3, protein: 7.4, salt: null };

test("Tuz satırı olmayan tablo: durum 'partial', eksik değer adıyla döner, puan sınıf ortasına sabitlenmez (2026-11-30)", () => {
    const f = buildFacts({ ai: aiResult({ name: "Meyve bar", ingredients: barBase, estimate: barEstimate, fruitVeg: 55, nova: 3 }), method: "camera" });
    const once = computeProductScore(f);
    assert.deepEqual(once.table, { state: "none", missing: ["energyKcal", "sugar", "satFat", "salt", "protein"], absent: [], fromLabel: false });

    const r = applyNutritionTable(f, tuzsuzTablo);
    assert.equal(r.ok, true);
    const sonra = computeProductScore(r.facts);
    assert.deepEqual(sonra.table, { state: "partial", missing: ["salt"], absent: [], fromLabel: true });
    assert.equal(r.facts.nutrition.per100.salt.source, "estimate"); // tuz için eldeki tahmin kaldı
    // Aynı tablo tuzla birlikte okunsaydı çıkacak puanla aynı: eksik tuz puanı şişirmez (sınıf ortası 50 yerine 40).
    const tam = computeProductScore(applyNutritionTable(f, { ...tuzsuzTablo, salt: 0.05 }).facts);
    assert.equal(tam.table.state, "complete");
    assert.equal(tam.confidence, "measured");
    assert.equal(sonra.parts.nutrition, tam.parts.nutrition);
    assert.equal(sonra.score, tam.score);
});

test("Tuzun tahmini de yoksa puan çıkmaz ve eksik değer 'absent' olarak döner (bilinmeyen değer 0 sayılmaz)", () => {
    const f = buildFacts({ ai: aiResult({ name: "Meyve bar", ingredients: barBase, nova: 3 }), method: "camera" });
    const s = computeProductScore(applyNutritionTable(f, tuzsuzTablo).facts);
    assert.equal(s.score, null);
    assert.equal(s.confidence, "unknown");
    assert.deepEqual(s.table, { state: "partial", missing: ["salt"], absent: ["salt"], fromLabel: true });
});

test("İkinci tablo fotoğrafı ilkinin yerine geçer, üstüne eklenmez", () => {
    const f = buildFacts({ ai: aiResult({ name: "Meyve bar", ingredients: barBase, estimate: barEstimate, nova: 3 }), method: "camera" });
    const ilk = applyNutritionTable(f, { ...tuzsuzTablo, salt: 0.4 }).facts;
    assert.equal(ilk.nutrition.per100.salt.source, "label");
    // İkinci fotoğrafta tuz ve lif yok: ilk tablonun tuzu ve lifi kalmaz, tarama anındaki tahmine döner.
    const ikinci = applyNutritionTable(ilk, { ...tuzsuzTablo, fiber: null, sugar: 30 }).facts;
    assert.deepEqual(ikinci.nutrition.per100.salt, { value: 0.05, source: "estimate" });
    assert.deepEqual(ikinci.nutrition.per100.fiber, { value: 9, source: "estimate" });
    assert.deepEqual(ikinci.nutrition.per100.sugar, { value: 30, source: "label" });
    assert.deepEqual(computeProductScore(ikinci).table.missing, ["salt"]);
    // Okunamayan üçüncü fotoğraf hiçbir şeyi değiştirmez.
    assert.deepEqual(applyNutritionTable(ikinci, { table_visible: false }), { ok: false, reason: "unreadable" });
});

test("NOVA 3 kanıt ister: yalnız kuru meyve ve kuruyemiş NOVA 1, eklenen yağ ya da tuz varsa NOVA 3 ve gerekçesi görünür", () => {
    const nova = (ingredients, extra = {}) => {
        const f = buildFacts({ ai: aiResult({ ingredients, nova: 3, ...extra }), method: "camera" });
        return { f, s: computeProductScore(f) };
    };
    const sade = nova(barBase);
    assert.deepEqual(sade.f.nova, { group: 1, source: "ingredients" });
    assert.equal(sade.s.ingredient.items.find((i) => i.key === "processing"), undefined);
    assert.equal(sade.s.ingredient.score, 100);

    const yagli = nova([...barBase, ing("Kakao yağı", "Cocoa butter"), ing("Hindiba kökü lifi", "Chicory root fiber")]);
    assert.deepEqual(yagli.f.nova, { group: 3, source: "ai" });
    assert.deepEqual(yagli.s.ingredient.items.find((i) => i.key === "processing").evidence, ["Kakao yağı", "Hindiba kökü lifi"]);

    assert.equal(nova([...barBase, ing("Deniz tuzu", "Sea salt")]).f.nova.group, 3);
    assert.equal(nova([...barBase, ing("Fıstık ezmesi", "Peanut butter")]).f.nova.group, 1); // ezme yağ değildir
    // Liste eksik okunduysa ya da ürün peynirse yapay zekanın 3'ü durur: kanıt aranacak içerik görünmüyor olabilir.
    assert.equal(nova(barBase, { complete: false }).f.nova.group, 3);
    assert.equal(nova([ing("Süt", "Milk", "animal", { tags: ["dairy"] })], { category: "cheese" }).f.nova.group, 3);
    // OpenFoodFacts değeri ve NOVA 4 işareti bu kuraldan etkilenmez.
    assert.equal(nova([...barBase, ing("Lesitin", "Soy lecithin")]).f.nova.group, 4);

    // Eski kayıt: saklı "ai / 3" açılışta güncel kuraldan geçer.
    const eski = { ...sade.f, nova: { group: 3, source: "ai" } };
    assert.deepEqual(factsOf({ facts: eski }).nova, { group: 1, source: "ingredients" });
    assert.deepEqual(factsOf({ facts: { ...yagli.f } }).nova, { group: 3, source: "ai" });
});
