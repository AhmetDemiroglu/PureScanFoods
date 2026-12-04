import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Crown, Gift, LockOpen } from "lucide-react";
import { api } from "../lib/firebase";
import { PROVIDER_LABEL, fmtAgo, fmtDate, fmtDateTime, fmtInt, fmtTry, fmtUsd } from "../lib/format";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, Select, Spinner, Stat, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";

const LEDGER_LABEL: Record<string, string> = { scan_credits: "Tarama hakkı", image_credits: "Görsel hakkı", boost_week: "Haftalık destek", store_offer: "Mağaza teklifi", coupon: "Kupon", none: "Boş" };
const SOURCE_LABEL: Record<string, string> = { campaign: "Kampanya", wheel: "Çark", admin: "Yönetici" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-[13px] last:border-0">
            <span className="shrink-0 text-muted">{label}</span>
            <span className="min-w-0 text-right break-words">{children}</span>
        </div>
    );
}

export default function UserDetail() {
    const { uid = "" } = useParams();
    const { data, error, loading, reload } = useApi("users.get", { uid });
    const { busy, run } = useAction();
    const { confirm } = useUi();
    const [premiumOpen, setPremiumOpen] = useState(false);
    const [creditOpen, setCreditOpen] = useState(false);
    const [days, setDays] = useState("30");
    const [note, setNote] = useState("");
    const [scan, setScan] = useState("5");
    const [image, setImage] = useState("0");

    if (error) return <ErrorBox error={error} retry={reload} />;
    if (!data) return <Spinner />;
    const a = data.auth;
    const p = data.profile || {};
    const vip = p.subscriptionStatus === "premium";
    const rc = p.rc?.entitled === true;
    const name = a?.name || p.displayName || a?.email || (a?.anonymous ? "Misafir kullanıcı" : "Adsız kullanıcı");

    const act = async (id: string, fn: () => Promise<unknown>, ok: string) => {
        const res = await run(id, fn, ok);
        if (res) void reload();
        return res;
    };
    const grant = async () => {
        const res = await act("premium", () => api("users.setPremium", { uid, days: days === "0" ? null : Number(days), note }), "Premium verildi.");
        if (res) setPremiumOpen(false);
    };
    const revoke = async () => {
        if (!(await confirm({ title: "Premium geri alınsın mı?", body: "Elle verilen premium kaldırılır. Mağaza aboneliği varsa o etkilenmez.", confirm: "Geri al", danger: true }))) return;
        await act("revoke", () => api("users.revokePremium", { uid }), "Premium geri alındı.");
    };
    const addCredits = async () => {
        const res = await act("credits", () => api("users.addCredits", { uid, scan: Number(scan) || 0, image: Number(image) || 0 }), "Haklar güncellendi.");
        if (res) setCreditOpen(false);
    };
    const unlock = async (kind: string, title: string, code?: string) => {
        if (!(await confirm({ title, body: "Kilit kaydı silinir, kullanıcı bu işlemi yeniden yapabilir. İşlem kayda geçer.", confirm: "Kilidi aç", danger: true }))) return;
        await act(`unlock:${kind}:${code || ""}`, () => api("users.unlock", { uid, kind, code }), "Kilit açıldı.");
    };

    return (
        <Page>
            <div className="flex flex-wrap items-center gap-2">
                <Link to="/users" className="inline-flex h-8 items-center gap-1 rounded-control px-2 text-[13px] font-semibold text-muted hover:bg-soft hover:text-text"><ArrowLeft size={15} /> Kullanıcılar</Link>
                <h2 className="min-w-0 flex-1 truncate font-display text-xl">{name}</h2>
                {rc && (String(p.rc?.periodType || "").toUpperCase() === "TRIAL" ? <Badge tone="warning">Ücretsiz deneme</Badge> : <Badge tone="success">Abone</Badge>)}
                {vip && <Badge tone="primary">Elle premium{data.grant?.until ? `, ${fmtDate(data.grant.until)} tarihine kadar` : ", süresiz"}</Badge>}
                {!rc && !vip && <Badge>Ücretsiz</Badge>}
                <Button size="sm" onClick={() => setCreditOpen(true)}><Gift size={15} /> Hak ekle</Button>
                {vip ? <Button size="sm" variant="danger" onClick={revoke} loading={busy === "revoke"}>Premium'u geri al</Button> : <Button size="sm" variant="primary" onClick={() => setPremiumOpen(true)}><Crown size={15} /> Premium ver</Button>}
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Stat label="Toplam tarama" value={fmtInt(data.scanCount)} sub={`Bu hafta ${fmtInt(data.weekly?.scanCount || 0)}`} />
                <Stat label="Bekleyen haklar" value={fmtInt(p.bonusScanCredits || 0)} sub={`Görsel ${fmtInt(p.bonusImageCredits || 0)}`} />
                <Stat label="Yapay zeka maliyeti" value={fmtUsd(data.ai.costUsd)} sub={`${fmtInt(data.ai.calls)} çağrı${data.ai.usdTry ? `, ${fmtTry(data.ai.costUsd * data.ai.usdTry)}` : ""}`} />
                <Stat label="Son etkinlik" value={<span className="text-xl">{fmtAgo(a?.lastActiveMs)}</span>} sub={`Kayıt ${fmtDate(a?.createdMs)}`} />
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
                <Card title="Hesap" className="pb-2">
                    <div className="px-5 pt-2">
                        <Row label="Kullanıcı kimliği"><span className="font-mono text-xs">{uid}</span></Row>
                        <Row label="E-posta">{a?.email || p.email || "-"}</Row>
                        {data.test && <Row label="Sayım">Test hesabı (sayılara girmez)</Row>}
                        <Row label="Giriş yöntemi">{a ? (a.anonymous ? "Misafir" : a.providers.map((x: string) => PROVIDER_LABEL[x] || x).join(", ")) : "Hesap silinmiş"}</Row>
                        <Row label="Kayıt">{fmtDateTime(a?.createdMs)}</Row>
                        <Row label="Son giriş">{fmtDateTime(a?.lastSignInMs)}</Row>
                        <Row label="Platform ve sürüm">{p.platform ? `${p.platform === "ios" ? "iOS" : "Android"} ${p.appVersion || ""}` : "Bilinmiyor (4.4.0 öncesi)"}</Row>
                        <Row label="Dil ve bölge">{[p.lang, p.region].filter(Boolean).join(", ") || "-"}</Row>
                        <Row label="Aile üyesi">{fmtInt(data.familyCount)}</Row>
                        <Row label="Beslenme tercihi">{(p.dietaryPreferences || []).join(", ") || "-"}</Row>
                        <Row label="Alerjenler">{(p.allergens || []).join(", ") || "-"}</Row>
                        {Array.isArray(p.linkedFrom) && p.linkedFrom.length > 0 && <Row label="Önceki misafir hesabı">{p.linkedFrom.map((x: string) => <Link key={x} to={`/users/${x}`} className="block font-mono text-xs text-primary">{x}</Link>)}</Row>}
                        {data.grant?.note && <Row label="Premium notu">{data.grant.note}</Row>}
                    </div>
                </Card>

                <Card title="Abonelik ve kilitler" className="pb-2">
                    <div className="px-5 pt-2">
                        <Row label="Mağaza aboneliği">{p.rc ? `${p.rc.entitled ? "Etkin" : "Bitmiş"}, ${p.rc.productId || "-"} (${p.rc.store || "-"})` : "Kayıt yok"}</Row>
                        {p.rc?.expiresAt && <Row label="Abonelik bitişi">{fmtDateTime(p.rc.expiresAt)}{p.rc.willRenew === false ? ", yenilenmeyecek" : ""}</Row>}
                        <Row label="Günlük kod denemesi">
                            {data.locks.attempts ? <span className="inline-flex items-center gap-2">{data.locks.attempts.day}: {data.locks.attempts.count} <Button size="sm" variant="ghost" onClick={() => unlock("attempts", "Kod deneme sayacı sıfırlansın mı?")}><LockOpen size={14} /> Sıfırla</Button></span> : "Yok"}
                        </Row>
                        <Row label="Mağaza ödülü kilidi">
                            {data.locks.storeClaim ? <span className="inline-flex items-center gap-2">{data.locks.storeClaim.campaignId} <Button size="sm" variant="ghost" onClick={() => unlock("store_claim", "Ömür boyu mağaza ödülü kilidi açılsın mı?")}><LockOpen size={14} /> Aç</Button></span> : "Yok"}
                        </Row>
                        <Row label="Bu haftaki çark">
                            {data.locks.wheelThisWeek ? <span className="inline-flex items-center gap-2">{data.locks.wheelThisWeek.rewardId} <Button size="sm" variant="ghost" onClick={() => unlock("wheel", "Bu haftaki çark hakkı geri verilsin mi?")}><LockOpen size={14} /> Geri ver</Button></span> : "Çevirmedi"}
                        </Row>
                        {data.locks.redemptions.map((r: any) => (
                            <Row key={r.campaign} label={`Kampanya ${r.campaign}`}>
                                <span className="inline-flex items-center gap-2">{r.status === "granted" ? "Kullanıldı" : "Yarıda kaldı"}, {fmtDate(r.reservedAt)} <Button size="sm" variant="ghost" onClick={() => unlock("campaign", `${r.campaign} kullanımı iade edilsin mi?`, r.campaign)}><LockOpen size={14} /> İade et</Button></span>
                            </Row>
                        ))}
                    </div>
                </Card>

                <Card title={`Son taramalar (${fmtInt(data.scanCount)})`} className="pb-2">
                    {data.scans.length === 0 ? <Empty>Tarama yok.</Empty> : (
                        <ul className="max-h-80 overflow-y-auto px-5 pt-2">
                            {data.scans.map((s: any) => (
                                <li key={s.id} className="flex items-center gap-3 border-b border-line py-2 text-[13px] last:border-0">
                                    {s.imageUrl ? <img src={s.imageUrl} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-chip object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-chip bg-soft" />}
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate font-semibold">{s.productName || "Adsız ürün"}</p>
                                        <p className="truncate text-xs text-faint">{s.brand || "-"}</p>
                                    </div>
                                    <span className="num shrink-0 font-semibold">{s.score ?? "-"}</span>
                                    <span className="num w-24 shrink-0 text-right text-xs text-faint">{fmtDate(s.createdAt)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>

                <Card title="Ödüller ve kurulumlar" className="pb-2">
                    {data.ledger.length === 0 && data.installs.length === 0 ? <Empty>Kayıt yok.</Empty> : (
                        <ul className="max-h-80 overflow-y-auto px-5 pt-2 text-[13px]">
                            {data.installs.map((i: any) => (
                                <li key={i.id} className="flex items-center justify-between gap-3 border-b border-line py-2">
                                    <span className="min-w-0 truncate">{i.platform === "ios" ? "iOS" : "Android"} {i.osVersion}, sürüm {i.appVersion} ({i.build}){i.model ? `, ${i.model}` : ""}</span>
                                    <span className="flex shrink-0 items-center gap-2">{i.pushToken ? <Badge tone="success">Bildirim açık</Badge> : <Badge>Bildirim yok</Badge>}<span className="text-xs text-faint">{fmtAgo(i.lastSeenAt)}</span></span>
                                </li>
                            ))}
                            {data.ledger.map((l: any) => (
                                <li key={l.id} className="flex items-center justify-between gap-3 border-b border-line py-2 last:border-0">
                                    <span className="min-w-0 truncate">{SOURCE_LABEL[l.source] || l.source}: {LEDGER_LABEL[l.type] || l.type}{l.credits ? ` +${l.credits}` : ""}{l.campaignId ? ` (${l.campaignId})` : ""}</span>
                                    <span className="shrink-0 text-xs text-faint">{fmtDateTime(l.createdAt)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>
            </div>
            {loading && <p className="text-center text-xs text-faint">Güncelleniyor</p>}

            <Modal open={premiumOpen} onClose={() => setPremiumOpen(false)} title="Premium ver" footer={<><Button variant="ghost" onClick={() => setPremiumOpen(false)}>Vazgeç</Button><Button variant="primary" onClick={grant} loading={busy === "premium"}>Premium ver</Button></>}>
                <div className="flex flex-col gap-3">
                    <Field label="Süre" hint="Süre dolunca kullanıcı kendiliğinden ücretsiz plana döner.">
                        <Select value={days} onChange={(e) => setDays(e.target.value)}>
                            <option value="7">7 gün</option>
                            <option value="30">30 gün</option>
                            <option value="90">90 gün</option>
                            <option value="365">1 yıl</option>
                            <option value="0">Süresiz</option>
                        </Select>
                    </Field>
                    <Field label="Not" hint="Yalnız panelde görünür."><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Neden verildi" maxLength={300} /></Field>
                </div>
            </Modal>

            <Modal open={creditOpen} onClose={() => setCreditOpen(false)} title="Hak ekle" footer={<><Button variant="ghost" onClick={() => setCreditOpen(false)}>Vazgeç</Button><Button variant="primary" onClick={addCredits} loading={busy === "credits"}>Kaydet</Button></>}>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Tarama hakkı" hint="Eksi değer azaltır."><Input type="number" value={scan} onChange={(e) => setScan(e.target.value)} /></Field>
                    <Field label="Görsel hakkı"><Input type="number" value={image} onChange={(e) => setImage(e.target.value)} /></Field>
                </div>
            </Modal>
        </Page>
    );
}
