import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";

/** Run with the frontend on :3000 and the included authoritative server on :2567. */
test.describe.configure({ mode: "serial" });

async function rescuer(
  browser: Browser,
  nickname: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: String(test.info().project.use.baseURL || "http://127.0.0.1:3000"),
    viewport: { width: 1366, height: 900 },
  });
  const page = await context.newPage();
  await page.goto("/#multiplayer");
  await expect(
    page.getByRole("heading", { name: "Every rescue takes a team." }),
  ).toBeVisible();
  await page.getByLabel("Nickname", { exact: true }).fill(nickname);
  return { context, page };
}
async function join(page: Page, code: string) {
  await page.getByRole("tab", { name: "Join room" }).click();
  await page.getByLabel("Room code", { exact: true }).fill(code);
  await page
    .getByRole("button", { name: "Join expedition", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your rescue crew." }),
  ).toBeVisible();
}
async function leaveIfConnected(page: Page) {
  const leave = page.getByRole("button", { name: "Leave room", exact: true });
  if (await leave.count()) await leave.click().catch(() => {});
}

test("existing main menu opens co-op; identity/code validation and mobile layout", async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Online co-op", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Online co-op", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Every rescue takes a team." }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Selected mission", { exact: true }).locator("option"),
  ).toHaveCount(6);
  await expect(
    page.getByLabel("Truck variant", { exact: true }).locator("option"),
  ).toHaveText([
    "Riverline flatbed",
    "Rapid-response carrier",
    "Six-wheel heavy haul",
  ]);
  await expect(
    page.getByLabel("Boat variant", { exact: true }).locator("option"),
  ).toHaveText([
    "Open rescue launch",
    "Canopy ambulance",
    "Inflatable patrol RIB",
  ]);
  await page.getByRole("tab", { name: "Join room" }).click();
  await page
    .getByRole("button", { name: "Join expedition", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    "at least two characters",
  );
  await page.getByLabel("Nickname", { exact: true }).fill("River crew");
  await page.getByLabel("Room code", { exact: true }).fill("invalid");
  await page
    .getByRole("button", { name: "Join expedition", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Enter a room code");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Create room" }).click();
  const width = await page.locator(".mp-shell").evaluate((element) => ({
    content: element.scrollWidth,
    viewport: element.clientWidth,
  }));
  expect(width.content).toBeLessThanOrEqual(width.viewport);
  expect(pageErrors).toEqual([]);
});

