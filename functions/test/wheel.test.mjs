// Lina çarkının davranış testleri (bellek içi Firestore taklidi campaigns.test.mjs ile aynı).
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import wheelPkg from "../lib/wheel.js";
import { Timestamp } from "firebase-admin/firestore";

const { handleSpinWheel, parseWheelConfig, weekKey, nextMondayIstanbul } = wheelPkg;

function resolveValue(existing, v) {
    if (v && typeof v === "object" && v.constructor?.name === "NumericIncrementTransform") {
        return (typeof existing === "number" ? existing : 0) + v.operand;
    }
    if (v && typeof v === "object" && v.constructor?.name === "ServerTimestampTransform") return new Date();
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
    const makeRef = (path) => ({ path, id: path.split("/").at(-1), collection: (n) => makeCollection(`${path}/${n}`), get: async () => snap(path) });
    const makeCollection = (path) => ({ doc: (id) => makeRef(`${path}/${id ?? `auto${autoId++}`}`) });
    const snap = (path) => {
        const data = store.get(path);
        return { exists: data !== undefined, data: () => (data === undefined ? undefined : { ...data }), get: (f) => data?.[f] };
    };
    const tx = {
        get: async (ref) => snap(ref.path),
        set: (ref, data, opts) => applyData(ref.path, data, opts),
        update: (ref, data) => { if (!store.has(ref.path)) throw new Error("NOT_FOUND"); applyData(ref.path, data, { merge: true }); },
        create: (ref, data) => { if (store.has(ref.path)) throw new Error("ALREADY_EXISTS"); applyData(ref.path, data); },
    };
    return { store, doc: makeRef, collection: makeCollection, runTransaction: async (fn) => fn(tx) };
}

const CFG = {
    free: [
        { id: "scan1", type: "scan_credits", credits: 1, weight: 78 },
        { id: "boost", type: "boost_week", scans: 10, days: 7, weight: 18 },
        { id: "ay1", type: "coupon", campaignId: "TESTAY1", weight: 4 },
    ],
    premium: [{ id: "hediye", type: "coupon", campaignId: "TESTHEDIYE", weight: 100 }],
    bonusCap: 3,
};
const DEVICE = "cark-cihaz-123456";
const HASH = createHash("sha256").update(DEVICE).digest("hex");
const input = (over = {}) => ({ uid: "cark1", deviceId: DEVICE, clientPremium: false, stage: "spin", roll: 0.1, ...over });

test("config yoksa veya bozuksa unavailable", async () => {
    const db = makeDb();
    assert.equal((await handleSpinWheel(db, input())).reason, "unavailable");
    db.store.set("config/wheel", { free: "bozuk" });
    assert.equal((await handleSpinWheel(db, input())).reason, "unavailable");
});

test("status: hak, olasılık yüzdeleri ve sonraki hafta", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    const res = await handleSpinWheel(db, input({ stage: "status" }));
    assert.equal(res.canSpin, true);
    assert.equal(res.pool.length, 3);
    assert.equal(res.pool[0].percent, 78);
    assert.ok(res.nextSpinAt > Date.now());
});

test("spin: +1 tarama tanımlanır, aynı hafta cihaz VE hesap kilitlenir", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    const res = await handleSpinWheel(db, input({ roll: 0.1 }));
    assert.equal(res.reward.id, "scan1");
    assert.equal(db.store.get("users/cark1").bonusScanCredits, 1);
    assert.ok(db.store.has(`wheel_spins/${weekKey()}_${HASH}`));
    assert.ok(db.store.has(`wheel_spins/${weekKey()}_ucark1`));
    // Aynı cihaz başka (anonim) hesapla tekrar çeviremez.
    const tekrar = await handleSpinWheel(db, input({ uid: "baskasi" }));
    assert.equal(tekrar.reason, "already_spun");
    // status da hakkın bittiğini söyler.
    const st = await handleSpinWheel(db, input({ stage: "status" }));
    assert.equal(st.canSpin, false);
});

test("boost ödülü: users.boost kurulur, defterde süre vardır", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    const res = await handleSpinWheel(db, input({ roll: 0.85 }));
    assert.equal(res.reward.id, "boost");
    const boost = db.store.get("users/cark1").boost;
    assert.equal(boost.scans, 10);
    assert.ok(boost.expiresAt.toMillis() > Date.now());
    const ledger = [...db.store.entries()].find(([k]) => k.startsWith("reward_ledger/"))[1];
    assert.equal(ledger.source, "wheel");
    assert.equal(ledger.scans, 10);
});

