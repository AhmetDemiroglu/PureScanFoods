// Takviye edici gıda: tanıma kesinliği, puansız sonuç ve "bilmediğimiz yerde yorum yok" kuralları.
import test from "node:test";
import assert from "node:assert/strict";
import { buildFacts, factsOf, applyNutritionTable } from "../facts.ts";
import { buildDecision, legacyFields } from "../decision.ts";
import { evaluateProfile } from "../profileRules.ts";
import { computeProductScore } from "../productScore.ts";
import { detectSupplement } from "../supplement.ts";
import { prepareDetails } from "../display.ts";
import { makeT, aiResult, ing } from "./_helpers.mjs";
import { balikYagiIngredients, balikYagiEstimate, balikYagiInput } from "./_supplementFixtures.mjs";

const t = makeT("tr");
const ALL_STAGES = ["INFANT_0_6", "INFANT_6_12", "TODDLER_1_3", "CHILD_3_12", "TEEN", "ELDERLY", "PREGNANT", "BREASTFEEDING"];

/* ───────────── Tanıma ───────────── */
test("Balık yağı kapsülü: basılı 'Supplement Facts' ile takviye, puan yok", () => {
    const f = buildFacts(balikYagiInput());
    assert.equal(f.supplement.is, true);
    assert.equal(f.supplement.source, "name");
    const s = computeProductScore(f);
    assert.equal(s.kind, "supplement");
    assert.equal(s.score, null);
    assert.equal(s.nutriscore, null);
    assert.equal(s.nova, null);
    assert.match(s.supplementEvidence[0], /SUPPLEMENT FACTS/);
});

test("Basılı başlık yoksa: kapsül kabuğu + porsiyon '1 yumuşak kapsül' iki işaret sayılır", () => {
    const f = buildFacts({
        ai: aiResult({ ingredients: balikYagiIngredients, table: { basis: "per_serving", serving_size: "1 yumuşak kapsül", serving_grams: null } }),
        method: "camera",
    });
    assert.equal(f.supplement.is, true);
    assert.equal(f.supplement.source, "signals");
    assert.deepEqual(f.supplement.evidence, ["Yumuşak Kapsül", "1 yumuşak kapsül"]);
});

test("Tek işaret yetmez: yalnız kapsül kabuğu varsa gıda yolunda kalır", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: balikYagiIngredients, estimate: balikYagiEstimate }), method: "camera" });
    assert.equal(f.supplement.is, false);
    assert.equal(computeProductScore(f).kind, "food");
});

test("Yapay zekanın adı ve kategorisi işaret sayılmaz", () => {
    const f = buildFacts({ ai: aiResult({ name: "Takviye Edici Gıda Omega 3", ingredients: [ing("Balık yağı", "Fish oil", "animal")] }), method: "camera" });
    assert.equal(f.supplement.is, false);
});

test("Yazarak taramada kullanıcının metni basılı metin sayılır", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Magnezyum sitrat", "Magnesium citrate", "mineral")] }), method: "text", extraStatements: ["Takviye edici gıdadır. Magnezyum sitrat, mikrokristalin selüloz"] });
    assert.equal(f.supplement.is, true);
});

