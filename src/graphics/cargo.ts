/**
 * Constructs cargo meshes and lifting metadata. Each item carries dimensions, mass and sling length for crane clearance and handling.
 * Referenced by: relief.ts.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { CargoKind } from '../levels';

/** Everything the crane can pick up. Local origin is the centre of the base; `top` is the lifting eye height. */
export interface Item {
  id: string;
  kind: CargoKind | 'boat';
  obj: THREE.Group;
  halfX: number;
  halfZ: number;
  height: number; // footprint half sizes and height (for clearance and support)
  sling: number; // hook -> item origin when the slings are taut
  mass: number; // tonnes, drives crane speed and the truck's weight
  label: string;
}

const tex = (text: string, bg: string, fg = '#fff', w = 256, h = 96, font = 'bold 34px sans-serif') => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = text.split('\n');
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 38));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
const std = (c: number, r = 0.7, m = 0.1) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
const rb = (w: number, h: number, d: number, r = 0.04) => new RoundedBoxGeometry(w, h, d, 2, r);

function crate(id: string, kind: CargoKind, colour: number, label: string): Item {
  const g = new THREE.Group();
  g.name = id;
  const body = new THREE.Mesh(rb(0.95, 0.78, 0.95, 0.05), std(colour, 0.6));
  body.position.y = 0.39;
  body.castShadow = true;
  g.add(body);
  for (const x of [-0.3, 0.3]) {
    const slat = new THREE.Mesh(rb(0.07, 0.8, 0.97, 0.01), std(0x2c3a40, 0.8));
    slat.position.set(x, 0.39, 0);
    g.add(slat);
  }
  const lab = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.26),
    new THREE.MeshStandardMaterial({
      map: tex(label, '#f3efe2', '#243337', 256, 96, 'bold 30px sans-serif'),
    }),
  );
  lab.position.set(0, 0.45, 0.48);
  g.add(lab);
  const lab2 = lab.clone();
  lab2.rotation.y = Math.PI;
  lab2.position.z = -0.48;
  g.add(lab2);
  const eye = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 6, 12), std(0xcfd6d8, 0.3, 0.9));
  eye.position.y = 0.82;
  g.add(eye);
  return { id, kind, obj: g, halfX: 0.48, halfZ: 0.48, height: 0.8, sling: 1.7, mass: 0.35, label };
}

function pallet(base: THREE.Group, w: number, d: number) {
  const p = new THREE.Mesh(rb(w, 0.16, d, 0.02), std(0x9a7a50, 0.9));
  p.position.y = 0.08;
  p.castShadow = true;
  base.add(p);
  for (const x of [-w / 3, 0, w / 3]) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, d * 0.98), std(0x7d6040, 0.95));
    f.position.set(x, -0.0, 0);
    f.position.y = 0.02;
    base.add(f);
  }
}

