/* Mağaza indirme raporları: App Store Connect (Sales and Trends) ve Google Play (Cloud Storage'daki aylık CSV).
 *   store_daily/{gün}   { day, ios?: {...}, android?: {...} }
 * App Store günü Pasifik saatine, Play günü UTC'ye göredir; İstanbul gününe çevrilmez, raporun kendi günü saklanır.
 * App Store raporu ertesi gün, Play raporu birkaç gün gecikmeyle gelir: son günler boş görünmesi olağandır.
 * Ayrıştırma başlık adına göre yapılır (sütun sırası değişse de bozulmaz). */
import { createSign } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

export const APPLE_APP_ID = "6778348937";
export const ANDROID_PACKAGE = "com.purescan.foods";

/* ───── App Store ───── */

export interface AppleConfig {
    keyId: string;
    issuerId: string;
    privateKey: string;
    vendorNumber: string;
}

export interface AppleDay {
    /** İlk kez indirme (ürün türü 1, 1F, 1T, F1). */
    downloads: number;
    /** Yeniden indirme (3, 3F, 3T, F3). */
    redownloads: number;
    /** Güncelleme (7, 7F, 7T, F7). */
    updates: number;
    /** Uygulama içi satın alma ve abonelik işlemleri (IA*, FI1). */
    iap: number;
    byType: Record<string, number>;
    countries: Record<string, number>;
}

const FIRST = new Set(["1", "1F", "1T", "F1", "1E", "1EP", "1EU"]);
const REDOWNLOAD = new Set(["3", "3F", "3T", "F3"]);
const UPDATE = new Set(["7", "7F", "7T", "F7"]);

/** App Store Connect API belirteci (ES256, en çok 20 dakika geçerli). */
export function appleJwt(cfg: AppleConfig, nowSec: number = Math.floor(Date.now() / 1000)): string {
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = b64({ alg: "ES256", kid: cfg.keyId, typ: "JWT" });
    const body = b64({ iss: cfg.issuerId, iat: nowSec, exp: nowSec + 15 * 60, aud: "appstoreconnect-v1" });
    const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: cfg.privateKey, dsaEncoding: "ieee-p1363" });
    return `${head}.${body}.${sig.toString("base64url")}`;
}

/** Özet satış raporunu (sekmeyle ayrılmış) uygulamaya göre toplar. Saf fonksiyon. */
export function parseAppleSales(tsv: string, appId: string = APPLE_APP_ID): AppleDay {
    const out: AppleDay = { downloads: 0, redownloads: 0, updates: 0, iap: 0, byType: {}, countries: {} };
    const lines = tsv.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return out;
    const head = lines[0].split("\t").map((h) => h.trim());
    const col = (name: string) => head.indexOf(name);
    const iType = col("Product Type Identifier");
    const iUnits = col("Units");
    const iApple = col("Apple Identifier");
    const iParent = col("Parent Identifier");
    const iCountry = col("Country Code");
    const iSku = col("SKU");
    if (iType < 0 || iUnits < 0) return out;
    // Uygulama içi satın alma satırlarında Apple Identifier ürünün kendisidir; uygulamaya Parent Identifier (SKU) ile bağlanır.
    let appSku = "";
    for (const l of lines.slice(1)) {
        const c = l.split("\t");
        if (iApple >= 0 && c[iApple]?.trim() === appId && iSku >= 0) appSku = c[iSku]?.trim() || appSku;
    }
    for (const l of lines.slice(1)) {
        const c = l.split("\t");
        const type = (c[iType] || "").trim();
        const units = Number(c[iUnits] || 0);
        if (!type || !Number.isFinite(units)) continue;
        const isApp = iApple >= 0 && c[iApple]?.trim() === appId;
        const isChild = !isApp && !!appSku && iParent >= 0 && c[iParent]?.trim() === appSku;
        if (!isApp && !isChild) continue;
        out.byType[type] = (out.byType[type] || 0) + units;
        if (FIRST.has(type)) {
            out.downloads += units;
            const country = iCountry >= 0 ? (c[iCountry] || "").trim() : "";
            if (country) out.countries[country] = (out.countries[country] || 0) + units;
        } else if (REDOWNLOAD.has(type)) out.redownloads += units;
        else if (UPDATE.has(type)) out.updates += units;
        else if (type.startsWith("IA") || type === "FI1") out.iap += units;
    }
    return out;
}

