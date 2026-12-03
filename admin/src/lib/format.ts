const nf = new Intl.NumberFormat("tr-TR");
const nf1 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 });

export const fmtInt = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? (v < 0 ? "ölçülemedi" : nf.format(Math.round(v))) : "-");
export const fmtNum = (v: unknown): string => (typeof v === "number" && Number.isFinite(v) ? nf1.format(v) : "-");

export function fmtCompact(v: unknown): string {
    if (typeof v !== "number" || !Number.isFinite(v)) return "-";
    if (Math.abs(v) >= 1_000_000) return `${nf1.format(v / 1_000_000)} Mn`;
    if (Math.abs(v) >= 10_000) return `${nf1.format(v / 1000)} B`;
    return nf.format(Math.round(v));
}

export function fmtUsd(v: unknown, digits = 2): string {
    if (typeof v !== "number" || !Number.isFinite(v)) return "-";
    // Çok küçük tutarlar (tek çağrı maliyeti gibi) 4 basamakla gösterilir; o da sıfıra yuvarlanıyorsa alt sınır yazılır.
    if (v !== 0 && Math.abs(v) < 0.00005) return v > 0 ? "<$0,0001" : "$0,00";
    const d = v !== 0 && Math.abs(v) < 0.01 ? 4 : digits;
    return `$${v.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

export function fmtTry(v: unknown, digits = 2): string {
    if (typeof v !== "number" || !Number.isFinite(v)) return "-";
    return `${v.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} TL`;
}

export function fmtPct(part: number, total: number): string {
    if (!total) return "-";
    return `%${nf1.format((part / total) * 100)}`;
}

const dtf = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
const df = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Istanbul" });

export const fmtDateTime = (ms: unknown): string => (typeof ms === "number" && ms > 0 ? dtf.format(new Date(ms)) : "-");
export const fmtDate = (ms: unknown): string => (typeof ms === "number" && ms > 0 ? df.format(new Date(ms)) : "-");

/** "2026-12-03" -> "03.12" */
export const fmtDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day.slice(8, 10)}.${day.slice(5, 7)}` : day);

export function fmtAgo(ms: unknown): string {
    if (typeof ms !== "number" || ms <= 0) return "-";
    const diff = Date.now() - ms;
    if (diff < 60_000) return "az önce";
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} dk önce`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} sa önce`;
    if (diff < 30 * 86_400_000) return `${Math.floor(diff / 86_400_000)} gün önce`;
    return fmtDate(ms);
}

export function todayIstanbul(): string {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

export function shiftDay(day: string, n: number): string {
    const d = new Date(`${day}T12:00:00+03:00`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

/** Tarih girişi (datetime-local) ile epoch ms arasında dönüşüm; yerel saat İstanbul kabul edilir. */
export function msToLocalInput(ms: unknown): string {
    if (typeof ms !== "number" || ms <= 0) return "";
    const d = new Date(ms + 3 * 3600_000);
    return d.toISOString().slice(0, 16);
}
export function localInputToMs(v: string): number | null {
    if (!v) return null;
    const ms = Date.parse(`${v}:00+03:00`);
    return Number.isFinite(ms) ? ms : null;
}

export const PROVIDER_LABEL: Record<string, string> = { "google.com": "Google", "apple.com": "Apple", password: "E-posta" };
