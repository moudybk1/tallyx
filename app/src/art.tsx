// Everything drawn rather than loaded, so the single-file build carries no image or font files:
// the hero board (a chip in its socket, lit from inside, wires leaving all four sides) and the bitmap lettering.
import { useEffect, useRef } from 'preact/hooks';

type Vec = [number, number];

// Where the board's two axes point on screen. The board is seen from the front right, so depth runs up and right.
const U: Vec = [1, 0.06];
const V: Vec = [0.38, -0.49];
const O: Vec = [470, 540]; // centre of the socket
const S = 310; // chip side, in board units
const T = 70; // chip thickness, in screen units
const P = 356; // socket side
const PT = 10; // socket thickness
const H = P / 2;

/** Board point to screen point, `lift` above the board. */
const at = (u: number, v: number, lift = 0): Vec => [O[0] + U[0] * u + V[0] * v, O[1] + U[1] * u + V[1] * v - lift];
const str = (points: Vec[]) => 'M' + points.map(([u, v]) => at(u, v).map((n) => n.toFixed(1)).join(' ')).join('L');
// transforms that lay a square of side `side` on the board, or stand one on its near or right edge
const topFace = (side: number, lift: number) => `matrix(${U} ${-V[0]} ${-V[1]} ${at(-side / 2, side / 2, lift)})`;
const nearFace = (side: number, lift: number) => `matrix(${U} 0 1 ${at(-side / 2, -side / 2, lift)})`;
const rightFace = (side: number, lift: number) => `matrix(${V} 0 1 ${at(side / 2, -side / 2, lift)})`;

type Wire = { d: string; pad: Vec | null; tier: number };
const OFF = 1700; // long enough to leave the scene

/**
 * One wire per entry of `reach` leaves the socket between board points a and b, heading `out`.
 * With `jog`, each turns 45° towards b (towards a if negative) and back; the first leg is staggered so the wires
 * stay evenly spaced through the turn. A wire with a short reach stops on the board with a pad.
 */
function fan(a: Vec, b: Vec, out: Vec, lead: number, jog: number, reach: number[]): Wire[] {
  const n = reach.length;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const side: Vec = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const gap = len / (n + 1);
  const turn = Math.sign(jog);
  return reach.map((run, i) => {
    let p: Vec = [a[0] + side[0] * gap * (i + 1), a[1] + side[1] * gap * (i + 1)];
    const points = [p];
    const go = (d: Vec, l: number) => points.push((p = [p[0] + d[0] * l, p[1] + d[1] * l]));
    go(out, lead + (turn > 0 ? n - 1 - i : i) * gap * 0.414 * Math.abs(turn)); // 0.414 = tan(22.5°)
    if (jog) go([(out[0] + turn * side[0]) * Math.SQRT1_2, (out[1] + turn * side[1]) * Math.SQRT1_2], Math.abs(jog));
    go(out, run);
    return { d: str(points), pad: run < OFF ? at(p[0], p[1]) : null, tier: (i * 2 + n) % 3 };
  });
}

const WIRES = [
  // far edge: up and away, stopping short of the headline
  ...fan([-H, H], [0, H], [0, 1], 120, -260, [150, 60, OFF, 110]),
  ...fan([0, H], [H, H], [0, 1], 30, 200, [24, 60, 36, 72]),
  // left and right edges
  ...fan([-H, -H], [-H, H], [-1, 0], 110, 150, [OFF, OFF, 150, OFF, OFF, 90, OFF, OFF]),
  ...fan([H, -H], [H, 0], [1, 0], 30, 0, [60, 120, 40, 96]), // the near ones stop short, clear of the words
  ...fan([H, 0], [H, H], [1, 0], 90, 260, [OFF, 380, 520, OFF]),
  // near edge: down and out of the scene
  ...fan([-H, -H], [0.2 * H, -H], [0, -1], 150, -260, [OFF, OFF, OFF, OFF, OFF, OFF]),
  ...fan([0.2 * H, -H], [H, -H], [0, -1], 110, 150, [OFF, 200, OFF, OFF]),
];

