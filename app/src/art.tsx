// The board behind every page: a circuit board in perspective. On it lies the newest invoice on
// the vault, a glowing sheet with its real number, dates, parties, total and document fingerprint (its line items are
// encrypted, so they show redacted); a bus of traces carries it to the CreditPolicyGate chip, and three stamp blocks
// stand for the advance tiers, 70, 80 and 90%. Traces glow ice-white near what they leave and cool to deep cobalt further out.
// Drawn in a 2D canvas (no WebGL, no files): projected by hand, the sheet and stamps mapped on in thin strips, then
// grain and a cheap bloom. On the home page the camera glides between shots as the scenes scroll past.
import { useEffect, useRef } from 'preact/hooks';
import { FOLD_T } from './components';

type P2 = [number, number]; // a point on the board: x to the right, z away from the viewer
type P3 = [number, number, number];

/** A camera: orbiting board point `at` at `dist`, turned `yaw`° to the right of straight on, raised `pitch`°;
 *  `at` lands at (sx, sy) of the viewport. */
type Shot = { at: P2; dist: number; yaw: number; pitch: number; sx: number; sy: number };

/** What the invoice sheet on the board says. */
export type Sheet = { no: string; issued: string; due: string; from: string; to: string; total: string; print: string; stamp: string; tone: 'ok' | 'deny' | 'plain' };

type Chip = { x: number; z: number; s: number; h: number; mark: number }; // mark 5: the tally; 1 to 3: a tier stamp
const PAPER = { x: 0, z: 0, w: 2.7, l: 3.7 }; // the invoice, lying on the board, its top edge away from the viewer
const POLICY: Chip = { x: 5.6, z: 0.6, s: 1.9, h: 0.42, mark: 5 };
const T: P2 = [8.8, -6.2]; // the tier stamps
const TIERS: Chip[] = [
  { x: T[0] - 0.85, z: T[1] + 0.85, s: 1.45, h: 0.36, mark: 1 },
  { x: T[0] + 0.85, z: T[1] + 0.85, s: 1.45, h: 0.36, mark: 2 },
  { x: T[0], z: T[1] - 0.85, s: 1.45, h: 0.36, mark: 3 },
];
const CHIPS = [POLICY, ...TIERS];

// home: hero (the invoice), how (invoice to circuit), credit policy (the tiers), vault (all of it, from further
// back). The last shot is the one behind every page inside the app.
const WIDE: Shot[] = [
  { at: [0, 0], dist: 8.6, yaw: 16, pitch: 52, sx: 0.28, sy: 0.6 },
  { at: [2.9, 0.6], dist: 12.6, yaw: -14, pitch: 48, sx: 0.56, sy: 0.3 },
  { at: T, dist: 8.1, yaw: -16, pitch: 31, sx: 0.31, sy: 0.56 },
  { at: [6, -3.2], dist: 17, yaw: 24, pitch: 46, sx: 0.24, sy: 0.42 },
  { at: [-9.5, 3], dist: 14, yaw: 8, pitch: 54, sx: 0.5, sy: 0.5 },
];
const NARROW: Shot[] = [
  { at: [0, 0], dist: 13.4, yaw: 12, pitch: 56, sx: 0.5, sy: 0.45 }, // the sheet between the headline and the words
  { at: [3.2, 0.5], dist: 16.5, yaw: -50, pitch: 50, sx: 0.6, sy: 0.22 }, // the bus runs away from the viewer
  { at: T, dist: 9.5, yaw: -14, pitch: 34, sx: 0.5, sy: 0.33 },
  { at: [4.6, -2.6], dist: 21, yaw: 4, pitch: 50, sx: 0.5, sy: 0.3 },
  { at: [-9.5, 3], dist: 16, yaw: 8, pitch: 56, sx: 0.5, sy: 0.45 },
];

// ------------------------------------------------------------------ traces

type Wire = { pts: P2[]; tier: number; pad: boolean; len: number; link: boolean };
const OFF = 18; // long enough to leave the scene

/** n wires leave a point o between board points a and b (relative to o), heading `out`; with `jog` they turn 45°
 *  towards b (towards a if negative) and back, the first leg staggered so they stay evenly spaced. A short wire
 *  ends in a pad, unless it is a `link` that runs into another part. */
function fan(o: P2, a: P2, b: P2, out: P2, lead: number, jog: number, reach: number[], tier0 = 0, link = false): Wire[] {
  const n = reach.length;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const side: P2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const gap = len / (n + 1);
  const turn = Math.sign(jog);
  return reach.map((run, i) => {
    let p: P2 = [o[0] + a[0] + side[0] * gap * (i + 1), o[1] + a[1] + side[1] * gap * (i + 1)];
    const pts = [p];
    const go = (d: P2, l: number) => pts.push((p = [p[0] + d[0] * l, p[1] + d[1] * l]));
    go(out, lead + (turn > 0 ? n - 1 - i : i) * gap * 0.414 * Math.abs(turn)); // 0.414 = tan 22.5°
    if (jog) go([(out[0] + turn * side[0]) * Math.SQRT1_2, (out[1] + turn * side[1]) * Math.SQRT1_2], Math.abs(jog));
    go(out, run);
    const total = pts.slice(1).reduce((s, q, k) => s + Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]), 0);
    return { pts, tier: link ? 0 : Math.min(2, tier0 + ((i * 2 + n) % 3)), pad: !link && run < OFF, len: total, link };
  });
}

