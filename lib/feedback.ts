// Sonuç geri bildirimi: Cloud Function `submitFeedback` kaydı yazar ve geliştiriciye e-posta yollar.
// Aile üyelerinin adları gönderilmez: üyeler "Kullanıcı" / "Üye 2" diye etiketlenir.
import { Platform } from "react-native";
import * as Application from "expo-application";
import { httpsCallable } from "firebase/functions";
import { functions } from "./firebase";
import type { Decision, FamilyMemberRef, ProductFacts } from "./engine";

export type FeedbackReason = "type" | "ingredients" | "score" | "other";
export type FeedbackOutcome = "ok" | "limit" | "error";

const call = httpsCallable(functions, "submitFeedback");

export interface FeedbackInput {
    reason: FeedbackReason | null;
    note: string;
    scanId: string | null;
    lang: string;
    product: { name: string; brand: string };
    imageUrl: string | null;
    facts: ProductFacts;
    decision: Decision;
    members: FamilyMemberRef[];
    ownerId?: string;
}

export function buildFeedbackPayload(x: FeedbackInput) {
    const ownerId = x.ownerId ?? "main_user";
    const profileOf = new Map(x.members.map((m) => [m.id, m.profile]));
    let n = 1;
    const members = x.decision.members.map((m) => ({
        label: m.member.id === ownerId ? "Kullanıcı" : `Üye ${++n}`,
        profile: profileOf.get(m.member.id) ?? null,
        status: m.report.status,
        score: m.report.score,
        rules: m.report.rules.map((r) => ({ ruleId: r.ruleId, verdict: r.verdict, basis: r.basis, message: r.message })),
    }));
    const p = x.decision.product;
    return {
        reason: x.reason,
        note: x.note,
        scanId: x.scanId,
        app: {
            version: Application.nativeApplicationVersion ?? null,
            build: Application.nativeBuildVersion ?? null,
            platform: Platform.OS,
            lang: x.lang,
        },
        product: { ...x.product, method: x.facts.method, imageUrl: x.imageUrl && /^https?:\/\//.test(x.imageUrl) ? x.imageUrl : null },
        result: {
            engineVersion: x.decision.engineVersion,
            kind: p.kind,
            score: p.score,
            confidence: p.confidence,
            breakdown: p.breakdown,
            supplement: x.facts.supplement ?? null,
            nova: p.nova,
            novaMarkers: p.novaMarkers,
            hazardous: p.hazardous,
            caution: p.caution,
            badges: x.decision.badges,
            cons: x.decision.highlights.cons,
            pros: x.decision.highlights.pros,
            quality: x.decision.quality,
            members,
        },
        facts: x.facts,
    };
}

export async function sendFeedback(input: FeedbackInput): Promise<FeedbackOutcome> {
    try {
        await call(buildFeedbackPayload(input));
        return "ok";
    } catch (e: any) {
        const code = String(e?.code || "");
        if (code.includes("resource-exhausted")) return "limit";
        if (__DEV__) console.warn("Geri bildirim gönderilemedi:", e?.message || e);
        return "error";
    }
}
