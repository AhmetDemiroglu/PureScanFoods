import test from "node:test";
import assert from "node:assert/strict";
import { AVATAR_ART, AVATAR_TONES, DEFAULT_AVATAR_ID, legacyColorFor, randomAvatarId, resolveAvatar } from "../avatars.ts";

test("profil resimleri: kimlikler tekil, tonlar tanımlı, adlar üç dilde dolu", () => {
    const ids = AVATAR_ART.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes(DEFAULT_AVATAR_ID));
    for (const a of AVATAR_ART) {
        assert.ok(AVATAR_TONES[a.t], `${a.id}: ton yok (${a.t})`);
        assert.equal(a.n.length, 3);
        assert.ok(a.n.every((s) => s.length > 0), `${a.id}: ad eksik`);
        assert.ok(a.p.length > 3, `${a.id}: parça yok`);
    }
});

test("profil resimleri: yol verisi yalnız üreticinin kompakt biçimindedir", () => {
    // "M x y l dx dy ... z" alt yolları; başka komut ya da ondalık sızarsa çizim platforma göre değişebilir.
    const bicim = /^(M-?\d+ -?\d+l(-?\d+ -?\d+ ?)+z)+$/;
    for (const a of AVATAR_ART) {
        for (const [d] of a.p) assert.match(d, bicim, `${a.id}: beklenmeyen yol`);
        if (a.s) assert.match(a.s, bicim, `${a.id}: beklenmeyen gölge yolu`);
    }
});

test("profil resmi çözümü: eski kayıt kalıcı bir karakter alır, ana kullanıcı Lina olur", () => {
    assert.equal(resolveAvatar(null, null, "main_user").art.id, DEFAULT_AVATAR_ID);
    assert.equal(resolveAvatar(undefined, undefined, undefined).art.id, DEFAULT_AVATAR_ID);
    const ilk = resolveAvatar(null, null, "uye-abc123").art.id;
    assert.equal(resolveAvatar(null, null, "uye-abc123").art.id, ilk);
    // Bilinmeyen kimlik (ileride kaldırılmış karakter) çökmez, yedeğe düşer.
    assert.ok(resolveAvatar("yok-boyle-biri", null, "uye-abc123").art);
});

test("profil resmi çözümü: ton geçerliyse kullanılır, değilse karakterin kendi tonu", () => {
    const lina = resolveAvatar("lina");
    assert.equal(lina.toneKey, lina.art.t);
    assert.equal(resolveAvatar("lina", "gece").toneKey, "gece");
    assert.equal(resolveAvatar("lina", "olmayan-ton").toneKey, lina.art.t);
    assert.match(legacyColorFor("lina", "gece"), /^#[0-9A-F]{6}$/i);
});

test("rastgele profil resmi: ailede kullanılanlardan kaçınır", () => {
    const hepsi = AVATAR_ART.map((a) => a.id);
    const kalan = hepsi[hepsi.length - 1];
    for (let i = 0; i < 20; i++) assert.equal(randomAvatarId(hepsi.slice(0, -1)), kalan);
    assert.ok(hepsi.includes(randomAvatarId(hepsi)));
});
