import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/firebase";
import { fmtAgo, fmtDateTime, fmtInt } from "../lib/format";
import { Badge, Button, Modal, Select, Spinner, Tabs, Textarea, Toggle, useAction, useApi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const KIND: Record<string, string> = { js: "Uygulama hatası", fatal: "Çökme", scan: "Başarısız tarama", scan_empty: "Sonuçsuz tarama", ai: "Yapay zeka", network: "Ağ", purchase: "Satın alma", push: "Bildirim", job: "Zamanlanmış iş" };
const REASON: Record<string, string> = { type: "Ürün türü yanlış", ingredients: "İçerik yanlış", score: "Puan yanlış", other: "Diğer" };

type Tab = "errors" | "groups" | "feedback";

export default function Issues() {
    const [tab, setTab] = useState<Tab>("errors");
    const [source, setSource] = useState("all");
    const [openOnly, setOpenOnly] = useState(true);
    const errors = useApi(tab !== "feedback" ? "errors.list" : null, { limit: 500 });
    const feedback = useApi(tab === "feedback" ? "feedback.list" : null, { limit: 300 });
    const [detail, setDetail] = useState<any | null>(null);
    const [fb, setFb] = useState<any | null>(null);
    const [note, setNote] = useState("");
    const { busy, run } = useAction();

    const errorRows = useMemo(() => ((errors.data?.rows || []) as any[]).filter((r) => source === "all" || r.source === source), [errors.data, source]);
    const groups = useMemo(() => {
        const map = new Map<string, any>();
        for (const r of errorRows) {
            const g = map.get(r.fingerprint) || { fingerprint: r.fingerprint, kind: r.kind, source: r.source, message: r.message, count: 0, users: new Set<string>(), last: 0, versions: new Set<string>() };
            g.count++;
            if (r.uid) g.users.add(r.uid);
            if (r.appVersion) g.versions.add(r.appVersion);
            g.last = Math.max(g.last, Number(r.createdAt || 0));
            map.set(r.fingerprint, g);
        }
        return [...map.values()].sort((a, b) => b.count - a.count);
    }, [errorRows]);
    const feedbackRows = useMemo(() => ((feedback.data?.rows || []) as any[]).filter((r) => !openOnly || r.adminStatus !== "resolved"), [feedback.data, openOnly]);

    const openFeedback = async (row: any) => {
        setFb(row);
        setNote(row.adminNote || "");
        const full = await run("fb", () => api("feedback.get", { id: row.id }));
        if (full) setFb(full);
    };
    const resolve = async (status: "resolved" | "open") => {
        const res = await run("resolve", () => api("feedback.update", { id: fb.id, adminStatus: status, adminNote: note }), status === "resolved" ? "Çözüldü olarak işaretlendi." : "Yeniden açıldı.");
        if (res) { setFb(null); void feedback.reload(); }
    };

    const errorCols: Array<Column<any>> = [
        { key: "at", title: "Zaman", width: "150px", render: (r) => fmtDateTime(r.createdAt) },
        { key: "kind", title: "Tür", render: (r) => <Badge tone={r.fatal || r.kind === "fatal" ? "error" : r.source === "server" ? "warning" : "neutral"}>{KIND[r.kind] || r.kind}</Badge> },
        { key: "msg", title: "İleti", render: (r) => <span className="line-clamp-2 break-all">{r.message}</span> },
        { key: "where", title: "Ekran", wide: true, render: (r) => r.screen || "-" },
        { key: "ver", title: "Sürüm", wide: true, render: (r) => (r.platform ? `${r.platform === "ios" ? "iOS" : "Android"} ${r.appVersion || ""}` : r.source === "server" ? "Sunucu" : "-") },
    ];
    const groupCols: Array<Column<any>> = [
        { key: "msg", title: "Hata", render: (r) => <span className="line-clamp-2 break-all">{r.message}</span> },
        { key: "kind", title: "Tür", render: (r) => KIND[r.kind] || r.kind },
        { key: "count", title: "Adet", align: "right", sort: (r) => r.count, render: (r) => <b>{fmtInt(r.count)}</b> },
        { key: "users", title: "Kullanıcı", align: "right", sort: (r) => r.users.size, render: (r) => fmtInt(r.users.size) },
        { key: "ver", title: "Sürümler", wide: true, render: (r) => [...r.versions].join(", ") || "-" },
        { key: "last", title: "Son görülme", align: "right", sort: (r) => r.last, render: (r) => fmtAgo(r.last) },
    ];
    const fbCols: Array<Column<any>> = [
        { key: "at", title: "Zaman", width: "150px", render: (r) => fmtDateTime(r.createdAt) },
        { key: "product", title: "Ürün", render: (r) => <span className="font-semibold">{r.productName || "-"}</span> },
        { key: "reason", title: "Konu", render: (r) => REASON[r.reason] || "Belirtilmemiş" },
        { key: "note", title: "Not", wide: true, render: (r) => <span className="line-clamp-2">{r.note || "-"}</span> },
        { key: "who", title: "Gönderen", wide: true, render: (r) => r.email || "Misafir" },
        { key: "st", title: "Durum", render: (r) => (r.adminStatus === "resolved" ? <Badge tone="success">Çözüldü</Badge> : <Badge tone="warning">Açık</Badge>) },
    ];

    return (
        <Page
            fixed
            filters={
                <>
                    <Tabs<Tab> value={tab} onChange={setTab} items={[{ id: "errors", label: "Hatalar", count: errors.data ? errorRows.length : undefined }, { id: "groups", label: "Gruplanmış", count: errors.data ? groups.length : undefined }, { id: "feedback", label: "Geri bildirim", count: feedback.data ? feedbackRows.length : undefined }]} />
                    {tab !== "feedback" ? (
                        <Select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Kaynak" className="!h-8 !w-auto shrink-0 text-[13px]">
                            <option value="all">Bütün kaynaklar</option>
                            <option value="client">Uygulama</option>
                            <option value="server">Sunucu</option>
                        </Select>
                    ) : <Toggle checked={openOnly} onChange={setOpenOnly} label="Yalnız açık olanlar" />}
                </>
            }
        >
            {tab === "errors" && <DataTable columns={errorCols} rows={errorRows} rowKey={(r) => r.id} onRowClick={setDetail} loading={errors.loading} error={errors.error} retry={errors.reload} empty="Kayıtlı hata yok. Uygulama hataları 4.4.0 sürümüyle gelmeye başlar." />}
            {tab === "groups" && <DataTable columns={groupCols} rows={groups} rowKey={(r) => r.fingerprint} loading={errors.loading} error={errors.error} retry={errors.reload} empty="Kayıtlı hata yok." toolbar={<span className="text-xs text-muted">Son 500 kayıt, aynı ileti tek satırda</span>} />}
            {tab === "feedback" && <DataTable columns={fbCols} rows={feedbackRows} rowKey={(r) => r.id} onRowClick={openFeedback} loading={feedback.loading} error={feedback.error} retry={feedback.reload} empty="Geri bildirim yok." />}

            <Modal open={!!detail} onClose={() => setDetail(null)} wide title="Hata ayrıntısı">
                {detail && (
                    <div className="space-y-3 text-[13px]">
                        <p className="font-semibold break-all">{detail.message}</p>
                        <p className="text-muted">{fmtDateTime(detail.createdAt)}, {KIND[detail.kind] || detail.kind}{detail.screen ? `, ${detail.screen}` : ""}{detail.appVersion ? `, sürüm ${detail.appVersion} (${detail.build || "-"})` : ""}</p>
                        {detail.uid && <p>Kullanıcı: <Link to={`/users/${detail.uid}`} className="font-mono text-xs text-primary">{detail.uid}</Link></p>}
                        {detail.stack && <pre className="max-h-72 overflow-auto rounded-control bg-softer p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{detail.stack}</pre>}
                        {detail.extra && <pre className="max-h-40 overflow-auto rounded-control bg-softer p-3 font-mono text-[11px] whitespace-pre-wrap">{detail.extra}</pre>}
                    </div>
                )}
            </Modal>

            <Modal open={!!fb} onClose={() => setFb(null)} wide title={fb?.productName || "Geri bildirim"} footer={fb && (fb.adminStatus === "resolved" ? <Button onClick={() => resolve("open")} loading={busy === "resolve"}>Yeniden aç</Button> : <Button variant="primary" onClick={() => resolve("resolved")} loading={busy === "resolve"}>Çözüldü olarak işaretle</Button>)}>
                {fb && (
                    <div className="space-y-3 text-[13px]">
                        <p className="text-muted">{fmtDateTime(fb.createdAt)}, {REASON[fb.reason] || "Konu belirtilmemiş"}, {fb.platform === "ios" ? "iOS" : fb.platform === "android" ? "Android" : "-"} {fb.appVersion}</p>
                        <p>Gönderen: {fb.uid ? <Link to={`/users/${fb.uid}`} className="text-primary">{fb.email || fb.uid}</Link> : "-"}</p>
                        {fb.note && <p className="rounded-control bg-softer p-3 whitespace-pre-wrap">{fb.note}</p>}
                        {fb.imageUrl && <img src={fb.imageUrl} alt="" className="max-h-72 rounded-control object-contain" />}
                        {busy === "fb" ? <Spinner /> : fb.payloadJson && (
                            <details>
                                <summary className="cursor-pointer text-xs font-semibold text-muted">Tarama verisi</summary>
                                <pre className="mt-2 max-h-72 overflow-auto rounded-control bg-softer p-3 font-mono text-[11px] whitespace-pre-wrap">{(() => { try { return JSON.stringify(JSON.parse(fb.payloadJson), null, 2); } catch { return fb.payloadJson; } })()}</pre>
                            </details>
                        )}
                        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Yönetici notu (yalnız panelde görünür)" maxLength={1000} />
                    </div>
                )}
            </Modal>
        </Page>
    );
}