const TRAPS = [
    { name: "Tablet sütlü çikolata", ingredients: [ing("Şeker", "Sugar", "plant", { tags: ["added_sugar"] }), ing("Kakao yağı", "Cocoa butter", "plant")], headings: ["Tablet Çikolata"], serving: "1 tablet (80 g)" },
    { name: "Tavuk bulyon", ingredients: [ing("Tuz", "Salt", "mineral", { tags: ["salt"] }), ing("Tavuk yağı", "Chicken fat", "animal")], headings: ["Tablet Bulyon", "1 tablette"], serving: "1 tablet" },
    { name: "Tatlandırıcı", ingredients: [ing("Sodyum sakarin", "Sodium saccharin", "synthetic", { tags: ["sweetener_artificial"] })], headings: ["Tatlandırıcı tablet", "1 tablette"], serving: "1 tablet" },
    { name: "Kahve", ingredients: [ing("Kavrulmuş öğütülmüş kahve", "Roasted ground coffee", "plant", { tags: ["caffeine"] })], headings: ["Kahve kapsülü", "10 kapsül"], serving: "1 kapsül (5 g)" },
    { name: "Kahve 2", ingredients: [ing("Kahve kapsülü: %100 arabica kahve", "Coffee capsule arabica", "plant")], headings: ["Günlük doz"], serving: "1 kapsül" },
    { name: "Süt", ingredients: [ing("İnek sütü", "Cow milk", "animal", { tags: ["dairy"] }), ing("D vitamini", "Vitamin D", "synthetic")], headings: ["Vitamin takviyeli süt", "D vitamini ilaveli"], serving: "200 ml" },
    { name: "Yanıltıcı", ingredients: [ing("Yulaf", "Oats", "plant")], headings: ["Bu ürün takviye edici gıda değildir"], serving: "40 g" },
    { name: "Omega 3'lü yumurta", ingredients: [ing("Yumurta", "Egg", "animal", { tags: ["egg"] })], headings: ["Omega 3 ile zenginleştirilmiş"], serving: "1 adet" },
];

test("Tuzaklar: hiçbiri takviye sayılmaz (sözlük testi)", () => {
    for (const trap of TRAPS) {
        const f = buildFacts({
            ai: aiResult({ name: trap.name, ingredients: trap.ingredients, table: { basis: "per_serving", serving_size: trap.serving, serving_grams: null } }),
            method: "camera",
            label: { printedName: trap.name, headings: trap.headings },
        });
        assert.equal(f.supplement.is, false, `${trap.name}: ${JSON.stringify(f.supplement)}`);
    }
});

test("Firebase override kuralın yerine geçer, kayıtlı facts yeniden okunur", () => {
    const f = buildFacts(balikYagiInput());
    const saved = JSON.parse(JSON.stringify(f));
    assert.equal(factsOf({ facts: saved }).supplement.is, true);
    assert.equal(factsOf({ facts: saved, override: { supplement: false } }).supplement.is, false);
    assert.equal(factsOf({ facts: saved, override: { supplement: false } }).supplement.source, "override");
    const food = buildFacts({ ai: aiResult({ ingredients: [ing("Yulaf", "Oats", "plant")] }), method: "camera" });
    assert.equal(factsOf({ facts: JSON.parse(JSON.stringify(food)), override: { supplement: true } }).supplement.is, true);
});

test("Eski v4 kaydı (label alanı yok) sorunsuz okunur", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: balikYagiIngredients, estimate: balikYagiEstimate }), method: "camera" });
    const old = JSON.parse(JSON.stringify(f));
    delete old.label;
    delete old.supplement;
    const r = factsOf({ facts: old });
    assert.equal(r.supplement.is, false);
    assert.equal(computeProductScore(r).score != null, true);
});

test("detectSupplement: boş girdide çökmez", () => {
    assert.deepEqual(detectSupplement({ ingredients: [], fullText: "", statements: { contains: [], mayContain: [], raw: [] }, nutrition: { servingLabel: null } }), { is: false, evidence: [], source: null });
});

/* ───────────── Kurallar: bilmediğimiz yerde yorum yok ───────────── */
test("Yaş dönemi: takviyeye hiçbir dönemde 'uygun' denmez, tehlike yoksa '?'", () => {
    const f = buildFacts(balikYagiInput());
    for (const lifeStage of ALL_STAGES) {
        const r = evaluateProfile(f, { diet: null, allergens: [], lifeStage }, t);
        assert.equal(r.status, "unknown", `${lifeStage}: ${r.summary}`);
        assert.equal(r.score, null);
        assert.match(r.summary, /doktorunuza ya da eczacınıza/);
    }
});

