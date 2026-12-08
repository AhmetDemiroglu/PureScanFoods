// Tarama sırasında düşen hatanın TÜRÜNÜ belirler: kullanıcıya gösterilen açıklama buna göre seçilir.
// Eskiden her hata (galeri açılamadı, bağlantı koptu, sunucu cevap vermedi) "okunabilir gıda içeriği
// bulunamadı" metniyle gösteriliyordu. Kullanıcı fotoğrafın kötü olduğunu sanıyordu, oysa fotoğraf
// analize hiç gitmemişti.
// SAF modül: React Native'e bağlı değil (testte doğrudan çalışır).

import { isPickerLaunchError } from "./pickerRetry";

/**
 * gallery: galeri penceresi açılamadı (fotoğraf seçilemedi).
 * network: istek sunucuya ulaşmadı ya da süresinde cevap gelmedi.
 * service: sunucu ya da model hata döndürdü, cevap işlenemedi.
 */
export type ScanFailureKind = "gallery" | "network" | "service";

const NETWORK_CODE = /deadline-exceeded|unavailable|network/i;
const NETWORK_MESSAGE = /network request failed|network error|failed to fetch|timed? ?out|deadline-exceeded|no internet|offline/i;

export function classifyScanFailure(error: unknown): ScanFailureKind {
    if (isPickerLaunchError(error)) return "gallery";
    const e = error as { code?: unknown; message?: unknown } | null;
    const code = typeof e?.code === "string" ? e.code : "";
    const message = String(e?.message ?? error ?? "");
    if (NETWORK_CODE.test(code) || NETWORK_MESSAGE.test(message)) return "network";
    return "service";
}

/** Taramanın yolu: kayıtta ve açıklama seçiminde kullanılır. */
export type ScanMethod = "photo" | "gallery" | "barcode" | "text";

/** Sonuçsuz taramanın nedeni: görüntüde gıda yok, ya da gıda var ama içindekiler listesi okunamadı. */
export type EmptyScanReason = "not_food" | "unreadable";

/** Etiket okuyucunun cevabından nedeni çıkarır. null: liste okundu, tarama sonuçsuz değil. */
export function emptyScanReason(label: { isFood?: unknown; legible?: unknown; ingredientCount: number }): EmptyScanReason | null {
    if (label.isFood === false) return "not_food";
    if (label.legible === false || label.ingredientCount === 0) return "unreadable";
    return null;
}
