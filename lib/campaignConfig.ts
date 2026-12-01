/* Uygulamaya özgü kampanya sabitleri (istemci tarafı). Cosmetics'e taşırken yalnız bu dosya
 * ve functions/src/campaignConfig.ts değişir. */

export const CAMPAIGN_APP = {
    /** RevenueCat entitlement adı (AuthContext ile aynı). */
    entitlementId: "premium",
} as const;