const pw = PAPER.w / 2 + 0.15; // wires start a little way out from the sheet
const pl = PAPER.l / 2 + 0.15;
const H = POLICY.s * 0.58; // and from each chip
const h = TIERS[0].s * 0.58;
const po: P2 = [POLICY.x, POLICY.z];
const WIRES: Wire[] = [
  // the bus that carries the invoice to the circuit
  ...fan([PAPER.x, PAPER.z], [pw, POLICY.z - 0.8], [pw, POLICY.z + 0.8], [1, 0], 0.05, 0, Array(6).fill(POLICY.x - H - pw - 0.05), 0, true),
  // the sheet's other edges, dimmer
  ...fan([PAPER.x, PAPER.z], [-pw + 0.2, pl], [0.8, pl], [0, 1], 0.3, -1.4, [OFF, 0.8, OFF, OFF, 1.2], 1),
  ...fan([PAPER.x, PAPER.z], [-pw, -pl + 0.3], [-pw, pl - 0.3], [-1, 0], 0.4, 1.2, [OFF, OFF, 0.9, OFF, OFF, OFF], 1),
  ...fan([PAPER.x, PAPER.z], [-pw + 0.2, -pl], [pw - 0.4, -pl], [0, -1], 0.6, -1.6, [OFF, OFF, OFF, OFF, OFF], 1),
  // the policy chip: away, right, and towards the tier stamps
  ...fan(po, [-H, H], [H, H], [0, 1], 0.4, 1.4, [0.4, OFF, 0.9, OFF, 0.6, OFF]),
  ...fan(po, [H, -H], [H, H], [1, 0], 0.5, -1.6, [OFF, 2.2, OFF, 3.4, OFF, OFF]),
  ...fan(po, [-H, -H], [H, -H], [0, -1], 0.8, 1.8, [OFF, OFF, OFF, 1.4, OFF, OFF]),
  // tier stamps: short fans with pads, and a few that run off
  ...TIERS.flatMap((c, k) => [
    ...fan([c.x, c.z], [-h, -h], [-h, h], [-1, 0], 0.4, k === 2 ? 0 : 0.9, k === 1 ? [0.4, 0.8] : [OFF, 0.6, OFF], 1),
    ...fan([c.x, c.z], [-h, -h], [h, -h], [0, -1], 0.5, k === 2 ? -1.2 : 0, k === 2 ? [OFF, OFF, 0.7, OFF] : [0.5, 0.9], 1),
    ...fan([c.x, c.z], [-h, h], [h, h], [0, 1], 0.4, 0.8, [OFF, 0.5, OFF], 1),
  ]),
];

/** Unlit traces further out, so the board continues past the light. Fixed pseudo-random layout. */
const FAR: P2[][] = (() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: P2[][] = [];
  for (let k = 0; k < 46; k++) {
    let p: P2 = [(rnd() - 0.5) * 44, (rnd() - 0.3) * 40];
    if (Math.hypot(p[0], p[1]) < 4) continue;
    const pts = [p];
    let dir = Math.floor(rnd() * 8);
    for (let s = 0; s < 3; s++) {
      const a = (dir * Math.PI) / 4;
      const l = 1.5 + rnd() * 5;
      p = [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l];
      pts.push(p);
      dir = (dir + (rnd() < 0.5 ? 1 : 7)) % 8;
    }
    out.push(pts);
  }
  return out;
})();

/** Each wire cut into short pieces, with its distance from what it leaves (from the nearer end, for a link), so it
 *  can cool along its length and thin into the distance. */
type Piece = { a: P2; b: P2; d: number; tier: number };
const STEP = 0.3;
function cut(pts: P2[], tier: number, link = false): Piece[] {
  const out: Piece[] = [];
  let d = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const l = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(l / STEP));
    for (let j = 0; j < n; j++) {
      const t0 = j / n;
      const t1 = (j + 1) / n;
      out.push({ a: [ax + (bx - ax) * t0, az + (bz - az) * t0], b: [ax + (bx - ax) * t1, az + (bz - az) * t1], d: d + l * (t0 + t1) / 2, tier });
    }
    d += l;
  }
  if (link) for (const p of out) p.d = Math.min(p.d, d - p.d);
  return out;
}
const PIECES = WIRES.flatMap((w) => cut(w.pts, w.tier, w.link));
const FAR_PIECES = FAR.flatMap((pts) => cut(pts, 3));
const PULSES = WIRES.filter((w) => !w.pad && w.tier === 0);

// ice white near a chip, through glacier sky and cobalt, to a deep slate blue that barely reads (Silicon Cobalt)
const RAMP: P3[] = [
  [10, 16, 36], [14, 26, 62], [18, 38, 100], [24, 54, 150], [30, 74, 200], [37, 99, 235],
  [44, 128, 242], [56, 160, 246], [56, 189, 248], [125, 211, 252], [186, 230, 253], [236, 248, 255],
];
const rgb = ([r, g, b]: P3, a = 1) => `rgba(${r},${g},${b},${a})`;
const ramp = (i: number) => RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.round(i * (RAMP.length - 1))))];
const TIER_HEAT = [1, 0.74, 0.5, 0];
const TIER_WIDTH = [0.019, 0.015, 0.012, 0.011];


// ------------------------------------------------------------------ the camera

type Cam = { e: P3; r: P3; u: P3; f: P3; F: number; cx: number; cy: number };
const NEAR = 0.4;

