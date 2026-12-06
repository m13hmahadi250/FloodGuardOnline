/** Parse once at startup; exported for production configuration regression tests. */
export function readServerConfig(env: NodeJS.ProcessEnv = process.env) {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = Number(env[name] ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max)
      throw new Error(`${name} must be between ${min} and ${max}.`);
    return value;
  };
  const production = env.NODE_ENV === "production";
  const suppliedOrigins = env.ALLOWED_ORIGINS?.trim();
  if (production && !suppliedOrigins)
    throw new Error("Set ALLOWED_ORIGINS to the exact HTTPS frontend origins in production.");
  const allowedOrigins = [...new Set((suppliedOrigins ||
    "http://localhost:3000,http://127.0.0.1:3000,http://localhost:4173,http://127.0.0.1:4173,http://localhost:5173,http://127.0.0.1:5173")
    .split(",").map((origin) => origin.trim()).filter(Boolean))];
  if (!allowedOrigins.length)
    throw new Error("ALLOWED_ORIGINS must contain at least one exact frontend origin.");
  for (const origin of allowedOrigins) {
    let parsed: URL;
    try { parsed = new URL(origin); }
    catch { throw new Error(`Invalid origin in ALLOWED_ORIGINS: ${origin}`); }
    if (origin.includes("*") || !["http:", "https:"].includes(parsed.protocol) || parsed.origin !== origin)
      throw new Error(`ALLOWED_ORIGINS must list exact origins without wildcards, paths or trailing slashes: ${origin}`);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
    if (production && parsed.protocol !== "https:" && !loopback)
      throw new Error(`Production frontend origins must use HTTPS: ${origin}`);
  }
  const publicAddress = env.PUBLIC_ADDRESS?.trim() || undefined;
  if (publicAddress) {
    const parsed = new URL(`https://${publicAddress}`);
    const hostMatches = parsed.host === publicAddress || `${parsed.hostname}:443` === publicAddress;
    if (!hostMatches || parsed.pathname !== "/" || parsed.username || parsed.password || parsed.search || parsed.hash)
      throw new Error("PUBLIC_ADDRESS must be a public hostname with an optional port, without a URL scheme or path.");
  }
  return {
    port: integer("PORT", 2567, 1, 65535),
    host: env.HOST || "0.0.0.0",
    production,
    maxRooms: integer("MAX_ROOMS", 100, 1, 10000),
    reconnectionSeconds: integer("RECONNECT_SECONDS", 30, 1, 120),
    lobbyMinutes: integer("LOBBY_IDLE_MINUTES", 30, 1, 240),
    // Direct servers ignore caller-supplied forwarding headers. The supplied
    // Render Blueprint opts into one trusted ingress hop; keep direct access closed.
    trustProxyHops: integer("TRUST_PROXY_HOPS", 0, 0, 8),
    allowedOrigins,
    publicAddress,
  };
}

export const serverConfig = readServerConfig();

export function originAllowed(origin?: string | null): boolean {
  // Health probes and native clients have no Origin. Browser clients always do;
  // this is a browser origin boundary, not a user authentication mechanism.
  return !origin || serverConfig.allowedOrigins.includes(origin);
}
