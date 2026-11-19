// İçerik sözlüğü: yapay zekanın etiketine ikinci, bağımsız sinyal. Biri işaretlerse içerik işaretlenir.
// Sözlük yalnız İŞARETLEMEK için kullanılır; bir içeriğin sözlükte bulunmaması "uygun" kanıtı DEĞİLDİR.
import type { AllergenType } from "../allergens";
import { ALLERGEN_KEYWORDS, AMBIGUOUS_KEYWORDS } from "../matchingRules";
import {
    ARTIFICIAL_SWEETENER_KEYWORDS, ARTIFICIAL_COLOR_KEYWORDS, ARTIFICIAL_FLAVOR_KEYWORDS,
    INDUSTRIAL_EMULSIFIER_KEYWORDS, HARMFUL_PRESERVATIVE_KEYWORDS, ULTRA_PROCESSED_MARKER_KEYWORDS,
} from "../../constants/processingMarkers";
import type { IngredientTag } from "./types";
import { fold, hasTerm, stripPhrases } from "./text";

const SUGAR_NEGATIONS = [
    "no added sugar", "no added sugars", "without added sugar", "sugar free", "sugar-free", "unsweetened",
    "ilave şeker içermez", "ilave şekersiz", "şeker ilavesiz", "eklenmiş şeker yok", "şekersiz",
    "sin azúcar añadido", "sin azúcares añadidos", "sin azúcar", "sin azucar",
    "caramel color", "caramel colour", "karamel renklendirici", "color caramelo",
];

