/* Test cihazlarını gerçek kullanıcılardan ayırır. Panel sayıları (kurulum, kullanıcı, etkin, bildirim erişimi)
 * test kurulumlarını ve o kurulumlarda açılan hesapları saymaz.
 * Bir kurulum şu durumlarda test sayılır:
 *   manual      panelden elle işaretlendi (kurulum, cihaz karması ya da kullanıcı)
 *   emulator    Android emülatörü (model "sdk_gphone..." gibi)
 *   repeat      aynı cihazda 3 ya da daha çok ayrı kurulum (mağaza inceleme robotları, kendi deneme cihazımız)
 *   prerelease  sürüm o platformda yayına girmeden önce açıldı (simülatör, mağaza incelemesi, TestFlight)
 * Yayın günü admin_settings/testing.releases içinde durur. iOS için App Store'daki canlı sürüm kendiliğinden okunup
 * yazılır; Android için Mobil yönetiminde "güncel sürüm" yükseltilince yazılır. "never": o sürüm o platformda hiç
 * yayınlanmadı (ör. iOS 4.4.0 incelemeden çekildi), o sürümle açılan kurulum hep test sayılır.
 * Ayarlar admin_settings/testing belgesindedir (istemciye kapalı). */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { istanbulDay } from "./usage";

export type TestReason = "manual" | "emulator" | "repeat" | "prerelease";
export const REPEAT_LIMIT = 3;

export interface TestSettings {
    installs: string[];
    hashes: string[];
    uids: string[];
    /** Elle "gerçek" denen kurulumlar: kendiliğinden kurallar bunlara uygulanmaz. */
    real: string[];
    releases: Record<string, Record<string, string>>;
    latest: Record<string, string>;
}

export interface InstallLite {
    id: string;
    uid?: string;
    uids?: string[];
    deviceHash?: string;
    platform?: string;
    model?: string;
    appVersion?: string;
    firstVersion?: string;
    firstSeenDay?: string;
}

const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 200).slice(0, 2000) : []);

export function parseTestSettings(data: Record<string, any> | undefined | null, app: Record<string, any> | undefined | null): TestSettings {
    const releases: Record<string, Record<string, string>> = { ios: {}, android: {} };
    for (const p of ["ios", "android"]) {
        const m = data?.releases?.[p];
        if (m && typeof m === "object") {
            for (const [ver, day] of Object.entries(m)) {
                if (/^\d{1,3}(\.\d{1,3}){0,3}$/.test(ver) && typeof day === "string" && (day === "never" || /^\d{4}-\d{2}-\d{2}$/.test(day))) releases[p][ver] = day;
            }
        }
    }
    return {
        installs: strList(data?.installs), hashes: strList(data?.hashes), uids: strList(data?.uids), real: strList(data?.real),
        releases,
        latest: { ios: typeof app?.iosLatest === "string" ? app.iosLatest : "", android: typeof app?.androidLatest === "string" ? app.androidLatest : "" },
    };
}

export function cmpVersion(a: string, b: string): number {
    const pa = a.split(".").map((x) => Number(x) || 0);
    const pb = b.split(".").map((x) => Number(x) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) return d < 0 ? -1 : 1;
    }
    return 0;
}

const EMULATOR_RE = /^(sdk_gphone|sdk_phone|android sdk built for|emulator|generic)|simulator/i;

/** Her kurulum için test nedeni (gerçekse yok). Saf fonksiyon. */
export function classifyInstalls(installs: InstallLite[], s: TestSettings): Map<string, TestReason> {
    const out = new Map<string, TestReason>();
    const manualInstalls = new Set(s.installs);
    const manualHashes = new Set(s.hashes);
    const manualUids = new Set(s.uids);
    const real = new Set(s.real);
    const perHash = new Map<string, number>();
    for (const i of installs) if (i.deviceHash) perHash.set(i.deviceHash, (perHash.get(i.deviceHash) || 0) + 1);
    for (const i of installs) {
        const uids = i.uids && i.uids.length ? i.uids : i.uid ? [i.uid] : [];
        if (manualInstalls.has(i.id) || (i.deviceHash && manualHashes.has(i.deviceHash)) || uids.some((u) => manualUids.has(u))) {
            out.set(i.id, "manual");
            continue;
        }
        if (real.has(i.id)) continue;
        if (i.platform === "android" && i.model && EMULATOR_RE.test(i.model)) {
            out.set(i.id, "emulator");
            continue;
        }
        if (i.deviceHash && (perHash.get(i.deviceHash) || 0) >= REPEAT_LIMIT) {
            out.set(i.id, "repeat");
            continue;
        }
        const ver = i.firstVersion || i.appVersion || "";
        const platform = i.platform || "";
        if (ver && (platform === "ios" || platform === "android")) {
            const released = s.releases[platform]?.[ver];
            if (released) {
                if (released === "never" || (i.firstSeenDay && i.firstSeenDay < released)) out.set(i.id, "prerelease");
            } else if (s.latest[platform] && cmpVersion(ver, s.latest[platform]) > 0) {
                out.set(i.id, "prerelease");
            }
        }
    }
    return out;
}

