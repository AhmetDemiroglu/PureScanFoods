import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { fmtInt } from "../lib/format";
import { Empty, ErrorBox, Spinner } from "./kit";

export interface Column<T> {
    key: string;
    title: string;
    render: (row: T) => ReactNode;
    align?: "left" | "right" | "center";
    width?: string;
    /** Verilirse sütun başlığına tıklayınca istemcide sıralanır. */
    sort?: (row: T) => string | number;
    /** Dar ekranda gizlenir. */
    wide?: boolean;
}

interface Props<T> {
    columns: Array<Column<T>>;
    rows: T[];
    rowKey: (row: T) => string;
    onRowClick?: (row: T) => void;
    loading?: boolean;
    error?: string;
    retry?: () => void;
    empty?: string;
    pageSize?: number;
    /** Sunucu sayfalaması: verilirse satırlar olduğu gibi gösterilir. */
    server?: { page: number; total: number; pageSize: number; onPage: (p: number) => void };
    /** Tablonun kendi araç satırı (o tabloyu süzen anahtarlar burada durur). */
    toolbar?: ReactNode;
}

/* Tablo sayfası kuralı: masaüstünde sayfa kaymaz, yalnız tablonun içi kayar, sayfalama altta sabit durur.
 * Bu yüzden kök "min-h-0 flex-1" ile kalan alanı doldurur; sabit yükseklik hep md: öneklidir.
 * Telefonda sayfa kayar, sayfalama ekranın altına yapışır. */
export function DataTable<T>({ columns, rows, rowKey, onRowClick, loading, error, retry, empty = "Kayıt yok.", pageSize = 50, server, toolbar }: Props<T>) {
    const [page, setPage] = useState(0);
    const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);

    const sorted = useMemo(() => {
        if (server || !sort) return rows;
        const col = columns.find((c) => c.key === sort.key);
        if (!col?.sort) return rows;
        const get = col.sort;
        return [...rows].sort((a, b) => {
            const x = get(a);
            const y = get(b);
            return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "tr")) * sort.dir;
        });
    }, [rows, sort, columns, server]);

    const size = server ? server.pageSize : pageSize;
    const total = server ? server.total : sorted.length;
    const current = server ? server.page : page;
    const pages = Math.max(1, Math.ceil(total / size));
    const visible = server ? sorted : sorted.slice(current * size, (current + 1) * size);
    useEffect(() => {
        if (!server && page > pages - 1) setPage(0);
    }, [pages, page, server]);
    const go = (p: number) => (server ? server.onPage(p) : setPage(p));

    return (
        <div className="relative flex min-h-0 flex-col rounded-card border border-line bg-card shadow-card md:flex-1">
            {toolbar && <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">{toolbar}</div>}
            <div className="min-h-0 overflow-x-auto md:flex-1 md:overflow-y-auto">
                {error ? (
                    <ErrorBox error={error} retry={retry} />
                ) : loading && rows.length === 0 ? (
                    <Spinner />
                ) : visible.length === 0 ? (
                    <Empty>{empty}</Empty>
                ) : (
                    <table className="w-full border-separate border-spacing-0 text-[13px]">
                        <thead>
                            <tr>
                                {columns.map((c) => {
                                    const active = sort?.key === c.key;
                                    return (
                                        <th
                                            key={c.key}
                                            style={{ width: c.width }}
                                            onClick={c.sort && !server ? () => setSort(active ? (sort!.dir === -1 ? { key: c.key, dir: 1 } : null) : { key: c.key, dir: -1 }) : undefined}
                                            className={`sticky top-0 z-10 border-b border-line bg-softer px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-muted ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left"} ${c.wide ? "hidden lg:table-cell" : ""} ${c.sort && !server ? "cursor-pointer select-none hover:text-text" : ""}`}
                                        >
                                            {c.title}
                                            {active && (sort!.dir === -1 ? <ArrowDown size={12} className="ml-1 inline" /> : <ArrowUp size={12} className="ml-1 inline" />)}
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody className={loading ? "opacity-60" : ""}>
                            {visible.map((row) => (
                                <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={onRowClick ? "cursor-pointer hover:bg-softer" : ""}>
                                    {columns.map((c) => (
                                        <td key={c.key} className={`border-b border-line px-4 py-2.5 align-middle ${c.align === "right" ? "num text-right" : c.align === "center" ? "text-center" : ""} ${c.wide ? "hidden lg:table-cell" : ""}`}>
                                            {c.render(row)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            <footer className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-b-card border-t border-line bg-card px-4 py-2 text-xs text-muted">
                <span className="num">{fmtInt(total)} kayıt</span>
                <div className="flex items-center gap-1">
                    <button aria-label="Önceki sayfa" disabled={current <= 0} onClick={() => go(current - 1)} className="rounded-chip p-1.5 hover:bg-soft disabled:opacity-30">
                        <ChevronLeft size={16} />
                    </button>
                    <span className="num px-1">{current + 1} / {pages}</span>
                    <button aria-label="Sonraki sayfa" disabled={current >= pages - 1} onClick={() => go(current + 1)} className="rounded-chip p-1.5 hover:bg-soft disabled:opacity-30">
                        <ChevronRight size={16} />
                    </button>
                </div>
            </footer>
        </div>
    );
}
