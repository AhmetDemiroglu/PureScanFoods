// Geri bildirim e-postasının metni. Saf fonksiyon: örnek veriyle derleme sonrası denenebilir.
// Alıcı geliştiricidir (Türkçe). Aile üyelerinin adları uygulamadan hiç gelmez.

export interface FeedbackMailInput {
    feedbackId: string;
    uid: string;
    email: string | null;
    projectId: string;
    scanPath: string | null;
    imageUrl: string | null;
    createdAt: Date;
    payload: any;
}

const REASON_TR: Record<string, string> = {
    type: "Ürün türü",
    ingredients: "İçerik okuma",
    score: "Puan",
    other: "Diğer",
};

const consoleDoc = (projectId: string, path: string) =>
    `https://console.firebase.google.com/project/${projectId}/firestore/databases/-default-/data/~2F${path.split("/").map(encodeURIComponent).join("~2F")}`;

const line = (label: string, value: unknown) => `${label}: ${value == null || value === "" ? "-" : String(value)}`;

export function feedbackSubject(x: FeedbackMailInput): string {
    const p = x.payload || {};
    const reason = REASON_TR[p.reason] || "Sebep seçilmedi";
    const name = String(p.product?.name || "Adsız ürün").slice(0, 60);
    return `PureScan geri bildirim: ${name} (${reason})`;
}

export function feedbackText(x: FeedbackMailInput): string {
    const p = x.payload || {};
    const r = p.result || {};
    const f = p.facts || {};
    const out: string[] = [];

    out.push("YENİ GERİ BİLDİRİM", "");
    out.push(line("Sebep", REASON_TR[p.reason] || "Seçilmedi"));
    out.push(line("Not", p.note || "(not yok)"), "");

    out.push(line("Kullanıcı", x.uid), line("E-posta", x.email || "anonim oturum"));
    out.push(line("Sürüm", `${p.app?.version ?? "?"} (${p.app?.build ?? "?"}), ${p.app?.platform ?? "?"}, ${p.app?.lang ?? "?"}`));
    out.push(line("Zaman", x.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })), "");

    out.push(line("Ürün", `${p.product?.name || "-"} / ${p.product?.brand || "-"}`));
    out.push(line("Yöntem", p.product?.method));
    out.push(line("Fotoğraf", x.imageUrl));
    out.push(line("Tarama kaydı", x.scanPath ? consoleDoc(x.projectId, x.scanPath) : "kaydedilmemiş tarama"));
    out.push(line("Geri bildirim kaydı", consoleDoc(x.projectId, `feedback/${x.feedbackId}`)), "");

    if (r.kind === "supplement") {
        out.push("Ürün puanı: Takviye (puanlanmaz)");
        out.push(line("Takviye kanıtı", `${r.supplement?.source ?? "?"}: ${(r.supplement?.evidence || []).join(" + ")}`));
    } else {
        out.push(line("Ürün puanı", r.score == null ? "? (bilinmiyor)" : `${r.score}/100 (${r.confidence})`));
        out.push(line("Takviye kararı", r.supplement ? `${r.supplement.is ? "takviye" : "gıda"} (${r.supplement.source ?? "kural"})` : "-"));
    }
    out.push(line("Döküm", r.breakdown));
    out.push(line("NOVA", r.nova == null ? "-" : `${r.nova}${(r.novaMarkers || []).length ? ` (${r.novaMarkers.join(", ")})` : ""}`));
    out.push(line("Riskli katkılar", [...(r.hazardous || []), ...(r.caution || [])].join(", ") || "yok"));
    out.push(line("Rozetler", (r.badges || []).join(", ")));
    out.push(line("Eksiler", (r.cons || []).join(" | ")));
    out.push(line("Veri notları", (r.quality || []).join(", ")), "");

    out.push(line("Basılı ad", (f.label?.names || []).join(" | ")));
    out.push(line("Basılı başlıklar", (f.label?.headings || []).join(" | ")));
    out.push(line("İçindekiler", f.fullText), "");

    out.push("PROFİLLER");
    for (const m of r.members || []) {
        const prof = m.profile || {};
        out.push(`- ${m.label}: diyet ${prof.diet || "-"}, alerjen ${(prof.allergens || []).join(", ") || "-"}, dönem ${prof.lifeStage || "-"} => ${m.status}${m.score == null ? "" : ` (${m.score})`}`);
        for (const rule of m.rules || []) out.push(`    ${rule.verdict} [${rule.ruleId}, ${rule.basis}]: ${rule.message}`);
    }
    out.push("", "Tam veri ekte: feedback.json");
    return out.join("\n");
}
