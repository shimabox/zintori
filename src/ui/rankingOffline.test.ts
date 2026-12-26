import { afterEach, describe, expect, it, vi } from 'vitest';
import { PORTAL_BUILD } from '../portalBuild';
import { hudGoalText } from '../hudGoal';
import { titleDemoLabelTarget } from '../titleDemoLabel';
import type { RunSubmissionSnapshot } from './ranking';
import { initOfflineRankingUI } from './rankingOffline';

const RUN: RunSubmissionSnapshot = {
  runId: 1,
  seed: 1,
  rle: new Uint8Array([1, 2, 3]),
  score: 99_999,
  stage: 5,
  runMode: 'normal',
  tainted: false,
  difficulty: 'normal',
  claims: 3,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PORTAL_BUILD', () => {
  it('is off outside the portal build', () => {
    expect(PORTAL_BUILD).toBe(false);
  });
});

describe('initOfflineRankingUI', () => {
  it('has no title button', () => {
    expect(initOfflineRankingUI().getTitleButton()).toBeNull();
  });

  it('asks the network for nothing, on page load or at GAME OVER', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const ui = initOfflineRankingUI();
    ui.loadRankInThreshold();
    ui.syncAvailability();
    ui.offerSubmission(RUN);
    ui.syncSubmissionOffer();
    ui.syncReplayStatus();
    ui.hideAll();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never holds a retry, even for a run that could be ranked elsewhere', () => {
    const ui = initOfflineRankingUI();
    ui.offerSubmission(RUN);
    ui.syncSubmissionOffer();
    expect(ui.isSubmissionBlockingRetry()).toBe(false);
    expect(ui.isSubmissionCheckPending()).toBe(false);
    expect(ui.isSubmissionOfferWaiting()).toBe(false);
  });

  it('leaves the board unknown: past the best, the HUD reads NEW BEST!', () => {
    const rankInThreshold = initOfflineRankingUI().getRankInThreshold();
    expect(rankInThreshold).toBeNull();
    expect(hudGoalText({ mode: 'chase', score: 200, hiScore: 200, bestAtStart: 100, rankInThreshold })).toBe('NEW BEST!');
  });

  it('has settled on no demo candidate from the start, so the DEMO tag never shows', () => {
    const ui = initOfflineRankingUI();
    expect(ui.getDemoCandidateIds()).toEqual([]);
    expect(ui.areDemoCandidatesSettled()).toBe(true);
    expect(
      titleDemoLabelTarget({
        onTitle: true,
        allowed: true,
        state: 'waiting',
        candidatesSettled: ui.areDemoCandidatesSettled(),
        candidateCount: ui.getDemoCandidateIds().length,
        demoShown: false,
      })
    ).not.toBe('show');
  });
});
