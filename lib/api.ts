import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";

const geminiProxy = httpsCallable(functions, "geminiProxy");

/** Çağrının amacı: sunucu maliyet kırılımını bu etikete göre tutar. */
export type AiPurpose = "analysis" | "label" | "nutrition" | "guru" | "image";

export const callGemini = async (endpoint: string, body: any, purpose?: AiPurpose) => {
    try {
        const result = await geminiProxy({ endpoint, body, purpose });
        return result.data;
    } catch (error) {
        console.error("Gemini Proxy Error:", error);
        throw error;
    }
};
