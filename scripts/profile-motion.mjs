import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, open } from 'node:fs/promises';
import { join } from 'node:path';

const PAN_MS = 980;
const SETTLE_MS = 2250;
const FRAME_BUDGET_MS = 17;
const TRIALS = Number(process.env.PERF_TRIALS ?? 2);
const PRESET = process.env.PERF_VIEWPORT ?? 'all';
const ASSERT_BUDGET = process.env.PERF_ASSERT_BUDGET === '1';
const traceRoot = process.env.PERF_TRACE_DIR;
const profiles = [
  { name: 'phone', width: 390, height: 844, deviceScaleFactor: 3, cpu: 4 },
  { name: 'tablet', width: 768, height: 1024, deviceScaleFactor: 2, cpu: 3 },
].filter(({ name }) => PRESET === 'all' || name === PRESET);

const urls = process.argv.slice(2).map((address, index) => {
  const url = new URL(address);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Serve builds on loopback with an isolated practice backend.');
  return { origin: url.origin, name: index === 0 ? 'baseline' : 'candidate' };
});
assert(urls.length >= 1 && urls.length <= 2, 'Pass one or two loopback preview URLs.');
assert(Number.isInteger(TRIALS) && TRIALS >= 1 && profiles.length, 'Set a positive trial count and a known viewport.');

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const traceDirectory = traceRoot
  ? await mkdir(traceRoot, { recursive: true }).then(() => mkdtemp(join(traceRoot, 'motion-')))
  : undefined;
if (traceDirectory) console.log(JSON.stringify({ traceDirectory, instrumented: true }));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function saveTrace(cdp, complete, filename) {
  await cdp.send('Tracing.end');
  const { stream } = await complete;
  const output = await open(filename, 'wx');
  try {
    for (;;) {
      const chunk = await cdp.send('IO.read', { handle: stream });
      await output.writeFile(chunk.data, { encoding: chunk.base64Encoded ? 'base64' : 'utf8' });
      if (chunk.eof) break;
    }
  } finally {
    await output.close();
    await cdp.send('IO.close', { handle: stream });
  }
}

async function profile(site, device, trial) {
  const context = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: device.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: device.cpu });

    await page.addInitScript(({ trace, panDuration }) => {
      const frames = [];
      const pans = [];
      const zooms = [];
      window.motionProbe = { frames, pans, zooms };
      let previous;
      function sample(time) {
        if (previous !== undefined) {
          const gap = time - previous;
          frames.push([time, gap]);
          if (trace && gap > 20 && pans.length && time - pans.at(-1) < panDuration) {
            performance.mark('pan-gap-' + Math.round(gap));
          }
        }
        previous = time;
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
      document.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (button?.textContent.trim().toLowerCase() === 'pan deeper') {
          pans.push(performance.now());
          if (trace) performance.mark('pan-click-' + pans.length);
        }
      }, true);
      document.addEventListener('transitionstart', (event) => {
        if (event.propertyName === 'transform' && event.target.matches('.zoom-board')) zooms.push(performance.now());
      }, true);
    }, { trace: Boolean(traceDirectory), panDuration: PAN_MS });

    await page.goto(site.origin);
    await page.locator('#display-name').fill('Motion profiler');
    await page.getByRole('button', { name: 'Start panning', exact: true }).tap();
    let traceComplete;
    if (traceDirectory) {
      traceComplete = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
      await cdp.send('Tracing.start', {
        categories: 'devtools.timeline,blink.user_timing,cc,benchmark,disabled-by-default-devtools.timeline.frame',
        transferMode: 'ReturnAsStream',
      });
    }
    for (const [index, answer] of ['Cerulean', 'Lychee', 'Uranus', 'Haskell', 'Friendster'].entries()) {
      const input = page.locator('#answer:enabled');
      await input.waitFor();
      await input.fill(answer);
      await page.locator('main form button[type="submit"]').tap();
      const button = page.getByRole('button', { name: index < 4 ? 'Pan deeper' : 'Zoom to fit', exact: true });
      await button.waitFor();
      await sleep(SETTLE_MS);
      await button.tap();
    }
    await page.waitForURL('**/results');
    await page.locator('.zoom-frame').first().waitFor();
    await page.waitForFunction(() => window.motionProbe.zooms.length > 0);
    await sleep(1050);
    const data = await page.evaluate(() => window.motionProbe);
    assert.deepEqual(errors, []);
    if (traceComplete) {
      await saveTrace(cdp, traceComplete, join(traceDirectory, `${device.name}-${site.name}-${trial}.json`));
    }
    assert.equal(data.pans.length, 4, 'The benchmark must measure all four Pan deeper actions.');
    const zoom = data.zooms[0];
    const intervals = (start, end) => data.frames.filter(([time]) => time >= start && time < end).map(([, ms]) => ms);
    const pan = data.pans.map((start) => intervals(start, start + PAN_MS));
    const idle = data.pans.map((start) => intervals(start - 620, start - 100));
    const result = { pan, idle, zoom: intervals(zoom, zoom + 900) };
    assert([...pan, ...idle, result.zoom].every((values) => values.length > 0), 'Every timing window must contain samples.');
    console.log(JSON.stringify({
      profile: device.name,
      site: site.name,
      trial,
      pan: pan.map(summarize),
      idle: summarize(idle.flat()),
      zoom: summarize(result.zoom),
    }));
    return result;
  } finally {
    await context.close();
  }
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction) => +sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(1);
  return {
    samples: sorted.length,
    p95: at(0.95),
    max: at(1),
    over20: values.filter((ms) => ms > 20).length,
    overBudget: values.filter((ms) => ms > FRAME_BUDGET_MS).length,
  };
}

function missesFrameBudget(summary) {
  return summary.overBudget > summary.samples - Math.ceil(summary.samples * 0.95);
}

try {
  const budgetFailures = [];
  for (const device of profiles) {
    const readings = Object.fromEntries(urls.map(({ name }) => [name, []]));
    for (let trial = 1; trial <= TRIALS; trial++) {
      const order = trial % 2 === 1 ? urls : [...urls].reverse();
      for (const site of order) readings[site.name].push(await profile(site, device, trial));
    }
    for (const site of urls) {
      const result = readings[site.name];
      const pans = result.flatMap(({ pan }) => pan);
      const panSummaries = pans.map(summarize);
      const failedPans = panSummaries.filter(missesFrameBudget).length;
      if (failedPans) budgetFailures.push(`${device.name} ${site.name}: ${failedPans}/${pans.length} pans`);
      console.log(JSON.stringify({
        profile: device.name,
        site: site.name,
        cpu: device.cpu,
        dpr: device.deviceScaleFactor,
        moves: pans.length,
        panCombined: summarize(pans.flat()),
        worstPanP95: Math.max(...panSummaries.map(({ p95 }) => p95)),
        idle: summarize(result.flatMap(({ idle }) => idle.flat())),
        zoom: summarize(result.flatMap(({ zoom }) => zoom)),
      }));
    }
  }
  if (ASSERT_BUDGET && budgetFailures.length) {
    console.error(`Pan deeper exceeded the ${FRAME_BUDGET_MS} ms p95 budget: ${budgetFailures.join(', ')}`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
