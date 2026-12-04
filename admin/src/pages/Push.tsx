import { useEffect, useState } from "react";
import { Send, TestTube2 } from "lucide-react";
import { api } from "../lib/firebase";
import { fmtDateTime, fmtInt, fmtPct } from "../lib/format";
import { ShareChart } from "../ui/charts";
import { Badge, Button, Card, ErrorBox, Field, Input, Notice, Select, Spinner, Stat, Tabs, Textarea, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

type Lang = "tr" | "en" | "es";
const LANGS: Array<{ id: Lang; label: string }> = [{ id: "tr", label: "Türkçe" }, { id: "en", label: "İngilizce" }, { id: "es", label: "İspanyolca" }];

export default function Push() {
    const stats = useApi("push.stats");
    const history = useApi("push.history", { limit: 50 });
    const { busy, run } = useAction();
    const { confirm } = useUi();
    const [lang, setLang] = useState<Lang>("tr");
    const [title, setTitle] = useState<Record<Lang, string>>({ tr: "", en: "", es: "" });
    const [body, setBody] = useState<Record<Lang, string>>({ tr: "", en: "", es: "" });
    const [link, setLink] = useState("");
    const [platform, setPlatform] = useState("all");
    const [plan, setPlan] = useState("all");
    const [audLang, setAudLang] = useState("");
    const [count, setCount] = useState<number | null>(null);
    // Tür: tanıtım bildirimi yalnız uygulamada onay verenlere gider. Varsayılan tanıtım (güvenli taraf).
    const [kind, setKind] = useState<"marketing" | "service">("marketing");

    const audience = { platform, plan, lang: audLang || undefined };
    // Seçilen kitle ve tür değişince ulaşılacak cihaz sayısı kendiliğinden yenilenir (boşa gönderim olmasın).
    useEffect(() => {
        let cancelled = false;
        setCount(null);
        const timer = setTimeout(() => {
            api<{ count: number }>("push.preview", { audience: { platform, plan, lang: audLang || undefined }, kind })
                .then((r) => { if (!cancelled) setCount(r.count); })
                .catch(() => undefined);
        }, 350);
        return () => { cancelled = true; clearTimeout(timer); };
    }, [platform, plan, audLang, kind]);
    const payload = { title, body, link: link.trim(), audience, kind };
    const filled = LANGS.filter((l) => title[l.id].trim() && body[l.id].trim());

    const sendTest = async () => {
        const res = await run("test", () => api<any>("push.send", { ...payload, test: true }));
        if (res) { await confirm({ title: "Deneme gönderildi", body: `Kendi ${fmtInt(res.targeted)} cihazınıza gönderildi: ${fmtInt(res.accepted)} kabul edildi, ${fmtInt(res.failed)} başarısız.`, confirm: "Tamam" }); void history.reload(); }
    };
    const sendAll = async () => {
        const p = await run("preview", () => api<{ count: number }>("push.preview", { audience, kind }));
        if (!p) return;
        setCount(p.count);
        if (!(await confirm({ title: "Bildirim gönderilsin mi?", body: <>Bu bildirim <b>{fmtInt(p.count)}</b> cihaza gönderilecek. Gönderim geri alınamaz. Önce deneme gönderimiyle kendi cihazınızda denetleyin.</>, confirm: `${fmtInt(p.count)} cihaza gönder`, danger: true }))) return;
        const res = await run("send", () => api<any>("push.send", { ...payload, test: false }));
        if (res) { await confirm({ title: "Gönderim tamamlandı", body: `${fmtInt(res.accepted)} kabul edildi, ${fmtInt(res.failed)} başarısız, ${fmtInt(res.removed)} geçersiz cihaz silindi.`, confirm: "Tamam" }); void history.reload(); void stats.reload(); }
    };

    const columns: Array<Column<any>> = [
        { key: "at", title: "Zaman", width: "150px", render: (r) => fmtDateTime(r.createdAt) },
        { key: "title", title: "Bildirim", render: (r) => <div className="min-w-0"><p className="truncate font-semibold">{r.title?.tr || r.title?.en || Object.values<string>(r.title || {})[0]}</p><p className="truncate text-xs text-faint">{r.body?.tr || r.body?.en || Object.values<string>(r.body || {})[0]}</p></div> },
        { key: "kind", title: "Tür", render: (r) => (r.test ? <Badge>Deneme</Badge> : r.kind === "service" ? <Badge tone="info">Hizmet</Badge> : <Badge tone="primary">Kampanya</Badge>) },
        { key: "target", title: "Hedef", align: "right", sort: (r) => r.targeted || 0, render: (r) => fmtInt(r.targeted) },
        { key: "ok", title: "Kabul", align: "right", render: (r) => fmtInt(r.accepted) },
        { key: "del", title: "Teslim", align: "right", wide: true, render: (r) => (r.receiptsPending ? <span className="text-faint">Bekliyor</span> : typeof r.delivered === "number" ? fmtInt(r.delivered) : "-") },
        { key: "fail", title: "Başarısız", align: "right", wide: true, render: (r) => fmtInt(Number(r.failed || 0) + Number(r.receiptFailed || 0)) },
    ];

    return (
        <Page>
            {stats.error ? <ErrorBox error={stats.error} retry={stats.reload} /> : !stats.data ? <Spinner /> : (
                <>
                    {stats.data.tokens === 0 && <Notice tone="warning">Bildirim alabilecek cihaz henüz yok. Kullanıcılar 4.5.0 sürümünde onay ekranını görüp bildirimleri açtıkça burada birikir.</Notice>}
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Stat label="Kampanya bildirimi ulaşacak" value={fmtInt(stats.data.reachMarketing || 0)} sub={`iOS ${fmtInt(stats.data.reachPlatform?.ios || 0)}, Android ${fmtInt(stats.data.reachPlatform?.android || 0)}. Sistem izni ve kampanya onayı açık.`} tone="primary" />
                        <Stat label="Hizmet bildirimi ulaşacak" value={fmtInt(stats.data.tokens)} sub={`Sistem izni açık cihaz. ${fmtInt(stats.data.installs)} kurulumun ${fmtPct(stats.data.tokens, stats.data.installs)} kadarı. ${fmtInt(stats.data.testInstalls || 0)} test cihazı sayılmadı.`} />
                        <Stat label="Onay ekranında kabul eden" value={fmtInt(stats.data.optIn?.accepted || 0)} sub={`${fmtInt(stats.data.optIn?.declined || 0)} şimdi değil, ${fmtInt(stats.data.optIn?.denied || 0)} sistem iznini reddetti`} tone="success" />
                        <Stat label="Henüz sorulmayan" value={fmtInt(stats.data.optIn?.none || 0)} sub="Eski sürümde kalan ya da ekranı henüz görmeyen kurulum" />
                    </div>
                    <Card title="İzin durumu" className="pb-3">
                        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 px-5 pt-3 text-[13px] sm:grid-cols-[1fr_auto_1fr_auto]">
                            <dt className="text-muted">Kampanya onayı açık, sistem izni kapalı (bildirim ulaşmaz)</dt><dd className="num text-right font-semibold">{fmtInt(stats.data.consentNoToken || 0)}</dd>
                            <dt className="text-muted">Sistem izni açık, kampanya onayı yok (yalnız hizmet bildirimi)</dt><dd className="num text-right font-semibold">{fmtInt(stats.data.tokenNoConsent || 0)}</dd>
                            <dt className="text-muted">"Şimdi değil" dedi, 30 gün sonra bir kez daha sorulacak</dt><dd className="num text-right font-semibold">{fmtInt(Math.max(0, (stats.data.optIn?.declined || 0) - (stats.data.optIn?.declinedTwice || 0)))}</dd>
                            <dt className="text-muted">İki kez reddetti ya da Ayarlar'dan kapattı (artık sorulmaz)</dt><dd className="num text-right font-semibold">{fmtInt(stats.data.optIn?.declinedTwice || 0)}</dd>
                            <dt className="text-muted">Bildirim gönderilirken geçersiz çıkan (uygulama kaldırılmış)</dt><dd className="num text-right font-semibold">{fmtInt(stats.data.removed || 0)}</dd>
                            <dt className="text-muted">Premium kullanıcı (sistem izni açık)</dt><dd className="num text-right font-semibold">{fmtInt(stats.data.premium || 0)}</dd>
                        </dl>
                    </Card>
                </>
            )}

            <div className="grid gap-3 xl:grid-cols-[3fr_2fr]">
                <Card title="Yeni bildirim" className="pb-4">
                    <div className="space-y-3 px-5 pt-3">
                        <Tabs<Lang> value={lang} onChange={setLang} items={LANGS.map((l) => ({ id: l.id, label: `${l.label}${title[l.id].trim() && body[l.id].trim() ? " ✓" : ""}` }))} />
                        <Field label="Başlık" hint={`${title[lang].length} / 80`}><Input value={title[lang]} maxLength={80} onChange={(e) => setTitle({ ...title, [lang]: e.target.value })} /></Field>
                        <Field label="Metin" hint={`${body[lang].length} / 240`}><Textarea value={body[lang]} maxLength={240} onChange={(e) => setBody({ ...body, [lang]: e.target.value })} /></Field>
                        <Field label="Açılacak ekran" hint='Boşsa uygulama ana ekranda açılır. Örnek: "/(tabs)/history"'><Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="/(tabs)/history" className="font-mono text-[13px]" /></Field>
                        <Field label="Bildirim türü" hint={kind === "marketing" ? "Kampanya, indirim, duyuru. Yalnız uygulamada \"Kampanya ve duyuru bildirimleri\" anahtarını açanlara gider." : "Hesap, abonelik, güvenlik gibi kullanıcının kendi işiyle ilgili bildirim. Bildirim izni olan herkese gider. Tanıtım içeriği bu türle gönderilmez."}>
                            <Select value={kind} onChange={(e) => { setKind(e.target.value as "marketing" | "service"); setCount(null); }}>
                                <option value="marketing">Kampanya ve duyuru</option>
                                <option value="service">Hizmet bildirimi</option>
                            </Select>
                        </Field>
                        <div className="grid grid-cols-3 gap-3">
                            <Field label="Platform"><Select value={platform} onChange={(e) => { setPlatform(e.target.value); setCount(null); }}><option value="all">Hepsi</option><option value="ios">iOS</option><option value="android">Android</option></Select></Field>
                            <Field label="Plan"><Select value={plan} onChange={(e) => { setPlan(e.target.value); setCount(null); }}><option value="all">Hepsi</option><option value="free">Ücretsiz</option><option value="premium">Premium</option></Select></Field>
                            <Field label="Cihaz dili"><Select value={audLang} onChange={(e) => { setAudLang(e.target.value); setCount(null); }}><option value="">Hepsi</option><option value="tr">Türkçe</option><option value="en">İngilizce</option><option value="es">İspanyolca</option></Select></Field>
                        </div>
                        <p className="text-xs text-faint">"Kendime dene" yalnız uygulamada bu yönetici hesabıyla giriş yapılmış cihazlara gönderir. Her cihaza kendi dilindeki metin gider. O dil boşsa İngilizce, o da boşsa dolu olan ilk dil gönderilir. Dolu diller: {filled.map((l) => l.label).join(", ") || "yok"}.</p>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className={`num rounded-control px-3 py-2 text-[13px] font-semibold ${count === 0 ? "bg-error/10 text-error" : "bg-primary-soft text-primary"}`}>
                                {count === null ? "Kitle sayılıyor" : count === 0 ? "Bu kitlede bildirim alacak cihaz yok" : `Bu bildirim ${fmtInt(count)} cihaza ulaşacak`}
                            </span>
                            <Button className="ml-auto" onClick={sendTest} loading={busy === "test"} disabled={filled.length === 0}><TestTube2 size={15} /> Kendime dene</Button>
                            <Button variant="primary" onClick={sendAll} loading={busy === "send"} disabled={filled.length === 0 || count === 0}><Send size={15} /> Gönder</Button>
                        </div>
                    </div>
                </Card>
                <div className="flex flex-col gap-3">
                    <Card title="Önizleme" className="pb-4">
                        <div className="mx-5 mt-3 rounded-card bg-softer p-3">
                            <div className="flex items-start gap-2.5 rounded-control bg-card p-3 shadow-card">
                                <img src="/icon.png" alt="" width={36} height={36} className="shrink-0 rounded-[9px]" />
                                <div className="min-w-0">
                                    <p className="truncate text-[13px] font-semibold">{title[lang] || "Başlık"}</p>
                                    <p className="line-clamp-3 text-[13px] text-muted">{body[lang] || "Bildirim metni burada görünür."}</p>
                                </div>
                            </div>
                        </div>
                    </Card>
                    {stats.data && <ShareChart title="Dile göre cihaz" height={200} data={Object.entries<number>(stats.data.lang).map(([name, value]) => ({ name, value }))} />}
                </div>
            </div>

            <DataTable columns={columns} rows={history.data?.rows || []} rowKey={(r) => r.id} loading={history.loading} error={history.error} retry={history.reload} empty="Henüz bildirim gönderilmedi." pageSize={20} toolbar={<span className="text-xs text-muted">Gönderim geçmişi. Teslim sonucu gönderimden yaklaşık 30 dakika sonra işlenir.</span>} />
        </Page>
    );
}
