import { a11y, buzz, easyText, setA11y, tapsThrough } from '../ui/a11y';
import {
  Box3,
  BoxGeometry,
  CircleGeometry,
  Color,
  MeshLambertMaterial,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  DoubleSide,
  Euler,
  InstancedMesh,
  Matrix4,
  Material,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Shape,
  ShapeGeometry,
  Mesh,
} from 'three';
import { AssetLibrary } from '../core/assets';
import { StoryClock, easeOut } from '../core/clock';
import { modelUrls, Models } from '../scenes/shared/models';
import { PALETTE } from '../scenes/shared/palette';
import { basket, mat, mesh } from '../scenes/shared/placeholders';
import { GestureInput, type Expectation, type SwipeDir, type Want } from './gestures';
import type { GameOptions } from './index';
import { buildJourneyWorld, MAP_HALF_W, shadowDisc, tapRing, villager, type JourneyWorld } from './journey-world';
import { JourneyUI, type HintKind } from './journey-ui';
import { fishingRod } from './journey-angler';
import { gameModelUrls } from './models';
import { movePortraits } from './move-portraits';
import { gameLadder, LADDER_LENGTH, Runner, runnerPlaceholder } from './runner';

/*
 * «Chriesi-Reise» — the game after the story, rebuilt after the teachers' review:
 *  - the whole world is seen from above at once, larger than the printed spread
 *  - the way is a path through the whole map, not a straight street
 *  - no clock, no rivals, no places: the child moves the walker on with one action per
 *    obstacle, and nothing can be lost. On the way each move (jump, duck, step aside) is a big
 *    round button with a little figure doing the move in it: no swipe on the scene, where a
 *    finger also moves the AR view. Tap, hold, rub and circle stay gestures on the scene.
 *  - help is always near: a hand shows the gesture, and after a while a big «Weiter» button
 *    (or Space / Enter) does it instead, so every child gets to the end
 */

