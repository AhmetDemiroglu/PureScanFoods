// SVG düzleştirici: g transform zincirlerini (translate/rotate/scale) path ve elips geometrisine
// uygular; çıktı transformsuz düz elemanlardır (react-native-svg her sürümde sorunsuz çizer).
export function duzlestir(svgIc) {
    const I = [1, 0, 0, 1, 0, 0];
    const mul = (a, b) => [
        a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
        a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
        a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
    ];
    const pt = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
    const parseT = (s) => {
        let m = I;
        for (const [, fn, args] of s.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)) {
            const a = args.trim().split(/[\s,]+/).map(Number);
            if (fn === "translate") m = mul(m, [1, 0, 0, 1, a[0], a[1] || 0]);
            else if (fn === "scale") m = mul(m, [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0]);
            else { const r = (a[0] * Math.PI) / 180, c = Math.cos(r), si = Math.sin(r); m = mul(m, [c, si, -si, c, 0, 0]); }
        }
        return m;
    };
    const f1 = (n) => (Math.round(n * 10) / 10).toString();
    const out = [];
    const stack = [I];
    const tokens = svgIc.match(/<[^>]+>/g) || [];
    for (const tok of tokens) {
        const m = stack[stack.length - 1];
        if (tok.startsWith("<g")) {
            const t = tok.match(/transform="([^"]*)"/);
            stack.push(t ? mul(m, parseT(t[1])) : m);
        } else if (tok.startsWith("</g")) {
            stack.pop();
        } else if (tok.startsWith("<path")) {
            const d = tok.match(/ d="([^"]*)"/)[1];
            const nd = d.replace(/([ML])([-\d.]+) ([-\d.]+)/g, (_, c, x, y) => {
                const [nx, ny] = pt(m, Number(x), Number(y));
                return `${c}${f1(nx)} ${f1(ny)}`;
            });
            out.push(tok.replace(/ d="[^"]*"/, ` d="${nd}"`));
        } else if (tok.startsWith("<circle") || tok.startsWith("<ellipse")) {
            const num = (ad) => Number((tok.match(new RegExp(` ${ad}="([^"]*)"`)) || [0, 0])[1]);
            const cx = num("cx"), cy = num("cy");
            const r = tok.startsWith("<circle") ? num("r") : 0;
            const rx = tok.startsWith("<circle") ? r : num("rx");
            const ry = tok.startsWith("<circle") ? r : num("ry");
            const [ncx, ncy] = pt(m, cx, cy);
            const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
            let t = tok.startsWith("<circle")
                ? tok.replace("<circle", "<ellipse").replace(/ r="[^"]*"/, ` rx="${f1(rx * sx)}" ry="${f1(ry * sy)}"`)
                : tok.replace(/ rx="[^"]*"/, ` rx="${f1(rx * sx)}"`).replace(/ ry="[^"]*"/, ` ry="${f1(ry * sy)}"`);
            t = t.replace(/ cx="[^"]*"/, ` cx="${f1(ncx)}"`).replace(/ cy="[^"]*"/, ` cy="${f1(ncy)}"`);
            out.push(t);
        } else {
            out.push(tok);
        }
    }
    return out.join("");
}
