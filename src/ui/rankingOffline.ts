// The ranking for a build without the ranking server (src/portalBuild.ts): a
// RankingUI that shows nothing, asks for nothing and never holds a retry. The
// board's entry score stays unknown, so the HUD's goal slot aims at the high
// score only, and the Title demo has no candidate from the start, so its DEMO
// tag never shows.
import type { RankingUI } from './ranking';

const NO_CANDIDATES: readonly string[] = [];

export function initOfflineRankingUI(): RankingUI {
  return {
    mountTitleButton: () => {},
    syncAvailability: () => {},
    syncReplayStatus: () => {},
    offerSubmission: () => {},
    hideAll: () => {},
    hideList: () => {},
    getTitleButton: () => null,
    setSubmitPanelCompact: () => {},
    loadRankInThreshold: () => {},
    getRankInThreshold: () => null,
    getDemoCandidateIds: () => NO_CANDIDATES,
    areDemoCandidatesSettled: () => true,
    isSubmissionBlockingRetry: () => false,
    isSubmissionCheckPending: () => false,
    isSubmissionOfferWaiting: () => false,
    syncSubmissionOffer: () => {},
  };
}
