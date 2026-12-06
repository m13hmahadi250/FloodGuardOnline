import * as T from 'three';
import type {EnvironmentSample} from '../world/environment';
// A single crossed-blade mesh for each terrace. Wind bends only the tips, in world space.
export function plantRice(scene:T.Scene,sites:T.Vector3[]){
 const clock={value:0},storm={value:0},wind={value:new T.Vector2(1,.2)};
 const mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.91});
 mat.onBeforeCompile=s=>{
   s.uniforms.cropTime=clock;s.uniforms.cropStorm=storm;s.uniforms.cropWind=wind;
   s.vertexShader='uniform float cropTime; uniform float cropStorm; uniform vec2 cropWind;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   float blade=uv.y; float gust=sin(position.x*.16+position.z*.09+cropTime*1.7);
   transformed.xz+=cropWind*blade*blade*gust*(.035+.045*cropStorm);
   transformed.z+=blade*.045*sin(position.z*.31+cropTime);`);
 };
 mat.customProgramCacheKey=()=> 'floodguard-rice-weather-v2';
 for(let i=0;i<sites.length;i+=1){
   const p=sites[i],verts:number[]=[],uv:number[]=[],rgb:number[]=[];
   for(let row=0;row<7;row++)for(let col=0;col<17;col++){
     const x=p.x+col*.53,z=p.z-row*.71,y=p.y-.03;
     for(let leaf=0;leaf<4;leaf++){
       const angle=leaf*2.09+col*.2,dx=Math.cos(angle),dz=Math.sin(angle);
       verts.push(x-dz*.043,y,z+dx*.043,x+dz*.043,y,z-dx*.043,x+dx*.3,y+.68+.12*Math.sin(col+row),z+dz*.3);
       uv.push(0,0,1,0,.5,1);rgb.push(.055,.12,.024,.09,.20,.037,.32,.43,.095);
     }
   }
   const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));geo.computeVertexNormals();
   const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;
   mesh.userData.selectFoliage=(x:number,z:number,low:boolean)=>{
     const radius=low?55:120;
     mesh.visible=(x-p.x)**2+(z-p.z)**2<radius*radius;
   };
   scene.add(mesh);
 }
 const update=(t:number,rain:number)=>{clock.value=t;storm.value=rain;};
 update.setWeather=(weather:EnvironmentSample)=>{storm.value=weather.rain;wind.value.set(weather.windX,weather.windZ);mat.roughness=.91-weather.wetness*.18;};
 return update;
}
