#!/usr/bin/env node
/**
 * Provision an RVM.
 *
 * Derives the per-device signing key from the fleet root secret and prints the
 * environment the machine needs. The root secret stays here and on the Worker;
 * the machine only ever receives its own derived key, so a unit stolen from a
 * bus park cannot forge vouchers for the rest of the fleet.
 *
 *   node scripts/provision-device.mjs --device 7 --label "Ikeja bus park"
 *   node scripts/provision-device.mjs --new-root
 */
import { createHmac, randomBytes } from "node:crypto";

const KEY_LABEL = "greenafrica-rvm-device-v1:";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1];
};

if (args.includes("--new-root")) {
  console.log(`\nGenerated fleet root secret (store as the RVM_ROOT_SECRET Worker secret):\n`);
  console.log(`  ${randomBytes(32).toString("hex")}\n`);
  console.log("Set it with:  npx wrangler secret put RVM_ROOT_SECRET");
  console.log("Every voucher in the fleet depends on this value. Rotating it invalidates");
  console.log("every unredeemed code and every machine already in the field.\n");
  process.exit(0);
}

const deviceId = Number.parseInt(flag("device") ?? "", 10);
const root = flag("root") ?? process.env.RVM_ROOT_SECRET;
const label = flag("label") ?? "";

if (!Number.isInteger(deviceId) || deviceId < 0 || deviceId > 4095) {
  console.error("--device must be an integer 0..4095 (the field is 12 bits)");
  process.exit(1);
}
if (!root || !/^[0-9a-fA-F]{64}$/.test(root)) {
  console.error("Pass --root <64 hex chars> or set RVM_ROOT_SECRET. Generate one with --new-root.");
  process.exit(1);
}

const deviceKey = createHmac("sha256", Buffer.from(root, "hex"))
  .update(KEY_LABEL + String(deviceId))
  .digest("hex");

console.log(`
Device ${deviceId}${label ? ` — ${label}` : ""}

1. On the Pi, add to the rvm.service environment (systemd drop-in or EnvironmentFile):

   RVM_DEVICE_ID=${deviceId}
   RVM_DEVICE_KEY=${deviceKey}
   RVM_WA_NUMBER=<bot number, digits only, e.g. 2348012345678>
   RVM_STATE_DIR=/var/lib/greenafrica

   The counter file lives in RVM_STATE_DIR and must survive reboots and
   redeploys. Losing it is safe (the service skips forward) but wastes counter
   space; replacing it with an older copy is NOT safe.

2. Register the machine so deposits anchor on-chain and it can be revoked:

   npx wrangler d1 execute greenafrica --remote --command \\
     "INSERT INTO devices (device_id, label, rvm_id_hex, active, created_at)
      VALUES (${deviceId}, '${label.replace(/'/g, "''")}', '<bytes32 from registerRVM>', 1, unixepoch());"

   Without a row the machine still works and still credits recyclers - the
   signature is what authorises that. The row is what lets you call
   recordDeposit and what lets you switch it off.

3. Restart:  sudo systemctl restart rvm.service
`);
