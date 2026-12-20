import { useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtDateTime, fmtDay, fmtInt, fmtPct, fmtUsd, todayIstanbul } from "../lib/format";
import { Button, ErrorBox, Field, InfoTip, Input, Modal, Notice, Select, Spinner, Stat, Tabs, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

interface Reading { day: string; spendUsd: number; impressions: number; taps: number; installs: number; source?: "apple" }
interface Campaign { id: string; name: string; startDay: string; endDay: string; countries: string[]; capUsd: number | null; readings?: Record<string, Omit<Reading, "day">> }
interface Day { day: string; during: boolean; downloads: number | null; installs: number }

const fullDay = (d: string) => `${fmtDay(d)}.${d.slice(0, 4)}`;
/** "5,70" ve "5.70" aynı okunur; boş alan NaN olur ve sunucu reddeder. */
const toNum = (v: string) => (v.trim() === "" ? NaN : Number(v.trim().replace(",", ".")));
const per = (total: number, count: number) => (count ? fmtUsd(total / count) : "-");

function CampaignModal({ campaign, onClose, onSaved }: { campaign: Campaign | null; onClose: () => void; onSaved: (id: string) => void }) {
    const { busy, run } = useAction();
    const [f, setF] = useState({
        name: campaign?.name || "", startDay: campaign?.startDay || todayIstanbul(), endDay: campaign?.endDay || todayIstanbul(),
        countries: (campaign?.countries || []).join(", "), capUsd: campaign?.capUsd ? String(campaign.capUsd).replace(".", ",") : "",
    });
    const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
    const save = async () => {
        const res = await run("save", () => api<{ id: string }>("ads.saveCampaign", { ...f, id: campaign?.id, countries: f.countries.split(/[\s,]+/).filter(Boolean), capUsd: f.capUsd ? toNum(f.capUsd) : null }), "Kampanya kaydedildi.");
        if (res) onSaved(res.id);
    };
    return (
        <Modal open onClose={onClose} title={campaign ? "Kampanyayı düzenle" : "Yeni reklam kampanyası"} footer={<><Button variant="ghost" onClick={onClose}>Vazgeç</Button><Button variant="primary" loading={busy === "save"} onClick={save}>Kaydet</Button></>}>
            <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Kampanya adı" className="sm:col-span-2"><Input value={f.name} onChange={set("name")} placeholder="Foods ES+MX - Search" /></Field>
                <Field label="Başlangıç"><Input type="date" value={f.startDay} onChange={set("startDay")} /></Field>
                <Field label="Bitiş"><Input type="date" value={f.endDay} onChange={set("endDay")} /></Field>
                <Field label="Ülke kodları" hint="Virgülle ayırın: ES, MX"><Input value={f.countries} onChange={set("countries")} placeholder="ES, MX" /></Field>
                <Field label="Harcama tavanı (USD)" hint="İsteğe bağlı"><Input inputMode="decimal" value={f.capUsd} onChange={set("capUsd")} placeholder="16,10" /></Field>
            </div>
        </Modal>
    );
}

function ReadingModal({ campaign, onClose, onSaved }: { campaign: Campaign; onClose: () => void; onSaved: () => void }) {
    const { busy, run } = useAction();
    const [f, setF] = useState({ day: todayIstanbul(), spendUsd: "", impressions: "", taps: "", installs: "" });
    const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
    const save = async () => {
        const res = await run("save", () => api("ads.saveReading", { id: campaign.id, day: f.day, spendUsd: toNum(f.spendUsd), impressions: toNum(f.impressions), taps: toNum(f.taps), installs: toNum(f.installs) }), "Kayıt eklendi.");
        if (res) onSaved();
    };
    return (
        <Modal open onClose={onClose} title="Apple Ads kaydı ekle" footer={<><Button variant="ghost" onClick={onClose}>Vazgeç</Button><Button variant="primary" loading={busy === "save"} onClick={save}>Kaydet</Button></>}>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><Notice>Apple Ads kampanya satırındaki toplamları yazın: kampanya başından bu güne kadar. Aynı güne ikinci kayıt öncekinin yerine geçer.</Notice></div>
                <Field label="Verinin günü" className="sm:col-span-2"><Input type="date" value={f.day} min={campaign.startDay} max={todayIstanbul()} onChange={set("day")} /></Field>
                <Field label="Harcama (USD)"><Input inputMode="decimal" value={f.spendUsd} onChange={set("spendUsd")} /></Field>
                <Field label="Gösterim"><Input inputMode="numeric" value={f.impressions} onChange={set("impressions")} /></Field>
                <Field label="Tıklama"><Input inputMode="numeric" value={f.taps} onChange={set("taps")} /></Field>
                <Field label="Kurulum"><Input inputMode="numeric" value={f.installs} onChange={set("installs")} /></Field>
            </div>
        </Modal>
    );
}

/** Reklam takibi. Apple Ads anahtarı girilince reklam rakamları kendiliğinden gelir, yoksa elle girilir. */
export default function Ads() {
    const [id, setId] = useState("");
    const { data, error, loading, reload } = useApi("ads.get", { id });
    const { busy, run } = useAction();
    const { confirm, toast } = useUi();
    const [tab, setTab] = useState<"ads" | "measured">("ads");
    const [edit, setEdit] = useState<"new" | "edit" | null>(null);
    const [adding, setAdding] = useState(false);

    const campaigns: Campaign[] = data?.campaigns || [];
    const campaign = campaigns.find((c) => c.id === data?.id) || null;
    const readings: Reading[] = Object.entries(campaign?.readings || {}).map(([day, r]) => ({ day, ...r })).sort((a, b) => b.day.localeCompare(a.day));
    const last = readings[0];
    const daily: Day[] = data?.daily || [];
    const half = (during: boolean) => {
        const rows = daily.filter((d) => d.during === during);
        const reported = rows.filter((d) => d.downloads !== null);
        return { days: rows.length, reported: reported.length, downloads: reported.reduce((a, d) => a + (d.downloads || 0), 0), installs: rows.reduce((a, d) => a + d.installs, 0) };
    };
    const now = half(true);
    const before = half(false);

    const remove = async (day: string) => {
        if (!campaign || !(await confirm({ title: "Kaydı sil", body: `${fullDay(day)} kaydı silinecek. Geri alınamaz.`, confirm: "Sil", danger: true }))) return;
        if (await run("remove", () => api("ads.saveReading", { id: campaign.id, day, remove: true }), "Kayıt silindi.")) void reload();
    };

    const connected = data?.connected === true;
    const sync = data?.sync || null;
    const pull = async () => {
        const res = await run("sync", () => api<{ ok: boolean; message: string }>("ads.sync", {}));
        if (!res) return;
        toast(res.ok ? "success" : "error", res.message);
        void reload();
    };

    const readingColumns: Array<Column<Reading>> = [
        { key: "day", title: "Verinin günü", sort: (r) => r.day, render: (r) => fullDay(r.day) },
        { key: "source", title: "Kaynak", wide: true, render: (r) => (r.source === "apple" ? "Apple" : "Elle") },
        { key: "spend", title: "Harcama", align: "right", sort: (r) => r.spendUsd, render: (r) => fmtUsd(r.spendUsd) },
        { key: "imp", title: "Gösterim", align: "right", wide: true, sort: (r) => r.impressions, render: (r) => fmtInt(r.impressions) },
        { key: "taps", title: "Tıklama", align: "right", sort: (r) => r.taps, render: (r) => fmtInt(r.taps) },
        { key: "installs", title: "Kurulum", align: "right", sort: (r) => r.installs, render: (r) => fmtInt(r.installs) },
        { key: "cpa", title: "Kurulum başı", align: "right", render: (r) => per(r.spendUsd, r.installs) },
        { key: "del", title: "", align: "right", render: (r) => <Button size="sm" variant="ghost" aria-label="Kaydı sil" onClick={() => void remove(r.day)}><Trash2 size={14} /></Button> },
    ];
    const dayColumns: Array<Column<Day>> = [
        { key: "day", title: "Gün", sort: (r) => r.day, render: (r) => fullDay(r.day) },
        { key: "period", title: "Dönem", render: (r) => (r.during ? "Kampanya" : "Öncesi") },
        { key: "dl", title: "App Store ilk indirme", align: "right", sort: (r) => r.downloads ?? -1, render: (r) => (r.downloads === null ? <span className="text-faint">rapor yok</span> : fmtInt(r.downloads)) },
        { key: "inst", title: "Bizim: iOS kurulum", align: "right", sort: (r) => r.installs, render: (r) => fmtInt(r.installs) },
    ];

    return (
        <Page
            fixed
            filters={
                <>
                    {campaigns.length > 1 && <Select aria-label="Kampanya" value={data?.id || ""} onChange={(e) => setId(e.target.value)} className="!h-8 !w-56 shrink-0 text-[13px]">{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}
                    <Tabs value={tab} onChange={setTab} items={[{ id: "ads", label: "Apple Ads" }, { id: "measured", label: "Mağaza ve cihaz" }]} />
                    <InfoTip label="Bu sayfadaki rakamlar nereden gelir">
                        {connected
                            ? `Harcama, gösterim, tıklama ve kurulum Apple Ads'ten günde üç kez çekilir. ${sync ? `Son deneme ${fmtDateTime(sync.at)}: ${sync.message}.` : "Henüz çekim yapılmadı."}`
                            : "Apple Ads anahtarı henüz girilmedi. Harcama, gösterim, tıklama ve kurulum sizin girdiğiniz kayıtlardır."} App Store indirmesi Apple satış raporundan, iOS kurulum kaydı kendi verimizden gelir. Bu ikisi reklam dışı indirmeleri de içerir, yani reklamın tek başına getirdiği sayı değildir. Öncesi, kampanyadan hemen önceki aynı uzunlukta dönemdir. Reklamdan gelen abonelik burada ölçülmez, RevenueCat panelinde görünür.
                    </InfoTip>
                    {campaign && <Button size="sm" variant="ghost" aria-label="Kampanyayı düzenle" title="Kampanyayı düzenle" onClick={() => setEdit("edit")}><Pencil size={15} /></Button>}
                    {connected && <Button size="sm" variant="ghost" onClick={pull} loading={busy === "sync"} aria-label="Apple Ads verisini şimdi çek" title="Apple Ads verisini şimdi çek"><RefreshCw size={15} /></Button>}
                    <Button size="sm" className="ml-auto" onClick={() => setEdit("new")}><Plus size={15} /> <span className="hidden sm:inline">Kampanya</span></Button>
                    {campaign && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus size={15} /> <span className="hidden sm:inline">Apple Ads kaydı</span></Button>}
                </>
            }
        >
            {connected && sync && !sync.ok && <Notice tone="warning">Apple Ads çekimi başarısız: {sync.message}</Notice>}
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : !campaign ? (
                <Notice>Henüz reklam kampanyası yok. "Kampanya" düğmesiyle adını, tarihlerini ve ülkelerini girin, sonra Apple Ads ekranındaki toplamları kayıt olarak ekleyin.</Notice>
            ) : tab === "ads" ? (
                <>
                    <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="Harcama" value={last ? fmtUsd(last.spendUsd) : "-"} sub={last && campaign.capUsd ? `Tavanın ${fmtPct(last.spendUsd, campaign.capUsd)} kadarı` : last ? `${fullDay(last.day)} verisi` : "Kayıt yok"} />
                        <Stat label="Kurulum" value={last ? fmtInt(last.installs) : "-"} sub={last ? `${fullDay(last.day)} verisi` : "Kayıt yok"} tone="primary" />
                        <Stat label="Kurulum başı maliyet" value={last ? per(last.spendUsd, last.installs) : "-"} sub={last ? `Tıklama başı ${per(last.spendUsd, last.taps)}` : "Kayıt yok"} />
                        <Stat label="Tıklama" value={last ? fmtInt(last.taps) : "-"} sub={last ? `${fmtInt(last.impressions)} gösterim, oran ${fmtPct(last.taps, last.impressions)}` : "Kayıt yok"} />
                    </div>
                    <DataTable columns={readingColumns} rows={readings} rowKey={(r) => r.day} loading={loading} empty="Henüz Apple Ads kaydı yok." />
                </>
            ) : !data.window ? (
                <Notice>Kampanyanın tamamlanmış günü henüz yok. Ölçüm, başlangıçtan bir gün sonra görünür.</Notice>
            ) : (
                <>
                    <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label={`İlk indirme: kampanya (${campaign.countries.join(", ")})`} value={now.reported ? fmtInt(now.downloads) : "-"} sub={`${now.days} günün ${now.reported} gününde rapor var`} tone="primary" />
                        <Stat label="İlk indirme: öncesi" value={before.reported ? fmtInt(before.downloads) : "-"} sub={`${before.days} günün ${before.reported} gününde rapor var`} />
                        <Stat label="Bizim iOS kurulum: kampanya" value={fmtInt(now.installs)} sub={`${fullDay(data.window.from)} sonrası`} tone="primary" />
                        <Stat label="Bizim iOS kurulum: öncesi" value={fmtInt(before.installs)} sub={`${fullDay(data.window.beforeFrom)} ile ${fullDay(data.window.beforeTo)} arası`} />
                    </div>
                    <DataTable columns={dayColumns} rows={[...daily].reverse()} rowKey={(r) => r.day} loading={loading} empty="Bu aralıkta kayıt yok." />
                </>
            )}
            {edit && <CampaignModal campaign={edit === "edit" ? campaign : null} onClose={() => setEdit(null)} onSaved={(newId) => { setEdit(null); if (newId === id) void reload(); else setId(newId); }} />}
            {adding && campaign && <ReadingModal campaign={campaign} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void reload(); }} />}
        </Page>
    );
}
