// Packs the portal build into one zip for the game portals (`npm run
// zip:portal`, after `npm run build:portal`; docs/portal-build.md): checks
// dist-portal/ (./checks.ts), then writes release/zintori-portal-<version>.zip,
// or ...-nolink.zip for a build without the link to the main site. The name
// follows what was built, not the environment, so the two never disagree.
//
// The same dist-portal/ gives the same bytes on the same machine: fixed file
// times, in name order, with no extra fields. Uses the system's `zip` and
// `unzip`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  checkFiles,
  checkIndexHtml,
  checkScript,
  checkZipSize,
  linksToMainSite,
  selectFiles,
  zipName,
  type PackFile,
} from './checks';

const ROOT = process.cwd();
const BUILD_DIR = join(ROOT, 'dist-portal');
const RELEASE_DIR = join(ROOT, 'release');
const FILE_TIME = new Date('2020-01-01T00:00:00Z');

function listFiles(dir: string): PackFile[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(path);
    return [{ path: relative(BUILD_DIR, path).split(sep).join('/'), bytes: statSync(path).size }];
  });
}

/** Runs `command args` in dist-portal/ and returns what it printed; throws when it fails. */
function run(command: string, args: string[], input = ''): string {
  const env: NodeJS.ProcessEnv = { ...process.env, TZ: 'UTC' };
  // Options of the person's own would change the zip.
  delete env.ZIPOPT;
  const result = spawnSync(command, args, { cwd: BUILD_DIR, env, input, encoding: 'utf8' });
  if (result.error) throw new Error(`could not run ${command} (is it installed?): ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}: ${result.stderr || result.stdout}`);
  return result.stdout;
}

function assertNone(problems: string[]): void {
  if (problems.length > 0) throw new Error(`not packed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
}

function main(): void {
  let built: PackFile[];
  try {
    built = listFiles(BUILD_DIR);
  } catch {
    throw new Error('no dist-portal/: run npm run build:portal first');
  }
  const files = selectFiles(built);
  const read = (path: string) => readFileSync(join(BUILD_DIR, path), 'utf8');
  const scripts = files.filter((file) => file.path.endsWith('.js')).map(({ path }) => ({ path, source: read(path) }));

  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const zipPath = join(RELEASE_DIR, zipName(version, linksToMainSite(scripts.map((script) => script.source))));
  // Removed first: `zip` would add to it, and a build that fails the checks
  // must not leave the last one's zip looking like its own.
  mkdirSync(RELEASE_DIR, { recursive: true });
  rmSync(zipPath, { force: true });

  const problems = [...checkFiles(files), ...scripts.flatMap(({ path, source }) => checkScript(path, source))];
  if (files.some((file) => file.path === 'index.html')) problems.push(...checkIndexHtml(read('index.html')));
  assertNone(problems);

  const paths = files.map((file) => file.path);
  for (const path of paths) utimesSync(join(BUILD_DIR, path), FILE_TIME, FILE_TIME);
  run('zip', ['-q', '-X', '-D', '-@', zipPath], `${paths.join('\n')}\n`);

  const zipBytes = statSync(zipPath).size;
  const packed = run('unzip', ['-Z1', zipPath]).trim().split('\n');
  const packProblems = checkZipSize(zipBytes);
  if (packed.join('\n') !== paths.join('\n')) packProblems.push(`the zip holds ${packed.join(', ')}, not ${paths.join(', ')}`);
  if (packProblems.length > 0) rmSync(zipPath, { force: true });
  assertNone(packProblems);

  for (const path of paths) console.log(`  ${path}`);
  console.log(`${relative(ROOT, zipPath)}: ${paths.length} files, ${zipBytes} bytes`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
