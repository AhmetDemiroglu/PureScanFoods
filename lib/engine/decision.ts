// Tek karar: puan, durum, metin, rozet, renk, aile özeti ve asistan özeti aynı doğrulanmış bulgulardan üretilir.
import { getAdditiveInfo } from "../../constants/additives";
import { computeProductScore } from "./productScore";
import { evaluateProfile, evaluateRules, hasProfileInput, makeContext, STATUS_COLOR, VERDICT_RANK, type T } from "./profileRules";
import { ENGINE_VERSION, EU_CLAIMS, UK_FOP_HIGH } from "./thresholds";
import type { Decision, FamilyMemberRef, MemberReport, ProductFacts, ProfileStatus } from "./types";

const STATUS_RANK: Record<ProfileStatus, number> = { none: -1, satisfied: 0, unknown: 1, caution: 2, violated: 3 };
const r1 = (v: number) => Math.round(v * 10) / 10;

export function buildDecision(f: ProductFacts, members: FamilyMemberRef[], t: T, ownerId = "main_user"): Decision {
    const product = computeProductScore(f);
    const c = makeContext(f, t);
    const per = f.nutrition.per100;
    const m = (k: keyof typeof per) => (per[k] && per[k]!.source !== "estimate" ? per[k]!.value : null);
    const high = c.drink ? UK_FOP_HIGH.drink : UK_FOP_HIGH.food;
    // Takviye: besin miktarına ve işlenmişliğe dayanan rozet, artı ve eksi yok (100 g değeri dozu anlatmaz).
    const supp = product.kind === "supplement";

    /* Üyeler */
    const memberReports = members.map((mem) => ({
        member: { id: mem.id, name: mem.name },
        report: evaluateProfile(f, mem.profile, t),
    }));
    const ownerEntry = memberReports.find((x) => x.member.id === ownerId) || memberReports[0] || null;
    const owner: MemberReport | null = ownerEntry ? ownerEntry.report : null;

    /* Aile özeti: en kötü üye. Ortalama yok. */
    const profiled = memberReports.filter((x) => x.report.status !== "none");
    let familyStatus: ProfileStatus = "none";
    for (const x of profiled) if (STATUS_RANK[x.report.status] > STATUS_RANK[familyStatus]) familyStatus = x.report.status;
    const affected = profiled.filter((x) => x.report.status === familyStatus && (familyStatus === "violated" || familyStatus === "caution")).map((x) => x.member.name);
    let familyLine: string | null = null;
    if (memberReports.length > 1 && affected.length) {
        familyLine = t(familyStatus === "violated" ? "engine.family.violated" : "engine.family.caution", { count: affected.length, names: affected.slice(0, 3).join(", ") });
    }

    /* Rozetler: eşiklerden ve veritabanından (yapay zeka seçmez). Uyarılar önce. */
    const badges: string[] = [];
    if (f.additives.some((code) => getAdditiveInfo(code)?.euStatus === "BANNED")) badges.push("EU_BANNED");
    if (f.additives.some((code) => getAdditiveInfo(code)?.fdaStatus === "BANNED")) badges.push("FDA_WARN");
    if (owner && owner.rules.some((r) => r.kind === "allergen" && r.verdict === "violated")) badges.push("CONTAINS_ALLERGENS");
    const mm = (k: keyof typeof per) => (supp ? null : m(k));
    const sugar = mm("sugar"), salt = mm("salt"), fat = mm("fat"), fiber = mm("fiber"), protein = mm("protein"), kcal = mm("energyKcal");
    if (sugar != null && sugar > high.sugar) badges.push("HIGH_SUGAR");
    if (salt != null && salt > high.salt) badges.push("HIGH_SODIUM");
    if (fat != null && fat > high.fat) badges.push("HIGH_FAT");
    if (sugar != null && sugar <= EU_CLAIMS.sugarsFree && !badges.includes("HIGH_SUGAR")) badges.push("SUGAR_FREE");
    if (fiber != null && fiber >= EU_CLAIMS.highFibre) badges.push("HIGH_FIBER");
    if (protein != null && kcal != null && kcal > 0 && (protein * 4) / kcal >= EU_CLAIMS.highProteinEnergyShare) badges.push("HIGH_PROTEIN");
    if (fat != null && fat <= (c.drink ? EU_CLAIMS.lowFatLiquid : EU_CLAIMS.lowFatSolid)) badges.push("LOW_FAT");
    if (salt != null && salt / 2.5 <= EU_CLAIMS.lowSodium) badges.push("LOW_SODIUM");
    if (c.allClassified && f.additives.length === 0 && !f.ingredients.some((i) => i.tags.some((tg) => ["flavoring", "colorant", "emulsifier", "preservative", "sweetener_artificial", "thickener"].includes(tg)))) badges.push("NO_ADDITIVES");
    const virtual = (diet: any) => evaluateRules(f, { diet, allergens: [] }, t)[0]?.verdict === "satisfied";
    if (virtual("VEGAN")) badges.push("VEGAN");
    else if (virtual("VEGETARIAN")) badges.push("VEGETARIAN");
    if (virtual("GLUTEN_FREE")) badges.push("GLUTEN_FREE");
    const topLevel = f.ingredients.filter((i) => i.parent == null);
    if (!supp && topLevel[0]?.tags.includes("whole_grain")) badges.push("WHOLE_GRAIN");
    if (f.claims.organic) badges.push("ORGANIC");

    /* Artı ve eksiler: bulgulardan şablonla */
    const pros: string[] = [];
    const cons: string[] = [];
    const unit = c.unit;
    if (sugar != null && sugar > high.sugar) cons.push(t("engine.hl.high_sugar", { unit, v: r1(sugar) }));
    if (salt != null && salt > high.salt) cons.push(t("engine.hl.high_salt", { unit, v: r1(salt) }));
    const sat = mm("satFat");
    if (sat != null && sat > high.satFat) cons.push(t("engine.hl.high_satfat", { unit, v: r1(sat) }));
    if (product.nova === 4) cons.push(t("engine.hl.upf"));
    if (product.hazardous.length) cons.push(t("engine.hl.hazardous", { items: product.hazardous.join(", ") }));
    if (product.parts.transFat < 0) cons.push(t("engine.hl.trans"));
    const sweet = f.ingredients.filter((i) => i.tags.includes("sweetener_artificial"));
    if (sweet.length) cons.push(t("engine.hl.sweetener", { items: Array.from(new Set(sweet.map((s) => s.name))).slice(0, 3).join(", ") }));
    if (fiber != null && fiber >= EU_CLAIMS.highFibre) pros.push(t("engine.hl.high_fiber", { unit, v: r1(fiber) }));
    if (badges.includes("HIGH_PROTEIN")) pros.push(t("engine.hl.high_protein"));
    if (sugar != null && sugar <= (c.drink ? EU_CLAIMS.lowSugarsLiquid : EU_CLAIMS.lowSugarsSolid)) pros.push(t("engine.hl.low_sugar", { unit, v: r1(sugar) }));
    if (salt != null && salt <= 0.3) pros.push(t("engine.hl.low_salt", { unit, v: r1(salt) }));
    if (badges.includes("NO_ADDITIVES")) pros.push(t("engine.hl.no_additives"));
    if (badges.includes("WHOLE_GRAIN")) pros.push(t("engine.hl.whole_grain"));
    if (!supp && f.fruitVegPercent && f.fruitVegPercent.source !== "estimate" && f.fruitVegPercent.value > 40) pros.push(t("engine.hl.fruit_veg", { v: Math.round(f.fruitVegPercent.value) }));
    if (product.confidence === "estimated") cons.push(t("engine.hl.estimated"));
    if (!supp && product.confidence === "unknown") cons.push(t("engine.hl.no_nutrition"));

    /* İçerik risk etiketi ve nedeni (ekrandaki çipler): profil kuralları ve ürün bulgularından */
    const TAG_NOTE: Partial<Record<string, string>> = {
        added_sugar: "added_sugar", palm_oil: "palm_oil", sweetener_artificial: "sweetener",
        processed_meat: "processed_meat", hydrogenated_partial: "hydrogenated",
    };
    const ownerRules = (owner?.rules || []).filter((r) => r.verdict === "violated" || r.verdict === "caution");
    const ingredientNotes: string[][] = [];
    const ingredientRisk = f.ingredients.map((i) => {
        const notes: string[] = [];
        let level: "High" | "Medium" | "Safe" = "Safe";
        for (const r of ownerRules) {
            if (!r.evidence.includes(i.name)) continue;
            notes.push(r.message);
            if (r.verdict === "violated") level = "High";
            else if (level !== "High") level = "Medium";
        }
        for (const tg of i.tags) {
            const key = TAG_NOTE[tg];
            if (!key) continue;
            notes.push(t(`engine.ing.${key}`));
            if (tg === "hydrogenated_partial") level = "High";
            else if (level !== "High") level = "Medium";
        }
        ingredientNotes.push(Array.from(new Set(notes)));
        return level;
    });

    /* Asistana giden özet: aynı bulgular */
    const lines: string[] = [];
    if (supp) lines.push(`Product type: food supplement. No product score: Nutri-Score and NOVA do not apply to supplements (label evidence: ${product.supplementEvidence.join(" + ")}). Do not judge suitability by life stage or dose.`);
    else lines.push(`Product score: ${product.score ?? "unknown"}/100 (${product.confidence}${product.nutriscore ? `, Nutri-Score ${product.nutriscore.grade}` : ""}, NOVA ${product.nova ?? "?"})`);
    for (const x of memberReports) {
        if (x.report.status === "none") continue;
        const reasons = x.report.rules.filter((r) => r.verdict !== "satisfied").map((r) => `${r.verdict}: ${r.message}`).join(" | ");
        lines.push(`${x.member.name}: ${x.report.status}${reasons ? ` (${reasons})` : ""}`);
    }
    // Takviyede besin tablosu notları anlamsız: tablo zorunlu değil.
    const quality = supp ? f.quality.filter((q) => !q.startsWith("nutrition_")) : f.quality;
    if (quality.length) lines.push(`Data quality notes: ${quality.join(", ")}`);

    return {
        engineVersion: ENGINE_VERSION,
        product,
        members: memberReports,
        owner,
        family: { status: familyStatus, affected, line: familyLine },
        badges: Array.from(new Set(badges)),
        highlights: { pros, cons },
        ingredientRisk,
        ingredientNotes,
        quality,
        assistantSummary: lines.join("\n"),
    };
}

