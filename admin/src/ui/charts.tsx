import type { ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { fmtCompact, fmtDay, fmtInt } from "../lib/format";
import { Card, Empty } from "./kit";

export const PALETTE = ["var(--c-primary)", "var(--c-info)", "var(--c-success)", "var(--c-warning)", "#a855f7", "#14b8a6", "#ec4899", "var(--c-faint)"];

export interface Series {
    key: string;
    label: string;
    color?: string;
}

const tip = {
    contentStyle: { background: "var(--c-card)", border: "1px solid var(--c-border)", borderRadius: 14, fontSize: 12, boxShadow: "var(--shadow-pop)" },
    labelStyle: { color: "var(--c-muted)", fontWeight: 600 },
    itemStyle: { color: "var(--c-text)" },
} as const;
const axis = { fontSize: 11, fill: "var(--c-faint)" } as const;
/** Eksen etiketi: 10'dan küçük kesirli değerler (küçük USD tutarları) yuvarlanıp 0 görünmesin. */
const axisTick = (v: unknown): string => {
    const n = Number(v);
    if (n !== 0 && Math.abs(n) < 10 && !Number.isInteger(n)) return n.toLocaleString("tr-TR", { maximumFractionDigits: Math.abs(n) < 0.1 ? 3 : 2 });
    return fmtCompact(n);
};

function Frame({ title, note, action, empty, height, children }: { title: string; note?: string; action?: ReactNode; empty: boolean; height: number; children: ReactNode }) {
    return (
        <Card title={title} action={action} className="min-w-0">
            {note && <p className="px-5 pt-0.5 text-xs text-faint">{note}</p>}
            <div className="px-2 pt-3 pb-3" style={{ height }}>
                {empty ? <Empty>Bu aralıkta veri yok.</Empty> : children}
            </div>
        </Card>
    );
}

interface ChartProps {
    title: string;
    note?: string;
    action?: ReactNode;
    data: Array<Record<string, any>>;
    series: Series[];
    xKey?: string;
    height?: number;
    format?: (v: number) => string;
    stacked?: boolean;
}

export function TrendChart({ title, note, action, data, series, xKey = "day", height = 240, format = fmtInt, stacked }: ChartProps) {
    const empty = data.length === 0 || !data.some((d) => series.some((s) => Number(d[s.key]) > 0));
    return (
        <Frame title={title} note={note} action={action} empty={empty} height={height}>
            <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data} margin={{ top: 6, right: 14, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="var(--c-border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey={xKey} tickFormatter={fmtDay} tick={axis} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis tickFormatter={axisTick} tick={axis} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
                    <Tooltip {...tip} labelFormatter={(l) => fmtDay(String(l))} formatter={(v: any, name: any) => [format(Number(v)), name]} />
                    {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
                    {series.map((s, i) => {
                        const color = s.color || PALETTE[i % PALETTE.length];
                        return <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color} fill={color} fillOpacity={0.14} strokeWidth={2} stackId={stacked ? "a" : undefined} connectNulls dot={false} />;
                    })}
                </AreaChart>
            </ResponsiveContainer>
        </Frame>
    );
}

export function BarsChart({ title, note, action, data, series, xKey = "day", height = 240, format = fmtInt, stacked = true }: ChartProps) {
    const empty = data.length === 0 || !data.some((d) => series.some((s) => Number(d[s.key]) > 0));
    return (
        <Frame title={title} note={note} action={action} empty={empty} height={height}>
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 6, right: 14, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="var(--c-border)" strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey={xKey} tickFormatter={xKey === "day" ? fmtDay : undefined} tick={axis} tickLine={false} axisLine={false} minTickGap={16} />
                    <YAxis tickFormatter={axisTick} tick={axis} tickLine={false} axisLine={false} width={44} />
                    <Tooltip {...tip} cursor={{ fill: "var(--c-soft)" }} labelFormatter={(l) => (xKey === "day" ? fmtDay(String(l)) : String(l))} formatter={(v: any, name: any) => [format(Number(v)), name]} />
                    {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
                    {series.map((s, i) => (
                        <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color || PALETTE[i % PALETTE.length]} stackId={stacked ? "a" : undefined} radius={stacked ? 0 : [6, 6, 0, 0]} maxBarSize={28} />
                    ))}
                </BarChart>
            </ResponsiveContainer>
        </Frame>
    );
}

export function ShareChart({ title, note, data, height = 240, format = fmtInt }: { title: string; note?: string; data: Array<{ name: string; value: number }>; height?: number; format?: (v: number) => string }) {
    const rows = data.filter((d) => d.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
    const total = rows.reduce((a, r) => a + r.value, 0);
    return (
        <Frame title={title} note={note} empty={rows.length === 0} height={height}>
            <div className="flex h-full items-center gap-2">
                <div className="h-full w-1/2 min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                            <Pie data={rows} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" paddingAngle={2} stroke="none">
                                {rows.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
                            </Pie>
                            <Tooltip {...tip} formatter={(v: any, name: any) => [format(Number(v)), name]} />
                        </PieChart>
                    </ResponsiveContainer>
                </div>
                <ul className="min-w-0 flex-1 space-y-1.5 pr-3 text-xs">
                    {rows.map((r, i) => (
                        <li key={r.name} className="flex items-center gap-2">
                            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
                            <span className="min-w-0 flex-1 truncate text-muted">{r.name || "bilinmiyor"}</span>
                            <span className="num font-semibold">{format(r.value)}</span>
                            <span className="num w-10 text-right text-faint">{total ? `%${Math.round((r.value / total) * 100)}` : ""}</span>
                        </li>
                    ))}
                </ul>
            </div>
        </Frame>
    );
}
