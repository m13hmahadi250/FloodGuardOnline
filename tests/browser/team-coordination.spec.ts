import {test,expect} from '@playwright/test';
import {TEAM_COMMANDS} from '../../shared/coordination';

test('two rendered crew members coordinate tasks, text, roles and shared map markers',async({browser},testInfo)=>{
  test.setTimeout(210000);
  const contexts=await Promise.all([browser.newContext({viewport:{width:1000,height:760}}),browser.newContext({viewport:{width:1000,height:760}})]);
  const [host,guest]=await Promise.all(contexts.map(context=>context.newPage()));
  const errors:string[]=[];
  try{
    for(const [index,page] of [host,guest].entries()){
      page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(()=>{
        localStorage.setItem('bfr_save_v1',JSON.stringify({version:1,settings:{qualityPreset:'Low',masterVolume:0,muted:true}}));
        localStorage.setItem('floodguard.display.preset','Low');localStorage.setItem('floodguard.radio','off');
      });
      await page.goto('/?debug=1#multiplayer');
      await page.getByLabel('Nickname',{exact:true}).fill(index?'Crew Navigator':'Crew Harbor');
    }
    await host.getByRole('button',{name:'Create private room',exact:true}).click();
    await expect(host.locator('.mp-room-code strong')).toBeVisible();
    const code=await host.locator('.mp-room-code strong').textContent();
    await guest.getByRole('tab',{name:'Join room'}).click();await guest.getByLabel('Room code',{exact:true}).fill(code!);
    await guest.getByRole('button',{name:'Join expedition',exact:true}).click();
    for(const page of [host,guest]){await expect(page.locator('.mp-player-row')).toHaveCount(2);await page.getByRole('button',{name:/^Mark ready\b/}).click({timeout:15000});}
    await host.getByRole('button',{name:'Start expedition',exact:true}).click();
    for(const page of [host,guest]){
      await page.waitForFunction(()=>Boolean((window as any).__floodCoop?.get()?.vehicles?.truck),{},{timeout:90000});
      await expect(page.locator('#viewport canvas')).toBeVisible();
      await page.getByRole('button',{name:'Team commands',exact:true}).click();
      await expect(page.locator('[data-team-command]')).toHaveCount(Object.keys(TEAM_COMMANDS).length);
      await page.getByRole('tab',{name:'Team tasks',exact:true}).click();
    }
    const hostTask=host.locator('.team-task-card[data-task-id="depot:0"]'),guestTask=guest.locator('.team-task-card[data-task-id="depot:0"]');
    await expect(hostTask).toBeVisible();await hostTask.locator('select').selectOption({label:'Crew Navigator'});
    await hostTask.getByRole('button',{name:'Assign',exact:true}).click();
    await expect(guestTask).toHaveAttribute('data-task-status','assigned');
    await guestTask.getByRole('button',{name:'Accept task',exact:true}).click();
    await expect(hostTask).toHaveAttribute('data-task-status','accepted');
    await host.getByRole('dialog',{name:'Team coordination',exact:true}).screenshot({path:testInfo.outputPath('confirmed-team-task.png')});
    await host.getByRole('tab',{name:'Quick commands',exact:true}).click();
    await host.getByLabel('Address',{exact:true}).selectOption({label:'Crew Navigator'});
    await host.getByLabel('Task context',{exact:true}).selectOption('depot:0');
    await host.locator('[data-team-command="help"]').click();
    await guest.getByRole('tab',{name:'Team chat',exact:true}).click();
    await expect(guest.locator('.team-chat-log')).toContainText(TEAM_COMMANDS.help);
    await host.getByRole('tab',{name:'Team chat',exact:true}).click();
    const before=await host.evaluate(()=>(window as any).__floodCoop.get().vehicles.truck);
    const message='wasd wasd — meet at the supply depot';
    await host.getByLabel('Team message',{exact:true}).pressSequentially(message,{delay:25});
    await expect(host.getByLabel('Team message',{exact:true})).toHaveAttribute('maxlength','160');
    const after=await host.evaluate(()=>(window as any).__floodCoop.get().vehicles.truck);
    expect(Math.hypot(after.x-before.x,after.z-before.z)).toBeLessThan(.1);
    await host.getByRole('button',{name:'Send message',exact:true}).click();
    await expect(guest.locator('.team-chat-log')).toContainText(message);
    await expect(host.getByLabel('Team message',{exact:true})).toHaveValue('');
    await guest.getByRole('tab',{name:'Quick commands',exact:true}).click();
    await guest.getByLabel('Your preferred role',{exact:true}).selectOption('pilot');
    for(const page of [host,guest]){await page.getByRole('button',{name:'Close',exact:true}).click();await page.getByRole('button',{name:'Team map',exact:true}).click();}
    const map=host.getByRole('dialog',{name:'Expanded team map',exact:true});
    await expect(map).toBeVisible();
    await expect(map.locator('.team-map-contact[data-marker-id^="crew:"]').filter({hasText:'Crew Navigator'})).toContainText('pilot');
    await expect(map.locator('.team-map-contact').filter({hasText:'Shapla school shelter'}).first()).toBeVisible();
    await map.getByLabel('Team marker type',{exact:true}).selectOption('pickup');await map.getByRole('button',{name:'Place marker',exact:true}).click();
    const canvas=map.locator('canvas'),box=await canvas.boundingBox();expect(box).toBeTruthy();
    await canvas.click({position:{x:box!.width*.5,y:box!.height*.5}});
    await expect(guest.locator('.team-map-contact[data-marker-id^="ping:"]').filter({hasText:'Crew Harbor'})).toContainText('Pickup');
    const mapBox=await canvas.boundingBox(),captionBox=await map.locator('.team-map-caption').boundingBox();
    expect(captionBox!.y).toBeGreaterThanOrEqual(mapBox!.y+mapBox!.height-1);
    await map.screenshot({path:testInfo.outputPath('expanded-team-map.png')});
    await guest.setViewportSize({width:390,height:844});
    const mobileMap=guest.getByRole('dialog',{name:'Expanded team map',exact:true});await expect(mobileMap).toBeVisible();
    expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
    expect(await mobileMap.locator('.team-map-contact').evaluateAll(rows=>rows.every(row=>{
      const detail=row.querySelector('small');return !detail||detail.getBoundingClientRect().bottom<=row.getBoundingClientRect().bottom+1;
    }))).toBe(true);
    await mobileMap.screenshot({path:testInfo.outputPath('expanded-team-map-mobile.png')});
    expect(errors).toEqual([]);
  }finally{for(const context of contexts)await context.close();}
});
