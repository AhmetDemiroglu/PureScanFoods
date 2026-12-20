/* Reklam takibi (Apple Ads gibi mağaza içi reklamlar).
 *   ad_campaigns/{kimlik}  { name, startDay, endDay, countries: ["ES"], capUsd, readings: { "2026-12-20": {...} } }
 * Panel reklam hesabına bağlı DEĞİL: harcama, gösterim, tıklama ve kurulum reklam ekranından elle girilir
 * ve kampanya başından o güne kadarki TOPLAM değerlerdir. Kendiliğinden ölçülen yalnız iki şey var:
 * App Store raporundaki ülkeye göre ilk indirme ve kendi iOS kurulum kaydımız. İkisi de reklam dışı indirmeleri de içerir. */
import { addDays, dayStart } from "./usage";

const dayRe = /^\d{4}-\d{2}-\d{2}$/;

export interface AdReading { spendUsd: number; impressions: number; taps: number; installs: number }
export interface AdCampaign { name: string; startDay: string; endDay: string; countries: string[]; capUsd: number | null }

const isDay = (v: unknown): v is string => typeof v === "string" && dayRe.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

/** Panel formundan kampanya tanımı. Hata varsa açıklaması döner. Saf fonksiyon. */
export function parseAdCampaign(input: any): AdCampaign | string {
    const name = typeof input?.name === "string" ? input.name.trim().slice(0, 80) : "";
    if (!name) return "Kampanya adı gerekli";
    if (!isDay(input.startDay) || !isDay(input.endDay)) return "Tarih okunamadı";
    if (input.startDay > input.endDay) return "Bitiş, başlangıçtan önce olamaz";
    if (dayStart(input.endDay).getTime() - dayStart(input.startDay).getTime() > 180 * 86400000) return "Kampanya en çok 180 gün olabilir";
    const countries: string[] = [...new Set<string>((Array.isArray(input.countries) ? input.countries : []).map((c: unknown) => String(c).trim().toUpperCase()).filter((c: string) => /^[A-Z]{2}$/.test(c)))].slice(0, 30);
    if (countries.length === 0) return "En az bir ülke kodu gerekli (örnek: ES, MX)";
    const capUsd = typeof input.capUsd === "number" && Number.isFinite(input.capUsd) && input.capUsd > 0 ? input.capUsd : null;
    return { name, startDay: input.startDay, endDay: input.endDay, countries, capUsd };
}

/** Elle girilen toplam değerler. Saf fonksiyon. */
export function parseAdReading(input: any): AdReading | string {
    const num = (v: unknown, whole: boolean) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e9 && (!whole || Number.isInteger(v)) ? v : null);
    const spendUsd = num(input?.spendUsd, false);
    const impressions = num(input?.impressions, true);
    const taps = num(input?.taps, true);
    const installs = num(input?.installs, true);
    if (spendUsd === null || impressions === null || taps === null || installs === null) return "Dört alan da sıfır ya da büyük bir sayı olmalı";
    if (taps > impressions) return "Tıklama gösterimden çok olamaz";
    return { spendUsd, impressions, taps, installs };
}

/** Kampanya günleri ile hemen öncesindeki eşit uzunlukta dönem. Bugün tamamlanmadığı için sayılmaz. Saf fonksiyon. */
export function adWindows(startDay: string, endDay: string, today: string): { days: number; from: string; to: string; beforeFrom: string; beforeTo: string } | null {
    const yesterday = addDays(today, -1);
    const to = endDay < yesterday ? endDay : yesterday;
    if (to < startDay) return null;
    const days = Math.round((dayStart(to).getTime() - dayStart(startDay).getTime()) / 86400000) + 1;
    return { days, from: startDay, to, beforeFrom: addDays(startDay, -days), beforeTo: addDays(startDay, -1) };
}

export interface AdDay { day: string; during: boolean; downloads: number | null; installs: number }

/** Günlük ölçüm. Raporu olmayan günün indirmesi null kalır: "veri yok" sıfır indirme demek değildir. Saf fonksiyon. */
export function adDaily(
    w: NonNullable<ReturnType<typeof adWindows>>,
    countries: string[],
    stores: Array<{ day?: string; ios?: { countries?: Record<string, number> } }>,
    installs: Array<{ day: string; region: string }>,
): AdDay[] {
    const set = new Set(countries);
    const report = new Map<string, number>();
    for (const s of stores) {
        if (!s.day || !s.ios) continue;
        report.set(s.day, Object.entries(s.ios.countries || {}).reduce((a, [c, n]) => a + (set.has(c) ? Number(n) || 0 : 0), 0));
    }
    const mine = new Map<string, number>();
    for (const i of installs) if (set.has(i.region)) mine.set(i.day, (mine.get(i.day) || 0) + 1);
    const out: AdDay[] = [];
    for (let day = w.beforeFrom; day <= w.to; day = addDays(day, 1)) {
        out.push({ day, during: day >= w.from, downloads: report.has(day) ? report.get(day)! : null, installs: mine.get(day) || 0 });
    }
    return out;
}
