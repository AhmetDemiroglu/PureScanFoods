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
    /** App Store: ilk indirme + yeniden indirme (ikisi de cihaza yeni kurulumdur). */
    iosStore: number | null;
    iosUpdate: number | null;
    andStore: number | null;
    andUninstall: number | null;
    andActive: number | null;
    /** Bizim ölçü: o gün ilk taramasını yapan cihaz. */
    iosOurs: number;
    andOurs: number;
    otherOurs: number;
    guests: number;
}

const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Mağaza rakamları ve kendi kayıtlarımızla karşılaştırma.
 * Karşılaştırma ölçüsü "ilk taramasını yapan cihaz"dır. Misafir hesap sayısı kullanılmaz: her çıkış yeni bir misafir
 * hesap açar, mağaza inceleme cihazları da hesap açar, o sayı gerçek kurulumdan çok yüksek çıkar. */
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
                r = { day, iosStore: null, iosUpdate: null, andStore: null, andUninstall: null, andActive: null, iosOurs: 0, andOurs: 0, otherOurs: 0, guests: 0 };
                map.set(day, r);
            }
            return r;
        };
        for (const s of (data?.stores || []) as any[]) {
            const r = get(s.day);
            if (s.ios) { r.iosStore = (n(s.ios.downloads) || 0) + (n(s.ios.redownloads) || 0); r.iosUpdate = n(s.ios.updates); }
            if (s.android) { r.andStore = n(s.android.userInstalls) ?? n(s.android.deviceInstalls); r.andUninstall = n(s.android.userUninstalls) ?? n(s.android.deviceUninstalls); r.andActive = n(s.android.activeDevices) ?? n(s.android.currentDeviceInstalls); }
        }
        for (const d of (data?.devices || []) as any[]) {
            const r = get(d.day);
            r.iosOurs = Number(d.ios || 0); r.andOurs = Number(d.android || 0); r.otherOurs = Number(d.other || 0);
        }
        for (const o of (data?.ours || []) as any[]) get(o.day).guests = Number(o.newGuests || 0);
        return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
    }, [data]);

    const sum = (f: (r: Row) => number | null) => rows.reduce((a, r) => a + (f(r) || 0), 0);
    const iosStore = sum((r) => r.iosStore);
    const andStore = sum((r) => r.andStore);
    const iosOurs = sum((r) => r.iosOurs);
    const andOurs = sum((r) => r.andOurs);
    const otherOurs = sum((r) => r.otherOurs);
    const guests = sum((r) => r.guests);
    const hasIos = rows.some((r) => r.iosStore !== null);
    const hasAnd = rows.some((r) => r.andStore !== null);
    const lastActive = [...rows].reverse().find((r) => r.andActive !== null)?.andActive ?? null;
    const totals = data?.deviceTotals || { ios: 0, android: 0, other: 0 };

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
        { key: "iosStore", title: "App Store indirme", align: "right", sort: (r) => r.iosStore ?? -1, render: (r) => dash(r.iosStore) },
        { key: "iosOurs", title: "Bizim: iOS cihaz", align: "right", sort: (r) => r.iosOurs, render: (r) => fmtInt(r.iosOurs) },
        { key: "iosUp", title: "iOS güncelleme", align: "right", wide: true, sort: (r) => r.iosUpdate ?? -1, render: (r) => dash(r.iosUpdate) },
        { key: "andStore", title: "Google Play kurulum", align: "right", sort: (r) => r.andStore ?? -1, render: (r) => dash(r.andStore) },
        { key: "andOurs", title: "Bizim: Android cihaz", align: "right", sort: (r) => r.andOurs, render: (r) => fmtInt(r.andOurs) },
        { key: "andUn", title: "Play kaldırma", align: "right", wide: true, sort: (r) => r.andUninstall ?? -1, render: (r) => dash(r.andUninstall) },
        { key: "guests", title: "Yeni misafir hesap", align: "right", wide: true, sort: (r) => r.guests, render: (r) => <span className="text-faint">{fmtInt(r.guests)}</span> },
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
                    {!hasAnd && <Notice tone="warning">Bu aralıkta Google Play rakamı yok. Play raporu 3 ila 7 gün geriden gelir. Erişim yeni verildiyse açılması 24 saate kadar sürebilir.</Notice>}
                    {!hasIos && <Notice tone="warning">Bu aralıkta App Store rakamı yok. "Mağaza rakamlarını çek" düğmesiyle çekin. Hiç işlem olmayan gün için Apple rapor üretmez.</Notice>}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="App Store indirme" value={hasIos ? fmtInt(iosStore) : "-"} sub={`İlk ve yeniden indirme. ${fmtInt(sum((r) => r.iosUpdate))} güncelleme`} />
                        <Stat label="Bizim: ilk taramasını yapan iOS cihaz" value={fmtInt(iosOurs)} sub={hasIos && iosStore ? `İndirenlerin ${fmtPct(iosOurs, iosStore)} kadarı tarama yaptı` : `Bugüne kadar ${fmtInt(totals.ios)} cihaz`} tone="primary" />
                        <Stat label="Google Play kurulum" value={hasAnd ? fmtInt(andStore) : "-"} sub={hasAnd ? `${fmtInt(sum((r) => r.andUninstall))} kaldırma${lastActive !== null ? `, şu an ${fmtInt(lastActive)} cihazda yüklü` : ""}` : "Rapor bekleniyor"} />
                        <Stat label="Bizim: ilk taramasını yapan Android cihaz" value={fmtInt(andOurs)} sub={hasAnd && andStore ? `Kuranların ${fmtPct(andOurs, andStore)} kadarı tarama yaptı` : `Bugüne kadar ${fmtInt(totals.android)} cihaz`} tone="primary" />
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                        <BarsChart title="iOS: mağaza ile kendi kaydımız" note="App Store indirmesi ve o gün ilk taramasını yapan iOS cihaz" data={rows.map((r) => ({ day: r.day, magaza: r.iosStore ?? 0, bizim: r.iosOurs }))} series={[{ key: "magaza", label: "App Store indirme" }, { key: "bizim", label: "İlk taramasını yapan cihaz", color: "var(--c-info)" }]} stacked={false} />
                        <BarsChart title="Android: mağaza ile kendi kaydımız" note="Google Play kurulumu ve o gün ilk taramasını yapan Android cihaz" data={rows.map((r) => ({ day: r.day, magaza: r.andStore ?? 0, bizim: r.andOurs }))} series={[{ key: "magaza", label: "Google Play kurulum", color: "var(--c-success)" }, { key: "bizim", label: "İlk taramasını yapan cihaz", color: "var(--c-info)" }]} stacked={false} />
                        <ShareChart title="Tarama yapan cihazlar (bugüne kadar)" note="Cihaz kimliğinin biçiminden ayrılır" data={[{ name: "Android", value: totals.android }, { name: "iOS", value: totals.ios }, { name: "Kimliği alınamayan", value: totals.other }]} />
                        {hasAnd
                            ? <TrendChart title="Google Play: kurulum ve kaldırma" data={rows.filter((r) => r.andStore !== null).map((r) => ({ day: r.day, kurulum: r.andStore || 0, kaldirma: r.andUninstall || 0 }))} series={[{ key: "kurulum", label: "Kurulum", color: "var(--c-success)" }, { key: "kaldirma", label: "Kaldırma", color: "var(--c-error)" }]} />
                            : <ShareChart title="App Store: ülkeye göre ilk indirme" data={Object.entries(((data.stores || []) as any[]).reduce((acc: Record<string, number>, s) => { for (const [k, v] of Object.entries<number>(s.ios?.countries || {})) acc[k] = (acc[k] || 0) + v; return acc; }, {})).map(([name, value]) => ({ name, value }))} />}
                    </div>
                    <Notice>
                        Karşılaştırma ölçümüz "ilk taramasını yapan cihaz"dır: bir cihaz ilk taramasını ya da ilk Guru sohbetini yaptığı gün sayılır. Mağaza indirmeyi sayar, biz kullanımı sayarız: aradaki fark, indirip hiç tarama yapmayanlardır. Bu aralıkta {fmtInt(guests)} yeni misafir hesap açıldı, {fmtInt(iosOurs + andOurs + otherOurs)} cihaz ilk taramasını yaptı. Misafir hesap sayısı kurulum sayısı değildir: uygulama her çıkışta yeni bir misafir hesap açar, mağaza inceleme cihazları da hesap açar. App Store günü Pasifik saatine, Google Play günü UTC'ye, bizim günümüz İstanbul saatine göredir: tek günlük kayma olağandır, toplamlar daha güvenilirdir.
                    </Notice>
                    <DataTable columns={columns} rows={[...rows].reverse()} rowKey={(r) => r.day} loading={loading} empty="Bu aralıkta kayıt yok." pageSize={31} />
                </>
            )}
        </Page>
    );
}
