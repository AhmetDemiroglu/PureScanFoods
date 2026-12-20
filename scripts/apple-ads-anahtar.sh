#!/bin/sh
# Apple Ads API anahtarını Firebase gizli değerine yazar ve çekimi yayına alır.
# Kimlikler Apple Ads > Account Settings > API ekranındadır. Özel anahtar depo dışındaki dosyadan okunur.
set -eu
cd "$(dirname "$0")/.."
KEY="${APPLE_ADS_KEY:-../keys/purescan-foods-panel/apple-ads-private.pem}"
[ -f "$KEY" ] || { echo "Özel anahtar yok: $KEY"; exit 1; }
printf 'clientId: '; read -r CLIENT
printf 'teamId: '; read -r TEAM
printf 'keyId: '; read -r KID
CLIENT="$CLIENT" TEAM="$TEAM" KID="$KID" KEY="$KEY" node -e '
const e = process.env;
process.stdout.write(JSON.stringify({ clientId: e.CLIENT.trim(), teamId: e.TEAM.trim(), keyId: e.KID.trim(), privateKey: require("fs").readFileSync(e.KEY, "utf8") }));
' | npx -y firebase-tools@15.37.0 functions:secrets:set APPLE_ADS_CREDENTIALS --data-file - --project purescan-foods
npx -y firebase-tools@15.37.0 deploy --only functions:adminApi,functions:appleAdsSync --project purescan-foods --non-interactive
echo "Tamam. Panelde Reklam takibi sayfasındaki yenile düğmesine basın."
