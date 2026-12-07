// The hero board, drawn here so the single-file build carries no image files: a chip in its socket, lit from inside,
// with wires leaving all four sides. Isometric, everything on a 2:1 grid.

type Vec = [number, number];
const DOWN_LEFT: Vec = [-1, 0.5];
const DOWN_RIGHT: Vec = [1, 0.5];
const UP_LEFT: Vec = [-1, -0.5];
const UP_RIGHT: Vec = [1, -0.5];
const LEFT: Vec = [-1, 0];
const RIGHT: Vec = [1, 0];

const CX = 430; // centre of the socket on the board
const CY = 271;
const S = 150; // chip side
const T = 46; // chip thickness
const P = 178; // socket side
const PT = 8; // socket thickness

const iso = (x: number, y: number) => `matrix(1 .5 -1 .5 ${x} ${y})`; // lays a square flat on the board
const SOCKET_LEFT: Vec = [CX - P, CY];
const SOCKET_RIGHT: Vec = [CX + P, CY];

type Wire = { d: string; pad: Vec | null; tier: number };

/**
 * Wires leave one edge of the socket in parallel, run diagonally, then turn level.
 * `reach` gives each wire's level run: wires heading off the board get a long one, the rest stop at a pad.
 */
function fan(from: Vec, along: Vec, leave: Vec, level: Vec, reach: number[], drop: number): Wire[] {
  return reach.map((run, i) => {
    const t = (i + 1) / (reach.length + 1);
    let x = from[0] + along[0] * P * t;
    let y = from[1] + along[1] * P * t + drop;
    let d = `M${x} ${y}`;
    const stops = run < 400; // short wires end on the board
    const legs: [Vec, number][] = [
      [leave, 30 + i * 16],
      [level, run],
    ];
    if (stops && i % 2 === 0) legs.push([leave, 22]);
    for (const [[dx, dy], len] of legs) {
      x += dx * len;
      y += dy * len;
      d += `L${x} ${y}`;
    }
    return { d, pad: stops ? [x, y] : null, tier: (i * 2 + reach.length) % 3 };
  });
}

const OFF = 900; // long enough to leave the board
const BACK = [
  ...fan(SOCKET_LEFT, [1, -0.5], UP_LEFT, LEFT, [OFF, OFF, 210, OFF, 150, OFF], 0),
  ...fan(SOCKET_RIGHT, [-1, -0.5], UP_RIGHT, RIGHT, [96, 60, 118, 40, 84, 30], 0),
];
const FRONT = [
  ...fan(SOCKET_LEFT, [1, 0.5], DOWN_LEFT, LEFT, [OFF, OFF, OFF, 260, OFF, OFF, 190, OFF], PT),
  ...fan(SOCKET_RIGHT, [-1, 0.5], DOWN_RIGHT, RIGHT, [112, 70, 126, 52, 100, 64, 88, 36], PT),
];
const WIRES = [...BACK, ...FRONT];

const CELL_TONES = ['hot', 'lit', 'lit', 'acc', 'hot', 'lit', 'dim', 'acc'];
/** One lit side of the chip: a strip of cells under the lid's edge. Tones are fixed by position. */
function Side({ matrix, seed }: { matrix: string; seed: number }) {
  const cells = [];
  for (let c = 0; c < 13; c++) {
    for (let r = 0; r < 3; r++) {
      const h = (((c * 3 + r + seed) * 2654435761) >>> 0) >>> 28;
      cells.push(<rect key={`${c}-${r}`} x={5 + c * 10.8} y={9 + r * 11.4} width="9.3" height="9.6" class={`cell ${CELL_TONES[h % 8]}${h % 6 === 0 ? ' tw' : ''}`} style={{ animationDelay: `${-h * 0.37}s` }} />);
    }
  }
  return (
    <g class="side-g" transform={`matrix(${matrix})`}>
      <rect width={S} height={T} class="side" />
      {cells}
      <rect width={S} height="6" class="side-lip" />
    </g>
  );
}

