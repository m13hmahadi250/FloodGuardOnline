import { test, expect, type Page } from "@playwright/test";

async function world(page: Page) {
  return page.evaluate(() => (window as any).__floodCoop?.get());
}
async function quietGraphics(page: Page, quality: 'Low' | 'Medium' = 'Low') {
  await page.addInitScript((preset) => {
    localStorage.setItem(
      "bfr_save_v1",
      JSON.stringify({
        version: 1,
        settings: { qualityPreset: preset, masterVolume: 0, muted: true },
      }),
    );
    if (!localStorage.getItem("floodguard.display.preset"))
      localStorage.setItem("floodguard.display.preset", preset);
    localStorage.setItem("floodguard.radio", "off");
  }, quality);
}

test("two browsers enter the original expedition, drive one truck and restart together", async ({
  browser,
}) => {
  test.setTimeout(210000);
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1000, height: 700 } }),
    browser.newContext({ viewport: { width: 1000, height: 700 } }),
  ]);
  const pages = await Promise.all(contexts.map((c) => c.newPage())),
    errors: string[] = [];
  try {
    for (let i = 0; i < pages.length; i++) {
      pages[i].on("pageerror", (e) => errors.push(e.message));
      await quietGraphics(pages[i], i ? 'Medium' : 'Low');
      await pages[i].goto("/?debug=1#multiplayer");
      await pages[i]
        .getByLabel("Nickname", { exact: true })
        .fill(`River crew ${i + 1}`);
    }
    const [host, guest] = pages;
    await host.getByLabel('Truck variant', { exact: true }).selectOption('2');
    await host.getByLabel('Boat variant', { exact: true }).selectOption('1');
    await host
      .getByRole("button", { name: "Create private room", exact: true })
      .click();
    await expect(host.locator(".mp-room-code strong")).toBeVisible();
    const code = await host.locator(".mp-room-code strong").textContent();
    await guest.getByRole("tab", { name: "Join room" }).click();
    await guest.getByLabel("Room code", { exact: true }).fill(code!);
    await guest
      .getByRole("button", { name: "Join expedition", exact: true })
      .click();
    for (const p of pages) {
      await expect(p.locator(".mp-player-row")).toHaveCount(2);
      await p.getByRole("button", { name: "Mark ready" }).click();
    }
    await host
      .getByRole("button", { name: "Start expedition", exact: true })
      .click();
    for (const p of pages)
      await p.waitForFunction(
        () => !!(window as any).__floodCoop?.get()?.vehicles?.truck,
        {},
        { timeout: 90000 },
      );
    for (const p of pages) {
      await expect(p.locator("#viewport canvas")).toBeVisible();
      await expect(p.locator(".coop-roster>div")).toHaveCount(2);
      await expect
        .poll(() =>
          p.evaluate(() => (window as any).__floodCoop.avatars().length),
        )
        .toBe(2);
    }
    const initial = await world(host);
    expect(initial.fleet).toEqual({ truck: 2, boat: 1 });
    for (let i = 0; i < pages.length; i++) {
      const presentation = await pages[i].evaluate(() => ({
        fleet: (window as any).__floodCoop.fleet(),
        quality: (window as any).__floodGraphics.get().quality.preset,
      }));
      expect(presentation.fleet).toMatchObject({ truck: 2, boat: 1, truckBodies: [false, false, true], boatBodies: [false, true, false], thirdAxle: true });
      expect(presentation.quality).toBe(i ? 'Medium' : 'Low');
    }
    expect(initial.missionId).toBe(1);
    expect(initial.stage).toBe(0);
    const driver = Object.values(initial.players).find(
      (p: any) => p.vehicleId === "truck" && p.seat === -1,
    ) as any;
    expect(driver).toBeTruthy();
    await host.keyboard.down("KeyW");
    await host.waitForTimeout(2200);
    await host.keyboard.up("KeyW");
    await host.keyboard.down("Space");
    await host.waitForTimeout(1500);
    await host.keyboard.up("Space");
    const driven = await world(host),
      observed = await world(guest);
    expect(
      Math.hypot(
        driven.vehicles.truck.x - initial.vehicles.truck.x,
        driven.vehicles.truck.z - initial.vehicles.truck.z,
      ),
    ).toBeGreaterThan(1);
    expect(
      Math.hypot(
        observed.vehicles.truck.x - driven.vehicles.truck.x,
        observed.vehicles.truck.z - driven.vehicles.truck.z,
      ),
    ).toBeLessThan(0.5);
    expect(observed.S).toEqual(driven.S);
    // The input/socket timer can advance several packets while a software-rendered
    // Medium frame is still compiling. Observe one fresh stopped frame and compare
    // its mesh with authority from the same read, without widening the tolerance.
    await expect.poll(() => guest.evaluate(() => {
      const d = (window as any).__floodCoop;
      const current = d.get().vehicles.truck, rendered = d.rendered().truck;
      return Math.abs(current.speed) < 0.05
        ? Math.hypot(rendered.x - current.x, rendered.z - current.z)
        : Infinity;
    }), { timeout: 30000 }).toBeLessThan(1);
    // Escape must work without pointer lock, while menu buttons have focus,
    // and on a second press. Local pause brakes the driver, never the room.
    await host.keyboard.press("Escape");
    await expect(host.getByRole('dialog', { name: 'Expedition pause menu' })).toBeVisible();
    await expect.poll(async () => (await world(host)).vehicles.truck.brake).toBe(true);
    const pauseTime = (await world(guest)).elapsed;
    await host.locator('#pauseControls').focus();
    await host.keyboard.press("Escape");
    await expect(host.locator('#pauseCard')).toBeHidden();
    await host.keyboard.press("Escape");
    await expect(host.locator('#pauseCard')).toBeVisible();
    await host.keyboard.press("KeyP");
    await expect(host.locator('#pauseCard')).toBeHidden();
    await expect.poll(async () => (await world(guest)).elapsed).toBeGreaterThan(pauseTime);
    await host.keyboard.press("Escape");
    await expect(host.locator('#pauseCard')).toBeVisible();
    await host
      .getByRole("button", { name: "Restart team expedition", exact: true })
      .click();
    await expect
      .poll(async () => (await world(host)).round)
      .toBe(initial.round + 1);
    await expect
      .poll(async () => (await world(guest)).round)
      .toBe(initial.round + 1);
    expect((await world(guest)).stage).toBe(0);
    await expect(host.locator('#pauseCard')).toBeHidden();
    await expect(host.locator('.coop-hud')).not.toHaveAttribute('inert', '');
    // Read-only diagnostics are available only with ?debug; no client teleport or completion API exists.
    expect(await host.evaluate(() => typeof (window as any).__flood)).toBe(
      "undefined",
    );
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});

