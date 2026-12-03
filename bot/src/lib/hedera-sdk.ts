/**
 * `@hashgraph/sdk` on Workers.
 *
 * The package's default entry resolves to the Node channel, which reaches the
 * network over `http2.connect`. workerd has no http2 client, so importing
 * `@hashgraph/sdk` directly bundles fine and then fails at the first request.
 *
 * The package also ships a browser build whose channel (`WebChannel`) speaks
 * gRPC-Web over plain `fetch()` against Hedera's `*-grpc.hedera.com:443`
 * endpoints. That runs on workerd unchanged - verified against testnet.
 *
 * Reaching it takes a relative path: the package's `exports` map only publishes
 * `.`, so `@hashgraph/sdk/lib/browser.js` is blocked for both bundler `alias`
 * and a plain deep import. A relative specifier bypasses `exports` entirely.
 *
 * The cost is that this file knows where node_modules lives. If the workspace
 * ever hoists (npm workspaces, pnpm), this path is the thing that breaks, and
 * it breaks loudly at build time rather than silently at runtime.
 */
// @ts-ignore - deep relative import, no adjacent types; cast below restores them.
import * as browserBuild from "../../node_modules/@hashgraph/sdk/lib/browser.js";
import type * as HederaSdk from "@hashgraph/sdk";

const sdk = browserBuild as unknown as typeof HederaSdk;

export const {
  Client,
  AccountId,
  PrivateKey,
  PublicKey,
  Hbar,
  TokenId,
  ContractId,
  TopicId,
  AccountBalanceQuery,
  AccountCreateTransaction,
  TokenMintTransaction,
  TokenBurnTransaction,
  TokenAssociateTransaction,
  TransferTransaction,
  ContractExecuteTransaction,
  ContractFunctionParameters,
  TopicMessageSubmitTransaction,
  Status,
} = sdk;

export type { Client as HederaClient } from "@hashgraph/sdk";
