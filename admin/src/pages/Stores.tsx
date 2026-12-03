import { useMemo } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtDay, fmtInt, fmtPct } from "../lib/format";
import { BarsChart, ShareChart, TrendChart } from "../ui/charts";
import { Button, ErrorBox, Notice, Spinner, Stat, useAction, useApi, useUi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

interface Row {
    day: string;
    iosNew: number | null;
    iosRe: number | null;
    iosUpdate: number | null;
    andNew: number | null;
    andUninstall: number | null;
    andActive: number | null;
    storeNew: number | null;
    guests: number;
    registered: number;
    installs: number;
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Mağaza rakamları ve kendi kayıtlarımızla karşılaştırma.
 * Karşılaştırma ölçüsü "yeni misafir hesap": her yeni kurulum ilk açılışta bir misafir hesabı açar, sürümden bağımsızdır. */
export default function Stores() {
    const [range, setRange] = useDayRange(30);
    const { data, error, loading, reload } = useApi("stores.stats", { ...range });
    const { busy, run } = useAction();
    const { toast } = useUi();

    const rows = useMemo<Row[]>(() => {
        const map = new Map<string, Row>();
        const get = (day: string) => {
            let r = map.get(day);
            if (!r) {
                r = { day, iosNew: null, iosRe: null, iosUpdate: null, andNew: null, andUninstall: null, andActive: null, storeNew: null, guests: 0, registered: 0, installs: 0 };
                map.set(day, r);
            }
            return r;
        };
        for (const s of (data?.stores || []) as any[]) {
            const r = get(s.day);
            if (s.ios) { r.iosNew = n(s.ios.downloads); r.iosRe = n(s.ios.redownloads); r.iosUpdate = n(s.ios.updates); }
            if (s.android) { r.andNew = n(s.android.userInstalls) ?? n(s.android.deviceInstalls); r.andUninstall = n(s.android.userUninstalls) ?? n(s.android.deviceUninstalls); r.andActive = n(s.android.activeDevices) ?? n(s.android.currentDeviceInstalls); }
            r.storeNew = r.iosNew === null && r.andNew === null ? null : (r.iosNew || 0) + (r.iosRe || 0) + (r.andNew || 0);
        }
        for (const o of (data?.ours || []) as any[]) {
            const r = get(o.day);
            r.guests = Number(o.newGuests || 0); r.registered = Number(o.newRegistered || 0); r.installs = Number(o.installs || 0);
        }
        return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
    }, [data]);

    const sum = (f: (r: Row) => number | null) => rows.reduce((a, r) => a + (f(r) || 0), 0);
    // Karşılaştırma yalnız mağaza rakamı gelmiş günlerde yapılır (son günlerin raporu gecikir).
    const covered = rows.filter((r) => r.storeNew !== null);
    const storeTotal = covered.reduce((a, r) => a + (r.storeNew || 0), 0);
    const guestsCovered = covered.reduce((a, r) => a + r.guests, 0);
    const lastActive = [...rows].reverse().find((r) => r.andActive !== null)?.andActive ?? null;
    const iosDays = rows.filter((r) => r.iosNew !== null).length;
    const andDays = rows.filter((r) => r.andNew !== null).length;

    const sync = async () => {
        const res = await run("sync", () => api<{ ios: number; android: number; errors: string[] }>("stores.sync", { ...range }));
        if (!res) return;
        if (res.errors.length) toast("error", res.errors[0]);
        else toast("success", `App Store ${fmtInt(res.ios)} gün, Google Play ${fmtInt(res.android)} gün işlendi.`);
        void reload();
    };

    const dash = (v: number | null) => (v === null ? <span className="text-faint">-</span> : fmtInt(v));
    const columns: Array<Column<Row>> = [
        { key: "day", title: "Gün", sort: (r) => r.day, render: (r) => `${fmtDay(r.day)}.${r.day.slice(0, 4)}` },
        { key: "iosNew", title: "App Store ilk indirme", align: "right", sort: (r) => r.iosNew ?? -1, render: (r) => dash(r.iosNew) },
        { key: "iosRe", title: "Yeniden indirme", align: "right", wide: true, sort: (r) => r.iosRe ?? -1, render: (r) => dash(r.iosRe) },
        { key: "iosUp", title: "Güncelleme", align: "right", wide: true, sort: (r) => r.iosUpdate ?? -1, render: (r) => dash(r.iosUpdate) },
        { key: "andNew", title: "Google Play kurulum", align: "right", sort: (r) => r.andNew ?? -1, render: (r) => dash(r.andNew) },
        { key: "andUn", title: "Kaldırma", align: "right", wide: true, sort: (r) => r.andUninstall ?? -1, render: (r) => dash(r.andUninstall) },
        { key: "store", title: "Mağaza toplamı", align: "right", sort: (r) => r.storeNew ?? -1, render: (r) => <b>{dash(r.storeNew)}</b> },
        { key: "guests", title: "Bizim: yeni misafir hesap", align: "right", sort: (r) => r.guests, render: (r) => fmtInt(r.guests) },
        { key: "diff", title: "Fark", align: "right", sort: (r) => (r.storeNew === null ? 0 : r.guests - r.storeNew), render: (r) => (r.storeNew === null ? <span className="text-faint">-</span> : <span className={r.guests - r.storeNew < 0 ? "text-error" : r.guests - r.storeNew > 0 ? "text-success" : ""}>{r.guests - r.storeNew > 0 ? "+" : ""}{fmtInt(r.guests - r.storeNew)}</span>) },
    ];

    return (
        <Page
            filters={
                <>
                    <RangePicker value={range} onChange={setRange} />
                    <Button size="sm" className="ml-auto" onClick={sync} loading={busy === "sync"} title="Seçili aralığın mağaza rakamlarını yeniden çek"><RefreshCw size={15} /> <span className="hidden sm:inline">Mağaza rakamlarını çek</span></Button>
                </>
            }
        >
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                <>
                    {iosDays === 0 && andDays === 0 && <Notice tone="warning">Bu aralıkta mağaza rakamı yok. "Mağaza rakamlarını çek" düğmesiyle çekin. App Store raporu ertesi gün, Google Play raporu birkaç gün gecikmeyle gelir.</Notice>}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="App Store ilk indirme" value={fmtInt(sum((r) => r.iosNew))} sub={`${fmtInt(sum((r) => r.iosRe))} yeniden indirme, ${fmtInt(sum((r) => r.iosUpdate))} güncelleme`} />
                        <Stat label="Google Play kurulum" value={fmtInt(sum((r) => r.andNew))} sub={`${fmtInt(sum((r) => r.andUninstall))} kaldırma${lastActive !== null ? `, şu an ${fmtInt(lastActive)} cihazda yüklü` : ""}`} />
                        <Stat label="Mağaza toplamı" value={fmtInt(storeTotal)} sub={`Rapor gelen ${fmtInt(covered.length)} günde, yeniden indirme dahil`} tone="primary" />
                        <Stat label="Bizim: yeni misafir hesap" value={fmtInt(guestsCovered)} sub={storeTotal ? `Aynı günlerde, mağaza toplamının ${fmtPct(guestsCovered, storeTotal)} kadarı` : "Aynı günlerde"} tone={storeTotal && guestsCovered < storeTotal * 0.7 ? "error" : "success"} />
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                        <BarsChart title="Mağaza ile kendi kaydımız" note="Mağaza: ilk indirme, yeniden indirme ve Play kurulumu. Bizim: o gün açılan yeni misafir hesap." data={rows.map((r) => ({ day: r.day, magaza: r.storeNew ?? 0, bizim: r.guests }))} series={[{ key: "magaza", label: "Mağaza toplamı" }, { key: "bizim", label: "Yeni misafir hesap", color: "var(--c-info)" }]} stacked={false} />
                        <BarsChart title="Mağazaya göre kurulum" data={rows.map((r) => ({ day: r.day, ios: (r.iosNew || 0) + (r.iosRe || 0), android: r.andNew || 0 }))} series={[{ key: "ios", label: "App Store" }, { key: "android", label: "Google Play", color: "var(--c-success)" }]} />
                        <TrendChart title="Google Play: kurulum ve kaldırma" data={rows.filter((r) => r.andNew !== null).map((r) => ({ day: r.day, kurulum: r.andNew || 0, kaldirma: r.andUninstall || 0 }))} series={[{ key: "kurulum", label: "Kurulum", color: "var(--c-success)" }, { key: "kaldirma", label: "Kaldırma", color: "var(--c-error)" }]} />
                        <ShareChart title="App Store: ülkeye göre ilk indirme" data={Object.entries(((data.stores || []) as any[]).reduce((acc: Record<string, number>, s) => { for (const [k, v] of Object.entries<number>(s.ios?.countries || {})) acc[k] = (acc[k] || 0) + v; return acc; }, {})).map(([name, value]) => ({ name, value }))} />
                    </div>
                    <Notice>
                        Rakamlar birebir örtüşmez, farkın anlamı şudur. Mağaza indirmeyi sayar, biz ilk açılışı sayarız: indirip hiç açmayan kişi yalnız mağazada görünür. Aynı cihaza yeniden kurulum bizde yeni misafir hesap açar, App Store'da "yeniden indirme" olarak geçer. App Store günü Pasifik saatine, Google Play günü UTC'ye, bizim günümüz İstanbul saatine göredir: tek günlük fark saat dilimi kaymasından gelebilir, haftalık toplamlar daha güvenilirdir. Google Play raporu birkaç gün geriden gelir.
                    </Notice>
                    <DataTable columns={columns} rows={[...rows].reverse()} rowKey={(r) => r.day} loading={loading} empty="Bu aralıkta kayıt yok." pageSize={31} />
                </>
            )}
        </Page>
    );
}