function camera(s: Shot, W: number, Hh: number): Cam {
  const yaw = (s.yaw * Math.PI) / 180;
  const pitch = (s.pitch * Math.PI) / 180;
  const e: P3 = [s.at[0] + s.dist * Math.sin(yaw) * Math.cos(pitch), s.dist * Math.sin(pitch), s.at[1] - s.dist * Math.cos(yaw) * Math.cos(pitch)];
  const f = norm([s.at[0] - e[0], -e[1], s.at[1] - e[2]]);
  const r = norm([f[2], 0, -f[0]]); // up × f, with up = y
  const u: P3 = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  return { e, r, u, f, F: 1.05 * Math.max(W, Hh * 1.3), cx: s.sx * W, cy: s.sy * Hh };
}
function norm(v: P3): P3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
/** Board-space point (x, y up, z) to camera space. */
function view(c: Cam, x: number, y: number, z: number): P3 {
  const dx = x - c.e[0];
  const dy = y - c.e[1];
  const dz = z - c.e[2];
  return [dx * c.r[0] + dy * c.r[1] + dz * c.r[2], dx * c.u[0] + dy * c.u[1] + dz * c.u[2], dx * c.f[0] + dy * c.f[1] + dz * c.f[2]];
}
const screen = (c: Cam, p: P3): P2 => [c.cx + (c.F * p[0]) / p[2], c.cy - (c.F * p[1]) / p[2]];
/** A board point on screen, or null behind the camera. */
function at(c: Cam, x: number, y: number, z: number): P2 | null {
  const p = view(c, x, y, z);
  return p[2] < NEAR ? null : screen(c, p);
}

function mix(a: Shot, b: Shot, t: number): Shot {
  const l = (x: number, y: number) => x + (y - x) * t;
  return { at: [l(a.at[0], b.at[0]), l(a.at[1], b.at[1])], dist: l(a.dist, b.dist), yaw: l(a.yaw, b.yaw), pitch: l(a.pitch, b.pitch), sx: l(a.sx, b.sx), sy: l(a.sy, b.sy) };
}

// ------------------------------------------------------------------ drawing

function noiseTile(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const g = c.getContext('2d')!;
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = Math.random() ** 2.2 * 255;
  g.putImageData(img, 0, 0);
  return c;
}

type Frame = { t: number; reveal: number; still: boolean; sheet: HTMLCanvasElement; stamps: HTMLCanvasElement[] };

function drawBoard(g: CanvasRenderingContext2D, c: Cam, W: number, Hh: number, fr: Frame) {
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#05080E'; // the bloom roughly doubles it, landing on the kit's dark canvas, #0B1120
  g.fillRect(0, 0, W, Hh);
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // traces: bucketed by colour and width so a few thousand pieces cost a few dozen strokes
  const buckets = new Map<number, Path2D>();
  const piece = (p: Piece, heat: number, w: number) => {
    let A = view(c, p.a[0], 0, p.a[1]);
    let B = view(c, p.b[0], 0, p.b[1]);
    if (A[2] < NEAR && B[2] < NEAR) return;
    if (A[2] < NEAR || B[2] < NEAR) {
      const k = (NEAR - A[2]) / (B[2] - A[2]);
      const m: P3 = [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k, NEAR];
      if (A[2] < NEAR) A = m;
      else B = m;
    }
    const z = (A[2] + B[2]) / 2;
    const fog = Math.max(0.3, Math.min(1, 1.3 - z / 34));
    const ci = Math.round(heat * fog * (RAMP.length - 1));
    if (ci <= 0) return;
    const px = Math.min(14, (w * c.F) / z);
    const wi = Math.max(1, Math.round(px * 2));
    const key = ci * 64 + wi;
    let path = buckets.get(key);
    if (!path) buckets.set(key, (path = new Path2D()));
    const [ax, ay] = screen(c, A);
    const [bx, by] = screen(c, B);
    path.moveTo(ax, ay);
    path.lineTo(bx, by);
  };
  for (const p of FAR_PIECES) piece(p, 0.12, TIER_WIDTH[3]);
  for (const p of PIECES) {
    if (p.d > fr.reveal) continue;
    piece(p, TIER_HEAT[p.tier] * (0.34 + 0.5 * Math.exp(-p.d / 1.8)), TIER_WIDTH[p.tier]);
  }
  for (const [key, path] of buckets) {
    g.strokeStyle = rgb(RAMP[Math.floor(key / 64)]);
    g.lineWidth = (key % 64) / 2;
    g.stroke(path);
  }

  // pads where short wires stop
  for (const w of WIRES) {
    if (!w.pad || w.len > fr.reveal) continue;
    const [x, z] = w.pts[w.pts.length - 1];
    ring(g, c, x, z, 0.075, rgb(ramp(TIER_HEAT[w.tier] * 0.62)), TIER_WIDTH[w.tier] * 0.8);
  }

  // light the board pools around the sheet and each chip
  g.globalCompositeOperation = 'lighter';
  pool(g, c, { x: PAPER.x, z: PAPER.z, s: PAPER.l * 0.8 }, fr.reveal, 0.1);
  for (const k of CHIPS) pool(g, c, k, fr.reveal);
  g.globalCompositeOperation = 'source-over';

  // points of light running out along the long wires
  if (!fr.still) {
    g.globalCompositeOperation = 'lighter';
    PULSES.forEach((w, i) => {
      const speed = 2.2 + (i % 3) * 0.6;
      const s = ((fr.t * speed + i * 5.3) % (w.len + 6)) - 1;
      if (s < 0 || s > w.len || s > fr.reveal) return;
      const pts = along(w.pts, Math.max(0, s - 0.7), s);
      for (let j = 1; j < pts.length; j++) {
        const A = at(c, pts[j - 1][0], 0.002, pts[j - 1][1]);
        const B = at(c, pts[j][0], 0.002, pts[j][1]);
        if (!A || !B) continue;
        const z = view(c, pts[j][0], 0, pts[j][1])[2];
        g.strokeStyle = rgb(RAMP[10], 0.9 * Math.max(0, Math.min(1, (z - 6) / 4))); // fades out near the camera
        g.lineWidth = Math.min(8, (0.03 * c.F) / z);
        g.beginPath();
        g.moveTo(A[0], A[1]);
        g.lineTo(B[0], B[1]);
        g.stroke();
      }
    });
    g.globalCompositeOperation = 'source-over';
  }

  paper(g, c, fr);

  // chips, far ones first
  const order = CHIPS.map((k) => ({ k, z: view(c, k.x, 0, k.z)[2] })).filter((o) => o.z > NEAR).sort((a, b) => b.z - a.z);
  for (const { k } of order) chip(g, c, k, fr);

}