test("Yaş dönemi: bilinen tehlike uyarısı kalır (bal 1 yaş altı, kafein çocuk)", () => {
    const syrup = buildFacts({
        ai: aiResult({ ingredients: [ing("Bal", "Honey", "animal", { tags: ["honey", "added_sugar"] }), ing("C vitamini", "Vitamin C", "synthetic")] }),
        method: "text", extraStatements: ["Takviye edici gıda"],
    });
    assert.equal(syrup.supplement.is, true);
    assert.equal(evaluateProfile(syrup, { diet: null, allergens: [], lifeStage: "INFANT_6_12" }, t).status, "violated");
    assert.equal(evaluateProfile(syrup, { diet: null, allergens: [], lifeStage: "INFANT_0_6" }, t).status, "violated");
    const caf = buildFacts({
        ai: aiResult({ ingredients: [ing("Kafein", "Caffeine", "synthetic", { tags: ["caffeine"] })] }),
        method: "text", extraStatements: ["Takviye edici gıda"],
    });
    assert.equal(evaluateProfile(caf, { diet: null, allergens: [], lifeStage: "CHILD_3_12" }, t).status, "caution");
});

test("0-6 ay: D vitamini damlasına 'yalnız süt' ihlali verilmez", () => {
    const f = buildFacts({
        ai: aiResult({ ingredients: [ing("Ayçiçek yağı", "Sunflower oil", "plant", { tags: ["vegetable_oil"] }), ing("Kolekalsiferol", "Cholecalciferol", "synthetic")] }),
        method: "text", extraStatements: ["Takviye edici gıda, damla"],
    });
    const r = evaluateProfile(f, { diet: null, allergens: [], lifeStage: "INFANT_0_6" }, t);
    assert.equal(r.status, "unknown", r.summary);
});

test("Diyet: miktar ve düzen kuralları '?', içerik varlığı kuralları çalışır", () => {
    const f = buildFacts(balikYagiInput());
    for (const diet of ["KETO", "LOW_CARB", "ATKINS", "DUKAN", "LOW_SODIUM", "MEDITERRANEAN", "RAW_FOOD"]) {
        const r = evaluateProfile(f, { diet, allergens: [] }, t);
        assert.equal(r.status, "unknown", `${diet}: ${r.summary}`);
    }
    assert.equal(evaluateProfile(f, { diet: "VEGAN", allergens: [] }, t).status, "violated");
    assert.equal(evaluateProfile(f, { diet: null, allergens: ["FISH"] }, t).status, "violated");
    const ok = evaluateProfile(f, { diet: null, allergens: ["PEANUTS"] }, t);
    assert.equal(ok.status, "satisfied");
    assert.match(ok.summary, /Takviyenin size uygunluğunu değerlendirmez/);
});

/* ───────────── Karar ve ekran verisi ───────────── */
test("Karar: besin rozeti, NOVA ve 'besin tablosu yok' eksisi yok; asistan özeti takviye der", () => {
    const f = buildFacts(balikYagiInput());
    const d = buildDecision(f, [{ id: "main_user", name: "A", profile: { diet: "KETO", allergens: [] } }], t);
    for (const b of ["HIGH_SUGAR", "HIGH_SODIUM", "HIGH_FAT", "SUGAR_FREE", "HIGH_FIBER", "HIGH_PROTEIN", "LOW_FAT", "LOW_SODIUM", "WHOLE_GRAIN"]) assert.ok(!d.badges.includes(b), b);
    assert.ok(!d.highlights.cons.includes(t("engine.hl.upf")));
    // "Besin tablosu okunamadı" artık hiçbir üründe eksi sayılmıyor (2026-11-30): eksilerde besin tablosu sözü geçmez.
    assert.ok(!d.highlights.cons.some((c) => /besin tablosu/i.test(c)));
    assert.ok(d.quality.every((q) => !q.startsWith("nutrition_")));
    assert.match(d.assistantSummary, /food supplement/);
    const legacy = legacyFields(f, d);
    assert.equal(legacy.scores.safety.value, 0);
});

