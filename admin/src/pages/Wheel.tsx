import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtInt } from "../lib/format";
import { BarsChart } from "../ui/charts";
import { Button, Card, ErrorBox, Field, Input, Notice, Select, Spinner, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";

interface Slice { id: string; type: string; weight: number; credits?: number; scans?: number; days?: number; campaignId?: string }
const TYPES: Record<string, string> = { scan_credits: "Tarama hakkı", image_credits: "Görsel hakkı", boost_week: "Süreli destek", coupon: "Kupon", none: "Boş dilim" };

function Pool({ title, hint, slices, onChange }: { title: string; hint: string; slices: Slice[]; onChange: (s: Slice[]) => void }) {
    const total = slices.reduce((a, s) => a + (Number(s.weight) || 0), 0);
    const patch = (i: number, p: Partial<Slice>) => onChange(slices.map((s, j) => (j === i ? { ...s, ...p } : s)));
    return (
        <Card title={title} action={<Button size="sm" onClick={() => onChange([...slices, { id: `dilim${slices.length + 1}`, type: "none", weight: 10 }])}><Plus size={14} /> Dilim ekle</Button>} className="pb-4">
            <p className="px-5 pt-0.5 text-xs text-faint">{hint}</p>
            <div className="mt-3 space-y-2 px-5">
                {slices.length === 0 && <p className="py-4 text-center text-[13px] text-muted">Dilim yok.</p>}
                {slices.map((s, i) => (
                    <div key={i} className="grid grid-cols-2 items-end gap-2 rounded-control bg-softer p-3 sm:grid-cols-[1fr_1.2fr_0.7fr_1fr_auto]">
                        <Field label="Kimlik"><Input value={s.id} onChange={(e) => patch(i, { id: e.target.value.toLowerCase() })} className="!h-9" /></Field>
                        <Field label="Tür"><Select value={s.type} onChange={(e) => patch(i, { type: e.target.value })} className="!h-9">{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                        <Field label={`Ağırlık (${total ? `%${Math.round((Number(s.weight) / total) * 100)}` : "-"})`}><Input type="number" min={1} max={1000} value={s.weight} onChange={(e) => patch(i, { weight: Number(e.target.value) })} className="!h-9" /></Field>
                        {s.type === "scan_credits" || s.type === "image_credits" ? (
                            <Field label={s.type === "scan_credits" ? "Hak (1-10)" : "Hak (1-5)"}><Input type="number" min={1} max={s.type === "scan_credits" ? 10 : 5} value={s.credits ?? 1} onChange={(e) => patch(i, { credits: Number(e.target.value) })} className="!h-9" /></Field>
                        ) : s.type === "boost_week" ? (
                            <div className="grid grid-cols-2 gap-2">
                                <Field label="Tarama"><Input type="number" min={1} max={50} value={s.scans ?? 10} onChange={(e) => patch(i, { scans: Number(e.target.value) })} className="!h-9" /></Field>
                                <Field label="Gün"><Input type="number" min={1} max={30} value={s.days ?? 7} onChange={(e) => patch(i, { days: Number(e.target.value) })} className="!h-9" /></Field>
                            </div>
                        ) : s.type === "coupon" ? (
                            <Field label="Kampanya kodu"><Input value={s.campaignId ?? ""} onChange={(e) => patch(i, { campaignId: e.target.value.toUpperCase() })} className="!h-9" /></Field>
                        ) : <span className="hidden sm:block" />}
                        <button aria-label="Dilimi sil" onClick={() => onChange(slices.filter((_, j) => j !== i))} className="h-9 justify-self-end rounded-chip px-2 text-muted hover:bg-soft hover:text-error"><Trash2 size={15} /></button>
                    </div>
                ))}
            </div>
        </Card>
    );
}

export default function Wheel() {
    const { data, error, reload } = useApi("wheel.get");
    const stats = useApi("wheel.stats", { weeks: 8 });
    const { busy, run } = useAction();
    const { confirm } = useUi();
    const [free, setFree] = useState<Slice[]>([]);
    const [premium, setPremium] = useState<Slice[]>([]);
    const [bonusCap, setBonusCap] = useState(3);
    const [imageCap, setImageCap] = useState(2);

    useEffect(() => {
        if (!data) return;
        setFree(data.config?.free || []);
        setPremium(data.config?.premium || []);
        setBonusCap(data.config?.bonusCap ?? 3);
        setImageCap(data.config?.imageBonusCap ?? 2);
    }, [data]);

    if (error) return <ErrorBox error={error} retry={reload} />;
    if (!data) return <Spinner />;

    const save = async () => {
        if (!(await confirm({ title: "Çark havuzu kaydedilsin mi?", body: "Değişiklik canlıya hemen yansır. Bir sonraki çevirmede yeni ağırlıklar kullanılır.", confirm: "Kaydet" }))) return;
        const res = await run("save", () => api("wheel.save", { config: { free, premium, bonusCap, imageBonusCap: imageCap } }), "Çark havuzu kaydedildi.");
        if (res) void reload();
    };

    const weeks: any[] = stats.data?.weeks || [];
    const rewardIds = [...new Set(weeks.flatMap((w) => Object.keys(w.rewards)))];
    const chart = weeks.map((w) => ({ day: w.week.slice(5), ...w.rewards }));

    return (
        <Page>
            {!data.valid && <Notice tone="error">Kayıtlı çark tanımı geçersiz ya da boş. Çark şu an kullanıcılara kapalı.</Notice>}
            <div className="grid gap-3 xl:grid-cols-2">
                <Pool title="Ücretsiz kullanıcı havuzu" hint="Misafir ve ücretsiz kullanıcıların çarkı." slices={free} onChange={setFree} />
                <Pool title="Premium havuzu" hint="Boş bırakılırsa ücretsiz havuz kullanılır." slices={premium} onChange={setPremium} />
            </div>
            <Card className="flex flex-wrap items-end gap-3 px-5 py-4">
                <Field label="Bekleyen tarama hakkı tavanı" hint="Tavana ulaşan kullanıcıya büyük tarama dilimi çıkmaz, yerine en küçük tarama dilimi verilir." className="w-64"><Input type="number" min={1} max={20} value={bonusCap} onChange={(e) => setBonusCap(Number(e.target.value))} /></Field>
                <Field label="Bekleyen görsel hakkı tavanı" hint="Tavana ulaşan premium kullanıcıya en küçük görsel dilimi verilir." className="w-64"><Input type="number" min={1} max={20} value={imageCap} onChange={(e) => setImageCap(Number(e.target.value))} /></Field>
                <Button variant="primary" className="ml-auto" onClick={save} loading={busy === "save"}>Kaydet</Button>
            </Card>
            <BarsChart title="Haftalık çevirme ve ödül dağılımı" note={`Son 8 hafta, toplam ${fmtInt(weeks.reduce((a, w) => a + Object.values<number>(w.rewards).reduce((x, y) => x + y, 0), 0))} çevirme`} data={chart} xKey="day" series={rewardIds.map((id) => ({ key: id, label: id }))} />
        </Page>
    );
}
