import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from '../scenes/shared/palette';

/*
 * Boats on Lake Zug, low poly but shaped like boats: a hull that narrows to a pointed bow and
 * a V under the waterline, a raised sheer at the bow, a wooden deck. Sailboats with mast,
 * boom, mainsail and jib; a rowing boat with benches and oars; the white lake ship with its
 * blue band, cabin windows and the Swiss flag. Each boat is one mesh (vertex colours, one draw
 * call), length along local +x (the bow), the waterline at y = 0.
 */

type Part = [BufferGeometry, number];

const material = new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide });

function build(parts: Part[], name: string): Mesh {
  const c = new Color();
  const geos = parts.map(([g, hex]) => {
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    geo.deleteAttribute('normal');
    c.set(hex);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    return geo;
  });
  const merged = mergeGeometries(geos)!;
  merged.computeVertexNormals();
  const m = new Mesh(merged, material);
  m.name = name;
  return m;
}

function tris(pts: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  return g;
}

/**
 * The hull: stations from stern to bow, each a V (sheer, chine, keel). Returns the side skin,
 * the deck and the transom as parts; `band` paints a stripe just under the sheer.
 */
function hull(len: number, beam: number, depth: number, color: number, deck: number, band?: number): Part[] {
  const N = 9;
  const draft = depth * 0.45; // below the waterline
  const st = Array.from({ length: N }, (_, i) => {
    const t = i / (N - 1);
    const x = -len / 2 + t * len;
    const w = (beam / 2) * (t < 0.45 ? 0.78 + 0.22 * Math.sin((t / 0.45) * Math.PI * 0.5) : Math.cos(((t - 0.45) / 0.55) * Math.PI * 0.5)) + 0.01;
    const top = depth - draft + depth * 0.28 * t * t; // the sheer rises towards the bow
    const keel = -draft * (t < 0.85 ? 1 : 1 - (t - 0.85) / 0.15 * 0.8);
    return { x, w, top, chine: keel * 0.35, keel };
  });
  const side: number[] = [], stripe: number[] = [], top: number[] = [];
  const quad = (out: number[], a: number[], b: number[], c: number[], d: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < N - 1; i++) {
    const p = st[i], q = st[i + 1];
    for (const s of [-1, 1]) {
      const bandH = band ? Math.min(0.12, depth * 0.22) : 0;
      // sheer → band → chine → keel
      quad(band ? stripe : side, [p.x, p.top, s * p.w], [q.x, q.top, s * q.w], [q.x, q.top - bandH, s * q.w * 0.98], [p.x, p.top - bandH, s * p.w * 0.98]);
      quad(side, [p.x, p.top - bandH, s * p.w * 0.98], [q.x, q.top - bandH, s * q.w * 0.98], [q.x, q.chine, s * q.w * 0.8], [p.x, p.chine, s * p.w * 0.8]);
      quad(side, [p.x, p.chine, s * p.w * 0.8], [q.x, q.chine, s * q.w * 0.8], [q.x, q.keel, 0], [p.x, p.keel, 0]);
    }
    // deck, a little below the sheer so a gunwale shows
    const dy = 0.03;
    quad(top, [p.x, p.top - dy, -p.w * 0.92], [q.x, q.top - dy, -q.w * 0.92], [q.x, q.top - dy, q.w * 0.92], [p.x, p.top - dy, p.w * 0.92]);
  }
  // transom (the flat stern)
  const s0 = st[0];
  const transom = [
    s0.x, s0.top, -s0.w, s0.x, s0.top, s0.w, s0.x, s0.chine, s0.w * 0.8,
    s0.x, s0.top, -s0.w, s0.x, s0.chine, s0.w * 0.8, s0.x, s0.chine, -s0.w * 0.8,
    s0.x, s0.chine, -s0.w * 0.8, s0.x, s0.chine, s0.w * 0.8, s0.x, s0.keel, 0,
  ];
  const parts: Part[] = [[tris(side), color], [tris(top), deck], [tris(transom), color]];
  if (band) parts.push([tris(stripe), band]);
  return parts;
}

const sheerAt = (len: number, depth: number, x: number) => {
  const t = (x + len / 2) / len;
  return depth * 0.55 + depth * 0.28 * t * t;
};

/** A dinghy-sized sailboat; `variant` picks the hull and sail colours. */
export function sailboat(variant: number): Mesh {
  const looks = [
    { hull: 0xffffff, band: PALETTE.zugBlue, sail: 0xfbf8ef, jib: 0xfbf8ef },
    { hull: 0x2a6fb5, band: 0xffffff, sail: 0xfbf8ef, jib: 0xf2b134 },
    { hull: 0xb4553a, band: 0xf4eedc, sail: 0xf4eedc, jib: 0xf4eedc },
    { hull: 0xf4eedc, band: PALETTE.cherry, sail: 0xffffff, jib: PALETTE.cherry },
  ][variant % 4];
  const len = 2.4, beam = 0.85, depth = 0.5;
  const parts = hull(len, beam, depth, looks.hull, 0xc79a5e, looks.band);
  const mx = 0.25, deckY = sheerAt(len, depth, mx) - 0.03, mastH = 3.1;
  parts.push([new CylinderGeometry(0.03, 0.04, mastH, 5).translate(mx, deckY + mastH / 2, 0), 0xe8e2d4]);
  // boom, a little over the deck towards the stern
  const boomY = deckY + 0.35, boomL = 1.25;
  parts.push([new CylinderGeometry(0.025, 0.025, boomL, 4).rotateZ(Math.PI / 2).translate(mx - boomL / 2, boomY, 0), 0xe8e2d4]);
  // mainsail: mast head, tack, clew (a slight belly: the leech is pushed out to one side)
  const head = [mx - 0.02, deckY + mastH - 0.1, 0];
  const tack = [mx - 0.02, boomY + 0.03, 0];
  const clew = [mx - boomL + 0.05, boomY + 0.03, 0.02];
  const mid = [mx - boomL * 0.45, boomY + (mastH - 0.4) * 0.42, 0.12];
  parts.push([tris([...head, ...tack, ...mid, ...tack, ...clew, ...mid]), looks.sail]);
  // jib: from high on the mast to the bow
  const bowX = len / 2 - 0.05, bowY = sheerAt(len, depth, bowX);
  parts.push([tris([mx + 0.03, deckY + mastH * 0.78, 0, bowX, bowY + 0.05, 0, mx + 0.08, deckY + 0.22, 0.05]), looks.jib]);
  // Zug's flag at the mast head: white and blue
  parts.push([new BoxGeometry(0.02, 0.12, 0.26).translate(mx, deckY + mastH + 0.02, -0.14), 0xffffff]);
  parts.push([new BoxGeometry(0.022, 0.04, 0.26).translate(mx, deckY + mastH + 0.02, -0.14), PALETTE.zugBlue]);
  return build(parts, 'sailboat');
}

