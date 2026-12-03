# GreenAfrica — On-chain Core (Hedera)

A single smart contract to register Reverse Vending Machines (RVMs), record verified PET (PEP) deposits, manage **Green Points**, handle **referrals**, and log **redemptions** (airtime/data). Built for a web3-abstracted UX: **only the backend admin/operator wallet writes** on behalf of devices and users.

## Development

```bash
npm ci
npm test            # Hardhat test suite (test/GreenAfrica.test.js)
npm run coverage    # solidity-coverage report
```

Tests run on the in-memory Hardhat network and need no keys or `.env`.

## Deploying

1. Copy `.env.example` to `.env` and set the deployer key for the target network (`TESTNET_PRIVATE_KEY` or `MAINNET_PRIVATE_KEY`). Use a dedicated deployer account, never the webapp operator account, and never commit `.env`.
2. Deploy:
   ```bash
   npm run deploy:testnet
   CONFIRM_MAINNET=yes npm run deploy:mainnet
   ```
   The address and tx hash are written to `deployments/<network>.json`.
3. Grant operator roles, and optionally hand ownership to a separate owner account:
   ```bash
   CONTRACT_ADDRESS=0x... OPERATOR_ADDRESSES=0xA,0xB npm run setup:testnet
   ```
   Set `NEW_OWNER` to transfer ownership as the last step. The deployer loses admin rights after that.

Mainnet scripts refuse to run unless `CONFIRM_MAINNET=yes` is set.

## Known gaps (pending audit)

The tests pin these behaviours with `KNOWN GAP` cases so a fix shows up as a test change:

- `recordDeposit` does not reject a reused `sessionId`, so one session can be counted twice.
- `redeemPoints` does not reject a reused `redemptionId`.
- Deposits carry a bottle count but no weight, so bulk venue pickups can't be recorded accurately.
- `transferOwnership` is single-step; a typo in the new owner address loses admin control.
