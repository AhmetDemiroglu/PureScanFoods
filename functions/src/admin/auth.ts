/* Yönetici yetkisi ve işlem kaydı.
 * Yetki iki koşula bağlıdır: Auth özel yetkisi (admin: true) VE admins/{uid} belgesi.
 * Belge denetimi, yetkisi alınan yöneticinin süresi dolmamış belirtecini anında geçersiz kılar.
 * Depo herkese açık: burada e-posta, uid ya da liste bulunmaz. İlk yönetici admin_invites/{e-posta}
 * belgesiyle tanımlanır, panele ilk girişte yetki kendiliğinden verilir. */
import { HttpsError } from "firebase-functions/v2/https";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";

export interface Actor {
    uid: string;
    email: string;
}

interface AuthLike {
    uid: string;
    token?: Record<string, any>;
}

/** Belirteç yönetici yetkisi taşıyor mu? Saf fonksiyon (test edilir). */
export function isAdminToken(auth: AuthLike | null | undefined): boolean {
    if (!auth || !auth.uid || !auth.token) return false;
    if (auth.token.firebase?.sign_in_provider === "anonymous") return false;
    return auth.token.admin === true;
}

/** Davet eşleşmesi için e-posta: doğrulanmış olmalı. Saf fonksiyon. */
export function verifiedEmailOf(auth: AuthLike | null | undefined): string | null {
    const email = auth?.token?.email;
    if (typeof email !== "string" || auth?.token?.email_verified !== true) return null;
    const e = email.trim().toLowerCase();
    return /^[^@\s]{1,64}@[^@\s]{1,190}$/.test(e) ? e : null;
}

export async function requireAdmin(db: Firestore, auth: AuthLike | null | undefined): Promise<Actor> {
    if (!auth) throw new HttpsError("unauthenticated", "Authentication required.");
    if (!isAdminToken(auth)) throw new HttpsError("permission-denied", "Admin only.");
    const snap = await db.doc(`admins/${auth.uid}`).get();
    if (!snap.exists) throw new HttpsError("permission-denied", "Admin only.");
    return { uid: auth.uid, email: String(auth.token?.email || "") };
}

/** Panele giriş denetimi. Bekleyen davet varsa yetkiyi verir.
 * Dönen `refresh: true` ise istemci belirtecini yenilemelidir (yeni yetki belirtece o zaman girer). */
export async function checkSession(db: Firestore, adminAuth: Auth, auth: AuthLike | null | undefined): Promise<{ admin: boolean; refresh: boolean }> {
    if (!auth) throw new HttpsError("unauthenticated", "Authentication required.");
    const adminDoc = await db.doc(`admins/${auth.uid}`).get();
    if (adminDoc.exists) {
        if (isAdminToken(auth)) return { admin: true, refresh: false };
        // Belge var ama belirteçte yetki yok: yetki verilip belirteç yenilenmemiş.
        await adminAuth.setCustomUserClaims(auth.uid, { admin: true });
        return { admin: true, refresh: true };
    }
    const email = verifiedEmailOf(auth);
    if (!email) return { admin: false, refresh: false };
    const inviteRef = db.doc(`admin_invites/${email}`);
    const invite = await inviteRef.get();
    if (!invite.exists) return { admin: false, refresh: false };
    await adminAuth.setCustomUserClaims(auth.uid, { admin: true });
    await db.doc(`admins/${auth.uid}`).set({ email, addedAt: FieldValue.serverTimestamp(), addedBy: String(invite.get("addedBy") || "invite") });
    await inviteRef.delete();
    await audit(db, { uid: auth.uid, email }, "admins.accept_invite", `admins/${auth.uid}`, {});
    return { admin: true, refresh: true };
}

/** Her değişiklik admin_audit koleksiyonuna yazılır. Kayıt düşmezse işlem de düşer (sessiz değişiklik olmasın). */
export async function audit(db: Firestore, actor: Actor, action: string, target: string, detail: Record<string, unknown>): Promise<void> {
    let json = "";
    try {
        json = JSON.stringify(detail).slice(0, 8000);
    } catch {
        json = "{}";
    }
    await db.collection("admin_audit").add({
        uid: actor.uid,
        email: actor.email,
        action,
        target,
        detailJson: json,
        createdAt: FieldValue.serverTimestamp(),
    });
}
