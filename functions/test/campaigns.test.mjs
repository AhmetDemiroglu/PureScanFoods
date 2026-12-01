// redeemCode akışının davranış testleri. Gerçek Firestore yerine bellek içi taklit kullanılır:
// emülatör gerektirmez, "npm test" (functions klasöründe) derleyip çalıştırır.
// Taklit yalnız campaigns.ts'in kullandığı API yüzeyini uygular.
import test from "node:test";
import assert from "node:assert/strict";
import campaignsPkg from "../lib/campaigns.js";
import { Timestamp } from "firebase-admin/firestore";

const { handleRedeemCode, parseCampaign, deviceHashOf } = campaignsPkg;

/* ───── Bellek içi Firestore taklidi ───── */
function resolveValue(existing, v) {
    if (v && typeof v === "object" && v.constructor?.name === "NumericIncrementTransform") {
        return (typeof existing === "number" ? existing : 0) + v.operand;
    }
    if (v && typeof v === "object" && v.constructor?.name === "ServerTimestampTransform") {
        return new Date();
    }
    return v;
}

function makeDb() {
    const store = new Map();
    let autoId = 0;
    const applyData = (path, data, { merge = false } = {}) => {
        const prev = store.get(path);
        const base = merge && prev ? { ...prev } : {};
        for (const [k, v] of Object.entries(data)) base[k] = resolveValue(prev?.[k], v);
        store.set(path, base);
    };
    const makeRef = (path) => ({
        path,
        id: path.split("/").at(-1),
        collection: (name) => makeCollection(`${path}/${name}`),
        get: async () => makeSnap(path),
    });
    const makeCollection = (path) => ({
        doc: (id) => makeRef(`${path}/${id ?? `auto${autoId++}`}`),
    });
    const makeSnap = (path) => {
        const data = store.get(path);
        return {
            exists: data !== undefined,
            data: () => (data === undefined ? undefined : { ...data }),
            get: (field) => data?.[field],
        };
    };
    const tx = {
        get: async (ref) => makeSnap(ref.path),
        set: (ref, data, opts) => applyData(ref.path, data, opts),
        update: (ref, data) => {
            if (!store.has(ref.path)) throw new Error(`NOT_FOUND: ${ref.path}`);
            applyData(ref.path, data, { merge: true });
        },
        create: (ref, data) => {
            if (store.has(ref.path)) throw new Error(`ALREADY_EXISTS: ${ref.path}`);
            applyData(ref.path, data);
        },
    };
    return {
        store,
        doc: makeRef,
        collection: makeCollection,
        runTransaction: async (fn) => fn(tx),
    };
}

/* ───── Yardımcılar ───── */
const DEVICE = "cihaz-0123456789";
const DEVICE_HASH = deviceHashOf(DEVICE);

function storeCampaign(db, code, extra = {}) {
    db.store.set(`campaigns/${code}`, {
        active: true,
        type: "store_offer",
        redemptionCount: 0,
        reward: {
            ios: { offerCode: "PSF-TEST-1" },
            android: { productId: "purescan_premium_monthly", basePlanId: "aylik", offerId: "test-offer" },
        },
        ...extra,
    });
}

function input(overrides = {}) {
    return {
        uid: "kullanici1",
        isAnonymous: false,
        code: "INDIRIM2026",
        deviceId: DEVICE,
        platform: "ios",
        clientPremium: false,
        stage: "redeem",
        ...overrides,
    };
}

/* ───── Testler ───── */
test("scan_credits: kredi tanımlanır, ikinci deneme already_used", async () => {
    const db = makeDb();
    storeCampaign(db, "KREDI10", { type: "scan_credits", reward: { credits: 10 } });
    // TR klavye gerçeği: kullanıcı " kredi 10 " yazar, kampanya kimliği KREDI10'dur.
    const res = await handleRedeemCode(db, input({ code: " kredİ 10 " }));
    assert.deepEqual(res, { status: "ok", stage: "redeem", granted: { type: "scan_credits", credits: 10 } });
    assert.equal(db.store.get("users/kullanici1").bonusScanCredits, 10);
    assert.equal(db.store.get("campaigns/KREDI10").redemptionCount, 1);
    assert.equal(db.store.get("campaigns/KREDI10/redemptions/kullanici1").status, "granted");
    const ledger = [...db.store.keys()].filter((k) => k.startsWith("reward_ledger/"));
    assert.equal(ledger.length, 1);

    const tekrar = await handleRedeemCode(db, input({ code: "KREDI10" }));
    assert.deepEqual(tekrar, { status: "error", reason: "already_used" });
    assert.equal(db.store.get("campaigns/KREDI10").redemptionCount, 1);
});

