import type { Message, PubSubClient, RealtimeChannel } from "@ably/pubsub-device";
import { acceptMessage, CHANNEL, DEVICE, EVENT, type BroadcastMessage, type Connection } from "./message.ts";

export function subscribeToRider(
  onMessage: (message: BroadcastMessage) => void,
  onConnection: (connection: Connection) => void,
) {
  let client: PubSubClient | undefined;
  let channel: RealtimeChannel | undefined;
  let latest: BroadcastMessage | null = null;
  let disposed = false;
  let channelFailed = false;

  function receive(incoming: Message) {
    if (disposed || incoming.clientId !== DEVICE) return;
    const accepted = acceptMessage(incoming.data, latest, Date.now());
    if (!accepted) return;
    latest = accepted;
    onMessage(accepted);
  }

  function updateConnection() {
    if (disposed) return;
    const state = client?.connection.state;
    if (channel?.state === "attached") channelFailed = false;
    if (state === "failed" || channelFailed) onConnection("failed");
    else if (!navigator.onLine || state === "disconnected" || state === "suspended" || state === "closed") {
      onConnection("disconnected");
    } else {
      onConnection(state === "connected" && channel?.state === "attached" ? "connected" : "connecting");
    }
  }

  function online() {
    const state = client?.connection.state;
    if (state === "disconnected" || state === "suspended" || state === "failed") client?.connect();
    updateConnection();
  }

  async function attach(rewind: boolean) {
    if (!client || disposed) return;
    const current = client.channels.get(CHANNEL, {
      modes: ["MESSAGE_SUBSCRIBE"],
      ...(rewind ? { params: { rewind: "1" } } : {}),
    });
    channel = current;
    current.on(updateConnection);
    try {
      await current.subscribe(EVENT, receive);
      updateConnection();
    } catch {
      if (disposed) return;
      if (rewind && client.connection.state === "connected" && current.state === "failed") {
        current.off(updateConnection);
        current.unsubscribe(EVENT, receive);
        client.channels.release(CHANNEL);
        await attach(false);
      } else if (current.state === "failed" || client.connection.state === "failed") {
        channelFailed = true;
        updateConnection();
      }
    }
  }

  void import("@ably/pubsub-device").then(({ createClient }) => {
    if (disposed) return;
    client = createClient({
      authUrl: "/api/ably/token",
      authParams: { viewer: crypto.randomUUID() },
      autoConnect: false,
      logLevel: 0,
    });
    client.connection.on(updateConnection);
    client.connect();
    void attach(true).catch(() => {
      channelFailed = true;
      updateConnection();
    });
  }).catch(() => {
    channelFailed = true;
    updateConnection();
  });

  window.addEventListener("online", online);
  window.addEventListener("offline", updateConnection);
  return () => {
    disposed = true;
    window.removeEventListener("online", online);
    window.removeEventListener("offline", updateConnection);
    channel?.off(updateConnection);
    channel?.unsubscribe(EVENT, receive);
    client?.connection.off(updateConnection);
    client?.close();
  };
}
