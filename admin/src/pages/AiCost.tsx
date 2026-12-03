import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { fmtDateTime, fmtInt, fmtPct, fmtTry, fmtUsd } from "../lib/format";
import { BarsChart, ShareChart, TrendChart } from "../ui/charts";
import { Badge, ErrorBox, Notice, Spinner, Stat, Tabs, useApi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const PURPOSE: Record<string, string> = { analysis: "Ürün analizi", label: "Etiket okuma", nutrition: "Besin tablosu", guru: "Guru sohbeti", image: "Görsel üretimi", unknown: "Etiketsiz (eski sürüm)" };

function priceOf(pricing: any, key: string, b: any): number {
    const p = pricing?.models?.[key];
    if (!p) return 0;
    return (Number(b.prompt || 0) / 1e6) * Number(p.inputPerM || 0) + ((Number(b.output || 0) + Number(b.thoughts || 0)) / 1e6) * Number(p.outputPerM || 0);
}

export default function AiCost() {
    const [range, setRange] = useDayRange(30);
    const [tab, setTab] = useState<"summary" | "users" | "calls">("summary");
    const { data, error, reload } = useApi("ai.stats", { ...range });
    const recent = useApi(tab === "calls" ? "ai.recent" : null, { limit: 300 });

    const view = useMemo(() => {
        if (!data) return null;
        const pricing = data.pricing;
        const models: Record<string, any> = {};
        const purposes: Record<string, number> = {};
        const days = (data.days as any[]).map((d) => {
            let cost = 0;
            for (const [k, m] of Object.entries<any>(d.models || {})) {
                const c = priceOf(pricing, k, m);
                cost += c;
                const agg = (models[k] = models[k] || { key: k, name: m.name || k, calls: 0, errors: 0, prompt: 0, output: 0, ms: 0, cost: 0 });
                agg.calls += Number(m.calls || 0); agg.errors += Number(m.errors || 0); agg.prompt += Number(m.prompt || 0);
                agg.output += Number(m.output || 0) + Number(m.thoughts || 0); agg.ms += Number(m.ms || 0); agg.cost += c;
            }
            for (const [k, p] of Object.entries<any>(d.purposes || {})) purposes[k] = (purposes[k] || 0) + Number(p.calls || 0);
            return { day: d.day, calls: Number(d.calls || 0), errors: Number(d.errors || 0), tokens: Number(d.prompt || 0) + Number(d.output || 0) + Number(d.thoughts || 0), cost };
        }).sort((a, b) => a.day.localeCompare(b.day));
        const users: Record<string, any> = {};
        for (const t of data.topUsers as any[]) for (const u of t.users) {
            const agg = (users[u.uid] = users[u.uid] || { uid: u.uid, calls: 0, tokens: 0, costUsd: 0 });
            agg.calls += u.calls; agg.tokens += u.tokens; agg.costUsd += u.costUsd;
        }
        const scans = (data.scans as any[]).reduce((a, s) => a + Math.max(0, Number(s.scans || 0)), 0);
        return { days, models: Object.values(models), purposes, users: Object.values(users).sort((a: any, b: any) => b.costUsd - a.costUsd), scans, usdTry: Number(pricing?.usdTry || 0), missing: Object.values(models).filter((m: any) => !pricing?.models?.[m.key]) };
    }, [data]);

    const modelCols: Array<Column<any>> = [
        { key: "name", title: "Model", render: (r) => <span className="font-mono text-xs">{r.name}</span> },
        { key: "calls", title: "Çağrı", align: "right", sort: (r) => r.calls, render: (r) => fmtInt(r.calls) },
        { key: "err", title: "Hata", align: "right", sort: (r) => r.errors, render: (r) => (r.errors ? <span className="text-error">{fmtInt(r.errors)} ({fmtPct(r.errors, r.calls)})</span> : "0") },
        { key: "in", title: "Giriş tokenı", align: "right", wide: true, sort: (r) => r.prompt, render: (r) => fmtInt(r.prompt) },
        { key: "out", title: "Çıkış tokenı", align: "right", wide: true, sort: (r) => r.output, render: (r) => fmtInt(r.output) },
        { key: "ms", title: "Ort. süre", align: "right", wide: true, sort: (r) => (r.calls ? r.ms / r.calls : 0), render: (r) => (r.calls ? `${(r.ms / r.calls / 1000).toFixed(1)} sn` : "-") },
        { key: "per", title: "Çağrı başı", align: "right", sort: (r) => (r.calls ? r.cost / r.calls : 0), render: (r) => (r.calls ? fmtUsd(r.cost / r.calls, 4) : "-") },
        { key: "cost", title: "Maliyet", align: "right", sort: (r) => r.cost, render: (r) => <b>{fmtUsd(r.cost)}</b> },
    ];
    const userCols: Array<Column<any>> = [
        { key: "uid", title: "Kullanıcı", render: (r) => <Link to={`/users/${r.uid}`} className="font-mono text-xs text-primary">{r.uid}</Link> },
        { key: "calls", title: "Çağrı", align: "right", sort: (r) => r.calls, render: (r) => fmtInt(r.calls) },
        { key: "tokens", title: "Token", align: "right", sort: (r) => r.tokens, render: (r) => fmtInt(r.tokens) },
        { key: "cost", title: "Maliyet", align: "right", sort: (r) => r.costUsd, render: (r) => <b>{fmtUsd(r.costUsd)}</b> },
    ];
    const callCols: Array<Column<any>> = [
        { key: "at", title: "Zaman", render: (r) => fmtDateTime(r.createdAt) },
        { key: "model", title: "Model", render: (r) => <span className="font-mono text-xs">{r.model}</span> },
        { key: "purpose", title: "Amaç", wide: true, render: (r) => PURPOSE[r.purpose] || r.purpose },
        { key: "ok", title: "Durum", render: (r) => (r.ok ? <Badge tone="success">Başarılı</Badge> : <Badge tone="error">Hata {r.status || ""}</Badge>) },
        { key: "tok", title: "Token", align: "right", sort: (r) => r.total || 0, render: (r) => fmtInt(r.total) },
        { key: "ms", title: "Süre", align: "right", sort: (r) => r.ms || 0, render: (r) => `${(Number(r.ms || 0) / 1000).toFixed(1)} sn` },
        { key: "uid", title: "Kullanıcı", wide: true, render: (r) => <Link to={`/users/${r.uid}`} className="font-mono text-xs text-primary">{String(r.uid).slice(0, 10)}</Link> },
    ];

    const totals = view ? view.days.reduce((a, d) => ({ calls: a.calls + d.calls, errors: a.errors + d.errors, tokens: a.tokens + d.tokens, cost: a.cost + d.cost }), { calls: 0, errors: 0, tokens: 0, cost: 0 }) : null;

    return (
        <Page
            fixed={tab !== "summary"}
            filters={
                <>
                    <Tabs value={tab} onChange={setTab} items={[{ id: "summary", label: "Özet" }, { id: "users", label: "Kullanıcılar" }, { id: "calls", label: "Son çağrılar" }]} />
                    <RangePicker value={range} onChange={setRange} />
                </>
            }
        >
            {error ? <ErrorBox error={error} retry={reload} /> : !view || !totals ? <Spinner /> : tab === "summary" ? (
                <>
                    {view.usdTry === 0 && <Notice tone="warning">Fiyat tablosu tanımlı değil. Maliyet 0 görünür. <Link to="/mobile" className="font-semibold text-primary">Mobil yönetimi</Link> ekranından model fiyatlarını ve kuru girin.</Notice>}
                    {view.usdTry > 0 && view.missing.length > 0 && <Notice tone="warning">Fiyatı tanımsız model var: {view.missing.map((m: any) => m.name).join(", ")}. Bu modellerin maliyeti toplama girmiyor.</Notice>}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="Toplam maliyet" value={fmtUsd(totals.cost)} sub={view.usdTry ? fmtTry(totals.cost * view.usdTry) : undefined} tone="error" />
                        <Stat label="Çağrı" value={fmtInt(totals.calls)} sub={`${fmtInt(totals.errors)} hata (${fmtPct(totals.errors, totals.calls)})`} />
                        <Stat label="Tarama başına maliyet" value={view.scans ? fmtUsd(totals.cost / view.scans, 4) : "-"} sub={view.scans ? `${fmtInt(view.scans)} tarama${view.usdTry ? `, ${fmtTry((totals.cost / view.scans) * view.usdTry, 3)}` : ""}` : "Aralıkta tarama özeti yok"} />
                        <Stat label="Çağrı başına token" value={totals.calls ? fmtInt(totals.tokens / totals.calls) : "-"} sub={`Toplam ${fmtInt(totals.tokens)}`} />
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                        <TrendChart title="Günlük maliyet (USD)" data={view.days} series={[{ key: "cost", label: "Maliyet", color: "var(--c-error)" }]} format={(v) => fmtUsd(v)} />
                        <BarsChart title="Günlük çağrı" data={view.days} series={[{ key: "calls", label: "Çağrı" }, { key: "errors", label: "Hata", color: "var(--c-error)" }]} stacked={false} />
                        <ShareChart title="Modele göre maliyet" data={view.models.map((m: any) => ({ name: m.name, value: m.cost }))} format={(v) => fmtUsd(v)} />
                        <ShareChart title="Amaca göre çağrı" note="Amaç etiketi 4.4.0 sürümüyle gelir" data={Object.entries(view.purposes).map(([k, v]) => ({ name: PURPOSE[k] || k, value: v }))} />
                    </div>
                    <DataTable columns={modelCols} rows={view.models} rowKey={(r) => r.key} empty="Bu aralıkta çağrı yok." />
                </>
            ) : tab === "users" ? (
                <DataTable columns={userCols} rows={view.users} rowKey={(r) => r.uid} empty="Kullanıcı kırılımı günlük özetle oluşur. İlk özet gece 00:15'te yazılır." toolbar={<span className="text-xs text-muted">Her günün en çok harcayan 20 kullanıcısından derlenir.</span>} />
            ) : (
                <DataTable columns={callCols} rows={recent.data?.rows || []} rowKey={(r) => r.id} loading={recent.loading} error={recent.error} retry={recent.reload} empty="Henüz çağrı kaydı yok." />
            )}
        </Page>
    );
}
