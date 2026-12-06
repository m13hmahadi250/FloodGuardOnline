// Short grass grows in clumps along the silt line. One instanced mesh per landing.
import * as T from 'three';
import {riverLand} from '../world/atlasRiver';

export function plantLandingBank(scene:T.Scene,x:number,z:number){
  const blade=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([
    -.045,0,0,.045,0,0,.026,.34,.025, -.045,0,0,.026,.34,.025,-.02,.34,.025,
    -.02,.34,.025,.026,.34,.025,.07,.64,.09
  ],3));
  blade.computeVertexNormals();
  const grass=new T.InstancedMesh(blade,new T.MeshStandardMaterial({color:0xffffff,roughness:.98,side:T.DoubleSide}),800);
  grass.name='Landing sedge';grass.userData.environmentWind=grass.userData.environmentDensity=true;
  let seed=(Math.abs(x*37+z*13)|0)+1, total=0;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  const bladePose=new T.Object3D(), color=new T.Color();
  for(let k=0;k<120;k++){
    const cx=x+(random()-.5)*48,cz=z-7-random()*24,y=riverLand(cx,cz);
    if(y<.08 || y>1.28 || Math.abs(cx-x)<6.6)continue;
    for(let n=0;n<6;n++){
      const px=cx+(random()-.5)*.65,pz=cz+(random()-.5)*.65;
      bladePose.position.set(px,riverLand(px,pz)-.09,pz);
      bladePose.rotation.set(random()*.4,random()*6.28,random()*.8-.4);
      bladePose.scale.setScalar(.65+random()*1.15);
      bladePose.updateMatrix();grass.setMatrixAt(total,bladePose.matrix);
      color.setHSL(.185+random()*.05,.25+random()*.17,.25+random()*.14);
      grass.setColorAt(total++,color);
    }
  }
  grass.count=total;grass.computeBoundingSphere();grass.receiveShadow=true;scene.add(grass);
}

// Narrow open market boat with a raised stem, plank seams and two thwart seats.
export function marketSkiff(x:number,z:number){
  const boat=new T.Group(), sections=20, positions:number[]=[], colors:number[]=[];
  const palette=['#302c24','#514434','#67573d','#3e362b'].map(c=>new T.Color(c));
  function station(i:number,side:number,level:number){
    const t=i/sections*2-1, belly=Math.pow(Math.max(0,1-t*t),.71);
    return [side*(.008+belly*(.11+level*.115)),.07+level*.105+.35*t**4,t*3.0];
  }
  for(let i=0;i<sections;i++) for(const side of [-1,1]) for(let layer=0;layer<4;layer++){
    const a=station(i,side,layer),b=station(i+1,side,layer),c=station(i+1,side,layer+1),d=station(i,side,layer+1);
    for(const point of [a,b,c,a,c,d]){positions.push(...point);const tint=palette[layer];colors.push(tint.r,tint.g,tint.b);}
  }
  const hull=new T.BufferGeometry();
  hull.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  hull.setAttribute('color',new T.Float32BufferAttribute(colors,3));hull.computeVertexNormals();
  boat.add(new T.Mesh(hull,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.82})));
  const wood=new T.MeshStandardMaterial({color:0x65513a,roughness:.9});
  for(const zz of [-1.2,.95]){const seat=new T.Mesh(new T.BoxGeometry(.95,.065,.27),wood);seat.position.set(0,.42,zz);boat.add(seat);}
  const keel=new T.Mesh(new T.BoxGeometry(.21,.07,4.35),wood);keel.position.y=.07;boat.add(keel);
  boat.rotation.y=Math.PI/2;boat.position.set(x,0,z);return boat;
}
