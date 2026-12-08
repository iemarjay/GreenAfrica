import { keccak_256 } from "@noble/hashes/sha3";
import {
  AccountId,
  ContractExecuteTransaction,
  ContractFunctionParameters,
  ContractId,
  Hbar,
  Status,
  TokenId,
  TokenMintTransaction,
  TopicId,
  TopicMessageSubmitTransaction,
  TransferTransaction,
} from "../lib/hedera-sdk";
import type { Env } from "../env";
import { hederaClient, parseKey, toBaseUnits } from "./client";

/**
 * `ethers.id(str)` - keccak256 of the UTF-8 bytes. The webapp derives contract
 * ids the same way, so a recycler has one identity across both.
 */
export function stringToBytes32(value: string): Uint8Array {
  return keccak_256(new TextEncoder().encode(value));
}

export interface ChainResult {
  transactionId: string;
}

/**
 * Mint Green Points to a recycler: mint into treasury, then transfer out.
 *
 * HTS has no "mint directly to account" - supply always lands with the
 * treasury first, which is also why the operator key signs both halves.
 */
export async function mintPoints(env: Env, userAccountId: string, points: number): Promise<ChainResult> {
  if (!env.GREENPOINTS_TOKEN_ID) throw new Error("GREENPOINTS_TOKEN_ID is not configured");
  if (points <= 0) throw new Error("points must be positive");

  const client = hederaClient(env);
  const tokenId = TokenId.fromString(env.GREENPOINTS_TOKEN_ID);
  const operatorId = AccountId.fromString(env.HEDERA_OPERATOR_ID);
  const operatorKey = parseKey(env.HEDERA_OPERATOR_KEY);
  const amount = toBaseUnits(points);

  const mintTx = await new TokenMintTransaction()
    .setTokenId(tokenId)
    .setAmount(amount)
    .freezeWith(client)
    .sign(operatorKey);
  const mintReceipt = await (await mintTx.execute(client)).getReceipt(client);
  if (mintReceipt.status !== Status.Success) {
    throw new Error(`token mint failed: ${mintReceipt.status.toString()}`);
  }

  const transferRes = await new TransferTransaction()
    .addTokenTransfer(tokenId, operatorId, -amount)
    .addTokenTransfer(tokenId, AccountId.fromString(userAccountId), amount)
    .execute(client);
  const transferReceipt = await transferRes.getReceipt(client);
  if (transferReceipt.status !== Status.Success) {
    // The supply is already minted and sitting in treasury. Retrying the whole
    // job would mint again, so this is deliberately a distinct failure the
    // outbox surfaces rather than something to paper over.
    throw new Error(`token transfer failed after mint: ${transferReceipt.status.toString()}`);
  }

  return { transactionId: transferRes.transactionId.toString() };
}

/**
 * Anchor the deposit on the RVM contract.
 *
 * `s3URI` is the media pointer the contract already carries; we pass the R2
 * object key for the session's frame when there is one.
 */
export async function recordDeposit(
  env: Env,
  args: {
    greenId: string;
    rvmIdHex: string;
    petCount: number;
    pointsAwarded: number;
    mediaUri: string;
    sessionId: string;
  },
): Promise<ChainResult> {
  if (!env.GREEN_AFRICA_CONTRACT_ID) throw new Error("GREEN_AFRICA_CONTRACT_ID is not configured");

  const client = hederaClient(env);
  const rvmId = hexToBytes32(args.rvmIdHex);

  const params = new ContractFunctionParameters()
    .addBytes32(stringToBytes32(args.greenId))
    .addBytes32(rvmId)
    .addUint256(args.petCount)
    .addUint256(args.pointsAwarded)
    .addString(args.mediaUri)
    .addBytes32(stringToBytes32(args.sessionId));

  const res = await new ContractExecuteTransaction()
    .setContractId(ContractId.fromString(env.GREEN_AFRICA_CONTRACT_ID))
    .setGas(400_000)
    .setMaxTransactionFee(new Hbar(5))
    .setFunction("recordDeposit", params)
    .execute(client);

  const receipt = await res.getReceipt(client);
  if (receipt.status !== Status.Success) {
    throw new Error(`recordDeposit failed: ${receipt.status.toString()}`);
  }
  return { transactionId: res.transactionId.toString() };
}

/** Hashed receipt on HCS, for third-party verification. No-op if no topic is set. */
export async function publishReceipt(env: Env, payload: unknown): Promise<ChainResult | null> {
  if (!env.HCS_TOPIC_ID) return null;
  const client = hederaClient(env);
  const body = JSON.stringify(payload);
  const digest = [...keccak_256(new TextEncoder().encode(body))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const res = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(env.HCS_TOPIC_ID))
    .setMessage(JSON.stringify({ h: digest, t: Math.floor(Date.now() / 1000) }))
    .execute(client);
  await res.getReceipt(client);
  return { transactionId: res.transactionId.toString() };
}

function hexToBytes32(hex: string): Uint8Array {
  const clean = hex.replace(/^0x/, "");
  const out = new Uint8Array(32);
  for (let i = 0; i < Math.min(32, clean.length / 2); i++) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
