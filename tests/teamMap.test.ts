import test from 'node:test';
import assert from 'node:assert/strict';
import {ExpeditionSimulation} from '../shared/expeditionSimulation';
import {TeamCoordinator} from '../server/services/teamCoordinator';
import {PLACES,bypassX,roadX} from '../shared/expeditionMap';
import {PLAYER_COLORS,type LobbyPlayer} from '../shared/networkTypes';
import {collectTeamMapMarkers,planTeamRoute} from '../src/network/teamMapModel';

function fixture(mission=2){
  const simulation=new ExpeditionSimulation(mission),profiles:Record<string,LobbyPlayer>={};
  for(const [index,id] of ['host','guest'].entries()){
    const player=simulation.addPlayer(id);
    profiles[id]={...player,nickname:index?'Navigator':'Harbor',role:index?'rescue':'driver',appearance:index,color:PLAYER_COLORS[index],ready:true,target:JSON.stringify(player.target)};
  }
  const coordinator=new TeamCoordinator();coordinator.sync(simulation.world,Object.values(profiles));
  return {world:simulation.world,profiles,state:coordinator.state};
}

test('expanded map uses authoritative crew, operators, cargo and task positions without modifying them',()=>{
  const {world,profiles,state}=fixture(),item=Object.values(world.items).find(item=>item.id!=='boat')!;
  Object.assign(item,{parentId:'truck',loc:'truck',x:123.25,z:456.75});
  const before=JSON.stringify({world,profiles,state}),markers=collectTeamMapMarkers(world,state,profiles,'host',1000);
  const crew=markers.find(marker=>marker.id==='crew:guest')!;
  assert.equal(crew.x,world.players.guest.x);assert.equal(crew.z,world.players.guest.z);
  assert.equal(crew.color,PLAYER_COLORS[1]);assert.match(crew.label,/Navigator/);assert.match(crew.detail,/rescue/);
  const truck=markers.find(marker=>marker.id==='vehicle:truck')!;
  assert.match(truck.detail,/Harbor.*operator/);assert.equal(truck.heading,world.vehicles.truck.heading);
  const cargo=markers.find(marker=>marker.id===`cargo:${item.id}`)!;
  assert.equal(cargo.x,123.25);assert.equal(cargo.z,456.75,'already-world-space cargo must not receive a second parent transform');
  const shelter=markers.find(marker=>marker.id==='site:school')!;
  assert.equal(shelter.x,PLACES.SCHOOL.x);assert.equal(shelter.z,PLACES.SCHOOL.z);
  assert.equal(JSON.stringify({world,profiles,state}),before);
});

test('map markers obey server expiry and identify real rescue task sites rather than invented NPC positions',()=>{
  const {world,profiles,state}=fixture();
  state.tasks.push({id:'test-rescue-site',title:'Rescue family',description:'Original pickup site',kind:'rescue',target:{kind:'npc',id:'family',label:'Family pickup site',...PLACES.A},optional:false,status:'accepted',assignedTo:'guest',suggestedRole:'rescue',progress:.5,progressLabel:'1/2 loaded or safe'});
  state.markers=[{id:'expired',kind:'danger',playerId:'host',x:10,z:20,label:'Danger',createdAt:0,expiresAt:1000},{id:'live',kind:'pickup',playerId:'guest',x:30,z:40,label:'Pickup',createdAt:900,expiresAt:30900}];
  const markers=collectTeamMapMarkers(world,state,profiles,'host',1000);
  assert.equal(markers.some(marker=>marker.id==='ping:expired'),false);
  const active=markers.find(marker=>marker.id==='ping:live')!;
  assert.deepEqual([active.x,active.z],[30,40]);assert.match(active.label,/Navigator/);
  const site=markers.find(marker=>marker.id==='task:test-rescue-site')!;
  assert.deepEqual([site.x,site.z],[PLACES.A.x,PLACES.A.z]);assert.equal(site.kind,'npc');assert.match(site.detail,/1\/2 loaded or safe/);
});

test('road guidance respects the real bypass and sea/air/foot guidance retains its own meaning',()=>{
  const {world}=fixture(6),player=world.players.host;
  Object.assign(player,{vehicleId:'truck',x:roadX(6,880),z:880});
  const target={x:bypassX(6,530),z:530},road=planTeamRoute(world,'host',target);
  assert.equal(road.kind,'road');assert.deepEqual(road.points[0],[player.x,player.z]);assert.deepEqual(road.points.at(-1),[target.x,target.z]);
  const middle=road.points.find(([,z])=>z>570&&z<610)!;
  assert.ok(middle);assert.equal(middle[0],bypassX(6,middle[1]));assert.notEqual(middle[0],roadX(6,middle[1]));
  Object.assign(player,{vehicleId:'boat',x:PLACES.A.x,z:PLACES.A.z});
  const river=planTeamRoute(world,'host',PLACES.SCHOOL);
  assert.equal(river.kind,'river');assert.ok(river.points.length>4,'river guidance follows channel bends');
  assert.deepEqual(river.points[0],[PLACES.A.x,PLACES.A.z]);assert.deepEqual(river.points.at(-1),[PLACES.SCHOOL.x,PLACES.SCHOOL.z]);
  player.vehicleId='heli';const air=planTeamRoute(world,'host',PLACES.SCHOOL);assert.equal(air.kind,'air');assert.match(air.label,/bearing/);
  player.vehicleId='';const foot=planTeamRoute(world,'host',PLACES.SCHOOL);assert.equal(foot.kind,'bearing');assert.match(foot.label,/safe route/);
});

test('invalid coordinates cannot produce NaN map geometry and missing local crew gives no fabricated route',()=>{
  const {world,profiles,state}=fixture();world.players.guest.x=NaN;world.vehicles.boat.z=Infinity;
  const markers=collectTeamMapMarkers(world,state,profiles,'host',1000);
  assert.equal(markers.some(marker=>marker.id==='crew:guest'),false);assert.equal(markers.some(marker=>marker.id==='vehicle:boat'),false);
  assert.ok(markers.every(marker=>Number.isFinite(marker.x)&&Number.isFinite(marker.z)));
  assert.deepEqual(planTeamRoute(world,'absent').points,[]);
});
