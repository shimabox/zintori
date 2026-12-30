// The HUD of a versus match: one line — `YOU 30%  CPU 34%  TIME 0:42.4` — in
// the game's own HUD line, and the bar above the field, filled from the left
// by the person and from the right by the CPU, with a white mark at the half
// that wins.
import {
  HUD_GAUGE_GOAL_COLOR,
  HUD_GAUGE_HEIGHT_PX,
  HUD_GAUGE_TRACK_COLOR,
  HUD_TIME_WARNING_COLOR,
} from '../../config';
import { formatTicks } from '../../formatTicks';
import { t } from '../../i18n';
import { MATCH_TICKS } from '../core/rules';
import { PLAYER_COLORS, PLAYER_LIGHT_COLORS } from '../view/theme';

/** The time turns to the warning color from here (10 seconds). */
const TIME_WARNING_TICKS = 600;
/** The bar's distance from the field, as single play's occupancy bar's. */
const GAUGE_GAP_PX = 1;
/** The bar glows from this percent, close to the half that wins. */
const NEAR_GOAL_PERCENT = 40;

export interface VersusHudView {
  you: number;
  cpu: number;
  remainingTicks: number;
  /** The clock is running (its last seconds are marked). */
  playing: boolean;
}

/** The line's three parts. */
export function versusHudTexts(view: VersusHudView): { you: string; cpu: string; time: string } {
  const percent = (value: number): string => `${String(value).padStart(2)}%`;
  return {
    you: `${t('versus.you')} ${percent(view.you)}`,
    cpu: `  ${t('versus.cpu')} ${percent(view.cpu)}  `,
    time: t('hud.time', formatTicks(view.remainingTicks)),
  };
}

export class VersusHud {
  private readonly line = document.createElement('span');
  private readonly you = document.createElement('b');
  private readonly cpu = document.createElement('b');
  private readonly time = document.createElement('b');
  private readonly gauge = document.createElement('div');
  private readonly youBar: HTMLDivElement;
  private readonly cpuBar: HTMLDivElement;
  private lastKey = '';

  /** The bar is mounted in `wrap` (the field's own box) and stays hidden until show(). */
  constructor(wrap: HTMLElement) {
    this.line.id = 'versus-hud';
    // The gaps between the parts are runs of spaces.
    this.line.style.whiteSpace = 'pre';
    this.you.style.color = PLAYER_LIGHT_COLORS[1];
    this.you.style.textShadow = `0 0 8px ${PLAYER_COLORS[1]}`;
    this.cpu.style.color = PLAYER_LIGHT_COLORS[2];
    this.cpu.style.textShadow = `0 0 8px ${PLAYER_COLORS[2]}`;
    this.line.append(this.you, this.cpu, this.time);

    const gauge = this.gauge;
    gauge.id = 'versus-gauge';
    gauge.style.position = 'absolute';
    gauge.style.left = '0';
    gauge.style.right = '0';
    gauge.style.bottom = `calc(100% + ${GAUGE_GAP_PX}px)`;
    gauge.style.height = `${HUD_GAUGE_HEIGHT_PX}px`;
    gauge.style.background = HUD_GAUGE_TRACK_COLOR;
    gauge.style.pointerEvents = 'none';
    gauge.style.userSelect = 'none';
    gauge.style.display = 'none';
    this.youBar = buildBar('versus-gauge-you', 'left', PLAYER_COLORS[1]);
    this.cpuBar = buildBar('versus-gauge-cpu', 'right', PLAYER_COLORS[2]);
    const goal = document.createElement('div');
    goal.id = 'versus-gauge-goal';
    goal.style.position = 'absolute';
    goal.style.top = '-3px';
    goal.style.bottom = '-3px';
    goal.style.width = '2px';
    goal.style.left = 'calc(50% - 1px)';
    goal.style.background = HUD_GAUGE_GOAL_COLOR;
    gauge.append(this.youBar, this.cpuBar, goal);
    wrap.appendChild(gauge);
  }

  /** Takes over `line`, the HUD's first line, and shows the bar, reading as at the start of a match. */
  show(line: HTMLElement): void {
    line.textContent = '';
    line.appendChild(this.line);
    this.gauge.style.display = 'block';
    this.render({ you: 0, cpu: 0, remainingTicks: MATCH_TICKS, playing: false }, true);
  }

  /** The line's own width (CSS px), however little of it shows. It stays the same through a match. */
  getWidth(): number {
    return this.line.getBoundingClientRect().width;
  }

  hide(): void {
    this.line.remove();
    this.gauge.style.display = 'none';
  }

  /** Writes only what changed since the last call. */
  render(view: VersusHudView, reducedMotion: boolean): void {
    const texts = versusHudTexts(view);
    const hot = view.playing && view.remainingTicks <= TIME_WARNING_TICKS;
    const key = `${texts.you}|${texts.cpu}|${texts.time}|${hot}|${reducedMotion}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.you.textContent = texts.you;
    this.cpu.textContent = texts.cpu;
    this.time.textContent = texts.time;
    this.time.style.color = hot ? HUD_TIME_WARNING_COLOR : '';
    this.time.style.textShadow = hot ? `0 0 8px ${HUD_TIME_WARNING_COLOR}` : '';
    fillBar(this.youBar, view.you, PLAYER_COLORS[1], reducedMotion);
    fillBar(this.cpuBar, view.cpu, PLAYER_COLORS[2], reducedMotion);
  }
}

function buildBar(id: string, side: 'left' | 'right', color: string): HTMLDivElement {
  const bar = document.createElement('div');
  bar.id = id;
  bar.style.position = 'absolute';
  bar.style[side] = '0';
  bar.style.top = '0';
  bar.style.bottom = '0';
  bar.style.width = '0%';
  bar.style.background = color;
  return bar;
}

function fillBar(bar: HTMLDivElement, percent: number, color: string, reducedMotion: boolean): void {
  const near = percent >= NEAR_GOAL_PERCENT;
  bar.style.transition = reducedMotion ? 'none' : 'width 0.25s';
  bar.style.width = `${percent}%`;
  bar.style.boxShadow = near ? `0 0 8px 1px ${color}` : 'none';
  bar.dataset.near = String(near);
}
