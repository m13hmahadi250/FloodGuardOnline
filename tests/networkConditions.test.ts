import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import WebSocket, { WebSocketServer, type RawData } from 'ws';
import { Client } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import { startServer } from '../server/index';
import type { FloodRoom } from '../server/rooms/FloodRoom';
import { MultiplayerClient } from '../src/network/multiplayerClient';
import { ExpeditionMultiplayer } from '../src/network/expeditionMultiplayer';
import { ZERO_INPUT, type GameInput, type WorldSnapshot } from '../shared/gameTypes';
import { PLAYER_COLORS, PROTOCOL_VERSION } from '../shared/networkTypes';

async function until(predicate: () => unknown, label: string, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await delay(15); }
  assert.fail(`Timed out: ${label}`);
}

/** Real loopback HTTP/WS relay. Delay and jitter apply to every WS message in
 * both directions, preserving order. It NEVER drops Colyseus delta patches:
 * TCP/WebSocket is reliable, and removing a patch corrupts the state protocol. */
async function latencyProxy(targetPort: number) {
  let rttMs = 0, jitterMs = 0, seed = 1729;
  const timers = new Set<ReturnType<typeof setTimeout>>(), sockets = new Set<WebSocket>();
  const server = createServer((request, response) => {
    const upstream = httpRequest({ host: '127.0.0.1', port: targetPort, path: request.url, method: request.method, headers: request.headers }, reply => {
      response.writeHead(reply.statusCode || 502, reply.headers); reply.pipe(response);
    });
    upstream.on('error', () => { response.writeHead(502); response.end(); }); request.pipe(upstream);
  });
  const websocket = new WebSocketServer({ server });
  websocket.on('connection', (downstream, request) => {
    const upstream = new WebSocket(`ws://127.0.0.1:${targetPort}${request.url}`);
    sockets.add(downstream);sockets.add(upstream);
    const waiting: { data: RawData; binary: boolean }[] = [];
    const due = [0, 0];
    const relay = (target: WebSocket, data: RawData, binary: boolean, direction: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const jitter = (seed / 4294967296 * 2 - 1) * jitterMs;
      const now = performance.now();
      due[direction] = Math.max(due[direction], now + Math.max(0, rttMs / 2 + jitter));
      const timer = setTimeout(() => {
        timers.delete(timer);if(target.readyState===WebSocket.OPEN)target.send(data,{binary});
      },Math.max(0,due[direction]-now));timers.add(timer);
    };
    downstream.on('message',(data,binary)=>{
      if(upstream.readyState===WebSocket.OPEN)relay(upstream,data,binary,0);
      else if(upstream.readyState===WebSocket.CONNECTING)waiting.push({data,binary});
    });
    upstream.on('open',()=>{for(const message of waiting)relay(upstream,message.data,message.binary,0);waiting.length=0;});
    upstream.on('message',(data,binary)=>relay(downstream,data,binary,1));
    downstream.on('close',()=>{sockets.delete(downstream);upstream.terminate();});
    upstream.on('close',()=>{sockets.delete(upstream);if(downstream.readyState===WebSocket.OPEN)downstream.close();});
    downstream.on('error',()=>{});upstream.on('error',()=>{if(downstream.readyState===WebSocket.OPEN)downstream.close();});
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  return {endpoint:`ws://127.0.0.1:${address.port}`,configure(rtt:number,jitter:number){rttMs=rtt;jitterMs=jitter;},
    async close(){for(const timer of timers)clearTimeout(timer);for(const socket of sockets)socket.terminate();
      await new Promise<void>(resolve=>websocket.close(()=>resolve()));await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}

async function ping(client: MultiplayerClient) {
  const token=Date.now(),start=performance.now();let stop=()=>{},timer:ReturnType<typeof setTimeout>;
  try{return await new Promise<number>((resolve,reject)=>{
    stop=client.onMessage('pong',payload=>{if(payload.at===token)resolve(performance.now()-start);});
    timer=setTimeout(()=>reject(new Error('Delayed WS ping did not return')),4000);client.send('ping',{at:token});
  });}finally{stop();clearTimeout(timer!);}
}

test('four real clients retain authority with 50–300 ms RTT, jitter, skipped app snapshots/inputs and reconnection', {timeout:60000}, async () => {
  const previousDocument=(globalThis as any).document,previousLocation=(globalThis as any).location;
  (globalThis as any).document={hidden:false};(globalThis as any).location={protocol:'http:'};
  const running=await startServer({port:0,host:'127.0.0.1'});
  const address=running.httpServer.address();assert.ok(address&&typeof address!=='string');
  const proxy=await latencyProxy(address.port),clients:MultiplayerClient[]=[],bridges:ExpeditionMultiplayer[]=[];
  let tick:ReturnType<typeof setInterval>|undefined,restored:any;
  const control={throttle:0,brake:false},counts={snapshots:0,skippedSnapshots:0,inputs:0,skippedInputs:0};
  const conditions:unknown[]=[];
  try{
    for(let i=0;i<4;i++){
      const client=new MultiplayerClient(proxy.endpoint);clients.push(client);
      const profile={nickname:`Latency crew ${i+1}`,appearance:i,color:PLAYER_COLORS[i],role:'rescue' as const};
      if(i===0)await client.create({...profile,missionId:1,capacity:4,isPublic:false});
      else await client.join(clients[0].room!.roomId,profile);
    }
    await until(()=>clients.every(client=>Object.keys(client.snapshot?.players||{}).length===4),'four SDK clients joined');
    for(const client of clients)client.send('ready',{ready:true});
    await until(()=>Object.values(clients[0].snapshot!.players).every(player=>player.ready),'four ready clients');
    clients[0].send('start');await until(()=>clients.every(client=>client.world),'four running worlds');
    const serverRoom=matchMaker.getLocalRoomById(clients[0].room!.roomId) as FloodRoom;
    const serverWorld=()=>serverRoom.simulation!.world;
    assert.equal(serverWorld().vehicles.truck.owner,clients[0].sessionId);
    for(let i=0;i<4;i++){
      const client=clients[i];let visible=client.world,seen=0,sent=0;
      const delivery={get world(){return visible;},get sessionId(){return client.sessionId;},get connected(){return client.connected;},
        onChange(callback:()=>void){return client.onChange(()=>{
          counts.snapshots++;seen++;
          // Deliberately omit selected COMPLETE presentation snapshots after
          // the real SDK has applied every ordered reliable schema patch.
          if(seen%10===0){counts.skippedSnapshots++;return;}visible=client.world;callback();
        });},
        sendInput(input:GameInput){counts.inputs++;sent++;
          // Omit a whole application input before transport; newer held input
          // replaces it. This is not IP packet loss or unreliable WebSocket.
          if(sent%13===0){counts.skippedInputs++;return;}client.sendInput(input);
        }};
      bridges.push(new ExpeditionMultiplayer(delivery as unknown as MultiplayerClient,()=>({...ZERO_INPUT,
        throttle:i===0?control.throttle:0,brake:i===0?control.brake:false})));
    }
    let last=performance.now();tick=setInterval(()=>{const now=performance.now(),dt=Math.min(.1,(now-last)/1000);last=now;
      for(let i=0;i<bridges.length;i++)bridges[i].update(dt,now,{...ZERO_INPUT,throttle:i===0?control.throttle:0,brake:i===0?control.brake:false});},16);
    for(const targetRttMs of [50,100,150,200,300]){
      const jitterMs=Math.round(targetRttMs*.12);proxy.configure(targetRttMs,jitterMs);
      const samples=[await ping(clients[0]),await ping(clients[0])];
      const before=serverWorld().vehicles.truck.z;control.brake=false;control.throttle=1;
      await delay(1100);control.throttle=0;control.brake=true;
      await until(()=>Math.abs(serverWorld().vehicles.truck.speed)<.02,'authoritative braking',4000);
      await until(()=>clients.every(client=>Math.abs(client.world!.vehicles.truck.z-serverWorld().vehicles.truck.z)<.08),'delayed clients converge after stopping',4000);
      const travelled=Math.abs(serverWorld().vehicles.truck.z-before);assert.ok(travelled>.15,'actual held input must move the server-owned truck');
      const shared=clients[0].world!;
      for(const client of clients){assert.deepEqual(client.world!.S,shared.S);assert.equal(client.world!.vehicles.truck.owner,clients[0].sessionId);}
      for(const bridge of bridges){assert.ok(bridge.diagnostics.replaySeconds<=.500001);assert.ok(bridge.diagnostics.bufferedFrames<=40);
        assert.ok(bridge.diagnostics.delayMs>=70&&bridge.diagnostics.delayMs<=240);assert.ok(Number.isFinite(bridge.view!.vehicles.truck.z));}
      const measuredRttMs=samples.reduce((a,b)=>a+b,0)/samples.length;
      assert.ok(measuredRttMs>=targetRttMs*.65&&measuredRttMs<targetRttMs+2*jitterMs+500,'proxy delay must be visible in actual round trips');
      conditions.push({targetRttMs,jitterPerDirectionMs:jitterMs,measuredPingRttMs:samples,travelledMetres:travelled,
        maxStoppedClientDiscrepancyMetres:Math.max(...clients.map(client=>Math.abs(client.world!.vehicles.truck.z-serverWorld().vehicles.truck.z))),
        hostPresentation:bridges[0].diagnostics});
    }
    assert.ok(counts.skippedSnapshots>0&&counts.skippedInputs>0);
    control.throttle=0;control.brake=true;proxy.configure(150,18);
    const host=clients[0],sessionId=host.sessionId,token=host.room!.reconnectionToken;
    host.room!.reconnection.enabled=false;host.room!.connection.close(1000);
    await until(()=>clients[1].world?.players[sessionId]?.connected===false,'temporary disconnect observed');
    assert.equal(serverWorld().vehicles.truck.owner,'');
    restored=await new Client(proxy.endpoint).reconnect(token);restored.onMessage('*',()=>{});
    await until(()=>restored.state?.phase==='playing'&&clients[1].world?.players[sessionId]?.connected===true,'same session reconnected through delayed WS');
    assert.equal(restored.sessionId,sessionId);assert.equal(restored.state.players.size,4);
    assert.equal(restored.state.vehicles.get('truck').owner,sessionId);assert.equal(restored.state.vehicles.get('truck').throttle,0);
    await mkdir('docs',{recursive:true});
    await writeFile('docs/NETWORK_CONDITIONS_REPORT.json',JSON.stringify({capturedAtUTC:new Date().toISOString(),protocolVersion:PROTOCOL_VERSION,
      scope:'Real local Colyseus HTTP matchmaking + four WebSocket clients through an ordered bidirectional delay/jitter relay. Original truck control, braking, shared mission facts, bounded client prediction and same-session reconnect.',
      conditions,applicationLoss:{...counts,snapshotPolicy:'Every tenth complete snapshot withheld from presentation after SDK decoding.',inputPolicy:'Every thirteenth complete held input omitted before WebSocket send.',transportFramesDropped:0},
      reconnection:{targetRttMs:150,jitterPerDirectionMs:18,sameSession:true,players:4,ownershipRestored:true,throttleOnRestore:0},
      limitations:['Loopback synthetic network conditions; not WAN, public-hosting or cross-region latency measurements.','Ordered reliable TCP/WebSocket transport was preserved; application frame omission does not reproduce TCP packet-loss head-of-line blocking.','No rendered browsers in this test; actual rescue/cargo mechanics and rendered multiplayer are covered separately.','Short runs, not multi-hour soak, congestion/capacity or mobile-network certification.']},null,2)+'\n');
  }finally{
    if(tick)clearInterval(tick);for(const bridge of bridges)bridge.dispose();if(restored)await restored.leave().catch(()=>{});
    await Promise.all(clients.map(client=>client.leave().catch(()=>{})));await proxy.close();await running.close();
    (globalThis as any).document=previousDocument;(globalThis as any).location=previousLocation;
  }
});
