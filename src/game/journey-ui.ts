/**
 * The journey's screen layer, kept small on purpose: one hint card at the bottom that shows
 * the gesture with a moving hand and says it in words, a progress ring for hold / rub /
 * circle, praise in the middle, and one big «Weiter» button when a child needs help.
 * The moves on the way (jump, duck, step aside) are one big round button each: a little
 * figure inside it shows the move, the child presses it. No swipe on the scene, so a finger
 * that moves the AR view can never be taken for a move by mistake.
 */
export type HintKind = 'tap' | 'up' | 'down' | 'left' | 'right' | 'side' | 'hold' | 'rub' | 'circle' | 'scoop';
export type MoveKind = 'up' | 'down' | 'side';

/** The little scene inside a move button: the obstacle and a figure doing the move (CSS animates
 *  `.fig`). 64 × 64, the ground at y = 52. */
const MOVE_ART: Record<MoveKind, string> = {
  up: `<rect class="obst" x="20" y="41" width="24" height="12" rx="6"/><circle class="ring" cx="26" cy="47" r="3.2"/>`,
  down: `<path class="rope" d="M4 22 Q32 34 60 22"/><path class="flag" d="M14 26 l4 8 l4-6z M28 29 l4 8 l4-7.5z M42 28 l4 8 l4-7z"/>`,
  side: `<rect class="obst box" x="22" y="32" width="20" height="20" rx="2"/><path class="slat" d="M22 42h20 M32 32v20"/>`,
};
const FIGURE = `<g class="fig"><circle class="head" cx="0" cy="-20" r="5.5"/><rect class="body" x="-4.5" y="-14.5" width="9" height="11" rx="4"/><path class="legs" d="M-2.5 -4 L-4 0 M2.5 -4 L4 0"/></g>`;

