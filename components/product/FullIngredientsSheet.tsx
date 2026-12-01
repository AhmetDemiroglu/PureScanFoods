import React from "react";
import { View, StyleSheet, Dimensions, ScrollView } from "react-native";
import { Text } from "../ui/AppText";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { AppColors } from "../../constants/colors";
import { useTheme } from "../../context/ThemeContext";
import AppBottomSheet from "../ui/AppBottomSheet";

interface FullIngredientsSheetProps {
  visible: boolean;
  onClose: () => void;
  fullText: string;
  source?: string; // "openfoodfacts" | "text" | "pack"
}

/**
 * Taranan ürünün TAM (verbatim) içindekiler metnini gösteren bottomsheet.
 * Kullanıcı AI'ın doğru okuyup okumadığını teyit edebilir.
 * Sürükleme, perde ve animasyon ortak AppBottomSheet'ten gelir; metin kaydırması sürüklemeyle karışmaz.
 */
export default function FullIngredientsSheet({ visible, onClose, fullText, source }: FullIngredientsSheetProps) {
  const { colors, isDark } = useTheme();
  const { t } = useTranslation();
  const screenHeight = Dimensions.get("window").height;
  const styles = createStyles(colors, isDark);
  const sourceLabel =
    source === "openfoodfacts"
      ? t("results.ingredients_full.source_off")
      : source
        ? t("results.ingredients_full.source_pack")
        : "";

  return (
    <AppBottomSheet
      visible={visible}
      onClose={onClose}
      avoidKeyboard={false}
      contentStyle={styles.content}
      header={
        <View style={styles.header}>
          <Ionicons name="document-text-outline" size={18} color={colors.primary} />
          <Text style={styles.title}>{t("results.ingredients_full.title")}</Text>
        </View>
      }
    >
      {!!sourceLabel && <Text style={styles.source}>{sourceLabel}</Text>}
      <ScrollView
        style={{ maxHeight: screenHeight * 0.55 }}
        contentContainerStyle={{ paddingBottom: 16 }}
        showsVerticalScrollIndicator
      >
        <Text selectable style={styles.body}>{fullText}</Text>
      </ScrollView>
    </AppBottomSheet>
  );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
  StyleSheet.create({
    content: { paddingHorizontal: 20 },
    header: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, marginBottom: 4 },
    title: { fontSize: 16, fontWeight: "700", color: colors.text },
    source: { fontSize: 11, color: colors.gray[400], marginBottom: 10 },
    body: { fontSize: 14, lineHeight: 21, color: colors.text },
  });
