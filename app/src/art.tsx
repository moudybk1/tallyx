// The hero chip, drawn here so the single-file build carries no image files.

type Vec = [number, number];
const DOWN_LEFT: Vec = [-1, 0.5];
const DOWN_RIGHT: Vec = [1, 0.5];
const UP_LEFT: Vec = [-1, -0.5];
const UP_RIGHT: Vec = [1, -0.5];
const LEFT: Vec = [-1, 0];
const RIGHT: Vec = [1, 0];

// Chip footprint in isometric projection: back corner O, side S, thickness T.
const O: Vec = [450, 150];
const S = 130;
const T = 38;

/** Wires leave one edge of the chip in parallel, run diagonally, then turn level. Every third one ends in a pad. */
function fan(from: Vec, along: Vec, leave: Vec, level: Vec, count: number) {
  const wires: { d: string; pad: Vec | null }[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 1) / (count + 1);
    let x = from[0] + along[0] * S * t;
    let y = from[1] + along[1] * S * t + T;
    let d = `M${x} ${y}`;
    const legs: [Vec, number][] = [
      [leave, 36 + i * 17],
      [level, 400 - i * 24],
    ];
    if (i % 3 === 0) legs.push([leave, 70]);
    for (const [[dx, dy], len] of legs) {
      x += dx * len;
      y += dy * len;
      d += `L${x} ${y}`;
    }
    wires.push({ d, pad: i % 3 === 0 ? [x, y] : null });
  }
  return wires;
}

const LEFT_CORNER: Vec = [O[0] - S, O[1] + S / 2];
const RIGHT_CORNER: Vec = [O[0] + S, O[1] + S / 2];
const BACK_WIRES = [...fan(LEFT_CORNER, [1, -0.5], UP_LEFT, LEFT, 5), ...fan(RIGHT_CORNER, [-1, -0.5], UP_RIGHT, RIGHT, 5)];
const FRONT_WIRES = [...fan(LEFT_CORNER, [1, 0.5], DOWN_LEFT, LEFT, 7), ...fan(RIGHT_CORNER, [-1, 0.5], DOWN_RIGHT, RIGHT, 7)];

const CELL_TONES = ['hot', 'lit', 'lit', 'acc', 'hot', 'lit', 'dim', 'acc'];
/** One lit side of the chip: 12 by 3 cells, tones fixed by position so the pattern is the same on every render. */
function Side({ matrix, seed }: { matrix: string; seed: number }) {
  const cells = [];
  for (let c = 0; c < 12; c++) {
    for (let r = 0; r < 3; r++) {
      const h = (((c * 3 + r + seed) * 2654435761) >>> 0) >>> 28;
      cells.push(<rect key={`${c}-${r}`} x={3 + c * 10.4} y={3 + r * 11} width="9" height="9.6" class={`cell ${CELL_TONES[h % 8]}`} />);
    }
  }
  return (
    <g class="side-g" transform={`matrix(${matrix})`}>
      <rect width={S} height={T} class="side" />
      {cells}
    </g>
  );
}

/** The CreditPolicyGate as an object: a lit chip on a board, the Tally mark on its lid. Decorative. */
export function Chip() {
  const [ox, oy] = O;
  return (
    <svg class="chip" viewBox="0 0 900 460" aria-hidden="true">
      <defs>
        <radialGradient id="chip-floor">
          <stop offset="0" stop-color="#FF6A1A" stop-opacity="0.6" />
          <stop offset="1" stop-color="#FF6A1A" stop-opacity="0" />
        </radialGradient>
      </defs>
      <g class="wires">
        {BACK_WIRES.map((w) => (
          <path key={w.d} d={w.d} />
        ))}
      </g>
      <ellipse cx={ox} cy={oy + S / 2 + T + 28} rx="250" ry="105" fill="url(#chip-floor)" />
      <g class="wires">
        {FRONT_WIRES.map((w) => (
          <path key={w.d} d={w.d} />
        ))}
        {[...BACK_WIRES, ...FRONT_WIRES].map((w) => w.pad && <circle key={w.d} cx={w.pad[0]} cy={w.pad[1]} r="4.5" />)}
      </g>
      <g class="pulses">
        {[...FRONT_WIRES, ...BACK_WIRES]
          .filter((_, i) => i % 4 === 1)
          .map((w, i) => (
            <path key={w.d} d={w.d} pathLength={100} style={{ animationDelay: `${-i * 1.3}s`, animationDuration: `${4.4 + (i % 3) * 1.1}s` }} />
          ))}
      </g>
      <Side matrix={`1 .5 0 1 ${ox - S} ${oy + S / 2}`} seed={1} />
      <Side matrix={`1 -.5 0 1 ${ox} ${oy + S}`} seed={40} />
      <g transform={`matrix(1 .5 -1 .5 ${ox} ${oy})`}>
        <rect width={S} height={S} class="lid" />
        <rect x="9" y="9" width={S - 18} height={S - 18} class="lid-inner" />
        <path class="lid-mark" d="M45 38v54M58 38v54M71 38v54M84 38v54M30 80L100 50" />
      </g>
    </svg>
  );
}
