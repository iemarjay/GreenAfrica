-- GreenAfrica WhatsApp bot schema.
-- All timestamps are unix seconds (INTEGER) - D1 has no native date type and
-- integer comparison is what the indexes actually need.

-- One row per WhatsApp identity. wa_id is the bare MSISDN ("2348012345678"),
-- normalised on the way in, so the same human is one row whether the gateway
-- hands us a @c.us JID or a raw number.
CREATE TABLE recyclers (
  wa_id                 TEXT PRIMARY KEY,
  green_id              TEXT NOT NULL UNIQUE,
  display_name          TEXT,
  referral_code         TEXT NOT NULL UNIQUE,
  referred_by           TEXT,
  hedera_account_id     TEXT,
  evm_address           TEXT,
  encrypted_private_key TEXT,
  -- Mirror of the on-chain balance. Chain is authoritative; this is what lets
  -- the bot answer "how many points do I have" without a round trip, and what
  -- keeps a reply honest while the outbox is still settling.
  points                INTEGER NOT NULL DEFAULT 0,
  pending_points        INTEGER NOT NULL DEFAULT 0,
  lifetime_pet          INTEGER NOT NULL DEFAULT 0,
  onboarded_at          INTEGER,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);
CREATE INDEX idx_recyclers_referral ON recyclers(referral_code);

-- Fleet registry. The root secret alone is enough to verify a voucher; this
-- table exists so a machine can be deactivated (stolen, decommissioned)
-- without rotating the secret across every other machine in the field.
CREATE TABLE devices (
  device_id   INTEGER PRIMARY KEY,
  label       TEXT,
  location    TEXT,
  -- bytes32 the contract's registerRVM was called with.
  rvm_id_hex  TEXT,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL
);

-- The replay guard. An offline machine cannot be asked whether a code was
-- already spent, so single-use is enforced here: the primary key IS the
-- uniqueness constraint on (device, counter), and the insert is the claim.
CREATE TABLE vouchers (
  device_id   INTEGER NOT NULL,
  counter     INTEGER NOT NULL,
  code        TEXT NOT NULL,
  points      INTEGER NOT NULL,
  issued_day  INTEGER NOT NULL,
  redeemed_by TEXT NOT NULL,
  redeemed_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, counter)
);
CREATE INDEX idx_vouchers_by_user ON vouchers(redeemed_by, redeemed_at DESC);

-- Per-sender conversation state for multi-turn flows.
CREATE TABLE conversations (
  wa_id           TEXT PRIMARY KEY,
  state           TEXT NOT NULL DEFAULT 'idle',
  context         TEXT NOT NULL DEFAULT '{}',
  last_message_at INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
);

-- Recent turns: audit trail, and the short history the AI layer sees.
CREATE TABLE messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id      TEXT NOT NULL,
  direction  TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  body       TEXT,
  media_key  TEXT,
  intent     TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_messages_wa ON messages(wa_id, created_at DESC);

-- Gateway webhook idempotency. WAHA retries on non-2xx, and a retried claim
-- must not double-credit.
CREATE TABLE processed_events (
  message_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);

-- Chain work queue. The bot replies immediately and settles asynchronously:
-- Hedera finality is ~5s and Hashio/testnet can be down, neither of which
-- should turn into a failed conversation.
CREATE TABLE outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  wa_id      TEXT NOT NULL,
  payload    TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  attempts   INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  tx_id      TEXT,
  run_after  INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_outbox_pending ON outbox(status, run_after);

CREATE TABLE redemptions (
  id             TEXT PRIMARY KEY,
  wa_id          TEXT NOT NULL,
  kind           TEXT NOT NULL,
  amount         INTEGER NOT NULL,
  points         INTEGER NOT NULL,
  phone          TEXT NOT NULL,
  network        TEXT,
  status         TEXT NOT NULL,
  provider_ref   TEXT,
  failure_reason TEXT,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX idx_redemptions_user ON redemptions(wa_id, created_at DESC);

-- Fixed-window counters. This is the other half of what makes a 30-bit
-- voucher tag safe: brute force needs ~1e9 attempts and this caps a sender to
-- a handful an hour.
CREATE TABLE rate_limits (
  bucket       TEXT PRIMARY KEY,
  hits         INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL
);
