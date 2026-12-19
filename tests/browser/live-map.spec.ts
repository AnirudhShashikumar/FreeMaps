import { expect, test, type Locator } from "@playwright/test";
import { ablyFixture } from "./ably-fixture.ts";

const LIBERTY = "https://tiles.openfreemap.org/styles/liberty";
const GPS = { latitude: 37.7749, longitude: -122.4194, accuracy: 20 };
const CODE = "T".repeat(43);

function offset(marker: Locator) {
  return marker.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return Math.hypot(box.left + box.width / 2 - innerWidth / 2, box.top + box.height / 2 - innerHeight / 2);
  });
}

test("one authorized phone serves two viewers, rewinds, recovers, and stops", async ({ browser, baseURL }) => {
  const fixture = ablyFixture();
  const publisher = await browser.newContext({ baseURL, geolocation: GPS, permissions: ["geolocation"], reducedMotion: "reduce" });
  const viewers = await browser.newContext({ baseURL });
  try {
    await fixture.install(publisher);
    await fixture.install(viewers);
    await publisher.addInitScript(() => {
      const events = { wakes: 0, released: 0, watches: 0, clears: 0 };
      Object.defineProperty(window, "fixtureEvents", { value: events });
      Object.defineProperty(navigator, "wakeLock", { value: {
        async request() {
          events.wakes += 1;
          return { released: false, async release() { events.released += 1; } };
        },
      } });
      const watch = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      const clear = navigator.geolocation.clearWatch.bind(navigator.geolocation);
      navigator.geolocation.watchPosition = (...args) => { events.watches += 1; return watch(...args); };
      navigator.geolocation.clearWatch = (id) => { events.clears += 1; clear(id); };
    });
    await viewers.addInitScript(() => {
      const calls: string[] = [];
      Object.defineProperty(window, "geolocationCalls", { value: calls });
      for (const method of ["watchPosition", "getCurrentPosition"] as const) {
        navigator.geolocation[method] = () => { calls.push(method); throw new Error("Viewer requested GPS"); };
      }
    });
    const sender = await publisher.newPage();
    const viewer = await viewers.newPage();
    const [response] = await Promise.all([viewer.goto("/"), sender.goto("/transmit")]);
    expect(response?.headers()["permissions-policy"]).toBe("geolocation=()");
    await expect(viewer.getByText("Waiting for location")).toBeVisible();
    await expect(viewer.locator(".location-dot")).toHaveCount(0);

    const eventCounts = () => sender.evaluate(() => Reflect.get(window, "fixtureEvents"));
    await sender.getByLabel("Transmitter access code").fill("X".repeat(43));
    await sender.getByRole("button", { name: "Start Transmitting" }).click();
    await expect(sender.getByText("Incorrect transmitter access code.")).toBeVisible();
    expect(await eventCounts()).toMatchObject({ watches: 0, wakes: 0 });
    await sender.getByLabel("Transmitter access code").fill(CODE);
    await sender.getByRole("button", { name: "Start Transmitting" }).click();
    await expect(sender.getByText("Last sent")).toBeVisible();
    expect(fixture.latest()).toMatchObject(GPS);
    expect(await eventCounts()).toMatchObject({ watches: 1, wakes: 1 });

    const lateViewer = await viewers.newPage();
    await lateViewer.setViewportSize({ width: 390, height: 730 });
    await lateViewer.goto("/");
    await expect(lateViewer.getByText("GPS ±20 m")).toBeVisible();
    expect(fixture.requests.filter((options) => options.rewind === "1").length).toBeGreaterThanOrEqual(2);
    await lateViewer.setViewportSize({ width: 730, height: 390 });
    await expect.poll(() => lateViewer.getByLabel("Interactive location map").boundingBox())
      .toMatchObject({ width: 730, height: 390 });
    expect(await lateViewer.evaluate(() => document.documentElement.scrollHeight)).toBe(390);

    const marker = viewer.locator(".location-dot");
    const recenter = viewer.getByRole("button", { name: "Recenter on the rider" });
    await expect.poll(() => offset(marker)).toBeLessThan(5);
    const { width, height } = viewer.viewportSize()!;
    await viewer.mouse.move(width / 2, height / 2);
    await viewer.mouse.down();
    await viewer.mouse.move(width / 2 + 120, height / 2 + 50, { steps: 10 });
    await viewer.mouse.up();
    await expect(recenter).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => offset(marker)).toBeGreaterThan(70);
    let previousX = Number.NaN;
    await expect.poll(async () => {
      const x = (await marker.boundingBox())!.x;
      const delta = Math.abs(x - previousX);
      previousX = x;
      return delta;
    }, { intervals: [150] }).toBeLessThan(0.1);
    await marker.evaluate((element) => {
      const dot = element as HTMLElement;
      const positions = new Set<string>();
      const observer = new MutationObserver(() => positions.add(dot.style.transform));
      observer.observe(dot, { attributes: true, attributeFilter: ["style"] });
      Object.defineProperty(window, "markerAnimation", { value: { positions, observer } });
    });
    await publisher.setGeolocation({ ...GPS, longitude: -122.4190, accuracy: 8 });
    await expect(viewer.getByText("GPS ±8 m")).toBeVisible();
    await expect(lateViewer.getByText("GPS ±8 m")).toBeVisible();
    await expect.poll(() => viewer.evaluate(() => Reflect.get(window, "markerAnimation").positions.size)).toBeGreaterThan(2);
    await viewer.evaluate(() => Reflect.get(window, "markerAnimation").observer.disconnect());
    await recenter.click();
    await expect.poll(() => offset(marker)).toBeLessThan(5);

    await viewers.setOffline(true);
    await expect(viewer.getByText("Last known location")).toBeVisible();
    await expect(marker).toHaveAttribute("data-current", "false");
    await fixture.disconnectViewers();
    await viewers.setOffline(false);
    await publisher.setGeolocation({ ...GPS, longitude: -122.4188, accuracy: 5 });
    await expect(viewer.getByText("GPS ±5 m")).toBeVisible({ timeout: 20_000 });
    await expect(lateViewer.getByText("GPS ±5 m")).toBeVisible({ timeout: 20_000 });

    for (const observer of [viewer, lateViewer]) {
      expect(await observer.evaluate(() => Reflect.get(window, "geolocationCalls"))).toEqual([]);
    }
    await sender.getByRole("button", { name: "Stop Transmitting" }).click();
    await expect(viewer.getByText("Transmission stopped")).toBeVisible();
    await expect(lateViewer.getByText("Transmission stopped")).toBeVisible();
    await expect(marker).toHaveCount(0);
    expect(await eventCounts()).toMatchObject({ clears: 1, released: 1 });
    expect(fixture.latest()).toMatchObject({ type: "stopped" });
    expect(fixture.latest()).not.toHaveProperty("latitude");
  } finally {
    await Promise.all([publisher.close(), viewers.close()]);
  }
});

