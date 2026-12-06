import {TEAM_MAP_BOUNDS,TEAM_MARKER_KINDS,type TeamCoordinationState,type TeamTarget,type TeamMarkerKind} from '../../shared/coordination';
import {BYPASS,DOCK,GHAT_X,HP,PLACES,ROAD_STYLES,bypassX,roadX} from '../../shared/expeditionMap';
import type {WorldSnapshot} from '../../shared/gameTypes';
import type {LobbyPlayer} from '../../shared/networkTypes';
import {levelOf} from '../levels';
import {bounds as atlasBounds,chartPaper} from '../graphics/atlasChart';
import {cargoChannel,itinerary,riverRoute,type Point} from '../world/atlasRiver';
import type {MultiplayerClient} from './multiplayerClient';
import {containTeamDialog,releaseGameInput,setText,teamButton} from './teamUI';
import './teamTools.css';

import {collectTeamMapMarkers,planTeamRoute,finitePoint,distance,titleCase,type TeamMapKind,type TeamMapMarker,type TeamRoute} from './teamMapModel';

export class TeamMap {
  readonly element=document.createElement('section');
  private canvas:HTMLCanvasElement;private context:CanvasRenderingContext2D;
  private contacts:HTMLElement;private selection:HTMLElement;private summary:HTMLElement;private routeNote:HTMLElement;
  private markerKind:HTMLSelectElement;private pingButton:HTMLButtonElement;
  private focusedTask:HTMLButtonElement;private selectedPing:HTMLButtonElement;
  private filter=new Set<TeamMapKind>(['crew','vehicle','objective','supply','cargo','npc','shelter','site','ping']);
  private markers:TeamMapMarker[]=[];private rows=new Map<string,HTMLButtonElement>();
  private world?:WorldSnapshot;private coordination:TeamCoordinationState|null=null;
  private selectedId='';private selectedTarget:TeamTarget|null=null;private selectedTaskId?:string;
  private cx=180;private cz=120;private zoom=1;private follow=false;private placing=false;
  private width=600;private height=500;private scale=.3;
  private pointer:{id:number;x:number;y:number;cx:number;cz:number;moved:boolean}|null=null;
  private previousFocus:HTMLElement|null=null;private cleanFocus:()=>void;private observer:ResizeObserver;
  private nextDraw=0;private nextRoute=0;private route:TeamRoute={points:[],label:'',kind:'bearing'};
  constructor(host:HTMLElement,private client:MultiplayerClient,private openTask:(taskId:string)=>void){
    const root=this.element;root.className='team-tools-dialog team-map-dialog';root.hidden=true;root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Expanded team map');
    root.innerHTML='<div class="team-dialog-shell"><div class="team-dialog-heading"><div><small>SHARED EXPEDITION MAP</small><h2>Find your crew</h2><p class="team-map-summary"></p></div></div><div class="team-map-toolbar"></div><div class="team-map-content"><div class="team-map-surface"><canvas tabindex="0" aria-label="Team map. Drag to pan, use zoom buttons, or select a location in the contact list."></canvas><div class="team-map-caption"></div></div><div class="team-map-sidebar"><div class="team-map-filters" aria-label="Map layers"></div><section class="team-map-selection" aria-live="polite"></section><div class="team-map-selection-actions"></div><div class="team-map-contacts" aria-label="Crew and expedition locations"></div></div></div></div>';
    root.querySelector('.team-dialog-heading')!.append(teamButton('Close map',()=>this.close(),'team-close'));
    this.canvas=root.querySelector('canvas')!;this.context=this.canvas.getContext('2d')!;this.contacts=root.querySelector('.team-map-contacts')!;this.selection=root.querySelector('.team-map-selection')!;this.summary=root.querySelector('.team-map-summary')!;this.routeNote=root.querySelector('.team-map-caption')!;
    const toolbar=root.querySelector('.team-map-toolbar')!;
    toolbar.append(teamButton('Overview',()=>this.overview()),teamButton('Follow me',()=>{this.follow=true;this.zoom=Math.max(2,this.zoom);this.draw();}),teamButton('Mission target',()=>{if(this.world)this.focus(this.world.objective);}),teamButton('−',()=>this.setZoom(this.zoom/1.45)),teamButton('+',()=>this.setZoom(this.zoom*1.45)));
    const zoomButtons=toolbar.querySelectorAll('button');zoomButtons[3].setAttribute('aria-label','Zoom out');zoomButtons[4].setAttribute('aria-label','Zoom in');
    const label=document.createElement('label');label.textContent='Marker ';this.markerKind=document.createElement('select');this.markerKind.setAttribute('aria-label','Team marker type');
    for(const kind of TEAM_MARKER_KINDS)this.markerKind.add(new Option(titleCase(kind),kind));this.markerKind.value='waypoint';label.append(this.markerKind);
    this.pingButton=teamButton('Place marker',()=>{this.placing=!this.placing;this.canvas.style.cursor=this.placing?'crosshair':'grab';this.pingButton.setAttribute('aria-pressed',String(this.placing));this.canvas.focus();this.draw();});
    toolbar.append(label,this.pingButton);
    this.selectedPing=teamButton('Ping selected location',()=>{const target=this.currentTarget();if(target)this.sendMarker(target.x,target.z,this.selectedTaskId);});
    this.focusedTask=teamButton('View task',()=>{if(this.selectedTaskId)this.openTask(this.selectedTaskId);});
    root.querySelector('.team-map-selection-actions')!.append(this.selectedPing,this.focusedTask);
    const layers:[string,TeamMapKind[]][]=[['Crew',['crew']],['Vehicles',['vehicle']],['Objectives / people',['objective','npc']],['Supplies / cargo',['supply','cargo']],['Sites / shelters',['site','shelter']],['Team markers',['ping']]];
    for(const [name,kinds] of layers){const row=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=true;input.onchange=()=>{for(const kind of kinds)input.checked?this.filter.add(kind):this.filter.delete(kind);this.draw();};row.append(input,document.createTextNode(name));root.querySelector('.team-map-filters')!.append(row);}
    this.canvas.onpointerdown=event=>{if(event.button!==0)return;event.preventDefault();this.canvas.setPointerCapture(event.pointerId);this.pointer={id:event.pointerId,x:event.clientX,y:event.clientY,cx:this.cx,cz:this.cz,moved:false};};
    this.canvas.onpointermove=event=>{
      const p=this.pointer;if(!p||p.id!==event.pointerId)return;
      const dx=event.clientX-p.x,dy=event.clientY-p.y;if(Math.hypot(dx,dy)>5)p.moved=true;
      if(p.moved){this.follow=false;this.cx=p.cx-dx/this.scale;this.cz=p.cz-dy/this.scale;this.clampCenter();this.draw();}
    };
    this.canvas.onpointerup=event=>{const p=this.pointer;this.pointer=null;if(!p||p.moved)return;const rect=this.canvas.getBoundingClientRect();this.chooseAt(event.clientX-rect.left,event.clientY-rect.top);};
    this.canvas.onpointercancel=this.canvas.onlostpointercapture=()=>{this.pointer=null;};
    this.canvas.addEventListener('wheel',event=>{event.preventDefault();this.setZoom(this.zoom*(event.deltaY<0?1.2:1/1.2));},{passive:false});
    this.cleanFocus=containTeamDialog(root,()=>this.close());this.observer=new ResizeObserver(()=>{if(this.isOpen)this.draw();});this.observer.observe(this.canvas);host.append(root);
  }
  get isOpen(){return !this.element.hidden;}
  open(target?:TeamTarget,taskId?:string){
    if(!this.isOpen)this.previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    this.element.hidden=false;releaseGameInput();document.exitPointerLock?.();
    if(target){this.selectedTarget={...target};this.selectedTaskId=taskId;this.selectedId='';this.focus(target);}else if(this.world&&!this.selectedTarget)this.overview();
    this.draw();this.canvas.focus();
  }
  close(restoreFocus=true){if(!this.isOpen)return;this.element.hidden=true;this.placing=false;releaseGameInput();if(restoreFocus)this.previousFocus?.focus();}
  update(world:WorldSnapshot,state:TeamCoordinationState|null,now:number){this.world=world;this.coordination=state;if(this.isOpen&&now>=this.nextDraw){this.nextDraw=now+120;this.draw();}}
  private overview(){if(!this.world)return;this.follow=false;this.zoom=1;this.cx=180;this.cz=(960+this.world.missionId*18+80-780)/2;this.draw();}
  private focus(target:{x:number;z:number}){if(!finitePoint(target))return;this.follow=false;this.cx=target.x;this.cz=target.z;this.zoom=Math.max(2.2,this.zoom);this.clampCenter();this.nextRoute=0;this.draw();}
  private setZoom(zoom:number){this.zoom=Math.max(.75,Math.min(10,zoom));this.draw();}
  private clampCenter(){this.cx=Math.max(TEAM_MAP_BOUNDS.minX,Math.min(TEAM_MAP_BOUNDS.maxX,this.cx));this.cz=Math.max(TEAM_MAP_BOUNDS.minZ,Math.min(TEAM_MAP_BOUNDS.maxZ,this.cz));}
  private screen(point:{x:number;z:number}){return {x:this.width/2+(point.x-this.cx)*this.scale,y:this.height/2+(point.z-this.cz)*this.scale};}
  private currentTarget():TeamTarget|null {
    const marker=this.markers.find(item=>item.id===this.selectedId);
    if(marker)return {kind:'location',id:marker.id,label:marker.label,x:marker.x,z:marker.z};
    return this.selectedTaskId?this.coordination?.tasks.find(task=>task.id===this.selectedTaskId)?.target||this.selectedTarget:this.selectedTarget;
  }
  private chooseAt(x:number,y:number){
    const nearest=this.markers.filter(marker=>this.filter.has(marker.kind)).map(marker=>({marker,p:this.screen(marker)})).filter(({p})=>Math.hypot(p.x-x,p.y-y)<15).sort((a,b)=>Math.hypot(a.p.x-x,a.p.y-y)-Math.hypot(b.p.x-x,b.p.y-y))[0]?.marker;
    if(this.placing){const point={x:this.cx+(x-this.width/2)/this.scale,z:this.cz+(y-this.height/2)/this.scale};this.sendMarker(point.x,point.z);this.placing=false;this.pingButton.setAttribute('aria-pressed','false');this.canvas.style.cursor='grab';}
    else if(nearest){this.selectedId=nearest.id;this.selectedTaskId=nearest.taskId;this.selectedTarget=null;}
    else{this.selectedId='';this.selectedTaskId=undefined;this.selectedTarget={kind:'location',id:'map-point',label:'Selected map position',x:this.cx+(x-this.width/2)/this.scale,z:this.cz+(y-this.height/2)/this.scale};}
    this.nextRoute=0;this.draw();
  }
  private sendMarker(x:number,z:number,taskId?:string){
    if(!this.client.connected){setText(this.routeNote,'The connection is recovering. Wait before placing a team marker.');return;}
    if(!Number.isFinite(x)||!Number.isFinite(z)||x<TEAM_MAP_BOUNDS.minX||x>TEAM_MAP_BOUNDS.maxX||z<TEAM_MAP_BOUNDS.minZ||z>TEAM_MAP_BOUNDS.maxZ)return;
    this.client.send('teamMarker',{kind:this.markerKind.value as TeamMarkerKind,x,z,taskId});
  }
  private line(points:readonly Point[],color:string,width:number,dash:number[]=[]){
    if(points.length<2)return;const g=this.context;g.beginPath();points.forEach(([x,z],index)=>{const p=this.screen({x,z});index?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y);});g.strokeStyle=color;g.lineWidth=width;g.setLineDash(dash);g.stroke();g.setLineDash([]);
  }
  private draw(){
    const world=this.world;if(!this.isOpen||!world)return;
    const rect=this.canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
    this.width=rect.width;this.height=rect.height;const dpr=Math.min(2,window.devicePixelRatio||1),pixelWidth=Math.round(this.width*dpr),pixelHeight=Math.round(this.height*dpr);
    if(this.canvas.width!==pixelWidth||this.canvas.height!==pixelHeight){this.canvas.width=pixelWidth;this.canvas.height=pixelHeight;}
    const me=world.players[this.client.sessionId];if(this.follow&&me){this.cx=me.x;this.cz=me.z;}
    this.scale=Math.min(this.width/1000,this.height/(1820+world.missionId*18))*this.zoom;
    const g=this.context;g.setTransform(dpr,0,0,dpr,0,0);g.fillStyle='#ddd0ae';g.fillRect(0,0,this.width,this.height);
    const paper=this.screen({x:atlasBounds.left,z:atlasBounds.top});g.drawImage(chartPaper(),paper.x,paper.y,atlasBounds.width*this.scale,atlasBounds.height*this.scale);
    const grid=this.scale>.7?100:250;g.strokeStyle='#55736735';g.lineWidth=1;g.beginPath();
    for(let x=Math.ceil((this.cx-this.width/(2*this.scale))/grid)*grid;x<this.cx+this.width/(2*this.scale);x+=grid){const p=this.screen({x,z:0});g.moveTo(p.x,0);g.lineTo(p.x,this.height);}
    for(let z=Math.ceil((this.cz-this.height/(2*this.scale))/grid)*grid;z<this.cz+this.height/(2*this.scale);z+=grid){const p=this.screen({x:0,z});g.moveTo(0,p.y);g.lineTo(this.width,p.y);}g.stroke();
    const road:Point[]=[];for(let z=22;z<=1010+world.missionId*18;z+=8)road.push([roadX(world.missionId,z),z]);
    this.line(road,'#748479',Math.max(5,ROAD_STYLES[world.missionId-1].half*2*this.scale));this.line(road,'#faf0ca',1,[5,5]);
    if(levelOf(world.missionId).bypass){const path:Point[]=[];for(let z=BYPASS.z0;z<=BYPASS.z1;z+=6)path.push([bypassX(world.missionId,z),z]);this.line(path,'#b88651',Math.max(4,14*this.scale));}
    const half=levelOf(world.missionId).trailer?20:18,ferryStart=20.45-half-.15,dx=73-half-1.2-GHAT_X,dz=DOCK.ferryZ-ferryStart,run=Math.hypot(dx,dz),gates:Point[]=[[GHAT_X,ferryStart]];
    for(let i=1;i<=levelOf(world.missionId).gates;i++){const t=i/(levelOf(world.missionId).gates+1),offset=Math.sin(t*Math.PI*2)*Math.min(14,world.missionId*2.4);gates.push([GHAT_X+dx*t-offset*dz/run,ferryStart+dz*t+offset*dx/run]);}gates.push([73-half-1.2,DOCK.ferryZ]);
    this.line(gates,'#6c568d',2,[4,5]);this.line(itinerary(world.missionId),'#b66b4760',2,[6,7]);
    const profiles=this.client.snapshot?.players||{};
    this.markers=collectTeamMapMarkers(world,this.coordination,profiles,this.client.sessionId,Date.now()+this.client.serverTimeOffset);
    const target=this.currentTarget()||world.objective,now=performance.now();
    if(now>=this.nextRoute){this.nextRoute=now+500;this.route=planTeamRoute(world,this.client.sessionId,target);}
    this.line(this.route.points,this.route.kind==='bearing'?'#466980':'#b9412b',2.5,this.route.kind==='bearing'?[4,8]:[7,4]);
    const occupied:{x:number;y:number;w:number;h:number}[]=[];
    for(const marker of this.markers){
      if(!this.filter.has(marker.kind))continue;const p=this.screen(marker);if(p.x<-15||p.x>this.width+15||p.y<-15||p.y>this.height+15)continue;
      const selected=marker.id===this.selectedId;g.save();g.translate(p.x,p.y);g.globalAlpha=marker.connected===false?.5:1;g.fillStyle=marker.color;g.strokeStyle='#173d3e';g.lineWidth=1.5;
      if(marker.kind==='crew'){g.rotate(-(marker.heading||0));g.beginPath();g.moveTo(0,-9);g.lineTo(-6,6);g.lineTo(0,3);g.lineTo(6,6);g.closePath();}
      else if(marker.kind==='vehicle'){g.rotate(-(marker.heading||0));g.beginPath();g.rect(-4,-7,8,14);}
      else if(marker.kind==='objective'||marker.kind==='ping'){g.beginPath();g.moveTo(0,-7);g.lineTo(6,0);g.lineTo(0,7);g.lineTo(-6,0);g.closePath();}
      else{g.beginPath();g.arc(0,0,marker.kind==='npc'?5.5:4.2,0,Math.PI*2);}g.fill();g.stroke();g.restore();
      if(selected){g.strokeStyle='#fff7dd';g.lineWidth=2;g.beginPath();g.arc(p.x,p.y,12,0,Math.PI*2);g.stroke();}
      if(marker.kind==='crew'||selected||this.scale>.5&&['objective','npc','shelter','ping'].includes(marker.kind)){
        const label=marker.label.length>25?marker.label.slice(0,24)+'…':marker.label;g.font=marker.kind==='crew'?'600 12px system-ui':'11px system-ui';
        const width=g.measureText(label).width+8,box={x:p.x+9,y:p.y-20,w:width,h:18};
        if(selected||!occupied.some(b=>box.x<b.x+b.w&&box.x+box.w>b.x&&box.y<b.y+b.h&&box.y+box.h>b.y)){
          occupied.push(box);g.fillStyle='#123d3eef';g.fillRect(box.x,box.y,box.w,box.h);g.fillStyle='#fff5dc';g.fillText(label,box.x+4,box.y+13);
        }
      }
    }
    g.font='600 12px system-ui';g.fillStyle='#173d3e';g.fillText('↑ N',this.width-38,23);g.fillRect(14,this.height-20,100*this.scale,2);g.fillText('100 m',14,this.height-27);
    setText(this.summary,`${levelOf(world.missionId).name} · ${Object.values(world.players).filter(p=>p.connected).length} crew · ${world.S.aboard.length} people aboard · ${world.S.sheltered.length} safe`);
    setText(this.routeNote,this.placing?'Tap the surveyed map to share a 30-second team marker.':`${this.route.label}. Drag to pan; choose a contact for details.`);
    this.updateContacts();
  }
  private updateContacts(){
    const visible=this.markers.filter(marker=>this.filter.has(marker.kind)),ids=new Set(visible.map(marker=>marker.id));
    for(const [id,row] of this.rows)if(!ids.has(id)){row.remove();this.rows.delete(id);}
    const sorted=[...visible].sort((a,b)=>Number(b.kind==='crew')-Number(a.kind==='crew')||Number(b.kind==='vehicle')-Number(a.kind==='vehicle'));
    for(const marker of sorted){
      let row=this.rows.get(marker.id);
      if(!row){row=teamButton('',()=>{this.selectedId=marker.id;this.selectedTarget=null;this.selectedTaskId=marker.taskId;const current=this.markers.find(m=>m.id===marker.id);if(current)this.focus(current);});row.className='team-map-contact';row.dataset.markerId=marker.id;row.innerHTML='<i></i><strong></strong><small></small>';this.rows.set(marker.id,row);this.contacts.append(row);}
      row.querySelector('i')!.style.background=marker.color;setText(row.querySelector('strong')!,marker.label);setText(row.querySelector('small')!,marker.detail);row.setAttribute('aria-pressed',String(marker.id===this.selectedId));
    }
    const marker=this.markers.find(m=>m.id===this.selectedId),target=this.currentTarget();
    setText(this.selection,marker?`${marker.label} — ${marker.detail}`:target?`${target.label} · ${Math.round(target.x)} E / ${Math.round(-target.z)} N · ${distance(this.world?.players[this.client.sessionId],target)}`:'Choose a teammate, vehicle, task, supply, or point on the map.');
    this.selectedPing.disabled=!target||!this.client.connected;this.focusedTask.hidden=!this.selectedTaskId;
  }
  dispose(){this.observer.disconnect();this.cleanFocus();this.element.remove();this.rows.clear();}
}
