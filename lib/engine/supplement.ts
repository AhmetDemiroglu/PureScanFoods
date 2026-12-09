// Takviye edici gıda tanıma. İlke: takviye olmayan ürüne asla "takviye" denmez. Emin olunamayan ürün gıda yolunda kalır.
// Kaynak: Türk Gıda Kodeksi Takviye Edici Gıdalar Tebliği (2013/49): bu ürünler yalnız "takviye edici gıda" adıyla satılır.
// AB 2002/46/EC madde 6(1): satış adı "food supplement".
// Yapay zekanın "takviye" yargısı hiçbir yerde işaret sayılmaz. Yasal ad yalnız basılı metinde aranır:
// etiket okuyucunun basılı adı ve tarafsız başlık satırları, içindekiler metni, OFF adı, kullanıcının yazdığı metin.
// Yapay zekanın çevirdiği ürün adı aranmaz.
import { fold, hasTerm, stripPhrases } from "./text";
import type { ProductFacts, SupplementFacts } from "./types";

/** Yasal ad: tek başına yeter. */
export const SUPPLEMENT_NAME_TERMS = [
    // "gıda takviyesi" bilerek yok: pekmez, bal gibi gıdaların reklam metninde geçebiliyor, yasal ad değil.
    "takviye edici gida", "takviye edici gidadir", "takviye edici gidalar",
    "food supplement", "dietary supplement", "supplement facts",
    "complemento alimenticio", "complemento alimentario", "suplemento alimenticio", "suplemento dietetico", "suplemento dietario",
    "nahrungserganzungsmittel", "complement alimentaire", "integratore alimentare",
];
/** Olumsuz ve karşılaştırmalı kalıplar: aramadan önce silinir. */
const NAME_NEGATIONS = [
    "takviye edici gida degildir", "takviye edici gida degil", "takviye edici gida olarak kullanilmaz",
    "not a food supplement", "not a dietary supplement", "is not a supplement",
    "no es un complemento alimenticio", "no es un suplemento",
];

/**
 * Kapsül kabuğu: içindekiler listesinde, yalnız kabuk malzemesini anlatan ifadeler. İkinci bir işaretle birlikte sayılır.
 * Tek başına "kapsül" sayılmaz: "kapsül kahve" gibi gıdalarda da geçer (2026-11-26 simülatör denemesi).
 */
const SHELL_TERMS = [
    "yumusak kapsul", "sert kapsul", "bitkisel kapsul", "jelatin kapsul", "jelatinli kapsul", "kapsul bileseni",
    "kapsul bilesenleri", "kapsul kabugu", "kapsul materyali", "hpmc kapsul", "softgel", "softjel", "softjel kapsul",
    "soft capsule", "capsule shell", "gelatin capsule", "gelatine capsule", "vegetable capsule", "hpmc capsule",
    "capsula blanda", "capsula de gelatina", "capsula vegetal",
];
/** Kabuk sayılmayan içerik: kahve, çay ve kakao kapsülleri. */
const SHELL_EXCEPTIONS = [
    "kahve", "coffee", "espresso", "cafe", "kakao", "cocoa", "cikolata", "chocolate", "cay kapsul", "tea capsule",
];

/** Doz ifadesi: basılı başlıkta ya da porsiyon metninde. Kapsül kabuğuyla birlikte sayılır. */
const DOSE_TERMS = [
    "kapsulde", "1 kapsul", "2 kapsul", "1 yumusak kapsul", "2 yumusak kapsul", "kapsul basina", "softgel basina",
    "per capsule", "per softgel", "serving size 1 capsule", "serving size 2 capsules", "1 softgel", "2 softgels",
    "por capsula", "1 capsula", "2 capsulas",
    "gunluk doz", "onerilen gunluk alim", "onerilen gunluk doz", "recommended daily dose", "dosis diaria recomendada",
];

