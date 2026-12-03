import { now } from "../env";

/**
 * Multi-turn flow state. Anything the bot must remember between messages lives
 * here rather than in the model's head - the AI layer classifies intent, it
 * does not hold state.
 */
export type ConversationState =
  | "idle"
  | "awaiting_name"
  | "awaiting_redeem_amount"
  | "awaiting_redeem_phone"
  | "awaiting_redeem_confirm";

export interface Conversation {
  wa_id: string;
  state: ConversationState;
  context: Record<string, unknown>;
  last_message_at: number;
}

/** Half an hour of silence ends a flow; resuming a stale redemption is worse than restarting it. */
const FLOW_TTL_SECONDS = 30 * 60;

export async function getConversation(db: D1Database, waId: string): Promise<Conversation> {
  const row = await db
    .prepare("SELECT wa_id, state, context, last_message_at FROM conversations WHERE wa_id = ?")
    .bind(waId)
    .first<{ wa_id: string; state: string; context: string; last_message_at: number }>();

  if (!row || now() - row.last_message_at > FLOW_TTL_SECONDS) {
    return { wa_id: waId, state: "idle", context: {}, last_message_at: now() };
  }

  let context: Record<string, unknown> = {};
  try {
    context = JSON.parse(row.context) as Record<string, unknown>;
  } catch {
    context = {};
  }
  return { wa_id: waId, state: row.state as ConversationState, context, last_message_at: row.last_message_at };
}

export async function setConversation(
  db: D1Database,
  waId: string,
  state: ConversationState,
  context: Record<string, unknown> = {},
): Promise<void> {
  const ts = now();
  await db
    .prepare(
      `INSERT INTO conversations (wa_id, state, context, last_message_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(wa_id) DO UPDATE SET
         state = excluded.state,
         context = excluded.context,
         last_message_at = excluded.last_message_at,
         updated_at = excluded.updated_at`,
    )
    .bind(waId, state, JSON.stringify(context), ts, ts)
    .run();
}

export const clearConversation = (db: D1Database, waId: string) => setConversation(db, waId, "idle", {});

export async function logMessage(
  db: D1Database,
  waId: string,
  direction: "in" | "out",
  body: string | null,
  opts: { mediaKey?: string | null; intent?: string | null } = {},
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO messages (wa_id, direction, body, media_key, intent, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(waId, direction, body, opts.mediaKey ?? null, opts.intent ?? null, now())
    .run();
}

export async function recentTurns(db: D1Database, waId: string, limit = 6) {
  const res = await db
    .prepare(
      `SELECT direction, body FROM messages
        WHERE wa_id = ? AND body IS NOT NULL
        ORDER BY created_at DESC LIMIT ?`,
    )
    .bind(waId, limit)
    .all<{ direction: "in" | "out"; body: string }>();
  return (res.results ?? []).reverse();
}

/** Webhook idempotency. Returns false if this message id was already handled. */
export async function markEventSeen(db: D1Database, messageId: string): Promise<boolean> {
  try {
    await db
      .prepare("INSERT INTO processed_events (message_id, created_at) VALUES (?, ?)")
      .bind(messageId, now())
      .run();
    return true;
  } catch {
    return false;
  }
}
