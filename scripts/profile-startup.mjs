import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const [, , baseline, candidate] = process.argv;
if (!baseline || !candidate) {
  console.error('Usage: node scripts/profile-startup.mjs http://127.0.0.1:5177 http://127.0.0.1:5178');
  process.exit(1);
}
const sites = [['baseline', baseline], ['candidate', candidate]].map(([name, address]) => {
  const url = new URL(address);
  assert(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use loopback preview servers with an isolated practice backend.');
  return { name, url: url.origin };
});

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const trialCount = Number(process.env.PERF_TRIALS ?? 3);
assert(Number.isInteger(trialCount) && trialCount >= 1, 'PERF_TRIALS must be a positive integer.');

const profiles = [
  { name: 'desktop', viewport: { width: 1280, height: 832 }, cpu: 1, touch: false },
  { name: 'tablet', viewport: { width: 768, height: 1024 }, cpu: 3, touch: true },
  { name: 'phone', viewport: { width: 390, height: 844 }, cpu: 4, touch: true },
];

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });

async function measure(site, profile) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    hasTouch: profile.touch,
    isMobile: profile.touch,
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 80,
      downloadThroughput: 200_000,
      uploadThroughput: 100_000,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });

    const assetRequests = [];
    const errors = [];
    page.on('request', (request) => {
      if (request.url().startsWith(site.url + '/assets/')) assetRequests.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    await page.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (!document.getElementById('display-name')) return;
        performance.mark('home-control-ready');
        observer.disconnect();
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    await page.goto(site.url, { waitUntil: 'domcontentloaded' });
    await page.locator('#display-name').waitFor();
    // Include boot paint and background/font fetches before we open the picker.
    await page.waitForLoadState('networkidle');
    const startup = await page.evaluate(() => ({
      ready: performance.getEntriesByName('home-control-ready')[0]?.startTime,
      assets: performance.getEntriesByType('resource')
        .filter((entry) => entry.name.startsWith(location.origin + '/assets/'))
        .reduce((bytes, entry) => bytes + entry.encodedBodySize, 0),
    }));
    assert(Number.isFinite(startup.ready), 'Home readiness marker was not captured.');
    const beforePicker = [...assetRequests];
    const pickerStarted = await page.evaluate(() => performance.now());
    await page.getByRole('button', { name: /Change FigPal/ }).click();
    const artwork = await page.getByRole('radiogroup').locator('img').evaluateAll(async (images) => {
      await Promise.all(images.map((image) => image.decode()));
      return images.length;
    });
    const picker = await page.evaluate((start) => performance.now() - start, pickerStarted);
    assert.equal(artwork, 25, 'Every FigPal must be available in the picker.');
    assert.deepEqual(errors, []);
    if (site.name === 'candidate') {
      assert(!beforePicker.some((url) => /\/DiveRoute-.*\.js$/.test(url)), 'Home must defer Dive.');
      assert(!beforePicker.some((url) => /\/grid-bg-.*\.png$/.test(url)), 'Chromium must use the lossless WebP canvas.');
    }
    return { ...startup, picker };
  } finally {
    await context.close();
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

try {
  for (const profile of profiles) {
    const samples = { baseline: [], candidate: [] };
    for (let trial = 0; trial < trialCount; trial++) {
      const order = trial % 2 ? [...sites].reverse() : sites;
      for (const site of order) samples[site.name].push(await measure(site, profile));
    }
    for (const site of sites) {
      const readings = samples[site.name];
      console.log(JSON.stringify({
        profile: profile.name,
        cpu: profile.cpu,
        site: site.name,
        trials: readings.length,
        homeReadyMs: Math.round(median(readings.map((value) => value.ready))),
        homeAssetBytes: median(readings.map((value) => value.assets)),
        pickerArtReadyMs: Math.round(median(readings.map((value) => value.picker))),
      }));
    }
  }
} finally {
  await browser.close();
}
