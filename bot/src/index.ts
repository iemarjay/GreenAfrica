import * as copy from "./copy";
import type { Env } from "./env";
import { makeGateway } from "./gateway";
import type { Gateway, InboundMessage } from "./gateway";
import { logMessage, markEventSeen } from "./db/conversations";
import { route } from "./flows/router";
import { storeInboundMedia } from "./media";
import { drainOutbox, nightlySweep } from "./settle";

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return Response.json({ ok: true, gateway: env.GATEWAY_KIND, network: env.HEDERA_NETWORK });
    }

    if (url.pathname === "/webhook" && request.method === "POST") {
      return handleWebhook(request, env, ctx);
    }

    return new Response("Not found", { status: 404 });
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        await drainOutbox(env, 20);
        // Housekeeping is cheap and idempotent; running it every minute keeps
        // the tables from needing a separate schedule.
        await nightlySweep(env);
      })(),
    );
  },
};

async function handleWebhook(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const rawBody = await request.text();
  const gateway = makeGateway(env);

  if (!(await gateway.verifyWebhook(request, rawBody))) {
    // An unauthenticated caller here could mint points, so this is a hard 401
    // rather than anything the gateway might interpret as "retry".
    return new Response("invalid signature", { status: 401 });
  }

  const messages = gateway.parseWebhook(rawBody);

  // Acknowledge immediately. WAHA retries on a non-2xx, and a slow reply would
  // turn one deposit into several webhook deliveries of the same claim.
  ctx.waitUntil(
    (async () => {
      for (const message of messages) {
        await handleMessage(env, gateway, message).catch((err) => {
          console.error("message handling failed", {
            waId: message.waId,
            error: err instanceof Error ? err.stack : String(err),
          });
        });
      }
    })(),
  );

  return Response.json({ ok: true, accepted: messages.length });
}

async function handleMessage(env: Env, gateway: Gateway, message: InboundMessage): Promise<void> {
  // Idempotency before anything with a side effect: a retried delivery of the
  // same message id must not credit a code twice.
  if (!(await markEventSeen(env.DB, message.id))) {
    console.log("duplicate webhook delivery ignored", { id: message.id });
    return;
  }

  await gateway.markSeen(message.chatId);
  await gateway.setTyping(message.chatId, true);

  const mediaKey = await storeInboundMedia(env, gateway, message);
  await logMessage(env.DB, message.waId, "in", message.text, { mediaKey });

  let reply: string;
  try {
    reply = await route(env, message.waId, message.text);
  } catch (err) {
    console.error("route failed", {
      waId: message.waId,
      error: err instanceof Error ? err.stack : String(err),
    });
    reply = copy.somethingWentWrong();
  }

  await gateway.setTyping(message.chatId, false);
  await gateway.sendText(message.chatId, reply);
  await logMessage(env.DB, message.waId, "out", reply);

  // Try to settle immediately so the "still settling" line in the reply is
  // usually stale by the time they read it. Cron covers whatever this misses.
  await drainOutbox(env, 3).catch((err) => console.warn("inline drain failed", String(err)));
}
