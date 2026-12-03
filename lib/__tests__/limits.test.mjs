import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LIMITS, getLimits, parseLimits, setLimits } from "../limits.ts";

test("sınırlar: belge yoksa ya da bozuksa varsayılanlar geçerli", () => {
    assert.deepEqual(parseLimits(undefined), DEFAULT_LIMITS);
    assert.deepEqual(parseLimits("x"), DEFAULT_LIMITS);
    assert.deepEqual(parseLimits({ deviceScan: "9", userScan: -1, deviceChat: 2.5, userChat: 5000 }), DEFAULT_LIMITS);
});

test("sınırlar: geçerli alanlar uygulanır, eksik alan varsayılanda kalır", () => {
    const l = parseLimits({ deviceScan: 4, premiumImage: 0 });
    assert.equal(l.deviceScan, 4);
    assert.equal(l.premiumImage, 0);
    assert.equal(l.userScan, DEFAULT_LIMITS.userScan);
});

test("sınırlar: güncel değer saklanır ve okunur", () => {
    setLimits(parseLimits({ userChat: 7 }));
    assert.equal(getLimits().userChat, 7);
    setLimits(DEFAULT_LIMITS);
    assert.equal(getLimits().userChat, 5);
});
