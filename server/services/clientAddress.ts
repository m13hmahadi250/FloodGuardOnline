import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { serverConfig } from "../config/config";

const addresses = new WeakMap<IncomingMessage, string>();
const validIP = (value: string | undefined) => {
  const trimmed = value?.trim();
  if (!trimmed || !isIP(trimmed)) return undefined;
  return trimmed.startsWith("::ffff:") && isIP(trimmed.slice(7)) === 4
    ? trimmed.slice(7) : trimmed;
};

/** Resolve from the socket backwards through explicitly trusted ingress hops.
 * Taking the leftmost caller-controlled header would let clients evade limits. */
export function resolveClientAddress(
  remoteAddress: string | undefined,
  forwarded: string | string[] | undefined,
  trustedHops: number,
): string {
  const peer = validIP(remoteAddress) || "unknown";
  if (!Number.isInteger(trustedHops) || trustedHops < 1) return peer;
  const chain = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  if (!chain || chain.length > 2048) return peer;
  const hops = chain.split(",");
  if (hops.length < trustedHops) return peer;
  return validIP(hops[hops.length - trustedHops]) || peer;
}

/** Normalize before Colyseus builds its HTTP/WS AuthContext, so matchmaking,
 * upgrade and room-auth limits all use the same validated address. */
export function normalizeClientAddress(request: IncomingMessage): string {
  const previous = addresses.get(request);
  if (previous) return previous;
  const address = resolveClientAddress(
    request.socket.remoteAddress,
    request.headers["x-forwarded-for"],
    serverConfig.trustProxyHops,
  );
  delete request.headers["x-real-ip"];
  delete request.headers["x-client-ip"];
  request.headers["x-forwarded-for"] = address;
  // The router uses this to construct its request URL. A direct caller is not
  // allowed to choose a protocol through an untrusted forwarding header.
  if (!serverConfig.trustProxyHops) delete request.headers["x-forwarded-proto"];
  addresses.set(request, address);
  return address;
}
