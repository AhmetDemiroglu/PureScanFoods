// node --experimental-strip-types --test lib/__tests__/campaignCode.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizeCampaignCode } from "../campaignCode.ts";

const KABUL = [
    ["indirim2026", "INDIRIM2026"],
    [" İNDİRİM2026 ", "INDIRIM2026"],
    ["Indırım2026", "INDIRIM2026"],
    ["İNDİRİM 2026", "INDIRIM2026"],
    ["INDIRIM2026", "INDIRIM2026"],
    ["indİrİm2026", "INDIRIM2026"],
    ["çğöşü2026", "CGOSU2026"],
    ["ne w\tyear", "NEWYEAR"],
];

const RET = ["", "   ", "ab", "kod-2026", "kod_2026", "kod!", "a".repeat(33), 42, null, undefined, {}];

test("Türkçe klavye ve boşluk varyantları aynı koda iner", () => {
    for (const [girdi, beklenen] of KABUL) {
        assert.equal(normalizeCampaignCode(girdi), beklenen, `girdi: ${JSON.stringify(girdi)}`);
    }
});

test("biçimsiz girdiler null döner", () => {
    for (const girdi of RET) {
        assert.equal(normalizeCampaignCode(girdi), null, `girdi: ${JSON.stringify(girdi)}`);
    }
});

// İki paketteki kopya (lib ve functions) birbirinden saparsa burada kırılır: sunucu ile istemci
// aynı kodu farklı normalize ederse kullanıcı "geçersiz kod" görür.
test("lib ve functions kopyaları birebir aynı fonksiyonu taşır", () => {
    const govde = (yol) => {
        const metin = readFileSync(fileURLToPath(new URL(yol, import.meta.url)), "utf8");
        const baslangic = metin.indexOf("export function normalizeCampaignCode");
        assert.ok(baslangic >= 0, `${yol} içinde fonksiyon bulunamadı`);
        return metin.slice(baslangic);
    };
    assert.equal(govde("../campaignCode.ts"), govde("../../functions/src/campaignCode.ts"));
});
