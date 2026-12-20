import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Activity, BellRing, Bot, Bug, CircleDollarSign, Gauge, LogOut, Megaphone, Menu, Moon, ShieldCheck, Smartphone, SlidersHorizontal, Store, Sun, Tag, Target, Users, X } from "lucide-react";
import { logout } from "../lib/firebase";
import { Glass } from "./glass";

const NAV: Array<{ group: string; items: Array<{ to: string; label: string; icon: typeof Gauge }> }> = [
    {
        group: "İzleme",
        items: [
            { to: "/", label: "Genel bakış", icon: Gauge },
            { to: "/users", label: "Kullanıcılar", icon: Users },
            { to: "/installs", label: "Kurulumlar", icon: Smartphone },
            { to: "/stores", label: "Mağaza rakamları", icon: Store },
            { to: "/marketing", label: "Reklam takibi", icon: Megaphone },
            { to: "/ai", label: "Yapay zeka maliyeti", icon: Bot },
            { to: "/revenue", label: "Gelir", icon: CircleDollarSign },
            { to: "/issues", label: "Hatalar ve geri bildirim", icon: Bug },
        ],
    },
    {
        group: "Yönetim",
        items: [
            { to: "/campaigns", label: "Kampanyalar", icon: Tag },
            { to: "/wheel", label: "Çark", icon: Target },
            { to: "/push", label: "Bildirimler", icon: BellRing },
            { to: "/mobile", label: "Mobil yönetimi", icon: SlidersHorizontal },
            { to: "/admins", label: "Yöneticiler ve kayıt", icon: ShieldCheck },
        ],
    },
];

function useTheme(): [boolean, () => void] {
    const [dark, setDark] = useState(() => localStorage.getItem("admin_theme") === "dark");
    useEffect(() => {
        document.documentElement.classList.toggle("dark", dark);
        localStorage.setItem("admin_theme", dark ? "dark" : "light");
        document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#15100C" : "#FFFAF5");
    }, [dark]);
    return [dark, () => setDark((d) => !d)];
}

function SideNav({ onPick }: { onPick?: () => void }) {
    return (
        <nav className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
            {NAV.map((g) => (
                <div key={g.group}>
                    <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-faint uppercase">{g.group}</p>
                    <ul className="space-y-0.5">
                        {g.items.map((it) => (
                            <li key={it.to}>
                                <NavLink
                                    to={it.to}
                                    end={it.to === "/"}
                                    onClick={onPick}
                                    className={({ isActive }) => `flex h-10 items-center gap-2.5 rounded-control px-3 text-[13px] font-semibold transition-colors ${isActive ? "bg-primary-soft text-primary" : "text-muted hover:bg-soft hover:text-text"}`}
                                >
                                    <it.icon size={17} className="shrink-0" />
                                    <span className="truncate">{it.label}</span>
                                </NavLink>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </nav>
    );
}

function Brand() {
    return (
        <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
            <img src="/icon.png" alt="" width={32} height={32} className="rounded-[9px]" />
            <div className="min-w-0 leading-tight">
                <p className="truncate font-display text-[17px]">PureScan Foods</p>
                <p className="text-[11px] font-semibold text-faint">Yönetim paneli</p>
            </div>
        </div>
    );
}

export function Shell({ email }: { email: string }) {
    const [dark, toggleTheme] = useTheme();
    const [open, setOpen] = useState(false);
    const { pathname } = useLocation();
    const current = NAV.flatMap((g) => g.items).find((i) => (i.to === "/" ? pathname === "/" : pathname.startsWith(i.to)));

    return (
        <div className="md:flex md:h-dvh">
            <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-card md:flex">
                <Brand />
                <SideNav />
                <p className="truncate border-t border-line px-5 py-3 text-xs text-faint" title={email}>{email}</p>
            </aside>

            {open && (
                <div className="fixed inset-0 z-40 bg-black/45 md:hidden" onClick={() => setOpen(false)}>
                    <aside className="flex h-full w-[min(84vw,280px)] flex-col bg-card shadow-pop" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between pr-3">
                            <Brand />
                            <button aria-label="Menüyü kapat" onClick={() => setOpen(false)} className="rounded-chip p-2 text-muted hover:bg-soft">
                                <X size={18} />
                            </button>
                        </div>
                        <SideNav onPick={() => setOpen(false)} />
                        <p className="truncate border-t border-line px-5 py-3 text-xs text-faint">{email}</p>
                    </aside>
                </div>
            )}

            <div className="relative min-w-0 flex-1 md:flex md:h-dvh md:flex-col">
                <header className="sticky top-0 z-30 px-3 pt-2 md:absolute md:inset-x-0 md:px-5 md:pt-3">
                    <Glass tone="dense" radius={24} className="flex h-12 items-center gap-2 px-2.5">
                        <button aria-label="Menüyü aç" onClick={() => setOpen(true)} className="rounded-chip p-2 text-text hover:bg-soft md:hidden">
                            <Menu size={18} />
                        </button>
                        <div className="flex min-w-0 flex-1 items-center gap-2 px-1.5">
                            {current ? <current.icon size={17} className="shrink-0 text-primary" /> : <Activity size={17} className="shrink-0 text-primary" />}
                            <h1 className="truncate text-[15px] font-semibold">{current?.label || "Yönetim"}</h1>
                        </div>
                        <button aria-label={dark ? "Açık temaya geç" : "Koyu temaya geç"} title={dark ? "Açık tema" : "Koyu tema"} onClick={toggleTheme} className="rounded-chip p-2 text-muted hover:bg-soft hover:text-text">
                            {dark ? <Sun size={17} /> : <Moon size={17} />}
                        </button>
                        <button aria-label="Çıkış yap" title="Çıkış yap" onClick={() => void logout()} className="rounded-chip p-2 text-muted hover:bg-soft hover:text-text">
                            <LogOut size={17} />
                        </button>
                    </Glass>
                </header>
                <div className="px-3 pt-3 pb-6 md:min-h-0 md:flex-1 md:overflow-y-auto md:px-5 md:pt-[76px] md:pb-5">
                    <Outlet />
                </div>
            </div>
        </div>
    );
}

/** Sayfa gövdesi. `fixed`: tablo sayfası; masaüstünde sayfa kaymaz, tablo kalan alanı doldurur. */
export function Page({ children, fixed, filters }: { children: ReactNode; fixed?: boolean; filters?: ReactNode }) {
    return (
        <div className={`flex flex-col gap-3 ${fixed ? "md:h-full md:min-h-0" : ""}`}>
            {filters && <FilterCard>{filters}</FilterCard>}
            {children}
        </div>
    );
}

/** Filtre kartı: masaüstünde tek satır. Sağa itilen tek öğe olur (ml-auto yalnız bir öğede). */
export function FilterCard({ children }: { children: ReactNode }) {
    return <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-card border border-line bg-card px-3 py-2 shadow-card md:flex-nowrap">{children}</div>;
}