/** Etiket -> terimler (tr, en, es). Terimler fold() ile karşılaştırılır, çoğullar otomatik tanınır. */
export const TAG_TERMS: Partial<Record<IngredientTag, string[]>> = {
    added_sugar: [
        "sugar", "sucrose", "glucose", "fructose", "dextrose", "maltose", "corn syrup", "glucose syrup",
        "glucose-fructose syrup", "fructose-glucose syrup", "fructose syrup", "invert sugar", "invert syrup",
        "cane sugar", "brown sugar", "molasses", "syrup", "agave", "maple syrup", "date syrup", "rice syrup",
        "malt extract", "caramel", "fruit juice concentrate", "honey",
        "şeker", "toz şeker", "sukroz", "glikoz", "glukoz", "fruktoz", "dekstroz", "maltoz", "mısır şurubu",
        "glikoz şurubu", "glukoz şurubu", "glikoz-fruktoz şurubu", "fruktoz şurubu", "invert şeker",
        "invert şurup", "kamış şekeri", "esmer şeker", "pekmez", "şurup", "hurma şurubu", "malt ekstraktı",
        "karamel", "meyve suyu konsantresi", "bal",
        "azúcar", "sacarosa", "glucosa", "fructosa", "dextrosa", "maltosa", "jarabe", "jarabe de maíz",
        "jarabe de glucosa", "azúcar invertido", "azúcar de caña", "azúcar moreno", "melaza", "caramelo",
        "concentrado de zumo", "miel",
    ],
    honey: ["honey", "bal", "miel"],
    sweetener_artificial: [...ARTIFICIAL_SWEETENER_KEYWORDS],
    sweetener_polyol: [
        "sorbitol", "maltitol", "xylitol", "erythritol", "mannitol", "isomalt", "lactitol", "polyol",
        "e420", "e421", "e953", "e965", "e966", "e967", "e968",
        "ksilitol", "eritritol", "maltitol şurubu", "xilitol", "eritritol", "manitol", "isomaltitol",
    ],
    stevia: ["stevia", "steviol", "steviol glycoside", "e960", "e960a", "glucósido de esteviol", "steviol glikozit"],
    gluten_grain: [
        "wheat", "barley", "rye", "oat", "spelt", "kamut", "triticale", "malt", "semolina", "durum",
        "couscous", "bulgur", "seitan", "farina", "breadcrumb",
        "buğday", "arpa", "çavdar", "yulaf", "kavılca", "malt", "irmik", "kuskus", "bulgur", "galeta unu",
        "trigo", "cebada", "centeno", "avena", "espelta", "malta", "sémola", "cuscús", "pan rallado",
    ],
    whole_grain: [
        "whole grain", "wholegrain", "whole wheat", "wholemeal", "whole oat", "brown rice",
        "tam tahıl", "tam buğday", "tam buğday unu", "tam yulaf", "kepekli", "esmer pirinç",
        "integral", "grano entero", "trigo integral", "arroz integral",
    ],
    refined_grain: [
        "flour", "wheat flour", "white flour", "rice flour", "corn flour", "breadcrumb", "pasta", "noodle",
        "bread", "cracker", "biscuit", "white rice",
        "buğday unu", "pirinç unu", "mısır unu", "unu", "makarna", "şehriye", "ekmek", "bisküvi", "galeta",
        "harina", "harina de trigo", "harina de arroz", "harina de maíz", "pasta", "fideos", "pan", "galleta",
    ],
    starch: [
        "starch", "corn starch", "cornstarch", "potato starch", "tapioca", "dextrin",
        "nişasta", "mısır nişastası", "patates nişastası", "tapyoka", "dekstrin",
        "almidón", "almidón de maíz", "fécula", "tapioca", "dextrina",
    ],
    maltodextrin: ["maltodextrin", "maltodekstrin", "maltodextrina"],
    modified_starch: ["modified starch", "modifiye nişasta", "almidón modificado", "e1404", "e1412", "e1414", "e1420", "e1422", "e1442", "e1450"],
    dried_fruit: [
        "date", "dates", "date paste", "raisin", "sultana", "dried fig", "dried apricot", "prune", "dried fruit",
        "hurma", "hurma ezmesi", "kuru üzüm", "kuru incir", "kuru kayısı", "kuru erik", "kuru meyve",
        "dátil", "dátiles", "pasa", "pasas", "higo seco", "orejón", "ciruela pasa", "fruta deshidratada",
    ],
    fruit_juice: [
        "fruit juice", "apple juice", "orange juice", "grape juice", "juice concentrate",
        "meyve suyu", "elma suyu", "portakal suyu", "üzüm suyu",
        "zumo", "jugo", "zumo de manzana", "jugo de naranja",
    ],
    nut: [
        "almond", "hazelnut", "walnut", "cashew", "pistachio", "pecan", "macadamia", "brazil nut", "pine nut",
        "badem", "fındık", "ceviz", "kaju", "antep fıstığı", "çam fıstığı",
        "almendra", "avellana", "nuez", "anacardo", "pistacho", "piñón",
    ],
    peanut: ["peanut", "groundnut", "yer fıstığı", "cacahuete", "maní"],
    seed: ["sesame", "tahini", "sunflower seed", "pumpkin seed", "flaxseed", "linseed", "chia", "susam", "tahin", "ay çekirdeği", "kabak çekirdeği", "keten tohumu", "sésamo", "semilla"],
    legume: [
        "bean", "lentil", "chickpea", "pea", "soy", "soya", "soybean", "lupin",
        "fasulye", "mercimek", "nohut", "bezelye", "barbunya", "bakla",
        "judía", "frijol", "alubia", "lenteja", "garbanzo", "guisante", "soja", "altramuz",
    ],
    dairy: [
        "milk", "cream", "butter", "cheese", "yogurt", "yoghurt", "whey", "casein", "caseinate", "lactose",
        "ghee", "milk powder", "skimmed milk", "milk solids", "buttermilk", "kefir",
        "süt", "süt tozu", "krema", "tereyağı", "peynir", "yoğurt", "peynir altı suyu", "kazein", "kazeinat",
        "laktoz", "sade yağ", "ayran", "kefir", "kaymak", "lor",
        "leche", "leche en polvo", "nata", "crema", "mantequilla", "queso", "yogur", "suero de leche",
        "caseína", "caseinato", "lactosa", "requesón",
    ],
    lactose: ["lactose", "laktoz", "lactosa", "milk powder", "süt tozu", "leche en polvo", "whey", "peynir altı suyu", "suero de leche"],
    egg: ["egg", "egg yolk", "egg white", "albumin", "lysozyme", "yumurta", "yumurta sarısı", "yumurta akı", "albümin", "lizozim", "huevo", "yema", "clara de huevo", "albúmina", "lisozima"],
    meat: [
        "meat", "beef", "veal", "pork", "chicken", "turkey", "lamb", "mutton", "goat", "duck", "venison",
        "bacon", "ham", "sausage", "salami", "pepperoni", "chorizo", "mortadella", "gelatin",
        "et", "sığır", "sığır eti", "dana", "dana eti", "kuzu", "koyun", "keçi", "tavuk", "hindi", "ördek",
        "domuz", "sucuk", "salam", "sosis", "jambon", "pastırma", "kavurma", "kıyma",
        "carne", "res", "ternera", "cerdo", "puerco", "pollo", "pavo", "cordero", "cabra", "pato",
        "tocino", "beicon", "jamón", "salchicha", "chorizo",
    ],
    red_meat: [
        "beef", "veal", "pork", "lamb", "mutton", "goat", "venison", "bacon", "ham", "salami", "chorizo",
        "sığır", "sığır eti", "dana", "dana eti", "kuzu", "koyun", "keçi", "domuz", "sucuk", "pastırma", "kavurma", "kıyma",
        "res", "ternera", "cerdo", "puerco", "cordero", "cabra", "tocino", "jamón",
    ],
    processed_meat: [
        "bacon", "ham", "sausage", "salami", "pepperoni", "hot dog", "frankfurter", "chorizo", "mortadella",
        "cured meat", "smoked meat", "deli meat",
        "sucuk", "salam", "sosis", "jambon", "pastırma", "füme et", "kavurma",
        "tocino", "beicon", "jamón", "salchicha", "mortadela", "fiambre", "embutido", "carne curada",
    ],
    pork: [
        "pork", "lard", "bacon", "ham", "prosciutto", "pancetta", "pork gelatin",
        "domuz", "domuz eti", "domuz yağı", "domuz jelatini",
        "cerdo", "puerco", "manteca de cerdo", "tocino", "beicon", "jamón", "panceta",
    ],
    poultry: ["chicken", "turkey", "duck", "goose", "tavuk", "hindi", "ördek", "kaz", "pollo", "pavo", "pato", "oca"],
    fish: [...ALLERGEN_KEYWORDS.FISH],
    shellfish: [...ALLERGEN_KEYWORDS.CRUSTACEANS, ...ALLERGEN_KEYWORDS.MOLLUSCS],
    gelatin: ["gelatin", "gelatine", "collagen", "jelatin", "kolajen", "gelatina", "colágeno", "e441"],
    animal_fat: ["lard", "tallow", "animal fat", "suet", "iç yağı", "hayvansal yağ", "kuyruk yağı", "grasa animal", "sebo", "manteca de cerdo"],
    insect_derived: ["carmine", "cochineal", "e120", "shellac", "e904", "beeswax", "e901", "karmin", "koşnil", "şellak", "balmumu", "carmín", "cochinilla", "goma laca", "cera de abeja"],
    rennet: ["rennet", "animal rennet", "pepsin", "mayda", "şirden mayası", "cuajo", "pepsina"],
    alcohol: [
        "alcohol", "ethanol", "ethyl alcohol", "wine", "beer", "rum", "liqueur", "vodka", "whisky", "whiskey",
        "brandy", "cognac", "gin", "sherry",
        "alkol", "etil alkol", "şarap", "bira", "rom", "likör", "votka", "viski", "konyak", "rakı",
        "alcohol etílico", "vino", "cerveza", "ron", "licor", "coñac",
    ],
    caffeine: ["caffeine", "coffee", "espresso", "guarana", "matcha", "mate", "energy drink", "kafein", "kahve", "enerji içeceği", "cafeína", "café", "guaraná", "bebida energética"],
    cocoa: ["cocoa", "cacao", "chocolate", "kakao", "çikolata", "chocolate"],
    salt: ["salt", "sea salt", "sodium chloride", "rock salt", "tuz", "deniz tuzu", "kaya tuzu", "sodyum klorür", "iyotlu tuz", "sal", "sal marina", "cloruro de sodio"],
    msg: ["monosodium glutamate", "msg", "e621", "monosodyum glutamat", "glutamato monosódico"],
    palm_oil: ["palm", "palm oil", "palm fat", "palm kernel", "palm olein", "palm stearin", "palm yağı", "palmiye yağı", "palm çekirdek yağı", "palma", "aceite de palma", "grasa de palma", "palmiste"],
    hydrogenated_partial: ["partially hydrogenated", "kısmen hidrojenize", "parcialmente hidrogenado", "trans fat", "trans yağ", "grasa trans"],
    hydrogenated_full: ["fully hydrogenated", "tam hidrojenize", "totalmente hidrogenado"],
    vegetable_oil: [
        "vegetable oil", "sunflower oil", "rapeseed oil", "canola oil", "soybean oil", "corn oil", "cottonseed oil",
        "bitkisel yağ", "ayçiçek yağı", "kanola yağı", "soya yağı", "mısır yağı", "pamuk yağı",
        "aceite vegetal", "aceite de girasol", "aceite de colza", "aceite de soja", "aceite de maíz",
    ],
    flavoring: [...ARTIFICIAL_FLAVOR_KEYWORDS, "aroma", "flavor", "flavour", "natural flavor", "doğal aroma", "aromatizante", "saborizante"],
    colorant: [...ARTIFICIAL_COLOR_KEYWORDS, "colour", "color", "colorant", "colouring", "renklendirici", "renk verici", "colorante"],
    emulsifier: [...INDUSTRIAL_EMULSIFIER_KEYWORDS, "emulsifier", "lecithin", "e322", "emülgatör", "lesitin", "emulgente", "emulsionante", "lecitina", "mono- and diglycerides", "mono and diglycerides", "mono ve digliseritler", "mono y diglicéridos", "polyglycerol", "poligliserol", "sorbitan"],
    thickener: ["thickener", "xanthan", "guar", "carrageenan", "pectin", "e415", "e412", "e407", "e440", "kıvam artırıcı", "ksantan", "karragenan", "pektin", "espesante", "goma xantana", "carragenina"],
    preservative: [...HARMFUL_PRESERVATIVE_KEYWORDS, "preservative", "koruyucu", "conservante"],
    protein_isolate: ["protein isolate", "isolated soy protein", "hydrolyzed protein", "whey protein isolate", "izole protein", "hidrolize protein", "proteína aislada", "proteína hidrolizada"],
    raw: ["raw fish", "raw egg", "sushi", "sashimi", "ceviche", "çiğ balık", "çiğ yumurta", "pescado crudo", "huevo crudo"],
    unpasteurized: ["unpasteurized", "unpasteurised", "raw milk", "raw cheese", "pastörize edilmemiş", "çiğ süt", "çiğ peynir", "no pasteurizado", "sin pasteurizar", "leche cruda"],
    liver: ["liver", "pate", "pâté", "liverwurst", "karaciğer", "ciğer", "hígado", "paté"],
    high_mercury_fish: ["shark", "swordfish", "king mackerel", "tilefish", "bigeye tuna", "marlin", "köpek balığı", "kılıç balığı", "tiburón", "pez espada", "atún rojo"],
    soft_cheese: ["brie", "camembert", "gorgonzola", "roquefort", "blue cheese", "rokfor", "küflü peynir", "queso azul"],
    whole_nut_piece: ["whole almond", "whole hazelnut", "whole walnut", "whole peanut", "popcorn", "hard candy", "bütün badem", "bütün fındık", "patlamış mısır", "almendra entera", "palomitas"],
    fodmap_high: [
        "garlic", "onion", "inulin", "chicory root", "fructooligosaccharide", "apple", "pear", "mango", "watermelon",
        "sarımsak", "soğan", "inülin", "hindiba kökü", "elma", "armut", "karpuz",
        "ajo", "cebolla", "inulina", "raíz de achicoria", "manzana", "pera", "sandía",
    ],
    animal_ambiguous: [
        "natural flavor", "natural flavour", "flavoring", "aroma", "e471", "mono- and diglycerides", "mono and diglycerides",
        "glycerin", "glycerol", "e422", "vitamin d3", "cholecalciferol", "lanolin", "stearic acid", "e570", "l-cysteine", "e920", "enzyme",
        "doğal aroma", "mono ve digliseritler", "gliserin", "d3 vitamini", "kolekalsiferol", "stearik asit", "sistein", "enzim",
        "sabor natural", "mono y diglicéridos", "glicerina", "vitamina d3", "colecalciferol", "ácido esteárico", "cisteína", "enzima",
    ],
};