test("uygunluk: tavan dolu ya da boost aktifse dilim boşa değil teselliye (+1) döner, kupon oranı şişmez", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    db.store.set("users/cark1", {
        bonusScanCredits: 3,
        boost: { kind: "adfree_scans", scans: 5, expiresAt: Timestamp.fromMillis(Date.now() + 86400000) },
    });
    // roll 0.1 scan1 bandına düşer; tavan dolu olduğu için dilim YERİNDE teselliye (en küçük tarama, +1) döner.
    // Tavan aşılsa da teselli verilir. Kuponun oranı şişmez: kupon yalnız kendi bandında (son %4) çıkar.
    const res = await handleSpinWheel(db, input({ roll: 0.1 }));
    assert.equal(res.reward.type, "scan_credits");
    assert.equal(res.reward.credits, 1);
    assert.equal(db.store.get("users/cark1").bonusScanCredits, 4);

    // Boost bandı (0.78-0.96) boost aktifken teselliye döner.
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const resB = await handleSpinWheel(db, input({ roll: 0.9 }));
    assert.equal(resB.reward.type, "scan_credits");
    assert.equal(resB.reward.id, "scan1");

    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const res2 = await handleSpinWheel(db, input({ roll: 0.97 }));
    assert.equal(res2.reward.type, "coupon");
    assert.equal(res2.reward.campaignId, "TESTAY1");
});

test("kupon zaten kullanılmışsa havuzdan düşer, premium havuzu hediye verir", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    db.store.set("users/cark1", { subscriptionStatus: "premium" });
    const res = await handleSpinWheel(db, input({ roll: 0.5 }));
    assert.equal(res.reward.campaignId, "TESTHEDIYE");
    // Hediye kuponunu kullandıysa bir SONRAKİ hafta havuz yedeğe (scan yok -> basePool scan filtresi boş) düşmez: kupon yine de verilir mi?
    // Premium havuzda scan yok: kupon kullanılmışsa pool boş kalır ve scan yedeği de boş -> unavailable döner.
    db.store.set("campaigns/TESTHEDIYE/redemptions/cark1", { status: "granted" });
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const res2 = await handleSpinWheel(db, input({ roll: 0.5 }));
    assert.equal(res2.reason, "unavailable");
});

test("hafta anahtarı ve pazartesi hesabı tutarlı", () => {
    const pzt = nextMondayIstanbul(new Date("2026-12-01T10:00:00Z")); // 1 Aralık 2026 Salı (İst)
    assert.equal(new Date(pzt).toISOString(), "2026-12-06T21:00:00.000Z"); // 7 Aralık Pazartesi 00:00 İst
    assert.equal(weekKey(new Date("2026-12-01T10:00:00Z")), "2026-W49");
});

test("boş dilim: hak tüketilir, hiçbir şey tanımlanmaz, defter boş kalır", async () => {
    const db = makeDb();
    db.store.set("config/wheel", { free: [
        { id: "scan1", type: "scan_credits", credits: 1, weight: 50 },
        { id: "bos", type: "none", weight: 50 },
    ] });
    const res = await handleSpinWheel(db, input({ roll: 0.9 }));
    assert.equal(res.reward.type, "none");
    assert.equal(db.store.get("users/cark1"), undefined);
    assert.equal([...db.store.keys()].filter((k) => k.startsWith("reward_ledger/")).length, 0);
    assert.ok(db.store.has(`wheel_spins/${weekKey()}_ucark1`));
    const tekrar = await handleSpinWheel(db, input({ roll: 0.9 }));
    assert.equal(tekrar.reason, "already_spun");
});

test("parseWheelConfig savunmacı: bozuk ödül atlanır, kupon kodu şart", () => {
    const cfg = parseWheelConfig({
        free: [
            { id: "scan1", type: "scan_credits", credits: 1, weight: 10 },
            { id: "bozuk", type: "coupon", weight: 5 },
            { id: "Bozuk2", type: "scan_credits", weight: -1 },
        ],
    });
    assert.equal(cfg.free.length, 1);
    assert.equal(cfg.bonusCap, 3);
});

test("premium havuzu: +1 AI görsel tanımlanır, tavan dolunca teselli (+1 görsel) verilir, bilerek konan boş dilim boş kalır", async () => {
    const PREMIUM_CFG = {
        free: CFG.free,
        premium: [
            { id: "gorsel1", type: "image_credits", credits: 1, weight: 70 },
            { id: "bos", type: "none", weight: 25 },
            { id: "hediye", type: "coupon", campaignId: "TESTHEDIYE", weight: 5 },
        ],
        imageBonusCap: 2,
    };
    const db = makeDb();
    db.store.set("config/wheel", PREMIUM_CFG);
    db.store.set("users/cark1", { subscriptionStatus: "premium", bonusImageCredits: 1 });

    const res = await handleSpinWheel(db, input({ roll: 0.1 }));
    assert.equal(res.reward.type, "image_credits");
    assert.equal(res.reward.credits, 1);
    assert.equal(db.store.get("users/cark1").bonusImageCredits, 2);
    const ledger = [...db.store.entries()].find(([k]) => k.startsWith("reward_ledger/"))[1];
    assert.equal(ledger.type, "image_credits");
    assert.equal(ledger.credits, 1);

    // Tavan (2) doldu: aynı zar teselli olarak yine en küçük görsel dilimini verir.
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const res2 = await handleSpinWheel(db, input({ roll: 0.1 }));
    assert.equal(res2.reward.type, "image_credits");
    assert.equal(res2.reward.id, "gorsel1");
    assert.equal(db.store.get("users/cark1").bonusImageCredits, 3);

    // Hediye yalnız kendi bandında (son %5) çıkar.
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const res3 = await handleSpinWheel(db, input({ roll: 0.94 }));
    assert.equal(res3.reward.type, "none");
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    const res4 = await handleSpinWheel(db, input({ roll: 0.96 }));
    assert.equal(res4.reward.campaignId, "TESTHEDIYE");

    // Durum: havuz yüzdeleri ve görsel dilimin kredi bilgisi.
    const st = await handleSpinWheel(db, input({ stage: "status" }));
    assert.deepEqual(st.pool.map((p) => [p.type, p.percent]), [["image_credits", 70], ["none", 25], ["coupon", 5]]);
    assert.equal(st.pool[0].credits, 1);
});