/**
 * Eski uygulama sürümlerinin okuduğu alanlar (3.6.0 ve öncesi). Yeni kayıt bunları da yazar ki aynı hesap
 * güncellenmemiş cihazda açıldığında ekran çökmesin. Değerler Decision'dan gelir.
 */
export function legacyFields(f: ProductFacts, d: Decision) {
    const per = f.nutrition.per100;
    const mv = (k: keyof typeof per) => (per[k] && per[k]!.source !== "estimate" ? per[k]!.value : null);
    const carbs = mv("carbs"), fiber = mv("fiber");
    const net = carbs != null ? Math.max(0, carbs - (fiber ?? 0)) : null;
    const owner = d.owner;
    const carbRule = owner?.rules.find((r) => ["diet:KETO", "diet:LOW_CARB", "diet:ATKINS", "diet:DUKAN"].includes(r.ruleId));
    const level = (s: number | null) => (s == null ? "Average" : s <= 20 ? "Hazardous" : s <= 40 ? "Poor" : s <= 60 ? "Average" : s <= 80 ? "Good" : "Excellent");
    return {
        badges: d.badges.slice(0, 6),
        scores: {
            safety: { value: d.product.score ?? 0, level: level(d.product.score), color: "", breakdown: d.product.breakdown },
            compatibility: {
                value: owner?.score ?? d.product.score ?? 0,
                level: owner?.status ?? "none",
                color: owner?.color ?? STATUS_COLOR.none,
                verdict: owner?.title ?? "",
            },
        },
        nutrition_facts: {
            data_available: carbs != null,
            serving_size: f.nutrition.servingLabel,
            carbohydrates: carbs,
            fiber,
            sugar: mv("sugar"),
            protein: mv("protein"),
            sodium: mv("salt") != null ? Math.round((mv("salt")! / 2.5) * 1000) : null,
            saturated_fat: mv("satFat"),
            trans_fat: mv("transFat"),
        },
        keto_analysis: {
            is_keto_friendly: carbRule?.verdict === "satisfied",
            net_carb_estimate: net == null ? "UNKNOWN" : net < 5 ? "LOW" : net <= 10 ? "MEDIUM" : "HIGH",
            reasoning: carbRule?.message ?? "",
        },
        sugar_per_100g: mv("sugar"),
    };
}

/** Sıralama yardımcıları dışa açık (testler ve ekran). */
export { VERDICT_RANK, STATUS_RANK, hasProfileInput };
