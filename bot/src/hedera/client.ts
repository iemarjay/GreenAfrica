import { AccountId, Client, PrivateKey } from "../lib/hedera-sdk";
import type { Env } from "../env";

/**
 * Operator-signed client for one unit of work.
 *
 * `scheduleNetworkUpdate: false` matters here: the SDK otherwise arms a 24h
 * address-book refresh timer, and a timer that outlives the request that
 * created it is exactly what workerd refuses to run I/O for. We do not need
 * address-book refresh - the client is built per job and discarded.
 */
export function hederaClient(env: Env) {
  const network = env.HEDERA_NETWORK === "mainnet" ? "mainnet" : "testnet";
  const client = new Client({ network, scheduleNetworkUpdate: false });
  client.setOperator(AccountId.fromString(env.HEDERA_OPERATOR_ID), parseKey(env.HEDERA_OPERATOR_KEY));
  return client;
}

/**
 * The operator key is ECDSA on this project, but ED25519 keys are common on
 * Hedera and a mis-set secret should fail with something readable rather than
 * a parse error deep inside a transaction.
 */
export function parseKey(raw: string) {
  const value = raw.trim();
  try {
    return PrivateKey.fromStringECDSA(value);
  } catch {
    try {
      return PrivateKey.fromStringED25519(value);
    } catch {
      throw new Error("HEDERA_OPERATOR_KEY is neither a valid ECDSA nor ED25519 private key");
    }
  }
}

/** Green Points is a 6-decimal HTS token; on-chain amounts are in base units. */
export const TOKEN_DECIMALS = 6;
export const toBaseUnits = (points: number): number => points * 10 ** TOKEN_DECIMALS;
