import { useMemo } from "react";
import { Link } from "react-router-dom";
import { fmtAgo, fmtDate, fmtInt } from "../lib/format";
import { BarsChart, ShareChart } from "../ui/charts";
import { api } from "../lib/firebase";
import { Badge, Button, ErrorBox, Notice, Spinner, Stat, useAction, useApi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const LANG: Record<string, string> = { tr: "Türkçe", en: "İngilizce", es: "İspanyolca" };
const TEST_REASON: Record<string, string> = { manual: "Elle işaretli", emulator: "Emülatör", repeat: "Aynı cihazda tekrar kurulum", prerelease: "Yayın öncesi sürüm" };

export default function Installs() {
    const [range, setRange] = useDayRange(30);
    const overview = useApi("stats.overview", { ...range });
    const list = useApi("installs.list", { limit: 500 });
    const { busy, run } = useAction();

    const days: any[] = overview.data?.days || [];
    const last = days[days.length - 1]?.installs;
    const share = (m: Record<string, number> | undefined, label?: (k: string) => string) => Object.entries(m || {}).map(([k, v]) => ({ name: label ? label(k) : k, value: v }));
    const chart = useMemo(() => days.map((d) => ({ day: d.day, yeni: d.installs?.newCount || 0, etkin: d.installs?.active1 || 0 })), [days]);

    const columns: Array<Column<any>> = [
        { key: "device", title: "Cihaz", render: (r) => <div><p className="font-semibold">{r.platform === "ios" ? "iOS" : "Android"} {r.osVersion}</p><p className="text-xs text-faint">{r.model || "-"}</p></div> },
        { key: "ver", title: "Sürüm", sort: (r) => r.appVersion || "", render: (r) => `${r.appVersion || "-"} (${r.build || "-"})` },
        { key: "lang", title: "Dil ve bölge", wide: true, render: (r) => [LANG[r.lang] || r.lang, r.region].filter(Boolean).join(", ") || "-" },
        { key: "user", title: "Kullanıcı", render: (r) => <Link to={`/users/${r.uid}`} className="text-primary" onClick={(e) => e.stopPropagation()}>{r.anonymous ? "Misafir" : "Kayıtlı"}</Link> },
        { key: "push", title: "Bildirim", wide: true, render: (r) => (r.push ? <Badge tone="success">Açık</Badge> : r.pushGoneAt ? <Badge tone="error">Kaldırılmış</Badge> : <Badge>Yok</Badge>) },
        { key: "test", title: "Sayım", wide: true, sort: (r) => r.test || "", render: (r) => (r.test ? <Badge tone="warning">Test: {TEST_REASON[r.test] || r.test}</Badge> : <Badge tone="success">Gerçek</Badge>) },
        {
            key: "mark", title: "", align: "right",
            render: (r) => (
                <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === r.id}
                    onClick={async (e) => { e.stopPropagation(); await run(r.id, () => api("test.mark", { kind: "install", id: r.id, on: !r.test }), "Kaydedildi. Sayılar birkaç dakika içinde güncellenir."); list.reload(); }}
                >
                    {r.test ? "Gerçek say" : "Test say"}
                </Button>
            ),
        },
        { key: "first", title: "İlk açılış", align: "right", sort: (r) => r.firstSeenAt || 0, render: (r) => fmtDate(r.firstSeenAt) },
        { key: "last", title: "Son görülme", align: "right", sort: (r) => r.lastSeenAt || 0, render: (r) => fmtAgo(r.lastSeenAt) },
    ];

    return (
        <Page filters={<RangePicker value={range} onChange={setRange} />}>
            {overview.error ? <ErrorBox error={overview.error} retry={overview.reload} /> : !overview.data ? <Spinner /> : (
                <>
                    <Notice>
                        Kurulum kaydı 4.4.0 sürümüyle başlar: o sürümü açan her cihaz burada bir satır olur. Eski sürümde kalan cihazlar görünmez. Bir uygulamanın silindiği doğrudan öğrenilemez. Bildirim gönderildiğinde geçersiz çıkan cihazlar "kaldırılmış" olarak işaretlenir. Test cihazları (emülatör, aynı cihazda üç ve üzeri kurulum, sürüm yayına girmeden önce açılan kurulumlar) sayılara girmez. Bir sürüm mağazada yayına girince Mobil yönetiminde güncel sürümü yükseltin: yükseltilmezse o sürümü kuran gerçek kullanıcılar da test sayılır.
                    </Notice>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="Kayıtlı kurulum" value={fmtInt(last?.total || 0)} sub={`4.4.0 ve sonrası. Ayrıca ${fmtInt(last?.test || 0)} test kurulumu sayılmadı`} />
                        <Stat label="Etkin kurulum (7 gün)" value={fmtInt(last?.active7 || 0)} sub={`Bugün ${fmtInt(last?.active1 || 0)}, 30 gün ${fmtInt(last?.active30 || 0)}`} tone="primary" />
                        <Stat label="Yeni kurulum (aralık)" value={fmtInt(days.reduce((a, d) => a + Number(d.installs?.newCount || 0), 0))} />
                        <Stat label="Tarama yapan cihaz" value={fmtInt(overview.data.devices)} sub="Bütün sürümler, bugüne kadar" />
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                        <BarsChart title="Günlük kurulum" data={chart} series={[{ key: "yeni", label: "Yeni kurulum" }, { key: "etkin", label: "O gün etkin", color: "var(--c-info)" }]} stacked={false} />
                        <ShareChart title="Platform" note="Son 30 günde etkin kurulumlar" data={share(last?.platform, (k) => (k === "ios" ? "iOS" : k === "android" ? "Android" : k))} />
                        <ShareChart title="Sürüm" note="Son 30 günde etkin kurulumlar" data={share(last?.version)} />
                        <ShareChart title="Dil" note="Son 30 günde etkin kurulumlar" data={share(last?.lang, (k) => LANG[k] || k)} />
                    </div>
                </>
            )}
            <DataTable columns={columns} rows={list.data?.rows || []} rowKey={(r) => r.id} loading={list.loading} error={list.error} retry={list.reload} empty="Henüz kurulum kaydı yok." pageSize={25} toolbar={<span className="text-xs text-muted">Son görülen 500 kurulum</span>} />
        </Page>
    );
}
