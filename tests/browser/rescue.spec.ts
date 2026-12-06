import { test, expect as baseExpect } from "@playwright/test";
import { matchMaker } from "@colyseus/core";
import { startServer } from "../../server/index";
import type { FloodRoom } from "../../server/rooms/FloodRoom";
import { PLACES } from "../../shared/expeditionMap";
import { Client, type Room } from "@colyseus/sdk";
import { PLAYER_COLORS, PROTOCOL_VERSION } from "../../shared/networkTypes";
import { writeFile } from "node:fs/promises";
const expect = baseExpect.configure({ timeout: 60000 });
test.use({ trace: "off" });
const renderedClients = Math.max(
  2,
  Math.min(4, Number(process.env.FLOOD_TEST_RENDERED_CLIENTS) || 4),
);

/** This server-only checkpoint fixture isolates rendered rescue interactions.
 * Production clients cannot set a checkpoint, entity position, cargo or result.
 * Input-only convoy/crane/navigation coverage is in gameplay.test.ts. */
test(`four crew (${renderedClients} browsers) deliver cargo, board the original NPCs and share victory`, async ({
  browser,
}) => {
  test.setTimeout(360000);
  const running = await startServer({ port: 0, host: "127.0.0.1" });
  const address = running.httpServer.address();
  if (!address || typeof address === "string")
    throw new Error("No test server address");
  const endpoint = `ws://127.0.0.1:${address.port}`;
  const contexts = await Promise.all(
    Array.from({ length: renderedClients }, () =>
      browser.newContext({ viewport: { width: 640, height: 480 } }),
    ),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  const errors: string[] = [];
  const sdkCrew: Room[] = [];
  try {
    for (const [i, page] of pages.entries()) {
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(
        ({ endpoint, index }) => {
          localStorage.setItem("floodguard.display.preset", "Custom");
          localStorage.setItem("floodguard.display.ratio", ".75");
          localStorage.setItem("floodguard.display.reflect", "off");
          localStorage.setItem("floodguard.display.shadows", "off");
          localStorage.setItem("floodguard.radio", "off");
          localStorage.setItem(
            "bfr_save_v1",
            JSON.stringify({
              version: 1,
              settings: { qualityPreset: "Low", masterVolume: 0, muted: true },
            }),
          );
          sessionStorage.setItem(
            "floodguard_coop_preferences_v1",
            JSON.stringify({
              nickname: `Rescue crew ${index + 1}`,
              serverUrl: endpoint,
            }),
          );
        },
        { endpoint, index: i },
      );
      await page.goto("/?debug=1#multiplayer");
    }
    const [host, ...guests] = pages;
    await host
      .getByLabel("Selected mission", { exact: true })
      .selectOption("2");
    await host
      .getByRole("button", { name: "Create private room", exact: true })
      .click();
    await expect(host.locator(".mp-room-code strong")).toBeVisible();
    const code = (await host.locator(".mp-room-code strong").textContent())!;
    for (const guest of guests) {
      await guest.getByRole("tab", { name: "Join room" }).click();
      await guest.getByLabel("Room code", { exact: true }).fill(code);
      await guest
        .getByRole("button", { name: "Join expedition", exact: true })
        .click();
      await expect(guest.locator(".mp-room-code strong")).toHaveText(code);
    }
    // Software-WebGL CI can render two views and keep the other two crew as
    // real protocol clients. Default verification renders all four views.
    for (let i = renderedClients; i < 4; i++) {
      const client = await new Client(endpoint).joinById(code, {
        nickname: `Rescue crew ${i + 1}`,
        appearance: i,
        color: PLAYER_COLORS[i],
        role: "rescue",
        protocolVersion: PROTOCOL_VERSION,
      });
      client.onMessage("*", () => {});
      sdkCrew.push(client);
      client.send("ready", { ready: true });
    }
    for (const page of pages)
      await page.getByRole("button", { name: "Mark ready" }).click();
    await host
      .getByRole("button", { name: "Start expedition", exact: true })
      .click();
    for (const page of pages)
      await page.waitForFunction(
        () => !!(window as any).__floodCoop?.get()?.vehicles?.truck,
        {},
        { timeout: 100000 },
      );
    const room = matchMaker.getLocalRoomById(code) as FloodRoom,
      sim = room.simulation!,
      w = sim.world;
    const ids = Object.keys(sim.players),
      driver = ids[0];
    for (const id of ids) sim.action(id, { type: "exit" });
    w.stage = 5;
    w.S.released = true;
    w.S.boatAfloat = true;
    const fixture = sim as unknown as {
      detachVehicle(id: string): void;
      detachItem(id: string): void;
      placeOnBoat(item: (typeof w.items)[string]): boolean;
    };
    fixture.detachVehicle("boat");
    fixture.detachItem("boat");
    Object.assign(w.vehicles.boat, {
      active: true,
      parentId: "",
      x: PLACES.A.x,
      y: 0,
      z: PLACES.A.z + 4.4,
      heading: 0,
      speed: 0,
      lat: 0,
    });
    w.items.boat.loc = "gone";
    for (const item of Object.values(w.items))
      if (item.id !== "boat") expect(fixture.placeOnBoat(item)).toBe(true);
    for (const [i, id] of ids.entries())
      Object.assign(sim.players[id], {
        x: PLACES.A.x + i * 0.7,
        y: 1.42,
        z: PLACES.A.z + 1,
      });
    await expect
      .poll(() => host.evaluate(() => (window as any).__floodCoop.get().stage))
      .toBe(5);
    await host.keyboard.press("KeyV");
    await expect.poll(() => w.vehicles.boat.owner).toBe(driver);
    for (const page of pages) {
      await expect(page.locator(".coop-roster>div")).toHaveCount(4);
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as any).__floodCoop
                .avatars()
                .filter((a: any) => a.visible).length,
          ),
        )
        .toBe(4);
    }
    const holdUntil = async (predicate: () => unknown, expected: unknown) => {
      await host.bringToFront();
      if (await host.locator("#pauseCard").isVisible())
        await host.keyboard.press("KeyP");
      await host.keyboard.down("Space");
      await host.keyboard.down("KeyE");
      try {
        await expect.poll(predicate, { timeout: 25000 }).toEqual(expected);
      } catch (error) {
        console.info(
          "Rescue failure checkpoint",
          JSON.stringify({
            boat: w.vehicles.boat,
            driver: w.players[driver],
            facts: w.S,
            errors,
          }),
        );
        await host
          .screenshot({
            path: test.info().outputPath("rescue-failure.png"),
            timeout: 15000,
          })
          .catch(() => {});
        throw error;
      } finally {
        await host.keyboard.up("KeyE");
        await host.waitForTimeout(200);
      }
    };
    // The four cameras may take time to initialize on software rendering. Reset
    // only the server fixture landing pose before the first normal E/Space hold.
    Object.assign(w.vehicles.boat, {
      x: PLACES.A.x - 1,
      z: PLACES.A.z + 1.8,
      speed: 0,
      lat: 0,
    });
    await holdUntil(() => w.S.delivered.lifejackets, 2);
    await holdUntil(() => w.S.aboard, [0, 1]);
    for (const page of pages) {
      await expect
        .poll(() =>
          page.evaluate(() => (window as any).__floodCoop.get().S.aboard),
        )
        .toEqual([0, 1]);
      await expect
        .poll(() =>
          page.evaluate(() =>
            (window as any).__floodCoop
              .npcs()
              .filter((n: any) => n.parent === "boat")
              .map((n: any) => n.id),
          ),
        )
        .toEqual([0, 1]);
    }
    const renderSample = await host.evaluate(
      () =>
        new Promise<{
          frames: number;
          seconds: number;
          fps: number;
          medianFrameMs: number;
          p95FrameMs: number;
        }>((resolve) => {
          const start = performance.now(),
            intervals: number[] = [];
          let last = start;
          const frame = (now: number) => {
            intervals.push(now - last);
            last = now;
            if (now - start < 2500) {
              requestAnimationFrame(frame);
              return;
            }
            const sorted = [...intervals].sort((a, b) => a - b);
            resolve({
              frames: intervals.length,
              seconds: (now - start) / 1000,
              fps: (intervals.length * 1000) / (now - start),
              medianFrameMs: sorted[Math.floor(sorted.length * 0.5)],
              p95FrameMs:
                sorted[
                  Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
                ],
            });
          };
          requestAnimationFrame(frame);
        }),
    );
    await host.screenshot({
      path: test.info().outputPath("shared-loaded-launch.png"),
    });
    await writeFile(
      test.info().outputPath("render-sample.json"),
      JSON.stringify(
        {
          browser: browser.version(),
          viewport: "640x480",
          quality: "Custom, 0.75 pixel ratio, shadows/reflections off",
          renderedContexts: renderedClients,
          connectedCrew: 4,
          ...renderSample,
        },
        null,
        2,
      ),
    );
    await test.info().attach("four-client-render-sample", {
      contentType: "application/json",
      body: JSON.stringify(
        {
          browser: browser.version(),
          viewport: "640x480",
          quality: "Custom, 0.75 pixel ratio, shadows/reflections off",
          renderedContexts: renderedClients,
          connectedCrew: 4,
          ...renderSample,
        },
        null,
        2,
      ),
    });
    Object.assign(w.vehicles.boat, {
      x: PLACES.CLINIC.x,
      z: PLACES.CLINIC.z + 1.8,
      speed: 0,
      lat: 0,
    });
    await holdUntil(() => w.S.delivered.food, 2);
    Object.assign(w.vehicles.boat, {
      x: PLACES.SCHOOL.x - 4,
      z: PLACES.SCHOOL.z,
      speed: 0,
      lat: 0,
    });
    await holdUntil(() => w.success, true);
    for (const page of pages) {
      await expect(
        page.getByRole("heading", {
          name: "Rescue complete. Together.",
          exact: true,
        }),
      ).toBeVisible();
      await expect
        .poll(() =>
          page.evaluate(() => (window as any).__floodCoop.get().S.sheltered),
        )
        .toEqual([0, 1]);
    }
    await host.screenshot({
      path: test.info().outputPath("shared-rescue-victory.png"),
    });
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(sdkCrew.map((c) => c.leave().catch(() => {})));
    await Promise.all(contexts.map((c) => c.close()));
    await running.close();
  }
});