test("Ekran verisi: işlenmişlik satırı NOVA yerine takviye açıklaması", () => {
    const f = buildFacts(balikYagiInput());
    const d = prepareDetails({ processing: { nova_group: 4, classification: "Ultra işlenmiş", description: "" } }, f, "tr");
    assert.equal(d.processing.nova_group, null);
    assert.equal(d.processing.classification, "Takviye edici gıda");
});

test("Üç dilde takviye metinleri eksiksiz", () => {
    const f = buildFacts(balikYagiInput());
    for (const lang of ["tr", "en", "es"]) {
        const tl = makeT(lang);
        for (const p of [{ diet: "KETO", allergens: [] }, { diet: null, allergens: ["PEANUTS"] }, { diet: null, allergens: [], lifeStage: "PREGNANT" }, { diet: "MEDITERRANEAN", allergens: [] }]) {
            const r = evaluateProfile(f, p, tl);
            for (const s of [r.title, r.summary, ...r.rules.map((x) => x.message)]) assert.ok(!s.includes("[missing:") && !s.includes("{{"), `${lang}: ${s}`);
        }
        for (const k of ["engine.score.supplement", "engine.score.supplement_override", "results.ring.supplement", "results.badges.supplement", "feedback.link", "feedback.thanks"]) {
            assert.ok(!tl(k).includes("[missing:"), `${lang}: ${k}`);
        }
    }
});

test("Kanıt satırı yalnız eşleşen cümleyi gösterir", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Magnezyum sitrat", "Magnesium citrate", "mineral")] }), method: "text", extraStatements: ["Takviye edici gıda. İçindekiler: magnezyum sitrat, mikrokristalin selüloz"] });
    assert.deepEqual(f.supplement.evidence, ["Takviye edici gıda"]);
});

test("Basılı başlıklarda etken madde tablosu + doz birimi iki işaret sayılır", () => {
    const f = buildFacts({ ai: aiResult({ ingredients: [ing("Koenzim Q10", "Coenzyme Q10", "synthetic"), ing("Zeytinyağı", "Olive oil", "plant")] }), method: "camera", label: { printedName: "Koenzim Q10", headings: ["Etken Maddeler", "Miktar (1 Kapsül)"] } });
    assert.equal(f.supplement.is, true);
    assert.deepEqual(f.supplement.evidence, ["Etken Maddeler", "Miktar (1 Kapsül)"]);
    const onlyUnit = buildFacts({ ai: aiResult({ ingredients: [ing("Tuz", "Salt", "mineral")] }), method: "camera", label: { printedName: "Bulyon", headings: ["Tablet Bulyon", "1 tablette"] } });
    assert.equal(onlyUnit.supplement.is, false);
    const onlyActive = buildFacts({ ai: aiResult({ ingredients: [ing("Su", "Water", "mineral")] }), method: "camera", label: { printedName: "X", headings: ["Etken madde içermez"] } });
    assert.equal(onlyActive.supplement.is, false);
});

