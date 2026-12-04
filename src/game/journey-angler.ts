import { BufferGeometry, CylinderGeometry, Group, Line, LineBasicMaterial, Mesh, MeshLambertMaterial, SphereGeometry, Vector3 } from 'three';

/*
 * A fishing rod for the people on the jetty: a bamboo rod held out over the water from the hand,
 * the line hanging down to a red and white float. The float bobs on the waves and now and then
 * dips under, and the rod tip gives a little tug with it: someone has a bite.
 * In the angler's own frame: its feet at the origin, facing +z (the water ahead).
 */

const ROD = 2.6;
const rodMat = new MeshLambertMaterial({ color: 0xc8a165, flatShading: true });
const red = new MeshLambertMaterial({ color: 0xd8342c, flatShading: true });
const white = new MeshLambertMaterial({ color: 0xf6f3ea, flatShading: true });
const lineMat = new LineBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.6 });

export interface Rod {
  group: Group;
  update(t: number): void;
}

/**
 * `hand`: the hand that holds the rod (the rod runs through it, its butt a little behind),
 * `water`: the water's height, both in the angler's frame.
 * `phase` keeps two anglers from getting their bites at the same moment.
 */
export function fishingRod(hand: Vector3, water: number, phase = 0): Rod {
  const group = new Group();
  group.name = 'fishing-rod';
  // held out ahead and up, the butt resting behind the hand
  const LIFT = 0.75;
  const BUTT = 0.3;
  const pivot = new Group();
  pivot.position.copy(hand).add(new Vector3(0, -Math.cos(LIFT) * BUTT, -Math.sin(LIFT) * BUTT));
  group.add(pivot);
  const rod = new Mesh(new CylinderGeometry(0.02, 0.04, ROD, 5).translate(0, ROD / 2, 0), rodMat);
  rod.rotation.x = LIFT;
  pivot.add(rod);
  const float = new Group();
  const top = new Mesh(new SphereGeometry(0.07, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), red);
  const bottom = new Mesh(new SphereGeometry(0.07, 6, 3, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), white);
  float.add(top, bottom);
  group.add(float);
  const lineGeo = new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
  const line = new Line(lineGeo, lineMat);
  line.frustumCulled = false;
  group.add(line);
  const tip = new Vector3();
  const pos = lineGeo.attributes.position;
  return {
    group,
    update(t) {
      // a bite every 9 s or so: the float dips twice, the rod tip tugs with it
      const c = (t + phase) % 9;
      const bite = c > 7 && c < 8.2 ? Math.max(0, Math.sin((c - 7) * Math.PI * 2.5)) : 0;
      rod.rotation.x = LIFT + bite * 0.07 + Math.sin(t * 0.9 + phase) * 0.015;
      rod.updateMatrix();
      pivot.updateMatrix();
      tip.set(0, ROD, 0).applyMatrix4(rod.matrix).applyMatrix4(pivot.matrix);
      float.position.set(tip.x, water + Math.sin(t * 1.6 + phase) * 0.02 - bite * 0.07, tip.z + 0.15);
      pos.setXYZ(0, tip.x, tip.y, tip.z);
      pos.setXYZ(1, float.position.x, float.position.y + 0.06, float.position.z);
      pos.needsUpdate = true;
    },
  };
}
