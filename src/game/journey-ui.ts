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
    this.root.append(this.card, this.move, this.help, this.toast);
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
    return this.card2('Geschafft!', 'Drei Gläser Chriesi-Konfi. Toll gemacht!', [
      ['Nochmal', 'again'],
      ['Zur Geschichte', 'story'],
    ]);
  }

  dispose(): void {
    clearTimeout(this.toastTimer);
    window.removeEventListener('keydown', this.moveKey);
    this.root.remove();
  }

  private card2<T extends string>(title: string, body: string, buttons: Array<[string, T]>): Promise<T> {
    return new Promise((resolve) => {
      const box = el('div', 'journey-card');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', title);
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