/** The sub-polyline of `pts` between distances s0 and s1. */
function along(pts: P2[], s0: number, s1: number): P2[] {
  const out: P2[] = [];
  let d = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1];
    const [bx, bz] = pts[k];
    const l = Math.hypot(bx - ax, bz - az);
    const lo = Math.max(s0, d);
    const hi = Math.min(s1, d + l);
    if (hi > lo) {
      const p = (s: number): P2 => [ax + ((bx - ax) * (s - d)) / l, az + ((bz - az) * (s - d)) / l];
      if (!out.length) out.push(p(lo));
      out.push(p(hi));
    }
    d += l;
  }
  return out;
}

function ring(g: CanvasRenderingContext2D, c: Cam, x: number, z: number, r: number, color: string, w: number) {
  g.beginPath();
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const p = at(c, x + Math.cos(a) * r, 0, z + Math.sin(a) * r);
    if (!p) return;
    if (i) g.lineTo(p[0], p[1]);
    else g.moveTo(p[0], p[1]);
  }
  const zc = view(c, x, 0, z)[2];
  g.strokeStyle = color;
  g.lineWidth = Math.max(1, (w * c.F) / zc);
  g.stroke();
}

function pool(g: CanvasRenderingContext2D, c: Cam, k: { x: number; z: number; s: number }, reveal: number, strength = 0.34) {
  const o = at(c, k.x, 0, k.z);
  const R = k.s * 1.5;
  const ex = at(c, k.x + R, 0, k.z);
  const ez = at(c, k.x, 0, k.z + R);
  if (!o || !ex || !ez) return;
  const rx = Math.hypot(ex[0] - o[0], ex[1] - o[1]);
  const ry = Math.max(1, Math.hypot(ez[0] - o[0], ez[1] - o[1]));
  const on = Math.min(1, reveal / 3);
  g.save();
  g.translate(o[0], o[1]);
  g.scale(1, ry / rx);
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, rgb([56, 140, 248], strength * on));
  grad.addColorStop(0.45, rgb([37, 99, 235], strength * 0.35 * on));
  grad.addColorStop(1, rgb([29, 78, 216], 0));
  g.fillStyle = grad;
  g.fillRect(-rx, -rx, rx * 2, rx * 2);
  g.restore();
}


/** Draws `tex` onto the board quad `corner(u, v)` (u across, v down the texture) as a grid of triangles, each with
 *  its own affine transform. Neighbouring triangles share their corners exactly, so nothing tears; inside each one
 *  the error against true perspective is far under a pixel at this size. */