/** A wooden rowing boat with two benches and its oars out. */
export function rowboat(): Mesh {
  const len = 1.9, beam = 0.85, depth = 0.42;
  const parts = hull(len, beam, depth, 0x9a6a40, 0x7a5230, 0xf4eedc);
  for (const x of [-0.35, 0.3]) parts.push([new BoxGeometry(0.16, 0.04, beam * 0.8).translate(x, sheerAt(len, depth, x) - 0.08, 0), 0xc79a5e]);
  for (const s of [-1, 1]) {
    const oar = new CylinderGeometry(0.02, 0.02, 1.4, 4).rotateX((s * Math.PI) / 2 - s * 0.35).translate(-0.05, 0.12, s * 0.75);
    const blade = new BoxGeometry(0.18, 0.02, 0.32).rotateX(-s * 0.35).translate(-0.05, -0.08, s * 1.4);
    parts.push([oar, 0xc79a5e], [blade, 0xc79a5e]);
  }
  return build(parts, 'rowboat');
}

/** The white passenger ship of Lake Zug: blue band, two decks of windows, the Swiss flag. */
export function lakeShip(): Mesh {
  const len = 6.4, beam = 1.6, depth = 0.8;
  const parts = hull(len, beam, depth, 0xffffff, 0xc79a5e, PALETTE.zugBlue);
  const deckY = sheerAt(len, depth, -0.4) - 0.03;
  // lower saloon with a band of windows, the sun deck on top, the wheelhouse at the front
  const cabin = (x: number, y: number, l: number, h: number, w: number) => {
    parts.push([new BoxGeometry(l, h, w).translate(x, y + h / 2, 0), 0xffffff]);
    parts.push([new BoxGeometry(l * 0.94, h * 0.38, w + 0.02).translate(x, y + h * 0.58, 0), 0x2b4a6b]);
  };
  cabin(-0.5, deckY, 3.8, 0.62, beam * 0.78);
  const sunY = deckY + 0.62;
  parts.push([new BoxGeometry(4.2, 0.06, beam * 0.86).translate(-0.5, sunY + 0.03, 0), 0xf4eedc]);
  cabin(0.85, sunY + 0.06, 0.8, 0.5, beam * 0.55);
  // railing round the sun deck
  for (const s of [-1, 1]) parts.push([new BoxGeometry(4.1, 0.05, 0.03).translate(-0.5, sunY + 0.28, s * beam * 0.42), 0xffffff]);
  parts.push([new BoxGeometry(0.03, 0.05, beam * 0.84).translate(-2.55, sunY + 0.28, 0), 0xffffff]);
  // the Swiss flag on a staff at the stern
  const sx = -len / 2 + 0.2, sy = sheerAt(len, depth, sx);
  parts.push([new CylinderGeometry(0.02, 0.02, 0.9, 4).translate(sx, sy + 0.45, 0), 0xe8e2d4]);
  parts.push([new BoxGeometry(0.34, 0.34, 0.02).translate(sx - 0.18, sy + 0.72, 0), 0xd52b1e]);
  parts.push([new BoxGeometry(0.2, 0.06, 0.025).translate(sx - 0.18, sy + 0.72, 0), 0xffffff]);
  parts.push([new BoxGeometry(0.06, 0.2, 0.025).translate(sx - 0.18, sy + 0.72, 0), 0xffffff]);
  // a short mast with a lamp over the wheelhouse
  parts.push([new ConeGeometry(0.05, 0.5, 4).translate(0.85, sunY + 0.81, 0), 0xe8e2d4]);
  return build(parts, 'lake-ship');
}

/** A swan: body, curved neck, head and orange beak (bow along +x like the boats). */
export function swan(): Mesh {
  const parts: Part[] = [
    [new SphereGeometry(0.3, 7, 5).scale(1.35, 0.6, 0.8).translate(0, 0.08, 0), 0xffffff],
    [new ConeGeometry(0.16, 0.3, 5).rotateZ(Math.PI / 2 + 0.5).translate(-0.4, 0.2, 0), 0xffffff],
    [new CylinderGeometry(0.05, 0.07, 0.42, 5).rotateZ(-0.25).translate(0.3, 0.34, 0), 0xffffff],
    [new SphereGeometry(0.08, 5, 4).translate(0.36, 0.57, 0), 0xffffff],
    [new ConeGeometry(0.035, 0.14, 4).rotateZ(-Math.PI / 2 - 0.3).translate(0.47, 0.54, 0), 0xf28c28],
  ];
  return build(parts, 'swan');
}
