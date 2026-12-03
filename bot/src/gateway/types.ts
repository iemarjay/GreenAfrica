/**
 * Gateway-neutral message shapes.
 *
 * Everything above this layer works in these types, so swapping WAHA for
 * Evolution API (or a bare Baileys service) is one new file implementing
 * `Gateway`, not a rewrite of the flows.
 */

export interface InboundMessage {
  /** Gateway message id. Used for webhook idempotency, so it must be stable across retries. */
  id: string;
  /** Bare MSISDN, digits only: "2348012345678". The identity everything keys on. */
  waId: string;
  /** Gateway-native chat id to reply to. Kept opaque. */
  chatId: string;
  text: string;
  timestamp: number;
  media?: InboundMedia;
  isGroup: boolean;
  fromMe: boolean;
}

export interface InboundMedia {
  url: string;
  mimeType: string;
  filename?: string;
}

export interface Gateway {
  readonly kind: string;
  /** Constant-time check that the webhook really came from our gateway. */
  verifyWebhook(request: Request, rawBody: string): Promise<boolean>;
  /** Returns [] for events we do not act on (status changes, our own echoes). */
  parseWebhook(rawBody: string): InboundMessage[];
  sendText(chatId: string, text: string): Promise<void>;
  markSeen(chatId: string): Promise<void>;
  setTyping(chatId: string, on: boolean): Promise<void>;
  /** Fetch media the gateway is holding, authenticated as us. */
  fetchMedia(url: string): Promise<ArrayBuffer>;
}

/** "2348012345678@c.us" | "+234 801 234 5678" -> "2348012345678" */
export function toWaId(raw: string): string {
  return (raw.split("@")[0] ?? raw).replace(/\D/g, "");
}

export function isGroupChat(chatId: string): boolean {
  return chatId.endsWith("@g.us");
}
