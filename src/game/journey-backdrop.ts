import {
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  FrontSide,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { PALETTE } from '../scenes/shared/palette';
import { rng } from '../scenes/shared/placeholders';

/*
 * The mountains round the journey board as one painted picture, like the backdrop of a toy
 * theatre: a band that stands on the board's edge along the lake side, the back and the
 * Zugerberg side, with rounded corners, painted in flat two-tone low-poly peaks. The far shore
 * of the lake on the west, the snowy Alps behind, the wooded Zugerberg to the east. The sky is
 * left out (cut out with alpha), so in AR the room shows above the ridges. One mesh, one draw
 * call; it faces the board and cannot be seen from behind.
 */

/** Height of the picture above the board (metres). */
const HEIGHT = 15;
/** It reaches down over the side of the board's plate (0.8 thick under y = 0). */
const FOOT = -0.8;
/** How far the side panels come forward along the board (z, metres). */
const SIDE_TO = 6;
const CORNER = 6;
const PX_PER_M = 28;

type Pt = [number, number];

/** The band's ground line: west side (lake) → back → east side (Zugerberg), outside the board. */
function groundLine(halfW: number, halfD: number, east: number, back: number): Pt[] {
  const pts: Pt[] = [];
  const x0 = -halfW - 0.05;
  const x1 = halfW + east + 0.05;
  const zb = -halfD - back - 0.05;
  const step = 1;
  for (let z = SIDE_TO; z > zb + CORNER; z -= step) pts.push([x0, z]);
  for (let a = 0; a <= 8; a++) {
    const t = Math.PI + (a / 8) * (Math.PI / 2);
    pts.push([x0 + CORNER + Math.cos(t) * CORNER, zb + CORNER + Math.sin(t) * CORNER]);
  }
  for (let x = x0 + CORNER + step; x < x1 - CORNER; x += step) pts.push([x, zb]);
  for (let a = 0; a <= 8; a++) {
    const t = Math.PI * 1.5 + (a / 8) * (Math.PI / 2);
    pts.push([x1 - CORNER + Math.cos(t) * CORNER, zb + CORNER + Math.sin(t) * CORNER]);
  }
  for (let z = zb + CORNER + step; z <= SIDE_TO; z += step) pts.push([x1, z]);
  return pts;
}

const hex = (c: number) => `#${new Color(c).getHexString()}`;
const shade = (c: number, k: number) => `#${new Color(c).multiplyScalar(k).getHexString()}`;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * One range of peaks: a zigzag of peaks and valleys across the picture, each slope filled down
 * to the foot in a lit or a shaded tone (light from the left), snow on the peaks above `snow`.
 */
function range(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  r: () => number,
  o: { spacing: number; height: (u: number) => number; jag: number; base: number; lit: number; dark: number; snow?: number },
): void {
  const pts: Pt[] = [];
  let x = -o.spacing * r();
  let peak = true;
  while (x < W + o.spacing) {
    const u = Math.min(1, Math.max(0, x / W));
    const top = o.height(u);
    const y = peak ? top * (1 - o.jag * 0.35 * r()) : top * (0.45 + 0.3 * r());
    pts.push([x, H - o.base - y]);
    x += o.spacing * (0.35 + 0.65 * r());
    peak = !peak;
  }
  const foot = H;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const rising = by < ay;
    g.fillStyle = rising ? hex(o.lit) : hex(o.dark);
    g.beginPath();
    g.moveTo(ax, ay);
    g.lineTo(bx, by);
    g.lineTo(bx, foot);
    g.lineTo(ax, foot);
    g.closePath();
    g.fill();
    // a lighter facet down the middle of the lit slope: reads as a rock face catching the sun
    if (rising && r() < 0.6) {
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      g.fillStyle = shade(o.lit, 1.08);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(mx, my);
      g.lineTo(mx + (bx - mx) * 0.4, foot);
      g.lineTo(bx, foot);
      g.closePath();
      g.fill();
    }
  }
  if (o.snow === undefined) return;
  // snow caps: on every peak that rises above the snow line, cut at a ragged line below it
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i];
    const [lx, ly] = pts[i - 1];
    const [rx, ry] = pts[i + 1];
    if (py > ly || py > ry) continue; // not a peak
    const line = H - o.base - o.snow;
    if (py > line - 6) continue;
    // the cap ends above both valleys beside the peak (never past them: that would smear sideways)
    const depth = Math.min(line, py + (line - py) * (0.55 + 0.25 * r()), ly - 3, ry - 3);
    if (depth < py + 6) continue;
    const at = (x0: number, y0: number) => {
      const t = Math.min(1, (depth - py) / (y0 - py));
      return [px + (x0 - px) * t, depth] as Pt;
    };
    const L = at(lx, ly);
    const R = at(rx, ry);
    const mid = (px + (L[0] + R[0]) / 2) / 2;
    g.fillStyle = '#f7f9fb';
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(L[0], L[1]);
    g.lineTo((L[0] + mid) / 2, depth + 7);
    g.lineTo(mid, depth - 4);
    g.lineTo(px, py + (depth - py) * 0.6);
    g.closePath();
    g.fill();
    g.fillStyle = '#d5dfea';
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px, py + (depth - py) * 0.6);
    g.lineTo((mid + R[0]) / 2, depth + 5);
    g.lineTo(R[0], R[1]);
    g.closePath();
    g.fill();
  }
}

