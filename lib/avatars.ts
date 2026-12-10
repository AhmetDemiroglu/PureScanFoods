// Profil resimleri: kimlik çözümü, zemin tonları ve eski kayıtlarla uyum.
//
// Veri modeli (users/{uid} ve family_members/{id}):
//   avatarId    yeni karakter kimliği (constants/avatarArt.ts). Yoksa kayıt eski sürümden kalmadır.
//   avatarTone  kullanıcının seçtiği zemin tonu; yoksa karakterin kendi tonu kullanılır.
//   avatarIcon, color  ESKİ alanlar. Mağazadaki eski sürümler bunları okuduğu için silinmez ve
//                      geçerli tutulur; yeni sürüm yalnız avatarId ve avatarTone alanlarına bakar.
import { AVATAR_ART, AVATAR_TONES } from "../constants/avatarArt";
import type { AvatarArt, AvatarGroup } from "../constants/avatarArt";

export type { AvatarArt, AvatarGroup };

export const DEFAULT_AVATAR_ID = "lina";

const BY_ID = new Map<string, AvatarArt>(AVATAR_ART.map((a) => [a.id, a]));

/** avatarId'si olmayan eski aile üyelerine dağıtılan karakterler. Liste DONDURULMUŞTUR: sırası
 *  değişmez, eleman eklenmez ve çıkarılmaz. Seçim `karma % uzunluk` ile yapıldığı için uzunluk
 *  değişirse eski üyelerin karakteri de değişir. Yeni karakterler yalnız seçicide görünür. */
const FALLBACK_IDS = ["cilek", "limon", "avokado", "karpuz", "yaban-mersini", "kiraz", "brokoli", "domates", "mantar", "yumurta"].filter((id) => BY_ID.has(id));

const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
};

export interface ResolvedAvatar {
    art: AvatarArt;
    toneKey: string;
    /** [zemin, halka, iç gölge] */
    tone: [string, string, string];
}

/** Kayıttaki alanlardan çizilecek karakteri ve zemini bulur. seed: üye kimliği (eski kayıtlar için). */
export function resolveAvatar(avatarId?: string | null, toneKey?: string | null, seed?: string | null): ResolvedAvatar {
    let art = avatarId ? BY_ID.get(avatarId) : undefined;
    if (!art) {
        const eski = seed && seed !== "main_user" && FALLBACK_IDS.length ? BY_ID.get(FALLBACK_IDS[hash(seed) % FALLBACK_IDS.length]) : undefined;
        art = eski ?? BY_ID.get(DEFAULT_AVATAR_ID) ?? AVATAR_ART[0];
    }
    const key = toneKey && AVATAR_TONES[toneKey] ? toneKey : art.t;
    return { art, toneKey: key, tone: AVATAR_TONES[key] };
}

export const AVATAR_TONE_KEYS = Object.keys(AVATAR_TONES);

/** Eski sürümlerin okuduğu `color` alanına yazılacak değer: tonun halka rengi (beyaz simge üstünde okunur). */
export const legacyColorFor = (avatarId?: string | null, toneKey?: string | null) => resolveAvatar(avatarId, toneKey).tone[1];

/** Kullanılmayan karakterlerden rastgele biri (aile üyeleri birbirinden ayrılsın). */
export function randomAvatarId(exclude: (string | null | undefined)[] = []): string {
    const dolu = new Set(exclude.filter(Boolean) as string[]);
    const bos = AVATAR_ART.filter((a) => !dolu.has(a.id));
    const havuz = bos.length ? bos : AVATAR_ART;
    return havuz[Math.floor(Math.random() * havuz.length)].id;
}

export const avatarName = (art: AvatarArt, lang?: string) => (lang?.startsWith("tr") ? art.n[0] : lang?.startsWith("es") ? art.n[2] : art.n[1]);

export const AVATAR_GROUP_ORDER: AvatarGroup[] = ["lina", "meyve", "sebze", "mutfak"];

export { AVATAR_ART, AVATAR_TONES };