/** Bu etiketler fold edilmiş adla eşleşirken önce istisna ifadeleri silinir. */
const TAG_EXCEPTIONS: Partial<Record<IngredientTag, string[]>> = {
    added_sugar: SUGAR_NEGATIONS,
    dairy: [
        "coconut milk", "almond milk", "oat milk", "soy milk", "rice milk", "cocoa butter", "shea butter",
        "peanut butter", "nut butter", "cream of tartar", "coconut cream",
        "hindistan cevizi sütü", "badem sütü", "yulaf sütü", "soya sütü", "pirinç sütü", "kakao yağı",
        "fıstık ezmesi", "krem tartar", "leche de coco", "leche de almendra", "leche de avena", "leche de soja",
        "manteca de cacao", "mantequilla de cacahuete", "crema de cacahuete",
    ],
    meat: ["meat-free", "meatless", "etsiz", "sin carne", "coconut meat", "hindistan cevizi eti"],
    gluten_grain: ["buckwheat", "buck wheat", "karabuğday", "trigo sarraceno", "maltodextrin", "maltodekstrin", "gluten free oat", "glutensiz yulaf"],
    nut: ["nutmeg", "nuez moscada", "coconut", "hindistan cevizi", "küçük hindistan cevizi", "nut oil", "fındık yağı", "ceviz yağı"],
    legume: ["cocoa bean", "coffee bean", "vanilla bean", "kakao çekirdeği", "kahve çekirdeği", "grano de cacao", "grano de café", "vaina de vainilla"],
    refined_grain: ["pan-fried", "pan fried"],
};

