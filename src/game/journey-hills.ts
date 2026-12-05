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
 * Low green hills round the back and the east side of the journey board, in metres like the
 * board: level with it at its edge, rolling up to a few metres away from it, with patches of fir
 * forest and soil showing on the cut sides. Nothing in front of the town, nothing on the board.
 * The painted mountains stand behind them, at the hills' outer edge.
 */

/** How far the hills reach past the board's back edge and its east edge (metres). */
export const HILLS_BACK = 9;
export const HILLS_EAST = 8;
const STEP = 1.2;
/** Down to the bottom of the board's plate. */
const SKIRT = -0.8;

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

export function buildHills(halfW: number, halfD: number): Group {
  const x0 = -halfW, x1 = halfW + HILLS_EAST, z0 = -halfD - HILLS_BACK, z1 = halfD;
  /** Ground height: 0 on the board and at its edge, rolling hills further out. */
  const height = (x: number, z: number): number => {
    const ox = Math.max(0, x - halfW), oz = Math.max(0, -halfD - z);
    const out = Math.hypot(ox, oz);
    if (out === 0) return 0;
    // the back rises a little higher than the east side; the east side flattens towards the front
    const back = oz >= ox ? 1 : 0;
    const amp = back ? 4.6 : 3.6 * smooth(halfD + 1, halfD - 10, z);
    const climb = smooth(0, 7.5, out);
    const swell = 0.4 + 0.6 * noise(x * 0.11 + 7, z * 0.11 - 3);
    const hummock = 0.7 * noise(x * 0.32, z * 0.32);
    return climb * (amp * swell + hummock);
  };

  const nx = Math.round((x1 - x0) / STEP), nz = Math.round((z1 - z0) / STEP);
  const gx = (i: number) => x0 + (i / nx) * (x1 - x0), gz = (j: number) => z0 + (j / nz) * (z1 - z0);
  const H: number[][] = [];
  for (let i = 0; i <= nx; i++) {
    H[i] = [];
    for (let j = 0; j <= nz; j++) H[i][j] = height(gx(i), gz(j));
  }
  const onBoard = (x: number, z: number) => x < halfW && z > -halfD;

  const C = (hex: number) => new Color(hex);
  const COL = { meadow: C(PALETTE.meadow), meadowAlt: C(0x7caf4c), hill: C(0x6f9a5b), forest: C(0x557f45), rock: C(0xa39c8c) };
  const pos: number[] = [], col: number[] = [];
  const c = new Color();
  const face = (a: number[], b: number[], d: number[]) => {
    pos.push(...a, ...b, ...d);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const nX = uy * vz - uz * vy, nY = uz * vx - ux * vz, nZ = ux * vy - uy * vx;
    const flat = Math.abs(nY) / Math.hypot(nX, nY, nZ);
    const x = (a[0] + b[0] + d[0]) / 3, y = (a[1] + b[1] + d[1]) / 3, z = (a[2] + b[2] + d[2]) / 3;
    const n = noise(x * 0.4, z * 0.4);
    if (flat < 0.6 && y > 2.2) c.copy(COL.hill).lerp(COL.rock, 0.15 + 0.25 * n);
    else if (y > 2) c.copy(COL.hill).lerp(COL.forest, n);
    else c.copy(COL.meadow).lerp(COL.meadowAlt, n * smooth(0.1, 1.2, y));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  };
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const xa = gx(i), xb = gx(i + 1), za = gz(j), zb = gz(j + 1);
      if (onBoard((xa + xb) / 2, (za + zb) / 2)) continue;
      const A = [xa, H[i][j], za], B = [xb, H[i + 1][j], za], Cc = [xa, H[i][j + 1], zb], D = [xb, H[i + 1][j + 1], zb];
      face(A, Cc, B);
      face(B, Cc, D);
    }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const group = new Group();
  group.name = 'hills';
  const land = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  land.name = 'hills-land';
  group.add(land);

  // ---- the cut sides: soil down to the bottom of the board's plate
  const sp: number[] = [], sc: number[] = [];
  const soil = C(0x86593a), soilDark = C(0x6f4a30);
  const edge = (pts: Array<[number, number]>) => {
    for (let k = 0; k < pts.length - 1; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1];
      const ay = height(ax, az), by = height(bx, bz);
      sp.push(ax, ay, az, ax, SKIRT, az, bx, by, bz, bx, by, bz, ax, SKIRT, az, bx, SKIRT, bz);
      const t = k % 2 ? soil : soilDark;
      for (let q = 0; q < 6; q++) sc.push(t.r, t.g, t.b);
    }
  };
  const run = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n + 1 }, (_, k) => f(k / n));
  edge(run(nz, (t) => [x1, mix(z0, z1, t)])); // east, outermost
  edge(run(Math.round(HILLS_EAST / STEP), (t) => [mix(x1, halfW, t), z1])); // the east band's front end
  edge(run(nx, (t) => [mix(x0, x1, t), z0])); // back
  edge(run(Math.round(HILLS_BACK / STEP), (t) => [x0, mix(-halfD, z0, t)])); // the back band's west end
  const skirtGeo = new BufferGeometry();
  skirtGeo.setAttribute('position', new Float32BufferAttribute(sp, 3));
  skirtGeo.setAttribute('color', new Float32BufferAttribute(sc, 3));
  skirtGeo.computeVertexNormals();
  const skirt = new Mesh(skirtGeo, new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: 2 }));
  skirt.name = 'hills-skirt';
  group.add(skirt);

  // ---- fir forest in patches on the hills (one draw call)
  const firGeo = mergeGeometries([
    new ConeGeometry(0.9, 2.2, 6).translate(0, 1.7, 0),
    new ConeGeometry(0.68, 1.7, 6).translate(0, 2.7, 0),
    new CylinderGeometry(0.14, 0.18, 0.7, 4).translate(0, 0.35, 0),
  ])!;
  const MAX_FIRS = 90;
  const firs = new InstancedMesh(firGeo, new MeshLambertMaterial({ flatShading: true }), MAX_FIRS);
  firs.name = 'hill-firs';
  const shades = [0x3f6e3a, 0x4b7d40, 0x36603a, 0x557f45].map(C);
  const random = rng(4243);
  const dummy = new Object3D();
  let placed = 0;
  for (let tries = 0; placed < MAX_FIRS && tries < 6000; tries++) {
    const x = mix(x0 + 1, x1 - 1, random()), z = mix(z0 + 1, z1 - 1, random());
    if (onBoard(x, z)) continue;
    const out = Math.hypot(Math.max(0, x - halfW), Math.max(0, -halfD - z));
    if (out < 2.2) continue; // the board's own trees stand at its edge
    const h = height(x, z);
    if (Math.hypot(height(x + 0.8, z) - h, height(x, z + 0.8) - h) / 0.8 > 0.8) continue;
    if (noise(x * 0.13 + 40, z * 0.13) < 0.5) continue; // patches, not an even sprinkle
    const s = 0.7 + random() * 0.5;
    dummy.position.set(x, h - 0.12, z);
    dummy.rotation.set(0, random() * 6, 0);
    dummy.scale.set(s, s * (0.85 + random() * 0.35), s);
    dummy.updateMatrix();
    firs.setMatrixAt(placed, dummy.matrix);
    firs.setColorAt(placed, shades[placed % shades.length]);
    placed++;
  }
  firs.count = placed;
  group.add(firs);
  return group;
}
