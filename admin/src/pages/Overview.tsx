import { RefreshCw, History } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtInt, fmtTry, fmtUsd } from "../lib/format";
import { BarsChart, TrendChart } from "../ui/charts";
import { Button, ErrorBox, InfoTip, Notice, Spinner, Stat, useAction, useApi, useUi } from "../ui/kit";
import { RangePicker, useDayRange } from "../ui/range";
import { Page } from "../ui/shell";

export default function Overview() {
    const [range, setRange] = useDayRange(30);
    const { data, error, loading, reload } = useApi("stats.overview", { ...range });
    const { busy, run } = useAction();
    const { confirm } = useUi();

    const days: any[] = data?.days || [];
    const last = days[days.length - 1];
    const sum = (f: (d: any) => number) => days.reduce((a, d) => a + (Number(f(d)) > 0 ? Number(f(d)) : 0), 0);
    const usdTry = Number(last?.ai?.usdTry || 0);
    const cost = sum((d) => d.ai?.costUsd);
    const revenue = sum((d) => Number(d.revenue?.usd || 0) + Number(d.ads?.usd || 0));
    const expected = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000) + 1;

    const rebuild = async () => {
        if (!(await confirm({ title: "Geçmişi hesapla", body: `${range.from} ile ${range.to} arasındaki günlük özetler yeniden hesaplanacak. Uzun aralıkta birkaç dakika sürebilir.`, confirm: "Hesapla" }))) return;
        const res = await run("rebuild", () => api("stats.rebuild", { ...range }), "Özetler yeniden hesaplandı.");
        if (res) void reload();
    };

    const chart = days.map((d) => ({
        day: d.day,
        newRegistered: d.users?.newRegistered || 0,
        newAnonymous: d.users?.newAnonymous || 0,
        total: d.users?.total || 0,
        registered: d.users?.registered || 0,
        scans: Math.max(0, d.scans || 0),
        active1: d.users?.active1 ?? null,
        active7: d.users?.active7 ?? null,
        cost: d.ai?.costUsd || 0,
        revenue: Number(d.revenue?.usd || 0) + Number(d.ads?.usd || 0),
        installs: d.installs?.newCount || 0,
    }));

    return (
        <Page
            filters={
                <>
                    <RangePicker value={range} onChange={setRange} />
                    <Button size="sm" variant="ghost" onClick={rebuild} loading={busy === "rebuild"} title="Seçili aralığın günlük özetlerini yeniden hesapla"><History size={15} /> <span className="hidden lg:inline">Geçmişi hesapla</span></Button>
                    <InfoTip label="Kullanıcı sayıları nasıl hesaplanır">
                        Kullanıcı sayıları Firebase hesaplarından gelir. Her kurulum bir misafir hesabı açar, kayıt olan kişi ayrı bir hesap alır. Bu yüzden toplam, eşsiz kişi sayısından yüksektir. Eşsiz kişiye en yakın değerler "tarama yapan cihaz" ve "kurulum" sayılarıdır.
                    </InfoTip>
                    <Button size="sm" className="ml-auto" onClick={() => void reload()} loading={loading && !!data}><RefreshCw size={15} /> <span className="hidden sm:inline">Yenile</span></Button>
                </>
            }
        >
            {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                <>
                    {days.length < expected && (
                        <Notice tone="warning">Seçili aralıkta {expected} günün {days.length} tanesinin özeti var. Eksik günler için "Geçmişi hesapla" düğmesini kullanın.</Notice>
                    )}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="Toplam kullanıcı" value={fmtInt(last?.users?.total)} sub={`${fmtInt(last?.users?.registered)} kayıtlı, ${fmtInt(last?.users?.anonymous)} misafir`} />
                        <Stat label="Etkin kullanıcı (7 gün)" value={fmtInt(last?.users?.active7 ?? undefined)} sub={`Bugün ${fmtInt(last?.users?.active1 ?? undefined)}, 30 gün ${fmtInt(last?.users?.active30 ?? undefined)}`} tone="primary" />
                        <Stat label="Premium" value={fmtInt(data.premium?.total)} sub={`${fmtInt(data.premium?.paid ?? data.premium?.rc)} ücretli abone, ${fmtInt(data.premium?.trial ?? 0)} ücretsiz deneme, ${fmtInt(data.premium?.vip)} elle`} />
                        <Stat label="Tarama yapan cihaz" value={fmtInt(data.devices)} sub="Bugüne kadar, eşsiz cihaz" />
                        <Stat label="Tarama (aralık)" value={fmtInt(sum((d) => d.scans))} sub={`Bugün ${fmtInt(Math.max(0, last?.scans || 0))}`} />
                        <Stat label="Yeni kullanıcı (aralık)" value={fmtInt(sum((d) => d.users?.newTotal))} sub={`${fmtInt(sum((d) => d.users?.newRegistered))} kayıtlı`} />
                        <Stat label="Yapay zeka maliyeti" value={fmtUsd(cost)} sub={usdTry ? fmtTry(cost * usdTry) : "Kur tanımlı değil"} tone="error" />
                        <Stat label="Gelir" value={fmtUsd(revenue)} sub={usdTry ? `${fmtTry(revenue * usdTry)}, net ${fmtUsd(revenue - cost)}` : `Net ${fmtUsd(revenue - cost)}`} tone="success" />
                    </div>
                    <div className="grid gap-3 xl:grid-cols-2">
                        <BarsChart title="Yeni kullanıcı" note="Kayıt tarihine göre" data={chart} series={[{ key: "newRegistered", label: "Kayıtlı" }, { key: "newAnonymous", label: "Misafir", color: "var(--c-faint)" }]} />
                        <TrendChart title="Toplam kullanıcı" data={chart} series={[{ key: "total", label: "Toplam" }, { key: "registered", label: "Kayıtlı", color: "var(--c-info)" }]} />
                        <TrendChart title="Tarama" note="Kaydedilen tarama sayısı" data={chart} series={[{ key: "scans", label: "Tarama" }]} />
                        <TrendChart title="Etkin kullanıcı" note="Geçmiş günler için hesaplanamaz, özetin alındığı günden itibaren dolar" data={chart} series={[{ key: "active7", label: "7 gün" }, { key: "active1", label: "1 gün", color: "var(--c-info)" }]} />
                        <TrendChart title="Maliyet ve gelir (USD)" data={chart} series={[{ key: "revenue", label: "Gelir", color: "var(--c-success)" }, { key: "cost", label: "Yapay zeka maliyeti", color: "var(--c-error)" }]} format={(v) => fmtUsd(v)} />
                        <BarsChart title="Yeni kurulum" note="4.4.0 ve sonraki sürümlerden gelir" data={chart} series={[{ key: "installs", label: "Kurulum" }]} />
                    </div>
                </>
            )}
        </Page>
    );
}
