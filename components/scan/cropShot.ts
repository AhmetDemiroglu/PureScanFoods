// Çekilen fotoğrafı ekrandaki çerçeveye kırpar. Ana ekranın taraması ve sonuç ekranındaki besin tablosu aynı kırpmayı kullanır.
import * as ImageManipulator from "expo-image-manipulator";
import { cropToPixels, frameToCrop, type Frame, type Turn } from "./captureGeometry";

// Kırpılmış fotoğrafın en uzun kenarı. Çerçeveye kırpınca yazı zaten büyür; bu sınır isteği
// küçük tutar. Tam kareye göre daha az piksel, etiket başına daha çok piksel.
export const SHOT_MAX_EDGE = 1600;
export const SHOT_QUALITY = 0.7;

/** Analize giden kare: isteğe base64, sonuç ekranına dosya yolu. */
export type Shot = { base64: string; uri: string };

// Çekilen fotoğrafı ekrandaki çerçeveye kırpar, küçültür ve base64 döndürür.
// frame=null verilince yalnız küçültür: kırpmanın güvenlik ağı olan tam kare böyle üretilir.
//
// Kırpma iki gerçeğe dayanır: önizleme ekranı doldurur (kenarlar taşar) ve expo-camera çekimi
// telefonun fiziksel yönüne göre düzeltir (iOS videoOrientation, Android targetRotation).
// Dönüşüm captureGeometry içinde, sınaması components/scan/__tests__ altında.
export async function cropShot(
  photo: { uri: string; width?: number; height?: number },
  frame: Frame | null,
  turn: Turn
): Promise<Shot | null> {
  const W = photo.width ?? 0;
  const H = photo.height ?? 0;
  const actions: ImageManipulator.Action[] = [];
  let edgeW = W;
  let edgeH = H;

  if (frame && W > 0 && H > 0) {
    const box = cropToPixels(frameToCrop(frame, W, H, turn), W, H);
    actions.push({ crop: box });
    edgeW = box.width;
    edgeH = box.height;
  }
  if (Math.max(edgeW, edgeH) > SHOT_MAX_EDGE) {
    actions.push(edgeW >= edgeH ? { resize: { width: SHOT_MAX_EDGE } } : { resize: { height: SHOT_MAX_EDGE } });
  }

  const out = await ImageManipulator.manipulateAsync(photo.uri, actions, {
    compress: SHOT_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  return out.base64 ? { base64: out.base64, uri: out.uri } : null;
}
