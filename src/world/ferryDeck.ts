// Local coordinates keep the staircase attached to the vessel at any heading.
export function deckFloor(x:number,z:number,half:number,previous:number){
  const dz=z+half*.28;
  if(Math.abs(x)>6.55 || Math.abs(z)>half-.35)return null;
  let floor=1.16;
  if(Math.abs(x-4.18)<.66 && dz>=1.8 && dz<=11.4)
    floor=1.16+5.96*Math.min(1,Math.max(0,(11.4-dz)/9.6));
  if(previous>6.6 && Math.abs(dz)<=2.38){
    if(previous<9.14 && Math.abs(x)<4.4 && Math.abs(dz)<1.9)return null;
    floor=7.12;
  }
  if(previous>6.55 && x>=-5.51 && x<=-4.44 && dz>=-2.12 && dz<=2.34)
    floor=7.12+2.48*Math.min(1,Math.max(0,(2.26-dz)/3.86));
  if(previous>9.14 && Math.abs(x)<=4.73 && Math.abs(dz)<=2.15)floor=9.6;
  if(Math.abs(previous-floor)>.48)return null;
  return floor;
}
