require("dotenv").config();
require("@nomicfoundation/hardhat-toolbox");

// Keys come from the environment only. A missing key leaves that network
// without accounts, so local compile and test never need secrets.
const accounts = (...keys) => {
  const value = keys.map((k) => process.env[k]).find(Boolean);
  return value ? [value] : [];
};

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  paths: {
    sources: "./contracts",
  },
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: {
        enabled: true,
        runs: 1000,
      },
    },
  },
  networks: {
    "hedera-testnet": {
      url: process.env.HEDERA_TESTNET_RPC || "https://testnet.hashio.io/api",
      chainId: 296,
      // PRIVATE_KEY kept as a fallback for the original setup
      accounts: accounts("TESTNET_PRIVATE_KEY", "PRIVATE_KEY"),
    },
    "hedera-mainnet": {
      url: process.env.HEDERA_MAINNET_RPC || "https://mainnet.hashio.io/api",
      chainId: 295,
      accounts: accounts("MAINNET_PRIVATE_KEY"),
    },
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
  },
};
