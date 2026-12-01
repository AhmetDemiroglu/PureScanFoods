// Kağıt kolaj kesimi: yanlis-raf rig'indeki kolaj.js'in uygulama içi küçük kopyası
// (hash + deterministik rng + kenarı titretilmiş yol). Çark dilimleri config'e göre çalışma
// anında çizildiği için bu kadarı uygulamada yaşamak zorunda; görünüm Lina sahneleriyle aynı dil.
const D2R = Math.PI / 180;
const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

function hash(str: string): number {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

type Pt = [number, number];

const dPath = (pts: Pt[]) => "M" + pts.map((p) => f1(p[0]) + " " + f1(p[1])).join("L") + "Z";

/** Çokgen kenarını kağıt kesiği gibi titretir; aynı id hep aynı kesimi verir. */
export function cutPath(id: string, pts: Pt[], seg = 8, amt = 0.7): string {
    const r = rng(hash(id));
    let total = 0;
    const L: number[] = [];
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        L.push(d);
        total += d;
    }
    const n = Math.max(6, Math.round(total / seg));
    const out: Pt[] = [];
    let i = 0, acc = 0;
    for (let k = 0; k < n; k++) {
        const tt = Math.max(0, ((k + (r() - 0.5) * 0.5) * total) / n);
        while (i < L.length - 1 && acc + L[i] < tt) acc += L[i++];
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const t = L[i] ? Math.min(1, Math.max(0, (tt - acc) / L[i])) : 0;
        out.push([a[0] + (b[0] - a[0]) * t + (r() - 0.5) * 2 * amt, a[1] + (b[1] - a[1]) * t + (r() - 0.5) * 2 * amt]);
    }
    return dPath(out);
}

/** Elips çevresi nokta dizisi (a0-a1 derece). */
export function ellPts(cx: number, cy: number, rx: number, ry: number, n = 96, a0 = 0, a1 = 360): Pt[] {
    const o: Pt[] = [];
    const full = a1 - a0 >= 360;
    for (let i = 0; i < n; i++) {
        const th = (a0 + ((a1 - a0) * i) / (full ? n : n - 1)) * D2R;
        o.push([cx + rx * Math.cos(th), cy + ry * Math.sin(th)]);
    }
    return o;
}

/** Daire dilimi (pasta): merkez + yay. 0 derece ÜSTTE, saat yönünde. */
export function wedgePts(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number): Pt[] {
    const n = Math.max(6, Math.round((sweepDeg / 360) * 72));
    const o: Pt[] = [[cx, cy]];
    for (let i = 0; i <= n; i++) {
        const th = (startDeg - 90 + (sweepDeg * i) / n) * D2R;
        o.push([cx + r * Math.cos(th), cy + r * Math.sin(th)]);
    }
    return o;
}