test("all six single-player expeditions retain briefing, fleet selection and deterministic vehicle stepping", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const results: unknown[] = [];
  for (let mission = 1; mission <= 6; mission++) {
    const page = await browser.newPage({
        viewport: { width: 900, height: 650 },
      }),
      errors: string[] = [];
    try {
      page.on("pageerror", (e) => errors.push(e.message));
      await quietGraphics(page);
      await page.goto(`/?campaign=${mission}&debug=1#relief`);
      await page.waitForFunction(
        () => !!(window as any).__flood,
        {},
        { timeout: 60000 },
      );
      await expect(page.locator("#toGarage")).toBeVisible();
      await page.locator("#toGarage").click();
      await expect(page.locator("#truckPick option")).toHaveCount(3);
      await expect(page.locator("#boatPick option")).toHaveCount(3);
      const result = await page.evaluate(() => {
        const d = (window as any).__flood;
        d.freeze(true);
        const before = d.get();
        const after = d.sim(2, { throttle: 0.6 }, 60);
        return { mission: before.level, before, after };
      });
      expect(result.mission).toBe(mission);
      expect(result.after.z).toBeLessThan(result.before.z);
      expect(result.after.speed).toBeGreaterThan(0);
      expect(errors).toEqual([]);
      results.push({ mission, result: result.after });
    } finally {
      await page.close();
    }
  }
  test.info().annotations.push({
    type: "single-player-motion-results",
    description: JSON.stringify(results),
  });
});

test("single-player checkpoint and graphics settings survive a reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await quietGraphics(page);
  await page.goto("/?campaign=1&debug=1#relief");
  await page.waitForFunction(
    () => !!(window as any).__flood,
    {},
    { timeout: 60000 },
  );
  await page.locator("#toGarage").click();
  await page.locator("#deploy").click();
  await page.evaluate(() => {
    const d = (window as any).__flood;
    d.freeze(true);
    d.goto(1);
    d.save();
  });
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("flood_v5_ckpt_l1")!),
  );
  expect(saved.stage).toBe(1);
  expect(saved.level).toBe(1);
  await page.locator("#mobileTools").click();
  await page.locator("#quality").click();
  await page.locator(".fleet-display select[name=preset]").selectOption("Custom");
  await page.locator(".fleet-display button").click();
  await page.goto("/?campaign=1&debug=1&continue=1#relief");
  await page.waitForFunction(
    () => !!(window as any).__flood,
    {},
    { timeout: 60000 },
  );
  await expect
    .poll(() => page.evaluate(() => (window as any).__flood.get().stage))
    .toBe(1);
  await expect(page.locator("#quality")).toHaveText("Graphics: Custom");
  const restored = await page.evaluate(() => (window as any).__flood.get());
  expect(restored.S).toEqual(saved.S);
  expect(errors).toEqual([]);
});