/** Alerjen sözlüğü istisnaları (aynı mantık). */
const ALLERGEN_EXCEPTIONS: Partial<Record<AllergenType, string[]>> = {
    MILK: TAG_EXCEPTIONS.dairy,
    TREE_NUTS: ["nutmeg", "nuez moscada", "muskat", "küçük hindistan cevizi", "coconut", "hindistan cevizi"],
    GLUTEN: TAG_EXCEPTIONS.gluten_grain,
    EGGS: ["eggplant", "egg-free", "yumurtasız"],
    PEANUTS: ["peanut-free", "fıstıksız"],
};

/** İçerik adlarından (tech + görünen ad) etiketleri çıkarır. */
export function tagsFromText(...names: string[]): IngredientTag[] {
    const base = fold(names.filter(Boolean).join(" ; "));
    const out = new Set<IngredientTag>();
    for (const [tag, terms] of Object.entries(TAG_TERMS) as [IngredientTag, string[]][]) {
        const hay = stripPhrases(base, TAG_EXCEPTIONS[tag]);
        if (terms.some((term) => hasTerm(hay, term))) out.add(tag);
    }
    // Türetilen etiketler
    if (out.has("added_sugar") || out.has("dried_fruit") || out.has("refined_grain") || out.has("whole_grain")
        || out.has("starch") || out.has("maltodextrin") || out.has("modified_starch") || out.has("fruit_juice")) {
        out.add("carb_dense");
    }
    if (out.has("red_meat") || out.has("pork") || out.has("poultry") || out.has("processed_meat")) out.add("meat");
    return Array.from(out);
}

