import { AccountCreateTransaction, Hbar, PrivateKey, Status } from "../lib/hedera-sdk";
import type { Env } from "../env";
import { hederaClient } from "./client";
import { encryptSecret } from "./crypto";

export interface CreatedAccount {
  accountId: string;
  evmAddress: string;
  encryptedPrivateKey: string;
  transactionId: string;
}

/**
 * Create a custodial Hedera account for a recycler.
 *
 * `setMaxAutomaticTokenAssociations(-1)` is what lets Green Points land in the
 * account without the recycler ever signing an association - they are on
 * WhatsApp, not holding a wallet.
 */
export async function createRecyclerAccount(env: Env): Promise<CreatedAccount> {
  const client = hederaClient(env);
  const key = PrivateKey.generateECDSA();

  const res = await new AccountCreateTransaction()
    .setECDSAKeyWithAlias(key)
    .setInitialBalance(new Hbar(0))
    .setMaxAutomaticTokenAssociations(-1)
    .execute(client);

  const receipt = await res.getReceipt(client);
  if (receipt.status !== Status.Success || !receipt.accountId) {
    throw new Error(`account create failed: ${receipt.status.toString()}`);
  }

  return {
    accountId: receipt.accountId.toString(),
    evmAddress: `0x${key.publicKey.toEvmAddress()}`,
    encryptedPrivateKey: await encryptSecret(key.toStringDer(), env.ENCRYPTION_KEY),
    transactionId: res.transactionId.toString(),
  };
}
