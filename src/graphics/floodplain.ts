/**
 * floodplain.ts — river banks and the flooded land around the ghats. A table of surveyed cross-sections [x, shoreline z, depth]
 * gives bankHeight() (used by physics and camera) and bankOutlines() (used by the minimap).
 */
// The floodplain is a set of surveyed cross sections [x, front shoreline z, bank depth].
// Positive z faces the navigable water. The same interpolated banks drive boat contact and the landscape.
import * as T from 'three';
import { tropicalGrove } from './riverArt';
type Section = readonly [number, number, number];
const banks: Section[][] = [
  [[-355,-358,95],[-220,-364,85],[-165,-357,62],[-153,-353,65],[-138,-355,68],[-108,-303,60],[-95,-289,55],[-76,-291,48],[-53,-320,5]],
  [[-355,-646,260],[-138,-610,240],[-60,-557,235],[16,-549,300],[89,-492,300],[105,-478,340],[122,-482,325],[157,-554,290],[222,-668,190],[255,-663,210],[285,-636,240],[312,-643,210],[355,-706,150],[664,-704,160]],
  [[267,-554,4],[298,-530,24],[319,-515,34],[337,-520,32],[373,-543,16],[397,-558,4]],
  [[369,-317,3],[390,-307,13],[405,-293,18],[421,-297,19],[447,-309,10],[470,-294,13],[487,-253,31],[510,-222,56],[544,-215,60],[668,-204,78]],
];
const rows = [[0,-1.35],[.07,.30],[.19,.88],[.4,1.2],[.66,1.04],[.86,.56],[1,-1.35]] as const;
function slice(a:Section,b:Section,x:number) {
  const u=(x-a[0])/(b[0]-a[0]), smooth=u*u*(3-2*u);
  return [a[1]+(b[1]-a[1])*smooth, a[2]+(b[2]-a[2])*smooth];
}
// Soundings start three metres in front of each nominal shoreline and deepen toward the channel.
export function bankHeight(x:number,z:number) {
  let y=-2;
  for(const bank of banks){
    if(x<bank[0][0] || x>bank[bank.length-1][0])continue;
    for(let i=1;i<bank.length;i++){
      if(x>bank[i][0])continue;
      const [front,depth]=slice(bank[i-1],bank[i],x), v=(front+3-z)/depth;
      if(v>=0 && v<=1)for(let j=1;j<rows.length;j++){
        const [r1,h1]=rows[j], [r0,h0]=rows[j-1];
        if(v<=r1){ y=Math.max(y,h0+(h1-h0)*(v-r0)/(r1-r0)); break; }
      }
      break;
    }
  }
  return y;
}
// Precompute a simplified coastline for the minimap once, using the same cross sections.
export const bankOutlines = banks.map(bank => {
  const front: number[][] = [], back: number[][] = [];
  for(let i=1;i<bank.length;i++){
    const a=bank[i-1], b=bank[i], count=Math.ceil((b[0]-a[0])/12);
    for(let k=i===1?0:1;k<=count;k++){
      const x=a[0]+(b[0]-a[0])*k/count,[z,depth]=slice(a,b,x);
      front.push([x,z+3-depth*.06]); back.push([x,z+3-depth*.90]);
    }
  }
  return front.concat(back.reverse());
});

export function addFloodplain(scene:T.Scene) {
  const points:number[]=[], colours:number[]=[], indices:number[]=[];
  const soil=['#615443','#927855','#a59166','#84914e','#748246','#958962','#615443'].map(c=>new T.Color(c));
  const sites:T.Vector3[]=[];
  for(const bank of banks){
    const start=points.length/3;
    let col=0;
    for(let i=1;i<bank.length;i++){
      const a=bank[i-1],b=bank[i], n=Math.ceil((b[0]-a[0])/3);
      for(let k=i===1?0:1;k<=n;k++,col++){
        const x=a[0]+(b[0]-a[0])*k/n,[front,depth]=slice(a,b,x);
        for(let j=0;j<rows.length;j++){
          const [v,y]=rows[j], z=front+3-depth*v, shade=.94+.06*Math.sin(x*1.17+j*2.14);
          points.push(x,y,z);colours.push(soil[j].r*shade,soil[j].g*shade,soil[j].b*shade);
          if(j && col){const q=start+col*rows.length+j;indices.push(q-rows.length-1,q-1,q,q-rows.length-1,q,q-rows.length);}
        }
        if(col%3===0 && depth>30) sites.push(new T.Vector3(x,1.04,front+3-depth*.66));
      }
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3));geo.setAttribute('color',new T.Float32BufferAttribute(colours,3));geo.setIndex(indices);geo.computeVertexNormals();
  const ground=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,roughness:1}));ground.receiveShadow=true;scene.add(ground);
  // Small clumps mark the field boundaries with a single instanced draw call.
  const reeds=new T.InstancedMesh(new T.ConeGeometry(.22,1.15,4),new T.MeshStandardMaterial({color:0x899447}),sites.length*4);
  const stamp=new T.Object3D();
  sites.forEach((p,i)=>{for(let j=0;j<4;j++){stamp.position.set(p.x+j*.31,p.y+.3,p.z+Math.sin(i+j));stamp.scale.setScalar(.8+.16*j);stamp.rotation.z=.17*Math.sin(i+j);stamp.updateMatrix();reeds.setMatrixAt(i*4+j,stamp.matrix);}});
  scene.add(reeds);
  // Plant fruit trees and bamboo on raised plots behind the wet fringe and landing stages.
  const grove=tropicalGrove(sites.filter((_,i)=>i%3===0).map((p,i)=>({
    x:p.x,z:p.z,kind:i%4===0?'coconut':i%3===0?'mango':'bamboo',rotationY:i*2.13,scale:.82+(i%5)*.10,
  })));
  grove.position.y=1;
  scene.add(grove);
}
