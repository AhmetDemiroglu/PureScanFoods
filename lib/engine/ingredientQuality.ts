// İçerik kalitesi: içindekiler listesinin kendisinden, kodla hesaplanan 0-100 puan. Her taramada elde olan veridir
// (besin tablosu olmasa da). Beslenme niteliğinin (Nutri-Score) ölçmediği şeyleri ölçer: işlenmişlik, eklenmiş
// şeker, katkı riski, trans yağ kaynağı. Her bulgu yalnız bir kez sayılır.
import { getAdditiveInfo } from "../../constants/additives";
import { scoringRisk } from "./additiveEvidence";
import { processedEvidence, upfMarkerClasses, type MarkerClass } from "./facts";
import { tagsFromText } from "./lexicon";
import { fold } from "./text";
import {
    ADDED_SUGAR_PENALTY, ADDITIVE_PENALTY, PROCESSING_PENALTY, TRANS_FAT_MEASURED_MIN, TRANS_FAT_PENALTY,
} from "./thresholds";
import type { IngredientQuality, IngredientQualityItem, ProductFacts } from "./types";

/** Su: sıra hesabında sayılmaz. */
const WATER_NAMES = new Set([
    "water", "drinking water", "carbonated water", "sparkling water", "purified water", "spring water", "mineral water",
    "su", "icme suyu", "gazli su", "karbonatli su", "kaynak suyu", "maden suyu",
    "agua", "agua carbonatada", "agua con gas", "agua potable", "agua mineral",
]);
const isWater = (tech: string, name: string) => WATER_NAMES.has(fold(tech).trim()) || WATER_NAMES.has(fold(name).trim());

export function computeIngredientQuality(f: ProductFacts): IngredientQuality {
    const items: IngredientQualityItem[] = [];

    /* İşlenmişlik: NOVA grubu ve (NOVA 4'te) işaret sınıfı sayısı */
    const nova = f.nova.group;
    const classes = nova === 4 ? upfMarkerClasses(f.ingredients, f.additives, f.fullText) : [];
    let processing = 0;
    if (nova === 4) processing = Math.min(PROCESSING_PENALTY.max, PROCESSING_PENALTY.nova4Base + PROCESSING_PENALTY.perExtraMarker * Math.max(0, classes.length - 1));
    else if (nova === 3) processing = PROCESSING_PENALTY.nova3;
    else if (nova == null) processing = PROCESSING_PENALTY.unknown;
    if (processing > 0) {
        items.push({
            key: "processing", points: -processing, nova,
            markerClasses: classes.map((c) => c.cls) as MarkerClass[],
            // NOVA 4'te işaret sınıflarının, NOVA 3'te eklenen maddelerin (tuz, şeker, yağ) adları: kullanıcı gerekçeyi görür.
            evidence: nova === 3
                ? processedEvidence(f.ingredients, f.additives)
                : Array.from(new Set(classes.flatMap((c) => c.evidence))).slice(0, 5),
        });
    }

    /* Eklenmiş şeker: sözlükle doğrulanan ilk eklenmiş şeker içeriği, sırasına ya da basılı oranına göre */
    const isSugar = (ing: { tech: string; name: string }) => {
        const dict = tagsFromText(ing.tech, ing.name);
        return dict.includes("added_sugar") || dict.includes("honey");
    };
    const top = f.ingredients.map((ing, index) => ({ ing, index })).filter((x) => x.ing.parent == null);
    // Ceza sırası sudan arındırılmış listeye göredir; ekranda yazan sıra paketteki sıradır.
    const solid = top.filter((x) => !isWater(x.ing.tech, x.ing.name));
    const rootOf = (index: number): number => {
        let i = index;
        const seen = new Set<number>();
        while (f.ingredients[i]?.parent != null && !seen.has(i)) { seen.add(i); i = f.ingredients[i].parent as number; }
        return i;
    };
    const posIn = (list: typeof top, root: number): number => {
        const pos = list.findIndex((x) => x.index === root);
        return pos < 0 ? list.length : pos;
    };
    // Ürünün tamamı eklenmiş şeker (toz şeker, bal, şurup): su dışındaki bütün ana içerikler şeker.
    const sugarOnly = solid.length > 0 && solid.every((x) => isSugar(x.ing));
    let sugar: { points: number; name: string; position: number } | null = null;
    f.ingredients.forEach((ing, index) => {
        if (!isSugar(ing)) return;
        const root = rootOf(index);
        const rank = posIn(solid, root);
        let points: number;
        if (sugarOnly) points = ADDED_SUGAR_PENALTY.only;
        else if (ing.percent != null) {
            points = ing.percent >= ADDED_SUGAR_PENALTY.percentHigh ? ADDED_SUGAR_PENALTY.first
                : ing.percent >= ADDED_SUGAR_PENALTY.percentMid ? ADDED_SUGAR_PENALTY.top3 : ADDED_SUGAR_PENALTY.later;
        } else {
            points = rank === 0 ? ADDED_SUGAR_PENALTY.first : rank <= 2 ? ADDED_SUGAR_PENALTY.top3 : ADDED_SUGAR_PENALTY.later;
        }
        if (!sugar || points > sugar.points) sugar = { points, name: ing.name, position: posIn(top, root) };
    });
    if (sugar) {
        const s = sugar as { points: number; name: string; position: number };
        items.push({ key: "addedSugar", points: -s.points, evidence: [s.name], position: s.position + 1 });
    }

    /* Katkı riski: düzenleyici kaygısı belgelenmiş katkılar */
    const hazardous: string[] = [];
    const caution: string[] = [];
    for (const code of f.additives) {
        const risk = scoringRisk(code, getAdditiveInfo(code)?.risk);
        if (risk === "HAZARDOUS") hazardous.push(code);
        else if (risk === "CAUTION") caution.push(code);
    }
    const additive = Math.min(hazardous.length * ADDITIVE_PENALTY.hazardous, ADDITIVE_PENALTY.hazardousMax)
        + Math.min(caution.length * ADDITIVE_PENALTY.caution, ADDITIVE_PENALTY.cautionMax);
    if (additive > 0) items.push({ key: "additives", points: -additive, evidence: [...hazardous, ...caution] });

    /* Trans yağ: ölçülmüş değer varsa o, yoksa "kısmen hidrojenize" içerik. Tek ceza. */
    const tf = f.nutrition.per100.transFat;
    const trans = tf && tf.source !== "estimate" ? tf.value : null;
    const partial = f.ingredients.filter((i) => i.tags.includes("hydrogenated_partial"));
    if (trans != null ? trans > TRANS_FAT_MEASURED_MIN : partial.length > 0) {
        items.push({ key: "transFat", points: -TRANS_FAT_PENALTY, evidence: partial.map((p) => p.name).slice(0, 2) });
    }

    const score = Math.max(0, Math.min(100, 100 + items.reduce((a, it) => a + it.points, 0)));
    return { score, items, hazardous, caution };
}
