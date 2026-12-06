import { test, expect } from '@playwright/test';

test('browser menus and co-op tolerate malformed saved preferences', async ({ page, browserName }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => sessionStorage.setItem('floodguard_coop_preferences_v1', 'null'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Online co-op', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Every rescue takes a team.' })).toBeVisible();
  await page.getByLabel('Nickname', { exact: true }).fill(`Compatibility ${browserName}`);
  await page.getByRole('button', { name: 'Create private room', exact: true }).click();
  await expect(page.locator('.mp-room-code strong')).toHaveText(/^FLOOD-[A-Z2-9]{6}$/);
  await page.getByRole('button', { name: 'Leave room', exact: true }).click();
  expect(errors).toEqual([]);
});

test('WebGL2 engine loads the production expedition and responds to driving input', async ({ page, browserName, browser }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('bfr_save_v1', JSON.stringify({ version: 1, settings: { qualityPreset: 'Low', masterVolume: 0, muted: true } }));
    localStorage.setItem('floodguard.radio', 'off');
  });
  await page.goto('/');
  const capability = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return { webgl2: false, renderer: '' };
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, renderer };
  });
  test.info().annotations.push({ type: 'engine', description: JSON.stringify({ browserName, version: browser.version(), ...capability }) });
  test.skip(!capability.webgl2, 'This test host cannot provide WebGL2 for this engine; 3D compatibility remains unverified.');
  await page.goto('/?campaign=1&debug=1#relief');
  await page.waitForFunction(() => Boolean((window as any).__flood && (window as any).__floodGraphics), {}, { timeout: 60000 });
  await page.locator('#toGarage').click();
  await page.locator('#deploy').click();
  await page.waitForFunction(() => (window as any).__floodGraphics.get().frames >= 2, {}, { timeout: 30000 });
  const start = await page.evaluate(() => (window as any).__flood.get());
  await page.keyboard.down('KeyW');
  await expect.poll(async () => {
    const state = await page.evaluate(() => (window as any).__flood.get());
    return Math.hypot(state.x - start.x, state.z - start.z);
  }, { timeout: 20000 }).toBeGreaterThan(0.1);
  await page.keyboard.up('KeyW');
  const graphics = await page.evaluate(() => (window as any).__floodGraphics.get());
  expect(graphics.drawCalls).toBeGreaterThan(0);
  expect(graphics.assetFailures).toEqual([]);
  expect(errors).toEqual([]);
});
