import { Link } from "react-router-dom";
import { fmtDateTime, fmtInt, fmtTry, fmtUsd } from "../lib/format";
import { BarsChart, TrendChart } from "../ui/charts";
import { RefreshCw } from "lucide-react";
import { api } from "../lib/firebase";
import { Badge, Button, ErrorBox, Notice, Spinner, Stat, useAction, useApi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const EVENT: Record<string, string> = {
    INITIAL_PURCHASE: "Yeni abonelik", RENEWAL: "Yenileme", CANCELLATION: "İptal", UNCANCELLATION: "İptalden dönüş", EXPIRATION: "Bitiş",
    BILLING_ISSUE: "Ödeme sorunu", PRODUCT_CHANGE: "Plan değişikliği", NON_RENEWING_PURCHASE: "Tek seferlik satın alma", TRANSFER: "Aktarım", TEST: "Deneme olayı",
    SUBSCRIPTION_PAUSED: "Duraklatma", SUBSCRIPTION_EXTENDED: "Uzatma", REFUND: "İade",
};

export default function Revenue() {
    const [range, setRange] = useDayRange(30);
    const { data, error, reload } = useApi("revenue.stats", { ...range });
    const overview = useApi("stats.overview", { ...range });
    const { busy, run } = useAction();
    const syncAds = async () => {
        const res = await run("ads", () => api<{ days: number }>("revenue.syncAds", { ...range }));
        if (res) void reload();
    };

    if (error) return <ErrorBox error={error} retry={reload} />;
    if (!data) return <Spinner />;
    const byDay: Record<string, any> = {};
    const day = (d: string) => (byDay[d] = byDay[d] || { day: d, subs: 0, ads: 0, cost: 0, newSubs: 0, renewals: 0, cancels: 0 });
    for (const r of data.rev as any[]) {
        const x = day(r.day);
        x.subs = Number(r.usd || 0); x.newSubs = Number(r.events?.INITIAL_PURCHASE || 0); x.renewals = Number(r.events?.RENEWAL || 0); x.cancels = Number(r.events?.CANCELLATION || 0);
    }
    for (const a of data.ads as any[]) day(a.day).ads = Number(a.usd || 0);
    for (const d of (overview.data?.days || []) as any[]) day(d.day).cost = Number(d.ai?.costUsd || 0);
    const days = Object.values(byDay).sort((a: any, b: any) => a.day.localeCompare(b.day));
    const sum = (k: string) => days.reduce((a: number, d: any) => a + Number(d[k] || 0), 0);
    const subs = sum("subs"); const ads = sum("ads"); const cost = sum("cost");
    const usdTry = Number((overview.data?.days || []).slice(-1)[0]?.ai?.usdTry || 0);
    const tl = (v: number) => (usdTry ? fmtTry(v * usdTry) : undefined);
    const impressions = (data.ads as any[]).reduce((a, r) => a + Number(r.impressions || 0), 0);

    const columns: Array<Column<any>> = [
        { key: "at", title: "Zaman", render: (r) => fmtDateTime(r.eventAt || r.createdAt) },
        { key: "type", title: "Olay", render: (r) => EVENT[r.type] || r.type },
        { key: "product", title: "Ürün", wide: true, render: (r) => <span className="font-mono text-xs">{r.productId || "-"}</span> },
        { key: "store", title: "Mağaza", wide: true, render: (r) => (r.store === "APP_STORE" ? "App Store" : r.store === "PLAY_STORE" ? "Google Play" : r.store || "-") },
        { key: "env", title: "Ortam", render: (r) => (r.environment === "PRODUCTION" ? <Badge tone="success">Canlı</Badge> : <Badge>Deneme</Badge>) },
        { key: "price", title: "Tutar", align: "right", sort: (r) => r.priceUsd || 0, render: (r) => (r.priceUsd ? fmtUsd(r.priceUsd) : "-") },
        { key: "uid", title: "Kullanıcı", wide: true, render: (r) => (r.uid && !String(r.uid).startsWith("$") ? <Link to={`/users/${r.uid}`} className="font-mono text-xs text-primary">{String(r.uid).slice(0, 10)}</Link> : "-") },
    ];

    return (
        <Page
            filters={
                <>
                    <RangePicker value={range} onChange={setRange} />
                    <Button size="sm" className="ml-auto" onClick={syncAds} loading={busy === "ads"} title="Seçili aralığın reklam gelirini AdMob'dan yeniden çek"><RefreshCw size={15} /> <span className="hidden sm:inline">Reklam gelirini çek</span></Button>
                </>
            }
        >
            {data.rev.length === 0 && data.events.length === 0 && <Notice>Abonelik geliri ve abone sayısı RevenueCat bağlantısı kurulduğu günden sonraki olaylardan oluşur. Bağlantıdan önce başlamış abonelikler ilk yenilemelerinde görünür. Önceki dönem RevenueCat panelinde durur.</Notice>}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Abonelik geliri" value={fmtUsd(subs)} sub={`${fmtInt(sum("newSubs"))} yeni, ${fmtInt(sum("renewals"))} yenileme, ${fmtInt(sum("cancels"))} iptal`} tone="success" />
                <Stat label="Reklam geliri" value={fmtUsd(ads)} sub={`${fmtInt(impressions)} gösterim`} tone="success" />
                <Stat label="Yapay zeka maliyeti" value={fmtUsd(cost)} sub={tl(cost)} tone="error" />
                <Stat label="Net" value={fmtUsd(subs + ads - cost)} sub={tl(subs + ads - cost)} tone={subs + ads - cost >= 0 ? "success" : "error"} />
            </div>
            <div className="grid gap-3 xl:grid-cols-2">
                <BarsChart title="Günlük gelir (USD)" note="Mağaza kesintisi düşülmeden önceki tutar" data={days} series={[{ key: "subs", label: "Abonelik", color: "var(--c-success)" }, { key: "ads", label: "Reklam", color: "var(--c-info)" }]} format={(v) => fmtUsd(v)} />
                <TrendChart title="Gelir ve maliyet (USD)" data={days.map((d: any) => ({ day: d.day, gelir: d.subs + d.ads, maliyet: d.cost }))} series={[{ key: "gelir", label: "Gelir", color: "var(--c-success)" }, { key: "maliyet", label: "Maliyet", color: "var(--c-error)" }]} format={(v) => fmtUsd(v)} />
            </div>
            <DataTable columns={columns} rows={data.events} rowKey={(r) => r.id} empty="Henüz abonelik olayı yok." pageSize={25} toolbar={<span className="text-xs text-muted">Son 100 abonelik olayı</span>} />
        </Page>
    );
}
