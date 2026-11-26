// Takviye tanıma sabit verileri. Kaynak: 2026-11-26 balık yağı kapsülü taraması (ekran görüntüsü), marka adı yazılmadı.
import { aiResult, ing } from "./_helpers.mjs";

export const balikYagiIngredients = [
    ing("Balık Yağı", "Fish oil", "animal", { allergens: ["FISH"], tags: ["fish"] }),
    ing("Yumuşak Kapsül", "Soft capsule", "animal", { tags: ["gelatin"] }),
    ing("Kapsül Bileşeni: Yenilebilir Jelatin", "Edible gelatin", "animal", { tags: ["gelatin"], parent_index: 1 }),
    ing("Sığır Jelatini", "Bovine gelatin", "animal", { tags: ["gelatin"], parent_index: 1 }),
    ing("Su", "Water", "mineral", { parent_index: 1 }),
    ing("Nem Verici (Gliserol)", "Glycerol", "either", { parent_index: 1 }),
    ing("Renklendirici (Demir Oksitler ve Hidroksitler)", "Iron oxides and hydroxides", "mineral", { tags: ["colorant"], parent_index: 1 }),
    ing("Sitikolin", "Citicoline", "synthetic"),
    ing("Emülgatör (Balmumu, beyaz ve sarı)", "Beeswax", "animal", { tags: ["emulsifier"] }),
    ing("Limon Meyve Kabuğu Yağı", "Lemon peel oil", "plant", { tags: ["flavoring"] }),
    ing("Metilkobalamin", "Methylcobalamin", "synthetic"),
];

// Ekrandaki tahmin (100 g): 700 kcal, 20 g doymuş yağ, 15 g protein.
export const balikYagiEstimate = { energy_kcal: 700, fat: 75, saturated_fat: 20, carbohydrates: 0, sugar: 0, fiber: 0, protein: 15, salt: 0 };

/** Etiket okuyucunun basılı başlıklarıyla (Supplement Facts kutusu fotoğrafta). */
export const balikYagiInput = (overrides = {}) => ({
    ai: aiResult({
        name: "Sitikolin Double Sitikolin, DHA, Omega 3 ve Vitamin B12 Takviye Edici Gıda",
        ingredients: balikYagiIngredients,
        estimate: balikYagiEstimate,
        additives: [{ code: "E172", name: "Demir oksitler", risk: "Safe", description: "" }, { code: "E422", name: "Gliserol", risk: "Safe", description: "" }, { code: "E901", name: "Balmumu", risk: "Safe", description: "" }],
        statements: { contains: ["FISH"], may_contain: [], raw: [] },
    }),
    method: "camera",
    label: { printedName: "Sitikolin Double", headings: ["SUPPLEMENT FACTS / İÇERİK", "ETKEN MADDELER", "1 YUMUŞAK KAPSÜLDE", "2 YUMUŞAK KAPSÜLDE", "BRD %"] },
    ...overrides,
});
