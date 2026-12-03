import type { Env } from "../env";
import { type Gateway, type InboundMessage, isGroupChat, toWaId } from "./types";

/**
 * WAHA (devlikeapro/waha) adapter.
 *
 * Webhook shape:
 *   { event: "message", session: "default", payload: { id, from, body, ... } }
 * Send:
 *   POST /api/sendText  { session, chatId, text }   header: X-Api-Key
 */

interface WahaPayload {
  id?: string;
  timestamp?: number;
  from?: string;
  fromMe?: boolean;
  body?: string;
  hasMedia?: boolean;
  media?: { url?: string; mimetype?: string; filename?: string | null } | null;
}

interface WahaEvent {
  event?: string;
  session?: string;
  payload?: WahaPayload | WahaPayload[];
}

const timingSafeEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

const toHex = (buf: ArrayBuffer): string =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export class WahaGateway implements Gateway {
  readonly kind = "waha";

  constructor(private readonly env: Env) {}

  private get base(): string {
    return this.env.GATEWAY_URL.replace(/\/+$/, "");
  }

  private get session(): string {
    return this.env.GATEWAY_SESSION || "default";
  }

  async verifyWebhook(request: Request, rawBody: string): Promise<boolean> {
    const secret = this.env.WEBHOOK_SECRET;
    // Refuse rather than fall open: an unsigned webhook endpoint mints points
    // for anyone who finds the URL.
    if (!secret) return false;

    const provided = request.headers.get("x-webhook-hmac");
    if (!provided) return false;

    const algorithm = (request.headers.get("x-webhook-hmac-algorithm") ?? "sha512").toLowerCase();
    const hash = algorithm === "sha256" ? "SHA-256" : "SHA-512";

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash },
      false,
      ["sign"],
    );
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
    return timingSafeEqual(toHex(sig).toLowerCase(), provided.trim().toLowerCase());
  }

  parseWebhook(rawBody: string): InboundMessage[] {
    let event: WahaEvent;
    try {
      event = JSON.parse(rawBody) as WahaEvent;
    } catch {
      return [];
    }

    // "message" is inbound-only. "message.any" also carries our own sends, and
    // acting on those would have the bot reply to itself.
    if (event.event !== "message") return [];

    const payloads = Array.isArray(event.payload) ? event.payload : event.payload ? [event.payload] : [];

    return payloads.flatMap((p): InboundMessage[] => {
      const chatId = p.from ?? "";
      if (!chatId || p.fromMe) return [];
      // Groups are out of scope: a voucher belongs to one identity, and
      // crediting whoever pasted it into a group is the wrong answer.
      if (isGroupChat(chatId)) return [];

      const media =
        p.hasMedia && p.media?.url
          ? {
              url: p.media.url,
              mimeType: p.media.mimetype ?? "application/octet-stream",
              ...(p.media.filename ? { filename: p.media.filename } : {}),
            }
          : undefined;

      return [
        {
          id: p.id ?? `${chatId}:${p.timestamp ?? 0}`,
          waId: toWaId(chatId),
          chatId,
          text: (p.body ?? "").trim(),
          timestamp: p.timestamp ?? Math.floor(Date.now() / 1000),
          ...(media ? { media } : {}),
          isGroup: false,
          fromMe: false,
        },
      ];
    });
  }

  private async post(path: string, body: unknown): Promise<Response> {
    const res = await fetch(`${this.base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.env.GATEWAY_API_KEY,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`gateway ${path} failed: ${res.status} ${await res.text().catch(() => "")}`);
    }
    return res;
  }

  async sendText(chatId: string, text: string): Promise<void> {
    await this.post("/api/sendText", { session: this.session, chatId, text });
  }

  async markSeen(chatId: string): Promise<void> {
    // Read receipts are cosmetic; never let one fail a turn.
    await this.post("/api/sendSeen", { session: this.session, chatId }).catch(() => undefined);
  }

  async setTyping(chatId: string, on: boolean): Promise<void> {
    const path = on ? "/api/startTyping" : "/api/stopTyping";
    await this.post(path, { session: this.session, chatId }).catch(() => undefined);
  }

  async fetchMedia(url: string): Promise<ArrayBuffer> {
    const res = await fetch(url, { headers: { "x-api-key": this.env.GATEWAY_API_KEY } });
    if (!res.ok) throw new Error(`media fetch failed: ${res.status}`);
    return res.arrayBuffer();
  }
}
