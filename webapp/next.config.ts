import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit .next/standalone: a self-contained server.js plus only the traced
  // node_modules. The Docker runtime stage copies that instead of the whole
  // dependency tree, which matters on the 1 GB t4g box this deploys to.
  output: "standalone",
};

export default nextConfig;
