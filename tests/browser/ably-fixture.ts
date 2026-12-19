import { randomUUID } from "node:crypto";
import { expect, type BrowserContext, type WebSocketRoute } from "@playwright/test";
import { CHANNEL, DEVICE, EVENT } from "../../src/lib/broadcast/message.ts";

// The production clients and token route run normally. This fixture replaces Ably's remote
// token exchange and wire service, including channel restrictions and the one-message rewind.
export function ablyFixture() {
  type Access = { clientId: string; capability: string; publish: boolean };
  type WireMessage = { name: string; data: string; encoding: string; timestamp?: number; clientId?: string; id?: string };
  const issued = new Map<string, Access>();
  const viewers = new Set<WebSocketRoute>();
  const requests: { rewind?: string }[] = [];
  let latest: WireMessage | undefined;
  let messages = 0;

  function deliver(socket: WebSocketRoute, update: WireMessage) {
    socket.send(JSON.stringify({ action: 15, channel: CHANNEL, messages: [update] }));
  }

  async function install(context: BrowserContext) {
    await context.route(/^https:\/\/[^/]*ably\.(?:io|net)\/keys\/[^/]+\/requestToken/, async (route) => {
      const request = route.request();
      const headers = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": request.headers()["access-control-request-headers"] ?? "*",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      const { clientId, capability, ttl, mac } = request.postDataJSON();
      const publish = clientId === DEVICE;
      expect(mac).toBeTruthy();
      expect(JSON.parse(capability)).toEqual({ [CHANNEL]: [publish ? "publish" : "message-subscribe"] });
      const token = randomUUID();
      issued.set(token, { clientId, capability, publish });
      const now = Date.now();
      await route.fulfill({ headers, json: { token, clientId, capability, issued: now, expires: now + ttl } });
    });
    await context.routeWebSocket(/^wss:\/\/[^/]*ably\.(?:io|net)\//, (socket) => {
      const url = new URL(socket.url());
      const access = issued.get(url.searchParams.get("access_token") ?? "");
      if (!access) {
        socket.send(JSON.stringify({ action: 9, error: { statusCode: 401, code: 40140, message: "Unauthorized fixture connection" } }));
        return;
      }
      const id = randomUUID();
      socket.send(JSON.stringify({
        action: 4, connectionId: id,
        connectionDetails: { connectionKey: id, clientId: access.clientId, maxIdleInterval: 30_000 },
      }));
      socket.onClose(() => { viewers.delete(socket); });
      socket.onMessage((raw) => {
        const frame = JSON.parse(raw.toString());
        if (frame.action === 10) {
          expect(frame.channel).toBe(CHANNEL);
          expect(access.publish).toBe(false);
          expect(frame.flags & (1 << 18)).toBeTruthy();
          requests.push(frame.params ?? {});
          viewers.add(socket);
          socket.send(JSON.stringify({ action: 11, channel: CHANNEL, channelSerial: "fixture:0", flags: 1 << 18 }));
          if (latest && frame.params?.rewind === "1") deliver(socket, latest);
        } else if (frame.action === 15) {
          expect(access.publish).toBe(true);
          expect(frame.channel).toBe(CHANNEL);
          socket.send(JSON.stringify({ action: 1, msgSerial: frame.msgSerial, count: 1 }));
          for (const update of frame.messages as WireMessage[]) {
            expect(update.name).toBe(EVENT);
            latest = { ...update, clientId: access.clientId, id: `fixture:${++messages}`, timestamp: Date.now() };
            for (const viewer of viewers) deliver(viewer, latest);
          }
        } else if (frame.action === 7) {
          viewers.delete(socket);
          socket.send(JSON.stringify({ action: 8 }));
        }
      });
    });
  }

  return {
    install, requests,
    latest: () => latest ? JSON.parse(latest.data) as Record<string, unknown> : undefined,
    async disconnectViewers() {
      await Promise.all([...viewers].map((socket) => socket.close({ code: 1012 })));
    },
  };
}
