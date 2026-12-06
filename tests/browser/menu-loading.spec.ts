import {test,expect,type Page} from '@playwright/test';

async function hasWebGL2(page:Page):Promise<boolean>{
  return page.evaluate(()=>{
    try{
      const gl=document.createElement('canvas').getContext('webgl2');
      if(!gl)return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }catch{return false;}
  });
}

test('opaque main menu needs no WebGL, world assets or renderer and retains controller navigation',async({page})=>{
  const errors:string[]=[],worldRequests:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('request',request=>{if(/\/assets\/(?:models|textures|environment)\//.test(request.url()))worldRequests.push(request.url());});
  await page.addInitScript(()=>{
    localStorage.clear();sessionStorage.clear();
    const original=HTMLCanvasElement.prototype.getContext;
    (window as any).__webglRequests=0;(window as any).__menuButton=-1;
    HTMLCanvasElement.prototype.getContext=function(this:HTMLCanvasElement,type:string,...args:any[]){
      if(type==='webgl'||type==='webgl2'){(window as any).__webglRequests++;return null;}
      return original.call(this,type,...args);
    } as typeof original;
    Object.defineProperty(navigator,'getGamepads',{value:()=>[{
      id:'Menu test controller',index:0,connected:true,mapping:'standard',timestamp:performance.now(),axes:[0,0,0,0],
      buttons:Array.from({length:17},(_,i)=>({pressed:(window as any).__menuButton===i,value:(window as any).__menuButton===i?1:0,touched:false})),
    }]});
  });
  // An untrusted/incomplete old dispatch URL must remain an ordinary menu.
  await page.goto('/?river=2#village');
  const start=page.getByRole('button',{name:'Start expedition',exact:true});
  await expect(start).toBeVisible();await expect(page.locator('canvas')).toHaveCount(0);
  await page.evaluate(()=>(window as any).__menuButton=13);
  await expect(start).toBeFocused();
  await page.evaluate(()=>(window as any).__menuButton=-1);await page.waitForTimeout(75);
  await page.evaluate(()=>(window as any).__menuButton=13);
  await expect(page.getByRole('button',{name:'Online co-op',exact:true})).toBeFocused();
  await page.evaluate(()=>(window as any).__menuButton=-1);
  await page.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Graphics, Audio & Save Settings'})).toBeVisible();
  expect(await page.evaluate(()=>(window as any).__webglRequests)).toBe(0);
  expect(worldRequests).toEqual([]);expect(errors).toEqual([]);
});

test('legacy checkpoint Continue lazily starts its original village and releases it on return',async({page})=>{
  test.skip(!await hasWebGL2(page),'This test host cannot provide WebGL2 for this engine; legacy 3D rendering remains unverified.');
  test.setTimeout(120000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    localStorage.clear();
    localStorage.setItem('bfr_save_v1',JSON.stringify({version:1,tutorialCompleted:true,settings:{qualityPreset:'Low',masterVolume:0,muted:true},
      checkpoint:{version:1,timestamp:1,missionId:1,timeRemainingSec:400,deliveredNpcIds:['p1_0'],collisionsCount:0,recoveriesUsed:0,boatX:2.5,boatZ:24,boatHeading:.12}}));
  });
  await page.goto('/');await expect(page.getByRole('button',{name:'Continue',exact:true})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.getByTitle('Pause (Esc)',{exact:true})).toBeVisible({timeout:60000});
  await expect(page.locator('canvas').first()).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('bfr_save_v1')!).checkpoint)).toMatchObject({missionId:1,boatX:2.5,boatZ:24,deliveredNpcIds:['p1_0']});
  await page.getByTitle('Pause (Esc)',{exact:true}).click();
  await page.getByRole('button',{name:'Return to Main Menu',exact:true}).click();
  await expect(page.getByRole('button',{name:'Continue',exact:true})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  // Reuse the loaded module in this same document after disposal, not a reload.
  await page.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.getByTitle('Pause (Esc)',{exact:true})).toBeVisible({timeout:60000});
  await expect(page.locator('canvas').first()).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('bfr_save_v1')!).checkpoint)).toMatchObject({missionId:1,boatX:2.5,boatZ:24,deliveredNpcIds:['p1_0']});
  await page.getByTitle('Pause (Esc)',{exact:true}).click();
  await page.getByRole('button',{name:'Return to Main Menu',exact:true}).click();
  await expect(page.getByRole('button',{name:'Continue',exact:true})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);expect(errors).toEqual([]);
});

test('guarded village dispatch retains its briefing and history behavior',async({page})=>{
  test.skip(!await hasWebGL2(page),'This test host cannot provide WebGL2 for this engine; legacy 3D rendering remains unverified.');
  test.setTimeout(120000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    localStorage.clear();sessionStorage.setItem('dispatched','2');
    localStorage.setItem('bfr_save_v1',JSON.stringify({version:1,settings:{qualityPreset:'Low',masterVolume:0,muted:true}}));
  });
  await page.goto('/?river=2#village');
  await expect(page.getByRole('button',{name:'Launch Rescue Boat',exact:true})).toBeVisible({timeout:60000});
  await expect(page.locator('canvas').first()).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');expect(new URL(page.url()).search).toBe('');
  await page.getByRole('button',{name:'Back to Menu',exact:true}).click();
  await expect(page.getByRole('button',{name:'Start expedition',exact:true})).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);expect(errors).toEqual([]);
});
