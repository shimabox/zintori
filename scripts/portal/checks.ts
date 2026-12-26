// What a portal build must hold before it is packed (scripts/portal/pack.ts),
// as pure functions: each check returns the problems it found, in words, and
// none when all is well.

const MB = 1024 * 1024;

/** The portals' upload limits, the strictest of them item by item (docs/portal-build.md). */
export const LIMITS = {
  files: 1_000,
  totalBytes: 500 * MB,
  fileBytes: 150 * MB,
  zipBytes: 350 * MB,
  pathLength: 240,
} as const;

/** Left out of the zip: a Cloudflare Pages setting, and the picture only the main site's link previews use. */
const EXCLUDED: readonly string[] = ['_headers', 'og-image.png'];

/** The bundled typeface's license, which has to go with it. */
export const FONT_LICENSE = 'fonts/Orbitron-OFL.txt';

const MAIN_SITE_HOST = 'zintori.orukubami.sh';
const SERVER_PATHS: readonly string[] = ['/api/ranking', '/api/scores'];

export interface PackFile {
  /** Relative to the build's root, with `/` between directories. */
  path: string;
  bytes: number;
}

/** The files to pack, in the order they go into the zip: by name, whatever the machine's language. */
export function selectFiles(files: readonly PackFile[]): PackFile[] {
  return files
    .filter((file) => !EXCLUDED.includes(file.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function checkFiles(files: readonly PackFile[]): string[] {
  const problems: string[] = [];
  const paths = files.map((file) => file.path);
  if (!paths.includes('index.html')) problems.push('index.html is not at the top');
  if (!paths.includes(FONT_LICENSE)) problems.push(`${FONT_LICENSE} is missing`);
  if (files.length > LIMITS.files) problems.push(`${files.length} files, over ${LIMITS.files}`);
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  if (total > LIMITS.totalBytes) problems.push(`${total} bytes unpacked, over ${LIMITS.totalBytes}`);
  for (const { path, bytes } of files) {
    if (bytes > LIMITS.fileBytes) problems.push(`${path}: ${bytes} bytes, over ${LIMITS.fileBytes}`);
    if (path.length > LIMITS.pathLength) problems.push(`${path}: a path of ${path.length} characters, over ${LIMITS.pathLength}`);
    if (!/^[\x20-\x7e]+$/.test(path)) problems.push(`${JSON.stringify(path)}: not a plain ASCII name`);
  }
  return problems;
}

/** A reference from the site's root breaks where a portal serves the game from a directory of its own. */
export function checkIndexHtml(html: string): string[] {
  const rooted = html.match(/\b(?:src|href)\s*=\s*["']?\/[^"'\s>]*|url\(\s*["']?\/[^"')]*/g) ?? [];
  return rooted.map((reference) => `index.html refers to the site's root: ${reference}`);
}

export function checkScript(path: string, source: string): string[] {
  return SERVER_PATHS.filter((serverPath) => source.includes(serverPath)).map(
    (serverPath) => `${path} still asks for ${serverPath}`
  );
}

export function checkZipSize(bytes: number): string[] {
  return bytes > LIMITS.zipBytes ? [`the zip is ${bytes} bytes, over ${LIMITS.zipBytes}`] : [];
}

/** Whether a build's scripts link to the main site (`VITE_PORTAL_LINK=off` leaves that out). */
export function linksToMainSite(scripts: readonly string[]): boolean {
  return scripts.some((source) => source.includes(MAIN_SITE_HOST));
}

export function zipName(version: string, withLink: boolean): string {
  return `zintori-portal-${version}${withLink ? '' : '-nolink'}.zip`;
}