/** The four stops of the trail at the top: the bell, the cherry tree, the finish, the jam. 24 × 24. */
const TRAIL: Array<[string, string]> = [
  ['Glocke', `<path d="M12 3.2a1.1 1.1 0 0 1 1.1 1.1v.9A5.9 5.9 0 0 1 17.9 11v3.6l1.9 2.1v1.2H4.2v-1.2l1.9-2.1V11a5.9 5.9 0 0 1 4.8-5.8v-.9A1.1 1.1 0 0 1 12 3.2zM9.7 19.2h4.6a2.3 2.3 0 0 1-4.6 0z"/>`],
  ['Chriesi', `<path class="stem" d="M8.5 13.5C9.5 9 12.5 5.5 17 4M15.5 13.5c-.6-4 0-7 1.5-9.5"/><path class="leaf" d="M17 4c1.6-1.6 3.8-1.4 4.4-.6-.9 1.3-2.8 1.6-4.4.6z"/><circle cx="8" cy="16.5" r="4"/><circle cx="16" cy="16.5" r="4"/>`],
  ['Ziel', `<path class="stem" d="M6.5 21V3.5"/><path d="M7 4h11l-2.6 4L18 12H7z"/>`],
  ['Konfi', `<rect x="6.5" y="3.5" width="11" height="4" rx="1.2"/><rect class="glass" x="5" y="8.5" width="14" height="12.5" rx="3.2"/><rect class="label" x="8" y="12.5" width="8" height="4.5" rx="1"/>`],
];
const svg = (inner: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;

const el = (tag: string, cls: string, text = ''): HTMLElement => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class JourneyUI {
  private readonly root = el('div', 'journey-ui');
  private readonly card = el('div', 'journey-hint');
  private readonly gesture = el('div', 'journey-gesture');
  private readonly hand = el('span', 'journey-hand', '👆');
  private readonly text = el('p', 'journey-text');
  private readonly badge = el('span', 'journey-badge');
  private readonly help = el('button', 'journey-help', 'Weiter') as HTMLButtonElement;
  private readonly move = el('button', 'journey-move') as HTMLButtonElement;
  private readonly moveLabel = el('span', 'journey-move-label');
  private onMove: (() => void) | null = null;
  private readonly toast = el('div', 'journey-toast');
  private onHelp: (() => void) | null = null;
  private toastTimer = 0;
  private readonly trailEl = el('ol', 'journey-trail');
  private trailStage = -1;

  constructor(parent: HTMLElement) {
    this.hand.setAttribute('aria-hidden', 'true');
    this.text.setAttribute('aria-live', 'polite');
    this.gesture.append(this.hand);
    const words = el('div', 'journey-words');
    words.append(this.badge, this.text);
    this.card.append(this.gesture, words);
    this.help.type = 'button';
    this.help.hidden = true;
    this.help.addEventListener('click', () => this.onHelp?.());
    this.move.type = 'button';
    this.move.hidden = true;
    const art = document.createElement('span');
    art.className = 'journey-move-art';
    art.setAttribute('aria-hidden', 'true');
    this.move.append(art, this.moveLabel);
    // pointerdown, not click: the move happens the moment the finger lands
    this.move.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.pressMove();
    });
    this.move.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail === 0) this.pressMove(); // keyboard (Enter / Space on the focused button)
    });
    window.addEventListener('keydown', this.moveKey);
    this.trailEl.setAttribute('aria-label', 'Dein Weg');
    TRAIL.forEach(([name, art], i) => {
      if (i > 0) {
        const line = el('li', 'journey-trail-line');
        line.setAttribute('aria-hidden', 'true');
        this.trailEl.append(line);
      }
      const stop = el('li', 'journey-trail-stop');
      stop.innerHTML = svg(art);
      stop.setAttribute('aria-label', name);
      this.trailEl.append(stop);
    });
    this.trailEl.hidden = true;
    this.root.append(this.trailEl, this.card, this.move, this.help, this.toast);
    parent.appendChild(this.root);
  }

  /**
   * Shows the button for a move; resolves when the child presses it (or `complete` is called by
   * help or the review pilot). Space, Enter and the arrow keys press it too.
   */
  moveButton(kind: MoveKind, label: string): { done: Promise<void>; complete(): void } {
    const art = this.move.querySelector('.journey-move-art')!;
    art.innerHTML = `<svg viewBox="0 0 64 64"><line class="ground" x1="2" y1="52.5" x2="62" y2="52.5"/>${MOVE_ART[kind]}<g transform="translate(32 52) scale(1.3)">${FIGURE}</g></svg>`;
    this.move.dataset.kind = kind;
    this.moveLabel.textContent = label;
    this.move.setAttribute('aria-label', label);
    this.move.classList.remove('is-pressed');
    this.move.hidden = false;
    let finish = () => {};
    const done = new Promise<void>((resolve) => (finish = resolve));
    this.onMove = () => {
      this.onMove = null;
      this.move.classList.add('is-pressed');
      window.setTimeout(() => {
        if (!this.onMove) this.move.hidden = true;
      }, 180);
      finish();
    };
    return { done, complete: () => this.onMove?.() };
  }

  hideMove(): void {
    this.onMove = null;
    this.move.hidden = true;
  }

  private pressMove(): void {
    this.onMove?.();
  }

  private readonly moveKey = (e: KeyboardEvent) => {
    if (!this.onMove) return;
    if ([' ', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      this.pressMove();
    }
  };

  /**
   * The trail at the top: `stage` is the stop the child is heading for or busy at (0 bell,
   * 1 cherry tree, 2 finish, 3 kitchen; 4 = all done). Stops before it get a tick.
   */
  trail(stage: number): void {
    this.trailEl.hidden = false;
    if (stage === this.trailStage) return;
    this.trailStage = stage;
    this.trailEl.querySelectorAll('.journey-trail-stop').forEach((s, i) => {
      s.classList.toggle('is-done', i < stage);
      s.classList.toggle('is-now', i === stage);
      if (i === stage) s.setAttribute('aria-current', 'step');
      else s.removeAttribute('aria-current');
    });
    this.trailEl.querySelectorAll<HTMLElement>('.journey-trail-line').forEach((l, i) => {
      if (i + 1 !== stage) l.style.setProperty('--fill', i + 1 < stage ? '1' : '0');
    });
  }

  /** How far along the way into the current stop the walker is, 0..1: fills the line before it. */
  trailWalk(p: number): void {
    const line = this.trailEl.querySelectorAll<HTMLElement>('.journey-trail-line')[this.trailStage - 1];
    line?.style.setProperty('--fill', Math.min(1, Math.max(0, p)).toFixed(3));
  }

  /**
   * A big glowing spot over a thing in the scene that the child should tap: it pulses, a hand
   * bounces above it, and the spot itself is the button (far bigger than the thing on a small
   * map). `place` moves it to the thing's place on the screen every frame.
   */
  spot(label: string, onTap: () => void): { place(x: number, y: number): void; remove(): void } {
    const b = el('button', 'journey-spot') as HTMLButtonElement;
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.innerHTML = '<span class="journey-spot-glow"></span><span class="journey-spot-glow is-late"></span><span class="journey-spot-hand" aria-hidden="true">👆</span>';
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onTap();
    });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.detail === 0) onTap();
    });
    this.root.append(b);
    return {
      place: (x, y) => {
        b.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      },
      remove: () => b.remove(),
    };
  }

  /** `teach`: the first time a move is shown, a «Neu» badge names it and the card stands out. */
  hint(kind: HintKind, text: string, teach?: string): void {
    this.gesture.dataset.kind = kind;
    this.text.textContent = text;
    this.badge.textContent = teach ?? '';
    this.badge.hidden = !teach;
    this.card.classList.toggle('is-teach', !!teach);
    this.progress(0);
    this.card.classList.add('is-visible');
  }

  hideHint(): void {
    this.card.classList.remove('is-visible');
  }

  progress(p: number): void {
    this.gesture.style.setProperty('--p', String(p));
  }

  /** A gesture that was not the one asked for: a soft wiggle, never a red cross. */
  nudge(): void {
    this.card.classList.remove('is-nudge');
    void this.card.offsetWidth;
    this.card.classList.add('is-nudge');
  }

  showHelp(fn: () => void): void {
    this.onHelp = fn;
    this.help.hidden = false;
  }

  hideHelp(): void {
    this.onHelp = null;
    this.help.hidden = true;
  }

  praise(text: string): void {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('is-visible'), 1100);
  }

  /** Start card: the child taps the boy or the girl who walks the journey (the tap starts it). */
  choose(): Promise<'boy' | 'girl'> {
    return new Promise((resolve) => {
      const box = el('div', 'journey-card');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Chriesi-Reise');
      box.append(
        el('h2', 'journey-card-title', 'Chriesi-Reise'),
        el('p', 'journey-card-body', 'Geh den Weg, pflück Kirschen und koch Konfi in der Chriesi-Chuchi. Wer läuft mit? Tippe auf ein Kind!'),
      );
      const row = el('div', 'journey-pick');
      for (const [who, label] of [['boy', 'Junge'], ['girl', 'Mädchen']] as const) {
        const b = el('button', 'journey-pick-btn') as HTMLButtonElement;
        b.type = 'button';
        b.setAttribute('aria-label', label);
        const img = document.createElement('img');
        img.src = `${import.meta.env.BASE_URL}assets/ui/pick-${who}.webp`;
        img.alt = '';
        img.width = img.height = 384;
        b.append(img);
        b.addEventListener('click', () => {
          box.remove();
          resolve(who);
        });
        row.append(b);
      }
      box.append(row);
      this.root.append(box);
      (row.querySelector('button') as HTMLButtonElement).focus();
    });
  }

  /** The walk is over: «Bravo!» before the kitchen opens (the tap moves on). */
  async raceWon(): Promise<void> {
    await this.card2('Bravo!', 'Du bist am Ziel! Alle jubeln dir zu.', [['In die Chriesi-Chuchi', 'go']]);
  }

  finale(): Promise<'again' | 'story'> {
    this.trail(4);
    const jars = el('div', 'journey-jars');
    jars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) {
      const j = el('span', 'journey-jar');
      j.style.animationDelay = `${0.25 + i * 0.18}s`;
      j.innerHTML = svg(TRAIL[3][1]);
      jars.append(j);
    }
    return this.card2(
      'Geschafft!',
      'Drei Gläser Chriesi-Konfi. Toll gemacht!',
      [
        ['Nochmal', 'again'],
        ['Zur Geschichte', 'story'],
      ],
      jars,
    );
  }

  dispose(): void {
    clearTimeout(this.toastTimer);
    window.removeEventListener('keydown', this.moveKey);
    this.root.remove();
  }

  private card2<T extends string>(title: string, body: string, buttons: Array<[string, T]>, art?: HTMLElement): Promise<T> {
    return new Promise((resolve) => {
      const box = el('div', 'journey-card');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', title);
      if (art) box.append(art);
      box.append(el('h2', 'journey-card-title', title), el('p', 'journey-card-body', body));
      buttons.forEach(([label, value], i) => {
        const b = el('button', i === 0 ? 'journey-btn' : 'journey-btn is-quiet', label) as HTMLButtonElement;
        b.type = 'button';
        b.addEventListener('click', () => {
          box.remove();
          resolve(value);
        });
        box.append(b);
      });
      this.root.append(box);
      (box.querySelector('button') as HTMLButtonElement).focus();
    });
  }
}