test("Sıvı takviye: etken madde tablosu + 100 ml'den küçük doz sütunu iki işaret sayılır (2026-12-09 geri bildirimi)", () => {
    const syrup = (headings, printedName = "Kara mürver şurubu") => buildFacts({
        ai: aiResult({ ingredients: [ing("Saf su", "Water", "mineral"), ing("Kara mürver suyu", "Elderberry juice", "plant"), ing("Sorbitol", "Sorbitol", "synthetic")] }),
        method: "camera", label: { printedName, headings },
    });
    const real = syrup(["içerik", "ETKEN MADDE İÇERİKLERİ", "4-10 Yaş", "11 Yaş ve Üzeri", "5 ml", "15 ml", "10 ml", "30 ml", "%BRD*"]);
    assert.equal(real.supplement.is, true);
    assert.deepEqual(real.supplement.evidence, ["ETKEN MADDE İÇERİKLERİ", "5 ml"]);
    assert.equal(computeProductScore(real).score, null);
    assert.equal(syrup(["Etken Madde", "Miktar", "(1 tatlı kaşığındaki (5 ml))"]).supplement.is, true);
    assert.equal(syrup(["Aktif Bileşen", "2,5 ml'de"]).supplement.is, true);

    // Tuzaklar. Gıda tablosunun tabanı ve ambalaj hacmi doz değildir.
    assert.equal(syrup(["Aktif Bileşenler", "100 ml", "250 ml (1 kutu)"], "Enerji içeceği").supplement.is, false);
    assert.equal(syrup(["Etken Madde", "100 ml / 30 ml"]).supplement.is, false);
    assert.equal(syrup(["Etken Madde", "Net Miktar: 20 ml"]).supplement.is, false);
    assert.equal(syrup(["Etken Madde", "1.500 ml"]).supplement.is, false);
    // Doz sütunu tek başına yetmez: etken madde tablosu başlığı da gerekir.
    assert.equal(syrup(["Besin Öğesi", "5 ml", "15 ml"]).supplement.is, false);
    // İlaç şurubu: ilaç işareti iki işaretli yolu kapatır.
    assert.equal(syrup(["Etken madde", "Her 5 ml'de", "Yardımcı maddeler"], "Pediatrik şurup").supplement.is, false);
    assert.equal(syrup(["Etken madde", "5 ml", "Kullanma talimatı"], "Pediatrik şurup").supplement.is, false);
    // ABD reçetesiz ilaç etiketi ("Drug Facts"): şurup da tablet de takviye sayılmaz.
    assert.equal(syrup(["Drug Facts", "Active ingredient (in each 5 mL)", "Inactive ingredients"], "Cough syrup").supplement.is, false);
    assert.equal(syrup(["Drug Facts", "Active ingredient (in each tablet)", "Inactive ingredients"], "Pain reliever").supplement.is, false);
    assert.equal(syrup(["Active ingredients", "per 10 mL", "Inactive ingredients"], "Antacid").supplement.is, false);
    // "Supplement Facts" yasal addır: yanında "Other ingredients" basılı takviye yakalanır.
    assert.equal(syrup(["Supplement Facts", "Serving size 5 mL", "Other ingredients"], "Elderberry syrup").supplement.is, true);
});

