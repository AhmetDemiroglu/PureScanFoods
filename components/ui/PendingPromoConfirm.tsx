// Bekleyen kampanya kodunun kesinleştirilmesi. iOS'ta kullanıcı kodu App Store'da kullanır; dönüşte
// kod penceresi kapalıysa ya da uygulama yeniden açıldıysa kesinleştirme kaybolurdu. Bu bileşen
// görünmezdir: premium açıldığını gördüğü an kalıcı saklanan kodu sunucuya bildirir ve siler.
// Böylece partner sayacı ve "Ödüllerim" kaydı her durumda doğru yazılır.
import { useEffect } from "react";
import { useAuth } from "../../context/AuthContext";
import { confirmCampaignCode, getPendingStoreCode, setPendingStoreCode } from "../../lib/campaigns";

export default function PendingPromoConfirm() {
  const { isPremium, deviceId, user } = useAuth();
  useEffect(() => {
    if (!isPremium || !user || user.isAnonymous) return;
    let cancelled = false;
    (async () => {
      const code = await getPendingStoreCode();
      if (!code || cancelled) return;
      await confirmCampaignCode(code, deviceId || "");
      await setPendingStoreCode(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [isPremium, deviceId, user]);
  return null;
}