/** Etken madde tablosu başlığı: ilaç ve takviye dilidir, gıda etiketinde basılmaz. Doz birimiyle birlikte sayılır. */
// "etkin madde" bilerek yok: ilaç prospektüsünün terimidir (Etkin madde / Yardımcı maddeler).
const ACTIVE_TABLE_TERMS = [
    "etken madde", "etken maddeler", "aktif bilesen", "aktif bilesenler",
    "active ingredient", "active ingredients", "principio activo", "principios activos",
];
/** İlaç kutusu işaretleri: biri basılı metinde varsa iki işaretli yollar (2 ve 3) takviye demez. */
const DRUG_MARKERS = [
    "yardimci madde", "yardimci maddeler", "kullanma talimati", "recete ile satilir", "receteye tabi", "film tablet",
    "film kapli tablet", "excipients", "excipientes", "prescription only", "patient information leaflet",
    // ABD reçetesiz ilaç etiketi: "Drug Facts" başlığı ve "Inactive ingredients". Takviyede "Supplement Facts" ve
    // "Other ingredients" basılır; yasal ad yolu ilaç denetiminden önce çalıştığı için gerçek takviye etkilenmez.
    "drug facts", "inactive ingredient", "inactive ingredients",
];
/** Doz birimi: basılı başlıkta (ör. "Miktar (1 Kapsül)", "1 Saşedeki Miktar", "Miktarı (1 Damla)"). Sıvı doz için `isLiquidDose`. */
const DOSE_UNIT_TERMS = [
    "kapsul", "kapsulde", "tablet", "tablette", "damla", "damlada", "olcek", "sase", "sasede", "sasedeki",
    "jel form", "softgel", "capsule", "tablets", "drops", "sachet", "capsula", "comprimido", "gotas",
];

/**
 * Sıvı doz: başlıkta 100 ml'den küçük hacim ("5 ml", "10 ml'de", "1 tatlı kaşığındaki (5 ml)"). Şurup ve damla
 * etiketinde doz sütunu çoğu zaman yalnız hacimle basılır (2026-12-09 geri bildirimi: "ETKEN MADDE İÇERİKLERİ" + "5 ml").
 * 100 ml ve üstü gıda tablosunun tabanı ya da ambalaj hacmidir, doz sayılmaz: başlıkta böyle bir hacim de geçiyorsa
 * ("100 ml / 30 ml") başlık sayılmaz. Net miktar satırı ("Net: 20 ml") da doz değildir.
 */
const LIQUID_DOSE_BELOW_ML = 100;
const VOLUME_RE = /(?:^|[^\p{L}\p{N}.,])(\d{1,4}(?:[.,]\d+)?)\s?ml(?![\p{L}\p{N}])/gu;
export function isLiquidDose(heading: string): boolean {
    const text = fold(heading);
    if (hasTerm(text, "net")) return false;
    const volumes = Array.from(text.matchAll(VOLUME_RE), (m) => {
        // "1.500 ml" binliktir, "2,5 ml" ondalıktır.
        const raw = m[1];
        return /^\d{1,3}[.,]\d{3}$/.test(raw) ? Number(raw.replace(/[.,]/, "")) : Number(raw.replace(",", "."));
    });
    return volumes.length > 0 && volumes.every((v) => v > 0 && v < LIQUID_DOSE_BELOW_ML);
}

/** OFF kategorileri: yalnız ikinci işaret sayılır (TR'de nadir, ad bilgisi ayrıca doğrulanmadı). */
export const OFF_SUPPLEMENT_TAGS = ["en:dietary-supplements", "en:food-supplements"];

const joinFold = (xs: readonly string[]) => fold(xs.filter(Boolean).join(" ; "));
const firstHit = (folded: string, terms: readonly string[]): string | null => {
    for (const t of terms) if (hasTerm(folded, t)) return t;
    return null;
};

/** Metni satır ve cümlelere böler: kanıt satırında yalnız eşleşen parça gösterilir. */
const segments = (raw: string): string[] => raw.split(/[\n;|•]+|\.(?=\s|$)/).map((x) => x.trim()).filter(Boolean);

