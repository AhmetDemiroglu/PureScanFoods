// Sonuç ekranından hata bildirimi. Görünüm ReviewPromptModal düzenini izler.
// Gönderim çağıranın işidir (onSubmit): pencere yalnız sebep, not ve durum gösterir.
import React, { useEffect, useMemo, useState } from "react";
import { View, Modal, Pressable, StyleSheet, TextInput, KeyboardAvoidingView, Platform, ActivityIndicator, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { Text } from "../ui/AppText";
import { AppColors } from "../../constants/colors";
import { FONT_SCALE_CAP } from "../../constants/design";
import { useTheme } from "../../context/ThemeContext";
import * as haptics from "../../lib/haptics";
import type { FeedbackReason, FeedbackOutcome } from "../../lib/feedback";

export const FEEDBACK_NOTE_MAX = 1000;
const REASONS: FeedbackReason[] = ["type", "ingredients", "score", "other"];

interface FeedbackModalProps {
    visible: boolean;
    onClose: () => void;
    onSubmit: (reason: FeedbackReason | null, note: string) => Promise<FeedbackOutcome>;
}

export default function FeedbackModal({ visible, onClose, onSubmit }: FeedbackModalProps) {
    const { t } = useTranslation();
    const { colors, isDark } = useTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const insets = useSafeAreaInsets();
    const [reason, setReason] = useState<FeedbackReason | null>(null);
    const [note, setNote] = useState("");
    const [state, setState] = useState<"edit" | "sending" | "sent">("edit");
    const [error, setError] = useState<string | null>(null);

    // Kapanınca bir sonraki açılış için sıfırla (fade biterken titreme olmasın).
    useEffect(() => {
        if (!visible) {
            const id = setTimeout(() => {
                setReason(null);
                setNote("");
                setState("edit");
                setError(null);
            }, 250);
            return () => clearTimeout(id);
        }
    }, [visible]);

    const send = async () => {
        if (state === "sending") return;
        haptics.impactLight();
        setError(null);
        setState("sending");
        const outcome = await onSubmit(reason, note.trim().slice(0, FEEDBACK_NOTE_MAX));
        if (outcome === "ok") {
            haptics.success();
            setState("sent");
        } else {
            setState("edit");
            setError(t(outcome === "limit" ? "feedback.limit" : "feedback.error"));
        }
    };

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
                <View style={[styles.overlay, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
                    {/* Arka plana dokunmak kapatmaz: yazılan not kazara silinmesin (ReviewPromptModal ile aynı). */}
                    <View style={styles.backdrop} />
                    <View style={styles.container}>
                        {state === "sent" ? (
                            <>
                                <View style={[styles.iconCircle, { backgroundColor: colors.success + "15" }]}>
                                    <Ionicons name="checkmark-circle" size={30} color={colors.success} />
                                </View>
                                <Text style={styles.title}>{t("feedback.sent")}</Text>
                                <Text style={styles.subtitle}>{t("feedback.thanks")}</Text>
                                <Pressable style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]} onPress={onClose}>
                                    <Text style={styles.primaryBtnText}>{t("feedback.close")}</Text>
                                </Pressable>
                            </>
                        ) : (
                            <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} bounces={false}>
                                <View style={styles.iconCircle}>
                                    <Ionicons name="chatbubble-ellipses" size={28} color={colors.primary} />
                                </View>
                                <Text style={styles.title}>{t("feedback.title")}</Text>
                                <Text style={styles.subtitle}>{t("feedback.subtitle")}</Text>

                                <Text upper style={styles.label}>{t("feedback.reasonLabel")}</Text>
                                <View style={styles.chips}>
                                    {REASONS.map((r) => {
                                        const active = reason === r;
                                        return (
                                            <Pressable
                                                key={r}
                                                onPress={() => {
                                                    haptics.selection();
                                                    setReason(active ? null : r);
                                                }}
                                                style={[styles.chip, active && { backgroundColor: colors.primary + "18", borderColor: colors.primary }]}
                                                accessibilityRole="button"
                                                accessibilityState={{ selected: active }}
                                            >
                                                <Text style={[styles.chipText, active && { color: colors.primary }]}>{t(`feedback.reasons.${r}`)}</Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>

                                <View style={[styles.inputBox, { backgroundColor: colors.gray[50], borderColor: colors.gray[200] }]}>
                                    <TextInput
                                        maxFontSizeMultiplier={FONT_SCALE_CAP}
                                        style={[styles.textInput, { color: colors.text }]}
                                        placeholder={t("feedback.notePlaceholder")}
                                        placeholderTextColor={colors.gray[400]}
                                        multiline
                                        textAlignVertical="top"
                                        maxLength={FEEDBACK_NOTE_MAX}
                                        value={note}
                                        onChangeText={setNote}
                                        editable={state !== "sending"}
                                    />
                                </View>
                                <Text style={styles.privacy}>{t("feedback.privacy")}</Text>
                                {error ? <Text style={[styles.privacy, { color: colors.error }]}>{error}</Text> : null}

                                <Pressable
                                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed, state === "sending" && { opacity: 0.7 }]}
                                    onPress={send}
                                    disabled={state === "sending"}
                                >
                                    {state === "sending" ? <ActivityIndicator color="#FFF" /> : <Ionicons name="send" size={15} color="#FFF" />}
                                    <Text style={styles.primaryBtnText}>{t(state === "sending" ? "feedback.sending" : "feedback.send")}</Text>
                                </Pressable>
                                <Pressable
                                    style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                                    onPress={onClose}
                                    disabled={state === "sending"}
                                >
                                    <Text style={styles.secondaryBtnText}>{t("feedback.cancel")}</Text>
                                </Pressable>
                            </ScrollView>
                        )}
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        overlay: { flex: 1, justifyContent: "center", alignItems: "center" },
        backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.5)" },
        container: {
            width: "88%",
            maxWidth: 400,
            maxHeight: "100%",
            backgroundColor: colors.card,
            borderRadius: 20,
            padding: 24,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 10,
            shadowColor: "#000",
            shadowOpacity: isDark ? 0.35 : 0.15,
            shadowRadius: 20,
        },
        iconCircle: {
            width: 64,
            height: 64,
            borderRadius: 20,
            alignSelf: "center",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.primary + "15",
            marginBottom: 16,
        },
        title: { fontSize: 19, fontWeight: "700", color: colors.secondary, textAlign: "center", marginBottom: 8 },
        subtitle: { fontSize: 13, color: colors.gray[500], lineHeight: 20, textAlign: "center", marginBottom: 18 },
        label: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, color: colors.gray[500], marginBottom: 8 },
        chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
        chip: {
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.gray[200],
            backgroundColor: colors.gray[50],
        },
        chipText: { fontSize: 13, fontWeight: "600", color: colors.gray[600] },
        inputBox: { borderRadius: 16, borderWidth: 1, height: 112 },
        textInput: { flex: 1, fontSize: 15, padding: 14, fontFamily: "Inter-Regular" },
        privacy: { fontSize: 11.5, lineHeight: 16, color: colors.gray[400], marginTop: 8 },
        primaryBtn: {
            flexDirection: "row",
            gap: 8,
            height: 52,
            borderRadius: 14,
            backgroundColor: colors.primary,
            alignItems: "center",
            justifyContent: "center",
            marginTop: 16,
            marginBottom: 10,
        },
        primaryBtnText: { fontSize: 15, fontWeight: "700", color: "#FFF" },
        secondaryBtn: { height: 48, borderRadius: 14, backgroundColor: colors.gray[100], alignItems: "center", justifyContent: "center" },
        secondaryBtnText: { fontSize: 14, fontWeight: "600", color: colors.gray[600] },
        pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
    });
