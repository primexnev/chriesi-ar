/**
 * The journey's screen layer, kept small on purpose: one hint card at the bottom that shows
 * the gesture with a moving hand and says it in words, a progress ring for hold / rub /
 * circle, praise in the middle, and one big «Weiter» button when a child needs help.
 * The moves on the way (jump, duck, step aside) show in one big round badge: the child's own
 * walker inside it does the move, an arrow says which way to stroke. With «Hindernisse antippen»
 * the badge is a button and a tap anywhere does the move.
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
/** Pictures of the child's own walker doing each move (set once the walker is chosen). */
export type MovePortraits = Partial<Record<MoveKind, string>>;
const ARROW: Record<string, string> = { up: '↑', down: '↓', left: '←', right: '→', both: '↔' };
const FIGURE = `<g class="fig"><circle class="head" cx="0" cy="-20" r="5.5"/><rect class="body" x="-4.5" y="-14.5" width="9" height="11" rx="4"/><path class="legs" d="M-2.5 -4 L-4 0 M2.5 -4 L4 0"/></g>`;

/** A jar of Konfi for the finish card. 24 × 24. */
const JAR = `<rect x="6.5" y="3.5" width="11" height="4" rx="1.2"/><rect class="glass" x="5" y="8.5" width="14" height="12.5" rx="3.2"/><rect class="label" x="8" y="12.5" width="8" height="4.5" rx="1"/>`;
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
  private readonly arrow = el('span', 'journey-move-arrow');
  private onMove: (() => void) | null = null;
  /** The chosen walker in each move, drawn in the badge instead of the little stick figure. */
  portraits: MovePortraits = {};
  private readonly toast = el('div', 'journey-toast');
  private readonly count = el('div', 'journey-count');
  private readonly lapChip = el('div', 'journey-lap');
  private readonly view = el('button', 'journey-view') as HTMLButtonElement;
  private onView: (() => void) | null = null;
  private onHelp: (() => void) | null = null;
  /** Set while the hint card is itself the button («Nur tippen»). */
  private hintPress: (() => void) | null = null;
  private toastTimer = 0;

  constructor(parent: HTMLElement) {
    this.hand.setAttribute('aria-hidden', 'true');
    this.text.setAttribute('aria-live', 'polite');
    this.toast.setAttribute('aria-live', 'polite');
    this.gesture.append(this.hand);
    const words = el('div', 'journey-words');
    words.append(this.badge, this.text);
    this.card.append(this.gesture, words);
    // «Nur tippen»: the card is the button (pointerdown: it answers the moment the finger lands)
    this.card.addEventListener('pointerdown', (e) => {
      if (!this.hintPress) return;
      e.preventDefault();
      e.stopPropagation();
      this.pressHint();
    });
    this.card.addEventListener('keydown', (e) => {
      if (this.hintPress && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        this.pressHint();
      }
    });
    this.help.type = 'button';
    this.help.hidden = true;
    this.help.addEventListener('click', () => this.onHelp?.());
    this.move.type = 'button';
    this.move.hidden = true;
    const art = document.createElement('span');
    art.className = 'journey-move-art';
    art.setAttribute('aria-hidden', 'true');
    const beat = el('span', 'journey-move-beat');
    beat.setAttribute('aria-hidden', 'true');
    this.arrow.setAttribute('aria-hidden', 'true');
    this.move.append(beat, art, this.arrow, this.moveLabel);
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
    this.count.setAttribute('aria-live', 'assertive');
    this.count.hidden = true;
    this.lapChip.hidden = true;
    this.lapChip.setAttribute('aria-live', 'polite');
    this.view.type = 'button';
    this.view.hidden = true;
    this.view.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.view.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onView?.();
    });
    this.root.append(this.card, this.move, this.help, this.toast, this.count, this.view, this.lapChip);
    parent.appendChild(this.root);
  }

  /**
   * Shows the button for a move; resolves when the child presses it (or `complete` is called by
   * help or the review pilot). Space, Enter and the arrow keys press it too.
   */
  moveButton(kind: MoveKind, label: string, opts: { press?: boolean; arrow?: keyof typeof ARROW; flip?: boolean } = {}): { done: Promise<void>; complete(): void } {
    const art = this.move.querySelector('.journey-move-art')!;
    const pic = this.portraits[kind];
    const fig = pic
      ? `<g class="fig"><image href="${pic}" x="-24" y="-50" width="48" height="51"${opts.flip ? ' transform="scale(-1 1)"' : ''}/></g>`
      : FIGURE;
    art.innerHTML = `<svg viewBox="0 0 64 64"><line class="ground" x1="2" y1="52.5" x2="62" y2="52.5"/>${MOVE_ART[kind]}<g transform="translate(32 52) scale(${pic ? 1 : 1.3})">${fig}</g></svg>`;
    this.move.classList.toggle('is-flip', !!opts.flip);
    this.move.classList.toggle('has-pic', !!pic);
    // a badge to stroke towards (it lets the stroke through), or a button to press
    const press = opts.press ?? true;
    this.move.classList.toggle('is-guide', !press);
    this.move.tabIndex = press ? 0 : -1;
    this.arrow.textContent = opts.arrow ? ARROW[opts.arrow] : '';
    this.arrow.hidden = !opts.arrow;
    const [nx, ny] = ({ up: [0, -7], down: [0, 7], left: [-7, 0], right: [7, 0] } as Record<string, number[]>)[opts.arrow ?? ''] ?? [0, 0];
    this.arrow.style.setProperty('--nx', `${nx}px`);
    this.arrow.style.setProperty('--ny', `${ny}px`);
    this.move.dataset.kind = kind;
    this.moveLabel.textContent = label;
    this.move.setAttribute('aria-label', label);
    this.move.classList.remove('is-pressed', 'is-perfect');
    this.beat(0, false, false);
    this.move.hidden = false;
    // the button is the gesture: the card above it then only says it in words, no hand
    this.root.classList.add('has-move');
    let finish = () => {};
    const done = new Promise<void>((resolve) => (finish = resolve));
    this.onMove = () => {
      this.onMove = null;
      this.move.classList.add('is-pressed');
      window.setTimeout(() => {
        if (!this.onMove) {
          this.move.hidden = true;
          this.root.classList.remove('has-move');
        }
      }, 180);
      finish();
    };
    return { done, complete: () => this.onMove?.() };
  }

  /**
   * The moment to press: a ring closes round the button (`k` 0 … 1) and the button lights up while
   * it is `now`; afterwards (`late`) it only breathes and waits. The easy mode's card lights up too.
   */
  beat(k: number, now: boolean, late: boolean): void {
    this.move.style.setProperty('--beat', (1 + (1 - k) * 1.15).toFixed(3));
    this.move.classList.toggle('is-now', now);
    this.move.classList.toggle('is-waiting', late);
    this.card.classList.toggle('is-now', now && !!this.hintPress);
  }

  /** The move was pressed, the ring is done; `perfect`: right on the beat. */
  beatDone(perfect: boolean): void {
    this.move.classList.toggle('is-perfect', perfect);
    this.move.classList.remove('is-waiting');
    this.card.classList.remove('is-now');
  }

  hideMove(): void {
    this.onMove = null;
    this.move.hidden = true;
    this.root.classList.remove('has-move');
  }

  private pressMove(): void {
    if (this.move.classList.contains('is-guide')) return;
    this.onMove?.();
  }

  private readonly moveKey = (e: KeyboardEvent) => {
    if (!this.onMove || this.move.classList.contains('is-guide') || document.querySelector('dialog[open]')) return;
    if ([' ', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      this.pressMove();
    }
  };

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

  /** The lap of the race at the top right («Übungsrunde», «Runde 2 / 3»); `null` hides it. */
  lap(text: string | null): void {
    this.lapChip.hidden = text === null;
    if (text !== null) this.lapChip.textContent = text;
  }

  /** The start of the race: one big number in the middle of the screen (`null` hides it). */
  countdown(text: string | null): void {
    this.count.hidden = text === null;
    if (text === null) return;
    this.count.textContent = text;
    this.count.classList.toggle('is-go', !/^\d$/.test(text));
    // the pop starts again for every number
    this.count.classList.remove('is-pop');
    void this.count.offsetWidth;
    this.count.classList.add('is-pop');
  }

  /**
   * The race's view switch at the top left: «Mitlaufen» goes close behind the walker,
   * «Ganzer Weg» back to the whole map. `on`: the close view is on now.
   */
  viewButton(on: boolean | null, onPress?: () => void): void {
    this.view.hidden = on === null;
    if (on === null) {
      this.onView = null;
      return;
    }
    if (onPress) this.onView = onPress;
    const label = on ? 'Ganzer Weg' : 'Mitlaufen';
    this.view.innerHTML = `<span class="journey-view-pic" aria-hidden="true">${on ? '🗺️' : '🎥'}</span><span>${label}</span>`;
    this.view.setAttribute('aria-pressed', String(on));
    this.view.setAttribute('aria-label', 'Mitlaufen');
  }

  /** `teach`: the first time a move is shown, a «Neu» badge names it and the card stands out. */
  hint(kind: HintKind, text: string, teach?: string, onPress?: () => void): void {
    this.hintPress = onPress ?? null;
    this.card.classList.toggle('is-button', !!onPress);
    if (onPress) {
      this.card.setAttribute('role', 'button');
      this.card.tabIndex = 0;
    } else {
      this.card.removeAttribute('role');
      this.card.removeAttribute('tabindex');
    }
    this.gesture.dataset.kind = kind;
    this.text.textContent = text;
    this.badge.textContent = teach ?? '';
    this.badge.hidden = !teach;
    this.card.classList.toggle('is-teach', !!teach);
    this.progress(0);
    this.card.classList.add('is-visible');
    // a new move to learn takes the screen: the line said before it gives way
    if (teach) {
      clearTimeout(this.toastTimer);
      this.toast.classList.remove('is-visible');
    }
    // the move button stands clear above the card, however tall the card's words make it
    this.root.style.setProperty('--hint-h', `${this.card.offsetHeight}px`);
  }

  private pressHint(): void {
    const f = this.hintPress;
    this.hintPress = null;
    this.card.classList.add('is-pressed');
    window.setTimeout(() => this.card.classList.remove('is-pressed'), 160);
    f?.();
  }

  hideHint(): void {
    this.hintPress = null;
    this.card.classList.remove('is-visible', 'is-button');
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

  /** `star`: the golden version, for a move done right on the beat. */
  praise(text: string, ms = 1100, star = false): void {
    clearTimeout(this.toastTimer);
    this.toast.classList.toggle('is-star', star);
    this.toast.textContent = text;
    this.toast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('is-visible'), ms);
  }

  /** Start card: the child taps the boy or the girl who walks the journey (the tap starts it). */
  choose(): Promise<'boy' | 'girl'> {
    return new Promise((resolve) => {
      const box = el('div', 'journey-card');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Chriesi-Reise');
      box.append(
        el('h2', 'journey-card-title', 'Chriesi-Reise'),
        el('p', 'journey-card-body', 'Wer läuft mit? Tippe auf ein Kind!'),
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

  /** Second start card: how the moves are done, swiping (the hand strokes up) or tapping anywhere
   *  (the hand taps). `tap`: the choice made last time, focused first; the settings can change it. */
  chooseMoves(tap: boolean): Promise<'swipe' | 'tap'> {
    return new Promise((resolve) => {
      const box = el('div', 'journey-card');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', 'Wie willst du spielen?');
      box.append(el('h2', 'journey-card-title', 'Wie willst du spielen?'), el('p', 'journey-card-body', 'Such dir eins aus!'));
      const row = el('div', 'journey-modes');
      const tiles: Array<['swipe' | 'tap', string, string]> = [
        ['swipe', 'Wischen', 'Finger in die Richtung ziehen'],
        ['tap', 'Tippen', 'Einfach irgendwo tippen'],
      ];
      for (const [mode, label, text] of tiles) {
        const b = el('button', `journey-mode is-${mode}`) as HTMLButtonElement;
        b.type = 'button';
        b.innerHTML = `<span class="journey-mode-art" aria-hidden="true"><span class="journey-mode-track"></span><span class="journey-mode-hand">👆</span></span><span class="journey-mode-label">${label}</span><span class="journey-mode-text">${text}</span>`;
        b.addEventListener('click', () => {
          box.remove();
          resolve(mode);
        });
        row.append(b);
      }
      box.append(row);
      this.root.append(box);
      (row.querySelector(tap ? '.is-tap' : '.is-swipe') as HTMLButtonElement).focus();
    });
  }

  /** The walk is over: «Bravo!» before the kitchen opens (the tap moves on). */
  async raceWon(): Promise<void> {
    await this.card2('Bravo!', 'Du bist am Ziel!', [['In die Chriesi-Chuchi', 'go']]);
  }

  finale(): Promise<'again' | 'story'> {
    const jars = el('div', 'journey-jars');
    jars.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 3; i++) {
      const j = el('span', 'journey-jar');
      j.style.animationDelay = `${0.25 + i * 0.18}s`;
      j.innerHTML = svg(JAR);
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

  /** The game's own offer when a child is stuck: one big «yes» turns every gesture into a tap. */
  offerEasy(): Promise<'yes' | 'no'> {
    const art = el('div', 'journey-offer-art', '👆');
    art.setAttribute('aria-hidden', 'true');
    return this.card2(
      'Einfacher spielen?',
      'Dann kommt unten ein grosser Knopf. Du tippst nur noch darauf.',
      [
        ['Ja, einfacher', 'yes'],
        ['Nein, danke', 'no'],
      ],
      art,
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
