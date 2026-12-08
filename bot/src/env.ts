export interface Env {
  // -- bindings --
  DB: D1Database;
  MEDIA: R2Bucket;
  AI: Ai;

  // -- vars --
  GATEWAY_KIND: string;
  GATEWAY_URL: string;
  GATEWAY_SESSION: string;
  HEDERA_NETWORK: string;
  GREEN_AFRICA_CONTRACT_ID: string;
  GREENPOINTS_TOKEN_ID: string;
  HCS_TOPIC_ID: string;
  AI_MODEL: string;
  VOUCHER_MAX_AGE_DAYS: string;
  POINTS_PER_BOTTLE: string;
  REFERRAL_POINTS: string;

  // -- secrets --
  RVM_ROOT_SECRET: string;
  GATEWAY_API_KEY: string;
  WEBHOOK_SECRET: string;
  HEDERA_OPERATOR_ID: string;
  HEDERA_OPERATOR_KEY: string;
  ENCRYPTION_KEY: string;
  TERMII_API_KEY: string;
  TERMII_API_BASE_URL: string;
}

export const now = (): number => Math.floor(Date.now() / 1000);

export const intVar = (raw: string | undefined, fallback: number): number => {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? n : fallback;
};