/** Bir günün raporunu indirir. Rapor henüz yoksa (404) null döner. */
export async function fetchAppleDay(cfg: AppleConfig, day: string): Promise<AppleDay | null> {
    const token = appleJwt(cfg);
    let lastError = "";
    // Rapor sürümü: 2026-12-04'te gerçek istekle sınandı, API özet rapor için 1_1 kabul ediyor (1_3 reddedildi).
    for (const version of ["1_1", "1_3", "1_0"]) {
        const url = "https://api.appstoreconnect.apple.com/v1/salesReports?" + new URLSearchParams({
            "filter[frequency]": "DAILY", "filter[reportType]": "SALES", "filter[reportSubType]": "SUMMARY",
            "filter[vendorNumber]": cfg.vendorNumber, "filter[reportDate]": day, "filter[version]": version,
        });
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/a-gzip, application/json" } });
        if (res.status === 404) return null;
        if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            const text = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString("utf8") : buf.toString("utf8");
            return parseAppleSales(text);
        }
        lastError = `${res.status}: ${(await res.text()).slice(0, 300)}`;
        // Sürüm hatası dışındaki hatalarda öbür sürümü denemek anlamsız.
        if (res.status !== 400) break;
    }
    throw new Error(`App Store raporu alınamadı (${day}) ${lastError}`);
}

/* ───── Google Play ───── */

/** Play CSV'sindeki bir günün bütün sayısal sütunları (başlık adı sadeleştirilmiş anahtarla). */
export type PlayDay = Record<string, number>;

const PLAY_KEYS: Record<string, string> = {
    "daily device installs": "deviceInstalls",
    "daily device uninstalls": "deviceUninstalls",
    "daily device upgrades": "deviceUpgrades",
    "daily user installs": "userInstalls",
    "daily user uninstalls": "userUninstalls",
    "total user installs": "totalUserInstalls",
    "current user installs": "currentUserInstalls",
    "current device installs": "currentDeviceInstalls",
    "active device installs": "activeDevices",
    "installs on active devices": "activeDevices",
    "install events": "installEvents",
    "update events": "updateEvents",
    "uninstall events": "uninstallEvents",
};

/** Play raporları UTF-16 gelir; BOM'a göre çözülür. */
export function decodePlayCsv(buf: Buffer): string {
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString("utf16le");
    if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) return Buffer.from(buf.subarray(2)).swap16().toString("utf16le");
    // BOM yoksa: ikinci bayt sıfırsa UTF-16LE, değilse UTF-8.
    return buf.length >= 2 && buf[1] === 0 ? buf.toString("utf16le") : buf.toString("utf8");
}

/** Yüklemeler "overview" CSV'sini güne göre ayrıştırır. Saf fonksiyon. */
export function parsePlayInstalls(csv: string, packageName: string = ANDROID_PACKAGE): Record<string, PlayDay> {
    const out: Record<string, PlayDay> = {};
    const lines = csv.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return out;
    const head = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, "").toLowerCase());
    const iDate = head.indexOf("date");
    const iPkg = head.indexOf("package name");
    if (iDate < 0) return out;
    for (const l of lines.slice(1)) {
        const c = l.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
        const day = c[iDate];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
        if (iPkg >= 0 && c[iPkg] && c[iPkg] !== packageName) continue;
        const row: PlayDay = {};
        head.forEach((h, i) => {
            const key = PLAY_KEYS[h];
            const n = Number(c[i]);
            if (key && Number.isFinite(n)) row[key] = n;
        });
        out[day] = row;
    }
    return out;
}

export type BucketReader = (bucket: string, path: string) => Promise<Buffer | null>;

/** Bir ayın Play raporunu okur. Dosya yoksa boş döner. */
export async function fetchPlayMonth(read: BucketReader, bucket: string, yyyymm: string): Promise<Record<string, PlayDay>> {
    const buf = await read(bucket, `stats/installs/installs_${ANDROID_PACKAGE}_${yyyymm}_overview.csv`);
    return buf ? parsePlayInstalls(decodePlayCsv(buf)) : {};
}