test("store_offer iOS: handoff döner, tekrar deneme sayacı artırmaz, confirm kesinleştirir", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    const res = await handleRedeemCode(db, input());
    assert.equal(res.status, "ok");
    assert.match(res.handoff.ios.redeemUrl, /apps\.apple\.com\/redeem\?ctx=offercodes&id=6778348937&code=PSF-TEST-1/);
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 1);
    assert.equal(db.store.get("campaigns/INDIRIM2026/redemptions/kullanici1").status, "reserved");

    // Yarıda kalan akış: aynı handoff, sayaç aynı.
    const tekrar = await handleRedeemCode(db, input());
    assert.equal(tekrar.status, "ok");
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 1);

    const onay = await handleRedeemCode(db, input({ stage: "confirm" }));
    assert.deepEqual(onay, { status: "ok", stage: "confirm" });
    assert.equal(db.store.get("campaigns/INDIRIM2026/redemptions/kullanici1").status, "granted");
    assert.equal([...db.store.keys()].filter((k) => k.startsWith("reward_ledger/")).length, 1);
});

test("aynı cihaz başka hesapla already_used", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    await handleRedeemCode(db, input());
    const res = await handleRedeemCode(db, input({ uid: "kullanici2" }));
    assert.deepEqual(res, { status: "error", reason: "already_used" });
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 1);
});

test("tavan dolunca cap_reached", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026", { maxRedemptions: 1 });
    await handleRedeemCode(db, input());
    const res = await handleRedeemCode(db, input({ uid: "kullanici2", deviceId: "baska-cihaz-98765" }));
    assert.deepEqual(res, { status: "error", reason: "cap_reached" });
});

test("pasif, eksik, bozuk ve pencere dışı kampanyalar", async () => {
    const db = makeDb();
    storeCampaign(db, "PASIF", { active: false });
    storeCampaign(db, "BOZUK", { type: "yanlis" });
    storeCampaign(db, "ERKEN", { startAt: Timestamp.fromDate(new Date(Date.now() + 86_400_000)) });
    storeCampaign(db, "GECMIS", { endAt: Timestamp.fromDate(new Date(Date.now() - 86_400_000)) });
    assert.equal((await handleRedeemCode(db, input({ code: "PASIF" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "YOK1" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "BOZUK" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "ERKEN" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "GECMIS" }))).reason, "expired");
});

test("anonim kullanıcı not_signed_in", async () => {
    const db = makeDb();
    const res = await handleRedeemCode(db, input({ isAnonymous: true }));
    assert.deepEqual(res, { status: "error", reason: "not_signed_in" });
});

test("premium kullanıcı hiçbir şey tüketmeden already_premium alır", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    db.store.set("users/kullanici1", { subscriptionStatus: "premium" });
    const res = await handleRedeemCode(db, input());
    assert.deepEqual(res, { status: "error", reason: "already_premium" });
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 0);
    assert.equal(db.store.has("campaigns/INDIRIM2026/redemptions/kullanici1"), false);

    // allowWhenPremium açıksa engel kalkar.
    storeCampaign(db, "ACIK2026", { allowWhenPremium: true });
    const acik = await handleRedeemCode(db, input({ code: "ACIK2026" }));
    assert.equal(acik.status, "ok");
});

test("platform listesi dışındaki istek invalid", async () => {
    const db = makeDb();
    storeCampaign(db, "SADECEANDROID", { platforms: ["android"] });
    const res = await handleRedeemCode(db, input({ code: "SADECEANDROID", platform: "ios" }));
    assert.deepEqual(res, { status: "error", reason: "invalid" });
});

test("preview hiçbir şey tüketmez, otomatik yenileme bilgisini taşır", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026", { description: "Örnek iş birliği" });
    const res = await handleRedeemCode(db, input({ stage: "preview" }));
    assert.equal(res.status, "ok");
    assert.equal(res.campaign.autoRenews, true);
    // Düz metin açıklama üç dile birden sayılır; {tr,en,es} haritası da desteklenir.
    assert.equal(res.campaign.description.tr, "Örnek iş birliği");
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 0);
    assert.equal(db.store.has("campaigns/INDIRIM2026/redemptions/kullanici1"), false);
});

