// Node test koşucusu için çözümleyici: Metro'nun uzantısız içe aktarımlarını (./facts) .ts dosyasına çevirir.
export async function resolve(specifier, context, next) {
    try {
        return await next(specifier, context);
    } catch (err) {
        const relative = specifier.startsWith(".") || specifier.startsWith("/");
        if (relative && !/\.[cm]?[jt]sx?$|\.json$/.test(specifier)) {
            for (const ext of [".ts", ".tsx", "/index.ts"]) {
                try {
                    return await next(specifier + ext, context);
                } catch {}
            }
        }
        throw err;
    }
}
