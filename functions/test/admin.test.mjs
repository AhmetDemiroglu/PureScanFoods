// Yönetim paneli sunucusunun saf parçalarının testleri (Firestore gerektirmez).
import test from "node:test";
import assert from "node:assert/strict";
import authPkg from "../lib/admin/auth.js";
import usagePkg from "../lib/admin/usage.js";
import trackPkg from "../lib/admin/track.js";
import pushPkg from "../lib/admin/push.js";
import revenuePkg from "../lib/admin/revenue.js";
import telemetryPkg from "../lib/admin/telemetry.js";
import rollupPkg from "../lib/admin/rollup.js";
import apiPkg from "../lib/admin/api.js";
import campaignsPkg from "../lib/campaigns.js";
import storesPkg from "../lib/admin/stores.js";
import { generateKeyPairSync, createVerify } from "node:crypto";

const { parseAppleSales, parsePlayInstalls, decodePlayCsv, appleJwt, platformOfDeviceId, groupDevices } = storesPkg;

const { isAdminToken, verifiedEmailOf } = authPkg;
const { readUsage, modelOf, modelKey, purposeOf, parsePricing, costUsd, dayStart, addDays } = usagePkg;
const { isBot, cleanKey, storeUrl } = trackPkg;
const { isExpoToken, pickLocalized, cleanLink, matchesAudience, buildMessages, sendToTargets } = pushPkg;
const { parseRcEvent, countsAsRevenue, parseAdmobReport } = revenuePkg;
const { parseInstall, parseErrorReport, fingerprintOf } = telemetryPkg;
const { countUsers, expirePremium } = rollupPkg;
const { buildCampaignDoc, handleAdmin, handlers } = apiPkg;
const { parseCampaign } = campaignsPkg;

test("yetki: yalnız admin yetkili, anonim olmayan belirteç geçer", () => {
    assert.equal(isAdminToken(null), false);
    assert.equal(isAdminToken({ uid: "a", token: {} }), false);
    assert.equal(isAdminToken({ uid: "a", token: { admin: "true" } }), false);
    assert.equal(isAdminToken({ uid: "a", token: { admin: true, firebase: { sign_in_provider: "anonymous" } } }), false);
    assert.equal(isAdminToken({ uid: "a", token: { admin: true, firebase: { sign_in_provider: "google.com" } } }), true);
});

test("yetki: davet yalnız doğrulanmış e-postayla eşleşir", () => {
    assert.equal(verifiedEmailOf({ uid: "a", token: { email: "Ornek@Example.com", email_verified: true } }), "ornek@example.com");
    assert.equal(verifiedEmailOf({ uid: "a", token: { email: "ornek@example.com", email_verified: false } }), null);
    assert.equal(verifiedEmailOf({ uid: "a", token: {} }), null);
});

test("yetki: bilinmeyen eylem reddedilir, prototip alanı eylem sayılmaz", async () => {
    await assert.rejects(() => handleAdmin({}, "yok.boyle", {}), /Bilinmeyen eylem/);
    await assert.rejects(() => handleAdmin({}, "constructor", {}), /Bilinmeyen eylem/);
    await assert.rejects(() => handleAdmin({}, "__proto__", {}), /Bilinmeyen eylem/);
    assert.ok(Object.keys(handlers).length > 30);
});

test("kullanım: token sayıları okunur, eksik alan sıfır sayılır", () => {
    assert.deepEqual(readUsage({ usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 50, totalTokenCount: 1550 } }),
        { prompt: 1200, output: 300, thoughts: 50, cached: 0, total: 1550 });
    assert.deepEqual(readUsage(null), { prompt: 0, output: 0, thoughts: 0, cached: 0, total: 0 });
    assert.equal(readUsage({ usageMetadata: { promptTokenCount: -5, candidatesTokenCount: "x" } }).total, 0);
});

test("kullanım: model adı, anahtar ve amaç", () => {
    assert.equal(modelOf("gemini-3.5-flash-lite:generateContent"), "gemini-3.5-flash-lite");
    assert.equal(modelKey("gemini-3.5-flash-lite"), "gemini_3_5_flash_lite");
    assert.equal(purposeOf("guru", "gemini-3.5-flash-lite"), "guru");
    assert.equal(purposeOf("Guru!", "gemini-3.5-flash-lite"), "unknown");
    assert.equal(purposeOf(undefined, "gemini-3.1-flash-lite-image"), "image");
});

