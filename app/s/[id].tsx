// Paylaşılan sonuç bağlantısı: https://purescan-foods.web.app/s/<ad>-<kod> ya da purescanfoods://s/<kod>.
// Veriyi okur, sonuç ekranını yalnız görüntüleme modunda açar. Tarama sayılmaz, geçmişe kaydedilmez.
import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "../../components/ui/AppText";
import BrandLogo from "../../components/brand/BrandLogo";
import { useTheme } from "../../context/ThemeContext";
import { TempStore } from "../../lib/tempStore";
import { fetchSharedResult } from "../../lib/share";
import { shareCodeFrom } from "../../lib/sharePayload";

type State = "loading" | "not_found" | "invalid" | "error";

export default function SharedResultScreen() {
    const { id } = useLocalSearchParams();
    const router = useRouter();
    const { t } = useTranslation();
    const { colors } = useTheme();
    const [state, setState] = useState<State>("loading");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let alive = true;
        const code = shareCodeFrom(id);
        if (!code) {
            setState("not_found");
            return;
        }
        setState("loading");
        fetchSharedResult(code).then((res) => {
            if (!alive) return;
            if (!res.ok) {
                setState(res.reason === "network" ? "error" : res.reason);
                return;
            }
            TempStore.setResult(res.data, "", { source: "shared", shareUrl: res.url });
            router.replace({ pathname: "/product-result", params: { viewMode: "shared" } });
        });
        return () => {
            alive = false;
        };
    }, [id, attempt]);

    const goHome = () => router.replace("/");

    if (state === "loading") {
        return (
            <View style={[styles.wrap, { backgroundColor: colors.surface }]}>
                <BrandLogo variant="mark" size={72} />
                <ActivityIndicator size="small" color={colors.primary} style={styles.spinner} />
                <Text style={[styles.body, { color: colors.gray[500] }]}>{t("results.shared.loading")}</Text>
            </View>
        );
    }

    const isError = state === "error";
    return (
        <View style={[styles.wrap, { backgroundColor: colors.surface }]}>
            <Ionicons name={isError ? "cloud-offline-outline" : "link-outline"} size={44} color={colors.gray[400]} />
            <Text variant="display" style={[styles.title, { color: colors.text }]}>
                {t(isError ? "results.shared.error_title" : state === "invalid" ? "results.shared.error_title" : "results.shared.not_found_title")}
            </Text>
            <Text style={[styles.body, { color: colors.gray[500] }]}>
                {t(isError ? "results.shared.error_body" : state === "invalid" ? "results.shared.invalid_body" : "results.shared.not_found_body")}
            </Text>
            {isError && (
                <TouchableOpacity style={[styles.btn, { backgroundColor: colors.primary }]} onPress={() => setAttempt((n) => n + 1)} activeOpacity={0.8}>
                    <Text style={styles.btnText}>{t("common.tryAgain")}</Text>
                </TouchableOpacity>
            )}
            <TouchableOpacity style={styles.link} onPress={goHome} activeOpacity={0.7}>
                <Text style={[styles.linkText, { color: colors.primary }]}>{t("results.shared.home")}</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 10 },
    spinner: { marginTop: 18 },
    title: { fontSize: 22, textAlign: "center", marginTop: 8 },
    body: { fontSize: 14, lineHeight: 20, textAlign: "center" },
    btn: { marginTop: 14, paddingVertical: 12, paddingHorizontal: 26, borderRadius: 14 },
    btnText: { color: "#FFF", fontWeight: "700", fontSize: 15 },
    link: { marginTop: 6, padding: 10 },
    linkText: { fontWeight: "700", fontSize: 14 },
});