/** Ham metin parçasında eşleşen yasal adı, metindeki biçimiyle döner (kanıt satırı için). */
function nameHit(texts: readonly string[]): string | null {
    for (const raw of texts) {
        if (!raw) continue;
        const folded = stripPhrases(fold(raw), NAME_NEGATIONS);
        if (!firstHit(folded, SUPPLEMENT_NAME_TERMS)) continue;
        const seg = segments(raw).find((x) => firstHit(stripPhrases(fold(x), NAME_NEGATIONS), SUPPLEMENT_NAME_TERMS));
        return (seg || raw.trim()).slice(0, 120);
    }
    return null;
}

/**
 * facts içindeki basılı metinlerden takviye kararı. Saf fonksiyon: kayıtlı facts'e de uygulanır.
 * `override` Firebase'deki tarama belgesinden gelir ve kuralın yerine geçer.
 */
export function detectSupplement(f: Pick<ProductFacts, "ingredients" | "fullText" | "statements" | "nutrition" | "label">, override?: boolean | null): SupplementFacts {
    if (override === true || override === false) return { is: override, evidence: [], source: "override" };

    const label = f.label || { names: [], headings: [], offTags: [] };
    // 1. Yasal ad, basılı metinde.
    const printed = [...label.names, ...label.headings, f.fullText || "", ...(f.statements?.raw || [])];
    const legal = nameHit(printed);
    if (legal) return { is: true, evidence: [legal], source: "name" };

    // İlaç kutusu: iki işaretli yollar kullanılmaz (yasal ad ilaçta basılmaz, o yol yukarıda kaldı).
    if (firstHit(joinFold([...label.names, ...label.headings, f.fullText || "", ...(f.statements?.raw || [])]), DRUG_MARKERS)) {
        return { is: false, evidence: [], source: null };
    }

    // 2. İki işaret birlikte: içindekilerde kapsül kabuğu VE (doz ifadesi ya da OFF takviye kategorisi).
    const shell = f.ingredients.find((i) => {
        const text = fold(`${i.name} ; ${i.tech}`);
        return !firstHit(text, SHELL_EXCEPTIONS) && firstHit(text, SHELL_TERMS);
    });
    if (shell) {
        const doseText = joinFold([...label.headings, f.nutrition?.servingLabel || ""]);
        const dose = firstHit(doseText, DOSE_TERMS);
        const offTag = label.offTags.find((t) => OFF_SUPPLEMENT_TAGS.includes(t));
        if (dose || offTag) {
            const second = dose
                ? ([...label.headings, f.nutrition?.servingLabel || ""].find((h) => h && firstHit(fold(h), DOSE_TERMS)) || dose)
                : offTag!;
            return { is: true, evidence: [shell.name, String(second).trim().slice(0, 120)], source: "signals" };
        }
    }
    // 3. İki işaret birlikte, basılı başlıklarda: etken madde tablosu VE doz birimi (katı biçimde birim adı, sıvıda küçük hacim).
    const headingWith = (terms: readonly string[]) => label.headings.find((h) => firstHit(fold(h), terms));
    const activeHeading = headingWith(ACTIVE_TABLE_TERMS);
    const unitHeading = headingWith(DOSE_UNIT_TERMS) ?? label.headings.find(isLiquidDose);
    if (activeHeading && unitHeading) {
        return { is: true, evidence: [activeHeading.trim().slice(0, 120), unitHeading.trim().slice(0, 120)], source: "signals" };
    }
    return { is: false, evidence: [], source: null };
}

/** OFF kategori etiketlerinden yalnız takviyeyle ilgili olanlar (kayda bunlar yazılır). */
export function supplementOffTags(tags: unknown): string[] {
    if (!Array.isArray(tags)) return [];
    return tags.map((x) => String(x).toLowerCase()).filter((x) => OFF_SUPPLEMENT_TAGS.includes(x));
}