/** The CreditPolicyGate as an object. Decorative. */
export function Chip() {
  const chipY = CY - S / 2 - T; // back corner of the lid
  return (
    <svg class="chip" viewBox="0 0 1000 500" aria-hidden="true">
      <defs>
        <radialGradient id="chip-halo">
          <stop offset="0" stop-color="#FF6A1A" stop-opacity="0.5" />
          <stop offset="1" stop-color="#FF6A1A" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="chip-core">
          <stop offset="0" stop-color="#FFB24A" stop-opacity="0.75" />
          <stop offset="1" stop-color="#FF6A1A" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="chip-fade" cx={CX} cy={CY + 20} r="420" gradientUnits="userSpaceOnUse">
          <stop offset="0.15" stop-color="#fff" />
          <stop offset="1" stop-color="#fff" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="chip-lid" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#0B0908" />
          <stop offset="1" stop-color="#1E1814" />
        </linearGradient>
        <pattern id="chip-mosaic" width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="10" height="10" fill="#FF6A1A" />
        </pattern>
        <mask id="chip-near">
          <rect x="-400" y="-100" width="1800" height="700" fill="url(#chip-fade)" />
        </mask>
      </defs>

      {/* the board itself: a mosaic that only shows where the chip lights it, and a few unlit traces further out */}
      <rect class="mosaic" x="-400" y="-100" width="1800" height="700" fill="url(#chip-mosaic)" mask="url(#chip-near)" />
      <g class="far">
        <path d="M-400 44H96l36 18h150M-400 68H70l36 18h64M-400 448H40l36-18h170l30-15M-400 472H14l36-18h96M700 36h96l30 15M690 470h70l30-15h60" />
        <circle cx="282" cy="62" r="4" />
        <circle cx="276" cy="415" r="4" />
        <circle cx="826" cy="51" r="4" />
        <circle cx="850" cy="455" r="4" />
      </g>

      <ellipse cx={CX} cy={CY + 34} rx="330" ry="140" fill="url(#chip-halo)" />
      <ellipse cx={CX} cy={CY + 26} rx="210" ry="84" fill="url(#chip-core)" />

      <g class="wires">
        {WIRES.map((w, i) => (
          <path key={w.d} d={w.d} pathLength={1} class={`t${w.tier}`} style={{ animationDelay: `${i * 45}ms` }} />
        ))}
        {WIRES.map((w, i) => w.pad && <circle key={w.d} cx={w.pad[0]} cy={w.pad[1]} r="4.5" class={`t${w.tier}`} style={{ animationDelay: `${900 + i * 45}ms` }} />)}
      </g>
      <g class="pulses">
        {WIRES.filter((w) => w.tier === 0 && !w.pad).map((w, i) => (
          <path key={w.d} d={w.d} pathLength={100} style={{ animationDelay: `${-i * 1.7}s`, animationDuration: `${5 + (i % 3) * 1.3}s` }} />
        ))}
      </g>

      {/* socket */}
      <g transform={`matrix(1 .5 0 1 ${CX - P} ${CY})`}>
        <rect width={P} height={PT} class="socket-side" />
      </g>
      <g transform={`matrix(1 -.5 0 1 ${CX} ${CY + P / 2})`}>
        <rect width={P} height={PT} class="socket-side dark" />
      </g>
      <rect transform={iso(CX, CY - P / 2)} width={P} height={P} class="socket" />

      {/* chip */}
      <Side matrix={`1 .5 0 1 ${CX - S} ${chipY + S / 2}`} seed={1} />
      <Side matrix={`1 -.5 0 1 ${CX} ${chipY + S}`} seed={40} />
      <g transform={iso(CX, chipY)}>
        <rect width={S} height={S} fill="url(#chip-lid)" class="lid" />
        <rect x="11" y="11" width={S - 22} height={S - 22} class="lid-inner" />
        <circle cx={S - 24} cy="24" r="4" class="lid-dot" />
        <path class="lid-mark" d="M52 44v62M67 44v62M82 44v62M97 44v62M35 93L115 57" />
        {/* light escaping under the two near edges of the lid */}
        <path class="lid-rim" d={`M0 ${S}H${S}V0`} />
      </g>
    </svg>
  );
}
