// Shared steps for the specs of the versus match (src/versus/), on the faked
// page clock (./fakeClock.ts). The match is read through window.__versus__.
import { expect, type Page } from '@playwright/test';
import { advanceUntil } from './fakeClock';
import { LEAVE_CONFIRM_GUARD_MS } from '../../../src/config';
import type { VersusStartOptions, VersusState } from '../../../src/versus';

export const APP_URL = 'http://localhost:4173/';
const CLOCK_START = new Date('2026-01-01T00:00:00Z');

/** Every request to `/api/`, answered here with an empty board. */
export async function mockApi(page: Page): Promise<string[]> {
  const requests: string[] = [];
  await page.route('**/api/**', (route) => {
    requests.push(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ seasonId: 1, rulesetVersion: 2, entries: [], displayEntries: [] }),
    });
  });
  return requests;
}

/** Opens the page on the faked clock, up to the Title screen with its menu. */
export async function openTitle(page: Page, query = '', url = APP_URL): Promise<void> {
  await page.clock.install({ time: CLOCK_START });
  await page.goto(`${url}${query}`);
  await page.clock.pauseAt(new Date(CLOCK_START.getTime() + 60_000));
  await page.clock.runFor(100);
  await expect(page.locator('#versus-button')).toBeVisible();
}

/** The match on screen, or null for none. */
export const versusState = (page: Page): Promise<VersusState | null> => page.evaluate(() => window.__versus__!.getState());

export const startVersus = (page: Page, options: VersusStartOptions): Promise<void> =>
  page.evaluate((o) => window.__versus__!.start(o), options);

/** Runs the clock until the match is in `phase`; a budget of game time. */
export async function untilPhase(page: Page, phase: VersusState['phase'], maxMs = 70_000, stepMs = 500): Promise<void> {
  await advanceUntil(page, async () => (await versusState(page))?.phase === phase, maxMs, stepMs);
}

/** VS CPU, a strength, START, and past the ticks in which no direction counts yet. */
export async function startFromTitle(page: Page, level: 'easy' | 'normal' | 'hard' = 'normal'): Promise<void> {
  await page.locator('#versus-button').click();
  await page.locator(`#versus-level-${level}`).click();
  await page.locator('#versus-start').click();
  await page.clock.runFor(500);
  expect(await versusState(page)).toMatchObject({ phase: 'ready', level });
}

/**
 * TITLE while paused, on the pause screen or outside it, whichever there is,
 * then the answer that goes back, once it takes presses. `press` presses the
 * button a selector names (a click unless given).
 */
export async function leaveFromPause(page: Page, press = (selector: string): Promise<void> => page.locator(selector).click()): Promise<void> {
  await expect(page.locator('#pause-title')).toBeVisible();
  await press((await page.locator('#pause-title-button').isVisible()) ? '#pause-title-button' : '#title-button');
  await page.clock.runFor(LEAVE_CONFIRM_GUARD_MS + 50);
  await press('#leave-title-button');
}

/** The single-player run's status, behind a match too. */
export const runStatus = (page: Page): Promise<string> =>
  page.evaluate(() => (window as unknown as { __game__: { session: { getStatus: () => string } } }).__game__.session.getStatus());
