// The portal build (`npm run build:portal`, docs/portal-build.md): the game
// packed for game portals, which serve it from their own servers. The ranking,
// the replays and the X share need the main site's server, so that build
// leaves them out.
//
// A build-time constant, false in every other build: a branch on it is dropped
// from the bundle that does not take it.
export const PORTAL_BUILD = import.meta.env.MODE === 'portal';
