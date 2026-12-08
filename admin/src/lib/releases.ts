// Kurulumlar ekranının sürüm uyarısı. Saf modül: React'e ve Firebase'e bağlı değil.
// Bir sürüm mağazada yayına girdiği kaydedilmeden açılan kurulumlar "yayın öncesi" sayılır ve sayılara girmez.
// Uyarı yalnız böyle bir sürüm varken çıkar: yayın kaydı olmayan, gerçek kurulumu olmayan ama yayın öncesi kurulumu olan sürüm.

export type Platform = "ios" | "android";

export interface PendingVersion {
    platform: Platform;
    version: string;
    /** Bu sürümle açılıp yayın öncesi sayılan kurulum sayısı */
    count: number;
    /** İlk kurulumun zamanı (ms), bilinmiyorsa 0 */
    firstSeenAt: number;
    /** Mobil yönetimindeki "en güncel" değeri, girilmemişse "" */
    latest: string;
}

interface InstallRow {
    platform?: string;
    appVersion?: string;
    firstVersion?: string;
    firstSeenAt?: number;
    test?: string;
}

const isPlatform = (p: unknown): p is Platform => p === "ios" || p === "android";

export function cmpVersion(a: string, b: string): number {
    const pa = a.split(".").map((x) => Number(x) || 0);
    const pb = b.split(".").map((x) => Number(x) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) return d < 0 ? -1 : 1;
    }
    return 0;
}

/**
 * @param rows installs.list satırları (test: "prerelease" | "emulator" | ... | "")
 * @param latest platform başına Mobil yönetimindeki en güncel sürüm
 * @param releases platform başına yayın kaydı (sürüm -> gün ya da "never"); eski sunucu göndermezse undefined
 */
export function pendingVersions(
    rows: InstallRow[],
    latest: Partial<Record<Platform, string>> | undefined,
    releases?: Partial<Record<Platform, Record<string, string>>>,
): PendingVersion[] {
    const groups = new Map<string, { platform: Platform; version: string; pre: number; real: number; firstSeenAt: number }>();
    for (const r of rows) {
        if (!isPlatform(r.platform)) continue;
        const version = String(r.firstVersion || r.appVersion || "");
        if (!version) continue;
        const key = `${r.platform}|${version}`;
        const g = groups.get(key) || { platform: r.platform, version, pre: 0, real: 0, firstSeenAt: 0 };
        if (r.test === "prerelease") {
            g.pre++;
            const at = typeof r.firstSeenAt === "number" ? r.firstSeenAt : 0;
            if (at && (!g.firstSeenAt || at < g.firstSeenAt)) g.firstSeenAt = at;
        } else if (!r.test) {
            g.real++;
        }
        groups.set(key, g);
    }
    const out: PendingVersion[] = [];
    for (const g of groups.values()) {
        // Yayın kaydı olan sürüm (yayın günü ya da "hiç yayınlanmadı") bilinçli bir durumdur, uyarı gerekmez.
        if (releases?.[g.platform]?.[g.version]) continue;
        // Gerçek kurulumu olan sürüm zaten yayında sayılıyor.
        if (g.pre === 0 || g.real > 0) continue;
        out.push({ platform: g.platform, version: g.version, count: g.pre, firstSeenAt: g.firstSeenAt, latest: latest?.[g.platform] || "" });
    }
    return out.sort((a, b) => (a.platform === b.platform ? cmpVersion(b.version, a.version) : a.platform === "android" ? -1 : 1));
}
