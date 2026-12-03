import { initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";

// Web yapılandırması gizli değildir; yine de koda yazılmaz, kök .env dosyasından okunur.
const env = import.meta.env;
export const app = initializeApp({
    apiKey: env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    appId: env.EXPO_PUBLIC_FIREBASE_APP_ID,
});

export const auth = getAuth(app);
const functions = getFunctions(app, "europe-west1");
const adminCall = httpsCallable(functions, "adminApi", { timeout: 540_000 });

export class ApiError extends Error {
    code: string;
    constructor(code: string, message: string) {
        super(message);
        this.code = code;
    }
}

/** Yönetici API'sini çağırır. Yetki sunucuda denetlenir; burada yalnız hata iletisi düzenlenir. */
export async function api<T = any>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    try {
        const res = await adminCall({ action, params });
        return res.data as T;
    } catch (error: any) {
        const code = String(error?.code || "unknown").replace("functions/", "");
        const message =
            code === "permission-denied" ? "Bu işlem için yetkiniz yok."
            : code === "unauthenticated" ? "Oturum kapanmış. Yeniden giriş yapın."
            : code === "deadline-exceeded" ? "İşlem zaman aşımına uğradı."
            : code === "unavailable" ? "Sunucuya ulaşılamadı. Bağlantıyı denetleyin."
            : String(error?.message || "İşlem tamamlanamadı.");
        throw new ApiError(code, message);
    }
}

export async function loginWithGoogle(): Promise<void> {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
}

export async function logout(): Promise<void> {
    await signOut(auth);
}
