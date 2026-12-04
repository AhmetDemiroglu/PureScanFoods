/* Uygulamanın gönderdiği kayıtlar: kurulum (günde bir), hata ve push token.
 *   installs/{kurulumKimliği}   cihaz başına tek belge: platform, sürüm, dil, ilk ve son görülme, push token
 *   error_log/{id}              istemci ve sunucu hataları (ortak liste)
 *   error_limits/{uid}          günlük hata kaydı sınırı
 * Cihaz kimliğinin kendisi saklanmaz, yalnız karması (kampanya kilidiyle aynı karma). */
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { deviceHashOf } from "../campaigns";
import { isExpoToken } from "./push";
import { istanbulDay } from "./usage";

export const ERROR_DAILY_LIMIT = 40;

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const tag = (v: unknown, re: RegExp): string => (typeof v === "string" && re.test(v) ? v : "");

export interface InstallInput {
    installId: string;
    deviceHash: string | null;
    platform: string;
    osVersion: string;
    appVersion: string;
    build: string;
    lang: string;
    region: string;
    model: string;
    premium: boolean;
    pushToken: string | null;
    /** true: kullanıcı bildirim iznini reddetmiş ya da çıkış yapmış; token silinir. */
    pushOff: boolean;
    /** Kampanya ve duyuru bildirimi onayı. Göndermeyen eski sürümlerde false sayılır. */
    marketing: boolean;
    /** Bildirim onay ekranının durumu: accepted, declined (şimdi değil), denied (sistem izni reddedildi). Boş: henüz sorulmadı. */
    pushOptIn: string;
    pushOptInAsks: number;
}

/** İstemci verisini savunmacı okur; kurulum kimliği geçersizse null. Saf fonksiyon. */
export function parseInstall(data: Record<string, unknown>): InstallInput | null {
    const installId = tag(data.installId, /^[A-Za-z0-9-]{16,64}$/);
    if (!installId) return null;
    const platform = data.platform === "ios" || data.platform === "android" ? data.platform : "";
    if (!platform) return null;
    return {
        installId,
        deviceHash: deviceHashOf(data.deviceId),
        platform,
        osVersion: tag(data.osVersion, /^[0-9A-Za-z. _-]{1,24}$/),
        appVersion: tag(data.appVersion, /^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/),
        build: tag(String(data.build ?? ""), /^[0-9]{1,8}$/),
        lang: tag(String(data.lang || "").toLowerCase().slice(0, 2), /^[a-z]{2}$/),
        region: tag(String(data.region || "").toUpperCase(), /^[A-Z]{2}$/),
        model: str(data.model, 60),
        premium: data.premium === true,
        pushToken: isExpoToken(data.pushToken) ? data.pushToken : null,
        pushOff: data.pushOff === true,
        marketing: data.marketing === true,
        pushOptIn: data.pushOptIn === "accepted" || data.pushOptIn === "declined" || data.pushOptIn === "denied" ? data.pushOptIn : "",
        pushOptInAsks: typeof data.pushOptInAsks === "number" && data.pushOptInAsks >= 1 && data.pushOptInAsks <= 9 ? Math.floor(data.pushOptInAsks) : 0,
    };
}

/** Kurulum kaydı. Misafir hesaptan kayıtlı hesaba geçiş burada yakalanır:
 * aynı kurulumda önceki kullanıcı farklıysa yeni kullanıcının belgesine linkedFrom yazılır. */
export async function registerInstall(db: Firestore, uid: string, anonymous: boolean, input: InstallInput): Promise<{ ok: true; first: boolean }> {
    const ref = db.doc(`installs/${input.installId}`);
    const day = istanbulDay();
    const first = await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const prevUid = snap.exists ? String(snap.get("uid") || "") : "";
        const base: Record<string, unknown> = {
            uid,
            anonymous,
            uids: FieldValue.arrayUnion(uid),
            platform: input.platform,
            osVersion: input.osVersion,
            appVersion: input.appVersion,
            build: input.build,
            lang: input.lang,
            region: input.region,
            model: input.model,
            premium: input.premium,
            // Tanıtım bildirimi yalnız bu alan true olan kurulumlara gider (App Store kuralı 4.5.4).
            marketing: input.marketing,
            lastSeenAt: FieldValue.serverTimestamp(),
            lastSeenDay: day,
        };
        if (input.deviceHash) base.deviceHash = input.deviceHash;
        if (input.pushOptIn) {
            base.pushOptIn = input.pushOptIn;
            base.pushOptInAsks = input.pushOptInAsks;
        }
        if (input.pushToken) {
            base.pushToken = input.pushToken;
            base.pushAt = FieldValue.serverTimestamp();
            base.pushGoneAt = FieldValue.delete();
            base.pushGoneDay = FieldValue.delete();
        } else if (input.pushOff) {
            base.pushToken = FieldValue.delete();
        }
        if (!snap.exists) {
            base.firstSeenAt = FieldValue.serverTimestamp();
            base.firstSeenDay = day;
            base.firstVersion = input.appVersion;
        }
        tx.set(ref, base, { merge: true });

        const userPatch: Record<string, unknown> = {
            lastActiveAt: FieldValue.serverTimestamp(),
            platform: input.platform,
            appVersion: input.appVersion,
            lang: input.lang,
            region: input.region,
        };
        if (prevUid && prevUid !== uid && !anonymous) userPatch.linkedFrom = FieldValue.arrayUnion(prevUid);
        tx.set(db.doc(`users/${uid}`), userPatch, { merge: true });
        return !snap.exists;
    });
    return { ok: true, first };
}

