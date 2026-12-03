import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Panel hosting/admin klasörüne derlenir ve purescan-foods.web.app/admin altında yayınlanır.
// Firebase web yapılandırması kök .env dosyasındaki EXPO_PUBLIC_FIREBASE_* değerlerinden okunur (tek kaynak).
export default defineConfig({
    base: "/admin/",
    envDir: "..",
    envPrefix: ["VITE_", "EXPO_PUBLIC_FIREBASE_"],
    plugins: [react(), tailwindcss()],
    build: {
        outDir: "../hosting/admin",
        emptyOutDir: true,
        chunkSizeWarningLimit: 1200,
    },
    server: { port: 5183, strictPort: true },
});