/* ───── Kendi ölçümüz: ilk taramasını yapan cihaz ───── */

export type DevicePlatform = "ios" | "android" | "other";

/** Cihaz sayacı belgesinin kimliğinden platform. iOS: IDFV (büyük harfli UUID), Android: 16 haneli onaltılık Android ID.
 * Kimliği alınamayan cihazlar ("fallback_" ile başlar) "other" sayılır. Saf fonksiyon. */
export function platformOfDeviceId(id: string): DevicePlatform {
    if (/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(id)) return "ios";
    if (/^[0-9a-f]{16}$/.test(id)) return "android";
    return "other";
}

export interface DeviceDay {
    day: string;
    ios: number;
    android: number;
    other: number;
}

/** Cihazları ilk kullanım gününe ve platforma göre toplar. Saf fonksiyon.
 * Girdi: device_limits belgelerinin kimliği ve oluşturulma zamanı (belge ilk tarama ya da sohbette oluşur). */
export function groupDevices(docs: Array<{ id: string; createdMs: number }>): { days: DeviceDay[]; totals: Record<DevicePlatform, number> } {
    const totals: Record<DevicePlatform, number> = { ios: 0, android: 0, other: 0 };
    const map = new Map<string, DeviceDay>();
    for (const d of docs) {
        const p = platformOfDeviceId(d.id);
        totals[p]++;
        if (!(d.createdMs > 0)) continue;
        const day = new Date(d.createdMs).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
        const row = map.get(day) || { day, ios: 0, android: 0, other: 0 };
        row[p]++;
        map.set(day, row);
    }
    return { days: [...map.values()].sort((a, b) => a.day.localeCompare(b.day)), totals };
}

/* ───── Eşitleme ───── */

function eachDay(from: string, to: string): string[] {
    const days: string[] = [];
    for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
    return days;
}

export interface StoreSyncResult {
    ios: number;
    android: number;
    errors: string[];
}

/** Aralıktaki mağaza rakamlarını çeker ve store_daily belgelerine yazar. Bir mağaza düşerse öbürü yine yazılır. */
export async function syncStores(
    db: Firestore,
    opts: { apple: AppleConfig | null; playBucket: string; read: BucketReader | null },
    from: string,
    to: string,
): Promise<StoreSyncResult> {
    const result: StoreSyncResult = { ios: 0, android: 0, errors: [] };
    const days = eachDay(from, to);

    // Anahtar henüz tanımlanmadıysa (yer tutucu değer) App Store adımı atlanır, Play yine çekilir.
    if (opts.apple && opts.apple.keyId.length > 5 && opts.apple.privateKey.length > 100 && opts.apple.vendorNumber.length > 3) {
        for (const day of days) {
            try {
                const ios = await fetchAppleDay(opts.apple, day);
                if (!ios) continue;
                await db.doc(`store_daily/${day}`).set({ day, ios, iosUpdatedAt: FieldValue.serverTimestamp() }, { merge: true });
                result.ios++;
            } catch (error: any) {
                result.errors.push(String(error?.message || error).slice(0, 300));
                break;
            }
        }
    }

    if (opts.read && opts.playBucket) {
        const months = [...new Set(days.map((d) => d.slice(0, 7).replace("-", "")))];
        for (const m of months) {
            try {
                const rows = await fetchPlayMonth(opts.read, opts.playBucket, m);
                for (const [day, android] of Object.entries(rows)) {
                    if (day < from || day > to) continue;
                    await db.doc(`store_daily/${day}`).set({ day, android, androidUpdatedAt: FieldValue.serverTimestamp() }, { merge: true });
                    result.android++;
                }
            } catch (error: any) {
                const msg = String(error?.message || error);
                if (/storage\.objects\.get|does not have .*access|403/.test(msg)) {
                    // Play Console izni verildikten sonra rapor klasörüne erişim 24 saate kadar gecikebilir: tek ileti yeter.
                    result.errors.push("Google Play raporlarına erişim henüz açılmadı. Play Console'da izin verildikten sonra 24 saate kadar sürebilir. App Store rakamları çekildi.");
                    break;
                }
                result.errors.push(`Play ${m}: ${msg.slice(0, 250)}`);
            }
        }
    }
    return result;
}
