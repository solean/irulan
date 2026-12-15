// The server stamps lastOpenedAt on a successful reader load. Notify the
// library after that request completes, even if both windows stay visible.
const channelName = "irulan-reader-opened";

export function notifyReaderOpened() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage("opened");
  channel.close();
}

export function onReaderOpened(refresh: () => void) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = refresh;
  return () => channel.close();
}