export interface TestInfo {
    settings: TestSettings;
    reasons: Map<string, TestReason>;
    installs: Set<string>;
    uids: Set<string>;
}

/** Test kurulumlarında görülen bütün hesaplar test sayılır; aynı hesap gerçek bir kurulumda da görüldüyse sayılmaz. */
export function testUidsOf(installs: InstallLite[], reasons: Map<string, TestReason>, manualUids: string[]): Set<string> {
    const test = new Set<string>(manualUids);
    const real = new Set<string>();
    for (const i of installs) {
        const uids = i.uids && i.uids.length ? i.uids : i.uid ? [i.uid] : [];
        for (const u of uids) (reasons.has(i.id) ? test : real).add(u);
    }
    for (const u of real) if (!manualUids.includes(u)) test.delete(u);
    return test;
}

/** App Store'daki uygulama kimliği (mağaza sayfasında herkese açık). */
const APP_STORE_ID = "6778348937";
let storeCheckAt = 0;

/** App Store'daki canlı iOS sürümünü okur; yayın günü kayıtlı değilse yazar. Saatte en çok bir kez, hata sessiz geçer. */
async function syncIosRelease(db: Firestore, settings: TestSettings, fetcher: typeof fetch = fetch): Promise<boolean> {
    if (Date.now() - storeCheckAt < 60 * 60 * 1000) return false;
    storeCheckAt = Date.now();
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3000);
        const res = await fetcher(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=tr`, { signal: ctrl.signal });
        clearTimeout(timer);
        const r = ((await res.json()) as any)?.results?.[0];
        const ver = typeof r?.version === "string" && /^\d{1,3}(\.\d{1,3}){0,3}$/.test(r.version) ? r.version : "";
        const at = Date.parse(String(r?.currentVersionReleaseDate || ""));
        if (!ver || !at || settings.releases.ios[ver]) return false;
        await db.doc("admin_settings/testing").set({ releases: { ios: { [ver]: istanbulDay(new Date(at)) } } }, { merge: true });
        return true;
    } catch {
        return false;
    }
}

let cache: { at: number; info: TestInfo } | null = null;

export function dropTestCache(): void {
    cache = null;
}

export async function loadTestInfo(db: Firestore, fresh = false): Promise<TestInfo> {
    if (!fresh && cache && Date.now() - cache.at < 60 * 1000) return cache.info;
    const [snap, settingsSnap, appSnap] = await Promise.all([
        db.collection("installs").select("uid", "uids", "deviceHash", "platform", "model", "appVersion", "firstVersion", "firstSeenDay").get(),
        db.doc("admin_settings/testing").get(),
        db.doc("config/app").get(),
    ]);
    const installs: InstallLite[] = snap.docs.map((d) => ({
        id: d.id, uid: d.get("uid"), uids: d.get("uids"), deviceHash: d.get("deviceHash"), platform: d.get("platform"),
        model: d.get("model"), appVersion: d.get("appVersion"), firstVersion: d.get("firstVersion"), firstSeenDay: d.get("firstSeenDay"),
    }));
    let settings = parseTestSettings(settingsSnap.data(), appSnap.data());
    if (await syncIosRelease(db, settings)) settings = parseTestSettings((await db.doc("admin_settings/testing").get()).data(), appSnap.data());
    const reasons = classifyInstalls(installs, settings);
    const info: TestInfo = { settings, reasons, installs: new Set(reasons.keys()), uids: testUidsOf(installs, reasons, settings.uids) };
    cache = { at: Date.now(), info };
    return info;
}

/** Elle işaretleme. kind: install | uid. on: true test, false gerçek (kendiliğinden kuralı da ezer). */
export async function markTest(db: Firestore, kind: "install" | "uid", id: string, on: boolean): Promise<void> {
    const ref = db.doc("admin_settings/testing");
    if (kind === "uid") {
        await ref.set({ uids: on ? FieldValue.arrayUnion(id) : FieldValue.arrayRemove(id) }, { merge: true });
    } else {
        await ref.set(
            on ? { installs: FieldValue.arrayUnion(id), real: FieldValue.arrayRemove(id) } : { installs: FieldValue.arrayRemove(id), real: FieldValue.arrayUnion(id) },
            { merge: true },
        );
    }
    dropTestCache();
}

/** "Güncel sürüm" yükseltilince o sürümün yayın günü yazılır (ilk yazılan gün korunur). */
export async function recordReleases(db: Firestore, before: Record<string, any> | null, after: Record<string, any>, now: Date = new Date()): Promise<void> {
    const ref = db.doc("admin_settings/testing");
    const cur = parseTestSettings((await ref.get()).data(), null);
    const patch: Record<string, Record<string, string>> = {};
    for (const [platform, key] of [["ios", "iosLatest"], ["android", "androidLatest"]] as const) {
        const ver = String(after[key] || "");
        if (!ver || ver === String(before?.[key] || "") || cur.releases[platform][ver]) continue;
        patch[platform] = { [ver]: istanbulDay(now) };
    }
    if (Object.keys(patch).length) {
        await ref.set({ releases: patch }, { merge: true });
        dropTestCache();
    }
}
