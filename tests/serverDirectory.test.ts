import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { parseServerDirectory, probeServerDirectory, serverHealthUrl } from '../src/network/serverDirectory';
import { PROTOCOL_VERSION } from '../shared/networkTypes';

test('region directory validates secure configured endpoints without inventing a production service', () => {
  assert.deepEqual(parseServerDirectory(undefined,'https:'),[]);
  const regions=parseServerDirectory(JSON.stringify([{id:'asia',name:'Asia',url:'https://asia.example.com/'}]),'https:');
  assert.equal(regions[0].url,'wss://asia.example.com');
  assert.equal(serverHealthUrl(regions[0].url),'https://asia.example.com/health');
  assert.equal(serverHealthUrl('ws://localhost:2567/prefix/'),'http://localhost:2567/prefix/health');
  for(const raw of ['{}','[]','not-json',JSON.stringify([{id:'x',name:'X',url:'ws://example.com'}]),
    JSON.stringify([{id:'x',name:'X',url:'wss://example.com'},{id:'x',name:'Second',url:'wss://other.example.com'}])])
    assert.throws(()=>parseServerDirectory(raw,'https:'));
});

test('regional health selection measures real HTTP requests and rejects an incompatible server', async () => {
  const server=createServer((request,response)=>{
    const pause=request.url?.includes('slow')?90:0;
    setTimeout(()=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({ok:true,game:'Flood Guard',
      protocolVersion:request.url?.includes('wrong')?'old':PROTOCOL_VERSION}));},pause);
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const address=server.address();assert.ok(address&&typeof address!=='string');
  const base=`ws://127.0.0.1:${address.port}`;
  try{
    const regions=['fast','slow','wrong'].map(id=>({id,name:id,url:`${base}/${id}`}));
    const checked=await probeServerDirectory(regions,{samples:2,timeoutMs:500});
    assert.equal(checked.selected?.id,'fast');assert.ok(checked.results[1].rttMs!>checked.results[0].rttMs!);
    assert.equal(checked.results[2].available,false);
    const cancellation=new AbortController();cancellation.abort();
    const cancelled=await probeServerDirectory(regions,{signal:cancellation.signal});assert.equal(cancelled.selected,null);
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
