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
   Set `NEW_OWNER` to nominate a new owner as the last step. The new owner then calls `acceptOwnership()` from their own account.

Mainnet scripts refuse to run unless `CONFIRM_MAINNET=yes` is set.

## Security model

- Only the owner and approved operators can write; users never hold keys.
- Each `sessionId` (RVM deposit or venue pickup) and each `redemptionId` can be used once, so nothing is double-counted.
- Ownership transfer is two-step (`transferOwnership` then `acceptOwnership`), so a mistyped address can't lock out the admin.
- `pause` stops deposits, pickups and redemptions.

## Venue pickups

Venues (gyms, hotels, lounges) collect bottles in a cage that Green Africa empties and weighs. `registerVenue` adds a venue; `recordPickup(venueId, sessionId, weightGrams, bottleCount, evidenceURI)` records a weighed pickup and updates the venue totals. `bottleCount` is 0 when bottles are weighed but not counted; `evidenceURI` points at the scale photo or video.
