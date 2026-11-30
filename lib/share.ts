// Sonuç paylaşımı: bağlantı üretme (Cloud Function `createShare`) ve paylaşılan sonucu okuma.
// Giden veri lib/sharePayload.ts içinde beyaz listeyle kurulur: aile, profil, kişisel uyum ve fotoğraf gitmez.
import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import { SHARE_ORIGIN, buildSharePayload, parseShareData, type ShareData, type ShareInput } from "./sharePayload";

const call = httpsCallable(functions, "createShare");

export type ShareLinkResult = { ok: true; url: string } | { ok: false; reason: "limit" | "error" };

/** Sonuç için herkese açık bağlantı üretir. */
export async function createShareLink(input: ShareInput): Promise<ShareLinkResult> {
    try {
        const res: any = await call(buildSharePayload(input));
        const url = res?.data?.url;
        return typeof url === "string" && url.startsWith(`${SHARE_ORIGIN}/s/`) ? { ok: true, url } : { ok: false, reason: "error" };
    } catch (e: any) {
        if (String(e?.code || "").includes("resource-exhausted")) return { ok: false, reason: "limit" };
        if (__DEV__) console.warn("Paylaşım bağlantısı üretilemedi:", e?.message || e);
        return { ok: false, reason: "error" };
    }
}

export type SharedResult =
    | { ok: true; data: ShareData; url: string }
    | { ok: false; reason: "not_found" | "invalid" | "network" };

/** Paylaşılan sonucu okur. Oturum gerekmez: sayfa herkese açıktır. */
export async function fetchSharedResult(code: string): Promise<SharedResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
        const res = await fetch(`${SHARE_ORIGIN}/api/share/${code}`, { signal: controller.signal, headers: { Accept: "application/json" } });
        if (res.status === 404) return { ok: false, reason: "not_found" };
        if (!res.ok) return { ok: false, reason: "network" };
        const data = parseShareData(await res.json());
        return data ? { ok: true, data, url: `${SHARE_ORIGIN}/s/${code}` } : { ok: false, reason: "invalid" };
    } catch {
        return { ok: false, reason: "network" };
    } finally {
        clearTimeout(timer);
    }
}