/** Çıkışta çağrılır: token silinir, kurulum belgesi kalır. Yalnız kurulumun son kullanıcısı silebilir. */
export async function dropPushToken(db: Firestore, uid: string, installIdRaw: unknown): Promise<{ ok: boolean }> {
    const installId = tag(installIdRaw, /^[A-Za-z0-9-]{16,64}$/);
    if (!installId) return { ok: false };
    const ref = db.doc(`installs/${installId}`);
    const snap = await ref.get();
    if (!snap.exists || snap.get("uid") !== uid) return { ok: false };
    await ref.update({ pushToken: FieldValue.delete() });
    return { ok: true };
}

export interface ErrorInput {
    kind: string;
    message: string;
    stack: string;
    screen: string;
    installId: string;
    platform: string;
    appVersion: string;
    build: string;
    fatal: boolean;
    extra: string;
}

export function parseErrorReport(data: Record<string, unknown>): ErrorInput | null {
    const message = str(data.message, 500).trim();
    if (!message) return null;
    let extra = "";
    try {
        extra = data.extra === undefined ? "" : JSON.stringify(data.extra).slice(0, 1500);
    } catch {
        extra = "";
    }
    return {
        kind: tag(data.kind, /^[a-z_]{1,24}$/) || "js",
        message,
        stack: str(data.stack, 4000),
        screen: str(data.screen, 120),
        installId: tag(data.installId, /^[A-Za-z0-9-]{16,64}$/),
        platform: data.platform === "ios" || data.platform === "android" ? data.platform : "",
        appVersion: tag(data.appVersion, /^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/),
        build: tag(String(data.build ?? ""), /^[0-9]{1,8}$/),
        fatal: data.fatal === true,
        extra,
    };
}

/** Aynı hatayı gruplamak için parmak izi: tür + iletinin sayılardan arındırılmış ilk 120 karakteri. */
export function fingerprintOf(kind: string, message: string): string {
    return `${kind}:${message.replace(/[0-9]+/g, "#").replace(/\s+/g, " ").slice(0, 120)}`;
}

export async function reportClientError(db: Firestore, uid: string, input: ErrorInput): Promise<{ ok: boolean }> {
    const day = istanbulDay();
    const limitRef = db.doc(`error_limits/${uid}`);
    const allowed = await db.runTransaction(async (tx) => {
        const snap = await tx.get(limitRef);
        const cur = snap.exists && snap.get("day") === day ? Number(snap.get("count") || 0) : 0;
        if (cur >= ERROR_DAILY_LIMIT) return false;
        tx.set(limitRef, { day, count: cur + 1 });
        return true;
    });
    if (!allowed) return { ok: false };
    await db.collection("error_log").add({
        source: "client",
        uid,
        ...input,
        fingerprint: fingerprintOf(input.kind, input.message),
        day,
        createdAt: FieldValue.serverTimestamp(),
    });
    return { ok: true };
}

/** Sunucu tarafı hata kaydı (ör. yapay zeka çağrısı düştü). Hata fırlatmaz. */
export async function logServerError(db: Firestore, kind: string, message: string, extra: Record<string, unknown> = {}): Promise<void> {
    try {
        await db.collection("error_log").add({
            source: "server",
            kind,
            message: message.slice(0, 500),
            uid: typeof extra.uid === "string" ? extra.uid : "",
            extra: JSON.stringify(extra).slice(0, 1500),
            fingerprint: fingerprintOf(kind, message),
            day: istanbulDay(),
            createdAt: FieldValue.serverTimestamp(),
        });
    } catch {
        // Hata kaydı da düşerse asıl akışı etkilemez.
    }
}

/** Hesap silinince o kullanıcıya bağlı izleme kayıtları temizlenir. */
export async function purgeUserTelemetry(db: Firestore, uid: string): Promise<void> {
    const del = async (q: FirebaseFirestore.Query) => {
        for (;;) {
            const snap = await q.limit(300).get();
            if (snap.empty) return;
            const batch = db.batch();
            snap.docs.forEach((d) => batch.delete(d.ref));
            await batch.commit();
            if (snap.size < 300) return;
        }
    };
    await del(db.collection("installs").where("uid", "==", uid));
    await del(db.collection("error_log").where("uid", "==", uid));
    await del(db.collection("ai_usage").where("uid", "==", uid));
    await db.doc(`error_limits/${uid}`).delete().catch(() => undefined);
}
