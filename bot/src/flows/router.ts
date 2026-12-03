import * as copy from "../copy";
import { intVar, type Env } from "../env";
import { answerFreeform, classify, classifyByRule } from "../ai/intent";
import {
  clearConversation,
  getConversation,
  setConversation,
} from "../db/conversations";
import { ensureRecycler, setDisplayName, spendableBalance } from "../db/recyclers";
import { recentClaims } from "../db/vouchers";
import { extractCode } from "../voucher";
import { handleClaim } from "./claim";
import { handleRedeemTurn, startRedeem } from "./redeem";

const RESET_WORDS = /^(help|menu|start|cancel|stop|restart)$/i;

/**
 * Decide what one inbound message means and produce the reply.
 *
 * Precedence is the interesting part:
 *   reset words > reward code > active flow > new user > intent
 *
 * A code outranks an in-progress flow because people scan the machine mid
 * conversation constantly, and dropping their reward to finish a redemption
 * prompt would be the wrong trade every time.
 */
export async function route(env: Env, waId: string, text: string): Promise<string> {
  const body = text.trim();

  if (RESET_WORDS.test(body)) {
    await clearConversation(env.DB, waId);
    const { recycler } = await ensureRecycler(env.DB, waId);
    return copy.menu(recycler.display_name);
  }

  const code = extractCode(body);
  if (code) {
    await clearConversation(env.DB, waId);
    return handleClaim(env, waId, code);
  }

  const conversation = await getConversation(env.DB, waId);
  if (conversation.state.startsWith("awaiting_redeem")) {
    return handleRedeemTurn(env, waId, body, conversation);
  }

  const { recycler, created } = await ensureRecycler(env.DB, waId);
  if (created) {
    await setConversation(env.DB, waId, "awaiting_name", {});
    return copy.welcome();
  }

  if (conversation.state === "awaiting_name") {
    const name = looksLikeName(body);
    if (name) {
      await setDisplayName(env.DB, waId, name);
      await clearConversation(env.DB, waId);
      const updated = await ensureRecycler(env.DB, waId);
      return copy.nameSet(name, updated.recycler.referral_code);
    }
    // Not a name - fall through and treat it as a normal request rather than
    // trapping someone in a prompt they did not want.
    await clearConversation(env.DB, waId);
  }

  const classification = await classify(env, body);

  switch (classification.intent) {
    case "greeting":
      return copy.menu(recycler.display_name);

    case "balance":
      return copy.balance(recycler.points, recycler.pending_points, recycler.lifetime_pet);

    case "redeem":
      return startRedeem(env, waId, classification.amount);

    case "referral":
      return copy.referral(recycler.referral_code, intVar(env.REFERRAL_POINTS, 10));

    case "history": {
      const rows = await recentClaims(env.DB, waId);
      return rows.length ? copy.historyList(rows) : copy.historyEmpty();
    }

    case "how_it_works":
      return copy.howItWorks();

    case "find_machine":
      return copy.findMachine();

    case "set_name": {
      const name = classification.name ? cleanName(classification.name) : null;
      if (!name) return copy.askName();
      await setDisplayName(env.DB, waId, name);
      const updated = await ensureRecycler(env.DB, waId);
      return copy.nameSet(name, updated.recycler.referral_code);
    }

    case "claim":
      // They said they recycled but sent no readable code.
      return copy.badCode();

    case "help":
      return copy.menu(recycler.display_name);

    default: {
      // Last resort: let the model answer, but only from facts we hand it.
      // Balances come from D1 so it cannot invent one.
      const facts = [
        `The user has ${spendableBalance(recycler)} Green Points available.`,
        `They have recycled ${recycler.lifetime_pet} bottles.`,
        "1 Green Point = 1 naira of airtime. Minimum redemption is 50 naira.",
        "Codes come from the machine screen and are 16 characters.",
      ].join("\n");
      const answer = await answerFreeform(env, body, facts);
      return answer ?? copy.genericHelp();
    }
  }
}

/**
 * Is this message a name, or a request that happens to arrive while we are
 * asking for one?
 *
 * The trap this closes: a new user's second message was being taken as their
 * name no matter what it said, so "I want airtime" became a display name and a
 * referral code, and the request itself was swallowed. Anything the rule
 * classifier recognises is a request first and a name never - nobody is called
 * "balance".
 */
export function looksLikeName(raw: string): string | null {
  if (classifyByRule(raw)) return null;
  return cleanName(raw);
}

/** Accept a plausible name and nothing else - questions are not names. */
function cleanName(raw: string): string | null {
  const trimmed = raw.trim().replace(/^(my name is|i am|im|i'm|call me)\s+/i, "");
  if (trimmed.length < 2 || trimmed.length > 40) return null;
  if (/[?]/.test(trimmed)) return null;
  if (!/^[\p{L}][\p{L}\s'.-]*$/u.test(trimmed)) return null;

  const words = trimmed.split(/\s+/);
  if (words.length > 4) return null;

  // Multi-word messages opening with a question or auxiliary word are requests
  // written without punctuation - "what is this", "can you help". Applied only
  // to multi-word input, because Will and May are names.
  if (
    words.length > 1 &&
    /^(what|who|where|when|why|how|which|can|could|do|does|did|is|are|am|was|were|shall|should|please|abeg|give|send|show|tell|help|make)$/i.test(
      words[0] ?? "",
    )
  ) {
    return null;
  }

  return words.join(" ");
}
