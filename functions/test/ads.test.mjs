import test from "node:test";
import assert from "node:assert/strict";
import adsPkg from "../lib/admin/ads.js";
import appleAdsPkg from "../lib/admin/appleAds.js";
import { generateKeyPairSync, createVerify } from "node:crypto";

const { parseAdCampaign, parseAdReading, adWindows, adDaily } = adsPkg;

test("reklam: kampanya tanımı okunur, ülke kodları temizlenir", () => {
    const c = parseAdCampaign({ name: " Ornek ", startDay: "2026-12-09", endDay: "2026-12-23", countries: ["es", "MX", "es", "x"], capUsd: 16.1 });
    assert.deepEqual(c, { name: "Ornek", startDay: "2026-12-09", endDay: "2026-12-23", countries: ["ES", "MX"], capUsd: 16.1 });
    assert.equal(typeof parseAdCampaign({ name: "a", startDay: "2026-12-23", endDay: "2026-12-09", countries: ["ES"] }), "string");
    assert.equal(typeof parseAdCampaign({ name: "a", startDay: "2026-02-31", endDay: "2026-03-09", countries: ["ES"] }), "string");
    assert.equal(typeof parseAdCampaign({ name: "a", startDay: "2026-12-09", endDay: "2026-12-23", countries: [] }), "string");
});

test("reklam: elle girilen değerler doğrulanır", () => {
    assert.deepEqual(parseAdReading({ spendUsd: 5.7, impressions: 302, taps: 14, installs: 6 }), { spendUsd: 5.7, impressions: 302, taps: 14, installs: 6 });
    assert.equal(typeof parseAdReading({ spendUsd: NaN, impressions: 1, taps: 0, installs: 0 }), "string");
    assert.equal(typeof parseAdReading({ spendUsd: 1, impressions: 1, taps: 2, installs: 0 }), "string");
    assert.equal(typeof parseAdReading({ spendUsd: 1, impressions: 1.5, taps: 0, installs: 0 }), "string");
});

test("reklam: karşılaştırma dönemi eşit uzunlukta, bugün sayılmaz", () => {
    assert.deepEqual(adWindows("2026-12-09", "2026-12-23", "2026-12-12"), { days: 3, from: "2026-12-09", to: "2026-12-11", beforeFrom: "2026-12-06", beforeTo: "2026-12-08" });
    assert.equal(adWindows("2026-12-09", "2026-12-23", "2026-12-09"), null);
    assert.equal(adWindows("2026-12-09", "2026-12-23", "2027-01-05").days, 15);
});

test("reklam: raporsuz gün sıfır sayılmaz, başka ülke katılmaz", () => {
    const w = adWindows("2026-12-09", "2026-12-23", "2026-12-11");
    const rows = adDaily(w, ["ES"], [{ day: "2026-12-09", ios: { countries: { ES: 2, TR: 5 } } }], [{ day: "2026-12-10", region: "ES" }, { day: "2026-12-10", region: "TR" }]);
    assert.deepEqual(rows.map((r) => [r.day, r.during, r.downloads, r.installs]), [
        ["2026-12-07", false, null, 0], ["2026-12-08", false, null, 0], ["2026-12-09", true, 2, 0], ["2026-12-10", true, null, 1],
    ]);
});

const { parseAppleAdsCredentials, appleAdsClientSecret, parseAppleAdsReport, syncAppleAds } = appleAdsPkg;
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1", privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const cred = { clientId: "SEARCHADS.a", teamId: "SEARCHADS.b", keyId: "k1", privateKey };
const report = { result: { rows: [{ metadata: { id: 1, name: "Ornek" }, totalMetrics: { localSpend: { amount: "10.78", currency: "USD" }, impressions: 620, taps: 27, totalInstalls: 9 } }] } };

test("apple ads: eksik anahtar bağlantı sayılmaz, istemci sırrı imzalıdır", () => {
    assert.equal(parseAppleAdsCredentials("{}"), null);
    assert.equal(parseAppleAdsCredentials("bozuk"), null);
    assert.ok(parseAppleAdsCredentials(JSON.stringify(cred)));
    const [h, b, s] = appleAdsClientSecret(cred, 1000).split(".");
    assert.ok(createVerify("SHA256").update(`${h}.${b}`).verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
    assert.equal(JSON.parse(Buffer.from(b, "base64url")).exp, 2200);
});

test("apple ads: rapor satırı okunur, sayısı eksik satır atlanır", () => {
    assert.deepEqual(parseAppleAdsReport(report), [{ id: "1", name: "Ornek", currency: "USD", spendUsd: 10.78, impressions: 620, taps: 27, installs: 9 }]);
    assert.deepEqual(parseAppleAdsReport({ result: { rows: [{ metadata: { id: 2 }, totalMetrics: {} }] } }), []);
});

test("apple ads: çekim kaydı ve durumu yazar, hata durumu da yazılır", async () => {
    const writes = [];
    const doc = { get: (k) => ({ name: "Ornek", startDay: "2026-12-09", endDay: "2026-12-23" })[k], ref: { update: async (v) => writes.push(v) } };
    let status;
    const db = { collection: () => ({ where: () => ({ get: async () => ({ docs: [doc] }) }) }), doc: () => ({ set: async (v) => { status = v; } }) };
    const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 401, json: async () => body, text: async () => "yetki yok" });
    const fetcher = async (url) => answer(url.includes("token") ? { access_token: "t" } : url.endsWith("/acls") ? { result: { acls: [{ adAccount: { id: 5 } }] } } : report);
    assert.equal((await syncAppleAds(db, cred, "2026-12-20", fetcher)).updated, 1);
    assert.deepEqual(writes[0]["readings.2026-12-20"], { spendUsd: 10.78, impressions: 620, taps: 27, installs: 9, source: "apple" });
    assert.equal(status.ok, true);
    const failed = await syncAppleAds(db, cred, "2026-12-20", async () => answer({}, false));
    assert.equal(failed.ok, false);
    assert.match(status.message, /401/);
});