function mapTexture(g: CanvasRenderingContext2D, c: Cam, tex: HTMLCanvasElement, corner: (u: number, v: number) => P3, rows: number, cols: number) {
  const tw = tex.width;
  const th = tex.height;
  const grid: (P2 | null)[][] = [];
  for (let i = 0; i <= rows; i++) {
    const line: (P2 | null)[] = [];
    for (let j = 0; j <= cols; j++) line.push(at(c, ...corner(j / cols, i / rows)));
    grid.push(line);
  }
  const tri = (p0: P2, p1: P2, p2: P2, t0: P2, t1: P2, t2: P2) => {
    // grow the clip half a pixel away from the middle, so the seams between triangles close
    const mx = (p0[0] + p1[0] + p2[0]) / 3;
    const my = (p0[1] + p1[1] + p2[1]) / 3;
    const grow = (p: P2): P2 => {
      const dx = p[0] - mx;
      const dy = p[1] - my;
      const l = Math.hypot(dx, dy) || 1;
      return [p[0] + (dx / l) * 0.6, p[1] + (dy / l) * 0.6];
    };
    const det = (t1[0] - t0[0]) * (t2[1] - t0[1]) - (t2[0] - t0[0]) * (t1[1] - t0[1]);
    if (!det) return;
    const a = ((p1[0] - p0[0]) * (t2[1] - t0[1]) - (p2[0] - p0[0]) * (t1[1] - t0[1])) / det;
    const b = ((p1[1] - p0[1]) * (t2[1] - t0[1]) - (p2[1] - p0[1]) * (t1[1] - t0[1])) / det;
    const cc = ((p2[0] - p0[0]) * (t1[0] - t0[0]) - (p1[0] - p0[0]) * (t2[0] - t0[0])) / det;
    const d = ((p2[1] - p0[1]) * (t1[0] - t0[0]) - (p1[1] - p0[1]) * (t2[0] - t0[0])) / det;
    const [g0, g1, g2] = [grow(p0), grow(p1), grow(p2)];
    g.save();
    g.beginPath();
    g.moveTo(g0[0], g0[1]);
    g.lineTo(g1[0], g1[1]);
    g.lineTo(g2[0], g2[1]);
    g.closePath();
    g.clip();
    g.transform(a, b, cc, d, p0[0] - a * t0[0] - cc * t0[1], p0[1] - b * t0[0] - d * t0[1]);
    // only the part of the texture under this triangle
    const sx = Math.max(0, Math.min(t0[0], t1[0], t2[0]) - 2);
    const sy = Math.max(0, Math.min(t0[1], t1[1], t2[1]) - 2);
    const sw = Math.min(tw, Math.max(t0[0], t1[0], t2[0]) + 2) - sx;
    const sh = Math.min(th, Math.max(t0[1], t1[1], t2[1]) + 2) - sy;
    g.drawImage(tex, sx, sy, sw, sh, sx, sy, sw, sh);
    g.restore();
  };
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const A = grid[i][j];
      const B = grid[i][j + 1];
      const C = grid[i + 1][j];
      const D = grid[i + 1][j + 1];
      if (!A || !B || !C || !D) continue;
      const u0 = (j / cols) * tw;
      const u1 = ((j + 1) / cols) * tw;
      const v0 = (i / rows) * th;
      const v1 = ((i + 1) / rows) * th;
      tri(A, B, C, [u0, v0], [u1, v0], [u0, v1]);
      tri(B, D, C, [u1, v0], [u1, v1], [u0, v1]);
    }
  }
}

/** The invoice: two dark sheets under it for a stack, then the sheet with its glowing edge and its printed face. */
function paper(g: CanvasRenderingContext2D, c: Cam, fr: Frame) {
  const on = Math.min(1, fr.reveal / 2.5);
  const quad = (dx: number, dz: number, y: number) => (u: number, v: number): P3 => [
    PAPER.x + dx + (u - 0.5) * PAPER.w,
    y,
    PAPER.z + dz + (0.5 - v) * PAPER.l,
  ];
  const outline = (q: (u: number, v: number) => P3, fill: string, edge: string, w: number) => {
    const pts = [q(0, 0), q(1, 0), q(1, 1), q(0, 1)].map((p) => at(c, ...p));
    if (!poly(g, pts, fill)) return;
    g.strokeStyle = edge;
    g.lineWidth = w;
    g.lineJoin = 'round';
    g.stroke();
  };
  outline(quad(0.2, -0.16, 0.004), 'rgba(8,13,26,0.94)', rgb([37, 99, 235], 0.12 * on), 1);
  outline(quad(0.1, -0.08, 0.012), 'rgba(10,16,32,0.96)', rgb([56, 140, 248], 0.18 * on), 1);
  outline(sheetTop, 'rgba(15,23,42,0.98)', rgb([125, 211, 252], 0.4 * on), 1.25);
}
const sheetTop = (u: number, v: number): P3 => [PAPER.x + (u - 0.5) * PAPER.w, 0.02, PAPER.z + (0.5 - v) * PAPER.l];

/** The invoice's printed face, laid on after the bloom and the grain: crisp print, not a glowing screen. */
function paperFace(g: CanvasRenderingContext2D, c: Cam, fr: Frame) {
  const on = Math.min(1, fr.reveal / 2.5);
  if (on <= 0) return;
  g.save();
  g.globalAlpha = on;
  mapTexture(g, c, fr.sheet, sheetTop, 8, 6);
  g.restore();
}

function poly(g: CanvasRenderingContext2D, pts: (P2 | null)[], fill: string | CanvasGradient): boolean {
  if (pts.some((p) => !p)) return false;
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(p![0], p![1]) : g.moveTo(p![0], p![1])));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  return true;
}

