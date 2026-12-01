/* Sürüm kapısı: saf karar mantığı (React ve Firebase'siz, birim testli).
 * Firestore `config/app` belgesi konsoldan elle düzenlenir, o yüzden her alan savunmacı okunur.
 * BOZUK ya da EKSİK değer kimseyi kilitlemez (kapı açık kalır): yazım hatası tüm kullanıcıları
 * uygulamadan atmasın. Yalnız düzgün "a.b.c" biçimli ve mevcut sürümden büyük değer etki eder. */

export type GateLevel = "ok" | "soft" | "force";

export interface GateConfig {
    /** Bu sürümden DÜŞÜK olanlar uygulamayı kullanamaz (zorunlu güncelleme). */
    min?: unknown;
    /** Bu sürümden düşük olanlara kapatılabilir "yeni sürüm var" hatırlatması gösterilir. */
    latest?: unknown;
}

/** "4.3.0" -> [4,3,0]; biçim bozuksa null. En çok dört parça, her biri 0-9999. */
export function parseVersion(v: unknown): number[] | null {
    if (typeof v !== "string") return null;
    const s = v.trim();
    if (!/^\d{1,4}(\.\d{1,4}){0,3}$/.test(s)) return null;
    return s.split(".").map((p) => Number(p));
}

/** a < b ise negatif, eşitse 0, büyükse pozitif. Eksik parça 0 sayılır (4.3 = 4.3.0). */
export function compareVersions(a: number[], b: number[]): number {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const d = (a[i] || 0) - (b[i] || 0);
        if (d !== 0) return d;
    }
    return 0;
}

export function decideGate(current: unknown, cfg: GateConfig | null | undefined): GateLevel {
    const cur = parseVersion(current);
    if (!cur || !cfg) return "ok";
    const min = parseVersion(cfg.min);
    if (min && compareVersions(cur, min) < 0) return "force";
    const latest = parseVersion(cfg.latest);
    if (latest && compareVersions(cur, latest) < 0) return "soft";
    return "ok";
}

/** Platforma göre belgeden ilgili alanları seçer: iosMin/iosLatest ya da androidMin/androidLatest. */
export function gateConfigFor(platform: string, data: Record<string, unknown> | undefined | null): GateConfig | null {
    if (!data || (platform !== "ios" && platform !== "android")) return null;
    return { min: data[`${platform}Min`], latest: data[`${platform}Latest`] };
}