// unlit traces further out, each ending in a pad
const FAR: Vec[][] = [
  [[-760, 520], [-420, 520], [-300, 640], [40, 640]],
  [[1500, 240], [880, 240], [760, 360], [440, 360]],
  [[1500, -560], [1040, -560], [900, -420], [540, -420]],
  [[-900, -420], [-560, -420], [-470, -510], [-470, -700]],
];

const CELL_TONES = ['hot', 'hot', 'hot', 'lit', 'lit', 'lit', 'hot', 'acc'];
const COLS = 24;
const CELL_ROWS = 5;
const LIP = 8;
/** One lit side of the chip: a mosaic of cells under the lid's edge. Tones are fixed by position. */
function Side({ matrix, seed }: { matrix: string; seed: number }) {
  const w = S / COLS;
  const h = (T - LIP) / CELL_ROWS;
  const cells = [];
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r < CELL_ROWS; r++) {
      const k = (((c * CELL_ROWS + r + seed) * 2654435761) >>> 0) >>> 28;
      cells.push(<rect key={`${c}-${r}`} x={c * w} y={LIP + r * h} width={w + 0.4} height={h + 0.4} class={`cell ${CELL_TONES[k % 8]}${k % 5 === 0 ? ' tw' : ''}`} style={{ animationDelay: `${-k * 0.37}s` }} />);
    }
  }
  return (
    <g class="side-g" transform={matrix}>
      <rect width={S} height={T} class="side" />
      {cells}
      <rect width={S} height={LIP} class="side-lip" />
    </g>
  );
}

/** The CreditPolicyGate as an object. Decorative. */
export function Chip() {
  const [gx, gy] = at(0, -60);
  return (
    <svg class="chip" viewBox="0 0 1440 820" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="chip-halo">
          <stop offset="0" stop-color="#FF6A1A" stop-opacity="0.5" />
          <stop offset="1" stop-color="#FF6A1A" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="chip-core">
          <stop offset="0" stop-color="#FFB24A" stop-opacity="0.8" />
          <stop offset="1" stop-color="#FF6A1A" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="chip-fade" cx={gx} cy={gy} r="480" gradientUnits="userSpaceOnUse">
          <stop offset="0.15" stop-color="#fff" />
          <stop offset="1" stop-color="#fff" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="chip-lid" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#0B0908" />
          <stop offset="0.6" stop-color="#1A1410" />
          <stop offset="1" stop-color="#4A2A12" />
        </linearGradient>
        <pattern id="chip-mosaic" width="16" height="16" patternUnits="userSpaceOnUse">
          <rect width="14" height="14" fill="#FF6A1A" />
        </pattern>
        <mask id="chip-near">
          <rect width="1440" height="820" fill="url(#chip-fade)" />
        </mask>
      </defs>

      {/* the board itself: a mosaic that only shows where the chip lights it, and a few unlit traces further out */}
      <rect class="mosaic" width="1440" height="820" fill="url(#chip-mosaic)" mask="url(#chip-near)" />
      <g class="far">
        {FAR.map((t) => (
          <path key={t[0].join()} d={str(t)} />
        ))}
        {FAR.map((t) => {
          const [cx, cy] = at(...t[t.length - 1]);
          return <circle key={t[0].join()} cx={cx} cy={cy} r="5" />;
        })}
      </g>

      <ellipse cx={gx} cy={gy + 20} rx="520" ry="210" fill="url(#chip-halo)" />
      <ellipse cx={gx} cy={gy + 6} rx="330" ry="130" fill="url(#chip-core)" />

      <g class="wires">
        {WIRES.map((w, i) => (
          <path key={w.d} d={w.d} pathLength={1} class={`t${w.tier}`} style={{ animationDelay: `${i * 40}ms` }} />
        ))}
        {WIRES.map((w, i) => w.pad && <circle key={w.d} cx={w.pad[0]} cy={w.pad[1]} r="6" class={`t${w.tier}`} style={{ animationDelay: `${900 + i * 40}ms` }} />)}
      </g>
      <g class="pulses">
        {WIRES.filter((w) => w.tier === 0 && !w.pad).map((w, i) => (
          <path key={w.d} d={w.d} pathLength={100} style={{ animationDelay: `${-i * 1.7}s`, animationDuration: `${6 + (i % 3) * 1.4}s` }} />
        ))}
      </g>

      {/* socket */}
      <rect transform={nearFace(P, 0)} width={P} height={PT} y={-PT} class="socket-side" />
      <rect transform={rightFace(P, 0)} width={P} height={PT} y={-PT} class="socket-side dark" />
      <rect transform={topFace(P, PT)} width={P} height={P} class="socket" />

      {/* chip */}
      <Side matrix={nearFace(S, PT + T)} seed={1} />
      <Side matrix={rightFace(S, PT + T)} seed={40} />
      <g transform={topFace(S, PT + T)}>
        <rect width={S} height={S} fill="url(#chip-lid)" class="lid" />
        <rect x="20" y="20" width={S - 40} height={S - 40} class="lid-inner" />
        <circle cx={S - 44} cy="44" r="7" class="lid-dot" />
        <path class="lid-mark" d="M107 91v128M138 91v128M169 91v128M200 91v128M72 192L238 118" />
        {/* light escaping under the two near edges of the lid */}
        <path class="lid-rim" d={`M0 ${S}H${S}V0`} />
      </g>
    </svg>
  );
}

