// node --experimental-strip-types --test lib/__tests__/appVersion.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions, decideGate, gateConfigFor, parseVersion } from "../appVersion.ts";

test("sürüm ayrıştırma ve karşılaştırma", () => {
    assert.deepEqual(parseVersion("4.3.0"), [4, 3, 0]);
    assert.deepEqual(parseVersion(" 4.10 "), [4, 10]);
    for (const bozuk of ["", "4.3.x", "v4.3.0", "4..3", "4.3.0.1.2", 430, null, undefined, "4.3.0-beta"]) assert.equal(parseVersion(bozuk), null);
    assert.ok(compareVersions([4, 2, 9], [4, 3, 0]) < 0);
    assert.ok(compareVersions([4, 10, 0], [4, 9, 9]) > 0); // sayısal, metin sırası değil
    assert.equal(compareVersions([4, 3], [4, 3, 0]), 0);
});

test("kapı kararı: zorunlu, yumuşak, serbest", () => {
    assert.equal(decideGate("4.2.0", { min: "4.3.0", latest: "4.4.0" }), "force");
    assert.equal(decideGate("4.3.0", { min: "4.3.0", latest: "4.4.0" }), "soft");
    assert.equal(decideGate("4.4.0", { min: "4.3.0", latest: "4.4.0" }), "ok");
    assert.equal(decideGate("4.5.0", { min: "4.3.0", latest: "4.4.0" }), "ok");
    assert.equal(decideGate("4.3.0", { latest: "4.3.1" }), "soft");
    assert.equal(decideGate("4.3.0", { min: "4.3.1" }), "force");
});

test("bozuk ya da eksik yapılandırma kimseyi kilitlemez", () => {
    assert.equal(decideGate("4.3.0", null), "ok");
    assert.equal(decideGate("4.3.0", {}), "ok");
    assert.equal(decideGate("4.3.0", { min: "yeni", latest: 5 }), "ok");
    assert.equal(decideGate("4.3.0", { min: "", latest: "" }), "ok");
    assert.equal(decideGate(null, { min: "9.0.0" }), "ok"); // kendi sürümümüz okunamadıysa da kilit yok
    // Bozuk min, geçerli latest'i engellemez.
    assert.equal(decideGate("4.3.0", { min: "4,4,0", latest: "4.4.0" }), "soft");
});

test("platform alanları ayrı okunur", () => {
    const data = { iosMin: "4.3.0", iosLatest: "4.4.0", androidMin: "4.2.0", androidLatest: "4.3.0" };
    assert.equal(decideGate("4.2.5", gateConfigFor("ios", data)), "force");
    assert.equal(decideGate("4.2.5", gateConfigFor("android", data)), "soft");
    assert.equal(gateConfigFor("web", data), null);
    assert.equal(gateConfigFor("ios", undefined), null);
});
