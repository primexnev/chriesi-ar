import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../scenes/shared/palette';
import { rng } from '../scenes/shared/placeholders';

/*
 * The land around the journey board, in metres like the board itself: the board stays flat, the
 * terrain starts level with it at its edge and climbs away from it. Lake Zug runs on past the
 * west edge to cliffs on its far shore, the Zugerberg rises to the east, the snowy Alps behind the
 * board; only low meadow hills in front, so nothing stands between the camera and the town.
 * One flat-shaded mesh with vertex colours, one instanced fir forest, a soil skirt round the
 * outside so it reads as a cut-out piece of landscape.
 */

const STEP = 1.5;
/** How far the land reaches past each edge of the board (metres). */
const SIDE = 39;
const BACK = 48;
const FRONT = 15;
/** Level with the top of the board's lake (a 0.05 card laid at y = 0.02). */
const WATER = 0.07;
const SKIRT = -6;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return mix(mix(hash(ix, iz), hash(ix + 1, iz), u), mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v);
}
/** Ridged fractal noise in [0, 1]: sharp crests, the shape of mountain ranges. */
function ridged(x: number, z: number): number {
  let sum = 0, amp = 0.55, f = 1, norm = 0;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(noise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / norm;
}

export interface Terrain {
  group: Group;
  /** Ground height (metres) outside the board; 0 on the board. */
  heightAt(x: number, z: number): number;
}

export function buildTerrain(halfW: number, halfD: number, shoreX: (z: number) => number): Terrain {
  /** 1 on the lake side of the shore (carried on past the board), 0 on land. */
  const lakeAt = (x: number, z: number) => smooth(-4, 4, shoreX(Math.max(-halfD, Math.min(halfD, z))) - x);
  /** Water depth and land height before the water is filled in (may be below WATER). */
  const raw = (x: number, z: number): number => {
    const ox = Math.max(0, Math.abs(x) - halfW), oz = Math.max(0, Math.abs(z) - halfD);
    const out = Math.hypot(ox, oz);
    if (out === 0) return 0;
    // which side of the board: each has its own range
    const back = smooth(-0.85, -1.25, z / halfD);
    const front = smooth(0.85, 1.25, z / halfD);
    const east = smooth(0.85, 1.2, x / halfW);
    const west = smooth(0.85, 1.2, -x / halfW);
    const amp = Math.max(back * 34, east * 19 * (1 - 0.75 * front), west * 27 * (1 - 0.8 * front), 2.2);
    // the lake carries on west of the shore: its far shore rises only after open water
    const lake = lakeAt(x, z);
    const start = mix(1.5, 10, lake);
    const climb = smooth(start, start + mix(16, 9, lake), out);
    // ranges: ridged noise for crests, a broad swell so the peaks group into massifs
    const r = ridged(x * 0.045 + 3, z * 0.045 - 2);
    const swell = 0.45 + 0.55 * noise(x * 0.025 + 11, z * 0.025 + 5);
    let h = amp * climb * (0.25 + 0.75 * r) * swell;
    // cliff bands: the slope steps up in rock walls between ledges
    const band = 3.2;
    const k = h / band, fk = k - Math.floor(k);
    h = mix(h, (Math.floor(k) + smooth(0.55, 0.85, fk)) * band, 0.55 * smooth(3, 8, h));
    // front: soft meadow hummocks, nothing tall
    h += front * smooth(1, 6, out) * 1.4 * noise(x * 0.12, z * 0.12);
    return h - lake * 2.5 * (1 - climb);
  };
  const isWet = (x: number, z: number, r: number) => r < WATER && lakeAt(x, z) > 0.5;
  const heightAt = (x: number, z: number) => {
    const r = raw(x, z);
    return isWet(x, z, r) ? WATER : r;
  };

  const x0 = -halfW - SIDE, x1 = halfW + SIDE, z0 = -halfD - BACK, z1 = halfD + FRONT;
  const nx = Math.round((x1 - x0) / STEP), nz = Math.round((z1 - z0) / STEP);
  const gx = (i: number) => x0 + i * STEP, gz = (j: number) => z0 + j * STEP;
  const H: number[][] = [];
  const wet: boolean[][] = [];
  for (let i = 0; i <= nx; i++) {
    H[i] = [];
    wet[i] = [];
    for (let j = 0; j <= nz; j++) {
      const r = raw(gx(i), gz(j));
      wet[i][j] = isWet(gx(i), gz(j), r);
      H[i][j] = wet[i][j] ? WATER : r;
    }
  }
  const onBoard = (x: number, z: number) => Math.abs(x) < halfW && Math.abs(z) < halfD;

  const C = (hex: number) => new Color(hex);
  const COL = {
    meadow: C(PALETTE.meadow), meadowAlt: C(0x7caf4c), forest: C(0x557f45), hill: C(0x6f9a5b), alpine: C(0x9aae72),
    rock: C(0xa3a2b0), rockDark: C(0x7f8296), snow: C(0xfafcff), snowShade: C(0xdbe5f1), lake: C(PALETTE.lake),
    sand: C(0xe6d3a0), haze: C(PALETTE.sky),
  };
  const pos: number[] = [], col: number[] = [];
  const c = new Color();
  const face = (a: number[], b: number[], d: number[], water: boolean) => {
    pos.push(...a, ...b, ...d);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nX = uy * vz - uz * vy, nY = uz * vx - ux * vz, nZ = ux * vy - uy * vx;
    const flat = Math.abs(nY) / Math.hypot(nX, nY, nZ);
    const x = (a[0] + b[0] + d[0]) / 3, y = (a[1] + b[1] + d[1]) / 3, z = (a[2] + b[2] + d[2]) / 3;
    const n = noise(x * 0.4, z * 0.4);
    if (water) c.copy(COL.lake);
    else if (y < 0.35 && lakeAt(x, z) > 0.2) c.copy(COL.sand);
    else {
      const snowLine = 14 + 4 * noise(x * 0.08, z * 0.08);
      if (y > snowLine && flat > 0.35) c.copy(COL.snow).lerp(COL.snowShade, smooth(0.8, 0.5, flat));
      else if (flat < 0.62 && y > 1.2) c.copy(COL.rock).lerp(COL.rockDark, n);
      else if (y > 13) c.copy(COL.alpine).lerp(COL.rock, n * 0.6);
      else if (y > 2.5) c.copy(COL.hill).lerp(COL.forest, n);
      else c.copy(COL.meadow).lerp(COL.meadowAlt, n * smooth(0.2, 1.5, y));
    }
    // aerial haze: the far ranges fade towards the sky
    const far = Math.hypot(Math.max(0, Math.abs(x) - halfW), Math.max(0, Math.abs(z) - halfD));
    c.lerp(COL.haze, 0.38 * smooth(12, 46, far));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const xa = gx(i), xb = gx(i + 1), za = gz(j), zb = gz(j + 1);
      if (onBoard((xa + xb) / 2, (za + zb) / 2)) continue;
      const A = [xa, H[i][j], za], B = [xb, H[i + 1][j], za], Cc = [xa, H[i][j + 1], zb], D = [xb, H[i + 1][j + 1], zb];
      face(A, Cc, B, wet[i][j] && wet[i][j + 1] && wet[i + 1][j]);
      face(B, Cc, D, wet[i + 1][j] && wet[i][j + 1] && wet[i + 1][j + 1]);
    }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const group = new Group();
  group.name = 'terrain';
  const land = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  land.name = 'mountains';
  group.add(land);

  // ---- the cut sides: rock above the water line, soil below
  const sp: number[] = [], sc: number[] = [];
  const soil = C(0x86593a), stone = C(0x8d8478);
  const edge = (pts: Array<[number, number, number]>) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, ay, az] = pts[k], [bx, by, bz] = pts[k + 1];
      sp.push(ax, ay, az, ax, SKIRT, az, bx, by, bz, bx, by, bz, ax, SKIRT, az, bx, SKIRT, bz);
      const t = Math.max(ay, by) > 4 ? stone : soil;
      for (let q = 0; q < 6; q++) sc.push(t.r, t.g, t.b);
    }
  };
  const line = (n: number, f: (k: number) => [number, number]) =>
    Array.from({ length: n + 1 }, (_, k): [number, number, number] => {
      const [i, j] = f(k);
      return [gx(i), H[i][j], gz(j)];
    });
  edge(line(nx, (k) => [k, nz])); // front, faces the reader
  edge(line(nx, (k) => [nx - k, 0]));
  edge(line(nz, (k) => [0, nz - k]));
  edge(line(nz, (k) => [nx, k]));
  const skirtGeo = new BufferGeometry();
  skirtGeo.setAttribute('position', new Float32BufferAttribute(sp, 3));
  skirtGeo.setAttribute('color', new Float32BufferAttribute(sc, 3));
  skirtGeo.computeVertexNormals();
  const skirt = new Mesh(skirtGeo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  skirt.name = 'terrain-skirt';
  group.add(skirt);

  // ---- fir forest on the lower slopes (one draw call)
  const firGeo = mergeGeometries([
    new ConeGeometry(0.9, 2.2, 6).translate(0, 1.7, 0),
    new ConeGeometry(0.68, 1.7, 6).translate(0, 2.7, 0),
    new CylinderGeometry(0.14, 0.18, 0.7, 4).translate(0, 0.35, 0),
  ])!;
  const MAX_FIRS = 520;
  const firs = new InstancedMesh(firGeo, new MeshLambertMaterial({ flatShading: true }), MAX_FIRS);
  firs.name = 'mountain-firs';
  const shades = [0x3f6e3a, 0x4b7d40, 0x36603a, 0x557f45].map(C);
  const random = rng(4242);
  const dummy = new Object3D();
  let placed = 0;
  for (let tries = 0; placed < MAX_FIRS && tries < 20000; tries++) {
    const x = mix(x0 + 2, x1 - 2, random()), z = mix(z0 + 2, z1 - 2, random());
    const out = Math.hypot(Math.max(0, Math.abs(x) - halfW), Math.max(0, Math.abs(z) - halfD));
    // keep the strip in front of the town open: firs there would stand in front of the houses
    if (out < (z > halfD ? 7 : 2.5)) continue;
    const h = raw(x, z);
    if (h < 0.6 || h > 13) continue;
    const slope = Math.hypot(raw(x + 0.8, z) - h, raw(x, z + 0.8) - h) / 0.8;
    if (slope > 0.9) continue;
    // forests in patches, not an even sprinkle
    if (noise(x * 0.09 + 40, z * 0.09) < 0.45) continue;
    const s = (0.75 + random() * 0.6) * (1 - h / 30);
    dummy.position.set(x, h - 0.15, z);
    dummy.rotation.set(0, random() * 6, 0);
    dummy.scale.set(s, s * (0.85 + random() * 0.35), s);
    dummy.updateMatrix();
    firs.setMatrixAt(placed, dummy.matrix);
    firs.setColorAt(placed, shades[placed % shades.length]);
    placed++;
  }
  firs.count = placed;
  group.add(firs);

  return { group, heightAt };
}
