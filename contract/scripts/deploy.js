// Deploy GreenAfrica and record the result in deployments/<network>.json.
//
//   npx hardhat run scripts/deploy.js --network hedera-testnet
//   CONFIRM_MAINNET=yes npx hardhat run scripts/deploy.js --network hedera-mainnet
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;

  if (network.name === "hedera-mainnet" && process.env.CONFIRM_MAINNET !== "yes") {
    throw new Error("Refusing to deploy to mainnet without CONFIRM_MAINNET=yes");
  }

  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(`No deployer key configured for ${network.name}. See .env.example.`);
  }

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Network:  ${network.name}`);
  console.log(`Deployer: ${deployer.address}`);
  console.log(`Balance:  ${ethers.formatEther(balance)} HBAR`);

  const factory = await ethers.getContractFactory("GreenAfrica");
  const contract = await factory.deploy();
  await contract.waitForDeployment();
  const address = await contract.getAddress();
  const tx = contract.deploymentTransaction();

  console.log(`GreenAfrica deployed at ${address} (tx ${tx.hash})`);

  const record = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    address,
    deployer: deployer.address,
    txHash: tx.hash,
    deployedAt: new Date().toISOString(),
  };

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(record, null, 2) + "\n");
  console.log(`Saved deployments/${network.name}.json`);
  console.log("Next: set CONTRACT_ADDRESS and OPERATOR_ADDRESSES, then run scripts/setup.js");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