function chip(g: CanvasRenderingContext2D, c: Cam, k: Chip, fr: Frame) {
  const half = k.s / 2;
  const base = 0; // the lit band sits on the board
  const top = base + k.h; // top of the lit band
  const lid = 0.07;
  const P = (x: number, y: number, z: number) => at(c, k.x + x, y, k.z + z);
  const box = (hs: number, y0: number, y1: number, sides: string, cap: string) => {
    // the visible sides of an axis-aligned square slab, then its top
    const faces: [P2, P2, P2][] = [
      [[0, -1], [-1, 0], [1, 0]], // near
      [[1, 0], [0, -1], [0, 1]], // right
      [[0, 1], [1, 0], [-1, 0]], // far
      [[-1, 0], [0, 1], [0, -1]], // left
    ];
    for (const [n, a, b] of faces) {
      const cx = k.x + n[0] * hs;
      const cz = k.z + n[1] * hs;
      if ((c.e[0] - cx) * n[0] + (c.e[2] - cz) * n[1] <= 0) continue;
      const A: P2 = [n[0] * hs + a[0] * hs, n[1] * hs + a[1] * hs];
      const B: P2 = [n[0] * hs + b[0] * hs, n[1] * hs + b[1] * hs];
      poly(g, [P(A[0], y0, A[1]), P(B[0], y0, B[1]), P(B[0], y1, B[1]), P(A[0], y1, A[1])], sides);
    }
    poly(g, [P(-hs, y1, -hs), P(hs, y1, -hs), P(hs, y1, hs), P(-hs, y1, hs)], cap);
  };


  // the lit band: each visible side glows, hottest just under the lid and cooling towards the board
  const on = Math.min(1, fr.reveal / 2);
  const glow = on * (fr.still ? 1 : 0.92 + 0.08 * Math.sin(fr.t * 1.3 + k.mark * 1.7));
  const sides: [P2, P2, P2][] = [
    [[0, -1], [-1, 0], [1, 0]],
    [[1, 0], [0, -1], [0, 1]],
    [[0, 1], [1, 0], [-1, 0]],
    [[-1, 0], [0, 1], [0, -1]],
  ];
  for (const [n, a, b] of sides) {
    const cx = k.x + n[0] * half;
    const cz = k.z + n[1] * half;
    if ((c.e[0] - cx) * n[0] + (c.e[2] - cz) * n[1] <= 0) continue;
    const corner = (u: number, y: number) => {
      const x = n[0] * half + (a[0] + (b[0] - a[0]) * u) * half;
      const z = n[1] * half + (a[1] + (b[1] - a[1]) * u) * half;
      return P(x, y, z);
    };
    const hi = corner(0.5, top);
    const lo = corner(0.5, base);
    if (!hi || !lo) continue;
    const light = g.createLinearGradient(hi[0], hi[1], lo[0], lo[1]);
    light.addColorStop(0, rgb([56, 160, 246], glow * 0.7));
    light.addColorStop(0.5, rgb([37, 99, 235], glow * 0.6));
    light.addColorStop(1, rgb([23, 60, 170], glow * 0.55));
    poly(g, [corner(0, base), corner(1, base), corner(1, top), corner(0, top)], light);
  }

  // the lid: a dark slab, its near edges catching the light from below
  box(half * 1.02, top, top + lid, '#1E293B', '#0F172A');
  const y = top + lid;
  const e = half * 1.02;
  const edge = [P(-e, y, -e), P(e, y, -e), P(e, y, e), P(-e, y, e)];
  if (edge.every(Boolean)) {
    g.strokeStyle = 'rgba(125,211,252,0.28)';
    g.lineWidth = 1.2;
    g.beginPath();
    edge.forEach((p, i) => (i ? g.lineTo(p![0], p![1]) : g.moveTo(p![0], p![1])));
    g.closePath();
    g.stroke();
  }
  const inner = e * 0.86;
  const zc = view(c, k.x, y, k.z)[2];
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = Math.max(1, (0.012 * c.F) / zc);
  g.beginPath();
  [P(-inner, y, -inner), P(inner, y, -inner), P(inner, y, inner), P(-inner, y, inner)].forEach((p, i) => p && (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
  g.closePath();
  g.stroke();

  // a tier block is a stamp: its face reads 70, 80 or 90%
  if (k.mark < 5) {
    const f = inner * 0.98;
    g.save();
    g.globalAlpha = on;
    mapTexture(g, c, fr.stamps[k.mark - 1], (u, v) => [k.x - f + 2 * f * u, y + 0.001, k.z + f - 2 * f * v], 3, 3);
    g.restore();
    return;
  }

  // the policy chip carries the Dual-Fold T: the policy is the chip. The mark's 172-unit box spans 46% of the lid.
  const u = (k.s * 0.46) / 172;
  g.save();
  g.globalAlpha = on * (fr.still ? 1 : 0.88 + 0.12 * Math.sin(fr.t * 1.6 + k.mark));
  for (const [pts, fill] of FOLD_T) poly(g, pts.map(([px, py]) => P((px - 124) * u, y + 0.001, (120 - py) * u)), fill ?? '#F8FAFC');
  g.restore();
}

/** Halve the frame four times and add the three smallest back: a soft, wide glow for every bright thing. */
function bloom(g: CanvasRenderingContext2D, steps: HTMLCanvasElement[]) {
  let src: HTMLCanvasElement = g.canvas;
  for (const s of steps) {
    const sg = s.getContext('2d')!;
    sg.clearRect(0, 0, s.width, s.height);
    sg.drawImage(src, 0, 0, s.width, s.height);
    src = s;
  }
  g.globalCompositeOperation = 'lighter';
  const W = g.canvas.width;
  const Hh = g.canvas.height;
  g.imageSmoothingEnabled = true;
  [0.2, 0.28, 0.36].forEach((a, i) => {
    g.globalAlpha = a;
    g.drawImage(steps[i + 1], 0, 0, W, Hh);
  });
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ the printed faces

const SANS = "Geist, 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Geist Mono', ui-monospace, Menlo, monospace";
function box(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

/** The invoice's face, in light on the dark sheet. Without data it is a blank form. */
function paintSheet(cv: HTMLCanvasElement, s: Sheet | null) {
  const g = cv.getContext('2d')!;
  const W = cv.width;
  const m = 60;
  const ink = '#E2E8F0';
  const dim = 'rgba(148,163,184,0.9)';
  const rule = (y: number) => {
    g.fillStyle = 'rgba(148,163,184,0.35)';
    g.fillRect(m, y, W - 2 * m, 2);
  };
  const text = (t: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'left') => {
    g.font = font;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(t, x, y);
  };
  g.clearRect(0, 0, W, cv.height);
  g.textBaseline = 'alphabetic';
  text('INVOICE', m, 132, `700 78px ${SANS}`, ink);
  text(`No. ${s?.no ?? '——————'}`, W - m, 128, `500 28px ${MONO}`, ink, 'right');
  rule(172);
  const meta = (label: string, value: string, x: number, y: number) => {
    text(label, x, y, `500 20px ${MONO}`, dim);
    text(value, x, y + 40, `500 31px ${SANS}`, ink);
  };
  const col = W / 2 + 12;
  meta('ISSUED', s?.issued ?? '—', m, 222);
  meta('DUE', s?.due ?? '—', col, 222);
  meta('FROM', s?.from ?? '—', m, 314);
  meta('BILL TO', s?.to ?? '—', col, 314);
  rule(386);
  // the items are encrypted in the supplier's browser, so the sheet shows them redacted
  text('ITEMS', m, 432, `500 20px ${MONO}`, dim);
  text('ENCRYPTED', W - m, 432, `500 20px ${MONO}`, dim, 'right');
  g.fillStyle = 'rgba(56,189,248,0.22)';
  [[0.6, 0.18], [0.46, 0.15], [0.68, 0.2], [0.38, 0.13]].forEach(([a, b], i) => {
    const y = 466 + i * 62;
    box(g, m, y, (W - 2 * m) * a, 24, 5);
    g.fill();
    box(g, W - m - (W - 2 * m) * b, y, (W - 2 * m) * b, 24, 5);
    g.fill();
  });
  rule(728);
  rule(737);
  text('TOTAL DUE', m, 808, `500 22px ${MONO}`, dim);
  text(`${s?.total ?? '—'} USDT`, W - m, 814, `700 54px ${SANS}`, ink, 'right');
  text('DOCUMENT FINGERPRINT', m, 902, `500 20px ${MONO}`, dim);
  text(s?.print ?? '—', m, 944, `500 27px ${MONO}`, ink);
  if (!s?.stamp) return;
  // the state, stamped across the items, in the kit's dark-mode verdict colours
  const color = s.tone === 'deny' ? '#FCA5A5' : s.tone === 'ok' ? '#6EE7B7' : '#BAE6FD';
  const label = s.stamp.toUpperCase();
  g.save();
  g.translate(W * 0.6, 566);
  g.rotate(-0.2);
  g.font = `700 36px ${MONO}`;
  const bw = g.measureText(label).width + 64;
  const bh = 80;
  g.strokeStyle = color;
  g.lineWidth = 5;
  box(g, -bw / 2, -bh / 2, bw, bh, 10);
  g.stroke();
  g.lineWidth = 2;
  box(g, -bw / 2 + 10, -bh / 2 + 10, bw - 20, bh - 20, 6);
  g.stroke();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 0, 3);
  g.restore();
}

/** A tier stamp's face: the advance rate in a double frame. */
function paintStamp(cv: HTMLCanvasElement, tier: number) {
  const g = cv.getContext('2d')!;
  const S = cv.width;
  const color = 'rgba(186,230,253,0.82)';
  g.clearRect(0, 0, S, S);
  g.strokeStyle = color;
  g.lineWidth = 7;
  box(g, 26, 26, S - 52, S - 52, 26);
  g.stroke();
  g.lineWidth = 2.5;
  box(g, 50, 50, S - 100, S - 100, 14);
  g.stroke();
  g.fillStyle = color;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `700 88px ${SANS}`;
  g.fillText(`${60 + tier * 10}%`, S / 2, S / 2 + 28);
  g.font = `600 22px ${MONO}`;
  g.fillText(`TIER ${tier}`, S / 2, S / 2 + 76);
  g.fillText('ADVANCE', S / 2, S / 2 - 58);
}

// ------------------------------------------------------------------ the component

/** Section elements marked `data-scene` move the camera through WIDE/NARROW; without them it holds the last shot.
 *  `sheet` is what the invoice on the board says. */
export function Board({ home, sheet }: { home: boolean; sheet: Sheet | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const homeRef = useRef(home);
  homeRef.current = home;
  const sheetRef = useRef(sheet);
  const repaint = useRef(true);
  const key = JSON.stringify(sheet);
  useEffect(() => {
    sheetRef.current = sheet;
    repaint.current = true;
    window.dispatchEvent(new Event('scroll')); // wake a reduced-motion loop that has gone to sleep
  }, [key]);

  useEffect(() => {
    const canvas = ref.current!;
    const g = canvas.getContext('2d', { alpha: false })!;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const grain = noiseTile();
    let pattern: CanvasPattern | null = null;
    let steps: HTMLCanvasElement[] = [];
    let W = 0;
    let Hh = 0;
    let dpr = 1;
    let raf = 0;
    let shot: Shot | null = null;
    let lean: P2 = [0, 0];
    let leanTo: P2 = [0, 0];
    const start = performance.now();
    const sheetTex = document.createElement('canvas');
    sheetTex.width = 740;
    sheetTex.height = Math.round((740 * PAPER.l) / PAPER.w);
    const stampTex = [1, 2, 3].map(() => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 300;
      return cv;
    });
    // the faces are lettered in the page's fonts: paint them again once those have loaded
    document.fonts?.ready.then(() => {
      repaint.current = true;
      kick();
    });

    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      W = Math.round(canvas.clientWidth * dpr);
      Hh = Math.round(canvas.clientHeight * dpr);
      if (canvas.width === W && canvas.height === Hh) return;
      canvas.width = W;
      canvas.height = Hh;
      steps = [2, 4, 8, 16].map((d) => {
        const s = document.createElement('canvas');
        s.width = Math.max(1, Math.round(W / d));
        s.height = Math.max(1, Math.round(Hh / d));
        return s;
      });
      pattern = g.createPattern(grain, 'repeat');
    };

    /** Where the scroll says the camera should be. */
    const target = (): Shot => {
      const shots = canvas.clientWidth < 760 || canvas.clientWidth < canvas.clientHeight * 0.9 ? NARROW : WIDE; // phones and portrait tablets
      if (!homeRef.current) return shots[shots.length - 1];
      const scenes = document.querySelectorAll<HTMLElement>('[data-scene]');
      let p = 0;
      scenes.forEach((el, i) => {
        if (i === scenes.length - 1) return;
        const r = el.getBoundingClientRect();
        p += Math.max(0, Math.min(1, -r.top / Math.max(1, r.height)));
      });
      const i = Math.min(shots.length - 2, Math.floor(p));
      const f = Math.min(1, p - i);
      return mix(shots[i], shots[i + 1], f * f * (3 - 2 * f));
    };

    let odd = false;
    const frame = (now: number) => {
      // behind a page's card the board only shows at the edges, and phones need the battery: half the frame rate
      odd = !odd;
      if (odd && !still.matches && shot && (shot.pitch > 52 || canvas.clientWidth < 760)) {
        raf = requestAnimationFrame(frame);
        return;
      }
      size();
      if (!W || !Hh) {
        raf = 0; // nothing to draw into yet (some in-app browsers start at 0 high); the next resize or scroll wakes it
        return;
      }
      if (repaint.current) {
        repaint.current = false;
        paintSheet(sheetTex, sheetRef.current);
        stampTex.forEach((cv, i) => paintStamp(cv, i + 1));
      }
      const t = (now - start) / 1000;
      const calm = still.matches;
      const want = target();
      // glide towards the scroll's shot rather than jump; the pointer leans the camera a little
      const k = calm || !shot ? 1 : 0.075;
      shot = shot ? mix(shot, want, k) : want;
      lean = calm ? [0, 0] : [lean[0] + (leanTo[0] - lean[0]) * 0.05, lean[1] + (leanTo[1] - lean[1]) * 0.05];
      const s: Shot = { ...shot, yaw: shot.yaw + lean[0] * 3, pitch: shot.pitch - lean[1] * 2 };
      const cam = camera(s, W, Hh);
      const reveal = calm ? 99 : 1 + (OFF + 4) * (1 - (1 - Math.min(1, t / 2.2)) ** 3);
      const fr: Frame = { t, reveal, still: calm, sheet: sheetTex, stamps: stampTex };
      drawBoard(g, cam, W, Hh, fr);

      // grain: knock specks out of everything lit, then let the bloom smooth the glow back over them
      if (pattern) {
        g.save();
        g.globalAlpha = 0.38;
        g.translate(calm ? 0 : Math.floor(Math.random() * 160), calm ? 0 : Math.floor(Math.random() * 160));
        g.fillStyle = pattern; // black specks of random strength
        g.fillRect(-160, -160, W + 160, Hh + 160);
        g.restore();
      }
      bloom(g, steps);
      paperFace(g, cam, fr);

      // darken towards the edges
      const v = g.createRadialGradient(W * 0.5, Hh * 0.5, Math.min(W, Hh) * 0.35, W * 0.5, Hh * 0.5, Math.hypot(W, Hh) * 0.62);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(2,6,23,0.8)');
      g.fillStyle = v;
      g.fillRect(0, 0, W, Hh);

      const moving = Math.abs(shot.yaw - want.yaw) + Math.abs(shot.dist - want.dist) + Math.abs(shot.sx - want.sx) > 0.002;
      // The home page keeps the board alive. Behind an app page it only finishes its opening reveal and the camera's
      // glide, then sleeps: a full-screen bloom every frame costs phones battery while someone fills in a form.
      // Scrolling, resizing or going back home wakes it (kick).
      if (moving || (!calm && (homeRef.current || t < 2.4))) raf = requestAnimationFrame(frame);
      else raf = 0;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const point = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') leanTo = [(e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1];
    };

    raf = requestAnimationFrame(frame);
    window.addEventListener('scroll', kick, { passive: true });
    window.addEventListener('resize', kick);
    window.addEventListener('pointermove', point, { passive: true });
    still.addEventListener('change', kick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', kick);
      window.removeEventListener('resize', kick);
      window.removeEventListener('pointermove', point);
      still.removeEventListener('change', kick);
    };
  }, []);

  useEffect(() => {
    // a change of page moves the camera: wake a reduced-motion loop that has gone to sleep
    window.dispatchEvent(new Event('scroll'));
  }, [home]);

  return <canvas ref={ref} class="board" aria-hidden="true" />;
}

// ------------------------------------------------------------------ marks

/** The small mark after a headline. */
export function Star() {
  return (
    <svg class="star" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M5 0.5v9M1.1 2.75l7.8 4.5M1.1 7.25l7.8-4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  );
}
