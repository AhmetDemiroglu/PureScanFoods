import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Copy, Pencil, Play, Square, Trash2 } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtDateTime, fmtInt, fmtPct } from "../lib/format";
import { BarsChart } from "../ui/charts";
import { Badge, Button, Card, ErrorBox, Spinner, Stat, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";
import { CampaignForm, STATE_LABEL, TYPE_LABEL } from "./campaignForm";

export default function CampaignDetail() {
    const { code = "" } = useParams();
    const nav = useNavigate();
    const { data, error, reload } = useApi("campaigns.get", { code });
    const { busy, run } = useAction();
    const { confirm, toast } = useUi();
    const [editing, setEditing] = useState(false);

    if (error) return <ErrorBox error={error} retry={reload} />;
    if (!data) return <Spinner />;
    const c = data.campaign;
    const link = `${location.origin}/c/${c.id}`;
    const hits: any[] = data.hits || [];
    const visits = hits.reduce((a, h) => a + Number(h.visit || 0), 0);
    const store = hits.reduce((a, h) => a + Number(h.store_ios || 0) + Number(h.store_android || 0), 0);
    const granted = data.redemptions.filter((r: any) => r.status === "granted").length;

    const setActive = async (active: boolean) => {
        if (!active && !(await confirm({ title: "Kampanya durdurulsun mu?", body: "Kod yeni kullanımlara kapanır. Daha önce kullananlar etkilenmez.", confirm: "Durdur", danger: true }))) return;
        const res = await run("active", () => api("campaigns.setActive", { code: c.id, active }), active ? "Kampanya yayına alındı." : "Kampanya durduruldu.");
        if (res) void reload();
    };
    const remove = async () => {
        if (!(await confirm({ title: "Kampanya silinsin mi?", body: "Yalnız hiç kullanılmamış kampanya silinebilir. Bu işlem geri alınamaz.", confirm: "Sil", danger: true }))) return;
        const res = await run("delete", () => api("campaigns.delete", { code: c.id }), "Kampanya silindi.");
        if (res) nav("/campaigns");
    };
    const refund = async (uid: string) => {
        if (!(await confirm({ title: "Kullanım iade edilsin mi?", body: "Kullanım kaydı ve cihaz kilidi silinir, sayaç bir azalır. Kullanıcı kodu yeniden kullanabilir.", confirm: "İade et", danger: true }))) return;
        const res = await run(`refund:${uid}`, () => api("users.unlock", { uid, kind: "campaign", code: c.id }), "Kullanım iade edildi.");
        if (res) void reload();
    };

    const columns: Array<Column<any>> = [
        { key: "user", title: "Kullanıcı", render: (r) => <Link to={`/users/${r.uid}`} className="font-semibold text-primary" onClick={(e) => e.stopPropagation()}>{r.email || r.uid}</Link> },
        { key: "status", title: "Durum", render: (r) => (r.status === "granted" ? <Badge tone="success">Kullanıldı</Badge> : <Badge tone="warning">Yarıda kaldı</Badge>) },
        { key: "platform", title: "Platform", render: (r) => (r.platform === "ios" ? "iOS" : "Android") },
        { key: "at", title: "Tarih", align: "right", sort: (r) => r.reservedAt || 0, render: (r) => fmtDateTime(r.reservedAt) },
        { key: "act", title: "", align: "right", render: (r) => <Button size="sm" variant="ghost" loading={busy === `refund:${r.uid}`} onClick={() => refund(r.uid)}>İade et</Button> },
    ];

    return (
        <Page>
            <div className="flex flex-wrap items-center gap-2">
                <Link to="/campaigns" className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-[13px] font-semibold text-muted hover:bg-soft hover:text-text"><ArrowLeft size={15} /> Kampanyalar</Link>
                <h2 className="min-w-0 flex-1 truncate font-mono text-xl font-semibold">{c.id}</h2>
                <Badge tone={STATE_LABEL[c.state]?.tone}>{STATE_LABEL[c.state]?.label || c.state}</Badge>
                <Button size="sm" onClick={() => setEditing(true)}><Pencil size={14} /> Düzenle</Button>
                {c.active ? <Button size="sm" variant="danger" loading={busy === "active"} onClick={() => setActive(false)}><Square size={14} /> Durdur</Button> : <Button size="sm" variant="primary" loading={busy === "active"} onClick={() => setActive(true)}><Play size={14} /> Yayına al</Button>}
                {Number(c.redemptionCount) === 0 && <Button size="sm" variant="ghost" loading={busy === "delete"} onClick={remove} aria-label="Kampanyayı sil"><Trash2 size={14} /></Button>}
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Kullanılan" value={fmtInt(c.redemptionCount)} sub={c.maxRedemptions == null ? "Tavan yok" : `Tavan ${fmtInt(c.maxRedemptions)}, ${fmtPct(c.redemptionCount, c.maxRedemptions)}`} tone="primary" />
                <Stat label="Kalan" value={c.maxRedemptions == null ? "Sınırsız" : fmtInt(Math.max(0, c.maxRedemptions - c.redemptionCount))} sub={`${fmtInt(granted)} kesinleşti`} />
                <Stat label="Bağlantı ziyareti" value={fmtInt(visits)} sub={visits ? `Ziyaretin ${fmtPct(Number(c.redemptionCount), visits)} kadarı kullandı` : "Henüz ziyaret yok"} />
                <Stat label="Mağaza tıklaması" value={fmtInt(store)} sub={visits ? `Ziyaretin ${fmtPct(store, visits)} kadarı` : undefined} />
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
                <Card title="Tanım" className="pb-3">
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-5 pt-3 text-[13px]">
                        <dt className="text-muted">Tür</dt><dd>{c.type === "scan_credits" ? `Tarama hakkı, +${c.reward?.credits}` : TYPE_LABEL[c.type]}</dd>
                        <dt className="text-muted">Platform</dt><dd>{(c.platforms || ["ios", "android"]).map((p: string) => (p === "ios" ? "iOS" : "Android")).join(", ")}</dd>
                        <dt className="text-muted">Başlangıç</dt><dd>{c.startAt ? fmtDateTime(c.startAt) : "Hemen"}</dd>
                        <dt className="text-muted">Bitiş</dt><dd>{c.endAt ? fmtDateTime(c.endAt) : "Süresiz"}</dd>
                        <dt className="text-muted">Premium kullanıcı</dt><dd>{c.allowWhenPremium ? "Kullanabilir" : "Kullanamaz"}</dd>
                        {c.type === "store_offer" && <><dt className="text-muted">Tek ödül kilidi</dt><dd>{c.stackable ? "Kilide girmez" : "Hesap ve cihaz başına ömür boyu bir mağaza ödülü"}</dd></>}
                        {c.reward?.ios?.offerCode && <><dt className="text-muted">iOS teklif kodu</dt><dd className="font-mono text-xs break-all">{c.reward.ios.offerCode}</dd></>}
                        {c.reward?.android?.offerId && <><dt className="text-muted">Android teklifi</dt><dd className="font-mono text-xs break-all">{c.reward.android.productId} / {c.reward.android.basePlanId} / {c.reward.android.offerId}</dd></>}
                        {c.partner && <><dt className="text-muted">Ortak</dt><dd>{c.partner}</dd></>}
                        {c.note && <><dt className="text-muted">Not</dt><dd>{c.note}</dd></>}
                        <dt className="text-muted">Açıklama</dt><dd>{typeof c.description === "string" ? c.description : c.description?.tr || c.description?.en || "-"}</dd>
                        <dt className="text-muted">Bağlantı</dt>
                        <dd className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-mono text-xs">{link}</span>
                            <button aria-label="Bağlantıyı kopyala" className="shrink-0 rounded-chip p-1.5 text-muted hover:bg-soft" onClick={() => navigator.clipboard.writeText(link).then(() => toast("success", "Bağlantı kopyalandı."))}><Copy size={14} /></button>
                        </dd>
                    </dl>
                </Card>
                <BarsChart title="Bağlantı trafiği" note="Kampanya bağlantısının açılması ve mağaza düğmesine tıklama" data={hits.map((h) => ({ day: h.day, visit: h.visit || 0, store: Number(h.store_ios || 0) + Number(h.store_android || 0), preview: h.preview || 0 }))} series={[{ key: "visit", label: "Ziyaret" }, { key: "store", label: "Mağaza tıklaması", color: "var(--c-success)" }, { key: "preview", label: "Önizleme robotu", color: "var(--c-faint)" }]} stacked={false} />
            </div>

            <DataTable columns={columns} rows={data.redemptions} rowKey={(r) => r.uid} empty="Bu kampanyayı henüz kimse kullanmadı." pageSize={25} />
            {editing && <CampaignForm open initial={c} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void reload(); }} />}
        </Page>
    );
}
