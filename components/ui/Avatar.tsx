// Ortak profil resmi. Uygulamada profil resmi gösteren HER yer bunu kullanır (üst bar, ayarlar,
// profil, beslenme, sonuç ekranı). Çizimler kağıt kolaj karakterleridir (constants/avatarArt.ts).
//
// Yerleşim kutusu diskin kendisidir (size x size): komşu öğelerle hizası bozulmaz. Yaprak, şapka
// gibi parçalar kutunun DIŞINA taşar (üstte en çok %26, yanlarda %10). Taşmayı kesen bir ata
// (overflow: hidden, kaydırma kabı) varsa orada yeterli iç boşluk bırakılır ya da popOut kapatılır.
// Hareket yok: cam kapsülün içinde de güvenle durur (transform animasyonu camı titretiyordu).
import React, { memo } from "react";
import { StyleProp, View, ViewStyle } from "react-native";
import Svg, { Path } from "react-native-svg";
import { AVATAR_DISC, AVATAR_FRAME } from "../../constants/avatarArt";
import { resolveAvatar } from "../../lib/avatars";

interface AvatarProps {
  avatarId?: string | null;
  /** Zemin tonu anahtarı; verilmezse karakterin kendi tonu. */
  tone?: string | null;
  /** Üye kimliği: avatarId'si olmayan eski kayıtlara kalıcı bir karakter atar. */
  seed?: string | null;
  size: number;
  /** false: taşan parçalar diskte kesilir (çok sıkışık satırlar için). */
  popOut?: boolean;
  style?: StyleProp<ViewStyle>;
}

const F = AVATAR_FRAME;
const VIEW_BOX = `${F.x} ${F.y} ${F.w} ${F.h}`;

// Karakter parçaları kimlik başına bir kez kurulur; ızgarada ve yeniden çizimlerde aynı öğeler kullanılır.
const partCache = new Map<string, React.ReactElement[]>();
function partsOf(id: string, parts: readonly (readonly [string, string, number?])[]) {
  let el = partCache.get(id);
  if (!el) {
    el = parts.map(([d, fill, opacity], i) => <Path key={i} d={d} fill={fill} opacity={opacity} />);
    partCache.set(id, el);
  }
  return el;
}

function Avatar({ avatarId, tone, seed, size, popOut = true, style }: AvatarProps) {
  const { art, tone: tones } = resolveAvatar(avatarId, tone, seed);
  const k = size / F.disc;
  const half = F.disc / 2;
  return (
    <View
      pointerEvents="none"
      style={[{ width: size, height: size }, !popOut && { borderRadius: size / 2, overflow: "hidden" }, style]}
    >
      <Svg
        width={F.w * k}
        height={F.h * k}
        viewBox={VIEW_BOX}
        style={{ position: "absolute", left: (F.x + half) * k, top: (F.y + half) * k }}
      >
        <Path d={AVATAR_DISC.ring} fill={tones[1]} />
        <Path d={AVATAR_DISC.bg} fill={tones[0]} />
        <Path d={AVATAR_DISC.shade} fill={tones[2]} />
        {!!art.s && <Path d={art.s} fill="#000" opacity={0.2} />}
        {partsOf(art.id, art.p)}
        <Path d={AVATAR_DISC.lip} fill="#FFF" opacity={0.28} />
      </Svg>
    </View>
  );
}

export default memo(Avatar);
