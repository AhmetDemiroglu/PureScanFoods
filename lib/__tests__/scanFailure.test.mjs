import test from "node:test";
import assert from "node:assert/strict";
import { classifyScanFailure, emptyScanReason } from "../scanFailure.ts";

const coded = (code, message = code) => Object.assign(new Error(message), { code });

test("tarama hatası: galeri penceresi açılamadıysa galeri hatasıdır", () => {
    const error = coded("ERR_UNEXPECTED", "Call to function 'ExponentImagePicker.launchImageLibraryAsync' has been rejected.\n→ Caused by: java.lang.IllegalStateException: Attempting to launch an unregistered ActivityResultLauncher with contract x");
    assert.equal(classifyScanFailure(error), "gallery");
});

test("tarama hatası: zaman aşımı ve ulaşılamayan sunucu bağlantı hatasıdır", () => {
    assert.equal(classifyScanFailure(coded("functions/deadline-exceeded", "deadline-exceeded")), "network");
    assert.equal(classifyScanFailure(coded("functions/unavailable", "unavailable")), "network");
    assert.equal(classifyScanFailure(new TypeError("Network request failed")), "network");
});

test("tarama hatası: sunucunun ya da modelin döndürdüğü hata servis hatasıdır", () => {
    assert.equal(classifyScanFailure(coded("functions/invalid-argument", "Gemini API error (503): overloaded")), "service");
    assert.equal(classifyScanFailure(coded("functions/internal", "internal")), "service");
    assert.equal(classifyScanFailure(new SyntaxError("Unexpected token } in JSON")), "service");
    assert.equal(classifyScanFailure(null), "service");
});

test("sonuçsuz tarama: gıda değilse 'gıda değil', gıda ama liste yoksa 'okunamadı'", () => {
    assert.equal(emptyScanReason({ isFood: false, legible: false, ingredientCount: 0 }), "not_food");
    assert.equal(emptyScanReason({ isFood: true, legible: false, ingredientCount: 0 }), "unreadable");
    assert.equal(emptyScanReason({ isFood: true, legible: true, ingredientCount: 0 }), "unreadable");
    assert.equal(emptyScanReason({ isFood: true, legible: true, ingredientCount: 7 }), null);
});
