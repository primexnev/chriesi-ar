import './style.css';
import { CONFIG } from './config';
import { AudioEngine } from './audio/audio-engine';
import { Narrator } from './audio/narrator';
import { Music } from './audio/music';
import { Sfx } from './audio/sfx';
import { AssetLibrary } from './core/assets';
import { chooseStartMode, detectCapabilities } from './core/capabilities';
import { mountPerfOverlay } from './core/perf-overlay';
import { Stage } from './core/stage';
import { runChronicle } from './scenes/chronicle';
import { runIntro } from './scenes/intro';
import { runScene1 } from './scenes/scene1';
import { updateFigures } from './scenes/shared/figures';
import { Models, modelUrls } from './scenes/shared/models';
import type { StoryContext } from './story/context';
import { FallbackTracker } from './tracking/fallback-tracker';
import { requestOrientationPermission } from './tracking/device-orientation';
import { MindARTracker, prefetchAR } from './tracking/mindar-tracker';
import { TrackerError, type Tracker } from './tracking/types';
import { prefetchXR8, XR8Tracker } from './tracking/xr8-tracker';
import { createA11yPanel } from './ui/a11y';
import { Hud } from './ui/hud';
import { Loading, notify, ScanHint, showFatal, showStartScreen } from './ui/overlays';
import { Subtitles } from './ui/subtitles';

const params = new URLSearchParams(location.search);
const caps = detectCapabilities(params);
const mode = chooseStartMode(caps, params);
const showPerf = import.meta.env.DEV || params.has('perf');
/** The 8th Wall engine (image + room tracking: the scene stays in the room) is the default;
 *  `?tracker=mindar` uses MindAR (image only, lighter download) instead. */
const useXR8 = params.get('tracker') !== 'mindar';

const stageEl = document.getElementById('stage')!;
const uiEl = document.getElementById('ui')!;

const audio = new AudioEngine();
const subtitles = new Subtitles(uiEl);

// Start fetching the AR bundle and target while the family looks at the start screen.
if (mode === 'ar') (useXR8 ? prefetchXR8 : prefetchAR)();

showStartScreen(uiEl, () => {
  performance.mark('start-tap');
  audio.unlock(); // must happen synchronously inside the tap (iOS)
  if (mode === 'ar') void requestOrientationPermission(); // gyro for the world-locked pose (iOS asks here)
  void (mode === '2d' ? start2D() : start3D());
}, { xr8Credit: useXR8 && mode === 'ar' });

// ---------------------------------------------------------------------------- 2D

async function start2D(): Promise<void> {
  const { run2D } = await import('./fallback2d/fallback2d');
  await run2D(uiEl, stageEl, audio, subtitles);
}

// ---------------------------------------------------------------------------- game

/** The Chriesisturm game, played on the same page (AR) or 3D view as the story. */
async function playGame(stage: Stage): Promise<void> {
  // The gesture journey is the game now; `?game=classic` keeps the old timed race for comparison.
  const { runGame } = await import('./game');
  const { runJourney } = await import('./game/journey');
  const run = params.get('game') === 'classic' ? runGame : runJourney;
  await run({
    stage,
    ui: uiEl,
    sfx: new Sfx(audio),
    audio,
    music: new Music(audio),
    quality: caps.quality,
    speed: Number(params.get('speed')) || 1,
    autoplay: params.has('autoplay'),
    startAt: params.get('at'),
  });
}

// ---------------------------------------------------------------------------- AR / 3D

const FAILURE_TEXT: Record<string, string> = {
  'camera-denied': 'Ohne Kamera geht es auch: Die Geschichte läuft jetzt in 3D.',
  'camera-unavailable': 'Die Kamera ist nicht verfügbar. Die Geschichte läuft in 3D.',
  'target-missing': 'AR ist noch nicht bereit. Die Geschichte läuft in 3D.',
  'load-failed': 'Langsame Verbindung: Die Geschichte läuft in 3D.',
  timeout: 'Das dauert zu lange. Die Geschichte läuft jetzt in 3D.',
};

