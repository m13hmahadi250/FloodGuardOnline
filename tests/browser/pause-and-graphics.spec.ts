import {test,expect} from '@playwright/test';

test('Escape resumes single player, settings render High/Ultra, and Main menu exits',async({page},testInfo)=>{
  test.setTimeout(180000);
  await page.setViewportSize({width:640,height:400});
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{
    if(message.type()==='error'&&/shader|WebGL|THREE\./i.test(message.text()))errors.push(message.text());
  });
  await page.addInitScript(()=>{
    localStorage.setItem('bfr_save_v1',JSON.stringify({version:1,settings:{qualityPreset:'Low',masterVolume:0,muted:true}}));
    localStorage.setItem('floodguard.display.preset','Low');
    localStorage.setItem('floodguard.radio','off');
  });
  await page.goto('/?campaign=1&debug=1#relief');
  await page.waitForFunction(()=>Boolean((window as any).__floodGraphics&&(window as any).__flood),{},{timeout:60000});
  await page.locator('#toGarage').click();
  await page.locator('#deploy').click();
  const menu=page.getByRole('dialog',{name:'Expedition pause menu'});
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  await page.locator('#pauseControls').focus();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(menu).toBeVisible();
  const missionBefore=await page.evaluate(()=>(window as any).__flood.get());
  await menu.getByRole('button',{name:'Graphics & performance',exact:true}).click();
  const settings=page.getByLabel('Display and immersion settings',{exact:true});
  const results:unknown[]=[];
  for(const preset of ['High','Ultra']){
    await settings.locator('select[name=preset]').selectOption(preset);
    await settings.locator('input[name=adaptive]').uncheck();
    await page.waitForFunction(()=>Boolean((window as any).__floodGraphics.get().postProcessing),{},{timeout:45000});
    await page.evaluate(()=>(window as any).__floodGraphics.resetMeasurements());
    await page.waitForFunction(()=>(window as any).__floodGraphics.get().frames>=2,{},{timeout:45000});
    const result=await page.evaluate(()=>(window as any).__floodGraphics.get());
    expect(result.quality.preset).toBe('Custom');
    expect(result.quality.detail).toBe(preset);
    expect(result.quality.adaptive).toBe(false);
    expect(result.postProcessing).toBe(true);
    expect(result.assetFailures).toEqual([]);
    results.push({preset,...result});
  }
  const missionAfter=await page.evaluate(()=>(window as any).__flood.get());
  expect(missionAfter.elapsed).toBe(missionBefore.elapsed);
  expect(missionAfter.stage).toBe(missionBefore.stage);
  expect(missionAfter.S).toEqual(missionBefore.S);
  await testInfo.attach('graphics-smoke.json',{body:JSON.stringify(results,null,2),contentType:'application/json'});
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
  await expect(menu).toBeVisible();
  await menu.getByRole('button',{name:'Main menu',exact:true}).click();
  await expect(page.locator('.atlas-home')).toBeVisible();
  expect(errors).toEqual([]);
});