/** İçerik adlarından alerjenleri çıkarır (sözlük sinyali). */
export function allergensFromText(...names: string[]): AllergenType[] {
    const base = fold(names.filter(Boolean).join(" ; "));
    const out: AllergenType[] = [];
    for (const [allergen, terms] of Object.entries(ALLERGEN_KEYWORDS) as [AllergenType, string[]][]) {
        const hay = stripPhrases(base, ALLERGEN_EXCEPTIONS[allergen]);
        if (terms.some((term) => hasTerm(hay, term))) out.push(allergen);
    }
    return out;
}

/** Glutende belirsiz içerikler (maltodekstrin, nişasta, aroma...): kesin değil, dikkat. */
export function ambiguousGluten(...names: string[]): boolean {
    const hay = fold(names.filter(Boolean).join(" ; "));
    return (AMBIGUOUS_KEYWORDS.GLUTEN || []).some((term) => hasTerm(hay, term));
}

/** NOVA 4 işaretleri: kozmetik katkı sınıfları ve endüstriyel bileşenler (NOVA tanımı). */
export const UPF_MARKER_TERMS: string[] = [...ULTRA_PROCESSED_MARKER_KEYWORDS];

/* ───────────── OpenFoodFacts alerjen etiketleri ───────────── */
const OFF_ALLERGEN_MAP: Record<string, AllergenType> = {
    "en:gluten": "GLUTEN", "en:crustaceans": "CRUSTACEANS", "en:eggs": "EGGS", "en:fish": "FISH",
    "en:peanuts": "PEANUTS", "en:soybeans": "SOYBEANS", "en:milk": "MILK", "en:nuts": "TREE_NUTS",
    "en:celery": "CELERY", "en:mustard": "MUSTARD", "en:sesame-seeds": "SESAME",
    "en:sulphur-dioxide-and-sulphites": "SULPHITES", "en:lupin": "LUPIN", "en:molluscs": "MOLLUSCS",
};
export function allergensFromOffTags(tags: unknown): AllergenType[] {
    if (!Array.isArray(tags)) return [];
    const out = new Set<AllergenType>();
    for (const t of tags) {
        const a = OFF_ALLERGEN_MAP[String(t).toLowerCase()];
        if (a) out.add(a);
    }
    return Array.from(out);
}

