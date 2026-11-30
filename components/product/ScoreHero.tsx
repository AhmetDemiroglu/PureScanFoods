// Sonuç ekranının tek puan alanı: kadran (ürün puanı), altında puanı oluşturan iki bölüm (beslenme, içerik)
// ve besin tablosu okunmadıysa "besin tablosunu ekle" düğmesi. Uyum puanı burada yoktur: aile bölümünde üye üye durur.
import React, { useEffect } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { useTranslation } from "react-i18next";
import { Text } from "../ui/AppText";
import ScoreRing from "../ui/ScoreRing";
import { useTheme } from "../../context/ThemeContext";
import { getScoreColor, getScoreLevel, formatScore } from "../../lib/scoreLevel";
import type { ProductScore } from "../../lib/engine";
import { missingNutrientNames } from "../../lib/engine/display";

interface ScoreHeroProps {
    product: ProductScore;
    /** Besin tablosu ekleme akışı sürüyor. */
    tableBusy?: boolean;
    /** Tablo ekleme sonucunun kısa mesajı (başarı ya da neden okunamadığı). */
    tableMessage?: { text: string; ok: boolean } | null;
    onAddTable?: () => void;
    /** Bölüm çubuklarına dokununca "Puan nasıl hesaplandı" kartını açar. */
    onOpenBreakdown?: () => void;
}

