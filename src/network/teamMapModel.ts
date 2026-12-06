import type {TeamCoordinationState,TeamTarget} from '../../shared/coordination';
import {BYPASS,DOCK,HP,PLACES,ROAD_STYLES,bypassX,roadX} from '../../shared/expeditionMap';
import type {WorldSnapshot} from '../../shared/gameTypes';
import type {LobbyPlayer} from '../../shared/networkTypes';
import {levelOf} from '../levels';
import {cargoChannel,riverRoute,type Point} from '../world/atlasRiver';

export type TeamMapKind='crew'|'vehicle'|'objective'|'supply'|'cargo'|'npc'|'shelter'|'site'|'ping';
export interface TeamMapMarker {id:string;kind:TeamMapKind;label:string;detail:string;x:number;z:number;color:string;heading?:number;taskId?:string;connected?:boolean;}
export interface TeamRoute {points:Point[];label:string;kind:'road'|'river'|'air'|'bearing';}
export const finitePoint=(point:{x:number;z:number})=>Number.isFinite(point.x)&&Number.isFinite(point.z);
export const distance=(a:{x:number;z:number}|undefined,b:{x:number;z:number})=>a?`${Math.round(Math.hypot(a.x-b.x,a.z-b.z))} m`:'distance unavailable';
export const titleCase=(value:string)=>value.charAt(0).toUpperCase()+value.slice(1);

/** All dynamic coordinates come from the world or server task/marker targets. */
export function collectTeamMapMarkers(world:WorldSnapshot,state:TeamCoordinationState|null,profiles:Record<string,LobbyPlayer>,localId:string,serverNow:number):TeamMapMarker[]{
  const markers:TeamMapMarker[]=[],me=world.players[localId];
  const add=(marker:TeamMapMarker)=>{if(finitePoint(marker))markers.push(marker);};
  const sites:[string,string,{x:number;z:number},TeamMapKind][]=[
    ['family','Bhola family landing',PLACES.A,'site'],['bridge','Bridgehead landing',PLACES.B,'site'],
    ['clinic','Bazar clinic',PLACES.CLINIC,'shelter'],['school','Shapla school shelter',PLACES.SCHOOL,'shelter'],
    ['char','Char landing',PLACES.CHAR,'site'],['launch','Rescue launch ghat',DOCK.launch,'site'],
    ['crane-bay','Crane loading bay',{x:DOCK.bay.cx,z:(DOCK.bay.minz+DOCK.bay.maxz)/2},'site'],
  ];
  if(world.missionId===6)sites.push(['roof','Rooftop rescue site',HP.roof,'site'],['helipad','Clinic landing pad',HP.clinic,'shelter']);
  for(const [id,label,point,kind] of sites)add({id:`site:${id}`,kind,label,detail:`Surveyed ${kind==='shelter'?'handover site':'landing or work site'} · ${distance(me,point)}`,...point,color:kind==='shelter'?'#7edbb0':'#d7d0ac'});
  for(const [index,depot] of levelOf(world.missionId).depots.entries()){
    const level=levelOf(world.missionId),center=level.closedRoad&&depot.z>BYPASS.min&&depot.z<BYPASS.max?bypassX(world.missionId,depot.z):roadX(world.missionId,depot.z);
    const point={x:center+ROAD_STYLES[world.missionId-1].half-2.5,z:depot.z};
    add({id:`depot:${index}`,kind:'supply',label:depot.label,detail:`${world.depots[index]?'Collected':'Awaiting collection'} · ${depot.qty} ${depot.cargo} · ${distance(me,point)}`,...point,color:world.depots[index]?'#86ad93':'#f4bd62'});
  }
  for(const item of Object.values(world.items)){
    if(item.loc==='gone'||item.id==='boat')continue;
    add({id:`cargo:${item.id}`,kind:'cargo',label:item.label,detail:`${item.loc}${item.parentId?' · '+item.parentId:''} · ${distance(me,item)}`,x:item.x,z:item.z,color:'#dba879'});
  }
  for(const objective of world.objectives.length?world.objectives:[world.objective]){
    if(!objective.id)continue;
    add({id:`objective:${objective.id}`,kind:'objective',label:objective.label,detail:`${objective.task}${objective.block?' · '+objective.block:''} · ${distance(me,objective)}`,x:objective.x,z:objective.z,color:'#ffe177'});
  }
  for(const task of state?.tasks||[]){
    const target=task.target;if(!target||!finitePoint(target))continue;
    if(target.kind==='vehicle'||target.kind==='cargo')continue;
    const kind:TeamMapKind=target.kind==='npc'?'npc':task.kind==='supply'?'supply':target.kind==='objective'?'objective':'site';
    add({id:`task:${task.id}`,kind,label:target.label,detail:`${task.title} · ${task.progressLabel} · ${task.status}${task.assignedTo?' · '+(profiles[task.assignedTo]?.nickname||'reserved teammate'):''} · ${distance(me,target)}`,x:target.x,z:target.z,color:task.status==='complete'?'#8acc9b':kind==='npc'?'#f1a0ae':'#f6d372',taskId:task.id});
  }
  for(const vehicle of Object.values(world.vehicles)){
    if(!vehicle.active)continue;
    const operator=vehicle.owner?(profiles[vehicle.owner]?.nickname||'Teammate'):'Available';
    add({id:`vehicle:${vehicle.id}`,kind:'vehicle',label:titleCase(vehicle.id),detail:`${operator}${vehicle.owner?' · operator':''}${vehicle.parentId?' · on '+vehicle.parentId:''} · ${Math.round(Math.abs(vehicle.speed)*3.6)} km/h · ${distance(me,vehicle)}`,x:vehicle.x,z:vehicle.z,heading:vehicle.heading,color:vehicle.owner?profiles[vehicle.owner]?.color||'#79c4e6':'#a2c6df'});
  }
  for(const marker of state?.markers||[]){
    if(marker.expiresAt<=serverNow)continue;
    const name=profiles[marker.playerId]?.nickname||'Teammate';
    add({id:`ping:${marker.id}`,kind:'ping',label:`${name} · ${marker.label}`,detail:`${titleCase(marker.kind)} · ${Math.max(1,Math.ceil((marker.expiresAt-serverNow)/1000))}s · ${distance(me,marker)}`,x:marker.x,z:marker.z,color:marker.kind==='danger'?'#ff937e':profiles[marker.playerId]?.color||'#f6c56e',taskId:marker.taskId});
  }
  for(const player of Object.values(world.players)){
    const info=profiles[player.id],vehicle=player.vehicleId?`${player.vehicleId} · ${player.seat===-1?'operator':'passenger'}`:'on foot';
    add({id:`crew:${player.id}`,kind:'crew',label:`${info?.nickname||'Teammate'}${player.id===localId?' · you':''}`,detail:`${info?.role||'rescue'} · ${vehicle} · ${player.connected?distance(me,player):'reconnecting'}`,x:player.x,z:player.z,heading:player.heading,color:info?.color||'#a1cdd1',connected:player.connected});
  }
  return markers;
}

