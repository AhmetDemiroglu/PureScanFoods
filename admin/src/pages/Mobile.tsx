import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtDateTime } from "../lib/format";
import { Button, Card, ErrorBox, Field, InfoTip, Input, Notice, Spinner, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";

function VersionCard() {
    const { data, error, reload } = useApi("config.get", { name: "app" });
    const [v, setV] = useState({ iosMin: "", iosLatest: "", androidMin: "", androidLatest: "" });
    const { busy, run } = useAction();
    const { confirm } = useUi();
    useEffect(() => { if (data?.data) setV({ iosMin: data.data.iosMin || "", iosLatest: data.data.iosLatest || "", androidMin: data.data.androidMin || "", androidLatest: data.data.androidLatest || "" }); }, [data]);
    const save = async () => {
        if (!(await confirm({ title: "Sürüm eşikleri kaydedilsin mi?", body: "En düşük sürümün altındaki kullanıcılar uygulamayı güncellemeden kullanamaz. Eşiği yalnız yeni sürüm mağazada yayına girdikten sonra yükseltin.", confirm: "Kaydet", danger: true }))) return;
        const res = await run("app", () => api("config.save", { name: "app", data: v }), "Sürüm eşikleri kaydedildi.");
        if (res) void reload();
    };
    return (
        <Card title="Sürüm eşikleri" className="pb-4">
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                <div className="space-y-3 px-5 pt-3">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="iOS en düşük" hint="Altı zorunlu güncelleme görür."><Input value={v.iosMin} onChange={(e) => setV({ ...v, iosMin: e.target.value })} placeholder="4.3.0" /></Field>
                        <Field label="iOS en güncel" hint="Altı kapatılabilir hatırlatma görür."><Input value={v.iosLatest} onChange={(e) => setV({ ...v, iosLatest: e.target.value })} placeholder="4.3.0" /></Field>
                        <Field label="Android en düşük"><Input value={v.androidMin} onChange={(e) => setV({ ...v, androidMin: e.target.value })} placeholder="4.3.0" /></Field>
                        <Field label="Android en güncel"><Input value={v.androidLatest} onChange={(e) => setV({ ...v, androidLatest: e.target.value })} placeholder="4.3.0" /></Field>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-faint">{data.data?.updatedAt ? `Son değişiklik ${fmtDateTime(data.data.updatedAt)}` : ""}</span>
                        <Button variant="primary" onClick={save} loading={busy === "app"}>Kaydet</Button>
                    </div>
                </div>
            )}
        </Card>
    );
}

const LIMITS: Array<{ key: string; label: string; hint: string; def: number }> = [
    { key: "deviceScan", label: "Cihaz başına tarama", hint: "Haftalık, misafir ve ücretsiz", def: 3 },
    { key: "userScan", label: "Hesap başına tarama", hint: "Haftalık, ücretsiz", def: 5 },
    { key: "deviceChat", label: "Cihaz başına Guru sohbeti", hint: "Haftalık", def: 5 },
    { key: "userChat", label: "Hesap başına Guru sohbeti", hint: "Haftalık", def: 5 },
    { key: "premiumImage", label: "Premium görsel üretimi", hint: "Haftalık", def: 10 },
];

function LimitsCard() {
    const { data, error, reload } = useApi("config.get", { name: "limits" });
    const [v, setV] = useState<Record<string, string>>({});
    const { busy, run } = useAction();
    useEffect(() => { if (data) setV(Object.fromEntries(LIMITS.map((l) => [l.key, String(data.data?.[l.key] ?? l.def)]))); }, [data]);
    const save = async () => {
        const res = await run("limits", () => api("config.save", { name: "limits", data: Object.fromEntries(LIMITS.map((l) => [l.key, Number(v[l.key])])) }), "Sınırlar kaydedildi.");
        if (res) void reload();
    };
    return (
        <Card title="Kullanım sınırları" className="pb-4">
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                <div className="space-y-3 px-5 pt-3">
                    {!data.data && <Notice>Henüz kaydedilmedi. Uygulama koda gömülü değerleri kullanıyor (aşağıda gösterilenler).</Notice>}
                    <div className="grid grid-cols-2 gap-3">
                        {LIMITS.map((l) => <Field key={l.key} label={l.label} hint={l.hint}><Input type="number" min={0} value={v[l.key] ?? ""} onChange={(e) => setV({ ...v, [l.key]: e.target.value })} /></Field>)}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <span className="text-xs text-faint">Yalnız 4.4.0 ve sonraki sürümler bu değerleri okur.</span>
                        <Button variant="primary" onClick={save} loading={busy === "limits"}>Kaydet</Button>
                    </div>
                </div>
            )}
        </Card>
    );
}