test("Sonradan çekilen tablo: etken madde tablosu ürünü takviyeye çevirir, besin değeri olmayan tablo 'okunamadı' sayılmaz", () => {
    // İlk taramada yalnız içindekiler göründü: ürün gıda yolunda kaldı ve puan aldı.
    const scan = () => buildFacts({
        ai: aiResult({
            name: "Kara mürver şurubu",
            ingredients: [ing("Saf su", "Water", "mineral"), ing("Kara mürver suyu", "Elderberry juice", "plant"), ing("Sorbitol", "Sorbitol", "synthetic")],
            estimate: { energy_kcal: 40, fat: 0, saturated_fat: 0, carbohydrates: 10, sugar: 8, fiber: 0, protein: 0, salt: 0 },
        }),
        method: "camera", label: { printedName: "", headings: ["içerik"] },
    });
    const f = scan();
    assert.equal(f.supplement.is, false);
    assert.notEqual(computeProductScore(f).score, null);

    // Kullanıcı "besin tablosu" diye etken madde tablosunu çekti: okuyucu başlıkları ve "besin tablosu değil" bilgisini döner.
    const activeTable = { table_visible: false, basis: "unknown", other_table: true, headings: ["ETKEN MADDE İÇERİKLERİ", "4-10 Yaş", "5 ml", "15 ml", "%BRD*"] };
    const r = applyNutritionTable(f, activeTable);
    assert.equal(r.ok, true);
    assert.equal(r.facts.supplement.is, true);
    assert.deepEqual(r.facts.supplement.evidence, ["ETKEN MADDE İÇERİKLERİ", "5 ml"]);
    assert.equal(computeProductScore(r.facts).kind, "supplement");
    assert.equal(computeProductScore(r.facts).score, null);
    assert.deepEqual(r.facts.nutrition, f.nutrition); // besin değerleri değişmedi
    assert.equal(f.supplement.is, false); // girdi değişmedi
    // Karar kayıttan yeniden okununca da durur: başlıklar facts ile saklanır.
    assert.equal(factsOf({ facts: JSON.parse(JSON.stringify(r.facts)) }).supplement.is, true);
    // Yasal ad tablo karesinde basılıysa tek başına yeter.
    assert.equal(applyNutritionTable(f, { table_visible: false, other_table: true, headings: ["Takviye edici gıda", "Miktar"] }).facts.supplement.source, "name");

    // Takviye işareti taşımayan, besin değeri de olmayan tablo: neden "besin tablosu değil".
    assert.deepEqual(applyNutritionTable(f, { table_visible: false, other_table: true, headings: ["Vitamin ve Mineraller", "100 ml"] }), { ok: false, reason: "not_nutrition" });
    // Hiç tablo seçilemeyen kare: eskisi gibi "okunamadı".
    assert.deepEqual(applyNutritionTable(f, { table_visible: false, other_table: false, headings: [] }), { ok: false, reason: "unreadable" });
    assert.deepEqual(applyNutritionTable(f, null), { ok: false, reason: "unreadable" });
    // Gerçek besin tablosu: başlıklar takviye demiyorsa tablo eskisi gibi işlenir.
    const food = applyNutritionTable(f, { table_visible: true, basis: "per_100ml", other_table: false, headings: ["Besin Değerleri", "100 ml"], energy_kcal: 40, fat: 0, saturated_fat: 0, carbohydrates: 10, sugar: 8, protein: 0, salt: 0 });
    assert.equal(food.ok, true);
    assert.equal(food.facts.supplement.is, false);
    assert.equal(food.facts.nutrition.per100.sugar.source, "label");
    // Elle verilmiş karar (Firebase override) tablo karesiyle değişmez.
    const pinned = factsOf({ facts: JSON.parse(JSON.stringify(f)), override: { supplement: false } });
    assert.deepEqual(applyNutritionTable(pinned, activeTable), { ok: false, reason: "not_nutrition" });
});

test("Tablo mesajları üç dilde var", () => {
    for (const lang of ["tr", "en", "es"]) {
        const tt = makeT(lang);
        for (const key of ["table_unreadable", "table_not_nutrition", "table_supplement", "table_serving_unknown", "table_inconsistent"]) {
            assert.ok(!tt(`results.hero.${key}`).startsWith("[missing"), `${lang}: ${key}`);
        }
    }
});

/* ───────────── Gerçek etiket ölçümü (kalıcı) ───────────── */
import { SUPPLEMENT_LABELS } from "./_supplementLabels.mjs";