test("maliyet: fiyat tablosundan hesaplanır, tanımsız model 0 döner", () => {
    const pricing = parsePricing({ usdTry: 40, models: { gemini_3_5_flash_lite: { inputPerM: 0.1, outputPerM: 0.4 }, "kotu anahtar": { inputPerM: 9 } } });
    assert.equal(Object.keys(pricing.models).length, 1);
    const cost = costUsd(pricing, "gemini-3.5-flash-lite", { prompt: 1_000_000, output: 400_000, thoughts: 100_000 });
    assert.ok(Math.abs(cost - 0.3) < 1e-9);
    assert.equal(costUsd(pricing, "baska-model", { prompt: 1000, output: 1000 }), 0);
});

test("gün: İstanbul günü başlangıcı ve gün ekleme", () => {
    assert.equal(dayStart("2026-12-03").toISOString(), "2026-12-02T21:00:00.000Z");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("sayaç: önizleme robotları ziyaret sayılmaz, anahtar temizlenir", () => {
    assert.equal(isBot("WhatsApp/2.23.20 A"), true);
    assert.equal(isBot("facebookexternalhit/1.1"), true);
    assert.equal(isBot(""), true);
    assert.equal(isBot("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1"), false);
    assert.equal(cleanKey("indirim2026"), "INDIRIM2026");
    assert.equal(cleanKey("a/b"), "DIRECT");
    assert.equal(cleanKey(undefined), "DIRECT");
    assert.match(storeUrl("android", "TESTAY1"), /referrer=utm_source%3Dtestay1/);
    assert.match(storeUrl("ios", "TESTAY1"), /^https:\/\/apps\.apple\.com\//);
});

test("push: token biçimi, dil seçimi, bağlantı ve kitle", () => {
    assert.equal(isExpoToken("ExponentPushToken[abcdefghijklmnop]"), true);
    assert.equal(isExpoToken("abc"), false);
    assert.equal(pickLocalized({ tr: "Merhaba", en: "Hello" }, "tr-TR"), "Merhaba");
    assert.equal(pickLocalized({ tr: "Merhaba", en: "Hello" }, "es"), "Hello");
    assert.equal(pickLocalized({ tr: "Merhaba" }, "es"), "Merhaba");
    assert.equal(cleanLink("/(tabs)/history"), "/(tabs)/history");
    assert.equal(cleanLink("https://ornek.com"), "");
    assert.equal(cleanLink("javascript:alert(1)"), "");
    const install = { uid: "u1", platform: "ios", lang: "tr", premium: false, appVersion: "4.4.0" };
    assert.equal(matchesAudience(install, {}), true);
    assert.equal(matchesAudience(install, { platform: "android" }), false);
    assert.equal(matchesAudience(install, { plan: "premium" }), false);
    assert.equal(matchesAudience(install, { plan: "free", lang: "tr" }), true);
    assert.equal(matchesAudience(install, { uid: "u2" }), false);
    // Tanıtım bildirimi: yalnız uygulama içinde onay veren kurulumlar.
    assert.equal(matchesAudience(install, { marketingOnly: true }), false);
    assert.equal(matchesAudience({ ...install, marketing: true }, { marketingOnly: true }), true);
    assert.equal(matchesAudience({ ...install, marketing: "true" }, { marketingOnly: true }), false);
    const msgs = buildMessages([{ installId: "i1", token: "ExponentPushToken[abcdefghijklmnop]", lang: "tr", platform: "ios" }],
        { title: { tr: "Başlık", en: "Title" }, body: { en: "Body" }, link: "/x" });
    assert.equal(msgs[0].title, "Başlık");
    assert.equal(msgs[0].body, "Body");
    assert.deepEqual(msgs[0].data, { link: "/x" });
});

test("push: gönderim 100'lük gruplanır, kayıtsız cihazın token'ı silinir", async () => {
    const writes = [];
    const db = { doc: (path) => ({ set: async (data) => { writes.push(path); } }) };
    const targets = Array.from({ length: 150 }, (_, i) => ({ installId: `install-${i}`, token: `ExponentPushToken[aaaaaaaaaaaa${i}]`, lang: "tr", platform: "ios" }));
    const calls = [];
    const fetcher = async (url, init) => {
        const batch = JSON.parse(init.body);
        calls.push(batch.length);
        return {
            ok: true, status: 200,
            json: async () => ({ data: batch.map((m, j) => (calls.length === 1 && j === 0
                ? { status: "error", message: "x", details: { error: "DeviceNotRegistered" } }
                : { status: "ok", id: `r-${calls.length}-${j}` })) }),
        };
    };
    const s = await sendToTargets(db, targets, { title: { tr: "a" }, body: { tr: "b" } }, fetcher);
    assert.deepEqual(calls, [100, 50]);
    assert.equal(s.accepted, 149);
    assert.equal(s.failed, 1);
    assert.equal(s.removed, 1);
    assert.deepEqual(writes, ["installs/install-0"]);
    assert.equal(s.receiptIds.length, 149);
});

test("gelir: RevenueCat olayı okunur, deneme ortamı ve ücretsiz deneme gelire katılmaz", () => {
    const base = { id: "evt_123456", type: "RENEWAL", app_user_id: "abcdefghijklmnopqrstuvwx", product_id: "aylik", price: 2.99, environment: "PRODUCTION", event_timestamp_ms: 1764700000000 };
    const e = parseRcEvent({ event: base });
    assert.equal(e.priceUsd, 2.99);
    assert.equal(countsAsRevenue(e), true);
    assert.equal(countsAsRevenue(parseRcEvent({ event: { ...base, environment: "SANDBOX" } })), false);
    assert.equal(countsAsRevenue(parseRcEvent({ event: { ...base, price: 0 } })), false);
    assert.equal(countsAsRevenue(parseRcEvent({ event: { ...base, type: "CANCELLATION" } })), false);
    assert.equal(parseRcEvent({ event: { type: "RENEWAL" } }), null);
    assert.equal(parseRcEvent({}), null);
});

test("gelir: AdMob raporu satırlara çevrilir", () => {
    const rows = parseAdmobReport([
        { header: {} },
        { row: { dimensionValues: { DATE: { value: "20261203" } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: "1250000" }, IMPRESSIONS: { integerValue: "400" }, CLICKS: { integerValue: "7" } } } },
        { footer: {} },
    ]);
    assert.deepEqual(rows, [{ day: "2026-12-03", usd: 1.25, impressions: 400, clicks: 7, requests: 0 }]);
    assert.deepEqual(parseAdmobReport(null), []);
});

test("gelir: AdMob raporunda aynı günün uygulamaları toplanır, başka uygulama sayılmaz", () => {
    const row = (app, micros, imp) => ({ row: { dimensionValues: { DATE: { value: "20261203" }, APP: { value: app } }, metricValues: { ESTIMATED_EARNINGS: { microsValue: String(micros) }, IMPRESSIONS: { integerValue: String(imp) } } } });
    const payload = [row("uygulama~android", 1000000, 10), row("uygulama~ios", 500000, 4), row("baska~uygulama", 9000000, 90)];
    assert.deepEqual(parseAdmobReport(payload, ["uygulama~android", "uygulama~ios"]), [{ day: "2026-12-03", usd: 1.5, impressions: 14, clicks: 0, requests: 0 }]);
    assert.equal(parseAdmobReport(payload)[0].usd, 10.5);
});

test("kurulum: geçerli veri okunur, bozuk alan boş kalır, kimliksiz veri reddedilir", () => {
    const ok = parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "ios", appVersion: "4.4.0", build: 23, lang: "TR", region: "tr", deviceId: "ABCDEF12-3456", pushToken: "ExponentPushToken[abcdefghijklmnop]" });
    assert.equal(ok.lang, "tr");
    assert.equal(ok.region, "TR");
    assert.equal(ok.build, "23");
    assert.equal(ok.deviceHash.length, 64);
    assert.equal(ok.pushToken, "ExponentPushToken[abcdefghijklmnop]");
    assert.equal(ok.marketing, false);
    assert.equal(ok.pushOptIn, "");
    const asked = parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "ios", pushOptIn: "declined", pushOptInAsks: 2 });
    assert.equal(asked.pushOptIn, "declined");
    assert.equal(asked.pushOptInAsks, 2);
    assert.equal(parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "ios", pushOptIn: "evet" }).pushOptIn, "");
    assert.equal(parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "ios", marketing: true }).marketing, true);
    assert.equal(parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "ios", marketing: "evet" }).marketing, false);
    assert.equal(parseInstall({ installId: "kisa", platform: "ios" }), null);
    assert.equal(parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "web" }), null);
    assert.equal(parseInstall({ installId: "0b9f6c1e-1111-4222-8333-444455556666", platform: "android", appVersion: "<script>" }).appVersion, "");
});

