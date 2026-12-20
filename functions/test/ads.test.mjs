import test from "node:test";
import assert from "node:assert/strict";
import adsPkg from "../lib/admin/ads.js";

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
