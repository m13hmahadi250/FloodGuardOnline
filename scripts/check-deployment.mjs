/** Validate deployment inputs; no website or backend hostname is hardcoded. */
export function validateDeploymentEnvironment(env) {
  if (env.VERCEL !== '1') return;
  const addresses = [];
  const single = String(env.VITE_MULTIPLAYER_URL || '').trim();
  if (single) addresses.push(single);
  const directory = String(env.VITE_MULTIPLAYER_SERVERS || '').trim();
  if (directory) {
    let regions;
    try { regions = JSON.parse(directory); } catch { throw new Error('VITE_MULTIPLAYER_SERVERS must be a JSON array of {id,name,url} regional servers.'); }
    if (!Array.isArray(regions) || regions.length < 1 || regions.length > 8) throw new Error('Configure between one and eight regional multiplayer servers.');
    const ids = new Set(), urls = new Set();
    for (const region of regions) {
      if (!region || typeof region.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(region.id) || ids.has(region.id) || typeof region.name !== 'string' || !region.name.trim() || region.name.trim().length > 48 || typeof region.url !== 'string') throw new Error('Each region needs a unique short id, display name and secure URL.');
      ids.add(region.id);
      let comparable;
      try { const url = new URL(region.url.trim()); if (url.protocol === 'https:') url.protocol = 'wss:'; comparable = url.toString().replace(/\/+$/, ''); }
      catch { throw new Error('Every regional endpoint must be a complete secure URL.'); }
      if (urls.has(comparable)) throw new Error('Regional multiplayer endpoints must be unique.');
      urls.add(comparable); addresses.push(region.url.trim());
    }
  }
  // A static single-player deployment must not depend on a running co-op host.
  // Keep checking any supplied URL (including the invitation URL) below.
  if (!addresses.length) console.warn('[Flood Guard] No public multiplayer backend configured. Building the website for single-player; set VITE_MULTIPLAYER_URL or VITE_MULTIPLAYER_SERVERS and redeploy to enable automatic online co-op connectivity. See README.md.');
  let publicApp;
  if (env.VITE_PUBLIC_APP_URL) {
    try { publicApp = new URL(env.VITE_PUBLIC_APP_URL); } catch { throw new Error('VITE_PUBLIC_APP_URL must be a valid public HTTPS website URL.'); }
    if (publicApp.protocol !== 'https:' || publicApp.username || publicApp.password || publicApp.search || publicApp.hash) throw new Error('VITE_PUBLIC_APP_URL must use HTTPS without credentials, a query or a fragment.');
  }
  for (const address of addresses) {
    let url;
    try { url = new URL(address); } catch { throw new Error('Every multiplayer endpoint must be a complete wss:// or https:// URL.'); }
    if (!['wss:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.invalid') || url.hostname.endsWith('.local') ||
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) {
      throw new Error('Every multiplayer endpoint must be a public secure backend URL without credentials, queries or fragments.');
    }
    if (publicApp && url.host === publicApp.host && url.pathname === publicApp.pathname) throw new Error('The configured multiplayer endpoint must identify the backend, not the static public website.');
  }
}