test("hata kaydı: boş ileti reddedilir, uzun alanlar kısaltılır, parmak izi sayıdan arınır", () => {
    assert.equal(parseErrorReport({ message: "  " }), null);
    const e = parseErrorReport({ message: "x".repeat(900), stack: "s".repeat(9000), kind: "Kötü Tür", extra: { a: 1 } });
    assert.equal(e.message.length, 500);
    assert.equal(e.stack.length, 4000);
    assert.equal(e.kind, "js");
    assert.equal(fingerprintOf("js", "Tarama 123 düştü"), fingerprintOf("js", "Tarama 987 düştü"));
});

test("özet: kullanıcı sayıları gün sınırına göre ayrılır", () => {
    const day = "2026-12-03";
    const start = dayStart(day).getTime();
    const u = (o) => ({ uid: "x", email: "", name: "", anonymous: false, providers: ["google.com"], createdMs: start - 5 * 86400000, lastSignInMs: 0, lastActiveMs: 0, disabled: false, ...o });
    const users = [
        u({ lastActiveMs: start + 3600000 }),
        u({ anonymous: true, providers: [], createdMs: start + 1000, lastActiveMs: start + 2000 }),
        u({ providers: ["apple.com"], lastActiveMs: start - 3 * 86400000 }),
        u({ providers: ["password"], lastActiveMs: start - 20 * 86400000 }),
        u({ createdMs: start + 2 * 86400000 }),
    ];
    const c = countUsers(users, day, true);
    assert.equal(c.total, 4);
    assert.equal(c.registered, 3);
    assert.equal(c.anonymous, 1);
    assert.equal(c.newTotal, 1);
    assert.equal(c.newAnonymous, 1);
    assert.equal(c.active1, 2);
    assert.equal(c.active7, 3);
    assert.equal(c.active30, 4);
    assert.equal(c.activeRegistered7, 2);
    assert.equal(countUsers(users, day, false).active7, null);
});

