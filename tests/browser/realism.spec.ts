import { test, expect, type BrowserContext, type Page, type Request } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';

// One browser context/page is reused serially. These are small-viewport
// integration checks, not desktop-GPU or internet multiplayer benchmarks.
test.describe.serial('upgraded graphics integration', () => {
  let context: BrowserContext, page: Page;
  const errors: string[] = [], assetErrors: string[] = [];
  const pendingAssets = new Set<Request>();
  const samples: unknown[] = [];
  let browserVersion = '', completed = 0;

  const graphics = () => page.evaluate(() => (window as any).__floodGraphics.get());
  const mission = () => page.evaluate(() => {
    const s = (window as any).__flood.get();
    return { level: s.level, stage: s.stage, ctl: s.ctl, x: s.x, y: s.y, z: s.z,
      speed: s.speed, heading: s.heading, elapsed: s.elapsed, hull: s.hull,
      S: s.S, items: s.items, objectives: s.objs, done: s.done };
  });

  async function ready() {
    await page.waitForFunction(() => !!(window as any).__floodGraphics && !!(window as any).__flood, {}, { timeout: 90000 });
    await expect.poll(() => pendingAssets.size, { timeout: 60000 }).toBe(0);
    expect((await graphics()).assetFailures).toEqual([]);
  }

  async function renderedFrames(count = 8) {
    await page.evaluate(() => (window as any).__floodGraphics.resetMeasurements());
    await page.waitForFunction(n => (window as any).__floodGraphics.get().frames >= n, count, { timeout: 30000 });
    const result = await graphics();
    expect(result.drawCalls).toBeGreaterThan(10);
    expect(result.triangles).toBeGreaterThan(1000);
    return result;
  }

  async function openSettings() {
    const panel = page.locator('.fleet-display');
    if (await panel.isVisible()) return panel;
    if (!(await page.locator('#quality').isVisible())) await page.locator('#mobileTools').click();
    await page.locator('#quality').click();
    await expect(panel).toBeVisible();
    return panel;
  }

  async function slider(name: string, value: number) {
    // Dispatch the same input/change events as the actual range control. This
    // avoids dragging a tiny track in the 640px software-renderer viewport.
    await page.locator(`.fleet-display input[name="${name}"]`).evaluate((element, next) => {
      const input = element as HTMLInputElement;
      input.value = String(next);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  }

  function assertNoRenderingErrors() {
    expect(errors).toEqual([]);
    expect(assetErrors).toEqual([]);
  }

  test.beforeAll(async ({ browser }) => {
    browserVersion = browser.version();
    context = await browser.newContext({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1 });
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      const text = message.text();
      if (message.type() === 'error' || /(?:shader error|VALIDATE_STATUS|GL_INVALID|WebGL.*(?:error|failed)|context lost|error compiling)/i.test(text))
        errors.push(`[${message.type()}] ${text}`);
    });
    page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/assets/')) pendingAssets.add(request); });
    page.on('requestfinished', request => pendingAssets.delete(request));
    page.on('requestfailed', request => {
      if (pendingAssets.delete(request)) assetErrors.push(`${request.url()}: ${request.failure()?.errorText}`);
    });
    page.on('response', response => {
      if (new URL(response.url()).pathname.startsWith('/assets/') && response.status() >= 400)
        assetErrors.push(`${response.status()} ${response.url()}`);
    });
    await page.addInitScript(() => {
      if (!localStorage.getItem('floodguard.realism-test-seeded')) {
        localStorage.clear();
        localStorage.setItem('floodguard.realism-test-seeded', '1');
        localStorage.setItem('bfr_save_v1', JSON.stringify({ version: 1, settings: { qualityPreset: 'Auto', masterVolume: 0, muted: true } }));
        localStorage.setItem('floodguard.radio', 'off');
      }
    });
  });

  test.afterEach(async ({}, info) => { if (info.status === 'passed') completed++; });

  test.afterAll(async () => {
    if (page && !page.isClosed()) {
      test.info().annotations.push({ type: 'software-renderer-integration', description: JSON.stringify({ viewport: '640x480', samples, errors, assetErrors }) });
    }
    await mkdir('docs', { recursive: true });
    await writeFile('docs/RENDER_BENCHMARK.json', JSON.stringify({
      capturedAtUTC: new Date().toISOString(),
      runtime: { browser: `Chromium ${browserVersion}`, node: process.version, platform: process.platform,
        architecture: process.arch, reportedCpu: cpus()[0]?.model ?? 'unavailable',
        viewport: { width: 640, height: 480, deviceScaleFactor: 1 }, headless: true,
        executable: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? 'Playwright Chromium',
        launchArguments: JSON.parse(process.env.PLAYWRIGHT_CHROMIUM_ARGS ?? '[]'), contexts: 1, workers: 1 },
      method: 'Existing integration checks; resetMeasurements after selecting the pipeline, then collect at least eight rendered frame intervals, with a 30-second maximum wait.',
      limitations: [
        'Short software-renderer integration samples, not a hardware-GPU performance benchmark or 60 FPS guarantee.',
        'Release 1.1.1 caps static paused single-player rendering at 10 Hz; these paused samples are not uncapped throughput measurements.',
        'Single 640x480 Chromium page, paused single-player spawn camera; no internet multiplayer workload.',
        'No extended thermal/steady-state warm-up. Initial shader compilation or recent texture upload may affect these short windows.',
        'CPU render duration measures synchronous JavaScript submission time. GPU milliseconds are reported only when the browser timer-query extension supplies them.',
        'renderCpuMs is the sample mean. gpuMs is the latest completed asynchronous query, not the window mean; drawCalls and triangles describe the last measured frame.',
        'On SwiftShader, timer-query GPU milliseconds describe its software graphics pipeline; they are not measurements of a physical GPU.',
        'Draws and triangles are renderer counters across the complete enabled pipeline, including reflected and auxiliary passes.',
        'The reflection renderer can reuse its previous mirror image. Last-frame draw/triangle counters can therefore alternate; the fine/coarse water comparison disables reflections in both samples.',
        'Adaptive resolution is disabled in the advanced samples; the context device scale is 1 even when a preset permits a larger maximum ratio.',
      ],
      suite: { passed: completed, total: 4 }, samples, pageAndGraphicsErrors: errors, assetErrors,
    }, null, 2) + '\n');
    await context?.close();
  });

  test('Auto detects software rendering, chooses Low and loads the expedition assets', async () => {
    test.setTimeout(120000);
    await page.goto('/?campaign=1&debug=1#relief');
    await ready();
    await page.locator('#toGarage').click();
    await page.locator('#deploy').click();
    await page.evaluate(() => (window as any).__flood.freeze(true));
    const result = await renderedFrames();
    expect(result.capabilities.software).toBe(true);
    expect(result.renderer).toMatch(/SwiftShader|llvmpipe|softpipe|Software|Basic Render/i);
    expect(result.quality.preset).toBe('Auto');
    expect(result.quality.detail).toBe('Low');
    expect(result.quality.water).toBe('Low');
    expect(result.postProcessing).toBe(false);
    expect(result.assetFailures).toEqual([]);
    samples.push({ profile: 'Auto', ...result });
    assertNoRenderingErrors();
  });

  test('High, Ultra and Cinematic render AO/reflections and optional depth of field without changing mission state', async () => {
    test.setTimeout(240000);
    const before = await mission(), panel = await openSettings();
    for (const preset of ['High', 'Ultra', 'Cinematic']) {
      await panel.locator('select[name=preset]').selectOption(preset);
      await panel.locator('input[name=adaptive]').uncheck();
      await panel.locator('input[name=ambientOcclusion]').check();
      await panel.locator('input[name=reflections]').check();
      await panel.locator('input[name=depthOfField]').setChecked(preset === 'Cinematic');
      await expect.poll(async () => (await graphics()).postProcessing, { timeout: 60000 }).toBe(true);
      const result = await renderedFrames();
      expect(result.capabilities.hdr).toBe(true);
      expect(result.quality.detail).toBe(preset);
      expect(result.quality.water).toBe(preset);
      expect(result.quality.ambientOcclusion).toBe(true);
      expect(result.quality.reflections).toBe(true);
      expect(result.quality.depthOfField).toBe(preset === 'Cinematic');
      expect(await mission()).toEqual(before);
      samples.push({ profile: preset, ...result });
      assertNoRenderingErrors();
    }
    // Mirror reuse deliberately alternates total draw/triangle counts. Disable
    // reflection for BOTH samples, then change only water tessellation while
    // retaining the same AO/DOF pipeline, camera and mission state.
    await panel.locator('input[name=reflections]').uncheck();
    const fine = await renderedFrames();
    samples.push({ profile: 'Cinematic pipeline / Fine water / reflections off', ...fine });
    await panel.locator('select[name=water]').selectOption('Low');
    const coarse = await renderedFrames();
    expect(coarse.triangles).toBeLessThan(fine.triangles - 50000);
    expect(coarse.quality.ambientOcclusion).toBe(true);
    expect(coarse.quality.depthOfField).toBe(true);
    expect(await mission()).toEqual(before);
    samples.push({ profile: 'Cinematic pipeline / Low water / reflections off', ...coarse });
    await expect.poll(() => pendingAssets.size, { timeout: 60000 }).toBe(0);
    expect(coarse.assetFailures).toEqual([]);
    assertNoRenderingErrors();
  });

  test('custom options persist, direct rendering works and the operator camera enters the cab', async () => {
    test.setTimeout(120000);
    const before = await mission(), panel = await openSettings();
    await panel.locator('select[name=preset]').selectOption('Low');
    await panel.locator('select[name=water]').selectOption('Medium');
    await slider('fov', 67);
    await slider('cameraShake', 0);
    await slider('particles', .4);
    await panel.locator('input[name=adaptive]').uncheck();
    await panel.getByRole('button', { name: 'Done', exact: true }).click();
    const stored = (await graphics()).quality;
    expect(stored.preset).toBe('Custom');
    expect(await mission()).toEqual(before);
    expect((await renderedFrames()).postProcessing).toBe(false);
    await page.reload();
    await ready();
    const restored = await renderedFrames();
    expect(restored.quality).toEqual(stored);
    expect(restored.quality.fov).toBe(67);
    expect(restored.quality.water).toBe('Medium');
    expect(restored.postProcessing).toBe(false);
    expect(restored.assetFailures).toEqual([]);

    await page.locator('#toGarage').click();
    await page.locator('#deploy').click();
    await page.evaluate(() => (window as any).__flood.freeze(true));
    const controls = await openSettings();
    await controls.locator('select[name=cameraMode]').selectOption('Operator');
    await controls.getByRole('button', { name: 'Done', exact: true }).click();
    await page.evaluate(() => (window as any).__flood.freeze(false));
    await renderedFrames(2);
    const cab = await page.evaluate(() => {
      const debug = (window as any).__flood;
      debug.freeze(true);
      return debug.get();
    });
    expect((await graphics()).quality.cameraMode).toBe('Operator');
    expect(cab.cam.every((v: number) => Number.isFinite(v))).toBe(true);
    expect(Math.hypot(cab.cam[0] - cab.truck.x, cab.cam[2] - cab.truck.z)).toBeLessThan(3);
    expect(cab.cam[1] - cab.y).toBeGreaterThan(2.5);
    expect(cab.cam[1] - cab.y).toBeLessThan(3.6);
    expect(cab.stage).toBe(0);
    assertNoRenderingErrors();
  });

  test('corrupt legacy and v2 graphics records recover to bounded settings and render', async () => {
    test.setTimeout(180000);
    await page.evaluate(() => {
      localStorage.removeItem('floodguard.graphics.v2');
      localStorage.setItem('floodguard.display.preset', 'Custom');
      localStorage.setItem('floodguard.display.ratio', 'not a number');
      localStorage.setItem('floodguard.display.shadows', 'off');
      localStorage.setItem('floodguard.display.reflect', 'off');
    });
    await page.reload(); await ready();
    const migrated = await renderedFrames();
    expect(Number.isFinite(migrated.quality.pixelRatio)).toBe(true);
    expect(migrated.quality.pixelRatio).toBeGreaterThanOrEqual(.5);
    expect(migrated.quality.pixelRatio).toBeLessThanOrEqual(2);
    expect(migrated.quality.shadows).toBe(false);
    expect(migrated.quality.reflections).toBe(false);
    await page.evaluate(() => localStorage.setItem('floodguard.graphics.v2', JSON.stringify({
      preset: 'Custom', pixelRatio: -999, fov: 999, viewDistance: -1,
      shadowSize: 9876, particles: 999, vegetation: -4, water: 'impossible',
      detail: 'Low', textureQuality: '1k', postProcessing: false,
      reflections: false, shadows: false, adaptive: false,
      missionId: 6, stage: 6, owner: 'invalid', environment: { rainScale: 0 },
    })));
    await page.reload(); await ready();
    const recovered = await renderedFrames();
    expect(recovered.quality.pixelRatio).toBe(.5);
    expect(recovered.quality.fov).toBe(85);
    expect(recovered.quality.viewDistance).toBe(350);
    expect(recovered.quality.particles).toBe(1);
    expect(recovered.quality.vegetation).toBe(.2);
    expect(recovered.quality).not.toHaveProperty('missionId');
    expect(recovered.quality).not.toHaveProperty('owner');
    expect((await mission()).level).toBe(1);
    expect((await mission()).stage).toBe(0);
    expect(recovered.assetFailures).toEqual([]);
    assertNoRenderingErrors();
  });
});
