/**
 * Accessibility settings («Hilfen»): a small panel behind a corner button, kept on the device.
 *
 *   easyTap    every gesture (rub, circle, hold, scoop, tap on a thing) is one tap anywhere,
 *              and the «Weiter» help comes sooner
 *   bigText    larger words on the hint card, the cards and the subtitles
 *   calm       less motion: no CSS animations, no confetti, a still ring
 *              (starts on when the device asks for reduced motion)
 *   vibrate    a short buzz when a gesture is done (only where the phone can vibrate)
 *   tapMoves   on the race an obstacle is passed with one tap anywhere instead of a stroke the
 *              way of the move (up: jump, down: duck, to the free side: step aside)
 *   colors     for children who tell red from green badly: the race's cherries deep red with a
 *              white shine and breathing a little, the closing ring blue (off: the usual colours)
 *   follow     on the race the view stays close behind the walker and turns with it (AR too:
 *              the board moves under the phone, the child can still look all round)
 */
export interface A11ySettings {
  easyTap: boolean;
  tapMoves: boolean;
  bigText: boolean;
  calm: boolean;
  vibrate: boolean;
  follow: boolean;
  colors: boolean;
}

const KEY = 'chriesi-a11y';
const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

function load(): A11ySettings {
  const calmByDevice = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: A11ySettings = { easyTap: false, tapMoves: false, bigText: false, calm: calmByDevice, vibrate: false, follow: false, colors: false };
  try {
    return { ...base, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<A11ySettings>) };
  } catch {
    return base;
  }
}

export const a11y: A11ySettings = load();

function apply(): void {
  const html = document.documentElement.classList;
  html.toggle('a11y-big', a11y.bigText);
  html.toggle('a11y-calm', a11y.calm);
  html.toggle('a11y-easy', a11y.easyTap);
  html.toggle('a11y-colors', a11y.colors);
}
apply();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(a11y));
  } catch {
    /* private mode: the settings last for this visit only */
  }
  apply();
}

/** Turns one setting on or off and keeps it (the game's own «Einfacher?» offer uses this). */
export function setA11y(key: keyof A11ySettings, on: boolean): void {
  a11y[key] = on;
  save();
}

/** A short buzz for a gesture that is done (when the child turned it on). */
export function buzz(ms = 35): void {
  if (a11y.vibrate && canVibrate) navigator.vibrate(ms);
}

/** One tap anywhere does this gesture: always in the easy mode; with «Tippen» chosen at the start
 *  the kitchen's rub, circle, hold and scoop too (a tap on a thing still has to hit the thing). */
export function tapsThrough(kind: string): boolean {
  return a11y.easyTap || (a11y.tapMoves && kind !== 'tap' && kind !== 'swipe');
}

/** The hint line for the easy mode, where the card is the button: what happens, then «tippe hier». */
export function easyText(text: string): string {
  // the words say what happens, the card is where: «Glocke läuten: tippe hier!»
  if (/^Tippe auf (die leuchtende Kirche|den leuchtenden Turm)/.test(text)) return 'Glocke läuten: tippe hier!';
  if (/^Tippe auf die Chriesi/.test(text)) return 'Chriesi pflücken: tippe hier!';
  if (/^Tippe: los/.test(text)) return 'Los: tippe hier!';
  if (/^Tippe\b/.test(text)) return 'Tippe hier!';
  const i = text.indexOf(':');
  return i > 0 ? `${text.slice(0, i)}: tippe hier!` : `${text} Tippe hier!`;
}

/** One line of the settings panel, with a picture first: a child who cannot read yet still sees what it does. */
export interface PanelOption {
  id: string;
  pic: string;
  title: string;
  text: string;
  get(): boolean;
  set(on: boolean): void;
}

const own = (key: keyof A11ySettings, pic: string, title: string, text: string): PanelOption => ({
  id: key,
  pic,
  title,
  text,
  get: () => a11y[key],
  set: (on) => {
    setA11y(key, on);
    if (key === 'vibrate' && on) buzz(60);
  },
});

/**
 * The one settings dialog behind the gear button: the easy mode first, then sound and subtitles
 * (`extra`, from the app), then the rest. Returns `open()` for the button.
 */
export function createA11yPanel(parent: HTMLElement, extra: PanelOption[], onToggle: (open: boolean) => void = () => {}): { open(): void } {
  const options = [
    own('easyTap', '👆', 'Einfacher Modus', 'Unten kommt ein grosser Knopf. Tippe darauf, dann geht es weiter.'),
    own('tapMoves', '✋', 'Hindernisse antippen', 'Statt zu wischen tippst du irgendwo auf den Bildschirm.'),
    own('follow', '🎥', 'Mitlaufen', 'Beim Rennen bist du ganz nah hinter dem Kind.'),
    own('colors', '🎨', 'Deutliche Farben', 'Für Kinder, die Rot und Grün schwer unterscheiden: Chriesi dunkler und glänzend.'),
    ...extra,
    own('bigText', '🔠', 'Grosse Schrift', 'Alle Wörter sind grösser.'),
    own('calm', '🐢', 'Ruhiger', 'Weniger Wackeln, kein Konfetti.'),
    ...(canVibrate ? [own('vibrate', '📳', 'Vibrieren', 'Das Handy summt, wenn du etwas schaffst.')] : []),
  ];
  const dialog = document.createElement('dialog');
  dialog.className = 'a11y-panel';
  dialog.setAttribute('aria-labelledby', 'a11y-title');
  dialog.innerHTML = `<h2 id="a11y-title" class="a11y-title">Einstellungen</h2><p class="a11y-lead">Wie möchtest du spielen?</p><ul class="a11y-list"></ul>`;
  const list = dialog.querySelector('ul')!;
  const syncs: Array<() => void> = [];
  for (const o of options) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'a11y-switch';
    b.setAttribute('role', 'switch');
    const id = `opt-${o.id}`;
    b.setAttribute('aria-labelledby', `${id}-t`);
    b.setAttribute('aria-describedby', `${id}-d`);
    b.innerHTML = `<span class="a11y-pic" aria-hidden="true">${o.pic}</span><span class="a11y-words"><span id="${id}-t" class="a11y-opt">${o.title}</span><span id="${id}-d" class="a11y-desc">${o.text}</span></span><span class="a11y-knob" aria-hidden="true"></span>`;
    const sync = () => b.setAttribute('aria-checked', String(o.get()));
    sync();
    syncs.push(sync);
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      o.set(!o.get());
      sync();
    });
    li.append(b);
    list.append(li);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'a11y-close';
  close.textContent = 'Fertig';
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    dialog.close();
  });
  dialog.append(close);
  // a tap on the dim backdrop closes it too; nothing reaches the game underneath
  dialog.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === dialog) dialog.close();
  });
  dialog.addEventListener('pointerdown', (e) => e.stopPropagation());
  dialog.addEventListener('close', () => onToggle(false));
  parent.appendChild(dialog);
  return {
    open: () => {
      syncs.forEach((f) => f()); // the game may have changed one (its «Einfacher?» offer)
      dialog.showModal();
      onToggle(true);
    },
  };
}
