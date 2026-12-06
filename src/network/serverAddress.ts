/** Address handling shared by the connection UI and its regression tests. */
export interface PageAddress {
  protocol: string;
  hostname: string;
  host: string;
}

export function normalizeServerAddress(address: string, pageProtocol: string): string {
  if (!address?.trim()) {
    throw new Error("Online co-op is not configured for this website yet. Open Connection settings to enter the multiplayer server address.");
  }
  let url: URL;
  try { url = new URL(address.trim()); }
  catch { throw new Error("Enter a complete multiplayer server address, such as wss://your-server.onrender.com."); }
  if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol) || url.username || url.password || url.hash || url.search) {
    throw new Error("Use an HTTPS or WSS server address without credentials, a query string or a fragment.");
  }
  if (pageProtocol === "https:" && ["http:", "ws:"].includes(url.protocol)) {
    throw new Error("This page uses HTTPS. Use an HTTPS or WSS multiplayer server address.");
  }
  // Colyseus accepts HTTP URLs, but keep one canonical address for reconnect tokens.
  url.protocol = url.protocol === "https:" || url.protocol === "wss:" ? "wss:" : "ws:";
  return url.toString().replace(/\/+$/, "");
}

export function resolveServerAddress(configured: string | undefined, page: PageAddress): string {
  if (configured?.trim()) return configured.trim();
  const hostname = page.hostname.toLowerCase();
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname) ||
    /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname) || hostname.endsWith(".local");
  if (!local) return ""; // A static frontend origin is not an implicit game server.
  const host = hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname;
  return `${page.protocol === "https:" ? "wss:" : "ws:"}//${host}:2567`;
}

/** Invitations follow the current deployment unless its owner sets a canonical public URL. */
export function buildInvitationUrl(currentPage: string, publicAppUrl: string | undefined, roomCode: string, regionId?: string): string {
  const current = new URL(currentPage);
  const link = new URL(publicAppUrl?.trim() || `${current.origin}${current.pathname}`);
  if (!["http:", "https:"].includes(link.protocol) || link.username || link.password ||
    (current.protocol === "https:" && link.protocol !== "https:")) {
    throw new Error("The invitation website URL must use HTTPS without credentials.");
  }
  link.search = "";
  link.searchParams.set("room", roomCode);
  if (regionId) link.searchParams.set("region", regionId);
  link.hash = "multiplayer";
  return link.toString();
}
