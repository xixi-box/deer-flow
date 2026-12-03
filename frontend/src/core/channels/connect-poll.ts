import type { ChannelConnection, ChannelProviderId } from "./types";

export const CONNECT_POLL_INTERVAL_MS = 2000;
// Fallback bind window used when the backend response omits or garbles
// `expires_in`, so a non-finite value can never produce an unbounded poll loop.
const DEFAULT_CONNECT_EXPIRES_S = 600;

export interface ConnectPollHandle {
  cancel: () => void;
}

export interface ConnectPollOptions {
  provider: ChannelProviderId;
  expiresInSeconds: number;
  /** Fetch the latest connections — the single source of truth for "connected". */
  fetchConnections: () => Promise<ChannelConnection[]>;
  /**
   * The connections that existed when this binding attempt began. A row that
   * was already connected then belongs to an earlier attempt and must not
   * complete this one.
   */
  initialConnections?: readonly ChannelConnection[];
  /** Invoked once when the provider's connection resolves to "connected". */
  onConnected: () => void;
  intervalMs?: number;
  now?: () => number;
}

/**
 * Poll the connections endpoint until this attempt's connection reports
 * `connected` or the bind window elapses. Connections that were already
 * connected at the start are ignored, so adding a second account or workspace
 * does not complete on the first existing row. Returns a handle whose
 * `cancel()` stops the loop (used to dedup repeated connects and to clean up
 * on unmount).
 *
 * Only the connections endpoint is polled; `onConnected` lets the caller refresh
 * derived provider state exactly once when the bind lands, instead of fetching
 * both endpoints on every tick.
 */
export function startConnectionPoll(
  options: ConnectPollOptions,
): ConnectPollHandle {
  const {
    provider,
    expiresInSeconds,
    fetchConnections,
    initialConnections = [],
    onConnected,
    intervalMs = CONNECT_POLL_INTERVAL_MS,
    now = Date.now,
  } = options;

  const alreadyConnected = new Set(
    initialConnections
      .filter((item) => item.status === "connected")
      .map((item) => item.id),
  );
  const expires =
    Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
      ? expiresInSeconds
      : DEFAULT_CONNECT_EXPIRES_S;
  const deadline = now() + expires * 1000;

  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelled = false;

  const cancel = () => {
    cancelled = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const schedule = () => {
    timer = setTimeout(() => {
      timer = undefined;
      if (cancelled) {
        return;
      }
      void fetchConnections()
        .then((connections) => {
          if (cancelled) {
            return;
          }
          const connected = connections.some(
            (item) =>
              item.provider === provider &&
              item.status === "connected" &&
              !alreadyConnected.has(item.id),
          );
          if (connected) {
            onConnected();
            return;
          }
          if (now() < deadline) {
            schedule();
          }
        })
        .catch(() => {
          if (!cancelled && now() < deadline) {
            schedule();
          }
        });
    }, intervalMs);
  };

  schedule();
  return { cancel };
}
