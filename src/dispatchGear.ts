/**
 * Builds a chapter-specific equipment case from a rounded shell, straps and a canvas label.
 * Referenced by: relief.ts, sceneManager.ts.
 */
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export function dispatchGear(chapter: number) {
  const root = new T.Group();
  const kits = ['', '', 'FLOTATION', 'TRAUMA KIT', 'THROW LINES', 'BEACONS', 'NIGHT RELIEF'];
  const shell = new T.MeshStandardMaterial({
    color: [0, 0, 0xe48a25, 0xe6ddc8, 0xc36524, 0x376661, 0x43516a][chapter],
    roughness: 0.71,
  });
  const body = new T.Mesh(new RoundedBoxGeometry(0.64, 0.3, 0.44, 3, 0.045), shell);
  body.castShadow = true;
  body.position.y = 0.15;
  root.add(body);
  const fabric = new T.MeshStandardMaterial({ color: 0x343b3b, roughness: 0.85 });
  for (const x of [-0.22, 0.22]) {
    const band = new T.Mesh(new RoundedBoxGeometry(0.045, 0.31, 0.45, 2, 0.02), fabric);
    band.position.set(x, 0.155, 0);
    root.add(band);
  }
  // Draw the chapter label in a canvas, then upload it as the case texture.
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ebe6d3';
  ctx.fillRect(0, 0, 256, 80);
  ctx.fillStyle = '#243337';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(kits[chapter] || 'SUPPLIES', 128, 51);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  const label = new T.Mesh(new T.PlaneGeometry(0.35, 0.11), new T.MeshStandardMaterial({ map: tex }));
  label.position.set(0, 0.16, 0.224);
  root.add(label);
  return root;
}