test("loads live Liberty tiles and the local worker, and retries a failed style request", async ({ page, context }) => {
  await page.route("**/api/ably/token?**", (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await page.route(LIBERTY, (route) => route.abort("failed"), { times: 1 });
  await page.goto("/");
  const unavailable = page.locator(".notice").getByText("Map temporarily unavailable");
  await expect(unavailable).toBeVisible();
  const style = page.waitForResponse((response) => response.url() === LIBERTY && response.ok());
  const worker = context.waitForEvent("response", {
    predicate: (response) => response.url().includes("/maplibre/maplibre-gl-worker.mjs") && response.ok(),
  });
  const tile = page.waitForResponse((response) => /openfreemap\.org\/planet\/.+\.pbf/.test(response.url()) && response.ok());
  await page.getByRole("button", { name: "Retry loading the map" }).click();
  await Promise.all([style, worker, tile]);
  await expect(page.getByRole("link", { name: "OpenStreetMap" })).toBeAttached();
  await expect(unavailable).toBeHidden();
  await expect(page.locator(".location-dot")).toHaveCount(0);
});

test("shows a WebGL status when the browser cannot create a graphics context", async ({ page }) => {
  await page.route("**/api/ably/token?**", (route) => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  await page.addInitScript(() => {
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: () => null });
  });
  await page.goto("/");
  await expect(page.getByText("The map needs WebGL 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Recenter on the rider" })).toBeDisabled();
});
