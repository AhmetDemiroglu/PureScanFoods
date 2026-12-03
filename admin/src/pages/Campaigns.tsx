import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus } from "lucide-react";
import { fmtDate, fmtInt, fmtPct } from "../lib/format";
import { Badge, Button, Stat, useApi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";
import { CampaignForm, STATE_LABEL, TYPE_LABEL } from "./campaignForm";

export default function Campaigns() {
    const nav = useNavigate();
    const [range, setRange] = useDayRange(30);
    const { data, error, loading, reload } = useApi("campaigns.list", { ...range });
    const [creating, setCreating] = useState(false);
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
                    <RangePicker value={range} onChange={setRange} />
                    <Button size="sm" variant="primary" className="ml-auto" onClick={() => setCreating(true)}><Plus size={15} /> <span className="hidden sm:inline">Yeni kampanya</span></Button>
                </>
            }
        >
            <div className="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Kampanya" value={fmtInt(rows.length)} sub={`${fmtInt(rows.filter((r) => r.state === "active").length)} yayında`} />
                <Stat label="Tanımlı hak" value={fmtInt(defined)} sub="Tavanı olan kampanyaların toplamı" />
                <Stat label="Kullanılan" value={fmtInt(used)} sub={defined ? `Tanımlı hakkın ${fmtPct(used, defined)} kadarı` : undefined} tone="primary" />
                <Stat label="Bağlantı ziyareti" value={fmtInt(visits)} sub="Seçili aralıkta" />
            </div>
            <DataTable columns={columns} rows={rows} rowKey={(r) => r.id} onRowClick={(r) => nav(`/campaigns/${r.id}`)} loading={loading} error={error} retry={reload} empty="Henüz kampanya yok." />
            {creating && <CampaignForm open onClose={() => setCreating(false)} onSaved={(code) => { setCreating(false); nav(`/campaigns/${code}`); }} />}
        </Page>
    );
}