export function makeItem(kind: CargoKind | 'stretcher-bundle', n = 0): Item {
  const id = kind + n;
  switch (kind) {
    case 'lifejackets':
      return crate(id, 'lifejackets', 0xe0711c, 'LIFE\nJACKETS');
    case 'food':
      return crate(id, 'food', 0x3f7f5a, 'DRY\nFOOD');
    case 'kit': {
      const g = new THREE.Group();
      g.name = id;
      const body = new THREE.Mesh(rb(1.5, 0.8, 1.3, 0.08), std(0xe38528, 0.6));
      body.position.y = 0.4;
      body.castShadow = true;
      g.add(body);
      for (let j = 0; j < 4; j++) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.18 + j * 0.04, 0.028, 6, 24), std(0xc8b183));
        loop.rotation.x = Math.PI / 2;
        loop.position.set(-0.3, 0.82 + j * 0.0, 0);
        g.add(loop);
      }
      const st = new THREE.Mesh(rb(0.46, 0.1, 1.1, 0.03), std(0x216c5c));
      st.position.set(0.35, 0.85, 0);
      g.add(st);
      const lab = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 0.3),
        new THREE.MeshStandardMaterial({
          map: tex('ROPE + STRETCHER', '#f3efe2', '#243337', 384, 96, 'bold 30px sans-serif'),
        }),
      );
      lab.position.set(0, 0.4, 0.66);
      g.add(lab);
      return {
        id,
        kind: 'kit',
        obj: g,
        halfX: 0.75,
        halfZ: 0.65,
        height: 0.95,
        sling: 1.9,
        mass: 0.45,
        label: 'Rope and stretcher kit',
      };
    }
    case 'stretcher': {
      const g = new THREE.Group();
      g.name = id;
      const bed = new THREE.Mesh(rb(0.66, 0.085, 1.82, 0.025), std(0x216c5c));
      bed.position.y = 0.12;
      bed.castShadow = true;
      g.add(bed);
      for (const s of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.065, 2.1), std(0x354c55, 0.5, 0.5));
        pole.position.set(s * 0.34, 0.12, 0);
        g.add(pole);
      }
      const crateM = new THREE.Mesh(rb(1.1, 0.35, 1.2, 0.05), std(0xe6ddc8));
      crateM.position.set(0, 0.3, 0);
      /* carry frame */ crateM.visible = false;
      return {
        id,
        kind: 'stretcher',
        obj: g,
        halfX: 0.45,
        halfZ: 1.05,
        height: 0.3,
        sling: 1.6,
        mass: 0.06,
        label: 'Stretcher',
      };
    }
    case 'trauma':
    case 'medkit': {
      const g = new THREE.Group();
      g.name = id;
      const body = new THREE.Mesh(
        rb(0.9, 0.55, 0.6, 0.06),
        std(kind === 'trauma' ? 0xe6ddc8 : 0xe9eef0, 0.55),
      );
      body.position.y = 0.275;
      body.castShadow = true;
      g.add(body);
      const cross = new THREE.Mesh(
        new THREE.PlaneGeometry(0.34, 0.34),
        new THREE.MeshStandardMaterial({
          map: tex('+', '#e6ddc8', '#c0262b', 64, 64, 'bold 72px sans-serif'),
        }),
      );
      cross.position.set(0, 0.3, 0.31);
      g.add(cross);
      return {
        id,
        kind,
        obj: g,
        halfX: 0.46,
        halfZ: 0.32,
        height: 0.6,
        sling: 1.3,
        mass: 0.12,
        label: kind === 'trauma' ? 'Trauma supplies' : 'Medical kit',
      };
    }
    case 'lights': {
      const g = new THREE.Group();
      g.name = id;
      const body = new THREE.Mesh(rb(1.1, 0.7, 0.8, 0.06), std(0x43516a, 0.6));
      body.position.y = 0.35;
      body.castShadow = true;
      g.add(body);
      for (const x of [-0.3, 0, 0.3]) {
        const mast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8),
          std(0xcfd6d8, 0.3, 0.9),
        );
        mast.position.set(x, 0.95, 0);
        g.add(mast);
        const lamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.12, 0.12),
          new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffe0a0, emissiveIntensity: 0.4 }),
        );
        lamp.position.set(x, 1.42, 0);
        g.add(lamp);
      }
      return {
        id,
        kind: 'lights',
        obj: g,
        halfX: 0.6,
        halfZ: 0.45,
        height: 1.5,
        sling: 2.2,
        mass: 0.2,
        label: 'Portable lights',
      };
    }
    case 'generator': {
      const g = new THREE.Group();
      g.name = id;
      pallet(g, 1.5, 1.2);
      const cage = new THREE.Mesh(rb(1.3, 0.9, 1.0, 0.06), std(0xd9a220, 0.55, 0.3));
      cage.position.y = 0.66;
      cage.castShadow = true;
      g.add(cage);
      const eng = new THREE.Mesh(rb(0.9, 0.55, 0.7, 0.05), std(0x2c363a, 0.5, 0.6));
      eng.position.y = 0.6;
      g.add(eng);
      return {
        id,
        kind,
        obj: g,
        halfX: 0.75,
        halfZ: 0.6,
        height: 1.15,
        sling: 2.1,
        mass: 1.2,
        label: 'Generator',
      };
    }
    case 'fuel': {
      const g = new THREE.Group();
      g.name = id;
      pallet(g, 1.3, 1.3);
      for (const [x, z] of [
        [-0.3, -0.3],
        [0.3, -0.3],
        [-0.3, 0.3],
        [0.3, 0.3],
      ]) {
        const d = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.85, 16), std(0x1f4f8f, 0.45, 0.3));
        d.position.set(x, 0.6, z);
        d.castShadow = true;
        g.add(d);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.02, 6, 16), std(0x16365f));
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, 0.6, z);
        g.add(ring);
      }
      return {
        id,
        kind,
        obj: g,
        halfX: 0.65,
        halfZ: 0.65,
        height: 1.05,
        sling: 2.0,
        mass: 0.9,
        label: 'Fuel drums',
      };
    }
    case 'sacks':
    default: {
      const g = new THREE.Group();
      g.name = id;
      pallet(g, 1.3, 1.3);
      for (let r = 0; r < 3; r++)
        for (const [x, z] of [
          [-0.3, -0.3],
          [0.3, -0.3],
          [-0.3, 0.3],
          [0.3, 0.3],
        ]) {
          const s = new THREE.Mesh(rb(0.55, 0.22, 0.55, 0.09), std(0xd8c9a0, 0.95));
          s.position.set(x, 0.28 + r * 0.22, z);
          g.add(s);
        }
      return {
        id,
        kind: 'sacks',
        obj: g,
        halfX: 0.65,
        halfZ: 0.65,
        height: 0.95,
        sling: 1.9,
        mass: 0.6,
        label: 'Relief sacks',
      };
    }
  }
}
