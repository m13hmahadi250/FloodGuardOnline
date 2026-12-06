// Parameters for the expedition survey. Smooth cubic weights have zero slope at both ends.
export const survey={riverStart:150,riverEnd:335,docks:[[87,-108],[-153,-349],[510,-210],[319,-505],[405,-285],[255,-659]],calm:12,blend:48};
const smooth=(a:number,b:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-a)/(b-a)));return t*t*(3-2*t);};
export function exposure(x:number,z:number){
  let d=Infinity;
  for(const [a,b] of survey.docks)d=Math.min(d,Math.hypot(x-a,z-b));
  return .18+smooth(survey.calm,survey.blend,d)*(.25+.85*smooth(survey.riverStart,survey.riverEnd,x));
}
// Both material variants use the same coefficients as CPU buoyancy.
export const zoneShader=`float riverExposure(vec2 p){
float d=100000.; ${survey.docks.map(([x,z])=>'d=min(d,length(p-vec2('+x+'.0,'+z+'.0)));').join('')}
return .18+smoothstep(${survey.calm}.,${survey.blend}.,d)*(.25+.85*smoothstep(${survey.riverStart}.,${survey.riverEnd}.,p.x));}`;
export function surveyCurrent(x:number,z:number,out:{x:number;z:number}){
  const bend=1-smooth(8,60,Math.hypot(x-37,z+245)),w=exposure(x,z);
  out.x=.45*w+.95*bend;out.z=-.18*w+.32*bend;
  return out;
}
export const passengerDraft=(n:number)=>.035*Math.min(4,Math.max(0,n));
export const steeringGain=(n:number)=>1/(1+passengerDraft(n)*1.65);
