import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { fmtDate, fmtInt, fmtPct } from "../lib/format";
import { Badge, Button, InfoTip, Notice, Stat, Tabs, useApi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";
import { CampaignForm, STATE_LABEL, TYPE_LABEL } from "./campaignForm";

export default function Campaigns() {
    const nav = useNavigate();
    const [range, setRange] = useDayRange(30);
    const { data, error, loading, reload } = useApi("campaigns.list", { ...range });
    const [creating, setCreating] = useState(false);
    const [tab, setTab] = useState<"campaigns" | "links">("campaigns");
    const links = useApi(tab === "links" ? "links.stats" : null, { ...range });
    // Bağlantı kaynakları: kampanya kodları ve serbest etiketler (SITE, LANDING, SHARE, ?c=ETIKET) tek tabloda.
    const sources = useMemo(() => {
        const map = new Map<string, any>();
        for (const h of (links.data?.rows || []) as any[]) {
            const x = map.get(h.key) || { key: h.key, visit: 0, preview: 0, store_ios: 0, store_android: 0 };
            for (const f of ["visit", "preview", "store_ios", "store_android"]) x[f] += Number(h[f] || 0);
            map.set(h.key, x);
        }
        return [...map.values()].sort((a, b) => b.visit + b.store_ios + b.store_android - (a.visit + a.store_ios + a.store_android));
    }, [links.data]);
    const SOURCE_LABEL: Record<string, string> = { SITE: "purescan-foods.web.app ana sayfa", LANDING: "Tanıtım sayfası (septimuslab.com)", SHARE: "Paylaşılan ürün sayfaları", DIRECT: "Etiketsiz" };
    const linkColumns: Array<Column<any>> = [
        { key: "key", title: "Kaynak", sort: (r) => r.key, render: (r) => <div><p className="font-mono font-semibold">{r.key}</p><p className="text-xs text-faint">{SOURCE_LABEL[r.key] || (rows.some((c) => c.id === r.key) ? "Kampanya bağlantısı" : "Özel etiket")}</p></div> },
        { key: "visit", title: "Ziyaret", align: "right", sort: (r) => r.visit, render: (r) => fmtInt(r.visit) },
        { key: "ios", title: "App Store tıklaması", align: "right", sort: (r) => r.store_ios, render: (r) => fmtInt(r.store_ios) },
        { key: "android", title: "Google Play tıklaması", align: "right", sort: (r) => r.store_android, render: (r) => fmtInt(r.store_android) },
        { key: "rate", title: "Tıklama oranı", align: "right", wide: true, sort: (r) => (r.visit ? (r.store_ios + r.store_android) / r.visit : 0), render: (r) => (r.visit ? fmtPct(r.store_ios + r.store_android, r.visit) : "-") },
        { key: "preview", title: "Önizleme robotu", align: "right", wide: true, sort: (r) => r.preview, render: (r) => fmtInt(r.preview) },
    ];
    const rows: any[] = data?.rows || [];
    const used = rows.reduce((a, r) => a + Number(r.redemptionCount || 0), 0);
    const defined = rows.reduce((a, r) => a + (typeof r.maxRedemptions === "number" ? r.maxRedemptions : 0), 0);
    const visits = rows.reduce((a, r) => a + Number(r.hits?.visit || 0), 0);

    const columns: Array<Column<any>> = [
        { key: "code", title: "Kod", sort: (r) => r.id, render: (r) => <div><p className="font-mono font-semibold">{r.id}</p>{r.partner && <p className="text-xs text-faint">{r.partner}</p>}</div> },
        { key: "state", title: "Durum", sort: (r) => r.state, render: (r) => <Badge tone={STATE_LABEL[r.state]?.tone}>{STATE_LABEL[r.state]?.label || r.state}</Badge> },
        { key: "type", title: "Tür", sort: (r) => r.type, render: (r) => (r.type === "scan_credits" ? `Tarama hakkı +${r.reward?.credits ?? "?"}` : TYPE_LABEL[r.type] || r.type) },
        { key: "used", title: "Kullanılan", align: "right", sort: (r) => Number(r.redemptionCount || 0), render: (r) => fmtInt(r.redemptionCount) },
        { key: "max", title: "Tavan", align: "right", sort: (r) => r.maxRedemptions ?? Infinity, render: (r) => (r.maxRedemptions == null ? "Sınırsız" : fmtInt(r.maxRedemptions)) },
        { key: "rate", title: "Doluluk", align: "right", wide: true, sort: (r) => (r.maxRedemptions ? r.redemptionCount / r.maxRedemptions : 0), render: (r) => (r.maxRedemptions ? fmtPct(r.redemptionCount, r.maxRedemptions) : "-") },
        { key: "visit", title: "Ziyaret", align: "right", sort: (r) => Number(r.hits?.visit || 0), render: (r) => fmtInt(r.hits?.visit || 0) },
        { key: "store", title: "Mağaza tıklaması", align: "right", wide: true, sort: (r) => Number(r.hits?.store_ios || 0) + Number(r.hits?.store_android || 0), render: (r) => fmtInt(Number(r.hits?.store_ios || 0) + Number(r.hits?.store_android || 0)) },
        { key: "end", title: "Bitiş", align: "right", wide: true, sort: (r) => r.endAt || Infinity, render: (r) => (r.endAt ? fmtDate(r.endAt) : "Süresiz") },
    ];

    return (
        <Page
            fixed
            filters={
                <>
                    <Tabs value={tab} onChange={setTab} items={[{ id: "campaigns", label: "Kampanyalar" }, { id: "links", label: "Bağlantı kaynakları" }]} />
                    <RangePicker value={range} onChange={setRange} />
                    {tab === "links" && <InfoTip label="Bağlantı kaynağı nasıl ölçülür">Bir paylaşımın kaç kişi getirdiğini ölçmek için tanıtım bağlantısının sonuna etiket ekleyin: <span className="font-mono">purescan-foods.septimuslab.com/?c=INSTAGRAM</span>. Etiket harf, rakam, tire ve alt çizgiden oluşur, en çok 32 karakter. Ziyaret ve mağaza tıklaması bu etiketle sayılır. Tanıtım sayfası telefonda 3 saniye sonra mağazaya kendisi yönlendirir: bu yüzden oradaki mağaza tıklaması ziyaret sayısına yakın çıkar. Mağazadan sonraki kurulum adımı iOS'ta bağlantıya bağlanamaz.</InfoTip>}
                    <Button size="sm" variant="primary" className="ml-auto" onClick={() => setCreating(true)}><Plus size={15} /> <span className="hidden sm:inline">Yeni kampanya</span></Button>
                </>
            }
        >
            {tab === "campaigns" ? (
                <>
                <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
                    <Stat label="Kampanya" value={fmtInt(rows.length)} sub={`${fmtInt(rows.filter((r) => r.state === "active").length)} yayında`} />
                    <Stat label="Tanımlı hak" value={fmtInt(defined)} sub="Tavanı olan kampanyaların toplamı" />
                    <Stat label="Kullanılan" value={fmtInt(used)} sub={defined ? `Tanımlı hakkın ${fmtPct(used, defined)} kadarı` : undefined} tone="primary" />
                    <Stat label="Bağlantı ziyareti" value={fmtInt(visits)} sub="Seçili aralıkta" />
                </div>
                <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => nav(`/campaigns/${r.id}`)} loading={loading} error={error} retry={reload} empty="Henüz kampanya yok." />
                </>
            ) : (
                <>
                    {!links.loading && !links.error && sources.length === 0 && <Notice>Bir paylaşımın kaç kişi getirdiğini ölçmek için tanıtım bağlantısının sonuna etiket ekleyin: <span className="font-mono">purescan-foods.septimuslab.com/?c=INSTAGRAM</span>. Etiket harf, rakam, tire ve alt çizgiden oluşur, en çok 32 karakter. Ziyaret ve mağaza tıklaması bu etiketle sayılır. Tanıtım sayfası telefonda 3 saniye sonra mağazaya kendisi yönlendirir: bu yüzden oradaki mağaza tıklaması ziyaret sayısına yakın çıkar. Mağazadan sonraki kurulum adımı iOS'ta bağlantıya bağlanamaz.</Notice>}
                    <DataTable columns={linkColumns} rows={sources} rowKey={(r) => r.key} loading={links.loading} error={links.error} retry={links.reload} empty="Bu aralıkta bağlantı ziyareti yok." />
                </>
            )}
            {creating && <CampaignForm open onClose={() => setCreating(false)} onSaved={(code) => { setCreating(false); nav(`/campaigns/${code}`); }} />}
        </Page>
    );
}
