// Metin eşleştirme: üç dilde (tr, en, es) kelime sınırına duyarlı, çoğul ve sık ekleri tanıyan arama.
// Eski eşleştirici ("(^|[^a-z])kw([^a-z]|$)") "eggs", "peanuts", "oats" gibi çoğulları kaçırıyordu.

/** Küçük harfe çevirir, aksanları siler, ı -> i. Hem metin hem arama terimi aynı işlemden geçer. */
export function fold(input: unknown): string {
    return String(input ?? "")
        .toLowerCase()
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/ı/g, "i")
        .replace(/\be\s*-?\s*(\d{3,4}[a-z]?)\b/g, "e$1") // "E 471", "E-471" -> "e471"
        .replace(/\s+/g, " ")
        .trim();
}

// İngilizce ve İspanyolca çoğul (-s, -es), Türkçe çoğul (-ler, -lar) ve tamlama ekleri (-i, -u, -si, -su).
const SUFFIX = "(?:s|es|ler|lar|leri|lari|i|u|si|su|ni|nu)?";
const reCache = new Map<string, RegExp>();

function termRegex(term: string): RegExp {
    let re = reCache.get(term);
    if (!re) {
        const escaped = fold(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        re = new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}${SUFFIX}(?=[^\\p{L}\\p{N}]|$)`, "u");
        reCache.set(term, re);
    }
    return re;
}

/** `folded` önceden fold() edilmiş metin olmalı. */
export function hasTerm(folded: string, term: string): boolean {
    if (!folded || !term) return false;
    return termRegex(term).test(folded);
}

/** Listeden eşleşen ilk terimi döner. */
export function firstTerm(folded: string, terms: readonly string[]): string | null {
    for (const t of terms) if (hasTerm(folded, t)) return t;
    return null;
}

/** İstisna ifadelerini metinden siler (ör. "coconut milk" süt sayılmasın). */
export function stripPhrases(folded: string, phrases: readonly string[] | undefined): string {
    if (!phrases || phrases.length === 0) return folded;
    let out = ` ${folded} `;
    for (const p of phrases) {
        const fp = fold(p);
        if (!fp) continue;
        out = out.split(fp).join(" ");
    }
    return out.replace(/\s+/g, " ").trim();
}
