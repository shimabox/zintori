// The Title demo's DEMO tag (src/main.ts): whether it shows, and at what
// opacity. DOM-free, like src/titleDemoFade.ts, so the rule is unit tested
// (src/titleDemoLabel.test.ts).
//
// The tag shows for as long as a demo may still play on the Title screen, so
// it is up before the demo board is: from the Title screen's first frame,
// while the ranking board's answer and the replay are still on their way. It
// has a fade of its own, not tied to the demo board's: up from 0 over the fade's
// ticks, and, once the demo turns out not to play, back down at the same rate
// and then hidden (at once, on the frame, when it still stands at 0; shown
// again before it is down, it rises from where it stands, never jumping back
// to 0). Leaving the Title screen, or the demo no longer being
// allowed, hides it at once (the latter once the demo board is down: the tag
// always shows with the demo board); it comes back from 0. Counted in game
// ticks.
import type { TitleDemoState } from './titleDemo';

/** What the tag does on a tick: fade in (or stay), fade out and hide, or hide at once. */
export type TitleDemoLabelTarget = 'show' | 'fade-out' | 'hide';

export interface TitleDemoLabelSituation {
  /** The live run is on its Title screen and no ranking replay is being viewed. */
  onTitle: boolean;
  /** False with reduced motion or on a `?seed=` page: no demo at all. */
  allowed: boolean;
  /** The Title demo's state (src/titleDemo.ts). */
  state: TitleDemoState;
  /** The page-load ranking request has answered (or failed). */
  candidatesSettled: boolean;
  /** The demo's candidates as they stand (RankingUI.getDemoCandidateIds()). */
  candidateCount: number;
  /** The demo board is on screen. */
  demoShown: boolean;
}

/**
 * The tag's target on a tick: shown while a demo may still play (the demo
 * not off, and the board not settled with no candidate), always while the
 * demo board is up; faded out once the demo will not play; hidden at once
 * off the Title screen or without permission. The demo board being up wins
 * over the permission: if reduced motion turns on mid-demo, the board stays
 * until the demo's next tick takes it down, and the tag stays with it.
 */
export function titleDemoLabelTarget(s: TitleDemoLabelSituation): TitleDemoLabelTarget {
  if (!s.onTitle) return 'hide';
  if (s.demoShown) return 'show';
  if (!s.allowed) return 'hide';
  if (s.state === 'off' || (s.candidatesSettled && s.candidateCount === 0)) return 'fade-out';
  return 'show';
}

/** The tag's opacity, moved once per game tick toward its target; main.ts calls tick() once per game tick and frame() once per frame. */
export class TitleDemoLabelFade {
  // Ticks of fade-in reached, 0..fadeTicks; the opacity is in proportion.
  private steps = 0;
  private shown = false;

  constructor(
    private readonly maxOpacity: number,
    private readonly fadeTicks: number
  ) {}

  /** One game tick toward `target`. */
  tick(target: TitleDemoLabelTarget): void {
    if (target === 'hide') {
      this.shown = false;
      this.steps = 0;
      return;
    }
    if (target === 'show') {
      if (!this.shown) {
        // From 0 on the tick it shows.
        this.shown = true;
        this.steps = 0;
      } else if (this.steps < this.fadeTicks) {
        this.steps++;
      }
      return;
    }
    // Fade out, from wherever it stands, and hide at 0.
    if (!this.shown) return;
    this.steps = Math.max(0, this.steps - 1);
    if (this.steps === 0 || !(this.fadeTicks > 0)) {
      this.shown = false;
      this.steps = 0;
    }
  }

  /**
   * A frame is about to be drawn, with the tag's target as it stands: a tag
   * that should show and does not yet shows now, from 0, and one that should
   * hide hides now, without waiting for the next tick. So does one that
   * should fade out and already stands at 0 (shown on a frame or tick with no
   * tick of fade since, as when the ranking board answers with no candidate
   * before the Title screen's first tick): it has nothing left to fade. The
   * fade itself moves only on ticks.
   */
  frame(target: TitleDemoLabelTarget): void {
    if (target === 'hide') {
      this.shown = false;
      this.steps = 0;
    } else if (target === 'show' && !this.shown) {
      this.shown = true;
      this.steps = 0;
    } else if (target === 'fade-out' && this.shown && (this.steps === 0 || !(this.fadeTicks > 0))) {
      this.shown = false;
      this.steps = 0;
    }
  }

  isShown(): boolean {
    return this.shown;
  }

  /** The opacity to show it at (0 while hidden), never below 0 or above the full opacity. */
  opacity(): number {
    if (!this.shown) return 0;
    if (!(this.fadeTicks > 0) || this.steps >= this.fadeTicks) return this.maxOpacity;
    return Math.min(this.maxOpacity, Math.max(0, (this.maxOpacity * this.steps) / this.fadeTicks));
  }
}
