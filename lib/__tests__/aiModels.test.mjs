import test from "node:test";
import assert from "node:assert/strict";
import { imageMimeFor } from "../aiModels.ts";

test("görsel türü: desteklenen tür olduğu gibi, tanınmayan ya da boş tür JPEG olarak gider", () => {
    assert.equal(imageMimeFor("image/png"), "image/png");
    assert.equal(imageMimeFor("IMAGE/WEBP"), "image/webp");
    assert.equal(imageMimeFor("image/jpg"), "image/jpeg");
    assert.equal(imageMimeFor("image/gif"), "image/jpeg");
    assert.equal(imageMimeFor(undefined), "image/jpeg");
    assert.equal(imageMimeFor(null), "image/jpeg");
});