test("kampanya formu: kurulan belge parseCampaign'den geçer, eksik ödül geçmez", () => {
    const credits = buildCampaignDoc({ active: true, type: "scan_credits", maxRedemptions: 50, reward: { credits: 5 }, description: { tr: "Deneme" }, endAt: "2027-01-01T00:00:00Z" });
    const parsed = parseCampaign("TESTHEDIYE", credits);
    assert.equal(parsed.credits, 5);
    assert.equal(parsed.maxRedemptions, 50);
    assert.equal(parsed.endAt.toISOString(), "2027-01-01T00:00:00.000Z");
    const offer = buildCampaignDoc({ active: true, type: "store_offer", reward: { android: { productId: "urun", basePlanId: "plan", offerId: "teklif" } }, platforms: ["android"] });
    assert.deepEqual(parseCampaign("TESTAY1", offer).platforms, ["android"]);
    assert.equal(parseCampaign("TESTAY1", buildCampaignDoc({ active: true, type: "store_offer", reward: {} })), null);
    assert.throws(() => buildCampaignDoc({ type: "baska" }), /Tür geçersiz/);
    assert.throws(() => buildCampaignDoc({ type: "scan_credits", reward: { credits: 1 }, startAt: "2027-02-01", endAt: "2027-01-01" }), /Bitiş/);
});

test("premium süresi: bitiş sunucuya özel belgeden okunur, süresi dolan ücretsize döner ve kayıt silinir", async () => {
    const writes = [];
    const deleted = [];
    const db = {
        collection: (name) => ({
            where: (field, op) => ({
                get: async () => {
                    assert.equal(name, "premium_grants");
                    assert.equal(field, "until");
                    assert.equal(op, "<=");
                    return { docs: [{ id: "u1", ref: { delete: async () => deleted.push("u1") } }, { id: "u2", ref: { delete: async () => deleted.push("u2") } }] };
                },
            }),
        }),
        doc: (path) => ({ set: async (data, opts) => writes.push([path, data, opts]) }),
    };
    assert.equal(await expirePremium(db), 2);
    assert.deepEqual(writes, [["users/u1", { subscriptionStatus: "free" }, { merge: true }], ["users/u2", { subscriptionStatus: "free" }, { merge: true }]]);
    assert.deepEqual(deleted, ["u1", "u2"]);
});

