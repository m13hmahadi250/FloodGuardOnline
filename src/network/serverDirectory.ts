import { PROTOCOL_VERSION } from '../../shared/networkTypes';
import { normalizeServerAddress } from './serverAddress';

export interface ServerRegion { id: string; name: string; url: string; }
export interface ServerProbe { region: ServerRegion; rttMs: number | null; available: boolean; error?: string; }

/** Optional operator-provided regional endpoints. No hosted service is implied
 * by this directory; every entry must be deployed and allow the frontend origin. */
export function parseServerDirectory(raw: string | undefined, pageProtocol: string): ServerRegion[] {
  if (!raw?.trim()) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); }
  catch { throw new Error('VITE_MULTIPLAYER_SERVERS must be a JSON array of {id,name,url} entries.'); }
  if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 8)
    throw new Error('Configure one to eight multiplayer regions, or omit the optional directory.');
  const ids = new Set<string>(), urls = new Set<string>();
  return parsed.map((value: unknown) => {
    if (!value || typeof value !== 'object') throw new Error('Each region needs an id, name and URL.');
    const region = value as Partial<ServerRegion>;
    if (typeof region.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,31}$/i.test(region.id) ||
      typeof region.name !== 'string' || !region.name.trim() || region.name.trim().length > 48 || typeof region.url !== 'string')
      throw new Error('Each region needs a short unique id, a display name and a complete server URL.');
    const url = normalizeServerAddress(region.url, pageProtocol);
    if (ids.has(region.id) || urls.has(url)) throw new Error('Multiplayer regions must have unique ids and URLs.');
    ids.add(region.id); urls.add(url);
    return { id: region.id, name: region.name.trim(), url };
  });
}

export function serverHealthUrl(address: string): string {
  const url = new URL(address);
  url.protocol = url.protocol === 'wss:' || url.protocol === 'https:' ? 'https:' : 'http:';
  url.pathname = url.pathname.replace(/\/+$/, '') + '/health';
  return url.toString();
}

/** Measure actual health-request round trips, with bounded concurrency and time.
 * This is a selection hint, not a measurement of in-game WS RTT or a latency guarantee.
 * Keep a joined room pinned to its original region; probing never moves a session. */
export async function probeServerDirectory(regions: readonly ServerRegion[], options: {
  timeoutMs?: number; samples?: number; signal?: AbortSignal;
} = {}): Promise<{ selected: ServerRegion | null; results: ServerProbe[] }> {
  if (regions.length > 8) throw new Error('Probe at most eight multiplayer regions.');
  const timeoutMs = Math.max(100, Math.min(10000, options.timeoutMs ?? 2500));
  const samples = Math.max(1, Math.min(3, Math.floor(options.samples ?? 2)));
  const results = await Promise.all(regions.map(async region => {
    const timings: number[] = [];
    try {
      for (let i = 0; i < samples; i++) {
        const controller = new AbortController();
        const abort = () => controller.abort(options.signal?.reason);
        options.signal?.addEventListener('abort', abort, { once: true });
        if (options.signal?.aborted) abort();
        const timer = setTimeout(() => controller.abort(new Error('Region check timed out.')), timeoutMs);
        try {
          const start = performance.now();
          const response = await fetch(serverHealthUrl(region.url), {
            method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', signal: controller.signal,
          });
          if (!response.ok) throw new Error(`Health check returned HTTP ${response.status}.`);
          const body = await response.json();
          if (!body?.ok || body.game !== 'Flood Guard' || body.protocolVersion !== PROTOCOL_VERSION)
            throw new Error('This server is unavailable or uses a different Flood Guard version.');
          timings.push(performance.now() - start);
        } finally {
          clearTimeout(timer); options.signal?.removeEventListener('abort', abort);
        }
      }
      timings.sort((a, b) => a - b);
      const middle = Math.floor(timings.length / 2);
      const median = timings.length % 2 ? timings[middle] : (timings[middle - 1] + timings[middle]) / 2;
      return { region, available: true, rttMs: Math.round(median) } satisfies ServerProbe;
    } catch (error) {
      return { region, available: false, rttMs: null, error: options.signal?.aborted ? 'Region check cancelled.' :
        error instanceof Error ? error.message : 'Region could not be reached.' } satisfies ServerProbe;
    }
  }));
  const available = results.filter(result => result.available && result.rttMs !== null).sort((a, b) => a.rttMs! - b.rttMs!);
  return { selected: available[0]?.region ?? null, results };
}
