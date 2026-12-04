// Android'de galeri penceresi bazen açılamaz: "Attempting to launch an unregistered ActivityResultLauncher".
// Etkinlik yeniden oluşturulduktan hemen sonra (ekran döndürme, tema değişimi) olur, kısa bir beklemeden sonra
// ikinci deneme genelde açılır. Yalnız bu hata bir kez yeniden denenir; başka hatalar olduğu gibi fırlatılır.
// SAF modül: React Native'e bağlı değil (testte doğrudan çalışır).

const RETRYABLE = /unregistered ActivityResultLauncher/i;

export function isPickerLaunchError(error: unknown): boolean {
    return RETRYABLE.test(String((error as { message?: unknown } | null)?.message ?? error ?? ""));
}

export async function withPickerRetry<T>(launch: () => Promise<T>, waitMs = 450): Promise<T> {
    try {
        return await launch();
    } catch (error) {
        if (!isPickerLaunchError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        return await launch();
    }
}
