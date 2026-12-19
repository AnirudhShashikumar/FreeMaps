import type { TokenDetails, TokenRequest } from "@ably/pubsub-device";
import { LocationTracker } from "../geolocation.ts";
import type { LocationFix, LocationState, TrackedLocation } from "../../types/location.ts";
import { CHANNEL, DEVICE, EVENT, STALE_MS, type Connection, type LocationUpdate } from "./message.ts";

export type Transmitter = { stop: (notify: boolean) => Promise<boolean>; retryGps: () => void };

export async function openTransmitter(
  code: string,
  lifetime: AbortSignal,
  handlers: {
    gps: (state: LocationState) => void;
    fix: (fix: TrackedLocation) => void;
    sent: (time: number) => void;
    connection: (connection: Connection) => void;
  },
): Promise<Transmitter> {
  if (!window.isSecureContext || !navigator.geolocation) {
    throw new Error("Open this page over HTTPS on a device that supports location.");
  }
  const [{ createClient }, initial] = await Promise.all([
    import("@ably/pubsub-device"),
    transmitterToken(code, lifetime),
  ]);
  lifetime.throwIfAborted();

  let first: TokenRequest | TokenDetails | null = initial;
  const client = createClient({
    autoConnect: false,
    queueMessages: false,
    logLevel: 0,
    clientId: DEVICE,
    authCallback(_params, callback) {
      if (first) {
        const token = first;
        first = null;
        callback(null, token);
      } else {
        void transmitterToken(code, lifetime).then(
          (token) => callback(null, token),
          () => callback("Could not renew transmitter authorization.", null),
        );
      }
    },
  });
  const channel = client.channels.get(CHANNEL);
  const broadcast = { deviceId: DEVICE, broadcastId: crypto.randomUUID(), startedAt: Date.now() } as const;
  let sequence = 0;
  let pending: LocationFix | null = null;
  let sending = false;
  let stopped = false;
  let timer: number | undefined;
  let lastAttempt = -Infinity;
  let wakeLock: WakeLockSentinel | undefined;
  let requestingWakeLock = false;

  function schedule() {
    window.clearTimeout(timer);
    if (stopped || sending || !pending || client.connection.state !== "connected" ||
        document.visibilityState !== "visible") return;
    timer = window.setTimeout(() => void flush(), Math.max(0, 1000 - (performance.now() - lastAttempt)));
  }

  async function flush() {
    if (stopped || sending || !pending || client.connection.state !== "connected" ||
        document.visibilityState !== "visible") return;
    const fix = pending;
    pending = null;
    if (Date.now() - fix.timestamp >= STALE_MS) return;
    const { latitude, longitude, accuracy, speed, heading, timestamp } = fix;
    const update: LocationUpdate = { ...broadcast, type: "location", latitude, longitude, accuracy, speed,
      heading, timestamp, sequence: ++sequence };
    lastAttempt = performance.now();
    sending = true;
    try {
      await channel.publish(EVENT, update);
      if (!stopped) handlers.sent(Date.now());
    } catch {
      if (!stopped) {
        if (!pending) pending = fix;
        handlers.connection(client.connection.state === "connected" ? "failed" : "disconnected");
      }
    } finally {
      sending = false;
      schedule();
    }
  }

  function connectionChanged() {
    if (stopped) return;
    const state = client.connection.state;
    handlers.connection(state === "connected" ? "connected" : state === "failed" ? "failed" :
      state === "disconnected" || state === "suspended" || state === "closed" ? "disconnected" : "connecting");
    schedule();
  }

  function online() {
    if (client.connection.state !== "connected") client.connect();
  }

  async function wake() {
    schedule();
    if (stopped || !navigator.wakeLock || requestingWakeLock || (wakeLock && !wakeLock.released) ||
        document.visibilityState !== "visible") return;
    requestingWakeLock = true;
    try {
      const lock = await navigator.wakeLock.request("screen");
      if (stopped || document.visibilityState !== "visible") await lock.release();
      else wakeLock = lock;
    } catch {
      // The browser can deny wake lock while on battery saver or in the background.
    } finally {
      requestingWakeLock = false;
    }
  }

  const tracker = new LocationTracker(window, document, handlers.gps, (fix) => {
    if (stopped) return;
    handlers.fix(fix);
    pending = fix.measurement;
    schedule();
  });

  async function stop(notify: boolean): Promise<boolean> {
    if (stopped) return false;
    stopped = true;
    pending = null;
    tracker.dispose();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", online);
    client.connection.off(connectionChanged);
    if (wakeLock) void wakeLock.release().catch(() => {});
    let stopTimeout: number | undefined;
    try {
      if (!notify || client.connection.state !== "connected") return false;
      const stoppedMessage = { ...broadcast, type: "stopped", timestamp: Date.now(), sequence: ++sequence };
      return await Promise.race([
        channel.publish(EVENT, stoppedMessage).then(() => true, () => false),
        new Promise<boolean>((resolve) => { stopTimeout = window.setTimeout(() => resolve(false), 1600); }),
      ]);
    } finally {
      window.clearTimeout(stopTimeout);
      client.close();
    }
  }

  client.connection.on(connectionChanged);
  window.addEventListener("online", online);
  document.addEventListener("visibilitychange", wake);
  client.connect();
  tracker.start();
  void wake();
  return { stop, retryGps: () => tracker.retry() };
}

async function transmitterToken(code: string, signal: AbortSignal): Promise<TokenRequest | TokenDetails> {
  signal.throwIfAborted();
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, 8000);
  try {
    const response = await fetch("/api/ably/token", {
      method: "POST", cache: "no-store", credentials: "omit",
      headers: { Authorization: `Bearer ${code}` },
      signal: request.signal,
    });
    if (response.status === 401) throw new Error("Incorrect transmitter access code.");
    if (response.status === 429) throw new Error("Too many attempts. Try again in one minute.");
    if (!response.ok) throw new Error("Transmitter authorization is unavailable.");
    return await response.json() as TokenRequest | TokenDetails;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}
