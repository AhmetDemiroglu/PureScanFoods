// Listelerdeki puan rozetinin içi: sayı, bilinmiyorsa "?", takviyede sayı yerine kapsül simgesi.
// Geçmiş çekmecesi, son tarama şeridi, Guru seçici, karşılaştırma seçicisi ve Guru ürün kartı bunu kullanır.
import React from "react";
import type { StyleProp, TextStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Text } from "./AppText";
import { formatScore } from "../../lib/scoreLevel";

interface ScoreValueProps {
    score: number | null | undefined;
    /** Takviye edici gıda: puanlanmaz, simge gösterilir. */
    supplement?: boolean;
    style?: StyleProp<TextStyle>;
    /** Simgenin boyutu ve rengi (yazı rengiyle aynı verilmeli). */
    iconSize?: number;
    color?: string;
    maxFontSizeMultiplier?: number;
}

export default function ScoreValue({ score, supplement, style, iconSize = 13, color = "#FFF", maxFontSizeMultiplier }: ScoreValueProps) {
    const { t } = useTranslation();
    if (supplement) {
        return <Ionicons name="medical" size={iconSize} color={color} accessibilityLabel={t("results.ring.supplement")} />;
    }
    return <Text style={style} maxFontSizeMultiplier={maxFontSizeMultiplier}>{formatScore(score)}</Text>;
}
