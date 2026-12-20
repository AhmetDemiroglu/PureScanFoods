/* Apple Ads Platform API'den kampanya toplamlarını çeker ve ad_campaigns/{kimlik}.readings alanına yazar.
 * Kimlik bilgisi APPLE_ADS_CREDENTIALS gizli değeridir (JSON: clientId, teamId, keyId, privateKey).
 * Değer "{}" ya da eksikse bağlantı kurulmamış sayılır, hiçbir istek gitmez.
 * Kullanıcının rolü "API Account Read Only" yeterlidir: bu dosya yalnız okur. */
import { createSign } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";

const API = "https://api.ads.apple.com/v1";
const TOKEN_URL = "https://appleid.apple.com/auth/oauth2/token";

export interface AppleAdsCredentials { clientId: string; teamId: string; keyId: string; privateKey: string }
export interface AppleAdsRow { id: string; name: string; currency: string; spendUsd: number; impressions: number; taps: number; installs: number }
type Fetch = typeof fetch;

/** Gizli değeri okur; dört alandan biri eksikse null. Saf fonksiyon. */
export function parseAppleAdsCredentials(raw: string): AppleAdsCredentials | null {
    try {
        const v = JSON.parse(raw || "{}");
        const s = (x: unknown) => (typeof x === "string" ? x.trim() : "");
        const out = { clientId: s(v.clientId), teamId: s(v.teamId), keyId: s(v.keyId), privateKey: s(v.privateKey) };
        return out.clientId && out.teamId && out.keyId && out.privateKey ? out : null;
    } catch {
        return null;
    }
}

/** OAuth istemci sırrı: ES256 imzalı kısa ömürlü JWT. */
export function appleAdsClientSecret(c: AppleAdsCredentials, nowSec: number = Math.floor(Date.now() / 1000)): string {
    const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = enc({ alg: "ES256", kid: c.keyId });
    const body = enc({ iss: c.teamId, sub: c.clientId, aud: "https://appleid.apple.com", iat: nowSec, exp: nowSec + 1200 });
    const sig = createSign("SHA256").update(`${head}.${body}`).sign({ key: c.privateKey, dsaEncoding: "ieee-p1363" });
    return `${head}.${body}.${sig.toString("base64url")}`;
}

/** Kampanya raporu yanıtını satırlara çevirir. Sayısı eksik satır atlanır, sıfır uydurulmaz. Saf fonksiyon. */
export function parseAppleAdsReport(body: any): AppleAdsRow[] {
    const rows: any[] = Array.isArray(body?.result?.rows) ? body.result.rows : [];
    const out: AppleAdsRow[] = [];
    for (const r of rows) {
        const m = r?.totalMetrics;
        const spendUsd = Number(m?.localSpend?.amount);
        const impressions = Number(m?.impressions);
        const taps = Number(m?.taps);
        const installs = Number(m?.totalInstalls ?? m?.tapInstalls);
        if (r?.metadata?.id === undefined || ![spendUsd, impressions, taps, installs].every(Number.isFinite)) continue;
        out.push({ id: String(r.metadata.id), name: String(r.metadata.name || ""), currency: String(m.localSpend.currency || ""), spendUsd, impressions, taps, installs });
    }
    return out;
}

async function call(fetcher: Fetch, step: string, url: string, init: RequestInit): Promise<any> {
    const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Apple Ads ${step}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json();
}

export interface AdSyncResult { ok: boolean; updated: number; message: string }

/** Süren ya da son 7 günde biten kampanyaları günceller. Sonucu ad_sync/status belgesine yazar. */
export async function syncAppleAds(db: Firestore, c: AppleAdsCredentials, todayUtc: string, fetcher: Fetch = fetch): Promise<AdSyncResult> {
    let result: AdSyncResult;
    try {
        const weekAgo = new Date(Date.parse(`${todayUtc}T00:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10);
        const docs = (await db.collection("ad_campaigns").where("endDay", ">=", weekAgo).get()).docs.filter((d) => String(d.get("startDay")) <= todayUtc);
        const token = await call(fetcher, "belirteç", TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.clientId, client_secret: appleAdsClientSecret(c), scope: "searchadsorg" }).toString(),
        });
        const auth = { Authorization: `Bearer ${token.access_token}` };
        const acls = await call(fetcher, "hesap listesi", `${API}/acls`, { headers: auth });
        const accounts: string[] = (acls?.result?.acls || []).map((a: any) => String(a?.adAccount?.id || "")).filter(Boolean);
        if (accounts.length === 0) throw new Error("Apple Ads: bu anahtarın gördüğü reklam hesabı yok");

        let updated = 0;
        const missing: string[] = [];
        for (const d of docs) {
            const end = String(d.get("endDay")) < todayUtc ? String(d.get("endDay")) : todayUtc;
            const known = String(d.get("appleId") || "");
            let row: AppleAdsRow | undefined;
            for (const account of accounts) {
                const report = await call(fetcher, "kampanya raporu", `${API}/reports/apps/campaigns/query`, {
                    method: "POST",
                    headers: { ...auth, "Content-Type": "application/json", "X-AP-Context": `adAccountId=${account}` },
                    body: JSON.stringify({ timeRange: { start: String(d.get("startDay")), end, timeZone: "UTC" }, pagination: { offset: 0, pageSize: 1000 } }),
                });
                row = parseAppleAdsReport(report).find((r) => (known ? r.id === known : r.name.trim() === String(d.get("name")).trim()));
                if (row) break;
            }
            if (!row) { missing.push(String(d.get("name"))); continue; }
            if (row.currency && row.currency !== "USD") throw new Error(`Apple Ads hesabı ${row.currency} döndürüyor, panel yalnız USD gösterir`);
            await d.ref.update({
                appleId: row.id,
                [`readings.${end}`]: { spendUsd: row.spendUsd, impressions: row.impressions, taps: row.taps, installs: row.installs, source: "apple" },
                updatedAt: FieldValue.serverTimestamp(),
            });
            updated++;
        }
        result = missing.length
            ? { ok: false, updated, message: `Apple raporunda bulunamayan kampanya: ${missing.join(", ")}. Paneldeki ad, Apple Ads'teki adla aynı olmalı.` }
            : { ok: true, updated, message: docs.length ? `${updated} kampanya güncellendi` : "Güncellenecek kampanya yok" };
    } catch (error: any) {
        result = { ok: false, updated: 0, message: String(error?.message || error).slice(0, 300) };
    }
    await db.doc("ad_sync/status").set({ ...result, at: FieldValue.serverTimestamp() });
    return result;
}
