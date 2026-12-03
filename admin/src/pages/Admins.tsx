import { useState } from "react";
import { UserPlus } from "lucide-react";
import { api, auth } from "../lib/firebase";
import { fmtDateTime } from "../lib/format";
import { Badge, Button, Card, ErrorBox, Input, Notice, Spinner, useAction, useApi, useUi } from "../ui/kit";
import { Page } from "../ui/shell";
import { DataTable, type Column } from "../ui/table";

const ACTION: Record<string, string> = {
    "users.setPremium": "Premium verildi", "users.revokePremium": "Premium geri alındı", "users.addCredits": "Hak eklendi", "users.unlock": "Kilit açıldı",
    "campaigns.create": "Kampanya oluşturuldu", "campaigns.update": "Kampanya güncellendi", "campaigns.setActive": "Kampanya durumu değişti", "campaigns.delete": "Kampanya silindi",
    "wheel.save": "Çark havuzu kaydedildi", "config.save": "Ayar kaydedildi", "feedback.update": "Geri bildirim işaretlendi", "push.send": "Bildirim gönderildi",
    "admins.add": "Yönetici eklendi", "admins.invite": "Yönetici davet edildi", "admins.remove": "Yönetici çıkarıldı", "admins.cancel_invite": "Davet iptal edildi", "admins.accept_invite": "Davet kabul edildi",
    "stats.rebuild": "Özetler yeniden hesaplandı",
};

export default function Admins() {
    const { data, error, reload } = useApi("admins.list");
    const log = useApi("audit.list", { limit: 300 });
    const { busy, run } = useAction();
    const { confirm } = useUi();
    const [email, setEmail] = useState("");
    const me = auth.currentUser?.uid;

    const add = async () => {
        const res = await run("add", () => api<{ pending: boolean }>("admins.add", { email }));
        if (!res) return;
        setEmail("");
        void reload(); void log.reload();
        await confirm({ title: res.pending ? "Davet kaydedildi" : "Yönetici eklendi", body: res.pending ? "Bu e-postayla henüz hesap yok. Kişi panele bu Google hesabıyla ilk girişinde yönetici olur." : "Kişi panele giriş yapınca yönetici olarak açılır.", confirm: "Tamam" });
    };
    const remove = async (row: { uid?: string; email?: string }) => {
        const self = row.uid === me;
        if (!(await confirm({ title: self ? "Kendi yetkinizi kaldırıyorsunuz" : "Yönetici çıkarılsın mı?", body: self ? "Onaylarsanız panele erişiminiz hemen kapanır. Geri almak için başka bir yöneticinin sizi eklemesi gerekir." : `${row.email || row.uid} panele erişemez hale gelir.`, confirm: "Çıkar", danger: true }))) return;
        const res = await run(`rm:${row.uid || row.email}`, () => api("admins.remove", row.uid ? { uid: row.uid } : { email: row.email }), "Yönetici çıkarıldı.");
        if (res) { if (self) location.reload(); else { void reload(); void log.reload(); } }
    };

    const columns: Array<Column<any>> = [
        { key: "at", title: "Zaman", width: "150px", render: (r) => fmtDateTime(r.createdAt) },
        { key: "who", title: "Yönetici", render: (r) => r.email || r.uid },
        { key: "action", title: "İşlem", render: (r) => <span className="font-semibold">{ACTION[r.action] || r.action}</span> },
        { key: "target", title: "Hedef", wide: true, render: (r) => <span className="font-mono text-xs break-all">{r.target}</span> },
        { key: "detail", title: "Ayrıntı", wide: true, render: (r) => <span className="line-clamp-2 font-mono text-[11px] break-all text-muted">{r.detailJson}</span> },
    ];

    return (
        <Page fixed>
            <Card title="Yöneticiler" className="shrink-0 pb-4">
                {error ? <ErrorBox error={error} retry={reload} /> : !data ? <Spinner /> : (
                    <div className="space-y-3 px-5 pt-3">
                        <ul className="divide-y divide-line text-[13px]">
                            {data.admins.map((a: any) => (
                                <li key={a.uid} className="flex items-center gap-3 py-2">
                                    <span className="min-w-0 flex-1 truncate font-semibold">{a.email || a.uid}</span>
                                    {a.uid === me && <Badge tone="primary">Siz</Badge>}
                                    <span className="hidden text-xs text-faint sm:inline">{fmtDateTime(a.addedAt)}</span>
                                    <Button size="sm" variant="ghost" loading={busy === `rm:${a.uid}`} disabled={data.admins.length <= 1} onClick={() => remove({ uid: a.uid, email: a.email })}>Çıkar</Button>
                                </li>
                            ))}
                            {data.invites.map((i: any) => (
                                <li key={i.email} className="flex items-center gap-3 py-2">
                                    <span className="min-w-0 flex-1 truncate">{i.email}</span>
                                    <Badge tone="warning">İlk girişi bekliyor</Badge>
                                    <Button size="sm" variant="ghost" loading={busy === `rm:${i.email}`} onClick={() => remove({ email: i.email })}>İptal et</Button>
                                </li>
                            ))}
                        </ul>
                        <div className="flex flex-wrap gap-2">
                            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Yeni yöneticinin Google e-postası" className="min-w-0 flex-1 basis-60" />
                            <Button variant="primary" onClick={add} loading={busy === "add"} disabled={!email.includes("@")}><UserPlus size={15} /> Yönetici ekle</Button>
                        </div>
                        {data.admins.length <= 1 && <Notice>Tek yönetici sizsiniz. Yetkiyi devretmek için önce yeni yöneticiyi ekleyin, sonra kendinizi çıkarın.</Notice>}
                    </div>
                )}
            </Card>
            <DataTable columns={columns} rows={log.data?.rows || []} rowKey={(r) => r.id} loading={log.loading} error={log.error} retry={log.reload} empty="Henüz işlem kaydı yok." toolbar={<span className="text-xs text-muted">İşlem kaydı: panelden yapılan her değişiklik</span>} />
        </Page>
    );
}
