// Lina: uygulamanın mandalina maskotu. Görsel ve HAREKETLER filmlerdeki rig'den (yanlis-raf
// kolaj.js + lina.js) olduğu gibi üretilmiştir (linaPoses.ts): ifadeler paftayla, zıplama ve
// yuvarlanma film kareleriyle birebir aynıdır. Kare oynatma ~10 fps (filmlerle aynı tempo).
// Azaltılmış harekette kare oynatılmaz, tek poz gösterilir.
import React, { useEffect, useState } from "react";
import { SvgXml } from "react-native-svg";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { LINA_ANIMS, LINA_POSES, LinaAnim, LinaPose } from "./linaPoses";

export type { LinaAnim, LinaPose };

interface LinaFigureProps {
  size?: number;
  pose?: LinaPose;
  /** Film hareketi oynat (poz yerine geçer): zipla, yuvarlan. */
  play?: LinaAnim | null;
  loop?: boolean;
  /** Tek seferlik hareket bitince çağrılır (son kare ekranda kalır). */
  onEnd?: () => void;
  /** Hafif salınım (hareket oynamazken). */
  animated?: boolean;
}

const FRAME_MS = 100;

export default function LinaFigure({ size = 120, pose = "notr", play = null, loop = true, onEnd, animated = false }: LinaFigureProps) {
  const reduce = useReducedMotion();
  const sway = useSharedValue(0);
  const [frame, setFrame] = useState(0);

  // Kare oynatma: film temposunda, kimliği değişince baştan.
  useEffect(() => {
    setFrame(0);
    if (!play || reduce) return;
    const frames = LINA_ANIMS[play];
    let i = 0;
    const id = setInterval(() => {
      i += 1;
      if (i >= frames.length) {
        if (loop) {
          i = 0;
        } else {
          clearInterval(id);
          setFrame(frames.length - 1);
          onEnd?.();
          return;
        }
      }
      setFrame(i);
    }, FRAME_MS);
    return () => clearInterval(id);
    // onEnd bilinçli dışarıda: oynatma kimliği play/loop ile belirlenir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [play, loop, reduce]);

  useEffect(() => {
    if (animated && !play && !reduce) {
      sway.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 950, easing: Easing.inOut(Easing.quad) }),
          withTiming(-1, { duration: 950, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        true,
      );
    } else {
      sway.value = withTiming(0, { duration: 200 });
    }
  }, [animated, play, reduce, sway]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${sway.value * 3.5}deg` },
      { translateY: Math.abs(sway.value) * -1.5 },
    ],
  }));

  const xml = play
    ? LINA_ANIMS[play][reduce ? Math.floor(LINA_ANIMS[play].length / 2) : frame]
    : LINA_POSES[pose];

  return (
    <Animated.View style={style}>
      <SvgXml xml={xml} width={size} height={size * (391 / 270)} />
    </Animated.View>
  );
}
