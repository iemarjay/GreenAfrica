import * as copy from "../copy";
import { now, type Env } from "../env";
import { clearConversation, setConversation, type Conversation } from "../db/conversations";
import { debitPoints, getRecycler, spendableBalance } from "../db/recyclers";
import { detectNetwork, toLocal, waIdToLocal } from "../util/phone";

const MIN_NAIRA = 50;
const MAX_NAIRA = 5000;

/**
 * Airtime redemption, as a small state machine.
 *
 * Deliberately multi-turn with an explicit confirmation: this spends real
 * value, and a model misreading "500" out of a chatty sentence should never be
 * enough on its own to move it.
 */
export async function startRedeem(env: Env, waId: string, suggestedAmount?: number): Promise<string> {
  const recycler = await getRecycler(env.DB, waId);
  if (!recycler) return copy.historyEmpty();

  const available = spendableBalance(recycler);
  if (available < MIN_NAIRA) {
    // Distinguish "you have not earned enough" from "your points exist but are
    // still settling" - they need very different responses from the user.
    return recycler.pending_points > 0 && available + recycler.pending_points >= MIN_NAIRA
      ? copy.redeemPendingOnly(recycler.pending_points)
      : copy.redeemNotEnough(available);
  }

  // An amount lifted from free text is a starting point, never a decision.
  if (suggestedAmount && suggestedAmount >= MIN_NAIRA && suggestedAmount <= Math.min(MAX_NAIRA, available)) {
    await setConversation(env.DB, waId, "awaiting_redeem_phone", { amount: suggestedAmount });
    return copy.redeemAskPhone(suggestedAmount);
  }

  await setConversation(env.DB, waId, "awaiting_redeem_amount", {});
  return copy.redeemAskAmount(available);
}

export async function handleRedeemTurn(
  env: Env,
  waId: string,
  text: string,
  conversation: Conversation,
): Promise<string> {
  const body = text.trim();
  if (/^(no|cancel|stop|abort)$/i.test(body)) {
    await clearConversation(env.DB, waId);
    return copy.redeemCancelled();
  }

  switch (conversation.state) {
    case "awaiting_redeem_amount":
      return takeAmount(env, waId, body);
    case "awaiting_redeem_phone":
      return takePhone(env, waId, body, conversation);
    case "awaiting_redeem_confirm":
      return takeConfirm(env, waId, body, conversation);
    default:
      return startRedeem(env, waId);
  }
}

async function takeAmount(env: Env, waId: string, body: string): Promise<string> {
  const amount = Number.parseInt(body.replace(/[^\d]/g, ""), 10);
  if (!Number.isFinite(amount) || amount < MIN_NAIRA || amount > MAX_NAIRA) {
    return copy.redeemBadAmount();
  }

  const recycler = await getRecycler(env.DB, waId);
  const available = recycler ? spendableBalance(recycler) : 0;
  // Distinct from the below-minimum case: they know the minimum, they just
  // overreached, and telling them the minimum here reads as a non-sequitur.
  if (amount > available) return copy.redeemOverBalance(amount, available);

  await setConversation(env.DB, waId, "awaiting_redeem_phone", { amount });
  return copy.redeemAskPhone(amount);
}

async function takePhone(env: Env, waId: string, body: string, conversation: Conversation): Promise<string> {
  const amount = Number(conversation.context.amount);
  if (!Number.isFinite(amount)) return startRedeem(env, waId);

  const phone = /^same$/i.test(body.trim()) ? waIdToLocal(waId) : toLocal(body);
  const network = detectNetwork(phone);
  if (!network) return copy.redeemBadPhone();

  await setConversation(env.DB, waId, "awaiting_redeem_confirm", { amount, phone, network });
  return copy.redeemConfirm(amount, phone, network);
}

async function takeConfirm(env: Env, waId: string, body: string, conversation: Conversation): Promise<string> {
  if (!/^(yes|y|confirm|ok|okay)$/i.test(body.trim())) {
    return copy.redeemConfirm(
      Number(conversation.context.amount),
      String(conversation.context.phone),
      String(conversation.context.network),
    );
  }

  const amount = Number(conversation.context.amount);
  const phone = String(conversation.context.phone);
  const network = String(conversation.context.network);
  await clearConversation(env.DB, waId);

  // Debit first, and conditionally: the UPDATE only matches when the balance
  // still covers it, so two confirmations racing cannot both spend the points.
  const debited = await debitPoints(env.DB, waId, amount);
  if (!debited) {
    const recycler = await getRecycler(env.DB, waId);
    return copy.redeemNotEnough(recycler ? spendableBalance(recycler) : 0);
  }

  const redemptionId = `RDM-${now()}-${crypto.randomUUID().slice(0, 8)}`;
  await env.DB.prepare(
    `INSERT INTO redemptions (id, wa_id, kind, amount, points, phone, network, status, created_at, updated_at)
     VALUES (?, ?, 'airtime', ?, ?, ?, ?, 'processing', ?, ?)`,
  )
    .bind(redemptionId, waId, amount, amount, phone, network, now(), now())
    .run();

  const result = await purchaseAirtime(env, { redemptionId, waId, phone, network, amount });

  if (!result.ok) {
    // Refund, or the user has paid for nothing. This is the reason the debit
    // is a separate, reversible step rather than folded into the provider call.
    await env.DB.prepare(
      "UPDATE recyclers SET points = points + ?, updated_at = ? WHERE wa_id = ?",
    )
      .bind(amount, now(), waId)
      .run();
    await env.DB.prepare(
      "UPDATE redemptions SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ?",
    )
      .bind(result.error.slice(0, 300), now(), redemptionId)
      .run();
    return copy.redeemFailed(result.error);
  }

  await env.DB.prepare(
    "UPDATE redemptions SET status = 'completed', provider_ref = ?, updated_at = ? WHERE id = ?",
  )
    .bind(result.reference ?? null, now(), redemptionId)
    .run();

  return copy.redeemSubmitted(amount, phone);
}

type PurchaseResult = { ok: true; reference?: string } | { ok: false; error: string };

async function purchaseAirtime(
  env: Env,
  args: { redemptionId: string; waId: string; phone: string; network: string; amount: number },
): Promise<PurchaseResult> {
  if (!env.TERMII_API_KEY) return { ok: false, error: "airtime provider is not configured" };

  const base = env.TERMII_API_BASE_URL || "https://teqilla.com/api/v1";
  try {
    const res = await fetch(`${base}/bills/airtime`, {
      method: "POST",
      headers: { "content-type": "application/json", "api-key": env.TERMII_API_KEY },
      body: JSON.stringify({
        provider: args.network.toUpperCase(),
        reference: args.redemptionId,
        recipient: args.phone,
        amount: args.amount,
        meta: { uid: args.waId, name: "whatsapp" },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      data?: { reference?: string } | string;
    };

    if (res.ok && data.success) {
      const reference = typeof data.data === "object" ? data.data?.reference : undefined;
      return reference ? { ok: true, reference } : { ok: true };
    }
    return { ok: false, error: data.message ?? `provider returned ${res.status}` };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "network error" };
  }
}