test("günlük deneme sınırı too_many_attempts", async () => {
    const db = makeDb();
    for (let i = 0; i < 20; i++) {
        const res = await handleRedeemCode(db, input({ code: `OLMAYAN${i}`, stage: "preview" }));
        assert.equal(res.reason, "invalid");
    }
    const res = await handleRedeemCode(db, input({ code: "OLMAYAN99", stage: "preview" }));
    assert.deepEqual(res, { status: "error", reason: "too_many_attempts" });
});

test("Android handoff offer kimliklerini taşır", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    const res = await handleRedeemCode(db, input({ platform: "android", deviceId: "android-cihaz-555" }));
    assert.equal(res.status, "ok");
    assert.deepEqual(res.handoff.android, { productId: "purescan_premium_monthly", basePlanId: "aylik", offerId: "test-offer" });
});

test("bozuk tavan, tarih veya platform alanı kampanyayı kapatır (fail-closed)", async () => {
    const db = makeDb();
    storeCampaign(db, "BOZUKTAVAN", { maxRedemptions: "100" });
    storeCampaign(db, "BOZUKTARIH", { endAt: "2026-12-31" });
    storeCampaign(db, "BOZUKPLATFORM", { platforms: "ios" });
    assert.equal((await handleRedeemCode(db, input({ code: "BOZUKTAVAN" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "BOZUKTARIH" }))).reason, "invalid");
    assert.equal((await handleRedeemCode(db, input({ code: "BOZUKPLATFORM" }))).reason, "invalid");
});

test("confirm, kampanya sonradan kapansa veya kullanıcı premium olsa da çalışır", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    await handleRedeemCode(db, input());
    // Kullanıcı App Store'dayken kampanya kapandı ve premium oldu.
    db.store.get("campaigns/INDIRIM2026").active = false;
    db.store.set("users/kullanici1", { subscriptionStatus: "premium" });
    const onay = await handleRedeemCode(db, input({ stage: "confirm" }));
    assert.deepEqual(onay, { status: "ok", stage: "confirm" });
    assert.equal(db.store.get("campaigns/INDIRIM2026/redemptions/kullanici1").status, "granted");
});

test("konsoldan iade edilen rezervasyon aynı kullanıcı için tekrar kullanılabilir", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    await handleRedeemCode(db, input());
    // Ahmet'in iade adımı: redemption dokümanını sil, sayacı geri al (cihaz dokümanı kalır).
    db.store.delete("campaigns/INDIRIM2026/redemptions/kullanici1");
    db.store.get("campaigns/INDIRIM2026").redemptionCount = 0;
    const res = await handleRedeemCode(db, input());
    assert.equal(res.status, "ok");
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 1);
});

test("parseCampaign savunmacıdır", () => {
    assert.equal(parseCampaign("X", undefined), null);
    assert.equal(parseCampaign("X", { type: "store_offer", reward: {} }), null);
    assert.equal(parseCampaign("X", { type: "scan_credits", reward: { credits: "on" } }), null);
    assert.equal(parseCampaign("X", { type: "scan_credits", reward: { credits: 0 } }), null);
    assert.equal(parseCampaign("X", { type: "scan_credits", reward: { credits: 5 }, platforms: [] }), null);
    const ok = parseCampaign("X", { active: true, type: "scan_credits", reward: { credits: 5 } });
    assert.equal(ok?.credits, 5);
    assert.deepEqual(ok?.platforms, ["ios", "android"]);
});

test("deviceHashOf biçimsiz kimlikte null döner, akış kesilmez", async () => {
    assert.equal(deviceHashOf("kisa"), null);
    assert.equal(deviceHashOf(null), null);
    assert.equal(typeof DEVICE_HASH, "string");
    // Cihaz kimliği bozuksa yalnız hesap kilidiyle devam edilir.
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    const res = await handleRedeemCode(db, input({ deviceId: "x" }));
    assert.equal(res.status, "ok");
});

