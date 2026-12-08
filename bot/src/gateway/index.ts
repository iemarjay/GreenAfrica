import type { Env } from "../env";
import type { Gateway } from "./types";
import { WahaGateway } from "./waha";

export function makeGateway(env: Env): Gateway {
  switch (env.GATEWAY_KIND) {
    case "waha":
      return new WahaGateway(env);
    default:
      // Loud rather than silently dropping every message.
      throw new Error(`unknown GATEWAY_KIND: ${env.GATEWAY_KIND}`);
  }
}

export * from "./types";
