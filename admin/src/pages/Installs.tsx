import { useMemo } from "react";
import { Link } from "react-router-dom";
import { fmtAgo, fmtDate, fmtInt } from "../lib/format";
import { BarsChart, ShareChart } from "../ui/charts";
import { api } from "../lib/firebase";
import { Badge, Button, ErrorBox, InfoTip, Notice, Spinner, Stat, useAction, useApi } from "../ui/kit";
import { pendingVersions, type PendingVersion } from "../lib/releases";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const LANG: Record<string, string> = { tr: "Türkçe", en: "İngilizce", es: "İspanyolca" };
const PLATFORM = { ios: "iOS", android: "Android" } as const;
const STORE = { ios: "App Store'da", android: "Google Play'de" } as const;
/** iOS yayın günü App Store'dan kendiliğinden okunur mu (okunmuyorsa Mobil yönetiminde elle yükseltilir). */
const IOS_RELEASE_AUTO = true;

/** Yayına girdiği kaydedilmemiş sürüm: o sürümle açılan kurulumlar test sayılıyor. Yalnız böyle bir sürüm varken görünür. */
function PendingVersionNotice({ p }: { p: PendingVersion }) {
    const name = PLATFORM[p.platform];
    const first = p.firstSeenAt ? ` İlk kurulum ${fmtDate(p.firstSeenAt)}.` : "";
    if (p.platform === "ios" && IOS_RELEASE_AUTO) {
        return (
            <Notice>
                iOS {p.version} App Store'da henüz yayında görünmüyor. Bu sürümü açan {fmtInt(p.count)} kurulum (inceleme, TestFlight) test sayılıyor.{first} Sürüm yayına girince kendiliğinden gerçek sayılır.
            </Notice>
        );
    }
    return (
        <Notice tone="warning">
            {name} {p.version} sürümünü açan {fmtInt(p.count)} kurulum test sayılıyor. {p.latest ? `Mobil yönetiminde kayıtlı en güncel ${name} sürümü ${p.latest}.` : `Mobil yönetiminde en güncel ${name} sürümü girilmemiş.`}{first} Sürüm {STORE[p.platform]} yayındaysa{" "}
            <Link to="/mobile" className="font-semibold text-primary">Mobil yönetiminde</Link> en güncel sürümü {p.version} yapın.
        </Notice>
    );
}

const TEST_REASON: Record<string, string> = { manual: "Elle işaretli", emulator: "Emülatör", repeat: "Aynı cihazda tekrar kurulum", prerelease: "Yayın öncesi sürüm" };

export default function Installs() {
    const [range, setRange] = useDayRange(30);
    const overview = useApi("stats.overview", { ...range });
    const list = useApi("installs.list", { limit: 500 });
    const { busy, run } = useAction();

    const days: any[] = overview.data?.days || [];
    const last = days[days.length - 1]?.installs;
    const share = (m: Record<string, number> | undefined, label?: (k: string) => string) => Object.entries(m || {}).map(([k, v]) => ({ name: label ? label(k) : k, value: v }));
    const pending = useMemo(() => pendingVersions(list.data?.rows || [], list.data?.latest, list.data?.releases), [list.data]);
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
        <Page
            filters={
                <>
                    <RangePicker value={range} onChange={setRange} />
                    <InfoTip label="Kurulumlar nasıl sayılır">
                        Uygulamayı 4.4.0 ya da sonraki bir sürümle açan her cihaz burada bir satırdır. Daha eski sürümde kalan cihazlar görünmez. Uygulamanın silindiği doğrudan öğrenilemez: bildirim gönderilince geçersiz çıkan cihaz "kaldırılmış" olarak işaretlenir. Test kurulumları sayılara girmez: emülatör, aynı cihazda üç ve üzeri kurulum, sürüm yayına girmeden önce açılan kurulum ve elle işaretlenenler.
                    </InfoTip>
                </>
            }
        >
            {pending.map((p) => <PendingVersionNotice key={`${p.platform}-${p.version}`} p={p} />)}
            {overview.error ? <ErrorBox error={overview.error} retry={overview.reload} /> : !overview.data ? <Spinner /> : (
                <>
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
