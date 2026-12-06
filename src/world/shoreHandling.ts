// The roadway mesh has a three-metre shoulder, then a 4.5 m earthen slope.
// Distance is measured from the closest active carriageway, including the detour.
export function roadSection(distance:number,half:number){
  const drop=Math.min(1,Math.max(0,(distance-half-3)/4.5));
  return {height:1.34-1.76*drop,mud:distance>half,water:drop>=.93};
}
export function craneRate(mass?:number){return mass===undefined?2.15:1/(1+mass*.25);}
// Project a circular hull probe out of a rectangular landing. Interior contacts
// select the closest face, so side swipes retain their tangential velocity.
export function pierContact(x:number,z:number,r:number,cx:number,cz:number,w:number,d:number){
  const dx=x-cx,dz=z-cz,ox=Math.max(-w/2,Math.min(w/2,dx)),oz=Math.max(-d/2,Math.min(d/2,dz));
  const ex=dx-ox,ez=dz-oz,n=Math.hypot(ex,ez);
  if(n>=r)return;
  if(n>.0001)return {nx:ex/n,nz:ez/n,depth:r-n};
  if(w/2-Math.abs(dx)<d/2-Math.abs(dz))return {nx:Math.sign(dx)||1,nz:0,depth:r+w/2-Math.abs(dx)};
  return {nx:0,nz:Math.sign(dz)||1,depth:r+d/2-Math.abs(dz)};
}
