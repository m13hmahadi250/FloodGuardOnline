import * as T from 'three';

export type SurfaceKind = 'paint' | 'metal' | 'rubber' | 'fabric' | 'deck';
const microMaps = new Map<SurfaceKind, { normal: T.DataTexture; roughness: T.DataTexture }>();

/** Small, deterministic material maps shared by fleet fittings. No external downloads. */
export function surfaceMicroMaps(kind: SurfaceKind) {
  const cached = microMaps.get(kind);
  if (cached) return cached;
  const size = 128, heights = new Float32Array(size * size);
  let seed = 19631;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const noise = random();
    heights[y * size + x] = kind === 'fabric'
      ? .5 + .17 * Math.sin(x * Math.PI / 2) * Math.cos(y * Math.PI / 2) + noise * .08
      : kind === 'deck'
        ? .5 + .09 * Math.sin(x * .9) + .04 * Math.sin(x * 2.2) + noise * .12
        : kind === 'metal'
          ? .5 + .05 * Math.sin(y * 3.1) + noise * .08
          : .5 + noise * (kind === 'rubber' ? .28 : .11);
  }
  const normals = new Uint8Array(size * size * 4), roughness = new Uint8Array(normals.length);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const dx = heights[y * size + (x + 1) % size] - heights[y * size + (x + size - 1) % size];
    const dy = heights[((y + 1) % size) * size + x] - heights[((y + size - 1) % size) * size + x];
    const strength = kind === 'fabric' ? .95 : .6;
    const n = new T.Vector3(-dx * strength, -dy * strength, 1).normalize();
    normals.set([Math.round((n.x + 1) * 127.5), Math.round((n.y + 1) * 127.5), Math.round((n.z + 1) * 127.5), 255], i);
    const v = Math.round(190 + 65 * heights[y * size + x]);
    roughness.set([v, v, v, 255], i);
  }
  const normal = new T.DataTexture(normals, size, size), rough = new T.DataTexture(roughness, size, size);
  for (const map of [normal, rough]) {
    map.userData.sharedProceduralSurface = true;
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
  }
  const result = { normal, roughness: rough };
  microMaps.set(kind, result);
  return result;
}

export function detailedMaterial(color: number, kind: SurfaceKind = 'paint', roughness = .55, metalness = .2): T.MeshPhysicalMaterial {
  const maps = surfaceMicroMaps(kind);
  const material = new T.MeshPhysicalMaterial({
    color, roughness, metalness, normalMap: maps.normal, roughnessMap: maps.roughness,
    normalScale: new T.Vector2(kind === 'fabric' ? .22 : .13, kind === 'fabric' ? .22 : .13),
    clearcoat: kind === 'paint' ? .38 : 0,
    clearcoatRoughness: .32,
    sheen: kind === 'fabric' ? .32 : 0,
    sheenRoughness: .85,
    sheenColor: new T.Color(color).lerp(new T.Color(0xffffff), .45),
  });
  material.userData.dryRoughness = roughness;
  return material;
}

/** A painted panel with accumulated lower-edge grime, fine chips and fastener streaks. */
export function weatheredPanel(color: number, salt = 1): T.MeshPhysicalMaterial {
  const material = detailedMaterial(color, 'paint', .58, .22);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#eeeeea'; c.fillRect(0, 0, 256, 256);
  const grime = c.createLinearGradient(0, 0, 0, 256);
  grime.addColorStop(0, 'rgba(66,52,34,.06)'); grime.addColorStop(.7, 'rgba(66,52,34,.04)'); grime.addColorStop(1, 'rgba(66,52,34,.45)');
  c.fillStyle = grime; c.fillRect(0, 0, 256, 256);
  let seed = 191 + salt * 71;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
  for (let i = 0; i < 420; i++) {
    const x = random() * 256, y = random() * 256;
    c.fillStyle = i % 3 ? 'rgba(69,57,42,.18)' : 'rgba(255,255,249,.38)';
    c.fillRect(x, y, .5 + random() * 5, .4 + random());
  }
  for (let i = 0; i < 12; i++) {
    const x = i * 23 + 7, y = 15 + random() * 35;
    const streak = c.createLinearGradient(0, y, 0, y + 42);
    streak.addColorStop(0, 'rgba(108,55,29,.23)'); streak.addColorStop(1, 'rgba(108,55,29,0)');
    c.fillStyle = streak; c.fillRect(x, y, 2, 42);
  }
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.wrapS = map.wrapT = T.RepeatWrapping; map.anisotropy = 4;
  material.map = map;
  return material;
}

export function planarHullUV(geometry: T.BufferGeometry, length: number, height: number): void {
  if (geometry.getAttribute('uv')) return;
  const p = geometry.getAttribute('position'), uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getZ(i) / length + .5; uv[i * 2 + 1] = p.getY(i) / height + .5; }
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
}
