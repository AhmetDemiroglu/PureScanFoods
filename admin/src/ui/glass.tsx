import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/* Cam yüzey. Kırılma, kapsülün yuvarlatılmış dikdörtgen SDF'inden üretilen bir yer değiştirme haritasıyla
 * backdrop-filter: url(#filtre) üzerinden yapılır (yalnız Chromium). Merkez düz kalır, bükülme dar kenar
 * bandında yoğunlaşır. Desteklemeyen tarayıcıda buzlu cam kalır. */
const EDGE_BAND = 14;
const EDGE_POWER = 3.2;
const LENS_SCALE = 48;

function buildMap(w: number, h: number, radius: number): string {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const img = ctx.createImageData(w, h);
    const r = Math.min(radius, w / 2, h / 2);
    const hw = w / 2;
    const hh = h / 2;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            // Merkeze göre konum ve yuvarlatılmış dikdörtgen işaretli uzaklığı (içeride negatif).
            const px = x + 0.5 - hw;
            const py = y + 0.5 - hh;
            const qx = Math.abs(px) - (hw - r);
            const qy = Math.abs(py) - (hh - r);
            const ox = Math.max(qx, 0);
            const oy = Math.max(qy, 0);
            const dist = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
            // Dışa bakan normal.
            let nx = 0;
            let ny = 0;
            if (qx > 0 && qy > 0) {
                const len = Math.hypot(ox, oy) || 1;
                nx = (ox / len) * Math.sign(px);
                ny = (oy / len) * Math.sign(py);
            } else if (qx > qy) nx = Math.sign(px);
            else ny = Math.sign(py);
            const inside = Math.min(Math.max(-dist, 0), EDGE_BAND);
            const t = 1 - inside / EDGE_BAND;
            const push = Math.pow(t, EDGE_POWER);
            const i = (y * w + x) * 4;
            img.data[i] = Math.round(128 + nx * push * 127);
            img.data[i + 1] = Math.round(128 + ny * push * 127);
            img.data[i + 2] = 128;
            img.data[i + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
}

const supportsLens = typeof CSS !== "undefined" && CSS.supports("backdrop-filter", "url(#x)");

export function Glass({ children, className = "", radius = 26, tone, style }: { children: ReactNode; className?: string; radius?: number; tone?: "dense"; style?: CSSProperties }) {
    const ref = useRef<HTMLDivElement>(null);
    const id = useId().replace(/[^a-zA-Z0-9]/g, "");
    const [map, setMap] = useState<{ url: string; w: number; h: number } | null>(null);

    const measure = () => {
        const el = ref.current;
        if (!el || !supportsLens) return;
        const w = Math.round(el.offsetWidth);
        const h = Math.round(el.offsetHeight);
        if (w < 8 || h < 8) return;
        setMap((prev) => (prev && prev.w === w && prev.h === h ? prev : { url: buildMap(w, h, radius), w, h }));
    };

    useLayoutEffect(measure, [radius]);
    useEffect(() => {
        const el = ref.current;
        if (!el || !supportsLens) return;
        let raf = 0;
        const ro = new ResizeObserver(() => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(measure);
        });
        ro.observe(el);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [radius]);

    return (
        <div ref={ref} className={`glass ${className}`} data-lens={map ? "1" : "0"} data-tone={tone} style={{ borderRadius: radius, ...style }}>
            {map && (
                <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden>
                    <filter id={`lens${id}`} x="0" y="0" width={map.w} height={map.h} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
                        <feImage href={map.url} x="0" y="0" width={map.w} height={map.h} result="m" preserveAspectRatio="none" />
                        <feDisplacementMap in="SourceGraphic" in2="m" scale={LENS_SCALE} xChannelSelector="R" yChannelSelector="G" />
                    </filter>
                </svg>
            )}
            <div className="glass-base" />
            <div className="glass-refract" style={{ backdropFilter: map ? `url(#lens${id}) brightness(1.03)` : "none" }} />
            <div className="glass-shine" />
            {children}
        </div>
    );
}
