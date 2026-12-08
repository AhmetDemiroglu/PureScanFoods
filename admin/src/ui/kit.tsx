import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";
import { ApiError, api } from "../lib/firebase";

/* ───── Düğme ───── */
type Variant = "primary" | "soft" | "ghost" | "danger";
const VARIANT: Record<Variant, string> = {
    primary: "bg-primary text-white hover:bg-primary-deep",
    soft: "bg-soft text-text hover:bg-line",
    ghost: "bg-transparent text-muted hover:bg-soft hover:text-text",
    danger: "bg-error/10 text-error hover:bg-error/20",
};
export function Button({ variant = "soft", size = "md", loading, className = "", children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; loading?: boolean }) {
    return (
        <button
            {...rest}
            disabled={rest.disabled || loading}
            className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-control font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${size === "sm" ? "h-8 px-3 text-[13px]" : "h-10 px-4 text-sm"} ${VARIANT[variant]} ${className}`}
        >
            {loading && <Loader2 size={15} className="animate-spin" />}
            {children}
        </button>
    );
}

/* ───── Form alanları ───── */
const FIELD = "h-10 w-full rounded-control border border-line bg-card px-3 text-sm text-text outline-none placeholder:text-faint focus:border-primary disabled:opacity-60";
export function Input({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...rest} className={`${FIELD} ${className}`} />;
}
export function Textarea({ className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea {...rest} className={`${FIELD} h-auto min-h-20 py-2 ${className}`} />;
}
export function Select({ className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
    return (
        <select {...rest} className={`${FIELD} pr-8 ${className}`}>
            {children}
        </select>
    );
}
export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
    return (
        <label className={`flex min-w-0 flex-col gap-1 ${className}`}>
            <span className="text-xs font-semibold text-muted">{label}</span>
            {children}
            {hint && <span className="text-xs text-faint">{hint}</span>}
        </label>
    );
}
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
    return (
        <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm text-text disabled:opacity-50">
            <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${checked ? "bg-primary" : "bg-line"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
            </span>
            {label}
        </button>
    );
}

/* ───── Kart, rozet, durum ───── */
export function Card({ children, className = "", title, action }: { children: ReactNode; className?: string; title?: string; action?: ReactNode }) {
    return (
        <section className={`rounded-card border border-line bg-card shadow-card ${className}`}>
            {(title || action) && (
                <header className="flex items-center justify-between gap-3 px-5 pt-4">
                    <h2 className="text-sm font-semibold text-text">{title}</h2>
                    {action}
                </header>
            )}
            {children}
        </section>
    );
}

type Tone = "neutral" | "success" | "error" | "warning" | "primary" | "info";
const TONE: Record<Tone, string> = {
    neutral: "bg-soft text-muted",
    success: "bg-success/12 text-success",
    error: "bg-error/12 text-error",
    warning: "bg-warning/15 text-warning",
    primary: "bg-primary-soft text-primary",
    info: "bg-info/12 text-info",
};
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
    return <span className={`inline-flex h-6 items-center rounded-chip px-2 text-xs font-semibold whitespace-nowrap ${TONE[tone]}`}>{children}</span>;
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
    return (
        <Card className="min-w-0 px-5 py-4">
            <p className="truncate text-xs font-semibold text-muted">{label}</p>
            <p className={`num mt-1 truncate font-display text-[28px] leading-tight ${tone === "error" ? "text-error" : tone === "success" ? "text-success" : tone === "primary" ? "text-primary" : "text-text"}`}>{value}</p>
            {sub && <p className="mt-0.5 truncate text-xs text-faint">{sub}</p>}
        </Card>
    );
}

export function Spinner({ label = "Yükleniyor" }: { label?: string }) {
    return (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Loader2 size={18} className="animate-spin" /> {label}
        </div>
    );
}
export function Empty({ children }: { children: ReactNode }) {
    return <div className="px-5 py-10 text-center text-sm text-muted">{children}</div>;
}
export function Notice({ tone = "info", children }: { tone?: "info" | "warning" | "error"; children: ReactNode }) {
    const Icon = tone === "info" ? Info : AlertTriangle;
    return (
        <div className={`flex items-start gap-2 rounded-control px-3 py-2.5 text-[13px] ${tone === "info" ? "bg-info/10 text-text" : tone === "warning" ? "bg-warning/12 text-text" : "bg-error/10 text-error"}`}>
            <Icon size={16} className={`mt-0.5 shrink-0 ${tone === "info" ? "text-info" : tone === "warning" ? "text-warning" : "text-error"}`} />
            <div className="min-w-0">{children}</div>
        </div>
    );
}
/* ───── Açıklama simgesi ─────
 * Sabit açıklama metni sayfada satır kaplamaz: simgenin üstüne gelince, odaklanınca ya da dokununca açılır.
 * Notice yalnız duruma bağlı uyarılar içindir (veri eksik, işlem gerekli). Her zaman doğru olan açıklama buraya girer. */
export function InfoTip({ label = "Açıklama", children }: { label?: string; children: ReactNode }) {
    const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
    const btn = useRef<HTMLButtonElement>(null);
    const pop = useRef<HTMLDivElement>(null);
    const pinned = useRef(false);
    const place = useCallback(() => {
        const r = btn.current?.getBoundingClientRect();
        if (!r) return;
        const width = Math.min(360, window.innerWidth - 32);
        const left = Math.min(Math.max(16, r.right - width), window.innerWidth - width - 16);
        setPos({ top: r.bottom + 8, left, width });
    }, []);
    const close = useCallback(() => {
        pinned.current = false;
        setPos(null);
    }, []);
    const open = pos !== null;
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node;
            if (!btn.current?.contains(t) && !pop.current?.contains(t)) close();
        };
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
        window.addEventListener("pointerdown", onDown);
        window.addEventListener("keydown", onKey);
        window.addEventListener("resize", place);
        window.addEventListener("scroll", place, true);
        return () => {
            window.removeEventListener("pointerdown", onDown);
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("resize", place);
            window.removeEventListener("scroll", place, true);
        };
    }, [open, close, place]);
    return (
        <>
            <button
                ref={btn}
                type="button"
                aria-label={label}
                aria-expanded={open}
                onMouseEnter={place}
                onMouseLeave={() => !pinned.current && setPos(null)}
                onFocus={place}
                onBlur={() => !pinned.current && setPos(null)}
                onClick={() => {
                    if (pinned.current) return close();
                    pinned.current = true;
                    place();
                }}
                className={`grid size-8 shrink-0 place-items-center rounded-chip transition-colors ${open ? "bg-soft text-text" : "text-muted hover:bg-soft hover:text-text"}`}
            >
                <Info size={16} />
            </button>
            {pos && (
                <div ref={pop} role="tooltip" style={{ top: pos.top, left: pos.left, width: pos.width }} className="fixed z-[55] rounded-control border border-line bg-card p-3 text-[13px] leading-5 text-text shadow-pop">
                    {children}
                </div>
            )}
        </>
    );
}
export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
    return (
        <div className="flex flex-col items-center gap-3 px-5 py-10 text-center">
            <p className="text-sm text-error">{error}</p>
            {retry && <Button size="sm" onClick={retry}>Yeniden dene</Button>}
        </div>
    );
}

/* ───── Sekmeler ve çipler ───── */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ id: T; label: string; count?: number }> }) {
    return (
        <div className="inline-flex max-w-full gap-1 overflow-x-auto rounded-control bg-soft p-1">
            {items.map((it) => (
                <button key={it.id} onClick={() => onChange(it.id)} className={`h-8 shrink-0 rounded-chip px-3 text-[13px] font-semibold whitespace-nowrap transition-colors ${value === it.id ? "bg-card text-text shadow-card" : "text-muted hover:text-text"}`}>
                    {it.label}
                    {typeof it.count === "number" && <span className="num ml-1.5 text-faint">{it.count}</span>}
                </button>
            ))}
        </div>
    );
}

/* ───── Pencere ───── */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[92dvh] w-full flex-col rounded-t-sheet bg-card shadow-pop sm:rounded-sheet ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
                <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
                    <h2 className="truncate text-base font-semibold">{title}</h2>
                    <button onClick={onClose} aria-label="Kapat" className="rounded-chip p-1.5 text-muted hover:bg-soft hover:text-text">
                        <X size={18} />
                    </button>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
                {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
            </div>
        </div>
    );
}

/* ───── Bildirim ve onay ───── */
interface Toast { id: number; tone: "success" | "error"; text: string }
interface ConfirmOpts { title: string; body: ReactNode; confirm?: string; danger?: boolean }
interface UiCtx { toast: (tone: Toast["tone"], text: string) => void; confirm: (o: ConfirmOpts) => Promise<boolean> }
const Ctx = createContext<UiCtx>({ toast: () => undefined, confirm: async () => false });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const [ask, setAsk] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
    const seq = useRef(0);
    const toast = useCallback((tone: Toast["tone"], text: string) => {
        const id = ++seq.current;
        setToasts((t) => [...t, { id, tone, text }]);
        setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 7000 : 3500);
    }, []);
    const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setAsk({ ...o, resolve })), []);
    const close = (v: boolean) => {
        ask?.resolve(v);
        setAsk(null);
    };
    return (
        <Ctx.Provider value={{ toast, confirm }}>
            {children}
            <Modal
                open={!!ask}
                onClose={() => close(false)}
                title={ask?.title || ""}
                footer={
                    <>
                        <Button variant="ghost" onClick={() => close(false)}>Vazgeç</Button>
                        <Button variant={ask?.danger ? "danger" : "primary"} onClick={() => close(true)}>{ask?.confirm || "Onayla"}</Button>
                    </>
                }
            >
                <div className="text-sm text-text">{ask?.body}</div>
            </Modal>
            <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-[min(92vw,380px)] flex-col gap-2">
                {toasts.map((t) => (
                    <div key={t.id} className="pointer-events-auto flex items-start gap-2 rounded-control border border-line bg-card px-3 py-2.5 text-[13px] shadow-pop">
                        {t.tone === "success" ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0 text-error" />}
                        <span className="min-w-0 break-words">{t.text}</span>
                    </div>
                ))}
            </div>
        </Ctx.Provider>
    );
}

/* ───── Veri çekme ───── */
export function useApi<T = any>(action: string | null, params: Record<string, unknown> = {}) {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(!!action);
    const key = action ? `${action}:${JSON.stringify(params)}` : "";
    const run = useRef(0);
    const load = useCallback(async () => {
        if (!action) return;
        const mine = ++run.current;
        setLoading(true);
        setError("");
        try {
            const res = await api<T>(action, params);
            if (mine === run.current) setData(res);
        } catch (e) {
            if (mine === run.current) setError(e instanceof ApiError ? e.message : "Veri alınamadı.");
        } finally {
            if (mine === run.current) setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);
    useEffect(() => {
        void load();
    }, [load]);
    return { data, error, loading, reload: load, setData };
}

/** Değiştiren işlem: çalışırken düğmeyi kilitler, sonucu bildirim olarak gösterir. */
export function useAction() {
    const { toast } = useUi();
    const [busy, setBusy] = useState("");
    const run = useCallback(async <T,>(id: string, fn: () => Promise<T>, okText?: string): Promise<T | null> => {
        setBusy(id);
        try {
            const res = await fn();
            if (okText) toast("success", okText);
            return res;
        } catch (e) {
            toast("error", e instanceof ApiError ? e.message : "İşlem tamamlanamadı.");
            return null;
        } finally {
            setBusy("");
        }
    }, [toast]);
    return { busy, run };
}
