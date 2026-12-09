// Profil resmi seçici: büyük önizleme, zemin tonu şeridi, gruplara ayrılmış karakter ızgarası.
// Eski "renk + simge" oluşturucunun yerini alır. Seçim anında onChange ile bildirilir (önizleme
// canlıdır); kaydetme kararı çağıran ekrandadır. Ortak AppBottomSheet kabuğunu kullanır.
import React, { useMemo, useState } from "react";
import { Dimensions, FlatList, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import AppBottomSheet from "../ui/AppBottomSheet";
import Avatar from "../ui/Avatar";
import { Text } from "../ui/AppText";
import { AppColors } from "../../constants/colors";
import { Radii } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import * as haptics from "../../lib/haptics";
import {
  AVATAR_ART,
  AVATAR_GROUP_ORDER,
  AVATAR_TONE_KEYS,
  AVATAR_TONES,
  AvatarArt,
  AvatarGroup,
  avatarName,
  randomAvatarId,
  resolveAvatar,
} from "../../lib/avatars";

export interface AvatarChoice {
  avatarId: string;
  /** null: karakterin kendi zemin tonu. */
  avatarTone: string | null;
}

interface AvatarPickerSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Önizlemenin altında görünen ad. */
  name?: string | null;
  avatarId?: string | null;
  tone?: string | null;
  /** Üye kimliği: eski kayıtta görünen karakterin seçili gelmesi için. */
  seed?: string | null;
  /** Ailede kullanılan diğer karakterler: "Rastgele" bunlardan kaçınır. */
  taken?: (string | null | undefined)[];
  onChange: (next: AvatarChoice) => void;
}

const COLUMNS = 4;
const GAP = 10;
const PAD = 20;

type Filter = "all" | AvatarGroup;

