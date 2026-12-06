// Locally painted steelwork. The same sheet is reused on both cargo gates.
import * as T from 'three';
import { surfaceMicroMaps } from './vehicleSurfaces';
export function cargoGateFinish(){
 const c=document.createElement('canvas');c.width=1024;c.height=192;
 const g=c.getContext('2d')!;
 const paint=g.createLinearGradient(0,0,0,192);
 paint.addColorStop(0,'#409bcc');paint.addColorStop(.14,'#1675b0');paint.addColorStop(1,'#164b79');
 g.fillStyle=paint;g.fillRect(0,0,1024,192);
 let seed=17;
 const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<1500;i++){const x=random()*1024,y=192*Math.sqrt(random());g.fillStyle=random()>.45?'rgba(99,64,39,.34)':'rgba(210,210,180,.24)';g.fillRect(x,y,1+random()*8,1+random()*2);}
 for(let x=8;x<1024;x+=128){g.fillStyle='#09406b';g.fillRect(x,0,7,192);g.fillStyle='#5795b0';g.fillRect(x+7,0,3,192);}
 g.fillStyle='#f3cd7d';g.fillRect(0,21,1024,3);g.fillRect(0,159,1024,3);
 for(const x of [190,830])for(let j=0;j<8;j++){g.save();g.translate(x,94);g.rotate(j*Math.PI/4);g.fillStyle=j%2?'#e88c5a':'#f2d287';g.beginPath();g.ellipse(0,15,7,16,0,0,2*Math.PI);g.fill();g.restore();}
 g.fillStyle='#123f60';g.fillRect(305,53,412,85);g.fillStyle='#fff0bb';g.font='bold 46px sans-serif';g.textAlign='center';g.fillText('বন্যা ত্রাণ পরিবহন',512,109,385);
 const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;
 const micro=surfaceMicroMaps('paint');map.anisotropy=4;
 return new T.MeshPhysicalMaterial({map,metalness:.22,roughness:.64,normalMap:micro.normal,normalScale:new T.Vector2(.12,.12),roughnessMap:micro.roughness,clearcoat:.28,clearcoatRoughness:.45});
}
