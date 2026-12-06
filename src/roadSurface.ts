/**
 * Creates muddy sections along the road and returns a position test. The physics loop queries exactly the patches that the player can see.
 * Referenced by: relief.ts.
 */
import * as T from 'three';

// A deterministic local texture shared by mud strips. Alpha feathers the
// verge into the existing asphalt and the two dark ruts follow the road UVs.
// Restrict rolling grades to rural stretches; terminal ramps and depot yards stay level.
export function roadRise(z:number, level:number) {
  const t=(z-305)/195;
  if(t<=0 || t>=1) return 0;
  return Math.sin(Math.PI*t)**2 * (.12+level*.026) * (.6+.4*Math.cos(t*Math.PI*(10+level)));
}
export function addMud(scene:T.Scene, roadX:(z:number)=>number, level:number, half:number) {
  const strips=[{z:360+level*9,length:105+level*4,offset:0}];
  if(level>=3) strips.push({z:160,length:62+level*4,offset:0});
  const w = 192,
    h = 384,
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!,
    im = ctx.createImageData(w, h);
  let seed = 8321;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const u = x / w,
        v = y / h,
        n = seed / 4294967296;
      const groove = Math.exp(-Math.pow((Math.abs(u - 0.5) - 0.24) * 29, 2));
      const edge = Math.min(u, 1 - u, v, 1 - v) * 11 + 0.1 * Math.sin(y * 0.09 + x * 0.05);
      const shade = 5 * Math.sin(y * 0.11 + u * 6) + 20 * n - 20 * groove;
      const i = 4 * (x + y * w);
      im.data.set([92 + shade, 72 + shade, 49 + shade, Math.max(0, Math.min(1, edge)) * 235], i);
    }
  ctx.putImageData(im, 0, 0);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  const material = new T.MeshStandardMaterial({
    map,
    transparent: true,
    depthWrite: false,
    roughness: 0.58,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  // Align the visual patch with the road centre at this section.
  for (const strip of strips) {
    const g = new T.PlaneGeometry(half*2+6, strip.length, 10, 40);
    g.rotateX(-Math.PI / 2);
    const attr = g.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      const z = strip.z + attr.getZ(i);
      attr.setXYZ(i, roadX(z) + strip.offset + attr.getX(i), roadRise(z,level)+1.43+.046*(.5+.5*Math.sin(z*1.8))+.03*Math.cos(attr.getX(i)*2.4+z*.83), z);
    }
    g.computeVertexNormals();g.computeBoundingSphere();
    const mesh = new T.Mesh(g, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
  // Shallow sheets of standing water share the approach to each muddy stretch.
  const waterMat=new T.MeshStandardMaterial({color:0x718e81,roughness:.18,transparent:true,opacity:.72});
  for(const strip of strips){
    const z=strip.z-strip.length*.5-16;
    const geometry=new T.PlaneGeometry(half*1.7,24,6,12);
    geometry.rotateX(-Math.PI/2);
    const points=geometry.getAttribute('position');
    for(let i=0;i<points.count;i++){
      const dz=points.getZ(i), at=z+dz;
      const edge=Math.sqrt(Math.max(.005,1-(dz/12)**2));
      points.setXYZ(i,roadX(at)+points.getX(i)*edge,1.36+roadRise(at,level),at);
    }
    geometry.computeVertexNormals();
    const pool=new T.Mesh(geometry,waterMat);
    scene.add(pool);
  }
  return (x: number, z: number) =>
    strips.some(s=>((z-(s.z-s.length*.5-16))/12)**2+((x-roadX(z))/(half*.85))**2<1) ||
    strips.some((s) => Math.abs(z - s.z) < s.length / 2 && Math.abs(x - roadX(z) - s.offset) < half+3);
}
