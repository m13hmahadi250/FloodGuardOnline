/**
 * Builds the lofted boat hull and plant geometry. Batching reduces the number of draws for repeated scenery.
 * Referenced by: proceduralAssets.ts, relief.ts.
 */
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TreePlacement } from '../world/mapData';

// Loft nested sections around the keel. The raised sheer at the bow and the
// lower chine are visible from both the chase and orthographic cameras.
export function buildHull(root: T.Group, paint: T.Material, trim: T.Material, stripe: T.Material) {
  const profile = [
    [2.16, 1.16, 0.76],
    [1.6, 1.21, 0.76],
    [0.75, 1.24, 0.78],
    [-0.15, 1.21, 0.8],
    [-0.9, 1.1, 0.83],
    [-1.5, 0.91, 0.87],
    [-2.04, 0.63, 0.94],
    [-2.48, 0.32, 1.0],
    [-2.76, 0.024, 1.04],
  ];
  const outline = [
    ...profile.map(([z, w, h]) => [w, h, z]),
    ...profile
      .slice()
      .reverse()
      .map(([z, w, h]) => [-w, h, z]),
  ];
  const surface = (bands: number[][], material: T.Material) => {
    const vertices: number[] = [],
      indices: number[] = [];
    for (const [x, h, z] of outline)
      for (const [scale, height, offset] of bands)
        vertices.push(x * scale, h * height + offset, z * (0.85 + 0.15 * scale));
    const stride = bands.length;
    for (let i = 0; i < outline.length; i++)
      for (let j = 0; j < stride - 1; j++) {
        const a = i * stride + j,
          b = ((i + 1) % outline.length) * stride + j;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    const geo = new T.BufferGeometry();
    const uv: number[] = [];
    for (let i = 0; i < vertices.length; i += 3)
      uv.push((vertices[i + 2] + 2.76) / 4.92, Math.max(0, Math.min(1, vertices[i + 1])));
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    material.side = T.DoubleSide;
    const mesh = new T.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  surface(
    [
      [0.27, 0, -0.19],
      [0.81, 0.05, 0],
      [0.98, 0.72, 0],
      [1, 1, 0],
      [0.945, 1, 0],
      [0.855, 0.3, 0.04],
    ],
    paint,
  );
  surface(
    [
      [0.964, 0.58, 0],
      [0.976, 0.65, 0],
    ],
    stripe,
  );
  surface(
    [
      [1.004, 0.92, 0],
      [1.009, 0.978, 0],
      [0.994, 1.007, 0],
    ],
    trim,
  );
}

// Create a folded leaf with a raised midrib. Its curved section catches the
// key light even when viewed edge-on. Multiple blades share one draw call.
function blade(length: number, width: number, arc: number, drop: number) {
  const p: number[] = [],
    colors: number[] = [],
    idx: number[] = [];
  const steps = width < 0.12 ? 4 : width < 0.26 ? 6 : 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps,
      w = width * (0.016 + Math.sin(Math.PI * t) ** 0.8);
    for (const side of [-1, 0, 1]) {
      p.push(length * t, Math.sin(t * Math.PI) * arc - drop * t * t - Math.abs(side) * w * 0.3, side * w);
      const light = (side === 0 ? 1.16 : side < 0 ? 0.74 : 0.93) * (0.72 + 0.28 * t);
      colors.push(0.21 * light, 0.47 * light, 0.077 * light);
    }
    if (i)
      for (let j = 0; j < 2; j++) {
        const a = (i - 1) * 3 + j;
        idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const leafShapes=new Map<string,T.BufferGeometry>();
function foliage(kind: TreePlacement['kind'], coarse=false) {
  const key=kind+(coarse?'Far':'Near');
  const cached=leafShapes.get(key);
  if(cached)return cached;
  const parts: T.BufferGeometry[] = [];
  function leaf(
    l: number,
    w: number,
    arc: number,
    drop: number,
    yaw: number,
    x: number,
    y: number,
    z: number,
  ) {
    parts.push(blade(l, w, arc, drop).rotateY(yaw).translate(x, y, z));
  }
  if (kind === 'coconut') {
    for (let i = 0; i < (coarse?8:12); i++) {
      const a = i * 2.4,
        len = 3.5 + (i % 3) * 0.34,
        up = 0.72 + (i % 4) * 0.17;
      leaf(len, 0.048, up, 1.2, a, 0, 0, 0);
      for (let j = 1; j < 15; j+=coarse?3:1) {
        const t = j / 15,
          along = len * t,
          h = Math.sin(t * Math.PI) * up - 1.2 * t * t;
        for (const s of [-1, 1])
          leaf(
            0.22 + 0.86 * Math.sin(t * Math.PI) ** 0.6,
            coarse?.17:.07,
            0.06,
            0.49,
            a + s * (0.73 + 0.3 * t),
            along * Math.cos(a),
            h,
            -along * Math.sin(a),
          );
      }
    }
  } else if (kind === 'banana') {
    for (let i = 0; i < (coarse?6:10); i++)
      leaf(
        2.5 + (i % 4) * 0.25,
        0.37 + (i % 3) * 0.055,
        1.0 + (i % 3) * 0.3,
        0.35 + (i % 4) * 0.27,
        i * 2.4,
        0,
        0,
        0,
      );
  } else {
    const narrow = kind === 'bamboo';
    const count=coarse?45:300;
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996,
        v = 1 - (2 * (i + 0.5)) / count,
        r = Math.sqrt(1 - v * v) * (1 + 0.13 * Math.sin(i * 0.43));
      leaf(
        narrow ? 0.85 : 1.05,
        (narrow ? 0.095 : 0.225)*(coarse?1.9:1),
        0.16,
        0.18 + (i % 5) * 0.08,
        a + 0.42,
        Math.cos(a) * r * 2,
        v * 1.32,
        -Math.sin(a) * r * 2,
      );
    }
  }
  const out = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  leafShapes.set(key,out);
  return out;
}
export function tropicalGrove(points: (TreePlacement & {soilY?: number})[]) {
  const root = new T.Group();
  const saplings = new Map<string, (angle: number, direction: number) => void>();
  root.userData.saplings = saplings;
  const leafMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: T.DoubleSide });
  const bark = new T.MeshStandardMaterial({ color: 0x998165, roughness: 0.96 });
  bark.userData.pbrRole = 'bark';
  for (const kind of ['banana', 'coconut', 'bamboo', 'mango', 'bush'] as const) {
    const stations = points.filter((p) => p.kind === kind);
    if (!stations.length) continue;
    const height = kind === 'banana' ? 2.6 : kind === 'coconut' ? 7.5 : 5;
    const leaves = new T.InstancedMesh(foliage(kind), leafMat, stations.length);
    // Grove placement is fixed. Switch its shared crown mesh only when the observer
    // crosses a range boundary; stems, instance matrices and breakable saplings stay put.
    leaves.userData.selectFoliage=(x:number,z:number,low:boolean)=>{
      const r=low?38:108;
      const near=stations.some(p=>(p.x-x)**2+(p.z-z)**2<r*r);
      leaves.geometry=foliage(kind,!near);
    };
    const stems = new T.InstancedMesh(
      new T.CylinderGeometry(kind === 'banana' ? 0.14 : 0.18, kind === 'banana' ? 0.28 : 0.35, height, 10),
      bark,
      stations.length,
    );
    // Bend the coconut stem in local space. Its crown uses the same offset and yaw.
    const crownOffset = kind === 'coconut' ? .83 : 0;
    if(crownOffset){
      const stem = new T.CylinderGeometry(.17,.34,height,10,10);
      const coords=stem.getAttribute('position');
      for(let j=0;j<coords.count;j++){
        const t=coords.getY(j)/height+.5;
        coords.setX(j,coords.getX(j)+crownOffset*t*t);
      }
      stem.computeVertexNormals();stems.geometry.dispose();stems.geometry=stem;
    }
    const obj = new T.Object3D();
    stations.forEach((p, i) => {
      obj.scale.setScalar(p.scale);
      obj.rotation.y = p.rotationY;
      obj.position.set(p.x, (p.soilY ?? 0) + (height * p.scale) / 2, p.z);
      obj.updateMatrix();
      stems.setMatrixAt(i, obj.matrix);
      obj.position.x += Math.cos(p.rotationY)*crownOffset*p.scale;
      obj.position.z -= Math.sin(p.rotationY)*crownOffset*p.scale;
      obj.position.y = (p.soilY ?? 0) + height * p.scale;
      obj.updateMatrix();
      leaves.setMatrixAt(i, obj.matrix);
      if (kind === 'banana' || kind === 'bush') {
        saplings.set('tree_' + points.indexOf(p), (angle, direction) => {
          const axis = new T.Vector3(Math.cos(direction), 0, -Math.sin(direction));
          const tilt = new T.Quaternion().setFromAxisAngle(axis, angle);
          obj.scale.setScalar(p.scale);
          obj.rotation.set(0, p.rotationY, 0);
          obj.quaternion.premultiply(tilt);
          const yAxis = new T.Vector3(0, height * p.scale, 0).applyQuaternion(tilt);
          obj.position.set(p.x, p.soilY ?? 0, p.z).addScaledVector(yAxis, 0.5);
          obj.updateMatrix();
          stems.setMatrixAt(i, obj.matrix);
          stems.instanceMatrix.needsUpdate = true;
          obj.position.addScaledVector(yAxis, 0.5);
          obj.updateMatrix();
          leaves.setMatrixAt(i, obj.matrix);
          leaves.instanceMatrix.needsUpdate = true;
        });
      }
      leaves.setColorAt(
        i,
        new T.Color().setRGB(0.77 + 0.2 * Math.abs(Math.sin(i)), 0.83 + 0.15 * Math.abs(Math.cos(i)), 0.82),
      );
    });
    leaves.castShadow = stems.castShadow = true;
    leaves.receiveShadow = true;
    root.add(leaves, stems);
  }
  // Branches support the three-dimensional crown from every camera angle.
  // One instanced mesh covers all forked mango limbs across the grove.
  const mangoes = points.filter(p => p.kind === 'mango');
  if (mangoes.length) {
    const branches = new T.InstancedMesh(new T.CylinderGeometry(.065, .16, 1, 8), bark, mangoes.length * 5);
    const up = new T.Vector3(0, 1, 0);
    const transform = new T.Object3D();
    mangoes.forEach((tree, i) => {
      for (let fork = 0; fork < 5; fork++) {
        const angle = tree.rotationY + fork * 2.4;
        const base = new T.Vector3(tree.x, (3.15 + fork * .12) * tree.scale, tree.z);
        const limb = new T.Vector3(1.55 * Math.cos(angle), 1.7, 1.55 * Math.sin(angle)).multiplyScalar(tree.scale);
        transform.position.copy(base).addScaledVector(limb, .5);
        transform.scale.set(tree.scale, limb.length(), tree.scale);
        transform.quaternion.setFromUnitVectors(up, limb.normalize());
        transform.updateMatrix();
        branches.setMatrixAt(i * 5 + fork, transform.matrix);
      }
    });
    branches.castShadow = true;
    root.add(branches);
  }
  return root;
}

// Bake the static porch posts, stair treads and railing slats into material batches.
// Keep each house separate so the renderer can cull it independently.
export function batchHouse(house: T.Group) {
  house.updateMatrixWorld(true);
  const inverse = house.matrixWorld.clone().invert();
  const groups = new Map<T.Material, T.Mesh[]>();
  house.traverse((node) => {
    if (!(node instanceof T.Mesh) || Array.isArray(node.material) || node.material.transparent) return;
    const list = groups.get(node.material) ?? [];
    list.push(node);
    groups.set(node.material, list);
  });
  for (const [material, meshes] of groups) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((mesh) => {
      const geo = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
      return geo;
    });
    const geo = mergeGeometries(parts);
    parts.forEach((part) => part.dispose());
    if (!geo) continue;
    const batch = new T.Mesh(geo, material);
    batch.castShadow = meshes.some((mesh) => mesh.castShadow);
    batch.receiveShadow = meshes.some((mesh) => mesh.receiveShadow);
    for (const mesh of meshes) mesh.removeFromParent();
    house.add(batch);
  }
}
