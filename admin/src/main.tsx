import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { onAuthStateChanged, type User } from "firebase/auth";
import "./styles.css";
import { api, auth, loginWithGoogle, logout } from "./lib/firebase";
import { Button, Spinner, UiProvider } from "./ui/kit";
import { Shell } from "./ui/shell";
import Overview from "./pages/Overview";
import UsersPage from "./pages/Users";
import UserDetail from "./pages/UserDetail";
import Installs from "./pages/Installs";
import Stores from "./pages/Stores";
import Ads from "./pages/Ads";
import Campaigns from "./pages/Campaigns";
import CampaignDetail from "./pages/CampaignDetail";
import Wheel from "./pages/Wheel";
import AiCost from "./pages/AiCost";
import Revenue from "./pages/Revenue";
import Issues from "./pages/Issues";
import Mobile from "./pages/Mobile";
import Push from "./pages/Push";
import Admins from "./pages/Admins";

if (localStorage.getItem("admin_theme") === "dark") document.documentElement.classList.add("dark");

type Gate = { state: "loading" } | { state: "out"; error?: string } | { state: "denied"; email: string } | { state: "in"; user: User };

function Login({ gate }: { gate: Gate }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const signIn = async () => {
        setBusy(true);
        setError("");
        try {
            await loginWithGoogle();
        } catch (e: any) {
            if (e?.code !== "auth/popup-closed-by-user" && e?.code !== "auth/cancelled-popup-request") setError("Giriş tamamlanamadı. Yeniden deneyin.");
        } finally {
            setBusy(false);
        }
    };
    return (
        <div className="flex min-h-dvh items-center justify-center p-5">
            <div className="w-full max-w-sm rounded-sheet border border-line bg-card p-8 text-center shadow-pop">
                <img src="/icon.png" alt="" width={72} height={72} className="mx-auto rounded-[18px]" />
                <h1 className="mt-4 font-display text-2xl">PureScan Foods</h1>
                <p className="mt-1 text-sm text-muted">Yönetim paneli</p>
                {gate.state === "denied" ? (
                    <>
                        <p className="mt-6 text-sm text-error">Bu hesabın yönetim yetkisi yok.</p>
                        <p className="mt-1 truncate text-xs text-faint">{gate.email}</p>
                        <Button className="mt-5 w-full" onClick={() => void logout()}>Başka hesapla dene</Button>
                    </>
                ) : (
                    <>
                        <Button variant="primary" className="mt-7 w-full" loading={busy} onClick={signIn}>Google ile giriş yap</Button>
                        {(error || (gate.state === "out" && gate.error)) && <p className="mt-3 text-[13px] text-error">{error || (gate.state === "out" ? gate.error : "")}</p>}
                    </>
                )}
                <a href="/" className="mt-6 inline-block text-xs text-faint hover:text-muted">Ana sayfaya dön</a>
            </div>
        </div>
    );
}

function App() {
    const [gate, setGate] = useState<Gate>({ state: "loading" });
    useEffect(
        () =>
            onAuthStateChanged(auth, async (user) => {
                if (!user || user.isAnonymous) {
                    setGate({ state: "out" });
                    return;
                }
                setGate({ state: "loading" });
                try {
                    // Yetki sunucuda denetlenir. Yeni verilen yetki belirtece ancak yenilenince girer.
                    const res = await api<{ admin: boolean; refresh: boolean }>("session.check");
                    if (res.admin && res.refresh) await user.getIdToken(true);
                    setGate(res.admin ? { state: "in", user } : { state: "denied", email: user.email || "" });
                } catch {
                    setGate({ state: "out", error: "Yetki denetlenemedi. Bağlantıyı denetleyip yeniden deneyin." });
                }
            }),
        [],
    );

    if (gate.state === "loading") return <div className="flex min-h-dvh items-center justify-center"><Spinner label="Oturum denetleniyor" /></div>;
    if (gate.state !== "in") return <Login gate={gate} />;
    return (
        <BrowserRouter basename="/admin">
            <Routes>
                <Route element={<Shell email={gate.user.email || ""} />}>
                    <Route index element={<Overview />} />
                    <Route path="users" element={<UsersPage />} />
                    <Route path="users/:uid" element={<UserDetail />} />
                    <Route path="installs" element={<Installs />} />
                    <Route path="stores" element={<Stores />} />
                    <Route path="marketing" element={<Ads />} />
                    <Route path="campaigns" element={<Campaigns />} />
                    <Route path="campaigns/:code" element={<CampaignDetail />} />
                    <Route path="wheel" element={<Wheel />} />
                    <Route path="ai" element={<AiCost />} />
                    <Route path="revenue" element={<Revenue />} />
                    <Route path="issues" element={<Issues />} />
                    <Route path="mobile" element={<Mobile />} />
                    <Route path="push" element={<Push />} />
                    <Route path="admins" element={<Admins />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
            </Routes>
        </BrowserRouter>
    );
}

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <UiProvider>
            <App />
        </UiProvider>
    </StrictMode>,
);