/* ───────────── Beyan metni ("içerebilir") ayrıştırma ───────────── */
const MAY_CONTAIN_MARKERS = [
    "may contain", "may contain traces", "traces of", "produced in a facility", "made on equipment",
    "içerebilir", "eser miktarda", "iz miktarda", "aynı tesiste", "aynı hatta",
    "puede contener", "trazas de", "elaborado en una planta",
];
const CONTAINS_MARKERS = ["contains", "allergen", "içerir", "alerjen", "contiene", "alérgenos"];

/** Serbest beyan satırlarından "içerir" ve "içerebilir" alerjenlerini çıkarır. */
export function parseStatements(lines: string[]): { contains: AllergenType[]; mayContain: AllergenType[] } {
    const contains = new Set<AllergenType>();
    const mayContain = new Set<AllergenType>();
    // Her satır cümlelere bölünür: içerik metninin sonundaki "Eser miktarda ... içerebilir." cümlesi ayrı ele alınır.
    const sentences = lines.flatMap((l) => String(l ?? "").split(/[.;\n]+/));
    for (const raw of sentences) {
        const line = fold(raw);
        if (!line) continue;
        const isMay = MAY_CONTAIN_MARKERS.some((m) => line.includes(fold(m)));
        const isContains = !isMay && CONTAINS_MARKERS.some((m) => line.includes(fold(m)));
        if (!isMay && !isContains) continue;
        for (const a of allergensFromText(line)) (isMay ? mayContain : contains).add(a);
    }
    return { contains: Array.from(contains), mayContain: Array.from(mayContain) };
}