/** A row of little firs along a ridge line (the Zugerberg's forest, the near hills). */
function firs(g: CanvasRenderingContext2D, r: () => number, ridge: (x: number) => number, from: number, to: number) {
  for (let x = from; x < to; x += 7 + r() * 9) {
    const y = ridge(x) + 4 + r() * 10;
    const h = 18 + r() * 16;
    const w = h * 0.42;
    g.fillStyle = r() < 0.5 ? '#2f5a3a' : '#3a6a43';
    g.beginPath();
    g.moveTo(x, y - h);
    g.lineTo(x + w / 2, y);
    g.lineTo(x - w / 2, y);
    g.closePath();
    g.fill();
    g.fillStyle = '#26492f';
    g.beginPath();
    g.moveTo(x, y - h);
    g.lineTo(x + w / 2, y);
    g.lineTo(x, y);
    g.closePath();
    g.fill();
  }
}

function paint(W: number, H: number, uWestEnd: number, uEastStart: number, seed: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const r = rng(seed);
  const back = (u: number) => smooth(uWestEnd - 0.08, uWestEnd + 0.06, u) * (1 - smooth(uEastStart - 0.06, uEastStart + 0.08, u));
  const east = (u: number) => smooth(uEastStart - 0.04, uEastStart + 0.1, u);
  const west = (u: number) => 1 - smooth(uWestEnd - 0.06, uWestEnd + 0.08, u);
  // the Alps far behind: tall, cold blue, snow on top (only behind the board, fading at the sides)
  range(g, W, H, r, {
    spacing: 150,
    height: (u) => H * (0.36 + 0.42 * back(u) + 0.1 * west(u)),
    jag: 1,
    base: H * 0.12,
    lit: 0xa9bed3,
    dark: 0x8399b2,
    snow: H * 0.52,
  });
  // the middle range: the far shore of the lake in the west, the foothills behind the board
  range(g, W, H, r, {
    spacing: 120,
    height: (u) => H * (0.36 + 0.14 * west(u) - 0.12 * east(u)),
    jag: 0.8,
    base: H * 0.08,
    lit: 0x7f9d9a,
    dark: 0x64817f,
  });
  // the Zugerberg: one long wooded ridge rising on the east side, low green hills elsewhere
  const ridge = (x: number) => {
    const u = x / W;
    const zb = east(u);
    const hill = H * (0.17 + 0.05 * Math.sin(u * 61) + 0.03 * Math.sin(u * 137));
    return H - H * 0.05 - (hill * (1 - zb) + H * (0.36 + 0.04 * Math.sin(u * 40)) * zb);
  };
  g.fillStyle = hex(0x5a8a4e);
  g.beginPath();
  g.moveTo(0, H);
  for (let x = 0; x <= W; x += 16) g.lineTo(x, ridge(x));
  g.lineTo(W, H);
  g.closePath();
  g.fill();
  // the shaded side of each hill: where the ridge falls away to the right
  g.fillStyle = hex(0x4d7a44);
  for (let x = 0; x < W; x += 16) {
    if (ridge(x + 16) <= ridge(x)) continue;
    g.beginPath();
    g.moveTo(x, ridge(x));
    g.lineTo(x + 16, ridge(x + 16));
    g.lineTo(x + 16, H);
    g.lineTo(x, H);
    g.closePath();
    g.fill();
  }
  firs(g, r, ridge, W * (uEastStart - 0.05), W);
  firs(g, r, ridge, 0, W * (uEastStart - 0.05));
  // the meadow at the foot, the same green as the board, so the picture grows out of it
  const foot = H * 0.06;
  g.fillStyle = hex(PALETTE.meadow);
  g.fillRect(0, H - foot, W, foot);
  return c;
}

/** `east`, `back`: how far past the board's east and back edges it stands (behind the hills). */
export function buildBackdrop(halfW: number, halfD: number, east = 0, back = 0, seed = 11): Mesh {
  const line = groundLine(halfW, halfD, east, back);
  const dist: number[] = [0];
  for (let i = 1; i < line.length; i++) dist.push(dist[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = dist[dist.length - 1];
  const westLen = dist[line.findIndex(([, z]) => z <= -halfD - back - 0.05 + 0.01)] ?? total * 0.25;
  const eastFrom = dist[line.findIndex(([x], i) => i > 0 && x >= halfW + east + 0.04)] ?? total * 0.75;
  const tall = HEIGHT - FOOT;
  const W = Math.min(4096, Math.round(total * PX_PER_M));
  const H = Math.round(tall * PX_PER_M);
  const canvas = paint(W, H, westLen / total, eastFrom / total, seed);

  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < line.length; i++) {
    const [x, z] = line[i];
    const u = dist[i] / total;
    pos.push(x, FOOT, z, x, HEIGHT, z);
    uv.push(u, 0, u, 1);
  }
  const idx: number[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  // the front side must face the board: check the first quad against the way in, flip if not
  const p = (k: number) => new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const n = p(2).sub(p(0)).cross(p(1).sub(p(0)));
  const inward = new Vector3(-line[0][0], 0, -line[0][1]);
  if (n.dot(inward) < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = LinearMipmapLinearFilter;
  const m = new Mesh(geo, new MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: FrontSide }));
  m.name = 'backdrop';
  return m;
}
