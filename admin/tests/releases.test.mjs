import test from "node:test";
import assert from "node:assert/strict";
import { pendingVersions } from "../src/lib/releases.ts";

const row = (platform, version, testReason = "", firstSeenAt = 1) => ({ platform, appVersion: version, test: testReason, firstSeenAt });

test("yayın kaydı ve gerçek kurulumu olmayan sürüm uyarı verir", () => {
    const rows = [row("android", "4.5.2", "prerelease", 30), row("android", "4.5.2", "prerelease", 20), row("android", "4.5.1"), row("android", "4.5.1", "emulator")];
    assert.deepEqual(pendingVersions(rows, { android: "4.5.1" }, { android: {} }), [
        { platform: "android", version: "4.5.2", count: 2, firstSeenAt: 20, latest: "4.5.1" },
    ]);
});

test("yayın kaydı olan sürüm uyarı vermez (inceleme cihazları yayın gününden önce açmıştır)", () => {
    const rows = [row("ios", "4.5.1", "prerelease"), row("ios", "4.5.1", "prerelease")];
    assert.deepEqual(pendingVersions(rows, { ios: "4.5.0" }, { ios: { "4.5.1": "2026-12-07" } }), []);
    assert.deepEqual(pendingVersions(rows, { ios: "4.5.0" }, { ios: { "4.5.1": "never" } }), []);
});

test("sunucu yayın kaydını göndermezse gerçek kurulumu olan sürüm uyarı vermez", () => {
    const rows = [row("ios", "4.5.1", "prerelease"), row("ios", "4.5.1")];
    assert.deepEqual(pendingVersions(rows, { ios: "4.5.0" }), []);
});

test("yalnız emülatör ya da elle işaretli kurulumu olan sürüm uyarı vermez", () => {
    const rows = [row("android", "4.6.0", "emulator"), row("android", "4.6.0", "manual")];
    assert.deepEqual(pendingVersions(rows, { android: "4.5.2" }, { android: {} }), []);
});

test("ilk sürüm esas alınır, platform dışı satır atlanır, sıralama Android önce ve yeni sürüm önce", () => {
    const rows = [
        { platform: "android", appVersion: "4.5.3", firstVersion: "4.5.2", test: "prerelease", firstSeenAt: 5 },
        row("ios", "4.5.2", "prerelease", 7),
        row("android", "4.5.3", "prerelease", 9),
        row("web", "4.5.3", "prerelease"),
    ];
    const out = pendingVersions(rows, { android: "", ios: "4.5.1" }, {});
    assert.deepEqual(out.map((p) => `${p.platform} ${p.version} ${p.count} ${p.latest}`), ["android 4.5.3 1 ", "android 4.5.2 1 ", "ios 4.5.2 1 4.5.1"]);
});
