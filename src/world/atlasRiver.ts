// The atlas, the rescue autoplot and the riverbanks all use the same survey in metres.
// Width is the navigable half-width. Tributaries meet at named graph junctions.
export type Point = readonly [number, number];
type Reach = { a: Point; b: Point; width: number; length: number };
const reaches: Reach[] = [];
function channel(width: number, points: Point[]) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    reaches.push({a,b,width,length:Math.hypot(b[0]-a[0], b[1]-a[1])});
  }
}
const fork: Point = [87,-230], crossroads: Point = [150,-330], east: Point = [360,-345];
channel(41, [[0,12],[35,-18],[66,-52],[87,-108],[87,-166],fork,crossroads,[223,-347],[300,-345],east]);
channel(34, [fork,[37,-245],[-8,-227],[-53,-237],[-74,-275],[-113,-293],[-149,-309],[-153,-349]]);
channel(22, [[-153,-349],[-126,-335],[-101,-350],[-81,-385],[-27,-393],[26,-367],[66,-359],[111,-376],crossroads]);
channel(24, [east,[408,-365],[455,-349],[474,-310],[460,-270],[480,-237],[496,-205],[510,-210]]);
channel(20, [east,[426,-336],[442,-309],[432,-280],[405,-285]]);
channel(26, [crossroads,[168,-383],[210,-409],[248,-399],[287,-419],[307,-462],[319,-505]]);
channel(23, [[319,-505],[343,-501],[358,-526],[337,-555],[317,-588],[274,-591],[240,-615],[255,-659]]);
// Freight uses the outer estuary. The shallow-draft launches keep their village tributaries.
export const cargoChannel: [number,number][] = [
  [87,-121],[75,-168],[37,-200],[-40,-213],[-119,-216],[-184,-237],
  [-230,-286],[-248,-360],[-249,-487],[-231,-578],[-188,-651],
  [-121,-704],[-32,-731],[62,-728],[138,-694],[194,-644],[240,-615]
];
channel(68,cargoChannel);
channel(41,[[87,-108],cargoChannel[0]]);
export function cargoKilometresLeft(x:number,z:number){
  let best=Infinity,remaining=0,tail=0;
  for(let i=cargoChannel.length-1;i>0;i--){
    const [a,b]=cargoChannel[i-1],[c,d]=cargoChannel[i], dx=c-a,dz=d-b,len=Math.hypot(dx,dz);
    const t=Math.max(0,Math.min(1,((x-a)*dx+(z-b)*dz)/(len*len)));
    const gap=Math.hypot(x-a-t*dx,z-b-t*dz);
    if(gap<best){best=gap;remaining=tail+(1-t)*len;}
    tail+=len;
  }
  return remaining/1000;
}
const key = (p: Point) => p[0]+','+p[1];
const graph = new Map<string,{p:Point; length:number}[]>();
for(const r of reaches) for(const [from,to] of [[r.a,r.b],[r.b,r.a]]) {
  const links=graph.get(key(from)) ?? [];
  links.push({p:to,length:r.length}); graph.set(key(from),links);
}
function fraction(r:Reach,x:number,z:number) {
  return Math.max(0,Math.min(1,((x-r.a[0])*(r.b[0]-r.a[0])+(z-r.a[1])*(r.b[1]-r.a[1]))/(r.length*r.length)));
}
function project(r:Reach,t:number):Point {return [r.a[0]+t*(r.b[0]-r.a[0]),r.a[1]+t*(r.b[1]-r.a[1])];}
function nearest(p:Point) {
  let best=reaches[0], distance=Infinity;
  for(const r of reaches) {
    const q=project(r,fraction(r,...p)), d=Math.hypot(p[0]-q[0],p[1]-q[1]);
    if(d<distance){best=r;distance=d;}
  }
  return {r:best, foot:project(best,fraction(best,...p))};
}
const harbourBanks = [[-153,-379,22,28],[319,-536,21,28],[255,-685,24,24],[510,-240,26,23],[405,-302,15,14]];
const lowSites = [[510,-231,22,14],[285,-640,22,17],[-60,-560,22,14],[-153,-356,12,9],[255,-665,12,9],[319,-516,14,12]];
// Signed shoreline distance becomes a sloping muddy margin, then a grassy floodplain.
export function riverLand(x:number,z:number) {
  if(z > -95) return -3;
  let edge=Infinity;
  for(const r of reaches) {
    const t=fraction(r,x,z);
    const dx=x-r.a[0]-t*(r.b[0]-r.a[0]), dz=z-r.a[1]-t*(r.b[1]-r.a[1]);
    edge=Math.min(edge,Math.sqrt(dx*dx+dz*dz)-r.width);
  }
  const ragged=edge + 1.8*Math.sin(x*.069+z*.043)+1.3*Math.cos(z*.115);
  const rise=Math.min(3.05, Math.max(-3,ragged*.23));
  let bed = Math.min(( -95-z)*.14-3, rise+Math.min(1,Math.max(0,ragged/18))*.32*Math.sin(x*.04)*Math.cos(z*.034));
  // Land fingers under the village porches connect each landing to its bank.
  for (const [cx,cz,w,h] of harbourBanks) {
    const rim=1-Math.hypot((x-cx)/w,(z-cz)/h);
    if(rim>-.35) bed=Math.max(bed, Math.min(1.12,rim*6.5));
  }
  // Low-lying relief sites must remain above the surrounding earth.
  for (const [cx,cz,w,h] of lowSites) {
    const v=Math.hypot((x-cx)/w,(z-cz)/h);
    if(v<1.5) bed=Math.min(bed, .78+Math.max(0,v-1)*5);
  }
  return bed;
}
// Project both ends onto reaches. Connecting each projection to BOTH adjacent
// junctions avoids a route jumping backwards as the boat crosses a branch.
export function riverRoute(from:Point,to:Point):Point[] {
  const start=nearest(from), goal=nearest(to);
  if(start.r===goal.r) return [from,start.foot,goal.foot,to];
  const costs=new Map<string,number>(), prev=new Map<string,Point>();
  const pending:Point[]=[];
  const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  for(const p of [start.r.a,start.r.b]){costs.set(key(p),distance(start.foot,p));pending.push(p);}
  while(pending.length){
    pending.sort((a,b)=>costs.get(key(b))!-costs.get(key(a))!);
    const p=pending.pop()!;
    for(const n of graph.get(key(p))!){
      const cost=costs.get(key(p))!+n.length;
      if(cost<(costs.get(key(n.p))??Infinity)){costs.set(key(n.p),cost);prev.set(key(n.p),p);pending.push(n.p);}
    }
  }
  const best=[goal.r.a,goal.r.b].sort((a,b)=>(costs.get(key(a))!+distance(a,goal.foot))-(costs.get(key(b))!+distance(b,goal.foot)))[0];
  const path:Point[]=[best];
  while(prev.has(key(path[0])))path.unshift(prev.get(key(path[0]))!);
  return [from,start.foot,...path,goal.foot,to];
}
export const terminals = {launch:[87,-108],family:[-153,-349],bridge:[319,-505],clinic:[255,-659],school:[510,-210],char:[405,-285],anchor:[240,-615]} as const;
export function itinerary(id:number):Point[] {
  const t=terminals;
  const stops=([[],[t.launch,t.family,t.school],[t.launch,t.family,t.clinic,t.school],[t.launch,t.family,t.clinic],[t.launch,t.family,t.bridge,t.char,t.school],[t.launch,t.anchor,t.char,t.bridge,t.school],[t.launch,t.family,t.bridge,t.char,t.school]][id]??[]);
  return stops.slice(1).flatMap((stop,i)=>id===5 && i===0 ? [t.launch,...cargoChannel] : riverRoute(stops[i], stop));
}

// Older checkpoints may sit on land after the lake has become a winding channel.
export function safeWaterPoint(x:number,z:number):Point {
  if(!Number.isFinite(x) || !Number.isFinite(z))return terminals.launch;
  if(riverLand(x,z)<-.45) return [x,z];
  return nearest([x,z]).foot;
}

