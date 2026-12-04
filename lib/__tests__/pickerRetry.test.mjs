import test from "node:test";
import assert from "node:assert/strict";
import { isPickerLaunchError, withPickerRetry } from "../pickerRetry.ts";

const launcherError = () => new Error("Call to function 'ExponentImagePicker.launchImageLibraryAsync' has been rejected.\n→ Caused by: java.lang.IllegalStateException: Attempting to launch an unregistered ActivityResultLauncher with contract x");

test("galeri: pencere açılamadı hatası tanınır, başka hata tanınmaz", () => {
    assert.equal(isPickerLaunchError(launcherError()), true);
    assert.equal(isPickerLaunchError(new Error("Permission denied")), false);
    assert.equal(isPickerLaunchError(null), false);
});

test("galeri: pencere açılamazsa bir kez yeniden denenir", async () => {
    let calls = 0;
    const result = await withPickerRetry(async () => { calls++; if (calls === 1) throw launcherError(); return "tamam"; }, 1);
    assert.equal(result, "tamam");
    assert.equal(calls, 2);
});

test("galeri: ikinci deneme de düşerse hata fırlar, üçüncü deneme yapılmaz", async () => {
    let calls = 0;
    await assert.rejects(() => withPickerRetry(async () => { calls++; throw launcherError(); }, 1), /unregistered/);
    assert.equal(calls, 2);
});

test("galeri: başka hata yeniden denenmez", async () => {
    let calls = 0;
    await assert.rejects(() => withPickerRetry(async () => { calls++; throw new Error("Permission denied"); }, 1), /Permission/);
    assert.equal(calls, 1);
});