test("App Store raporu: ilk indirme, yeniden indirme, güncelleme ve uygulama içi satın alma ayrılır; başka uygulama sayılmaz", () => {
    const head = ["Provider", "SKU", "Product Type Identifier", "Units", "Country Code", "Apple Identifier", "Parent Identifier"].join("\t");
    const rows = [
        ["APPLE", "foods_sku", "1F", "5", "TR", "6778348937", ""],
        ["APPLE", "foods_sku", "1F", "2", "US", "6778348937", ""],
        ["APPLE", "foods_sku", "3F", "3", "TR", "6778348937", ""],
        ["APPLE", "foods_sku", "7F", "11", "TR", "6778348937", ""],
        ["APPLE", "aylik", "IAY", "1", "TR", "1111111111", "foods_sku"],
        ["APPLE", "baska_sku", "1F", "40", "TR", "9999999999", ""],
        ["APPLE", "baska_iap", "IAY", "9", "TR", "2222222222", "baska_sku"],
    ].map((r) => r.join("\t"));
    const d = parseAppleSales([head, ...rows].join("\n"));
    assert.equal(d.downloads, 7);
    assert.equal(d.redownloads, 3);
    assert.equal(d.updates, 11);
    assert.equal(d.iap, 1);
    assert.deepEqual(d.countries, { TR: 5, US: 2 });
    assert.equal(parseAppleSales("").downloads, 0);
    assert.equal(parseAppleSales("Yanlis\tBaslik\n1\t2").downloads, 0);
});

test("App Store belirteci: ES256 imzası geçerli, kimlik ve süre doğru", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" });
    const jwt = appleJwt({ keyId: "ABC123", issuerId: "issuer-1", privateKey: pem, vendorNumber: "1" }, 1_800_000_000);
    const [h, b, sig] = jwt.split(".");
    assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", kid: "ABC123", typ: "JWT" });
    const body = JSON.parse(Buffer.from(b, "base64url"));
    assert.equal(body.iss, "issuer-1");
    assert.equal(body.aud, "appstoreconnect-v1");
    assert.equal(body.exp - body.iat, 900);
    assert.equal(createVerify("SHA256").update(`${h}.${b}`).verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")), true);
});

test("Play raporu: UTF-16 çözülür, günler başlık adına göre okunur, başka paket atlanır", () => {
    const csv = "Date,Package Name,Daily Device Installs,Daily User Installs,Daily User Uninstalls,Total User Installs\n2026-12-01,com.purescan.foods,4,3,1,250\n2026-12-02,com.purescan.foods,6,5,0,255\n2026-12-02,com.baska.uygulama,90,90,0,900\n";
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, "utf16le")]);
    const rows = parsePlayInstalls(decodePlayCsv(utf16));
    assert.deepEqual(Object.keys(rows), ["2026-12-01", "2026-12-02"]);
    assert.deepEqual(rows["2026-12-02"], { deviceInstalls: 6, userInstalls: 5, userUninstalls: 0, totalUserInstalls: 255 });
    assert.equal(decodePlayCsv(Buffer.from("Date,x\n", "utf8")), "Date,x\n");
});

test("cihaz ölçüsü: kimlik biçiminden platform, ilk kullanım gününe göre toplama", () => {
    assert.equal(platformOfDeviceId("1A2B3C4D-1111-2222-3333-ABCDEF123456"), "ios");
    assert.equal(platformOfDeviceId("a1b2c3d4e5f60718"), "android");
    assert.equal(platformOfDeviceId("fallback_x9abc"), "other");
    assert.equal(platformOfDeviceId("1a2b3c4d-1111-2222-3333-abcdef123456"), "other");
    const t = (iso) => Date.parse(iso);
    const g = groupDevices([
        { id: "a1b2c3d4e5f60718", createdMs: t("2026-12-01T10:00:00+03:00") },
        { id: "b1b2c3d4e5f60718", createdMs: t("2026-12-01T23:30:00+03:00") },
        { id: "1A2B3C4D-1111-2222-3333-ABCDEF123456", createdMs: t("2026-12-02T00:10:00+03:00") },
        { id: "fallback_x9abc", createdMs: 0 },
    ]);
    assert.deepEqual(g.totals, { ios: 1, android: 2, other: 1 });
    assert.deepEqual(g.days, [{ day: "2026-12-01", ios: 0, android: 2, other: 0 }, { day: "2026-12-02", ios: 1, android: 0, other: 0 }]);
});

import testingPkg from "../lib/admin/testing.js";
const { classifyInstalls, testUidsOf, parseTestSettings, cmpVersion } = testingPkg;

