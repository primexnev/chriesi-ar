import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';
import { PALETTE } from '../scenes/shared/palette';

/*
 * The moving surface of Lake Zug: a grid over the lake part of the board that follows the
 * shore exactly, its points lifted by a few slow waves in the vertex shader. Flat shading turns
 * the tilted facets into glints that wander across the water; wave crests are a shade lighter.
 * The waves die down towards the shore and the board's edge, so the water meets both cleanly.
 * One mesh, no work on the CPU per frame: `update(t)` only sets the time.
 */

/** Height of the calm water (just over the lake card's top) and of the waves (metres). */
const LEVEL = 0.075;
const AMP = 0.03;

export interface LakeWater {
  mesh: Mesh;
  update(t: number): void;
}

export function lakeWater(halfW: number, halfD: number, shoreX: (z: number) => number): LakeWater {
  const ROWS = 32;
  const COLS = 18;
  const pos: number[] = [];
  const calm: number[] = [];
  for (let j = 0; j <= ROWS; j++) {
    const z = -halfD + (j / ROWS) * halfD * 2;
    const x1 = shoreX(z);
    for (let i = 0; i <= COLS; i++) {
      const u = i / COLS;
      // a little jitter inside, so the facets are not one regular pattern
      const ji = i > 0 && i < COLS && j > 0 && j < ROWS ? Math.sin(i * 12.9898 + j * 78.233) * 0.25 : 0;
      const x = -halfW + (u + ji / COLS) * (x1 + halfW);
      pos.push(x, LEVEL, z);
      const edge = Math.min(u, 1 - u, j / ROWS, 1 - j / ROWS);
      calm.push(Math.min(1, edge * 6));
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < ROWS; j++)
    for (let i = 0; i < COLS; i++) {
      const a = j * (COLS + 1) + i;
      const b = a + COLS + 1;
      // alternate the diagonal: low-poly water, not stripes
      if ((i + j) % 2) idx.push(a, b, a + 1, a + 1, b, b + 1);
      else idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('wave', new Float32BufferAttribute(calm, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const time = { value: 0 };
  const mat = new MeshLambertMaterial({ color: PALETTE.lake, flatShading: true });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        attribute float wave;
        varying float vCrest;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float w = sin(position.x * 0.85 + uTime * 1.3)
                + 0.7 * sin(position.z * 1.1 - uTime * 1.05)
                + 0.5 * sin((position.x + position.z) * 0.45 + uTime * 0.7);
        w /= 2.2;
        transformed.y += w * ${AMP.toFixed(3)} * wave;
        vCrest = w * wave;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCrest;')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.86, 0.94, 1.0), smoothstep(0.45, 0.95, vCrest) * 0.35);`,
      );
  };
  mat.customProgramCacheKey = () => 'lake-water';
  const mesh = new Mesh(geo, mat);
  mesh.name = 'lake-water';
  return { mesh, update: (t) => (time.value = t) };
}