async function start3D(): Promise<void> {
  const loading = new Loading(uiEl);
  loading.show();
  const stage = new Stage();
  const clock = stage.clock;
  stage.speed = Number(params.get('speed')) || 1;
  // Dev only: lets scripted checks step story time (`__stage.clock.tick`).
  if (import.meta.env.DEV) (window as unknown as { __stage: Stage }).__stage = stage;
  const hud = new Hud(uiEl);

  // ---- pausing: several independent reasons can hold the story
  const holds = new Set<string>();
  const hold = (reason: string, on: boolean) => {
    if (on) holds.add(reason);
    else holds.delete(reason);
    if (holds.size) {
      clock.pause();
      audio.suspend();
    } else {
      clock.resume();
      audio.resume();
    }
  };
  document.addEventListener('visibilitychange', () => hold('hidden', document.hidden));

  // ---- tracker
  let tracker: Tracker;
  if (mode === 'ar') {
    const ar = useXR8
      ? new XR8Tracker(stageEl, caps.quality, !params.has('nohold'))
      : new MindARTracker(stageEl, caps.quality, !params.has('nohold'));
    try {
      await ar.start();
      tracker = ar;
    } catch (e) {
      const reason = e instanceof TrackerError ? e.reason : 'camera-unavailable';
      console.warn('[ar] falling back to 3D view:', reason, e);
      notify(uiEl, reason === 'camera-denied' ? 'camera' : 'cube', FAILURE_TEXT[reason] ?? FAILURE_TEXT.timeout, 6000);
      tracker = await startFallback();
    }
  } else {
    tracker = await startFallback();
  }

  async function startFallback(): Promise<Tracker> {
    const t = new FallbackTracker(stageEl, caps.quality);
    await t.start();
    return t;
  }

  // ---- models (placeholders when nothing is delivered yet)
  const library = new AssetLibrary(tracker.renderer);
  await library.loadAll(modelUrls());
  if (showPerf) library.printReport();
  // Rigged villagers run on story time (they freeze with the story when tracking is lost).
  stage.clock.onUpdate((dt) => updateFigures(dt));

  stage.attach(tracker);
  watchContextLoss(tracker);
  loading.hide();

  // ---- AR tracking found / lost
  const scanHint = new ScanHint(uiEl);
  let escapeBtn: HTMLButtonElement | null = null;
  let escapeTimer = 0;
  let lostTimer = 0;
  const offerEscape = () => {
    clearTimeout(escapeTimer);
    escapeTimer = window.setTimeout(() => {
      escapeBtn ??= hud.showAction({ icon: 'cube', label: 'Ohne Kamera in 3D ansehen', onClick: switchTo3D });
    }, CONFIG.scanHelpAfterMs);
  };
  const removeEscape = () => {
    clearTimeout(escapeTimer);
    escapeBtn?.remove();
    escapeBtn = null;
  };

  function wireTracking(t: Tracker): void {
    if (t.kind !== 'ar') return;
    hold('tracking', !t.isFound);
    if (!t.isFound) {
      scanHint.show();
      offerEscape();
    }
    t.onFound(() => {
      clearTimeout(lostTimer);
      hold('tracking', false);
      scanHint.hide();
      removeEscape();
    });
    t.onLost(() => {
      clearTimeout(lostTimer);
      lostTimer = window.setTimeout(() => {
        hold('tracking', true);
        scanHint.show();
        offerEscape();
      }, CONFIG.lostGraceMs);
    });
  }

  async function switchTo3D(): Promise<void> {
    removeEscape();
    clearTimeout(lostTimer);
    scanHint.hide();
    stage.detach();
    const t = await startFallback();
    stage.attach(t);
    watchContextLoss(t);
    hold('tracking', false);
  }

  wireTracking(tracker);

  // ---- HUD
  // one gear button: the easy mode, sound, subtitles and the rest in one panel; the game waits
  // while it is open
  const settings = createA11yPanel(
    uiEl,
    [
      { id: 'sound', pic: '🔊', title: 'Ton', text: 'Musik und Stimmen.', get: () => !audio.isMuted, set: (on) => audio.setMuted(!on) },
      { id: 'subtitles', pic: '💬', title: 'Untertitel', text: 'Was gesagt wird, steht unten.', get: () => subtitles.isEnabled, set: (on) => subtitles.setEnabled(on) },
    ],
    (open) => hold('settings', open),
  );
  hud.addCorner({ icon: 'gear', label: 'Einstellungen', onClick: () => settings.open() });

  if (showPerf) {
    mountPerfOverlay(uiEl, stage, () => `${stage.tracker?.kind ?? '-'} · ${caps.quality}${caps.isIOS ? ' · iOS' : ''}`);
  }

  // ---- story
  const ctx: StoryContext = {
    stage,
    narrator: new Narrator(audio, clock, subtitles),
    sfx: new Sfx(audio),
    models: new Models(library),
    quality: caps.quality,
    focus: (target, distance) => stage.tracker?.focus?.(target, distance),
  };

  // `?era=1…7` jumps to a page of the chronicle (review); the replay always plays everything.
  let startEra = Math.min(7, Math.max(0, Number(params.get('era')) || 0));
  // `?game` skips the story and goes straight to the game (review / testing); its «Zur Geschichte»
  // then leads into the story like everywhere else (the game itself loops on «Nochmal»).
  if (params.has('game')) await playGame(stage);
  for (;;) {
    const world =
      params.get('story') === 'harvest'
        ? await runScene1(ctx)
        : await runChronicle(ctx, await runIntro(ctx, { skip: startEra > 0 }), { startEra });
    startEra = 0;
    // After the story: play the Chriesisturm game, or watch the story again.
    const next = await new Promise<'replay' | 'game'>((resolve) => {
      const pick = (choice: 'replay' | 'game') => {
        hud.clearActions();
        resolve(choice);
      };
      hud.showAction({ icon: 'ladder', label: 'Spiel starten: Chriesisturm', onClick: () => pick('game') });
      hud.showAction({ icon: 'replay', label: 'Nochmals abspielen', onClick: () => pick('replay') });
    });
    world.dispose();
    if (next === 'game') {
      subtitles.hide();
      await playGame(stage);
    }
  }
}

function watchContextLoss(t: Tracker): void {
  t.renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    showFatal(uiEl, 'Die Grafik wurde unterbrochen.', 'Neu laden', () => location.reload());
  });
}