/** Page units per metre: the 72 × 48 m board is ≈ 2.4 × 1.6 spread widths, bigger than the paper. */
const SCALE = 0.034;
/** The walker, a little bigger than life so the child always finds it. */
const RUNNER = 1.5;
/** Obstacles grow with the walker. */
const PROP = 1.3;
/** Basket size: ≈ 0.6 m across, carried in the right hand. */
const BASKET = 10;
/** Cherries in the basket: ≈ 0.3 m, big enough to count from above. */
const BASKET_CHERRY = 1.6;
/** Walking pace (m/s): calm, so the child can follow the walker along the path. */
const WALK = 4.6;
/** The walker stops this far (m) before an obstacle and waits for the gesture. */
const STOP_GAP = 2;
/** How far a lane change takes the child off the middle of the path (metres). */
const LANE = 1.25;
/** After this long without the gesture, the «Weiter» button appears. */
const HELP_AFTER_MS = 9000;
/** Practice obstacles (metres along the path): a second garland and log, between the cheering children. */
/** The second log comes 11 m or more before the last garland, so each gets its button in time. */
const PRACTICE = { garland: 56, log: 80 };
const CHERRIES = 5;
/** Laps of the race: a practice lap, a second, and the last with the cherry picking. */
const LAPS = (import.meta.env.DEV && Number(new URLSearchParams(location.search).get('laps'))) || 3; // ?laps=1 in dev: straight to the kitchen
/** Spoken lines of the harvest (script paper, «Harvest game»): files in public/assets/audio/narration. */
const VOICE_LINES = ['SC3_C01', 'SC3_O01', 'R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'SC3_C02'] as const;
type VoiceId = (typeof VOICE_LINES)[number];
const REACTIONS: VoiceId[] = ['R01', 'R02', 'R03', 'R04', 'R05', 'R06'];
/** The words of the lines that have no hint or praise of their own on screen: shown as they are
 *  said, so a child who cannot hear them (or plays without sound) reads them (narration.de.json). */
const VOICE_CAPTION: Partial<Record<VoiceId, string>> = {
  SC3_C01: 'Chriesisturm! Hilf mir pflücken!',
  R01: 'Plopp!',
  R02: 'Super!',
  R03: 'Noch eine!',
  R04: 'Juhui!',
  R05: 'Gut gemacht!',
  R06: 'Mmh, lecker!',
};
/** Page units per metre in the kitchen: the 6 m room fills the spread. */
const KITCHEN = 0.16;
const JARS = 3;
/** The arm the cook (facing the child) stretches out towards the jars. */
const JAR_REACH = 'left' as const;

type Step = (s: number) => Promise<void>;
/** A move past an obstacle: the hint comes while the child walks up to it (`ask`), so a quick
 *  child can do it early and the walker never has to stop; `act` plays it out at the obstacle. */
interface Move {
  at: number;
  /** The move it teaches (each is explained once, the first time it comes). */
  move: Learn;
  ask: () => Promise<void>;
  act: Step;
}
type Learn = 'up' | 'down' | 'side';
/** The camera's downward look (radians) below which the painted mountains rise, and above which they sink. */
const PEAKS_SHOW = 0.62;
const PEAKS_HIDE = 0.74;
/** The bell rings by itself if nobody has tapped it by then, and the race starts. */
const BELL_AUTO_MS = 7000;
/** The Chriesigloggä strikes this often, this far apart (ms), and its sound rings out over the town. */
const BELL_STRIKES = 5;
const BELL_EVERY = 750;
/** The countdown after the bell: one number this long (ms), then «Los!». */
const COUNT_MS = 800;
/** Nobody taps at «Los!»: the walker sets off by itself after this long. */
const GO_AUTO_MS = 6000;
/** A tap this soon after «Los!» (ms) is praised as quick. */
const QUICK_MS = 1200;
/** «Mitlaufen»: the map this much bigger, turned so the walker runs away from the child, and the
 *  middle of the page this far (m) ahead of the walker, so the way in front shows. */
const FOLLOW_ZOOM = 2.2;
const FOLLOW_AHEAD = 6;
/** The close view at the tree: less close, so the whole crown with its cherries is on the page. */
const FOLLOW_TREE_ZOOM = 1.25;
/** The camera's near plane at this share of its distance to the page: the half-timber close on
 *  the house fronts no longer flickers into the walls when seen from far off. */
const NEAR_SHARE = 0.1;
const MOVE_NAME: Record<Learn, string> = { up: 'Springen', down: 'Ducken', side: 'Ausweichen' };
/** How far before the stop (metres) the move's button comes up: the walker is close by then, the
 *  obstacle right ahead (≈ 1.5 s at WALK, then the walker waits at the stop), never far off. */
const SEE = 7;
/** After a move the walker runs on at least this far (metres) before the next button comes up,
 *  so the walker is running again, and still has some way to run while the next ring closes. */
const AFTER_MOVE = 0.4;
/** The walker slows to this share of WALK while a new move is explained, so there is time to read. */
const TEACH_PACE = 0.55;
/** The beat: a ring closes on the obstacle (and round the button) and is closed as the walker gets
 *  there. A press this close to that moment (s, before or after) is «Perfekt!»; any other press
 *  does the move just as well. The easy mode has a wider window. */
const BEAT_WINDOW = 0.4;
const BEAT_WINDOW_EASY = 0.75;
/** A ring never closes faster than this (s), also when the next obstacle is close. */
const BEAT_MIN = 1.4;
const BEAT_GOLD = 0xf2b134;
const BEAT_NOW = 0xffe27a;
/** «Deutliche Farben»: a blue ring, which no roof, grass or flag on the way looks like to any eye. */
const BEAT_SAFE = 0x2a64d8;
const BEAT_NOW_SAFE = 0x8fc2ff;

/** Children beside the path, cheering when the walker comes by (one model each, taken in turn). */
const SUPPORTERS = ['supporterBoy1', 'supporterGirl1', 'supporterBoy2'] as const;
/** Size of the cheering children (the walker is RUNNER). */
const SUPPORTER = 1.35;
/** The two rivals who run after the pair: model, metres behind the walker, step to the side. */
const RIVALS: ReadonlyArray<[string, number, number]> = [
  ['supporterBoy2', 5.2, 0.35],
  ['supporterGirl1', 7.8, -0.35],
];
/** The two racers' distance along the path, and how far the shared ladder sticks out at each end. */
const PAIR_GAP = 2.6;
const PAIR_OVERHANG = 0.45;
/** Rail to rail of the shared ladder on its side (the child's ladder is ≈ 0.5 m wide, ×0.6 of the walker's scale). */
const LADDER_RAILS = 0.5 * RUNNER * 0.6;
/** They cheer while the walker is this close (map metres), and stand waving otherwise. */
const CHEER_NEAR = 14;
/** At most this many children stand about on the squares (each one is a skinned model). */
const SQUARE_CROWD = 6;
/** Children closer than this to the start (map metres) cheer and move; the others stand still and watch. */
const LIVELY_NEAR_START = 14;

/** Our GLB models used on the map (the rest of the library is for the story). */
const MAP_MODELS = ['clockTower', 'house_0', 'house_1', 'house_2', 'fountain', 'startArch', 'marketStall', 'church', 'mill', 'zugHouseA', 'zugHouseB', 'zugHouseC', 'zugHouseD', 'zugHouseE', 'zytturm', 'zugChuchi', 'zugMill', 'zugStall', 'zugRaceSign', 'starling', 'zugStMichael', 'zugLiebfrauen', 'zugStVerena'];

/** The map's models, kept for the next game on the same renderer (from the story, «Spiel starten»
 *  again only waits for the start card, not for the download and decoding). */
let loaded: { renderer: unknown; library: AssetLibrary; ready: Promise<void> } | null = null;

export async function runJourney(opts: GameOptions): Promise<void> {
  opts.music?.preload();
  const renderer = opts.stage.tracker!.renderer;
  if (loaded?.renderer !== renderer) {
    const library = new AssetLibrary(renderer);
    loaded = { renderer, library, ready: loadMapModels(library) };
  }
  const { library, ready } = loaded;
  await ready;
  for (;;) {
    const choice = await playJourney(opts, library);
    if (choice === 'story') break;
  }
}

function loadMapModels(library: AssetLibrary): Promise<void> {
  const story = modelUrls();
  return library.loadAll({
    ...Object.fromEntries(MAP_MODELS.map((k) => [k, story[k]])),
    raceRunner: gameModelUrls().raceRunner,
    raceRunnerGirl: gameModelUrls().raceRunnerGirl,
    ...Object.fromEntries(SUPPORTERS.map((k) => [k, gameModelUrls()[k]])),
  });
}

let runnerRef: Runner | null = null;

async function playJourney(opts: GameOptions, library: AssetLibrary): Promise<'again' | 'story'> {
  const { stage, sfx } = opts;
  const tracker = stage.tracker!;
  const models = new Models(library);
  const haveSupporters = SUPPORTERS.every((k) => library.has(k));
  const world: JourneyWorld = buildJourneyWorld(models, 7, !haveSupporters);
  const clock = new StoryClock();
  const offFrame = stage.onFrame((dt) => {
    if (!stage.clock.isPaused) clock.tick(dt * (opts.speed ?? 1));
  });

  // ---- the board on the page: no clipping, the whole map at once
  const holder = new Group();
  holder.name = 'journey-board';
  const board = new Group();
  board.scale.setScalar(SCALE);
  board.position.y = 0.002;
  board.add(world.root);
  // warm bounce light from below: a green one turned the pastel house fronts grey-green
  const hemi = new HemisphereLight(0xeaf3ff, 0xe0cfa8, 1.8);
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(-0.4, 1, 0.6);
  // «Mitlaufen» moves and turns the map under the page (in AR the phone stays the camera)
  const follow = new Group();
  follow.name = 'journey-follow';
  follow.add(board);
  holder.add(follow, hemi, sun, sun.target);
  stage.content.add(holder);
  // depth precision: the near plane follows the camera's distance to the page
  const camAt = new Vector3();
  const pageAt = new Vector3();
  const near0 = stage.tracker?.camera instanceof PerspectiveCamera ? stage.tracker.camera.near : 0.01;
  const offDepth = stage.onFrame(() => {
    const cam = stage.tracker?.camera;
    if (!(cam instanceof PerspectiveCamera)) return;
    cam.getWorldPosition(camAt);
    holder.getWorldPosition(pageAt);
    const want = Math.max(near0, camAt.distanceTo(pageAt) * NEAR_SHARE);
    if (Math.abs(cam.near - want) > want * 0.1) {
      cam.near = want;
      cam.updateProjectionMatrix();
    }
  });
  // the painted mountains only stand up when the camera looks across the board (down at the
  // houses), and sink away again from above, where they would only hide the map's far side
  const look = new Vector3();
  const rootTurn = new Quaternion();
  let peaks = 0;
  let peaksUp = false;
  world.backdrop.scale.y = 0.001;
  world.backdrop.visible = false;
  const offPeaks = stage.onFrame((dt) => {
    const cam = stage.tracker?.camera;
    if (!cam || !board.visible) return;
    cam.getWorldDirection(look);
    world.root.getWorldQuaternion(rootTurn);
    look.applyQuaternion(rootTurn.invert());
    const down = Math.asin(MathUtils.clamp(-look.y, -1, 1)); // 0 = level, π/2 = straight down
    if (peaksUp ? down > PEAKS_HIDE : down < PEAKS_SHOW) peaksUp = !peaksUp;
    peaks = MathUtils.clamp(peaks + (peaksUp ? 1 : -1) * dt * 1.6, 0, 1);
    world.backdrop.visible = peaks > 0.002;
    world.backdrop.scale.y = Math.max(0.001, easeOut(peaks));
  });
  // ---- two of our children fishing off the jetty: sitting on its edge, legs over the water,
  // a rod in the right hand (posed once; the primitive villagers stand in without the models)
  const rods = world.anglers.map((spot, i) => {
    const edge = new Vector3(spot.x, spot.y, spot.z);
    const facing = new Vector3(Math.sin(spot.ry), 0, Math.cos(spot.ry));
    let hand: Vector3;
    if (haveSupporters) {
      const kid = new Runner(models.get(SUPPORTERS[i % SUPPORTERS.length], () => runnerPlaceholder(PALETTE.leaf, i)), []);
      kid.ladder.removeFromParent();
      kid.carrying = false;
      kid.pose = 'sit';
      kid.root.scale.setScalar(SUPPORTER);
      // our children look down −z, the spot's front is +z
      kid.root.rotation.y = spot.ry + Math.PI;
      kid.root.position.copy(edge);
      world.root.add(kid.root);
      kid.update(1, 0);
      // move the child so its knees rest on the edge and its seat on the boards
      const at = (bone: string) => {
        world.root.updateMatrixWorld(true);
        const b = kid.model.getObjectByName(bone);
        return b ? world.root.worldToLocal(b.getWorldPosition(new Vector3())) : null;
      };
      const knee = at('Shin_L') ?? edge.clone();
      const hips = at('Hips') ?? edge.clone();
      const along = knee.clone().sub(edge).dot(facing);
      kid.root.position.addScaledVector(facing, -along + 0.04);
      kid.root.position.y += spot.y + 0.12 * SUPPORTER - hips.y;
      hand = at('Hand_R') ?? edge.clone().add(new Vector3(0, 0.6, 0));
    } else {
      const v = villager(40 + i);
      v.root.position.copy(edge).addScaledVector(facing, -0.3);
      v.root.rotation.y = spot.ry;
      world.root.add(v.root);
      hand = v.root.position.clone().add(new Vector3(0, 1.1, 0)).addScaledVector(facing, 0.3);
    }
    // the rod in the angler's own frame: at the edge, +z out over the water
    const frame = new Object3D();
    frame.position.copy(edge);
    frame.rotation.y = spot.ry;
    frame.updateMatrix();
    const rod = fishingRod(hand.clone().applyMatrix4(frame.matrix.clone().invert()), spot.water - spot.y, i * 4.3);
    rod.group.position.copy(edge);
    rod.group.rotation.y = spot.ry;
    world.root.add(rod.group);
    return rod;
  });
  // the lake, the boats, the birds and the anglers move from the start card on, not only once
  // the walk has begun
  const offRods = clock.onUpdate((dt, t) => {
    world.update(dt, t);
    rods.forEach((r) => r.update(t));
  });
  if (import.meta.env.DEV) (window as unknown as { __journey: unknown }).__journey = { world, stage, holder, clock, get runner() { return runnerRef; } };
  tracker.lockView?.(true);
  tracker.overview?.(true, MAP_HALF_W * 2 * SCALE);

  // ---- start card: the child picks who walks (boy or girl), then the walker is built
  const ui = new JourneyUI(opts.ui);
  const who = await ui.choose();
  // then how the moves are done: swiping or tapping anywhere (kept; the settings can change it);
  // the review pilot keeps the setting as it is
  if (!opts.autoplay) setA11y('tapMoves', (await ui.chooseMoves(a11y.tapMoves)) === 'tap');
  const runnerKey = who === 'girl' ? 'raceRunnerGirl' : 'raceRunner';

  // ---- the walker: a low-poly child with the ladder of the Chriesisturm
  const runner = new Runner(
    models.get(runnerKey, () => runnerPlaceholder(PALETTE.cherry, 0)),
    library.animations(runnerKey),
  );
  runner.root.scale.setScalar(RUNNER);
  // the move badge shows this walker doing each move
  ui.portraits = movePortraits(() => models.get(runnerKey, () => runnerPlaceholder(PALETTE.cherry, 0)), library.animations(runnerKey));
  // no ladder of its own (on one shoulder it swept through the people beside the path): the walker and
  // the other racer carry one ladder together, in line along the path, as in the real Chriesisturm;
  // the basket hangs from the free (left) hand
  runner.carrying = true;
  runner.ladder.removeFromParent();
  const hand = runner.model.getObjectByName('Hand_L') ?? runner.model.getObjectByName('arm_L');
  const bask = basket();
  bask.scale.setScalar(BASKET);
  world.root.add(bask);
  const contents = bask.getObjectByName('contents')!;
  runnerRef = runner;
  const shadow = shadowDisc(0.7);
  world.root.add(runner.root, shadow);
  let s = 0;
  let y = 0;
  let lat = 0;
  let speed = 0;
  const tmp = new Vector3();
  const place = () => {
    const u = MathUtils.clamp(s / world.length, 0, 1);
    world.path.getPointAt(u, tmp);
    const t = world.path.getTangentAt(u);
    // `lat`: sideways off the middle of the path (a lane change), along the obstacles' own x
    runner.root.position.set(tmp.x + t.z * lat, y, tmp.z - t.x * lat);
    runner.root.rotation.y = Math.atan2(-t.x, -t.z);
    shadow.position.set(tmp.x + t.z * lat, 0.13, tmp.z - t.x * lat);
    shadow.scale.setScalar(Math.max(0.5, 1 - y * 0.3));
  };
  place();
  const handAt = new Vector3();
  /** The basket hangs from the hand by its handle, upright, turned with the walker. */
  const carryBasket = () => {
    if (bask.parent !== world.root) return;
    if (hand) {
      runner.root.updateMatrixWorld(true);
      hand.getWorldPosition(handAt);
      world.root.worldToLocal(handAt);
    } else handAt.copy(runner.root.position).add(new Vector3(0.5, 1, 0));
    // keep the basket clear of the legs: its centre at least a basket-radius plus a hip from the body axis
    const dx = handAt.x - runner.root.position.x;
    const dz = handAt.z - runner.root.position.z;
    const off = Math.hypot(dx, dz) || 1;
    const out = Math.max(off, 0.03 * BASKET + 0.2 * RUNNER) / off;
    bask.position.set(runner.root.position.x + dx * out, Math.max(0.15, handAt.y - 0.05 * BASKET), runner.root.position.z + dz * out);
    bask.rotation.y = runner.root.rotation.y;
  };
  // ---- our modelled children everywhere in town: cheering beside the path, standing about on the
  // squares (the primitive villagers stay only without the models). The square crowd also has the
  // racer the player did not pick.
  const otherRacer = runnerKey === 'raceRunner' ? 'raceRunnerGirl' : 'raceRunner';
  // the other racer runs behind the walker at the back end of the ladder (not in the square crowd)
  const CROWD = [...SUPPORTERS];
  const partner = new Runner(
    models.get(otherRacer, () => runnerPlaceholder(PALETTE.leaf, 7)),
    library.animations(otherRacer),
  );
  partner.root.scale.setScalar(RUNNER);
  partner.ladder.removeFromParent();
  partner.carrying = true;
  partner.t = 0.4; // not in step with the walker
  const partnerShadow = shadowDisc(0.7);
  world.root.add(partner.root, partnerShadow);
  const shared = new Group();
  const sharedLadder = gameLadder();
  sharedLadder.position.y = -LADDER_LENGTH / 2;
  shared.add(sharedLadder);
  world.root.add(shared);
  /** Two rival racers, children of ours from the crowd (same rig as the walker), who run after the
   *  pair the whole race: a race feel, and the child always stays ahead. */
  const rivals = haveSupporters
    ? RIVALS.map(([key, gap, off], i) => {
        const kid = new Runner(models.get(key, () => runnerPlaceholder(PALETTE.leaf, 30 + i)), []);
        kid.ladder.removeFromParent();
        kid.carrying = false;
        kid.root.scale.setScalar(RUNNER);
        kid.t = 0.2 + i * 0.45;
        const shadow = shadowDisc(0.7);
        world.root.add(kid.root, shadow);
        return { kid, shadow, gap, off };
      })
    : [];
  /** Everyone who runs behind the walker on its trail: the ladder partner, then the rivals. */
  const followers = [{ kid: partner, shadow: partnerShadow, gap: PAIR_GAP, off: 0 }, ...rivals];
  /** Where the walker has been: the others run the same moves this far behind. */
  const trail: Array<{ s: number; lat: number; y: number; pose: string }> = [];
  let lastS = 0;
  const pp = new Vector3();
  const placeFollower = (f: (typeof followers)[number], moving: boolean) => {
    const sp = s - f.gap;
    let pl = 0;
    let py = 0;
    let pose = 'run';
    for (let i = trail.length - 1; i >= 0; i--) {
      if (trail[i].s > sp) continue;
      const a = trail[i];
      const b = trail[i + 1];
      const k = b && b.s > a.s ? (sp - a.s) / (b.s - a.s) : 0;
      pl = MathUtils.lerp(a.lat, b?.lat ?? a.lat, k);
      py = MathUtils.lerp(a.y, b?.y ?? a.y, k);
      pose = a.pose;
      break;
    }
    // before the start line: straight on behind it
    const u = MathUtils.clamp(sp / world.length, 0, 1);
    world.path.getPointAt(u, pp);
    const t = world.path.getTangentAt(u);
    if (sp < 0) pp.addScaledVector(t, sp);
    // a rival runs a little to one side, but goes the walker's own way round the side obstacles
    pl += f.off * Math.max(0, 1 - Math.abs(pl) / 0.3);
    const kid = f.kid;
    kid.root.position.set(pp.x + t.z * pl, py, pp.z - t.x * pl);
    kid.root.rotation.y = Math.atan2(-t.x, -t.z);
    f.shadow.position.set(pp.x + t.z * pl, 0.13, pp.z - t.x * pl);
    f.shadow.scale.setScalar(Math.max(0.5, 1 - py * 0.3));
    if (runner.pose === 'cheer') kid.pose = 'cheer';
    else if (!moving) kid.pose = 'idle';
    else kid.pose = py > 0.05 ? 'jump' : pose === 'slide' ? 'slide' : 'run';
  };
  const placePartner = (moving: boolean) => followers.forEach((f) => placeFollower(f, moving));
  const front = new Vector3();
  const back = new Vector3();
  const along = new Vector3();
  const across = new Vector3();
  const lift = new Vector3();
  const basis = new Matrix4();
  const UP = new Vector3(0, 1, 0);
  /** On top of the right shoulder, a little out from the neck (the rigged children's upper arm bone). */
  const shoulder = (kid: Runner, out: Vector3) => {
    const arm = kid.model.getObjectByName('UpperArm_R') ?? kid.root.getObjectByName('carry');
    if (arm) {
      kid.root.worldToLocal(arm.getWorldPosition(out));
      out.x += 0.05;
      out.y += 0.09;
    } else out.set(0.3, 1.1, 0);
    kid.root.localToWorld(out);
    return world.root.worldToLocal(out);
  };
  /** The ladder rides on its side, its upper rail on both right shoulders (narrow: it sweeps nobody). */
  const carryLadder = () => {
    if (runner.root.parent !== world.root) {
      shared.visible = false;
      return;
    }
    world.root.updateMatrixWorld(true);
    shoulder(runner, front);
    shoulder(partner, back);
    along.subVectors(front, back);
    const len = along.length() || 1;
    along.divideScalar(len);
    across.crossVectors(along, UP).normalize();
    lift.crossVectors(across, along);
    // the rails one above the other: the ladder's x (rail to rail) points up
    basis.makeBasis(lift, along, across.negate());
    shared.quaternion.setFromRotationMatrix(basis);
    shared.position.addVectors(front, back).multiplyScalar(0.5).addScaledVector(lift, -LADDER_RAILS / 2);
    shared.scale.set(RUNNER * 0.6, (len + PAIR_OVERHANG * 2) / LADDER_LENGTH, RUNNER * 0.6);
  };
  const child = (key: string, i: number) => {
    const kid = new Runner(models.get(key, () => runnerPlaceholder(PALETTE.leaf, i)), []);
    kid.ladder.removeFromParent();
    kid.carrying = false;
    kid.t = i * 0.37; // not all in step
    kid.root.scale.setScalar(SUPPORTER);
    return kid;
  };
  const stand = (kid: Runner, spot: { x: number; z: number; ry: number }) => {
    kid.root.position.set(spot.x, 0, spot.z);
    // spots turn +z to the path (the villagers' front); our children look down −z, as the runner does
    kid.root.rotation.y = spot.ry + Math.PI;
    world.root.add(kid.root);
    return kid;
  };
  const start = world.path.getPointAt(0);
  const supporters = haveSupporters
    ? [
        ...world.roadside.map((spot, i) => stand(child(SUPPORTERS[i % SUPPORTERS.length], i), spot)),
        ...world.square.slice(0, SQUARE_CROWD).map((spot, i) => stand(child(CROWD[(i + 1) % CROWD.length], i + 20), spot)),
      ]
    : [];
  // only the children at the start move (skinned children cost a phone a lot every frame); the
  // others are posed once, standing and looking at the path, and are not touched again
  const lively = supporters.filter((kid) => Math.hypot(kid.root.position.x - start.x, kid.root.position.z - start.z) < LIVELY_NEAR_START);
  for (const kid of supporters) if (!lively.includes(kid)) kid.update(0.01, 0);
  const tick = clock.onUpdate((dt) => {
    runner.update(dt, speed);
    const moving = s > lastS + 1e-4;
    if (moving && (!trail.length || s > trail[trail.length - 1].s + 0.05)) trail.push({ s, lat, y, pose: runner.pose });
    lastS = s;
    if (runner.root.parent === world.root) {
      placePartner(moving);
      followers.forEach((f) => f.kid.update(dt, moving ? Math.max(speed, WALK * 0.8) : 0));
    }
    // the children at the start cheer while the walker is near them and stand still once it has run on
    lively.forEach((kid) => {
      const d = Math.hypot(kid.root.position.x - runner.root.position.x, kid.root.position.z - runner.root.position.z);
      kid.pose = d < CHEER_NEAR ? 'cheer' : 'idle';
      if (d < CHEER_NEAR * 1.5) kid.update(dt, 0);
    });
    carryBasket();
    carryLadder();
  });

  // ---- «Mitlaufen»: on the race the map grows round the walker and turns with it, so the walker
  // stays in the middle of the page and runs away from the child. Nothing moves the camera (in AR the
  // phone is the camera, and the child still looks round by moving it); the 3D view goes low behind.
  /** On the race (from «Los!» to the finish): only then may the close view be on. */
  let raceView = false;
  /** Picking at the tree: the close view looks at the crown and its cherries, not past the trunk. */
  let treeView: Object3D | null = null;
  let chased = false;
  let buttonUp = false;
  /** The close view's state now (eased): zoom, turn, and the map point in the middle of the page. */
  let fz = 1;
  let fr = 0;
  const fAt = new Vector3();
  const fWant = new Vector3();
  const fAxis = new Vector3(0, 1, 0);
  const offFollow = stage.onFrame((dt) => {
    const on = raceView && a11y.follow;
    // the button goes with the race, also when the close view was never on
    if (buttonUp && !raceView) ui.viewButton(null);
    buttonUp = raceView;
    if (on !== chased) {
      chased = on;
      tracker.chase?.(on);
      // one finger turns the view round the walker in the close view; the map stays still otherwise
      tracker.lockView?.(!on);
      ui.viewButton(raceView ? on : null);
    }
    const k = 1 - Math.exp(-dt * (on ? 5 : 3.5));
    let rWant = 0;
    if (on) {
      // the walker's way in board space, and the point a little ahead of it
      const turn = world.root.rotation.y + runner.root.rotation.y;
      if (treeView) world.root.worldToLocal(treeView.getWorldPosition(fWant));
      else fWant.set(-Math.sin(turn) * FOLLOW_AHEAD, 0, -Math.cos(turn) * FOLLOW_AHEAD).add(runner.root.position);
      fWant.applyMatrix4(world.root.matrix).applyMatrix4(board.matrix);
      // only across the page: the map stays on the paper, never sinks under it
      fWant.y = 0;
      rWant = -turn;
    } else fWant.set(0, 0, 0);
    fz += ((on ? (treeView ? FOLLOW_TREE_ZOOM : FOLLOW_ZOOM) : 1) - fz) * k;
    fAt.lerp(fWant, k);
    fr += Math.atan2(Math.sin(rWant - fr), Math.cos(rWant - fr)) * k;
    if (!on && Math.abs(fz - 1) < 1e-3 && fAt.lengthSq() < 1e-8 && Math.abs(fr) < 1e-3) {
      fz = 1;
      fr = 0;
      fAt.set(0, 0, 0);
    }
    // page = zoom × turn × (board − the point in the middle)
    follow.scale.setScalar(fz);
    follow.rotation.y = fr;
    follow.position.copy(fAt).applyAxisAngle(fAxis, fr).multiplyScalar(-fz);
  });

  /** Walk along the path to `to` (metres from the start). */
  /** `halt`: stand still there; otherwise the walker keeps its speed into the next stretch. */
  const walkTo = (to: number, pace: number | (() => number) = WALK, halt = true) =>
    new Promise<void>((resolve) => {
      runner.pose = 'run';
      const off = clock.onUpdate((dt) => {
        const want = typeof pace === 'number' ? pace : pace();
        speed = speed < want ? Math.min(want, speed + dt * 6) : Math.max(want, speed - dt * 5);
        s = Math.min(to, s + speed * dt);
        place();
        if (s >= to - 1e-3) {
          off();
          if (halt) {
            speed = 0;
            runner.pose = 'idle';
          }
          resolve();
        }
      });
    });

  // ---- asking for a gesture: hand hint, ring on the thing, help button later
  const gestures = new GestureInput(tracker.inputElement, () => stage.tracker?.camera ?? null);
  /** What the scene does while the child is in the middle of a gesture (set per station). */
  let react: { drag?: (dx: number, dy: number) => void; progress?: (p: number) => void } = {};
  gestures.onProgress = (p) => {
    ui.progress(p);
    react.progress?.(p);
  };
  gestures.onDrag = (dx, dy) => react.drag?.(dx, dy);
  /** Set while a known move is asked without a hint: a wrong stroke brings the hint at once. */
  let missHook: (() => void) | null = null;
  /** Wrong strokes during the gesture asked now; three of them and the game offers «Einfacher?». */
  let misses = 0;
  let struggle: (() => void) | null = null;
  gestures.onMiss = () => {
    missHook?.();
    ui.nudge();
    if (++misses >= 3) struggle?.();
  };
  /** The «Einfacher?» card comes once per game at most, and never once easy taps are on. */
  let easyOffered = false;
  const ring = tapRing(1.6);
  // its own material: the white one is shared with other things, and the tree ring changes it
  ring.material = (ring.material as Material).clone();
  ring.visible = false;
  world.root.add(ring);
  let ringSize = 1;
  /** Up in the tree the ring is drawn over the leaves and the cherry, so it is never hidden. */
  const ringOnTop = (on: boolean) => {
    const m = ring.material as Material;
    m.depthTest = !on;
    ring.renderOrder = on ? 10 : 0;
  };
  const offRing = clock.onUpdate((_dt, t) => {
    if (!ring.visible) return;
    // still while the beat's ring closes on it
    ring.scale.setScalar(ringSize * (a11y.calm || beat ? 1 : 1 + Math.sin(t * 6) * 0.12));
  });

  // ---- the beat: when to press a move
  let beat: { from: number; to: number } | null = null;
  /** The move asked last was pressed right on the beat, and how many of those came in a row. */
  let perfect = false;
  let streak = 0;
  const closing = new Mesh(new TorusGeometry(1.6, 0.17, 4, 32), new MeshBasicMaterial({ color: BEAT_GOLD }));
  closing.rotation.x = -Math.PI / 2;
  const glow = new Mesh(
    new CircleGeometry(1.6, 32),
    new MeshBasicMaterial({ color: BEAT_NOW, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  glow.position.z = -0.02;
  closing.add(glow);
  closing.visible = false;
  world.root.add(closing);
  /** The first lap is practice: slower, and a wider moment for «Perfekt!». */
  let practice = false;
  const beatWindow = () => (a11y.easyTap || practice ? BEAT_WINDOW_EASY : BEAT_WINDOW);
  let colorsShown = false;
  const offBeat = clock.onUpdate((_dt, t) => {
    // «Deutliche Farben» can be turned on and off in the settings at any moment
    if (a11y.colors !== colorsShown) world.colorSafe((colorsShown = a11y.colors));
    closing.visible = !!beat && ring.visible;
    if (!beat) return;
    const k = MathUtils.clamp((t - beat.from) / (beat.to - beat.from), 0, 1);
    const now = Math.abs(t - beat.to) <= beatWindow();
    const late = t - beat.to > beatWindow();
    ui.beat(k, now, late);
    closing.position.copy(ring.position);
    // calm: no closing ring, only the light at the right moment
    if (late || (a11y.calm && !now)) closing.visible = false;
    closing.scale.setScalar(a11y.calm ? 1 : 1 + (1 - k) * 1.6);
    (closing.material as MeshBasicMaterial).color.setHex(a11y.colors ? (now ? BEAT_NOW_SAFE : BEAT_SAFE) : now ? BEAT_NOW : BEAT_GOLD);
    (glow.material as MeshBasicMaterial).color.setHex(a11y.colors ? BEAT_NOW_SAFE : BEAT_NOW);
    glow.visible = now;
  });
  /** The move has been pressed: on the beat, or just done. */
  const judge = () => {
    if (!beat) return;
    perfect = Math.abs(clock.time - beat.to) <= beatWindow();
    beat = null;
    closing.visible = false;
    ui.beatDone(perfect);
    streak = perfect ? streak + 1 : 0;
    if (!perfect) return;
    ui.praise(streak > 1 ? `${streak}× Perfekt!` : 'Perfekt!', 1300, true);
    sfx.sparkle(streak);
  };

  /** An obstacle's own x (across the path, the way a side step goes) on the screen now, in px
   *  (y down); null without a camera. */
  const sideOnScreen = (obj: Object3D): { x: number; y: number } | null => {
    const cam = stage.tracker?.camera;
    if (!cam) return null;
    const rect = tracker.inputElement.getBoundingClientRect();
    obj.updateWorldMatrix(true, false);
    const a = obj.getWorldPosition(new Vector3());
    const b = new Vector3(1, 0, 0).applyQuaternion(obj.getWorldQuaternion(new Quaternion())).add(a);
    a.project(cam);
    b.project(cam);
    const x = ((b.x - a.x) * rect.width) / 2;
    const y = (-(b.y - a.y) * rect.height) / 2;
    const len = Math.hypot(x, y);
    return len > 1e-6 ? { x: x / len, y: y / len } : null;
  };
  /** The side step past `obj`: a stroke to the left or right → +1 / −1 along its x, by the side
   *  of it that lies that way on the screen (0 for a stroke that goes mostly up or down: those are
   *  jump and duck); `only`: the one free side, and then either sideways stroke goes past (the
   *  walker takes the free side; a child should not lose a step to left and right). */
  const acrossOf = (obj: Object3D, only?: 1 | -1) =>
    Object.assign(
      (dx: number, dy: number) => {
        if (Math.abs(dx) < Math.abs(dy) * 0.6) return 0;
        if (only) return only;
        const d = sideOnScreen(obj);
        const clear = d && Math.abs(d.x) >= 0.25;
        return clear ? (dx * d!.x > 0 ? 1 : -1) : dx > 0 ? 1 : -1;
      },
      { obj, only },
    );
  /** The arrow on the move badge for a side step: left or right, to the free side (`both`: either). */
  const sideArrow = (across: ReturnType<typeof acrossOf>): 'left' | 'right' | 'both' => {
    const d = sideOnScreen(across.obj);
    if (!across.only || !d || Math.abs(d.x) < 0.25) return 'both';
    return d.x * across.only > 0 ? 'right' : 'left';
  };

  /** In the kitchen the ring lies around the thing on the table, not on the ground. */
  let ringOnTable = false;
  /** At the tree the ring hangs round the next cherry, at its own height, not on the ground. */
  let ringAtThing = false;
  /** On the race path (not in the kitchen), and the moves the child has already done there. */
  let racing = true;
  const learned = new Set<Learn>();
  /**
   * Asks for one gesture. On the race a move is taught the first time it comes (`teach`: a
   * longer line under a «Neu» badge, at once); after that the obstacle and its ring say what to
   * do, and the hint follows only when the walker stands waiting at it, or straight after a
   * wrong stroke. A quick child is never held up, a slow one never left without help.
   */
  const ask = async (
    want: Want,
    text: string,
    ringAt?: Object3D,
    size = 1,
    onHelp?: () => void,
  ): Promise<SwipeDir | Want['kind']> => {
    // «Nur tippen»: the hint card itself is the button, tapped once for every gesture
    const easy = want.kind !== 'swipe' && tapsThrough(want.kind);
    const kind: HintKind = want.kind === 'swipe' || easy ? 'tap' : want.kind;
    if (easy) text = easyText(text);
    const press = () => exp.complete();
    const move: Learn | null =
      racing && want.kind === 'swipe' ? (want.across || want.dir === 'left' || want.dir === 'right' || want.dir === 'side' ? 'side' : want.dir) : null;
    // the obstacles: a stroke the way of the move, or (setting, easy mode) one tap anywhere
    const tapMove = want.kind === 'swipe' && (a11y.easyTap || a11y.tapMoves);
    // a child who is stuck on a gesture in the scene is offered taps instead, right there
    misses = 0;
    const offer = async () => {
      if (easyOffered || a11y.easyTap || opts.autoplay || tapMove) return;
      easyOffered = true;
      if ((await ui.offerEasy()) !== 'yes') return;
      setA11y('easyTap', true);
      if (settled) return;
      // from here on the card (the badge on the way) is the button; a move asked now just goes
      if (want.kind === 'swipe') return exp.complete();
      ui.hideHelp();
      ui.hint('tap', easyText(text), undefined, press);
    };
    struggle = () => void offer();
    let settled = false;
    let shown = false;
    const moveExp = (w: Extract<Want, { kind: 'swipe' }>, m: Learn): Expectation => {
      const result = (w.dir === 'side' ? 'right' : w.dir) as SwipeDir;
      if (tapMove) {
        const b = ui.moveButton(m, MOVE_NAME[m], { press: true });
        const g = gestures.expect({ kind: 'tap' });
        const done = Promise.race([b.done, g.done]).then(() => {
          g.cancel();
          b.complete();
          return result;
        });
        return { done, complete: b.complete, cancel: () => (g.cancel(), ui.hideMove()) };
      }
      // the badge only shows the move and the way to stroke; the stroke goes on the scene, which
      // holds still meanwhile (in the close view one finger would turn it)
      const arrow = m === 'up' ? 'up' : m === 'down' ? 'down' : w.across && 'obj' in w.across ? sideArrow(w.across as ReturnType<typeof acrossOf>) : 'both';
      const b = ui.moveButton(m, MOVE_NAME[m], { press: false, arrow, flip: arrow === 'left' });
      tracker.lockView?.(true);
      const g = gestures.expect(w);
      return { done: g.done.then((r) => (b.complete(), r)), complete: g.complete, cancel: () => (g.cancel(), ui.hideMove()) };
    };
    const exp = want.kind === 'swipe' ? moveExp(want, move ?? 'side') : gestures.expect(want);
    const showHint = () => {
      if (settled || shown) return;
      shown = true;
      ui.hint(kind, text, undefined, easy ? press : undefined);
      void clock.wait(HELP_AFTER_MS).then(() => {
        // a card that is a button itself needs no «Weiter»
        if (settled || easy) return;
        ui.showHelp(() => exp.complete());
        void offer();
        onHelp?.(); // the help line is said again when the child seems stuck
      });
    };
    // the ring marks the thing at once, with or without words
    if (ringAt) {
      ringAt.getWorldPosition(tmp);
      ring.parent!.worldToLocal(tmp);
      ring.position.set(tmp.x, ringOnTable ? tmp.y + 0.12 : ringAtThing ? tmp.y : 0.15, tmp.z);
      ringSize = size;
      ring.visible = true;
    }
    if (want.kind === 'swipe') {
      // no card on the way: the badge with the child's own walker and its arrow says it all; a
      // child who does nothing for a long while gets «Weiter»
      void clock.wait(HELP_AFTER_MS).then(() => {
        if (settled) return;
        ui.showHelp(() => exp.complete());
        void offer();
      });
    } else showHint();
    // the review pilot presses the moves on the beat
    const pilotMs = beat ? Math.max(0, beat.to - clock.time) * 1000 : 700;
    if (opts.autoplay) void clock.wait(pilotMs).then(() => !settled && exp.complete());
    const result = await exp.done;
    buzz();
    settled = true;
    if (want.kind === 'swipe') tracker.lockView?.(!(raceView && a11y.follow));
    missHook = null;
    struggle = null;
    if (move) learned.add(move);
    ring.visible = false;
    ui.hideHelp();
    ui.hideHint();
    return result;
  };
  // ---- spoken lines (IDs from the script paper). One voice at a time: a new line cuts the old one.
  const VOICE_URL = `${import.meta.env.BASE_URL}assets/audio/narration/`;
  /** The team's recording wins when it is there (.wav or .mp3); the generated .m4a is the fallback. */
  const voiceBuffer = async (id: VoiceId) => {
    const a = opts.audio;
    if (!a) return null;
    for (const ext of ['wav', 'mp3', 'm4a']) {
      const b = await a.load(`${VOICE_URL}${id}.${ext}`);
      if (b) return b;
    }
    return null;
  };
  let speaking: AudioBufferSourceNode | null = null;
  const say = async (id: VoiceId) => {
    const b = await voiceBuffer(id);
    const caption = VOICE_CAPTION[id];
    if (caption) ui.praise(caption, Math.max(1100, (b?.duration ?? 1.2) * 1000 + 500));
    if (!b || !opts.audio) return;
    try {
      speaking?.stop();
    } catch {
      /* already ended */
    }
    speaking = opts.audio.play(b, 1);
  };
  void Promise.all(VOICE_LINES.map(voiceBuffer)); // warm the cache while the start card is up
  /** «every second or third tap» a random happy line (R01 … R06), never the same twice in a row. */
  let tapsToNext = 2;
  let lastReaction = '';
  const reactToTap = () => {
    if (--tapsToNext > 0) return;
    tapsToNext = 2 + Math.floor(Math.random() * 2);
    const pool = REACTIONS.filter((r) => r !== lastReaction);
    lastReaction = pool[Math.floor(Math.random() * pool.length)];
    void say(lastReaction as VoiceId);
  };

  const praise = (text = 'Super!') => {
    ui.praise(text);
    sfx.pop(3);
  };
  /** The end of a move: stars over the walker if it was on the beat (already praised), else a word. */
  const moveDone = (text?: string) => {
    if (!perfect) praise(text);
  };
  /** Stars fly up from the walker in the middle of a move done on the beat. */
  const stars = (ms: number) => {
    if (perfect && !a11y.calm) void clock.wait(ms).then(() => starBurst(world.root, runner.root.position, clock));
  };

  // ---- obstacles stand across the path; their local x runs across it
  const at = (stop: number, obj: Object3D) => {
    const u = stop / world.length;
    const p = world.path.getPointAt(u);
    const t = world.path.getTangentAt(u);
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = Math.atan2(t.x, t.z);
    obj.scale.multiplyScalar(PROP);
    world.root.add(obj);
    return u * world.length;
  };
  /** A lane change past an obstacle: out to `side`, past it, back to the middle of the path. */
  const dodge = async (stop: number, side: number, ms = 1300) => {
    runner.pose = 'run';
    speed = WALK * 0.8;
    await clock.tween(ms, (k) => {
      s = stop + k * STOP_GAP * 2.6;
      lat = side * LANE * Math.min(1, Math.sin(k * Math.PI) * 1.8);
      place();
    });
    lat = 0;
    speed = 0;
    runner.pose = 'idle';
    place();
  };
  // a crate in the middle of the path: change lane, either side (third stop: teaches the side move)
  const crate = new Group();
  // narrow enough to run past on either side (it stands in the middle of a 2.6 m path)
  const box = mesh(new BoxGeometry(0.95, 1.1, 1.0), PALETTE.wood);
  box.position.y = 0.6;
  const band = mesh(new BoxGeometry(1.0, 0.16, 1.05), 0x7a5230);
  band.position.y = 0.6;
  crate.add(box, band);
  const crateS = at(world.stops.crate, crate);

  // a log: swipe up to jump (first stop: teaches the jump)
  const makeLog = () => {
    const log = new Group();
    const trunk = mesh(new CylinderGeometry(0.4, 0.4, 2.6, 7), 0x7a5230);
    trunk.rotation.z = Math.PI / 2;
    trunk.position.y = 0.4;
    log.add(trunk);
    return log;
  };
  const log1 = makeLog();
  const logS = at(world.stops.log, log1);

  // a low garland: swipe down to duck (second stop: teaches the duck) (`half`: how far out the poles stand)
  const makeGarland = (half = 1.6) => {
    const garland = new Group();
    for (const x of [-half, half]) {
      const pole = mesh(new CylinderGeometry(0.09, 0.09, 2.2, 5), PALETTE.cream);
      pole.position.set(x, 1.1, 0);
      garland.add(pole);
    }
    const n = Math.max(5, Math.round(((half - 0.25) * 2) / 0.45) + 1);
    for (let i = 0; i < n; i++) {
      const flag = mesh(new ConeGeometry(0.22, 0.4, 3), i % 2 ? PALETTE.cherry : PALETTE.cream);
      flag.rotation.x = Math.PI;
      flag.position.set(-(half - 0.25) + (i * (half - 0.25) * 2) / (n - 1), 1.75 - Math.sin((i / (n - 1)) * Math.PI) * 0.25, 0);
      garland.add(flag);
    }
    return garland;
  };
  const garland1 = makeGarland();
  const garlandS = at(world.stops.garland, garland1);

  // once taught, the moves come back further on without a word: the child knows what to do now
  // (between the cheering children, and narrow enough to stand inside the fence)
  const garland2 = makeGarland(1.45);
  const garland2S = at(PRACTICE.garland, garland2);
  const log2 = makeLog();
  const log2S = at(PRACTICE.log, log2);

  // 4 · a garden gate, half closed: change to the open side
  const gate = new Group();
  const wings: Group[] = [];
  for (const side of [-1, 1]) {
    const post = mesh(new BoxGeometry(0.22, 1.6, 0.22), PALETTE.wood);
    post.position.set(side * 1.5, 0.8, 0);
    const wing = new Group();
    wing.position.set(side * 1.4, 0, 0);
    const plank = mesh(new BoxGeometry(1.35, 1.0, 0.1), 0xd8a65a);
    plank.position.set(-side * 0.68, 0.7, 0);
    wing.add(plank);
    gate.add(post, wing);
    wings.push(wing);
  }
  const gateS = at(world.stops.gate, gate);
  // half closed: the wing on the +x side stands open, the child runs through that half
  wings[1].rotation.y = -1.6;

  // 5 · the cherry tree beside the path: tap the crown to pick
  const treeS = world.stops.tree;
  const crown = new Object3D();
  crown.position.set(0, 0.09, 0);
  world.tree.add(crown);
  const treeCherries = world.tree.children.filter((c) => c.name === 'cherry');
  /** The cherry a tap at (x, y) picks: the one under the finger, or, on the leaves of the crown,
   *  the one nearest to the finger; null off the tree. Children's fingers are big: generous. */
  const scrA = new Vector3();
  const scrB = new Vector3();
  const pickCherry = (left: Object3D[]) => (x: number, y: number): Object3D | null => {
    const tr = stage.tracker;
    const cam = tr?.camera;
    if (!tr || !cam || !left.length) return left[0] ?? null;
    const rect = tr.renderer.domElement.getBoundingClientRect();
    const toScreen = (v: Vector3) => {
      v.project(cam);
      return v.z > 1 ? null : { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    };
    let best: Object3D | null = null;
    let bestD = Infinity;
    for (const c of left) {
      const p = toScreen(c.getWorldPosition(scrA));
      if (!p) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bestD) (bestD = d), (best = c);
    }
    const fingerPx = Math.max(60, Math.min(rect.width, rect.height) * 0.09);
    if (best && bestD <= fingerPx) return best;
    // on the leaves: inside one of the crown's balls as the screen shows it
    const camRight = scrB.setFromMatrixColumn(cam.matrixWorld, 0).normalize().clone();
    const s = world.tree.getWorldScale(new Vector3()).x;
    for (const b of world.tree.userData.crown as Array<{ x: number; y: number; z: number; r: number }>) {
      const c = world.tree.localToWorld(scrA.set(b.x, b.y, b.z));
      const edgeW = c.clone().addScaledVector(camRight, b.r * s);
      const p = toScreen(c);
      const e = toScreen(edgeW);
      if (!p || !e) continue;
      if (Math.hypot(p.x - x, p.y - y) <= Math.hypot(e.x - p.x, e.y - p.y) * 1.15 + 20) return best;
    }
    return null;
  };

  // 6 · a hand cart on one half of the path: change to the free half
  const cart = new Group();
  const bed = mesh(new BoxGeometry(1.8, 0.6, 1.2), 0xb4553a);
  bed.position.y = 0.75;
  cart.add(bed);
  for (const x of [-0.7, 0.7]) {
    const wheel = mesh(new TorusGeometry(0.32, 0.09, 4, 10), 0x3c3f4a);
    wheel.position.set(x, 0.35, 0.62);
    cart.add(wheel);
  }
  const cartS = at(world.stops.cart, cart);
  // parked on the −x half of the path: the child changes to the other side
  cart.position.add(new Vector3(-LANE, 0, 0).applyAxisAngle(new Vector3(0, 1, 0), cart.rotation.y));

  // the last obstacle before the finish: one more low garland to duck under
  const garland3 = makeGarland(1.45);
  const garland3S = at(world.stops.lastGarland, garland3);

  /** Run past `obj` on its free side (+x): only a stroke towards that side counts. */
  const freeSide = (obj: Object3D, what: string): Omit<Move, 'at'> => ({
    move: 'side',
    ask: async () => {
      await ask({ kind: 'swipe', dir: 'side', across: acrossOf(obj, 1) }, `${what}! Weich aus!`, obj);
    },
    act: async (stop) => {
      sfx.whoosh();
      stars(450);
      await dodge(stop, 1);
      moveDone();
    },
  });

  const jump = (log: Object3D): Omit<Move, 'at'> => ({
    move: 'up',
    ask: async () =>
      void (await ask({ kind: 'swipe', dir: 'up' }, 'Drück auf «Springen»!', log)),
    act: async (stop) => {
      sfx.whoosh();
      runner.pose = 'jump';
      stars(350);
      const high = perfect ? 2.5 : 1.6; // on the beat the walker flies higher
      await clock.tween(900, (k) => {
        s = stop + k * (STOP_GAP * 2);
        y = Math.sin(k * Math.PI) * high;
        place();
      });
      y = 0;
      place();
      moveDone('Hopp!');
    },
  });
  const duck = (garland: Object3D): Omit<Move, 'at'> => ({
    move: 'down',
    ask: async () =>
      void (await ask({ kind: 'swipe', dir: 'down' }, 'Drück auf «Ducken»!', garland)),
    act: async (stop) => {
      sfx.whoosh();
      runner.pose = 'slide';
      stars(400);
      await clock.tween(1000, (k) => {
        s = stop + k * (STOP_GAP * 2);
        place();
      });
      runner.pose = 'idle';
      moveDone();
    },
  });

  // ---- the stations, in order
  // the walker goes round the crate on its free side
  const crateSide = 1;
  const steps: Array<Move | { at: number; run: Step }> = [
    {
      at: crateS,
      move: 'side',
      ask: async () => {
        await ask({ kind: 'swipe', dir: 'side', across: acrossOf(crate) }, 'Eine Kiste! Lauf drum herum!', crate);
      },
      act: async (stop) => {
        sfx.whoosh();
        stars(450);
        // round the side the child stroked to (a tap: the right one)
        await dodge(stop, gestures.lastSide ?? crateSide);
        moveDone();
      },
    },
    { at: logS, ...jump(log1) },
    { at: log2S, ...jump(log2) },
    { at: garlandS, ...duck(garland1) },
    { at: garland2S, ...duck(garland2) },
    { at: garland3S, ...duck(garland3) },
    { at: gateS, ...freeSide(gate, 'Das Tor ist halb zu') },
    {
      at: treeS + STOP_GAP,
      run: async () => {
        runner.root.rotation.y -= Math.PI / 2; // turn right, to the tree
        ringAtThing = true;
        ringOnTop(true);
        treeView = world.tree;
        // the cherries the child has not picked yet: any of them, or the leaves round them
        const left = [...treeCherries];
        // «Deutliche Farben»: the cherries still to pick breathe a little, so they stand out by
        // moving, whatever colours the child sees (still in the calm mode)
        const offPulse = stage.onFrame(() => {
          const on = a11y.colors && !a11y.calm;
          left.forEach((c, k) => c.scale.setScalar(0.75 * (on ? 1 + 0.12 * Math.sin(clock.time * 5 + k * 1.7) : 1)));
        });
        for (let i = 0; i < CHERRIES; i++) {
          if (i === 0) void say('SC3_O01'); // «Tippe auf die Chriesi.»
          // the ring circles one cherry up in the crown (not the foot of the tree) to show where;
          // a tap on any cherry, or on the leaves (the nearest cherry), picks that one
          const next = left[0] ?? crown;
          // a ring a little wider than the cherry itself (map metres), drawn over the leaves
          const r = new Box3().setFromObject(next).getSize(new Vector3()).x / 2 / world.root.getWorldScale(new Vector3()).x;
          await ask({ kind: 'tap', target: next, pick: pickCherry(left) }, i === 0 ? 'Tippe auf die Chriesi!' : `Noch ${CHERRIES - i}!`, next, Math.max(0.3, (r * 1.7) / 1.6), () => say('SC3_O01'));
          runner.pose = 'pick';
          if (i < CHERRIES - 1) reactToTap();
          const c = (gestures.picked && left.includes(gestures.picked) ? gestures.picked : left[0]) as Object3D | undefined;
          if (c) {
            left.splice(left.indexOf(c), 1);
            const from = c.getWorldPosition(new Vector3());
            const fromScale = c.getWorldScale(new Vector3()).x / (SCALE * BASKET);
            contents.add(c);
            c.rotation.set(0, i, 0);
            const fromLocal = contents.worldToLocal(from);
            // two layers: three cherries at the bottom, two on top
            const a = (i < 3 ? i / 3 : (i - 3) / 2 + 0.25) * Math.PI * 2;
            const ring = i < 3 ? 0.011 : 0.006;
            const end = new Vector3(Math.cos(a) * ring, i < 3 ? 0.012 : 0.026, Math.sin(a) * ring);
            await clock.tween(550, (k) => {
              c.position.lerpVectors(fromLocal, end, k);
              c.position.y += Math.sin(k * Math.PI) * 0.08;
              c.scale.setScalar(fromScale + (BASKET_CHERRY - fromScale) * k);
            });
          }
          sfx.plop();
          runner.pose = 'idle';
        }
        offPulse();
        ringAtThing = false;
        ringOnTop(false);
        treeView = null;
        praise('Die Hutte ist voll! Juhui!');
        void say('SC3_C02');
        place();
      },
    },
    { at: cartS, ...freeSide(cart, 'Der Wagen steht im Weg') },
  ];

  // ---- start
  // Compile all shaders before the first step, so it does not stutter.
  try {
    await tracker.renderer.compileAsync(tracker.scene, tracker.camera);
  } catch {
    /* older drivers: compiled on first draw instead */
  }
  void opts.music?.start();
  // The race starts like the real Chriesisturm: with the bell.
  // the Chriesigloggä is the biggest bell of St. Michael's church (the Zytturm without that model)
  const bellText = world.bell === world.tower ? 'Tippe auf den leuchtenden Turm!' : 'Tippe auf die leuchtende Kirche!';
  // the bell's church glows on the screen so a child sees at once where to tap, and the spot
  // itself is a big button; nobody taps for a while, the bell rings by itself and the race starts
  const bellBox = new Box3().setFromObject(world.bell);
  const bellTop = new Vector3((bellBox.min.x + bellBox.max.x) / 2, bellBox.min.y + (bellBox.max.y - bellBox.min.y) * 0.6, (bellBox.min.z + bellBox.max.z) / 2);
  /** A big glowing spot (a button) kept over `at` on the screen; returns its remover. */
  const spotOver = (label: string, at: () => Vector3, onTap: () => void) => {
    const spot = ui.spot(label, onTap);
    const scr = new Vector3();
    const off = stage.onFrame(() => {
      const cam = stage.tracker?.camera;
      if (!cam) return;
      const rect = tracker.inputElement.getBoundingClientRect();
      scr.copy(at()).project(cam);
      // kept whole on the screen even when the thing stands at the map's edge
      const x = MathUtils.clamp(((scr.x + 1) / 2) * rect.width, 40, rect.width - 40);
      const y = MathUtils.clamp(((1 - scr.y) / 2) * rect.height, 80, rect.height - 170);
      spot.place(x + rect.left, y + rect.top);
    });
    return () => {
      off();
      spot.remove();
    };
  };
  // with «Nur tippen» the hint card is the one place to tap, so no second glowing spot
  const offBellSpot = a11y.easyTap ? () => {} : spotOver('Glocke läuten', () => bellTop, () => gestures.finishNow());
  let bellRung = false;
  void clock.wait(BELL_AUTO_MS).then(() => !bellRung && gestures.finishNow());
  await ask({ kind: 'tap', target: world.bell }, bellText, world.bell);
  bellRung = true;
  offBellSpot();
  // the Chriesigloggä rings out for a while: strike after strike, rings of sound spread over the
  // town from the tower and the church nods with every strike
  const waves = ringBell(world, bellTop, clock);
  for (let i = 0; i < BELL_STRIKES; i++) sfx.bell((i * BELL_EVERY) / 1000);
  ui.praise('Die Chriesigloggä läutet!', BELL_STRIKES * BELL_EVERY);
  await clock.wait(BELL_EVERY * 2);
  void say('SC3_C01'); // «Chriesisturm! Hilf mir pflücken!»
  await clock.wait(BELL_EVERY * (BELL_STRIKES - 2));
  // ---- 3, 2, 1 … then the child sets the walker off: a glowing «Los!» over the walker
  for (const n of ['3', '2', '1']) {
    ui.countdown(n);
    sfx.beep();
    await clock.wait(COUNT_MS);
  }
  ui.countdown('Los!');
  sfx.beep(true);
  const goAt = clock.time;
  const goPt = new Vector3();
  const offGoSpot = a11y.easyTap ? () => {} : spotOver('Los', () => runner.root.getWorldPosition(goPt).setY(goPt.y + 0.05), () => gestures.finishNow());
  let gone = false;
  void clock.wait(GO_AUTO_MS).then(() => !gone && gestures.finishNow());
  await ask({ kind: 'tap' }, 'Tippe: los!');
  gone = true;
  offGoSpot();
  waves();
  ui.countdown(null);
  praise(clock.time - goAt < QUICK_MS / 1000 ? 'Blitzschnell!' : 'Los!');
  // the race is on: now the child may go close behind the walker
  raceView = true;
  ui.viewButton(a11y.follow, () => setA11y('follow', !a11y.follow));
  steps.sort((a, b) => a.at - b.at);
  // three laps: the first is the practice lap (slower, a wider moment for «Perfekt!»), the
  // cherries are picked only on the last one
  for (let lap = 0; lap < LAPS; lap++) {
    practice = lap === 0;
    const last = lap === LAPS - 1;
    ui.lap(practice ? 'Übungsrunde' : `Runde ${lap + 1} / ${LAPS}`);
    if (lap > 0) {
      ui.praise(last ? 'Letzte Runde! Jetzt Chriesi pflücken!' : `Runde ${lap + 1}!`, 1800);
      sfx.beep(true);
    } else void clock.wait(900).then(() => ui.praise('Übungsrunde!', 1500));
    for (const step of steps) {
      if ('run' in step && !last) continue; // the tree waits for the last lap
      const stop = Math.max(s, step.at - STOP_GAP);
      if ('run' in step) {
        await walkTo(stop);
        await step.run(stop);
        continue;
      }
      // the move's badge comes up once the walker is close to the obstacle, so a quick child does
      // it at once and the walker hurries on
      await walkTo(Math.min(stop, Math.max(s + AFTER_MOVE, stop - SEE)), WALK, false);
      // the ring closes just as the walker gets to the obstacle; if that is close by, it walks slower
      const way = stop - s;
      const secs = Math.max(BEAT_MIN, way / (practice || a11y.easyTap ? WALK * TEACH_PACE : WALK));
      beat = { from: clock.time, to: clock.time + secs };
      // the walker keeps the beat's pace even when the move was pressed early: pressing before the
      // ring closes never makes it run faster (no speedrun by tapping ahead), it just goes when it gets there
      const beatTo = beat.to;
      const onBeat = () => MathUtils.clamp((stop - s) / Math.max(0.1, beatTo - clock.time), 0.6, WALK * 1.2);
      const asked = step.ask().then(() => judge());
      await Promise.all([asked, walkTo(stop, onBeat)]);
      await step.act(stop);
    }
    if (last) break;
    // over the line and back to the start: the pair vanishes in a puff of stars and stands at the
    // start again (the path does not run round; its end is by the lake, its start in the old town)
    await walkTo(world.length - 0.5, WALK, false);
    sfx.whoosh();
    if (!a11y.calm) starBurst(world.root, runner.root.position, clock);
    shared.visible = false;
    await clock.tween(260, (k) => {
      runner.root.scale.setScalar(RUNNER * (1 - k));
      followers.forEach((f) => f.kid.root.scale.setScalar(RUNNER * (1 - k)));
    });
    s = 0;
    lat = 0;
    y = 0;
    trail.length = 0;
    lastS = 0;
    place();
    placePartner(false);
    await clock.tween(260, (k) => {
      runner.root.scale.setScalar(RUNNER * k);
      followers.forEach((f) => f.kid.root.scale.setScalar(RUNNER * k));
    });
    shared.visible = true;
    if (!a11y.calm) starBurst(world.root, runner.root.position, clock);
  }
  ui.lap(null);
  await walkTo(world.length);

  // ---- the race is won: the walker cheers, confetti rains, «Bravo!» — then the kitchen
  racing = false;
  // back to the whole map for the cheering and the kitchen
  raceView = false;
  runner.pose = 'cheer';
  sfx.fanfare();
  const offConfetti = a11y.calm ? () => {} : confetti(world.root, runner.root.position, clock);
  await clock.wait(600);
  await ui.raceWon();
  offConfetti();

  // ---- the Chriesi-Chuchi: the map makes way for a big kitchen that fills the page
  const kitchen = buildTable();
  const room = buildKitchen(haveSupporters ? [child('supporterGirl1', 40), child('supporterBoy2', 41)] : null);
  kitchen.root.scale.setScalar(1);
  room.root.add(kitchen.root);
  tracker.overview?.(false);
  await clock.tween(700, (k) => board.scale.setScalar(SCALE * Math.max(0.001, 1 - k)), (k) => k * k);
  board.visible = false;
  // the cook goes from place to place in the room: first to the wash stand; the basket is put down
  room.root.add(runner.root);
  runner.carrying = false; // the ladder stays outside with the other racer
  runner.root.position.copy(kitchen.spots.wash);
  runner.root.rotation.y = Math.PI;
  runner.root.scale.setScalar(1.35);
  runner.pose = 'idle';
  room.root.add(bask);
  bask.position.set(kitchen.spots.wash.x + 0.15, 0, kitchen.spots.wash.z + 0.75);
  bask.rotation.y = 0.4;
  room.root.add(ring);
  ringOnTable = true;
  holder.add(room.root);
  const offRoom = clock.onUpdate((dt, t) => {
    room.update(t, dt);
    kitchen.update(dt, t);
  });
  await clock.tween(800, (k) => room.root.scale.setScalar(KITCHEN * Math.max(0.001, k)), easeOut);
  /** In the 3D view (no AR: the phone cannot look round) the view glides to the place now worked
   *  at; in AR the child turns the phone to it. */
  const lookAt = (thing: Object3D, dist = 1.0) => {
    if (tracker.kind !== '3d') return;
    room.root.updateMatrixWorld(true);
    const p = thing.getWorldPosition(new Vector3());
    tracker.anchor.worldToLocal(p);
    tracker.focus?.(p, dist);
  };
  lookAt(kitchen.bowl);
  /** The cook runs to another place in the room and turns to the child there; `carry` is told
   *  where the hands are on the way (the pot goes along). */
  const hands = new Vector3();
  const cookTo = async (to: Vector3, carry?: (k: number, at: Vector3) => void) => {
    const from = runner.root.position.clone();
    runner.root.rotation.y = Math.atan2(-(to.x - from.x), -(to.z - from.z));
    runner.pose = 'run';
    speed = 3;
    const ms = Math.max(500, from.distanceTo(to) * 420);
    await clock.tween(ms, (k) => {
      runner.root.position.lerpVectors(from, to, k);
      if (carry) {
        // in front of the chest, a little below the hands' height
        hands.set(0, 0.62 * 1.35, -0.55).applyAxisAngle(UP, runner.root.rotation.y).add(runner.root.position);
        carry(k, hands);
      }
    });
    speed = 0;
    runner.pose = 'idle';
    runner.root.rotation.y = Math.PI;
    carry?.(1, hands);
  };

  // wash: the water sloshes with every stroke of the finger, drops fly at each turn
  let lastP = 0;
  react = {
    drag: (dx, dy) => kitchen.slosh(Math.abs(dx) >= Math.abs(dy) ? dx : dy),
    progress: (p) => {
      if (p > lastP) kitchen.splash(4);
      lastP = p;
    },
  };
  await ask({ kind: 'rub', strokes: 4 }, 'Wasch die Kirschen: reib hin und her!', kitchen.bowl, 0.42);
  react = {};
  sfx.splash();
  kitchen.splash(10);
  kitchen.washed();
  praise('Sauber!');
  // over to the stove; the clean cherries fly from the bowl into the pot, one after another
  void cookTo(kitchen.spots.stove);
  lookAt(kitchen.pot);
  await clock.tween(1600, (k) => kitchen.hopToPot(k), (k) => k);
  sfx.plop();
  // stir: the spoon goes round with the finger, the cherries melt into jam, steam rises
  kitchen.heat(true);
  react = { progress: (p) => kitchen.stir(p) };
  await ask({ kind: 'circle', turns: 1.5 }, 'Rühr im Topf: mal einen Kreis!', kitchen.pot, 0.42);
  react = {};
  // when help or the keyboard finished it, finish the turn on screen as well
  const from = kitchen.stirred;
  await clock.tween(600, (k) => kitchen.stir(from + (1 - from) * k));
  sfx.plop();
  kitchen.cooked();
  praise('Fein!');
  // the cook carries the pot from the stove to the jars on the table at the front
  kitchen.heat(false);
  lookAt(kitchen.jars[0], 1.1);
  await cookTo(kitchen.spots.jars, (k, at) => kitchen.carryPot(k, at));
  kitchen.heat(true);
  // fill: the child holds the ladle — down into the pot, up and over to the jar, down to it — then it pours
  const scr = new Vector3();
  const toScreen = (local: Vector3) => {
    const cam = stage.tracker?.camera;
    const rect = tracker.inputElement.getBoundingClientRect();
    if (!cam) return null;
    kitchen.root.updateMatrixWorld(true);
    kitchen.root.localToWorld(scr.copy(local)).project(cam);
    return { x: ((scr.x + 1) / 2) * rect.width, y: ((1 - scr.y) / 2) * rect.height };
  };
  for (let i = 0; i < JARS; i++) {
    const path = kitchen.scoopPath(i);
    let s = 0;
    kitchen.ladleAt(i, 0);
    // the cook holds the ladle: leans over the pot, then reaches over to the jars
    runner.pose = 'pick';
    runner.reach = 'down';
    react = {
      drag: (dx, dy) => {
        if (s >= 3) return;
        const leg = Math.min(2, Math.floor(s));
        const a = toScreen(path[leg]);
        const b = toScreen(path[leg + 1]);
        let ds: number;
        if (a && b) {
          const vx = b.x - a.x;
          const vy = b.y - a.y;
          const len = Math.hypot(vx, vy) || 1;
          // the finger's move along this leg on screen; short legs still need ~60 px, long ones at most ~200
          ds = (dx * vx + dy * vy) / len / MathUtils.clamp(len, 60, 200);
        } else ds = (leg === 0 ? dy : leg === 1 ? (dx - dy) / Math.SQRT2 : dy) / 120;
        // never back past where the leg began: once the ladle is full it stays full
        const next = MathUtils.clamp(s + ds, leg, leg + 1);
        if (s < 1 && next >= 1) {
          sfx.plop(); // in the jam: the ladle is full
        }
        s = next >= leg + 1 && leg < 2 ? leg + 1 : next;
        kitchen.ladleAt(i, s);
        runner.reach = s < 1.5 ? 'down' : JAR_REACH;
        ui.progress(s / 3);
        if (s >= 3) gestures.finishNow();
      },
    };
    await ask({ kind: 'scoop' }, i === 0 ? 'Kelle: vom Topf ins Glas!' : `Noch ${JARS - i} Glas!`, kitchen.pot, 0.42);
    react = {};
    // help, the keyboard or the review pilot: the ladle finishes the way by itself
    if (s < 3) {
      const s0 = s;
      await clock.tween(900 * (1 - s0 / 3) + 150, (k) => kitchen.ladleAt(i, s0 + (3 - s0) * k), (k) => k);
    }
    runner.reach = JAR_REACH;
    sfx.plop();
    await clock.tween(1100, (k) => kitchen.pour(i, k), (k) => k);
    runner.reach = null;
    await clock.tween(350, (k) => kitchen.lid(i, k), easeOut);
  }
  runner.pose = 'idle';
  kitchen.heat(false);

  // ---- the end: everybody has made it
  if (tracker.kind === '3d') tracker.focus?.(null);
  runner.pose = 'cheer';
  sfx.fanfare();
  opts.music?.stop(1.2);
  void opts.music?.win();
  await clock.wait(900);
  const choice = await ui.finale();

  // ---- clean up
  tick();
  offRoom();
  offRing();
  offBeat();
  offRods();
  offFrame();
  offPeaks();
  offFollow();
  offDepth();
  if (tracker.camera instanceof PerspectiveCamera) {
    tracker.camera.near = near0;
    tracker.camera.updateProjectionMatrix();
  }
  gestures.dispose();
  ui.dispose();
  holder.removeFromParent();
  holder.traverse((o) => (o as Mesh).geometry?.dispose());
  tracker.lockView?.(false);
  tracker.overview?.(false);
  return choice;
}

/** The kitchen table: bowl, pot and jars, in metres, with everything that moves when the child
 *  washes (water sloshes, drops fly), stirs (spoon goes round, cherries melt, steam) and fills
 *  (the child carries the ladle from the pot to the jar, a stream of jam, the lid drops on). */
function buildTable() {
  const root = new Group();
  // three places in the room, so the child looks round it: the wash stand at the back on the
  // left, the pot on the stove at the back on the right, the jars on a table at the front
  /** The jar table at the front: its top. */
  const TOP = 0.95;
  const TABLE = new Vector3(0.25, 0, 0.95);
  const top = mesh(new BoxGeometry(2.3, 0.12, 1.0), PALETTE.wood);
  top.position.set(TABLE.x, TOP - 0.06, TABLE.z);
  root.add(top);
  for (const [x, z] of [
    [-1.0, -0.4],
    [1.0, -0.4],
    [-1.0, 0.4],
    [1.0, 0.4],
  ]) {
    const leg = mesh(new BoxGeometry(0.12, TOP - 0.1, 0.12), 0x7a5230);
    leg.position.set(TABLE.x + x, (TOP - 0.1) / 2, TABLE.z + z);
    root.add(leg);
  }
  /** The wash stand: a low wooden cupboard with the bowl on it. */
  const WTOP = 0.85;
  const stand = mesh(new BoxGeometry(1.15, WTOP, 0.85), 0xb4553a);
  stand.position.set(-2.1, WTOP / 2, -1.3);
  const standTop = mesh(new BoxGeometry(1.25, 0.06, 0.95), PALETTE.wood);
  standTop.position.set(-2.1, WTOP + 0.03, -1.3);
  root.add(stand, standTop);

  // ---- the wash bowl: water that tilts and ripples, five cherries bobbing in it
  const BOWL = new Vector3(-2.1, WTOP + 0.06, -1.3);
  const bowl = mesh(new CylinderGeometry(0.5, 0.36, 0.3, 14), PALETTE.zugBlue);
  bowl.position.set(BOWL.x, BOWL.y + 0.15, BOWL.z);
  const rim = mesh(new TorusGeometry(0.5, 0.035, 5, 18), 0xffffff);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(BOWL.x, BOWL.y + 0.3, BOWL.z);
  const water = new Group();
  water.position.set(BOWL.x, BOWL.y + 0.31, BOWL.z);
  const waterDisc = mesh(new CylinderGeometry(0.46, 0.46, 0.03, 16), new MeshLambertMaterial({ color: 0x6fb2e0, transparent: true, opacity: 0.85 }));
  const ripple = mesh(new TorusGeometry(0.3, 0.018, 4, 20), 0xd6efff);
  ripple.rotation.x = Math.PI / 2;
  ripple.position.y = 0.02;
  water.add(waterDisc, ripple);
  root.add(bowl, rim, water);
  const washCherries: Object3D[] = [];
  const homes: Vector3[] = [];
  for (let i = 0; i < 5; i++) {
    const c = cherryMesh();
    const a = (i / 5) * Math.PI * 2;
    const home = new Vector3(BOWL.x + Math.cos(a) * 0.22, BOWL.y + 0.38, BOWL.z + Math.sin(a) * 0.22);
    c.position.copy(home);
    homes.push(home);
    washCherries.push(c);
    root.add(c);
  }
  // splash drops
  const drops: Array<{ m: Mesh; v: Vector3; life: number }> = [];
  for (let i = 0; i < 14; i++) {
    const m = mesh(new SphereGeometry(0.045, 5, 4), 0x9cd3f0);
    m.visible = false;
    root.add(m);
    drops.push({ m, v: new Vector3(), life: 0 });
  }

  // ---- the pot: dark and empty, then cherries, then jam; the spoon goes round inside. It stands
  // on the stove (buildKitchen) and is carried to the jar table once the jam is done.
  const POT_ON_STOVE = new Vector3(2.3, 1.01, -1.4);
  const POT_AT_TABLE = new Vector3(TABLE.x - 0.6, TOP, TABLE.z);
  const potGroup = new Group();
  potGroup.position.copy(POT_ON_STOVE);
  root.add(potGroup);
  const pot = mesh(new CylinderGeometry(0.48, 0.42, 0.52, 14), PALETTE.copper);
  pot.position.set(0, 0.26, 0);
  const potRim = mesh(new TorusGeometry(0.48, 0.035, 5, 18), 0xb87333);
  potRim.rotation.x = Math.PI / 2;
  potRim.position.set(0, 0.52, 0);
  for (const side of [-1, 1]) {
    const ear = mesh(new BoxGeometry(0.16, 0.06, 0.1), 0x3c3f4a);
    ear.position.set(side * 0.55, 0.44, 0);
    potGroup.add(ear);
  }
  const jamMat = new MeshLambertMaterial({ color: 0x3a2418 });
  const jam = mesh(new CylinderGeometry(0.44, 0.44, 0.03, 16), jamMat);
  jam.position.set(0, 0.535, 0);
  potGroup.add(pot, potRim, jam);
  const swirl = new Group();
  swirl.position.set(0, 0.58, 0);
  const potCherries: Object3D[] = [];
  for (let i = 0; i < 5; i++) {
    const c = cherryMesh();
    const a = (i / 5) * Math.PI * 2 + 0.4;
    c.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
    c.visible = false;
    swirl.add(c);
    potCherries.push(c);
  }
  const spoonPivot = new Group();
  spoonPivot.position.copy(swirl.position);
  const spoon = new Group();
  const stick = mesh(new BoxGeometry(0.07, 1.0, 0.07), 0xc8935a);
  stick.position.y = 0.42;
  const scoop = mesh(new SphereGeometry(0.09, 6, 4), 0xc8935a);
  scoop.scale.y = 0.5;
  spoon.add(stick, scoop);
  spoon.position.set(0.24, -0.02, 0);
  spoon.rotation.z = 0.35;
  spoonPivot.add(spoon);
  potGroup.add(swirl, spoonPivot);
  // steam puffs rise while the pot is hot
  const steamMat = new MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 });
  const puffs: Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const p = mesh(new SphereGeometry(0.12, 6, 5), steamMat);
    p.visible = false;
    root.add(p);
    puffs.push(p);
  }

  // ---- the jars, the ladle and the stream of jam
  const jars: Group[] = [];
  const fills: Mesh[] = [];
  const lids: Mesh[] = [];
  for (let i = 0; i < JARS; i++) {
    const jar = new Group();
    const glass = mesh(new CylinderGeometry(0.18, 0.18, 0.42, 10), new MeshLambertMaterial({ color: 0xdfeef5, transparent: true, opacity: 0.55 }));
    glass.position.y = 0.21;
    const fill = mesh(new CylinderGeometry(0.165, 0.165, 0.4, 10), PALETTE.cherry);
    fill.scale.y = 0.01;
    fill.position.y = 0.01;
    fill.visible = false;
    const lid = mesh(new CylinderGeometry(0.21, 0.21, 0.08, 10), 0xf2b134);
    lid.position.y = 0.46;
    lid.visible = false;
    jar.add(fill, glass, lid);
    jar.position.set(TABLE.x + 0.05 + i * 0.42, TOP, TABLE.z);
    root.add(jar);
    jars.push(jar);
    fills.push(fill);
    lids.push(lid);
  }
  const ladle = new Group();
  // big and bright enough to read from above: a steel cup with a rim, a long wooden handle
  // that runs back to the cook's hands
  const cup = mesh(new SphereGeometry(0.19, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat(0xd4dbe1, { side: DoubleSide }));
  const cupRim = mesh(new TorusGeometry(0.19, 0.025, 4, 14), 0xeef2f5);
  cupRim.rotation.x = Math.PI / 2;
  const ladleJam = mesh(new CircleGeometry(0.17, 12), PALETTE.cherry);
  ladleJam.rotation.x = -Math.PI / 2;
  ladleJam.position.y = -0.03;
  const ladleHandle = mesh(new BoxGeometry(0.07, 0.07, 0.95), 0xc8935a);
  ladleHandle.position.set(0, 0.2, -0.55);
  ladleHandle.rotation.x = -0.4;
  ladle.add(cup, cupRim, ladleJam, ladleHandle);
  ladle.visible = false;
  const streamGeo = new CylinderGeometry(0.035, 0.05, 1, 6);
  streamGeo.translate(0, -0.5, 0);
  const stream = mesh(streamGeo, PALETTE.cherry);
  stream.visible = false;
  root.add(ladle, stream);

  root.scale.setScalar(0.01);
  let slosh = 0;
  let sloshV = 0;
  let hot = false;
  let puffAt = 0;
  const api = {
    root,
    bowl,
    pot,
    jars,
    /** Where the cook stands for each job (room metres, facing the child). */
    spots: {
      wash: new Vector3(BOWL.x + 0.85, 0, BOWL.z + 0.1),
      stove: new Vector3(POT_ON_STOVE.x - 0.95, 0, POT_ON_STOVE.z + 0.15),
      jars: new Vector3(TABLE.x - 1.3, 0, TABLE.z - 0.8), // beside the pot, not hidden behind it
    },
    /** 0 → 1: the pot goes from the stove to the jar table; `hands`: carried by the cook meanwhile. */
    carryPot(k: number, hands?: Vector3) {
      if (hands && k > 0 && k < 1) potGroup.position.copy(hands);
      else potGroup.position.copy(k >= 1 ? POT_AT_TABLE : POT_ON_STOVE);
    },
    /** How far the stirring got (0 … 1). */
    stirred: 0,
    /** Finger moved `d` px: a push on the water. */
    slosh(d: number) {
      sloshV += MathUtils.clamp(d, -40, 40) * 0.012;
    },
    /** `n` drops jump out of the bowl. */
    splash(n: number) {
      let left = n;
      for (const d of drops) {
        if (left <= 0) break;
        if (d.life > 0) continue;
        const a = Math.random() * Math.PI * 2;
        d.m.position.set(BOWL.x + Math.cos(a) * 0.3, BOWL.y + 0.36, BOWL.z + Math.sin(a) * 0.3);
        d.v.set(Math.cos(a) * (0.6 + Math.random() * 0.6), 1.6 + Math.random() * 1.2, Math.sin(a) * (0.6 + Math.random() * 0.6));
        d.life = 1;
        d.m.visible = true;
        left--;
      }
    },
    washed() {
      waterDisc.material = new MeshLambertMaterial({ color: 0xa9dcf7, transparent: true, opacity: 0.85 });
    },
    /** 0 → 1: the five cherries jump from the bowl into the pot, one after another. */
    hopToPot(k: number) {
      washCherries.forEach((c, i) => {
        const t = MathUtils.clamp(k * 1.8 - i * 0.2, 0, 1);
        const to = swirl.localToWorld(potCherries[i].position.clone());
        root.worldToLocal(to);
        c.position.lerpVectors(homes[i], to, t);
        c.position.y += Math.sin(t * Math.PI) * 1.6; // a big arc across the kitchen to the stove
        c.visible = t < 1;
        potCherries[i].visible = t >= 1;
      });
      if (k >= 1) jamMat.color.setHex(0x8a2433);
    },
    heat(on: boolean) {
      hot = on;
    },
    /** 0 → 1: the spoon turns one and a half times, cherries melt into bright jam. */
    stir(p: number) {
      api.stirred = Math.max(api.stirred, p);
      const q = api.stirred;
      spoonPivot.rotation.y = -q * Math.PI * 3;
      swirl.rotation.y = spoonPivot.rotation.y * 0.6;
      potCherries.forEach((c, i) => c.scale.setScalar(Math.max(0.01, 1 - MathUtils.clamp(q * 1.4 - i * 0.08, 0, 1))));
      jamMat.color.setHex(0x8a2433).lerp(tmpColor.setHex(PALETTE.cherry), q);
    },
    cooked() {
      api.stir(1);
      potCherries.forEach((c) => (c.visible = false));
    },
    /** The ladle's way for jar `i` (table coordinates): above the pot, down into the jam, up and
     *  over to above the jar, down to the jar's mouth. The finger drives it along these three legs:
     *  down, up-right, down. */
    scoopPath(i: number): Vector3[] {
      const jar = jars[i].position;
      const P = potGroup.position;
      return [
        new Vector3(P.x, TOP + 1.0, P.z),
        new Vector3(P.x, TOP + 0.6, P.z),
        new Vector3(jar.x, TOP + 1.05, jar.z),
        new Vector3(jar.x, TOP + 0.75, jar.z),
      ];
    },
    /** `s` 0 … 3 along `scoopPath(i)`: 1 is down in the pot (from there on the ladle is full). */
    ladleAt(i: number, s: number) {
      const pts = api.scoopPath(i);
      const leg = Math.min(2, Math.floor(s));
      const t = MathUtils.clamp(s - leg, 0, 1);
      ladle.visible = true;
      spoonPivot.visible = false; // the stirring spoon is put away, the ladle takes over
      ladle.rotation.z = 0;
      ladle.position.lerpVectors(pts[leg], pts[leg + 1], t);
      if (leg === 1) ladle.position.y += Math.sin(t * Math.PI) * 0.12; // a little arc over to the jar
      ladleJam.visible = s >= 1;
    },
    /** 0 → 1 for jar `i`: the full ladle over the jar tips, jam pours in, the ladle goes back. */
    pour(i: number, k: number) {
      const jar = jars[i].position;
      const over = api.scoopPath(i)[3];
      ladle.visible = k < 1;
      ladle.position.copy(over);
      ladle.rotation.z = -MathUtils.clamp(k / 0.2, 0, 1) * 1.1 * (k > 0.85 ? (1 - k) / 0.15 : 1); // tip it, then back up
      ladleJam.visible = k < 0.7;
      const pouring = k > 0.15 && k < 0.8;
      stream.visible = pouring;
      const f = MathUtils.clamp((k - 0.15) / 0.65, 0, 1);
      if (pouring) {
        const surface = TOP + 0.02 + 0.4 * f;
        stream.position.set(jar.x + 0.08, over.y - 0.05, jar.z);
        stream.scale.y = Math.max(0.05, over.y - 0.05 - surface);
      }
      fills[i].visible = f > 0.02;
      fills[i].scale.y = Math.max(0.01, f);
      fills[i].position.y = 0.2 * f + 0.01;
    },
    /** 0 → 1: the lid falls onto jar `i` with a little bounce. */
    lid(i: number, k: number) {
      const l = lids[i];
      l.visible = true;
      l.position.y = 0.46 + (1 - k) * 0.5 + Math.sin(k * Math.PI) * 0.05;
      if (k >= 1) l.position.y = 0.46;
    },
    update(dt: number, t: number) {
      // the water: a damped spring that tilts the surface and rocks the cherries
      sloshV += -slosh * 30 * dt;
      sloshV *= Math.exp(-dt * 3);
      slosh = MathUtils.clamp(slosh + sloshV * dt, -1, 1);
      water.rotation.z = slosh * 0.22;
      water.rotation.x = Math.sin(t * 2.3) * 0.03 + slosh * 0.08;
      ripple.scale.setScalar(0.6 + ((t * 0.8) % 1) * 0.9);
      washCherries.forEach((c, i) => {
        if (c.position.distanceTo(homes[i]) > 0.25) return; // hopping to the pot
        c.position.x = homes[i].x + slosh * 0.12;
        c.position.y = homes[i].y + Math.sin(t * 5 + i * 1.3) * 0.02 + Math.abs(slosh) * 0.05;
        c.rotation.z = slosh * 1.2 + i;
      });
      for (const d of drops) {
        if (d.life <= 0) continue;
        d.v.y -= 9 * dt;
        d.m.position.addScaledVector(d.v, dt);
        d.life -= dt * 1.4;
        if (d.m.position.y < WTOP || d.life <= 0) {
          d.life = 0;
          d.m.visible = false;
        }
      }
      // steam
      puffAt -= dt;
      if (hot && puffAt <= 0) {
        const p = puffs.find((m) => !m.visible);
        if (p) {
          p.visible = true;
          p.position.set(potGroup.position.x + (Math.random() - 0.5) * 0.4, potGroup.position.y + 0.6, potGroup.position.z + (Math.random() - 0.5) * 0.3);
          p.scale.setScalar(0.6);
        }
        puffAt = 0.35;
      }
      for (const p of puffs) {
        if (!p.visible) continue;
        p.position.y += dt * 0.6;
        p.position.x += Math.sin(t * 2 + p.id) * dt * 0.1;
        p.scale.multiplyScalar(1 + dt * 0.8);
        if (p.position.y > potGroup.position.y + 1.7) p.visible = false;
      }
    },
  };
  return api;
}
const tmpColor = new Color();

/** A cherry in metres for the kitchen: big enough to see from the page. */
function cherryMesh(): Group {
  const g = new Group();
  const fruit = mesh(new SphereGeometry(0.1, 8, 6), PALETTE.cherry);
  const stem = mesh(new CylinderGeometry(0.01, 0.01, 0.14, 4), PALETTE.leafDark);
  stem.position.set(0.02, 0.13, 0);
  stem.rotation.z = 0.3;
  g.add(fruit, stem);
  return g;
}

/** The Chriesi-Chuchi inside, in metres, centred on the table: floor, half-timbered back wall,
 *  window, shelf with jars, stove, and two neighbours who cheer. Open to the front and above. */
function buildKitchen(kids: Runner[] | null) {
  const root = new Group();
  root.name = 'kitchen';
  root.scale.setScalar(0.001);
  // deep enough at the front that a tall phone never sees past the floor's edge
  for (let i = 0; i < 10; i++) {
    const plank = mesh(new BoxGeometry(6.2, 0.12, 0.74), i % 2 ? 0xc8935a : 0xb9844d);
    plank.position.set(0, -0.06, -1.85 + i * 0.74);
    root.add(plank);
  }
  const rug = mesh(new CylinderGeometry(2.1, 2.1, 0.03, 24), PALETTE.cherry);
  rug.position.y = 0.015;
  const rugIn = mesh(new CylinderGeometry(1.75, 1.75, 0.035, 24), PALETTE.cream);
  rugIn.position.y = 0.02;
  root.add(rug, rugIn);
  // the back wall, half-timbered like the old town houses
  const wall = mesh(new BoxGeometry(6.2, 3, 0.2), 0xf3e6cc);
  wall.position.set(0, 1.5, -2.3);
  root.add(wall);
  const beam = (w: number, h: number, x: number, y: number, rz = 0) => {
    const b = mesh(new BoxGeometry(w, h, 0.26), 0x6b4a2b);
    b.position.set(x, y, -2.2);
    b.rotation.z = rz;
    root.add(b);
  };
  beam(6.2, 0.18, 0, 0.09);
  beam(6.2, 0.18, 0, 2.95);
  beam(6.2, 0.16, 0, 1.25);
  for (const x of [-3.02, -0.35, 3.02]) beam(0.18, 3, x, 1.5);
  beam(0.14, 1.9, -1.7, 2.1, 0.65);
  // window with the lake and a mountain behind it, red curtains
  const frame = mesh(new BoxGeometry(1.5, 1.2, 0.1), 0x6b4a2b);
  frame.position.set(1.35, 2.05, -2.16);
  const sky = mesh(new BoxGeometry(1.3, 1.0, 0.1), 0x9cd3f0);
  sky.position.set(1.35, 2.05, -2.12);
  const lake = mesh(new BoxGeometry(1.3, 0.3, 0.1), PALETTE.lake);
  lake.position.set(1.35, 1.7, -2.1);
  const peak = mesh(new ConeGeometry(0.38, 0.5, 4), 0xe8eef5);
  peak.position.set(1.2, 2.06, -2.1);
  const cross = mesh(new BoxGeometry(0.06, 1.0, 0.12), 0x6b4a2b);
  cross.position.set(1.35, 2.05, -2.06);
  root.add(frame, sky, lake, peak, cross);
  for (const x of [0.5, 2.2]) {
    const curtain = mesh(new BoxGeometry(0.32, 1.35, 0.08), PALETTE.cherry);
    curtain.position.set(x, 2.05, -2.02);
    root.add(curtain);
  }
  // a shelf with jam from last year
  const shelf = mesh(new BoxGeometry(1.9, 0.08, 0.36), 0x8a5a33);
  shelf.position.set(-1.7, 1.7, -2.02);
  root.add(shelf);
  for (let i = 0; i < 4; i++) {
    const jar = mesh(new CylinderGeometry(0.13, 0.13, 0.3, 8), PALETTE.cherry);
    jar.position.set(-2.35 + i * 0.43, 1.89, -2.0);
    const lid = mesh(new CylinderGeometry(0.15, 0.15, 0.06, 8), 0xf2b134);
    lid.position.set(-2.35 + i * 0.43, 2.07, -2.0);
    root.add(jar, lid);
  }
  // the stove with its pipe, on the right
  const stove = mesh(new BoxGeometry(1.1, 0.95, 0.9), 0x2b3a67);
  stove.position.set(2.45, 0.475, -1.55);
  const plate = mesh(new BoxGeometry(1.14, 0.06, 0.94), 0x3c3f4a);
  plate.position.set(2.45, 0.98, -1.55);
  const door = mesh(new BoxGeometry(0.5, 0.35, 0.04), PALETTE.copper);
  door.position.set(2.45, 0.45, -1.09);
  const pipe = mesh(new CylinderGeometry(0.1, 0.1, 2.0, 8), 0x3c3f4a);
  pipe.position.set(2.85, 2.0, -1.92); // behind the pot
  // (the jam pot of the game stands on the plate: buildTable)
  root.add(stove, plate, door, pipe);
  // two neighbours cheer the child on: our modelled children, or primitive villagers without them
  const fans = kids ?? [villager(5, { wheelchair: true }), villager(8, { child: true })];
  // in the front corners, out of the way of the three places where the cook works
  const spots: Array<[number, number]> = [[-2.45, 1.5], [2.5, 1.35]];
  fans.forEach((f, i) => {
    f.root.position.set(spots[i][0], 0, spots[i][1]);
    // face the table in the middle; our children are modelled facing −z (as on the roadside), the
    // primitive villagers +z
    f.root.rotation.y = Math.atan2(-spots[i][0], -spots[i][1]) + (kids ? Math.PI : 0);
    if (kids) f.root.scale.setScalar(1.2);
    root.add(f.root);
  });
  return {
    root,
    update(t: number, dt = 1 / 60) {
      for (const f of fans) {
        if (f instanceof Runner) {
          f.pose = 'cheer';
          f.update(dt, 0);
        } else f.arm.rotation.z = -2.3 + Math.sin(t * 5 + f.phase) * 0.45;
      }
    },
  };
}

/**
 * Confetti over the finish: little paper squares in the town's colours fall around `at`, turning
 * and drifting, for a few seconds. Returns a function that removes it.
 */
/**
 * The Chriesigloggä rings: golden rings of sound spread over the town from the bell, one per
 * strike, and the church nods a little with each. `at` is in scene space. Returns the remover
 * (the rings run on until then). Nothing moves when the child asked for calm.
 */
function ringBell(world: JourneyWorld, at: Vector3, clock: StoryClock): () => void {
  if (a11y.calm) return () => {};
  const from = world.root.worldToLocal(at.clone());
  const geo = new RingGeometry(0.7, 1, 40);
  const rings = Array.from({ length: BELL_STRIKES }, () => {
    const m = new MeshBasicMaterial({ color: 0xffd66b, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false });
    const r = new Mesh(geo, m);
    r.rotation.x = -Math.PI / 2;
    r.position.copy(from);
    r.visible = false;
    world.root.add(r);
    return r;
  });
  const bell = world.bell;
  const base = bell.scale.clone();
  const start = clock.time;
  const RING_S = 2.2;
  const off = clock.onUpdate((_dt, t) => {
    const age = t - start;
    rings.forEach((r, i) => {
      const k = (age - (i * BELL_EVERY) / 1000) / RING_S;
      r.visible = k > 0 && k < 1;
      if (!r.visible) return;
      r.scale.setScalar(2 + k * 18);
      (r.material as MeshBasicMaterial).opacity = 0.95 * (1 - k * k);
    });
    // a short nod at every strike, still again after the last
    const strike = (age * 1000) % BELL_EVERY;
    const nod = age * 1000 < BELL_STRIKES * BELL_EVERY ? Math.sin(Math.min(1, strike / 300) * Math.PI) * 0.06 : 0;
    bell.scale.set(base.x * (1 + nod * 0.5), base.y * (1 + nod), base.z * (1 + nod * 0.5));
  });
  return () => {
    off();
    bell.scale.copy(base);
    rings.forEach((r) => {
      r.removeFromParent();
      (r.material as MeshBasicMaterial).dispose();
    });
    geo.dispose();
  };
}

/** A handful of golden stars flying up and out from `at`, gone after a second. */
function starBurst(parent: Object3D, at: Vector3, clock: StoryClock): void {
  const N = 16;
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.42 : 1;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const geo = new ShapeGeometry(shape);
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const meshes = new InstancedMesh(geo, material, N);
  meshes.frustumCulled = false;
  const from = at.clone().setY(at.y + 1.2);
  const bits = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2 + Math.random() * 0.3;
    const out = 2.6 + Math.random() * 1.8;
    meshes.setColorAt(i, new Color(i % 3 ? 0xffd66b : 0xffffff));
    return { v: new Vector3(Math.cos(a) * out, 3.5 + Math.random() * 3, Math.sin(a) * out), size: (0.28 + Math.random() * 0.2) * (a11y.follow ? 0.6 : 1), turn: Math.random() * 6 };
  });
  const m = new Matrix4();
  const p = new Vector3();
  const q = new Quaternion();
  const e = new Euler();
  const size = new Vector3();
  const start = clock.time;
  const LIFE = 1.1;
  const draw = (age: number) => {
    bits.forEach((b, i) => {
      p.copy(from).addScaledVector(b.v, age);
      p.y -= 3.6 * age * age;
      q.setFromEuler(e.set(-0.9, 0, b.turn + age * 4));
      meshes.setMatrixAt(i, m.compose(p, q, size.setScalar(b.size * Math.min(1, age * 10) * (1 - (age / LIFE) ** 3))));
    });
    meshes.instanceMatrix.needsUpdate = true;
  };
  draw(0);
  parent.add(meshes);
  const off = clock.onUpdate((_dt, t) => {
    const age = t - start;
    if (age < LIFE) return draw(age);
    off();
    meshes.removeFromParent();
    meshes.dispose();
    geo.dispose();
    material.dispose();
  });
}