test("mağaza ödülünü başka kampanyayla almış ücretsiz kullanıcıya çark kuponu çıkmaz; premium hediyesi etkilenmez", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    db.store.set("store_offer_claims/u_cark1", { uid: "cark1", campaignId: "INDIRIM2026" });
    // roll 0.97 normalde kupon bandı (son %4): kilit yüzünden dilim teselliye (+1 tarama) döner.
    const res = await handleSpinWheel(db, input({ roll: 0.97 }));
    assert.equal(res.reward.type, "scan_credits");
    assert.equal(res.reward.credits, 1);

    // Premium havuzundaki kupon arkadaşa hediyedir: çevirenin kilidi onu engellemez.
    db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
    db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
    db.store.set("users/cark1", { subscriptionStatus: "premium" });
    const res2 = await handleSpinWheel(db, input({ roll: 0.5 }));
    assert.equal(res2.reward.campaignId, "TESTHEDIYE");
});

test("kademeli havuz: +10'a kadar tarama, görsel en çok +5, teselli en küçük tarama dilimidir ve bant ağırlığı korunur", async () => {
    const LADDER = {
        free: [
            { id: "scan3", type: "scan_credits", credits: 3, weight: 20 },
            { id: "scan1", type: "scan_credits", credits: 1, weight: 30 },
            { id: "scan10", type: "scan_credits", credits: 10, weight: 10 },
            { id: "boost", type: "boost_week", scans: 10, days: 7, weight: 30 },
            { id: "ay1", type: "coupon", campaignId: "TESTAY1", weight: 10 },
        ],
        premium: [
            { id: "gorsel9", type: "image_credits", credits: 9, weight: 50 },
            { id: "gorsel2", type: "image_credits", credits: 2, weight: 50 },
        ],
        bonusCap: 20,
    };
    const parsed = parseWheelConfig(LADDER);
    assert.equal(parsed.free.find((r) => r.id === "scan10").credits, 10);
    // Görsel dilimi +5'i aşamaz: geçersiz değer varsayılana (1) döner.
    assert.equal(parsed.premium.find((r) => r.id === "gorsel9").credits, 1);
    assert.equal(parseWheelConfig({ free: [{ id: "x", type: "scan_credits", credits: 11, weight: 1 }] }).free[0].credits, 1);

    const db = makeDb();
    db.store.set("config/wheel", LADDER);
    // +10 bandı (0.5-0.6) normal kullanıcıya +10 verir.
    const res = await handleSpinWheel(db, input({ roll: 0.55 }));
    assert.equal(res.reward.credits, 10);
    assert.equal(db.store.get("users/cark1").bonusScanCredits, 10);

    // Tavan dolu (20): tarama bantları teselliye (scan1, +1) döner; boost ve kupon bantları yerinde kalır.
    db.store.set("users/cark1", { bonusScanCredits: 20 });
    const spin = async (roll) => {
        db.store.delete(`wheel_spins/${weekKey()}_${HASH}`);
        db.store.delete(`wheel_spins/${weekKey()}_ucark1`);
        return handleSpinWheel(db, input({ roll }));
    };
    assert.equal((await spin(0.1)).reward.id, "scan1");
    assert.equal((await spin(0.55)).reward.id, "scan1");
    assert.equal((await spin(0.75)).reward.type, "boost_week");
    assert.equal((await spin(0.95)).reward.campaignId, "TESTAY1");
    assert.equal(db.store.get("users/cark1").bonusScanCredits, 22);
});

test("mağaza abonesi (RevenueCat) uygulama bildirmese de premium havuzunu görür; süresi geçmiş abonelik görmez", async () => {
    const db = makeDb();
    db.store.set("config/wheel", CFG);
    db.store.set("users/cark1", { subscriptionStatus: "free", rc: { entitled: true, expiresAt: Timestamp.fromMillis(Date.now() + 86400000) } });
    const st = await handleSpinWheel(db, input({ stage: "status", clientPremium: false }));
    assert.deepEqual(st.pool.map((p) => p.id), ["hediye"]);
    db.store.set("users/cark1", { rc: { entitled: true, expiresAt: Timestamp.fromMillis(Date.now() - 1000) } });
    const st2 = await handleSpinWheel(db, input({ stage: "status", clientPremium: false }));
    assert.deepEqual(st2.pool.map((p) => p.id), ["scan1", "boost", "ay1"]);
});