const ROWS = 18; // rows of a word's bitmap; CSS shows it 0.9em tall, so 20 rows make an em
/**
 * ponytail: no pixel font ships. A word is drawn 20px tall in the system grotesque (or Didone), cut to on/off
 * pixels and scaled up unsmoothed, so letter shapes follow the reader's fonts. Bundle a face if they must be identical.
 */
function Word({ text, serif }: { text: string; serif?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const font = serif ? "400 20px Didot, 'Bodoni 72', 'Bodoni MT', 'Times New Roman', serif" : "500 20px 'Helvetica Neue', Helvetica, Arial, sans-serif";
    g.font = font;
    if (serif) g.letterSpacing = '1px'; // where supported: keeps the serifs of neighbours apart
    c.width = Math.ceil(g.measureText(text).width) + 1; // resizing also resets the context
    g.font = font;
    if (serif) g.letterSpacing = '1px';
    g.fillStyle = '#fff';
    g.fillText(text, 0, 16);
    if (serif) {
      // a thin outline keeps the hairlines a whole pixel wide
      g.strokeStyle = '#fff';
      g.lineWidth = 0.6;
      g.strokeText(text, 0, 16);
    }
    const img = g.getImageData(0, 0, c.width, ROWS);
    const cut = serif ? 90 : 120;
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > cut ? 255 : 0; // on or off, no grey
    g.putImageData(img, 0, 0);
  }, [text, serif]);
  return <canvas ref={ref} height={ROWS} />;
}

/** Display lettering as a bitmap. Read by assistive tech as its text. */
export function Pixel({ text, serif }: { text: string; serif?: boolean }) {
  return (
    <span class="px" role="img" aria-label={text}>
      {text
        .toUpperCase()
        .split(' ')
        .map((w, i) => [i > 0 && ' ', <Word key={i} text={w} serif={serif} />])}
    </span>
  );
}

/** The small red mark after the headline. */
export function Star() {
  return (
    <svg class="star" viewBox="0 0 5 5" shape-rendering="crispEdges" aria-hidden="true">
      <path d="M0 0h1v1H0zM4 0h1v1H4zM0 4h1v1H0zM4 4h1v1H4zM2 0h1v5H2zM0 2h5v1H0zM1 1h3v3H1z" />
    </svg>
  );
}
