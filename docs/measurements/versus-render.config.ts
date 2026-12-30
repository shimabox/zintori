// Runs measure-versus-render.ts alone, on the servers of the E2E suite
// (playwright.config.ts). See that file for how to run it.
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import base from '../../playwright.config';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const servers = Array.isArray(base.webServer) ? base.webServer : base.webServer ? [base.webServer] : [];

export default {
  ...base,
  testDir: HERE,
  testMatch: 'measure-versus-render.ts',
  timeout: 150_000,
  use: { ...base.use, trace: 'off' },
  webServer: servers.map((server) => ({ ...server, cwd: path.join(HERE, '..', '..') })),
};
