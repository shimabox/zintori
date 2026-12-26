import { defineConfig } from 'vite';

// The build for game portals (`npm run build:portal`, docs/portal-build.md):
// relative references, so it runs from any directory, and the 'portal' mode,
// which turns off what needs the main site's server (src/portalBuild.ts).
export default defineConfig({
  base: './',
  mode: 'portal',
  build: {
    outDir: 'dist-portal',
  },
});
