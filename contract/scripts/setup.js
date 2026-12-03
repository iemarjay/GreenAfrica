// Post-deploy setup: grant operator roles and optionally hand ownership to a
// separate (ideally cold or multisig) owner account.
//
//   CONTRACT_ADDRESS=0x... OPERATOR_ADDRESSES=0xA,0xB \
//     npx hardhat run scripts/setup.js --network hedera-testnet
//
// Set NEW_OWNER to nominate a new owner last. Ownership is two-step: the
// deployer stays owner until NEW_OWNER calls acceptOwnership().
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;

  if (network.name === "hedera-mainnet" && process.env.CONFIRM_MAINNET !== "yes") {
    throw new Error("Refusing to change mainnet without CONFIRM_MAINNET=yes");
  }

  const address = process.env.CONTRACT_ADDRESS;
  if (!address || !ethers.isAddress(address)) {
    throw new Error("Set CONTRACT_ADDRESS to the deployed contract address");
  }

  const contract = await ethers.getContractAt("GreenAfrica", address);
  const operators = (process.env.OPERATOR_ADDRESSES || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const op of operators) {
    if (!ethers.isAddress(op)) throw new Error(`Invalid operator address: ${op}`);
    if (await contract.operators(op)) {
      console.log(`Operator already set: ${op}`);
      continue;
    }
    const tx = await contract.setOperator(op, true);
    await tx.wait();
    console.log(`Operator granted: ${op} (tx ${tx.hash})`);
  }

  const newOwner = process.env.NEW_OWNER;
  if (newOwner) {
    if (!ethers.isAddress(newOwner)) throw new Error(`Invalid NEW_OWNER: ${newOwner}`);
    const tx = await contract.transferOwnership(newOwner);
    await tx.wait();
    console.log(`Ownership transfer started to ${newOwner} (tx ${tx.hash})`);
    console.log("The new owner must call acceptOwnership() from that account to complete it.");
  }

  console.log(`Owner: ${await contract.owner()}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
