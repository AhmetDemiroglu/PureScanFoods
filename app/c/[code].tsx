// Kampanya derin bağlantısı: https://purescan-foods.web.app/c/<KOD> ya da purescanfoods://c/<KOD>.
// Ana sekmelere dönüp kod penceresini kod uygulanmış halde açar; doğrulamayı pencere kendisi yapar.
// Kod girmeyen kullanıcının akışı değişmez: bu ekran yalnız bağlantıyla açılır.
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useTheme } from "../../context/ThemeContext";
import PromoCodeSheet from "../../components/ui/PromoCodeSheet";
import { normalizeCampaignCode } from "../../lib/campaignCode";

export default function CampaignLinkScreen() {
    const { code } = useLocalSearchParams();
    const router = useRouter();
    const { colors } = useTheme();
    const [visible, setVisible] = useState(true);
    const normalized = normalizeCampaignCode(typeof code === "string" ? code : "") || "";

    const leave = () => {
        setVisible(false);
        router.replace("/");
    };

    return (
        <View style={[styles.root, { backgroundColor: colors.surface }]}>
            <PromoCodeSheet visible={visible} onClose={leave} initialCode={normalized} />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { flex: 1 },
});
