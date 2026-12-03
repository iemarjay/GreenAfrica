import type { Env } from "./env";
import type { Gateway, InboundMessage } from "./gateway";

/**
 * Inbound media lands in R2.
 *
 * The gateway holds attachments on the Docker host's disk, which is neither
 * durable nor reachable from anywhere else. Copying to R2 gives us a stable key
 * we can hand to the contract's `s3URI` field and keep for dispute evidence.
 */
const MAX_BYTES = 8 * 1024 * 1024;

const extensionFor = (mimeType: string): string =>
  ({
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "audio/ogg": "ogg",
    "video/mp4": "mp4",
    "application/pdf": "pdf",
  })[mimeType] ?? "bin";

export async function storeInboundMedia(
  env: Env,
  gateway: Gateway,
  message: InboundMessage,
): Promise<string | null> {
  if (!message.media) return null;

  try {
    const body = await gateway.fetchMedia(message.media.url);
    if (body.byteLength > MAX_BYTES) {
      console.warn("media too large, skipping", { waId: message.waId, bytes: body.byteLength });
      return null;
    }

    // Partitioned by sender and date so an operator can find one person's
    // uploads without scanning the bucket.
    const day = new Date().toISOString().slice(0, 10);
    const key = `inbound/${message.waId}/${day}/${message.id.replace(/[^\w-]/g, "_")}.${extensionFor(message.media.mimeType)}`;

    await env.MEDIA.put(key, body, {
      httpMetadata: { contentType: message.media.mimeType },
      customMetadata: { waId: message.waId, messageId: message.id },
    });
    return key;
  } catch (err) {
    // Media is never load-bearing for a claim; losing it must not lose the turn.
    console.warn("media store failed", { waId: message.waId, error: String(err) });
    return null;
  }
}