/** Bölüm çubuğu: ad, değer ve değerin bandıyla renklenen ince dolgu. */
function PartMeter({ label, value, sub, delay, onPress }: { label: string; value: number | null; sub: string; delay: number; onPress?: () => void }) {
    const { colors, isDark } = useTheme();
    const reduce = useReducedMotion();
    const target = value == null ? 0 : Math.max(0, Math.min(100, value));
    const fill = useSharedValue(reduce ? target : 0);
    useEffect(() => {
        fill.value = reduce ? target : withDelay(delay, withTiming(target, { duration: 900, easing: Easing.out(Easing.cubic) }));
    }, [target, reduce, delay, fill]);
    const fillStyle = useAnimatedStyle(() => ({ width: `${fill.value}%` }));
    const color = getScoreColor(value);

    return (
        <Pressable
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole={onPress ? "button" : undefined}
            accessibilityLabel={`${label}: ${formatScore(value)}`}
            style={({ pressed }) => [
                styles.meter,
                {
                    backgroundColor: isDark ? "rgba(255,255,255,0.04)" : colors.gray[50],
                    borderColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(42,31,24,0.05)",
                },
                pressed && { transform: [{ scale: 0.98 }] },
            ]}
        >
            <View style={styles.meterTop}>
                <Text upper style={[styles.meterLabel, { color: colors.gray[500] }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                    {label}
                </Text>
                <Text variant="display" style={[styles.meterValue, { color }]} maxFontSizeMultiplier={1.1}>
                    {formatScore(value)}
                </Text>
            </View>
            <View style={[styles.meterTrack, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(42,31,24,0.07)" }]}>
                <Animated.View style={[styles.meterFill, { backgroundColor: color }, fillStyle]} />
            </View>
            <Text style={[styles.meterSub, { color: colors.gray[500] }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                {sub}
            </Text>
        </Pressable>
    );
}

export default function ScoreHero({ product, tableBusy = false, tableMessage, onAddTable, onOpenBreakdown }: ScoreHeroProps) {
    const { t } = useTranslation();
    const { colors, isDark } = useTheme();
    const isSupplement = product.kind === "supplement";
    const level = getScoreLevel(product.score);
    const caption = level === "unknown" ? undefined : t(`results.level.${level}`);
    // Besin tablosunun üç durumu (lib/engine TableState):
    // 1) Hiç okunmadı: "Besin tablosunu ekle" düğmesi. 2) Hepsi okundu: düğme yok.
    // 3) Okundu ama zorunlu bir değer tabloda yok: "ekle" denmez; eksik değerin adı yazar, yanında "Değiştir" durur.
    const open = !isSupplement && (product.confidence === "estimated" || product.confidence === "unknown");
    const table = product.table;
    const showNote = open && table.fromLabel;
    const canAddTable = open && !table.fromLabel && !!onAddTable;
    // Eksik değerin tahmini de yoksa puan hesaplanamaz: not "tahmin kullanıldı" demez, neyin eksik olduğunu söyler.
    const blocked = product.confidence === "unknown" && table.absent.length > 0;
    const lacking = blocked ? table.absent : table.missing;
    const few = lacking.length <= 2 && (blocked || table.state === "partial");
    const noteTitle = few
        ? t(lacking.length === 1 ? "results.hero.table_missing_one" : "results.hero.table_missing_many", { items: missingNutrientNames(lacking, t) })
        : t("results.hero.table_missing_most");
    const one = few && lacking.length === 1;
    const noteSub = blocked
        ? t(one ? "results.hero.table_blocked_sub_one" : "results.hero.table_blocked_sub_many")
        : t(one ? "results.hero.table_missing_sub_one" : "results.hero.table_missing_sub_many");

    // "tahmini" yalnız hiçbir değer ölçülmemişken yazar; tablo okunduysa eksik değer notta adıyla durur.
    const nutritionSub = product.nutriscore
        ? `Nutri-Score ${product.nutriscore.grade}${product.confidence === "estimated" && table.state === "none" ? ` · ${t("results.hero.estimated")}` : ""}`
        : t("results.hero.unknown");
    const ingredientSub = product.nova != null ? `NOVA ${product.nova}` : t("results.hero.unknown");

    return (
        <View style={styles.wrap}>
            <ScoreRing
                variant="dial"
                score={product.score}
                centerLabel={isSupplement ? t("results.ring.supplement") : undefined}
                caption={caption}
                label={t("results.ring.safety")}
                size={204}
                strokeWidth={15}
                type="safety"
                arcDegrees={250}
                showOutOf
            />

            {!isSupplement && product.confidence !== "legacy" && (
                <View style={styles.meters}>
                    <PartMeter
                        label={t("results.hero.nutrition")}
                        value={product.parts.nutrition}
                        sub={nutritionSub}
                        delay={250}
                        onPress={onOpenBreakdown}
                    />
                    <PartMeter
                        label={t("results.hero.ingredient")}
                        value={product.parts.ingredient}
                        sub={ingredientSub}
                        delay={400}
                        onPress={onOpenBreakdown}
                    />
                </View>
            )}

            {canAddTable && (
                <Pressable
                    onPress={onAddTable}
                    disabled={tableBusy}
                    accessibilityRole="button"
                    style={({ pressed }) => [
                        styles.cta,
                        {
                            backgroundColor: colors.primary + (isDark ? "24" : "12"),
                            borderColor: colors.primary + (isDark ? "55" : "38"),
                        },
                        pressed && { transform: [{ scale: 0.98 }] },
                    ]}
                >
                    <View style={[styles.ctaIcon, { backgroundColor: colors.primary }]}>
                        {tableBusy ? <ActivityIndicator size="small" color="#FFF" /> : <Ionicons name="camera" size={16} color="#FFF" />}
                    </View>
                    <View style={styles.ctaText}>
                        <Text style={[styles.ctaTitle, { color: colors.text }]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
                            {tableBusy ? t("results.hero.reading") : t("results.hero.add_table")}
                        </Text>
                        <Text style={[styles.ctaSub, { color: colors.gray[500] }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.15}>
                            {t("results.hero.add_table_sub")}
                        </Text>
                    </View>
                    {!tableBusy && <Ionicons name="chevron-forward" size={16} color={colors.gray[400]} />}
                </Pressable>
            )}

            {showNote && (
                <Pressable
                    onPress={onAddTable}
                    disabled={!onAddTable || tableBusy}
                    accessibilityRole={onAddTable ? "button" : undefined}
                    accessibilityLabel={`${noteTitle}. ${noteSub}${onAddTable ? `. ${t("results.hero.replace_table")}` : ""}`}
                    style={({ pressed }) => [
                        styles.cta,
                        {
                            backgroundColor: isDark ? "rgba(255,255,255,0.04)" : colors.gray[50],
                            borderColor: isDark ? "rgba(255,255,255,0.06)" : "rgba(42,31,24,0.05)",
                        },
                        pressed && { transform: [{ scale: 0.98 }] },
                    ]}
                >
                    <View style={[styles.ctaIcon, { backgroundColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(42,31,24,0.07)" }]}>
                        {tableBusy
                            ? <ActivityIndicator size="small" color={colors.gray[500]} />
                            : <Ionicons name="information" size={17} color={colors.gray[500]} />}
                    </View>
                    <View style={styles.ctaText}>
                        <Text style={[styles.ctaTitle, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.15}>
                            {tableBusy ? t("results.hero.reading") : noteTitle}
                        </Text>
                        <Text style={[styles.ctaSub, { color: colors.gray[500] }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} maxFontSizeMultiplier={1.15}>
                            {noteSub}
                        </Text>
                    </View>
                    {!!onAddTable && !tableBusy && (
                        <Text style={[styles.noteAction, { color: colors.primary }]} maxFontSizeMultiplier={1.15}>
                            {t("results.hero.replace_table")}
                        </Text>
                    )}
                </Pressable>
            )}

            {!!tableMessage && (
                <Text style={[styles.message, { color: tableMessage.ok ? colors.success : colors.warning }]} maxFontSizeMultiplier={1.2}>
                    {tableMessage.text}
                </Text>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { alignItems: "center", gap: 14 },
    meters: { flexDirection: "row", gap: 10, alignSelf: "stretch" },
    meter: { flex: 1, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10 },
    meterTop: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8 },
    meterLabel: { fontSize: 10, fontWeight: "700", letterSpacing: 0.9, flexShrink: 1, paddingBottom: 3 },
    meterValue: { fontSize: 22, lineHeight: 26, letterSpacing: -0.3 },
    meterTrack: { height: 6, borderRadius: 3, marginTop: 6, overflow: "hidden" },
    meterFill: { height: 6, borderRadius: 3 },
    meterSub: { fontSize: 11, fontWeight: "600", marginTop: 6 },
    cta: { flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "stretch", borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
    ctaIcon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
    ctaText: { flex: 1 },
    ctaTitle: { fontSize: 14, fontWeight: "700" },
    ctaSub: { fontSize: 12, marginTop: 1 },
    noteAction: { fontSize: 13, fontWeight: "700" },
    message: { fontSize: 12, lineHeight: 17, textAlign: "center", alignSelf: "stretch", paddingHorizontal: 8 },
});