/* ───── Kampanyalar arası tek mağaza ödülü kilidi ───── */
test("mağaza ödülü ömür boyu tek: ikinci kampanya aynı hesapta already_used", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    storeCampaign(db, "YENIYIL27");
    assert.equal((await handleRedeemCode(db, input())).status, "ok");
    await handleRedeemCode(db, input({ stage: "confirm" }));

    // Önizleme de reddeder: kullanıcı onay ekranına hiç gelmez.
    assert.deepEqual(await handleRedeemCode(db, input({ code: "YENIYIL27", stage: "preview" })), { status: "error", reason: "already_used" });
    assert.deepEqual(await handleRedeemCode(db, input({ code: "YENIYIL27" })), { status: "error", reason: "already_used" });
    assert.equal(db.store.get("campaigns/YENIYIL27").redemptionCount, 0);
    assert.equal(db.store.get("campaigns/YENIYIL27/redemptions/kullanici1"), undefined);
});

test("mağaza ödülü kilidi cihazı da tutar: aynı cihazda başka hesap ikinci kampanyayı alamaz", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    storeCampaign(db, "YENIYIL27");
    await handleRedeemCode(db, input());
    await handleRedeemCode(db, input({ stage: "confirm" }));
    const res = await handleRedeemCode(db, input({ uid: "kullanici2", code: "YENIYIL27" }));
    assert.deepEqual(res, { status: "error", reason: "already_used" });
    // Başka cihazdaki başka hesap etkilenmez.
    const temiz = await handleRedeemCode(db, input({ uid: "kullanici3", deviceId: "baska-cihaz-98765", code: "YENIYIL27" }));
    assert.equal(temiz.status, "ok");
});

test("yarıda kalan akış aynı kampanyada sürer, kilit kendi kampanyasını engellemez", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    await handleRedeemCode(db, input());
    const tekrar = await handleRedeemCode(db, input());
    assert.equal(tekrar.status, "ok");
    assert.ok(tekrar.handoff.ios.redeemUrl);
    assert.equal(db.store.get("campaigns/INDIRIM2026").redemptionCount, 1);
});

test("kesinleşmemiş rezervasyonun kampanyası kapanırsa kilit yeni kampanyaya devredilir", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    storeCampaign(db, "YENIYIL27");
    await handleRedeemCode(db, input()); // reserved, confirm yok
    // Kampanya açıkken devir yok.
    assert.deepEqual(await handleRedeemCode(db, input({ code: "YENIYIL27" })), { status: "error", reason: "already_used" });
    // Kampanya kapandı: dürüst kullanıcı kilitli kalmaz.
    db.store.set("campaigns/INDIRIM2026", { ...db.store.get("campaigns/INDIRIM2026"), active: false });
    const res = await handleRedeemCode(db, input({ code: "YENIYIL27" }));
    assert.equal(res.status, "ok");
    assert.equal(db.store.get("store_offer_claims/u_kullanici1").campaignId, "YENIYIL27");

    // Kesinleşmiş ödülde kampanya kapansa da devir OLMAZ.
    const db2 = makeDb();
    storeCampaign(db2, "INDIRIM2026");
    storeCampaign(db2, "YENIYIL27");
    await handleRedeemCode(db2, input());
    await handleRedeemCode(db2, input({ stage: "confirm" }));
    db2.store.set("campaigns/INDIRIM2026", { ...db2.store.get("campaigns/INDIRIM2026"), active: false });
    assert.deepEqual(await handleRedeemCode(db2, input({ code: "YENIYIL27" })), { status: "error", reason: "already_used" });
});

test("stackable kampanya ve tarama kredisi kampanyası kilide girmez", async () => {
    const db = makeDb();
    storeCampaign(db, "INDIRIM2026");
    storeCampaign(db, "INDIRIM50", { stackable: true });
    storeCampaign(db, "KREDI10", { type: "scan_credits", reward: { credits: 10 } });
    await handleRedeemCode(db, input());
    await handleRedeemCode(db, input({ stage: "confirm" }));
    assert.equal((await handleRedeemCode(db, input({ code: "INDIRIM50" }))).status, "ok");
    assert.equal((await handleRedeemCode(db, input({ code: "KREDI10" }))).status, "ok");
    // stackable kampanya kilidi devralmaz: kilit hâlâ ilk kampanyayı gösterir.
    assert.equal(db.store.get("store_offer_claims/u_kullanici1").campaignId, "INDIRIM2026");
});
