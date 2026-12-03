// Haftalık kullanım sınırları. Varsayılanlar koda gömülüdür; yönetim panelinden değiştirilen değerler
// config/app belgesinin "limits" alanından okunur (context/AuthContext.tsx dinler). SAF modül, Firebase'e bağlı değil.

export interface Limits {
    /** Cihaz başına haftalık tarama (misafir ve ücretsiz). */
    deviceScan: number;
    /** Hesap başına haftalık tarama (ücretsiz). */
    userScan: number;
    /** Cihaz başına haftalık Guru sohbeti. */
    deviceChat: number;
    /** Hesap başına haftalık Guru sohbeti. */
    userChat: number;
    /** Premium haftalık görsel üretimi. */
    premiumImage: number;
}

export const DEFAULT_LIMITS: Limits = { deviceScan: 3, userScan: 5, deviceChat: 5, userChat: 5, premiumImage: 10 };

/** Belgedeki değeri savunmacı okur: alan yoksa ya da bozuksa varsayılan geçerlidir (0 ile 1000 arası tam sayı). */
export function parseLimits(raw: unknown): Limits {
    const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const out = { ...DEFAULT_LIMITS };
    for (const key of Object.keys(DEFAULT_LIMITS) as Array<keyof Limits>) {
        const v = src[key];
        if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1000) out[key] = v;
    }
    return out;
}

let current: Limits = DEFAULT_LIMITS;
export const getLimits = (): Limits => current;
export const setLimits = (next: Limits): void => {
    current = next;
};