interface PriceRow { name: string; inputPerM: string; outputPerM: string }
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "_");

function PricingCard() {
    const { data, error, reload } = useApi("config.get", { name: "pricing" });
    const [usdTry, setUsdTry] = useState("");
    const [source, setSource] = useState("");
    const [rows, setRows] = useState<PriceRow[]>([]);
    const { busy, run } = useAction();
    useEffect(() => {
        if (!data) return;
        setUsdTry(data.data?.usdTry ? String(data.data.usdTry) : "");
        setSource(data.data?.source || "");
        setRows(Object.entries<any>(data.data?.models || {}).map(([k, m]) => ({ name: m.name || k, inputPerM: String(m.inputPerM ?? 0), outputPerM: String(m.outputPerM ?? 0) })));
    }, [data]);
    const patch = (i: number, p: Partial<PriceRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
    const save = async () => {
        const models = Object.fromEntries(rows.filter((r) => r.name.trim()).map((r) => [keyOf(r.name.trim()), { name: r.name.trim(), inputPerM: Number(r.inputPerM) || 0, outputPerM: Number(r.outputPerM) || 0 }]));
        const res = await run("pricing", () => api("config.save", { name: "pricing", data: { usdTry: Number(usdTry), models, source } }), "Fiyat tablosu kaydedildi.");
        if (res) void reload();
    };
    return (
        <Card title="Yapay zeka fiyat tablosu" action={<div className="flex items-center gap-1"><InfoTip label="Fiyat tablosu nasıl kullanılır">Fiyatlar milyon token başına USD olarak girilir. Maliyet ekranı bu tabloyla hesaplar: geçmiş günler de yeni fiyatla yeniden hesaplanır. Görsel üreten modelde çıkış fiyatına görsel çıkış fiyatını yazın.</InfoTip><Button size="sm" onClick={() => setRows([...rows, { name: "", inputPerM: "0", outputPerM: "0" }])}><Plus size={14} /> Model ekle</Button></div>} className="pb-4 xl:col-span-2">
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                <div className="space-y-3 px-5 pt-3">
                    <div className="space-y-2">
                        {rows.length === 0 && <p className="py-3 text-center text-[13px] text-muted">Model tanımlı değil.</p>}
                        {rows.map((r, i) => (
                            <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
                                <Field label="Model adı" className="col-span-2 sm:col-span-1"><Input value={r.name} onChange={(e) => patch(i, { name: e.target.value })} placeholder="gemini-3.5-flash-lite" className="font-mono text-[13px]" /></Field>
                                <Field label="Giriş ($ / milyon)"><Input type="number" min={0} step="0.001" value={r.inputPerM} onChange={(e) => patch(i, { inputPerM: e.target.value })} /></Field>
                                <Field label="Çıkış ($ / milyon)"><Input type="number" min={0} step="0.001" value={r.outputPerM} onChange={(e) => patch(i, { outputPerM: e.target.value })} /></Field>
                                <button aria-label="Modeli sil" onClick={() => setRows(rows.filter((_, j) => j !== i))} className="h-10 rounded-chip px-2 text-muted hover:bg-soft hover:text-error"><Trash2 size={15} /></button>
                            </div>
                        ))}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                        <Field label="USD/TRY kuru"><Input type="number" min={0} step="0.01" value={usdTry} onChange={(e) => setUsdTry(e.target.value)} placeholder="0,00" /></Field>
                        <Field label="Kaynak" hint="Fiyatın alındığı sayfa ve tarih."><Input value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} /></Field>
                        <Button variant="primary" onClick={save} loading={busy === "pricing"}>Kaydet</Button>
                    </div>
                </div>
            )}
        </Card>
    );
}

export default function Mobile() {
    return (
        <Page>
            <div className="grid gap-3 xl:grid-cols-2">
                <VersionCard />
                <LimitsCard />
                <PricingCard />
            </div>
        </Page>
    );
}
