// Shared, bounded gust velocity in metres per second. Local phase varies along each bank.
export function windEast(t:number,x=0,z=0,rain=0){
  return (1.8+.72*Math.sin(t*.43+x*.009)+.38*Math.sin(t*1.19+z*.013))*(1+.8*rain);
}
export function windNorth(t:number,x=0){
  return .55+.48*Math.sin(t*.31+x*.006);
}
