// Sonuç verisini ekrana hazırlar: katkı listesine puanda sayılan ama yapay zekanın atladığı kodları ekler,
// NOVA metnini motorun NOVA grubuyla uyumlu kılar. Saf fonksiyon.
import { getAdditiveInfo, getNovaInfo } from "../../constants/additives";
import { resolveAdditiveCode } from "./facts";
import type { NsComponentKey, NutrientKey, ProductFacts } from "./types";

export type Lang = "tr" | "en" | "es";

const SUPPLEMENT_PROCESSING: Record<Lang, { label: string; description: string }> = {
    tr: { label: "Takviye edici gıda", description: "İşlenmişlik sınıfı (NOVA) gıdalar için tanımlıdır, takviyelere uygulanmaz." },
    en: { label: "Food supplement", description: "The processing class (NOVA) is defined for foods and does not apply to supplements." },
    es: { label: "Complemento alimenticio", description: "La clasificación de procesamiento (NOVA) se define para alimentos y no se aplica a los complementos." },
};

export function prepareDetails(details: any, f: ProductFacts, lang: Lang): any {
    const d = { ...(details || {}) };
    const aiAdditives: any[] = Array.isArray(d.additives) ? d.additives : [];
    const listed = new Set(aiAdditives.map((a) => resolveAdditiveCode(a?.code)).filter(Boolean));
    const missing = f.additives
        .filter((c) => !listed.has(c))
        .map((c) => {
            const info: any = getAdditiveInfo(c);
            return {
                code: c,
                name: lang === "tr" ? info.nameTr : lang === "es" ? info.nameEs : info.name,
                risk: info.risk === "HAZARDOUS" ? "Hazardous" : info.risk === "CAUTION" ? "Caution" : "Safe",
                description: lang === "tr" ? info.reasonTr : lang === "es" ? info.reasonEs : info.reason,
            };
        });
    d.additives = [...aiAdditives, ...missing];
    d.ingredients_full_text = f.fullText;

    // Takviye edici gıda: NOVA gıda için tanımlıdır, takviyeye işlenmişlik sınıfı yazılmaz.
    if (f.supplement?.is) {
        d.processing = {
            ...(d.processing || {}),
            nova_group: null,
            classification: SUPPLEMENT_PROCESSING[lang].label,
            description: SUPPLEMENT_PROCESSING[lang].description,
        };
        return d;
    }

    const group = f.nova.group;
    if (group) {
        const info = getNovaInfo(group);
        const label = lang === "tr" ? info.labelTr : lang === "es" ? info.labelEs : info.label;
        const aiGroup = Number(d.processing?.nova_group);
        d.processing = {
            ...(d.processing || {}),
            nova_group: group,
            classification: `${label} (NOVA ${group})`,
            ...(aiGroup !== group ? { description: lang === "tr" ? info.descriptionTr : lang === "es" ? info.descriptionEs : info.description } : {}),
        };
    }
    return d;
}

/** Nutri-Score bileşeninin dayandığı besin değeri: tabloda olmayan değerin bileşeni ekranda "~" ile gösterilir. */
export const COMPONENT_NUTRIENT: Partial<Record<NsComponentKey, NutrientKey>> = {
    energy: "energyKcal", satEnergy: "satFat", sugar: "sugar", satFat: "satFat", satRatio: "satFat", salt: "salt", protein: "protein",
};
const NUTRIENT_LABEL: Partial<Record<NutrientKey, string>> = { energyKcal: "energy", sugar: "sugar", satFat: "satFat", salt: "salt", protein: "protein" };

/** Tabloda olmayan değerlerin cümle içinde yazılacak adları: "tuz" ya da "tuz, protein" (engine.score.* çevirilerinden). */
export function missingNutrientNames(missing: NutrientKey[], t: (key: string) => string): string {
    return missing.map((k) => t(`engine.score.${NUTRIENT_LABEL[k] ?? k}`).toLowerCase()).join(", ");
}
