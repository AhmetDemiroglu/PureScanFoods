// Lina çarkı durumu: haftalık hak var mı, havuz ve olasılıklar. Topbar'daki hediye simgesi ile
// çark sayfası aynı durumu paylaşır; sunucuya gereksiz tekrar sorulmaz (10 dk önbellek,
// uygulama öne gelince tazelenir). Çevirme sonrası markSpun ile anında sakinleşir.
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useAuth } from "./AuthContext";
import { WheelStatus, getWheelStatus } from "../lib/wheel";

interface WheelContextType {
    status: WheelStatus | null;
    refresh: () => Promise<void>;
    markSpun: () => void;
}

const WheelContext = createContext<WheelContextType>({ status: null, refresh: async () => {}, markSpun: () => {} });

export const useWheel = () => useContext(WheelContext);

const REFRESH_MS = 10 * 60 * 1000;

export const WheelProvider = ({ children }: { children: React.ReactNode }) => {
    const { user, deviceId, isPremium } = useAuth();
    const [status, setStatus] = useState<WheelStatus | null>(null);
    const lastFetch = useRef(0);
    /** Yarışan isteklerde yalnız EN SON isteğin cevabı yazılır: açılışta abonelik bilgisi geç gelince iki istek
     * çıkıyor, eski (ücretsiz) cevap yeni (premium) cevabın üstüne yazılıp premium kullanıcıya ücretsiz havuz gösteriyordu. */
    const seq = useRef(0);
    const premiumRef = useRef(isPremium);
    premiumRef.current = isPremium;

    const refresh = useCallback(async () => {
        if (!user || !deviceId) return;
        lastFetch.current = Date.now();
        const mine = ++seq.current;
        const s = await getWheelStatus(deviceId, premiumRef.current);
        if (s && mine === seq.current) setStatus(s);
    }, [user, deviceId]);

    // isPremium da bağımlılıkta: abonelik değişince (yükselme VEYA free'ye düşme) havuz anında
    // doğru tarafa döner; eskiden yalnız yeniden açılışta tazeleniyordu (Ahmet 2026-12-01).
    useEffect(() => {
        if (user && deviceId) refresh();
    }, [user, deviceId, isPremium, refresh]);

    useEffect(() => {
        const sub = AppState.addEventListener("change", (st) => {
            if (st === "active" && Date.now() - lastFetch.current > REFRESH_MS) refresh();
        });
        return () => sub.remove();
    }, [refresh]);

    const markSpun = useCallback(() => {
        setStatus((s) => (s ? { ...s, canSpin: false } : s));
    }, []);

    return <WheelContext.Provider value={{ status, refresh, markSpun }}>{children}</WheelContext.Provider>;
};
