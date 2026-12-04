import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { PROVIDER_LABEL, fmtAgo, fmtDate } from "../lib/format";
import { Badge, Input, Select, Tabs, useApi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

type Kind = "all" | "registered" | "anonymous" | "premium" | "test";

export default function UsersPage() {
    const nav = useNavigate();
    const [kind, setKind] = useState<Kind>("registered");
    const [text, setText] = useState("");
    const [q, setQ] = useState("");
    const [sort, setSort] = useState("created");
    const [page, setPage] = useState(0);
    useEffect(() => {
        const t = setTimeout(() => { setQ(text.trim()); setPage(0); }, 350);
        return () => clearTimeout(t);
    }, [text]);
    const { data, error, loading, reload } = useApi("users.list", { kind, q, sort, page, pageSize: 50 });
    const counts = data?.counts;

    const columns: Array<Column<any>> = [
        {
            key: "who", title: "Kullanıcı",
            render: (r) => (
                <div className="min-w-0">
                    <p className="truncate font-semibold">{r.name || r.email || (r.anonymous ? "Misafir" : "Adsız")}</p>
                    <p className="truncate text-xs text-faint">{r.name && r.email ? r.email : r.uid}</p>
                </div>
            ),
        },
        {
            key: "type", title: "Tür",
            render: (r) => r.test ? <Badge tone="warning">Test</Badge> : r.anonymous ? <Badge>Misafir</Badge> : <Badge tone="info">{r.providers.map((p: string) => PROVIDER_LABEL[p] || p).join(", ") || "Kayıtlı"}</Badge>,
        },
        {
            key: "plan", title: "Plan",
            render: (r) => r.rc ? (r.trial ? <Badge tone="warning">Ücretsiz deneme</Badge> : <Badge tone="success">Abone</Badge>) : r.vip ? <Badge tone="primary">Elle premium{r.premiumUntil ? `, ${fmtDate(r.premiumUntil)}` : ""}</Badge> : <span className="text-faint">Ücretsiz</span>,
        },
        { key: "device", title: "Cihaz", wide: true, render: (r) => r.platform ? `${r.platform === "ios" ? "iOS" : "Android"} ${r.appVersion}` : <span className="text-faint">-</span> },
        { key: "created", title: "Kayıt", align: "right", render: (r) => fmtDate(r.createdMs) },
        { key: "active", title: "Son etkinlik", align: "right", render: (r) => fmtAgo(r.lastActiveMs) },
    ];

    return (
        <Page
            fixed
            filters={
                <>
                    <Tabs<Kind>
                        value={kind}
                        onChange={(v) => { setKind(v); setPage(0); }}
                        items={[
                            { id: "registered", label: "Kayıtlı", count: counts?.registered },
                            { id: "anonymous", label: "Misafir", count: counts?.anonymous },
                            { id: "premium", label: "Premium", count: counts?.premium },
                            { id: "all", label: "Tümü", count: counts?.all },
                            { id: "test", label: "Test", count: counts?.test },
                        ]}
                    />
                    <div className="relative min-w-0 flex-1 basis-48">
                        <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
                        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="E-posta, ad ya da kullanıcı kimliği" className="!h-8 !pl-8 text-[13px]" />
                    </div>
                    <Select value={sort} onChange={(e) => { setSort(e.target.value); setPage(0); }} aria-label="Sıralama" className="!h-8 !w-auto shrink-0 text-[13px]">
                        <option value="created">En yeni kayıt</option>
                        <option value="active">Son etkinlik</option>
                    </Select>
                </>
            }
        >
            <DataTable
                columns={columns}
                rows={data?.rows || []}
                rowKey={(r) => r.uid}
                onRowClick={(r) => nav(`/users/${r.uid}`)}
                loading={loading}
                error={error}
                retry={reload}
                empty="Bu süzgece uyan kullanıcı yok."
                server={{ page, total: data?.total || 0, pageSize: 50, onPage: setPage }}
            />
        </Page>
    );
}
