import { expect, test, type Locator } from "@playwright/test";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const SAN_FRANCISCO = { latitude: 37.7749, longitude: -122.4194, accuracy: 20 };

async function markerOffset(marker: Locator) {
  return marker.evaluate((dot) => {
    const box = dot.getBoundingClientRect();
    return Math.hypot(box.left + box.width / 2 - innerWidth / 2, box.top + box.height / 2 - innerHeight / 2);
  });
}

test("loads Liberty and the local worker, follows simulated browser fixes, and recenters after exploration", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(SAN_FRANCISCO);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const style = page.waitForResponse((response) => response.url() === LIBERTY && response.ok());
  const worker = context.waitForEvent("response", {
    predicate: (response) => response.url().includes("/maplibre/maplibre-gl-worker.mjs") && response.ok(),
  });
  const tile = page.waitForResponse((response) => /openfreemap\.org\/planet\/.+\.pbf/.test(response.url()) && response.ok());
  await page.goto("/");
  await Promise.all([style, worker, tile]);

  const viewport = page.getByLabel("Interactive location map");
  const marker = page.locator(".location-dot");
  const recenter = page.getByRole("button", { name: "Recenter on my location" });
  await expect(viewport).toBeVisible();
  await expect(page.getByRole("link", { name: "OpenStreetMap" })).toBeAttached();
  await expect(marker).toHaveAttribute("data-current", "true");
  await expect(recenter).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => markerOffset(marker)).toBeLessThan(5);

  await context.setGeolocation({ ...SAN_FRANCISCO, longitude: -122.41929 });
  await expect.poll(() => markerOffset(marker)).toBeLessThan(5);
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2 + 130, height / 2 + 50, { steps: 12 });
  await page.mouse.up();
  await expect(recenter).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => markerOffset(marker)).toBeGreaterThan(70);

  // Wait for drag inertia to finish before attributing any motion to a new fix.
  let restingX = Number.NaN;
  await expect.poll(async () => {
    const x = (await marker.boundingBox())!.x;
    const movement = Math.abs(x - restingX);
    restingX = x;
    return movement;
  }, { intervals: [180] }).toBeLessThan(0.1);

  await context.setGeolocation({ ...SAN_FRANCISCO, longitude: -122.4183 });
  await expect.poll(async () => (await marker.boundingBox())!.x - restingX).toBeGreaterThan(2);
  await expect(recenter).toHaveAttribute("aria-pressed", "false");

  await recenter.click();
  await expect(recenter).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => markerOffset(marker)).toBeLessThan(5);
  expect(errors).toEqual([]);
});

test.describe("mobile layout and permission", () => {
  test.use({ isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  test("fits portrait and landscape viewports and allows permission retry", async ({ page, context }) => {
    await page.setViewportSize({ width: 390, height: 730 });
    await context.grantPermissions(["geolocation"]);
    await page.addInitScript(() => {
      const nativeWatch = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      let denied = false;
      navigator.geolocation.watchPosition = (success, error, options) => {
        if (denied) return nativeWatch(success, error, options);
        denied = true;
        queueMicrotask(() => error?.({ code: 1 } as GeolocationPositionError));
        return -1;
      };
    });
    await context.setGeolocation(SAN_FRANCISCO);
    await page.goto("/");

    const recenter = page.getByRole("button", { name: "Recenter on my location" });
    const marker = page.locator(".location-dot");
    await expect(page.locator(".notice").getByText("Allow location access in your browser settings")).toBeVisible();
    await expect(marker).toHaveCount(0);
    await expect(recenter).toBeDisabled();
    await page.getByRole("button", { name: "Retry finding my location" }).click();
    await expect(marker).toHaveAttribute("data-current", "true");

    const canvas = page.getByLabel("Interactive location map");
    await expect.poll(() => canvas.boundingBox()).toMatchObject({ width: 390, height: 730 });
    await page.setViewportSize({ width: 730, height: 390 });
    await expect.poll(() => canvas.boundingBox()).toMatchObject({ width: 730, height: 390 });
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(390);
    const control = await recenter.boundingBox();
    expect(control).toMatchObject({ width: 48, height: 48 });
    expect(control!.y + control!.height).toBeLessThan(390);
  });
});

test("recovers when Liberty fails on the first attempt", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(SAN_FRANCISCO);
  await page.route(LIBERTY, (route) => route.abort("failed"), { times: 1 });
  await page.goto("/");
  const unavailable = page.locator(".notice").getByText("Map temporarily unavailable");
  await expect(unavailable).toBeVisible();
  const style = page.waitForResponse((response) => response.url() === LIBERTY && response.ok());
  await page.getByRole("button", { name: "Retry loading the map" }).click();
  await style;
  await expect(page.getByRole("link", { name: "OpenStreetMap" })).toBeAttached();
  await expect(unavailable).toBeHidden();
  await expect(page.locator(".location-dot")).toHaveCount(1);
});

test("shows a WebGL status when the browser cannot create a graphics context", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: () => null });
  });
  await page.goto("/");
  await expect(page.locator(".notice").getByText("The map needs WebGL 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Recenter on my location" })).toBeDisabled();
});
