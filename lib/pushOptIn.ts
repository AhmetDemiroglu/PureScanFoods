// Bildirim onay ekranının ne zaman gösterileceği. SAF modül (React Native'e bağlı değil, testte doğrudan çalışır).
// Kural (Ahmet 2026-12-04):
//  - Herkese bir kez sorulur (yeni kurulumda ilk açılışta, mevcut kullanıcıda bu sürümün ilk açılışında).
//  - "Şimdi değil" diyene 30 gün sonra BİR kez daha sorulur. Sonra yalnız Ayarlar'dan açılır.
//  - Kabul eden ya da sistem iznini reddeden kullanıcıya yeniden sorulmaz.

export type OptInStatus = "accepted" | "declined" | "denied";

export interface OptInState {
    status: OptInStatus;
    /** Son sorulma zamanı (epoch ms). */
    askedAt: number;
    /** Ekranın kaç kez gösterildiği. */
    asks: number;
}

export const REASK_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_ASKS = 2;

/** Saklanan metni durum nesnesine çevirir; bozuksa null (hiç sorulmamış sayılır). */
export function parseOptInState(raw: string | null | undefined): OptInState | null {
    if (!raw) return null;
    try {
        const v = JSON.parse(raw) as Partial<OptInState>;
        const ok = v.status === "accepted" || v.status === "declined" || v.status === "denied";
        if (!ok || typeof v.askedAt !== "number" || typeof v.asks !== "number") return null;
        return { status: v.status as OptInStatus, askedAt: v.askedAt, asks: Math.max(1, Math.floor(v.asks)) };
    } catch {
        return null;
    }
}

/** Ekran şimdi gösterilmeli mi?
 * `alreadyOn`: sistem izni verilmiş VE kampanya onayı açık (ör. Ayarlar'dan açılmış): sormaya gerek yok. */
export function shouldShowOptIn(state: OptInState | null, now: number, alreadyOn: boolean): boolean {
    if (alreadyOn) return false;
    if (!state) return true;
    if (state.status !== "declined") return false;
    if (state.asks >= MAX_ASKS) return false;
    return now - state.askedAt >= REASK_AFTER_MS;
}

/** Kullanıcının cevabından sonraki durum. */
export function nextOptInState(prev: OptInState | null, status: OptInStatus, now: number): OptInState {
    return { status, askedAt: now, asks: (prev?.asks ?? 0) + 1 };
}
