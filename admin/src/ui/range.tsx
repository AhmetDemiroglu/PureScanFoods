import { useState } from "react";
import { shiftDay, todayIstanbul } from "../lib/format";
import { Input } from "./kit";

export interface DayRange {
    from: string;
    to: string;
}

const PRESETS: Array<{ label: string; days: number }> = [
    { label: "7 gün", days: 7 },
    { label: "30 gün", days: 30 },
    { label: "90 gün", days: 90 },
    { label: "1 yıl", days: 365 },
];

export function useDayRange(days = 30): [DayRange, (r: DayRange) => void] {
    const today = todayIstanbul();
    return useState<DayRange>({ from: shiftDay(today, -(days - 1)), to: today });
}

/** Tarih aralığı: hızlı dönem çipleri ve iki tarih seçici, tek satırda. Dar ekranda çipler kendi içinde yana kayar. */
export function RangePicker({ value, onChange }: { value: DayRange; onChange: (r: DayRange) => void }) {
    const today = todayIstanbul();
    const span = Math.round((Date.parse(value.to) - Date.parse(value.from)) / 86400000) + 1;
    return (
        <div className="flex min-w-0 flex-1 basis-40 items-center gap-2">
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
                {PRESETS.map((p) => {
                    const active = value.to === today && span === p.days;
                    return (
                        <button key={p.days} onClick={() => onChange({ from: shiftDay(today, -(p.days - 1)), to: today })} className={`h-8 shrink-0 rounded-chip px-3 text-[13px] font-semibold whitespace-nowrap ${active ? "bg-primary-soft text-primary" : "bg-soft text-muted hover:text-text"}`}>
                            {p.label}
                        </button>
                    );
                })}
            </div>
            <Input type="date" aria-label="Başlangıç" value={value.from} max={value.to} onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })} className="hidden !h-8 !w-[138px] shrink-0 !px-2 text-[13px] sm:block" />
            <Input type="date" aria-label="Bitiş" value={value.to} min={value.from} max={today} onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })} className="hidden !h-8 !w-[138px] shrink-0 !px-2 text-[13px] sm:block" />
        </div>
    );
}