test("four independent clients share lobby settings, appearance, readiness and host migration", async ({
  browser,
}) => {
  test.setTimeout(90000);
  const clients: { context: BrowserContext; page: Page }[] = [];
  const errors: string[] = [];
  try {
    for (let i = 0; i < 4; i++) {
      const client = await rescuer(browser, `Crew ${i + 1}`);
      client.page.on("pageerror", (error) => errors.push(error.message));
      clients.push(client);
    }
    const host = clients[0].page;
    await host.getByLabel("Truck variant", { exact: true }).selectOption("2");
    await host.getByLabel("Boat variant", { exact: true }).selectOption("1");
    await host
      .getByRole("button", { name: "Create private room", exact: true })
      .click();
    await expect(
      host.getByRole("heading", { name: "Your rescue crew." }),
    ).toBeVisible();
    const code = (await host.locator(".mp-room-code strong").textContent())!;
    expect(code).toMatch(/^FLOOD-[A-Z2-9]{6}$/);
    for (const client of clients.slice(1)) await join(client.page, code);
    for (const client of clients)
      await expect(client.page.locator(".mp-player-row")).toHaveCount(4);
    for (const client of clients) {
      await expect(
        client.page.getByLabel("Truck variant", { exact: true }),
      ).toHaveValue("2");
      await expect(
        client.page.getByLabel("Boat variant", { exact: true }),
      ).toHaveValue("1");
    }
    await expect(
      clients[1].page.getByLabel("Truck variant", { exact: true }),
    ).toBeDisabled();
    await expect(
      clients[1].page.getByLabel("Boat variant", { exact: true }),
    ).toBeDisabled();
    const colors = await host
      .locator(".mp-avatar")
      .evaluateAll((elements) =>
        elements.map((element) =>
          (element as HTMLElement).style.getPropertyValue("--crew-color"),
        ),
      );
    expect(new Set(colors).size).toBe(4);
    await expect(
      host.getByRole("button", { name: "Start expedition", exact: true }),
    ).toBeDisabled();
    await clients[1].page
      .getByLabel("Your role", { exact: true })
      .selectOption("ferry");
    await expect(
      host.getByText("Ferry operator · Preparing", { exact: true }),
    ).toBeVisible();
    await clients[1].page
      .getByLabel("Your appearance", { exact: true })
      .selectOption("3");
    await expect(
      clients[1].page.getByLabel("Your appearance", { exact: true }),
    ).toHaveValue("3");
    await host
      .getByLabel("Selected mission", { exact: true })
      .selectOption("3");
    for (const client of clients)
      await expect(
        client.page.getByLabel("Selected mission", { exact: true }),
      ).toHaveValue("3");
    for (const client of clients)
      await client.page.getByRole("button", { name: "Mark ready" }).click();
    await expect(
      host.getByRole("button", { name: "Start expedition", exact: true }),
    ).toBeEnabled();
    // Fleet changes are authoritative room settings and invalidate readiness.
    await host.getByLabel("Boat variant", { exact: true }).selectOption("2");
    for (const client of clients) {
      await expect(
        client.page.getByLabel("Boat variant", { exact: true }),
      ).toHaveValue("2");
      await expect(
        client.page.getByRole("button", { name: "Mark ready" }),
      ).toBeVisible();
    }
    await expect(
      host.getByRole("button", { name: "Start expedition", exact: true }),
    ).toBeDisabled();
    for (const client of clients)
      await client.page.getByRole("button", { name: "Mark ready" }).click();
    await expect(
      host.getByRole("button", { name: "Start expedition", exact: true }),
    ).toBeEnabled();
    // Changing the operation invalidates the whole team's ready check.
    await host
      .getByLabel("Selected mission", { exact: true })
      .selectOption("4");
    for (const client of clients)
      await expect(
        client.page.getByRole("button", { name: "Mark ready" }),
      ).toBeVisible();
    await expect(
      host.getByRole("button", { name: "Start expedition", exact: true }),
    ).toBeDisabled();
    await host.getByRole("button", { name: "Remove Crew 4 from room" }).click();
    await expect(clients[3].page.getByRole("alert")).toContainText("removed");
    await expect(host.locator(".mp-player-row")).toHaveCount(3);
    await host.getByRole("button", { name: "Leave room", exact: true }).click();
    await expect(
      clients[1].page.getByRole("button", {
        name: "Start expedition",
        exact: true,
      }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    for (const client of clients) await leaveIfConnected(client.page);
    await Promise.all(clients.map((client) => client.context.close()));
  }
});

test("quick match excludes private rooms and finds an open public crew", async ({
  browser,
}) => {
  test.setTimeout(60000);
  const host = await rescuer(browser, "Private host");
  const guest = await rescuer(browser, "Public rescuer");
  try {
    await host.page
      .getByRole("button", { name: "Create private room", exact: true })
      .click();
    await expect(
      host.page.getByRole("heading", { name: "Your rescue crew." }),
    ).toBeVisible();
    await guest.page.getByRole("tab", { name: "Quick match" }).click();
    await guest.page
      .getByRole("button", { name: "Find a crew", exact: true })
      .click();
    await expect(
      guest.page.getByText("No public crew is waiting yet.", { exact: true }),
    ).toBeVisible();
    await host.page
      .getByLabel("Room visibility", { exact: true })
      .selectOption("public");
    await expect(
      host.page.getByLabel("Room visibility", { exact: true }),
    ).toHaveValue("public");
    await guest.page
      .getByRole("button", { name: "Search again", exact: true })
      .click();
    await expect(
      guest.page.getByRole("heading", { name: "Your rescue crew." }),
    ).toBeVisible();
    await expect(guest.page.locator(".mp-room-code strong")).toHaveText(
      (await host.page.locator(".mp-room-code strong").textContent())!,
    );
  } finally {
    await leaveIfConnected(host.page);
    await leaveIfConnected(guest.page);
    await host.context.close();
    await guest.context.close();
  }
});
