import test from "node:test";
import assert from "node:assert/strict";
import { MAX_ASKS, REASK_AFTER_MS, nextOptInState, parseOptInState, shouldShowOptIn } from "../pushOptIn.ts";

const DAY = 86400000;
const T0 = 1_800_000_000_000;

test("onay ekranı: hiç sorulmamışsa gösterilir, izin ve onay zaten açıksa gösterilmez", () => {
    assert.equal(shouldShowOptIn(null, T0, false), true);
    assert.equal(shouldShowOptIn(null, T0, true), false);
});

test("onay ekranı: kabul edene ve sistem iznini reddedene yeniden sorulmaz", () => {
    assert.equal(shouldShowOptIn({ status: "accepted", askedAt: T0, asks: 1 }, T0 + 400 * DAY, false), false);
    assert.equal(shouldShowOptIn({ status: "denied", askedAt: T0, asks: 1 }, T0 + 400 * DAY, false), false);
});

test("onay ekranı: 'şimdi değil' diyene 30 gün dolmadan sorulmaz, dolunca bir kez daha sorulur", () => {
    const first = nextOptInState(null, "declined", T0);
    assert.deepEqual(first, { status: "declined", askedAt: T0, asks: 1 });
    assert.equal(shouldShowOptIn(first, T0 + 29 * DAY, false), false);
    assert.equal(shouldShowOptIn(first, T0 + REASK_AFTER_MS, false), true);
});

test("onay ekranı: ikinci kez de 'şimdi değil' denirse bir daha hiç sorulmaz", () => {
    const first = nextOptInState(null, "declined", T0);
    const second = nextOptInState(first, "declined", T0 + 31 * DAY);
    assert.equal(second.asks, MAX_ASKS);
    assert.equal(shouldShowOptIn(second, T0 + 500 * DAY, false), false);
});

test("onay ekranı: ikinci soruda kabul edilirse durum kabul olur", () => {
    const first = nextOptInState(null, "declined", T0);
    const second = nextOptInState(first, "accepted", T0 + 31 * DAY);
    assert.deepEqual(second, { status: "accepted", askedAt: T0 + 31 * DAY, asks: 2 });
});

test("onay ekranı: bozuk kayıt hiç sorulmamış sayılır", () => {
    assert.equal(parseOptInState(null), null);
    assert.equal(parseOptInState("bozuk"), null);
    assert.equal(parseOptInState('{"status":"baska","askedAt":1,"asks":1}'), null);
    assert.deepEqual(parseOptInState('{"status":"declined","askedAt":5,"asks":1}'), { status: "declined", askedAt: 5, asks: 1 });
});