const splitTop = (s) => {
    const out = []; let depth = 0, cur = "";
    for (const ch of String(s || "")) {
        if ("([{".includes(ch)) depth++;
        if (")]}".includes(ch)) depth = Math.max(0, depth - 1);
        if ((ch === "," || ch === ";") && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
};
const labelFacts = (r, mode) => {
    const ai = aiResult({ name: r.name, ingredients: splitTop(r.ingredients).map((n) => ing(n, n, "unknown")), fullText: r.ingredients });
    if (mode === "label") return buildFacts({ ai, method: "camera", label: { printedName: r.name, headings: r.headings } });
    if (mode === "ingredients") return buildFacts({ ai, method: "camera" });
    return buildFacts({ ai, method: "text", extraStatements: [`${r.name}\n${r.ingredients}`] });
};

test("Gerçek etiketler: tuzakların hiçbiri hiçbir yolda takviye sayılmaz", () => {
    for (const r of SUPPLEMENT_LABELS.filter((x) => x.kind === "trap")) {
        for (const mode of ["label", "ingredients", "text"]) {
            const f = labelFacts(r, mode);
            assert.equal(f.supplement.is, false, `${mode}: ${r.name} -> ${f.supplement.evidence.join(" + ")}`);
        }
    }
});

test("Gerçek etiketler: ad ve başlıklar görünen takviyelerin hepsi yakalanır", () => {
    const missed = SUPPLEMENT_LABELS.filter((x) => x.kind === "supplement").filter((r) => !labelFacts(r, "label").supplement.is);
    assert.deepEqual(missed.map((r) => r.name), []);
});

test("Kapsül kahve + '1 kapsül' porsiyonu takviye sayılmaz (2026-11-26 simülatör denemesinde bulunan açık)", () => {
    for (const name of ["Arabica kapsül kahve", "Kapsül kahve", "Kahve kapsülü", "Sıcak çikolata kapsülü"]) {
        const f = buildFacts({
            ai: aiResult({ name: "Espresso Kapsül Kahve", ingredients: [ing(name, "Capsule coffee", "plant")], table: { basis: "per_serving", serving_size: "1 kapsül (5,5 g)", serving_grams: 5.5 } }),
            method: "text", extraStatements: ["Espresso Kapsul Kahve 10 lu, porsiyon 1 kapsul (5,5 g)"],
        });
        assert.equal(f.supplement.is, false, `${name}: ${JSON.stringify(f.supplement)}`);
    }
    // Yalnız "kapsül" kelimesi kabuk sayılmaz.
    const plain = buildFacts({ ai: aiResult({ ingredients: [ing("Kapsül", "Capsule", "unknown")], table: { basis: "per_serving", serving_size: "1 kapsül", serving_grams: null } }), method: "camera" });
    assert.equal(plain.supplement.is, false);
});

test("Reklam dili 'doğal gıda takviyesi' yasal ad sayılmaz", () => {
    const f = buildFacts({ ai: aiResult({ name: "Keçiboynuzu pekmezi", ingredients: [ing("Keçiboynuzu", "Carob", "plant", { tags: ["added_sugar"] })] }), method: "camera", label: { printedName: "Keçiboynuzu Pekmezi", headings: ["Doğal gıda takviyesi", "100 g'da"] } });
    assert.equal(f.supplement.is, false);
});

test("İlaç kutusu (etkin madde, yardımcı maddeler, film tablet) takviye sayılmaz", () => {
    const drug = buildFacts({
        ai: aiResult({ ingredients: [ing("Kolekalsiferol", "Cholecalciferol", "synthetic"), ing("Laktoz monohidrat", "Lactose monohydrate", "animal")] }),
        method: "camera",
        label: { printedName: "Vitamin D3 50.000 IU", headings: ["Etkin madde", "Yardımcı maddeler", "1 film tablette", "Etken madde: 1,25 mg kolekalsiferol"] },
    });
    assert.equal(drug.supplement.is, false, JSON.stringify(drug.supplement));
    const softgelDrug = buildFacts({
        ai: aiResult({ ingredients: [ing("Omega-3 asit etil esterleri", "Omega-3 acid ethyl esters", "animal"), ing("Yumuşak kapsül: jelatin, gliserol", "Soft capsule", "animal")] }),
        method: "camera",
        label: { printedName: "X 1000 mg yumuşak kapsül", headings: ["Kullanma talimatı", "1 yumuşak kapsülde"] },
    });
    assert.equal(softgelDrug.supplement.is, false, JSON.stringify(softgelDrug.supplement));
    // Takviyelerdeki zorunlu "ilaç değildir" uyarısı ilaç işareti sayılmaz.
    const supp = buildFacts({ ai: aiResult({ ingredients: [ing("Koenzim Q10", "Coenzyme Q10", "synthetic")] }), method: "camera", label: { printedName: "Koenzim Q10", headings: ["Etken Maddeler", "Miktar (1 Kapsül)", "İlaç değildir"] } });
    assert.equal(supp.supplement.is, true);
});