test("test cihazı: emülatör, tekrar kurulum, yayın öncesi sürüm ve elle işaret ayrılır", () => {
    const s = parseTestSettings({ installs: ["elle-1"], releases: { android: { "4.4.0": "2026-12-04" } } }, { iosLatest: "4.3.0", androidLatest: "4.4.0" });
    const installs = [
        { id: "emu", platform: "android", model: "sdk_gphone64_arm64", appVersion: "4.4.0", firstSeenDay: "2026-12-05", deviceHash: "e1", uids: ["u-emu"] },
        { id: "r1", platform: "android", model: "OnePlus8Pro", appVersion: "4.4.0", firstSeenDay: "2026-12-05", deviceHash: "robot", uids: ["u-r1", "u-r2"] },
        { id: "r2", platform: "android", model: "OnePlus8Pro", appVersion: "4.4.0", firstSeenDay: "2026-12-05", deviceHash: "robot", uids: ["u-r3"] },
        { id: "r3", platform: "android", model: "OnePlus8Pro", appVersion: "4.4.0", firstSeenDay: "2026-12-05", deviceHash: "robot", uids: ["u-r4"] },
        { id: "sim", platform: "ios", model: "", appVersion: "4.5.0", firstVersion: "4.5.0", firstSeenDay: "2026-12-04", deviceHash: "s1", uids: ["u-sim"] },
        { id: "erken", platform: "android", model: "Pixel 9", appVersion: "4.4.0", firstVersion: "4.4.0", firstSeenDay: "2026-12-03", deviceHash: "p1", uids: ["u-erken"] },
        { id: "gercek", platform: "android", model: "SM-S921B", appVersion: "4.4.0", firstVersion: "4.4.0", firstSeenDay: "2026-12-05", deviceHash: "g1", uids: ["u-gercek"] },
        { id: "gercek2", platform: "android", model: "SM-S921B", appVersion: "4.4.0", firstVersion: "4.4.0", firstSeenDay: "2026-12-06", deviceHash: "g1", uids: ["u-gercek"] },
        { id: "elle-1", platform: "ios", model: "", appVersion: "4.3.0", firstSeenDay: "2026-12-05", deviceHash: "m1", uids: ["u-elle", "u-gercek"] },
    ];
    const r = classifyInstalls(installs, s);
    assert.equal(r.get("emu"), "emulator");
    assert.equal(r.get("r1"), "repeat");
    assert.equal(r.get("r3"), "repeat");
    assert.equal(r.get("sim"), "prerelease");
    assert.equal(r.get("erken"), "prerelease");
    assert.equal(r.get("elle-1"), "manual");
    assert.equal(r.has("gercek"), false);
    assert.equal(r.has("gercek2"), false);
    const uids = testUidsOf(installs, r, s.uids);
    assert.equal(uids.has("u-r2"), true);
    assert.equal(uids.has("u-sim"), true);
    assert.equal(uids.has("u-elle"), true);
    // Gerçek bir kurulumda da görülen hesap test sayılmaz.
    assert.equal(uids.has("u-gercek"), false);
    // Elle "gerçek" denen kurulum kendiliğinden kurala girmez.
    const s2 = parseTestSettings({ real: ["emu"] }, { iosLatest: "4.5.0", androidLatest: "4.4.0" });
    assert.equal(classifyInstalls(installs, s2).has("emu"), false);
    assert.equal(classifyInstalls(installs, s2).has("sim"), false);
    assert.equal(cmpVersion("4.10.0", "4.9.9"), 1);
});

test("test cihazı: hiç yayınlanmamış sürüm (never) hep test sayılır", () => {
    const s = parseTestSettings({ releases: { ios: { "4.4.0": "never", "4.5.0": "2026-12-05" } } }, { iosLatest: "4.3.0" });
    const r = classifyInstalls([
        { id: "a", platform: "ios", appVersion: "4.4.0", firstVersion: "4.4.0", firstSeenDay: "2026-12-20" },
        { id: "b", platform: "ios", appVersion: "4.5.0", firstVersion: "4.5.0", firstSeenDay: "2026-12-06" },
        { id: "c", platform: "ios", appVersion: "4.5.0", firstVersion: "4.5.0", firstSeenDay: "2026-12-04" },
    ], s);
    assert.equal(r.get("a"), "prerelease");
    assert.equal(r.has("b"), false);
    assert.equal(r.get("c"), "prerelease");
});
