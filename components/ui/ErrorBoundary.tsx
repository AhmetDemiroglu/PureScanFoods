import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import i18n from "../../lib/i18n";
import { reportError } from "../../lib/telemetry";

interface State {
  failed: boolean;
}

/** Çizim sırasında oluşan hatayı yakalar: hata kaydedilir, boş ekran yerine yeniden deneme ekranı gösterilir.
 * Tema sağlayıcısının üstünde durduğu için renkler sabittir (uygulamanın açık teması). */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    void reportError("fatal", error, { fatal: true, detail: { componentStack: String(info?.componentStack || "").slice(0, 600) } });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.root}>
        <Text style={styles.title}>{i18n.t("errors.crashTitle")}</Text>
        <Text style={styles.body}>{i18n.t("errors.crashBody")}</Text>
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => this.setState({ failed: false })}>
          <Text style={styles.buttonText}>{i18n.t("errors.crashRetry")}</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28, backgroundColor: "#FFFAF5" },
  title: { fontSize: 22, fontWeight: "700", color: "#1F1611", textAlign: "center" },
  body: { marginTop: 10, fontSize: 15, lineHeight: 22, color: "#76675A", textAlign: "center" },
  button: { marginTop: 24, height: 48, paddingHorizontal: 28, borderRadius: 14, backgroundColor: "#F2600C", alignItems: "center", justifyContent: "center" },
  buttonText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
});