export default function AvatarPickerSheet({ visible, onClose, name, avatarId, tone, seed, taken, onChange }: AvatarPickerSheetProps) {
  const { colors, isDark } = useTheme();
  const { t, i18n } = useTranslation();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [filter, setFilter] = useState<Filter>("all");

  const current = resolveAvatar(avatarId, tone, seed);
  const win = Dimensions.get("window");
  const sheetW = Math.min(win.width, 560);
  const cell = Math.floor((sheetW - PAD * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const itemSize = Math.min(cell - 12, 72);
  // Izgara kendi içinde kayar; sayfa küçük ekranda da ekranı aşmaz.
  const gridH = Math.max(cell + 20, Math.min(Math.round(win.height * 0.36), (cell + 16) * 4));

  const groups = useMemo(() => AVATAR_GROUP_ORDER.filter((g) => AVATAR_ART.some((a) => a.g === g)), []);
  const data = useMemo(() => (filter === "all" ? AVATAR_ART : AVATAR_ART.filter((a) => a.g === filter)), [filter]);

  const pick = (art: AvatarArt) => {
    haptics.selection();
    // Yeni karakter kendi tonuyla gelir; ton şeridi sonradan değiştirir.
    onChange({ avatarId: art.id, avatarTone: null });
  };
  const pickTone = (key: string) => {
    haptics.selection();
    onChange({ avatarId: current.art.id, avatarTone: key === current.art.t ? null : key });
  };
  const random = () => {
    haptics.impactLight();
    onChange({ avatarId: randomAvatarId([...(taken ?? []), current.art.id]), avatarTone: null });
  };

  return (
    <AppBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={false}
      header={
        <View style={styles.header}>
          <Text variant="display" style={styles.title} numberOfLines={1}>
            {t("nutrition.avatar.title")}
          </Text>
          <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t("common.close", "Close")}>
            <Ionicons name="checkmark" size={18} color={colors.primary} />
          </Pressable>
        </View>
      }
    >
      {/* Önizleme: seçim anında burada görünür. Üst boşluk taşan yaprak ve şapka içindir. */}
      <View style={styles.hero}>
        <Avatar avatarId={current.art.id} tone={current.toneKey} size={96} />
        <View style={styles.heroInfo}>
          {!!name && (
            <Text style={styles.heroName} numberOfLines={1}>
              {name}
            </Text>
          )}
          <Text style={styles.heroArt} numberOfLines={1}>
            {avatarName(current.art, i18n.language)}
          </Text>
          <Pressable style={({ pressed }) => [styles.randomBtn, pressed && styles.pressed]} onPress={random} accessibilityRole="button">
            <MaterialCommunityIcons name="dice-5" size={15} color={colors.primary} />
            <Text style={styles.randomText} numberOfLines={1}>
              {t("nutrition.avatar.random")}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Zemin tonu */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toneRow}>
        {AVATAR_TONE_KEYS.map((key) => {
          const [bg, ring] = AVATAR_TONES[key];
          const selected = key === current.toneKey;
          return (
            <Pressable
              key={key}
              onPress={() => pickTone(key)}
              hitSlop={4}
              style={[styles.toneOuter, selected && { borderColor: colors.primary }]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={t("nutrition.avatar.background")}
            >
              <View style={[styles.toneDot, { backgroundColor: bg, borderColor: ring }]} />
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Grup süzgeci */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {(["all", ...groups] as Filter[]).map((key) => {
          const selected = filter === key;
          return (
            <Pressable
              key={key}
              onPress={() => {
                haptics.selection();
                setFilter(key);
              }}
              style={[styles.chip, selected && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextActive]} numberOfLines={1}>
                {t(`nutrition.avatar.groups.${key}`)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <FlatList
        key={filter}
        data={data}
        keyExtractor={(a) => a.id}
        numColumns={COLUMNS}
        style={{ height: gridH }}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={{ gap: GAP }}
        showsVerticalScrollIndicator={false}
        initialNumToRender={16}
        windowSize={5}
        renderItem={({ item }) => {
          const selected = item.id === current.art.id;
          return (
            <Pressable
              onPress={() => pick(item)}
              style={({ pressed }) => [styles.cell, { width: cell, height: cell + 14 }, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={avatarName(item, i18n.language)}
            >
              {selected && (
                <View
                  style={[
                    styles.selRing,
                    { width: itemSize + 10, height: itemSize + 10, borderRadius: (itemSize + 10) / 2, borderColor: colors.primary },
                  ]}
                />
              )}
              <Avatar avatarId={item.id} tone={selected ? current.toneKey : null} size={itemSize} />
              {selected && (
                <View style={[styles.selCheck, { backgroundColor: colors.primary, borderColor: colors.card }]}>
                  <Ionicons name="checkmark" size={11} color="#FFF" />
                </View>
              )}
            </Pressable>
          );
        }}
      />
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: PAD, paddingBottom: 6 },
    title: { flex: 1, minWidth: 0, fontSize: 20, lineHeight: 25, color: colors.text },
    closeBtn: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: isDark ? "rgba(255,139,61,0.16)" : "#FFF1E4",
    },
    pressed: { opacity: 0.75, transform: [{ scale: 0.96 }] },

    hero: { flexDirection: "row", alignItems: "center", gap: 18, paddingHorizontal: PAD, paddingTop: 30, paddingBottom: 14 },
    heroInfo: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 2 },
    heroName: { fontSize: 18, lineHeight: 23, fontWeight: "700", color: colors.text },
    heroArt: { fontSize: 13, lineHeight: 18, color: colors.textMuted },
    randomBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      marginTop: 8,
      paddingVertical: 7,
      paddingHorizontal: 12,
      borderRadius: Radii.pill,
      backgroundColor: isDark ? "rgba(255,139,61,0.14)" : "#FFF1E4",
    },
    randomText: { fontSize: 13, fontWeight: "700", color: colors.primary },

    toneRow: { paddingHorizontal: PAD - 3, gap: 4, paddingVertical: 4 },
    toneOuter: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: "transparent",
    },
    toneDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 3 },

    chipRow: { paddingHorizontal: PAD, gap: 8, paddingTop: 10, paddingBottom: 6 },
    chip: {
      paddingVertical: 7,
      paddingHorizontal: 14,
      borderRadius: Radii.pill,
      borderWidth: 1,
      borderColor: colors.gray[200],
      backgroundColor: colors.card,
    },
    chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    chipText: { fontSize: 13, fontWeight: "600", color: colors.textMuted },
    chipTextActive: { color: "#FFF" },

    grid: { paddingHorizontal: PAD, paddingTop: 6, paddingBottom: 10 },
    // Hücrenin üst boşluğu taşan parçalar içindir: karakter bir üst satıra değmez.
    cell: { alignItems: "center", justifyContent: "flex-end", paddingBottom: 6 },
    selRing: { position: "absolute", bottom: 1, borderWidth: 2.5 },
    selCheck: {
      position: "absolute",
      right: 4,
      bottom: 2,
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
    },
  });