function confetti(parent: Object3D, at: Vector3, clock: { onUpdate(fn: (dt: number) => void): () => void }): () => void {
  const COLORS = [PALETTE.cherry, 0xffffff, PALETTE.zugBlue, 0xf2b134];
  const N = 140;
  // big enough to read from the overview camera, which sees the whole board
  const geo = new PlaneGeometry(0.42, 0.26);
  const meshes = new InstancedMesh(geo, new MeshBasicMaterial({ side: DoubleSide }), N);
  const bits = Array.from({ length: N }, (_, i) => ({
    p: new Vector3(at.x + (Math.random() - 0.5) * 9, 3 + Math.random() * 7, at.z + (Math.random() - 0.5) * 9),
    v: new Vector3((Math.random() - 0.5) * 0.6, -1 - Math.random() * 0.8, (Math.random() - 0.5) * 0.6),
    r: new Euler(Math.random() * 6, Math.random() * 6, 0),
    spin: 3 + Math.random() * 5,
    c: COLORS[i % COLORS.length],
  }));
  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  bits.forEach((b, i) => meshes.setColorAt(i, new Color(b.c)));
  parent.add(meshes);
  const off = clock.onUpdate((dt) => {
    bits.forEach((b, i) => {
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < 0.05) b.p.y = 6 + Math.random() * 4; // keep it raining until the card is tapped
      b.r.x += b.spin * dt;
      b.r.y += b.spin * 0.6 * dt;
      meshes.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), one));
    });
    meshes.instanceMatrix.needsUpdate = true;
  });
  return () => {
    off();
    meshes.removeFromParent();
    geo.dispose();
    (meshes.material as MeshBasicMaterial).dispose();
  };
}
