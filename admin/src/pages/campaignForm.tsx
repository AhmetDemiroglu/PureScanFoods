import { useState } from "react";
import { api } from "../lib/firebase";
import { localInputToMs, msToLocalInput } from "../lib/format";
import { Button, Field, Input, Modal, Notice, Select, Textarea, Toggle, useAction } from "../ui/kit";

export const STATE_LABEL: Record<string, { label: string; tone: "success" | "neutral" | "warning" | "error" | "info" }> = {
    active: { label: "Yayında", tone: "success" },
    stopped: { label: "Durduruldu", tone: "neutral" },
    scheduled: { label: "Zamanlandı", tone: "info" },
    expired: { label: "Süresi doldu", tone: "warning" },
    cap_reached: { label: "Tavana ulaştı", tone: "warning" },
    invalid: { label: "Hatalı tanım", tone: "error" },
};
export const TYPE_LABEL: Record<string, string> = { store_offer: "Mağaza teklifi", scan_credits: "Tarama hakkı" };

/** Kampanya oluşturma ve düzenleme penceresi. Düzenlemede kod ve tür değişmez. */
export function CampaignForm({ open, onClose, onSaved, initial }: { open: boolean; onClose: () => void; onSaved: (code: string) => void; initial?: any }) {
    const editing = !!initial;
    const [code, setCode] = useState(initial?.id || "");
    const [type, setType] = useState<string>(initial?.type || "store_offer");
    const [active, setActive] = useState(initial ? initial.active === true : true);
    const [max, setMax] = useState(initial?.maxRedemptions != null ? String(initial.maxRedemptions) : "");
    const [startAt, setStartAt] = useState(msToLocalInput(initial?.startAt));
    const [endAt, setEndAt] = useState(msToLocalInput(initial?.endAt));
    const [ios, setIos] = useState(initial ? (initial.platforms || []).includes("ios") : true);
    const [android, setAndroid] = useState(initial ? (initial.platforms || []).includes("android") : true);
    const [allowPremium, setAllowPremium] = useState(initial?.allowWhenPremium === true);
    const [stackable, setStackable] = useState(initial?.stackable === true);
    const desc = typeof initial?.description === "string" ? { tr: initial.description, en: initial.description, es: initial.description } : initial?.description || {};
    const [tr, setTr] = useState(desc.tr || "");
    const [en, setEn] = useState(desc.en || "");
    const [es, setEs] = useState(desc.es || "");
    const [partner, setPartner] = useState(initial?.partner || "");
    const [note, setNote] = useState(initial?.note || "");
    const [credits, setCredits] = useState(String(initial?.reward?.credits || 5));
    const [offerCode, setOfferCode] = useState(initial?.reward?.ios?.offerCode || "");
    const [productId, setProductId] = useState(initial?.reward?.android?.productId || "");
    const [basePlanId, setBasePlanId] = useState(initial?.reward?.android?.basePlanId || "");
    const [offerId, setOfferId] = useState(initial?.reward?.android?.offerId || "");
    const { busy, run } = useAction();

    const save = async () => {
        const data = {
            active, type,
            maxRedemptions: max.trim() === "" ? null : Number(max),
            startAt: localInputToMs(startAt), endAt: localInputToMs(endAt),
            platforms: [ios && "ios", android && "android"].filter(Boolean),
            allowWhenPremium: allowPremium, stackable,
            description: { tr, en, es }, partner, note,
            reward: type === "scan_credits" ? { credits: Number(credits) } : { ios: { offerCode }, android: { productId, basePlanId, offerId } },
        };
        const res = await run("save", () => api<{ code: string }>("campaigns.save", { code, data, create: !editing }), editing ? "Kampanya güncellendi." : "Kampanya oluşturuldu.");
        if (res) onSaved(res.code);
    };

    return (
        <Modal open={open} onClose={onClose} wide title={editing ? `Kampanyayı düzenle: ${initial.id}` : "Yeni kampanya"} footer={<><Button variant="ghost" onClick={onClose}>Vazgeç</Button><Button variant="primary" onClick={save} loading={busy === "save"}>{editing ? "Kaydet" : "Oluştur"}</Button></>}>
            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Kod" hint="4-32 karakter, harf ve rakam. Kullanıcı bu kodu yazar."><Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={editing} placeholder="INDIRIM2026" maxLength={32} /></Field>
                <Field label="Tür" hint={editing ? "Var olan kampanyanın türü değişmez." : "Mağaza teklifi: indirim ya da ücretsiz süre. Tarama hakkı: doğrudan hak."}>
                    <Select value={type} onChange={(e) => setType(e.target.value)} disabled={editing}>
                        <option value="store_offer">Mağaza teklifi</option>
                        <option value="scan_credits">Tarama hakkı</option>
                    </Select>
                </Field>
                <Field label="Kullanım tavanı" hint="Boş bırakılırsa sınırsız."><Input type="number" min={1} value={max} onChange={(e) => setMax(e.target.value)} placeholder="1000" /></Field>
                <div className="flex items-end pb-2"><Toggle checked={active} onChange={setActive} label="Yayında" /></div>
                <Field label="Başlangıç (İstanbul saati)" hint="Boşsa hemen başlar."><Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} /></Field>
                <Field label="Bitiş (İstanbul saati)" hint="Boşsa süresiz."><Input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} /></Field>
            </div>

            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
                <Toggle checked={ios} onChange={setIos} label="iOS" />
                <Toggle checked={android} onChange={setAndroid} label="Android" />
                <Toggle checked={allowPremium} onChange={setAllowPremium} label="Premium kullanıcı da kullanabilir" />
                {type === "store_offer" && <Toggle checked={stackable} onChange={setStackable} label="Ömür boyu tek ödül kilidine girmez" />}
            </div>

            <h3 className="mt-5 mb-2 text-xs font-semibold text-muted">Ödül</h3>
            {type === "scan_credits" ? (
                <Field label="Verilecek tarama hakkı" className="max-w-48"><Input type="number" min={1} max={1000} value={credits} onChange={(e) => setCredits(e.target.value)} /></Field>
            ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="iOS teklif kodu" hint="App Store Connect'teki özel teklif kodu."><Input value={offerCode} onChange={(e) => setOfferCode(e.target.value)} disabled={!ios} /></Field>
                    <Field label="Android ürün kimliği"><Input value={productId} onChange={(e) => setProductId(e.target.value)} disabled={!android} /></Field>
                    <Field label="Android temel plan kimliği"><Input value={basePlanId} onChange={(e) => setBasePlanId(e.target.value)} disabled={!android} /></Field>
                    <Field label="Android teklif kimliği" hint="Play'de rc-ignore-offer etiketli olmalı."><Input value={offerId} onChange={(e) => setOfferId(e.target.value)} disabled={!android} /></Field>
                    <div className="sm:col-span-2"><Notice>Mağaza teklifi önce App Store Connect ve Play Console'da açılmış olmalı. Burada yalnız o teklife bağlanılır.</Notice></div>
                </div>
            )}

            <h3 className="mt-5 mb-2 text-xs font-semibold text-muted">Açıklama (kullanıcıya gösterilir)</h3>
            <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Türkçe"><Textarea value={tr} onChange={(e) => setTr(e.target.value)} maxLength={500} /></Field>
                <Field label="İngilizce"><Textarea value={en} onChange={(e) => setEn(e.target.value)} maxLength={500} /></Field>
                <Field label="İspanyolca"><Textarea value={es} onChange={(e) => setEs(e.target.value)} maxLength={500} /></Field>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Ortak" hint="Yalnız panelde görünür."><Input value={partner} onChange={(e) => setPartner(e.target.value)} maxLength={80} /></Field>
                <Field label="Not" hint="Yalnız panelde görünür."><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
            </div>
        </Modal>
    );
}
