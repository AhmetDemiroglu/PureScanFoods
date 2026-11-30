// Geçmişteki bir taramayı sonuç ekranının beklediği veriye çevirir. Geçmiş çekmecesi, ana ekrandaki
// son tarama şeridi, karşılaştırma seçicisi ve Guru aynı dönüşümü kullanır.
// Motor 4: yeni kayıtlar `facts` ve `engineVersion` taşır; eski kayıtlar okunurken lib/engine geçişi yapılır.
import type { ScanResult } from "./firestore";
import { buildDecision, factsOf, type ProfileInput } from "./engine";

// Bu oturumda sonradan besin tablosu eklenen taramalar. Ana ekran şeridi, geçmiş ve asistan listesi belgeyi
// yeniden çekene kadar eski kaydı elinde tutar; açıldığında güncel sonuç görünsün diye güncelleme burada da durur.
type ScanUpdate = Pick<ScanResult, "score" | "verdict" | "badges" | "miniData">;
const sessionUpdates = new Map<string, ScanUpdate>();

export function registerScanUpdate(scanId: string, update: ScanUpdate) {
  if (scanId) sessionUpdates.set(scanId, update);
}

function effective(item: ScanResult): ScanResult {
  const u = item.id ? sessionUpdates.get(item.id) : undefined;
  return u ? { ...item, ...u } : item;
}

export function scanToResultData(input: ScanResult) {
  const item = effective(input);
  const rawProduct = JSON.parse(item.miniData);
  const isNewFormat = rawProduct.product !== undefined;

  return isNewFormat
    ? {
        product: rawProduct.product,
        details: rawProduct.details,
        scores: rawProduct.scores,
        badges: item.badges,
        nutrition_facts: rawProduct.nutrition_facts,
        keto_analysis: rawProduct.keto_analysis,
        // "Gerçekte ne tüketiyorsun?" verisi: reopen'da modelin oranları + AI cache'i korunsun.
        composition: rawProduct.composition,
        sugar_per_100g: rawProduct.sugar_per_100g,
        facts: rawProduct.facts,
        engineVersion: rawProduct.engineVersion,
        generatedImageUrl: item.generatedImageUrl || null,
        scanId: item.id,
        override: item.override || null,
      }
    : {
        product: rawProduct,
        details: null,
        scores: {
          safety: { value: item.score, level: "unknown" },
          compatibility: { verdict: item.verdict, details: [] },
        },
        badges: item.badges,
        nutrition_facts: null,
        keto_analysis: null,
        generatedImageUrl: item.generatedImageUrl || null,
        scanId: item.id,
        override: item.override || null,
      };
}

export interface ScanSummary {
  /** Ürün puanı; bilinmiyorsa null (ekranda "?"). */
  score: number | null;
  /** Takviye edici gıda: puanlanmaz, rozette simge gösterilir. */
  supplement: boolean;
  /** Ana profilin GÜNCEL kararı (profil değişince liste de değişir); profil yoksa null. */
  verdict: string | null;
  /** Asistana giden doğrulanmış bulgular (sonuç ekranındakiyle aynı biçim). */
  assistant: string;
  /** İçerik adları (asistan bağlamı için). */
  ingredients: string[];
}

const summaryCache = new Map<string, ScanSummary>();

/**
 * Listeler için özet: sonuç ekranıyla aynı motor ve aynı güncel profil. Kayıttaki saklı puan ve yapay zeka
 * metni kullanılmaz; böylece liste ile ayrıntı ekranı çelişmez.
 */
export function scanSummary(
  input: ScanResult,
  ownerProfile: ProfileInput | undefined,
  t: (key: string, options?: any) => string,
  lang = "",
): ScanSummary {
  const item = effective(input);
  // Firebase'den yazılan düzeltme (override) ve sonradan eklenen besin tablosu (miniData değişir) da anahtarda:
  // güncellenen kayıt eski özetle kalmasın.
  const key = `${item.id}|${item.miniData?.length ?? 0}|${lang}|${JSON.stringify(ownerProfile || null)}|${JSON.stringify(item.override || null)}`;
  const hit = summaryCache.get(key);
  if (hit) return hit;
  let out: ScanSummary;
  try {
    const facts = factsOf(scanToResultData(item));
    const d = buildDecision(facts, [{ id: "main_user", name: "User", profile: ownerProfile }], t);
    out = {
      score: d.product.score,
      supplement: d.product.kind === "supplement",
      verdict: d.owner && d.owner.status !== "none" ? d.owner.title : null,
      assistant: d.assistantSummary,
      ingredients: facts.ingredients.filter((i) => i.parent == null).map((i) => i.name),
    };
  } catch {
    out = { score: typeof item.score === "number" ? item.score : null, supplement: false, verdict: null, assistant: "", ingredients: [] };
  }
  if (summaryCache.size > 500) summaryCache.clear();
  summaryCache.set(key, out);
  return out;
}
