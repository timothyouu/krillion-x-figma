import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const build = resolve(process.argv[2] ?? 'dist');
const html = readFileSync(join(build, 'index.html'), 'utf8');
const scripts = new Set();
const styles = new Set();
const failures = [];

function check(condition, message) {
  if (!condition) failures.push(message);
}

function assetPath(url) {
  if (!url?.startsWith('/assets/')) return null;
  return url.slice(1);
}

function gzipBytes(files) {
  return [...files].reduce((sum, file) => sum + gzipSync(readFileSync(join(build, file))).length, 0);
}

let entry;
for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]+>/gi)) {
  const attributes = new Map(
    [...tag.matchAll(/([\w-]+)=["']([^"']+)["']/g)].map(([, name, value]) => [name, value]),
  );
  if (attributes.get('type') === 'module') {
    entry = assetPath(attributes.get('src'));
    if (entry) scripts.add(entry);
  }
  const path = assetPath(attributes.get('href'));
  if (!path) continue;
  if (attributes.get('rel') === 'modulepreload') scripts.add(path);
  if (attributes.get('rel') === 'stylesheet') styles.add(path);
}

check(entry, 'The generated HTML must contain a local entry module.');
check(scripts.size > 0 && styles.size > 0, 'The generated HTML must reference scripts and styles.');

const assets = readdirSync(join(build, 'assets'));
for (const route of ['DiveRoute', 'ResultsRoute', 'LeaderboardRoute']) {
  const chunks = assets.filter((name) => name.startsWith(route + '-') && name.endsWith('.js'));
  check(chunks.length === 1, route + ' must be emitted as one separate route entry.');
  check(chunks.every((name) => !scripts.has('assets/' + name)), route + ' must stay out of the initial module preloads.');
}

const entryBytes = entry ? gzipBytes([entry]) : 0;
const scriptBytes = gzipBytes(scripts);
const styleBytes = gzipBytes(styles);
const css = [...styles].map((file) => readFileSync(join(build, file), 'utf8')).join('\n');
const grid = css.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/)?.[1];
const gridPath = css.match(/\/assets\/grid-bg-[\w-]+\.webp/)?.[0];
const gridBytes = grid ? Buffer.from(grid, 'base64').length
  : gridPath ? readFileSync(join(build, gridPath.slice(1))).length : 0;

function budget(label, bytes, max) {
  console.log(label + ' ' + bytes + ' bytes, budget ' + max);
  check(bytes > 0 && bytes <= max, label + ' is missing or exceeds its budget.');
}

budget('Entry JavaScript (gzip)', entryBytes, 36_000);
budget('Startup JavaScript (gzip)', scriptBytes, 183_000);
budget('Startup CSS (gzip)', styleBytes, 18_500);
budget('Canvas WebP', gridBytes, 2_048);
check(/\/assets\/grid-bg-[\w-]+\.png/.test(css), 'The original canvas image must stay available as a compatibility fallback.');

if (failures.length) {
  for (const failure of failures) console.error(failure);
  process.exitCode = 1;
} else {
  console.log('BUILD PERFORMANCE BUDGETS PASSED');
}