/** A surveyed route or clearly labelled bearing; never a promise of clearance. */
export function planTeamRoute(world:WorldSnapshot,localId:string,target:Pick<TeamTarget,'x'|'z'>=world.objective):TeamRoute {
  const player=world.players[localId];
  if(!player||!finitePoint(target))return {points:[],label:'Select a destination',kind:'bearing'};
  const from:[number,number]=[player.x,player.z],to:[number,number]=[target.x,target.z];
  if(player.vehicleId==='heli')return {points:[from,to],label:'Air bearing · check altitude and landing clearance',kind:'air'};
  if(player.vehicleId==='truck'&&player.z>20&&target.z>20){
    const points:Point[]=[from],level=levelOf(world.missionId),step=target.z>=player.z?12:-12;
    const routeX=(z:number)=>level.bypass?bypassX(world.missionId,z):roadX(world.missionId,z);
    for(let z=player.z;step>0?z<target.z:z>target.z;z+=step)points.push([routeX(z),z]);
    points.push([routeX(target.z),target.z],to);return {points,label:'Surveyed road route · obey local obstacles',kind:'road'};
  }
  if(player.vehicleId==='ship')return {points:cargoChannel,label:'Surveyed freight channel · check draft and transfer points',kind:'river'};
  if(player.vehicleId==='boat'&&target.z<20)return {points:riverRoute(from,to),label:'Surveyed launch channel · check current and shoals',kind:'river'};
  return {points:[from,to],label:'Destination bearing · choose a safe route on the ground',kind:'bearing'};
}

