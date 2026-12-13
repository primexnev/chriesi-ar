import {
  AnimationClip,
  Box3,
  DirectionalLight,
  HemisphereLight,
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { MovePortraits } from './journey-ui';
import { Runner, type RunnerPose } from './runner';

/** Pixels of one picture: sharp in the 92 px badge on a phone. */
const SIZE = 192;

/**
 * The chosen walker in each move (jump, duck, step aside), drawn once into small pictures for the
 * move badge, so the child sees its own walker do the move. A small renderer of its own (not the
 * AR one, whose camera may be the phone's) is made, used and given back at once.
 */
export function movePortraits(model: () => Object3D, clips: AnimationClip[]): MovePortraits {
  let renderer: WebGLRenderer | null = null;
  try {
    const canvas = document.createElement('canvas');
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(SIZE, Math.round(SIZE * (36 / 34)), false);
    renderer.setClearColor(0x000000, 0);
    const scene = new Scene();
    scene.add(new HemisphereLight(0xffffff, 0xb59a78, 2.2));
    const sun = new DirectionalLight(0xffffff, 1.6);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const camera = new PerspectiveCamera(24, 34 / 36, 0.1, 50);
    const out: MovePortraits = {};
    let frame = 0;
    const shots: Array<[keyof MovePortraits, RunnerPose, number, number]> = [
      ['up', 'jump', 0.35, 0],
      ['down', 'slide', 0.5, 0],
      ['side', 'run', 0.32, 5],
    ];
    for (const [kind, pose, secs, speed] of shots) {
      const kid = new Runner(model(), clips);
      kid.ladder.removeFromParent();
      kid.carrying = false;
      kid.pose = pose;
      for (let t = 0; t < secs; t += 1 / 60) kid.update(1 / 60, speed);
      // seen from the side, a little from the front: the walker runs to the right in the picture
      kid.root.rotation.y = -Math.PI / 2 - 0.35; // faces −z: now to +x, turned a little to the camera
      scene.add(kid.root);
      if (!frame) {
        // one frame for every move, from the walker standing: the feet on the badge's ground
        kid.root.updateMatrixWorld(true);
        const box = new Box3().setFromObject(kid.root);
        const size = box.getSize(new Vector3());
        frame = Math.max(size.y, Math.max(size.x, size.z) * (36 / 34)) * 1.1;
      }
      const dist = frame / 2 / Math.tan((camera.fov * Math.PI) / 360);
      camera.position.set(0, frame / 2, dist);
      camera.lookAt(0, frame / 2, 0);
      renderer.render(scene, camera);
      out[kind] = canvas.toDataURL('image/png');
      scene.remove(kid.root);
      kid.dispose();
    }
    return out;
  } catch {
    // no WebGL for a second canvas: the badge keeps its little figure
    return {};
  } finally {
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
