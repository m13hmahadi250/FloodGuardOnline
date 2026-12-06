import {DefaultLoadingManager} from 'three';
/** Reports actual LoadingManager completions, including failures. Never blocks gameplay. */
export function assetLoadStatus(host:HTMLElement){
  const element=document.createElement('div');element.className='asset-load-status';
  element.setAttribute('role','status');element.setAttribute('aria-live','polite');
  const label=document.createElement('span'),bar=document.createElement('progress');bar.max=1;
  label.textContent='Preparing river expedition';element.append(label,bar);host.append(element);
  const manager=DefaultLoadingManager;
  const previous={start:manager.onStart,progress:manager.onProgress,load:manager.onLoad,error:manager.onError};
  const failed=new Set<string>();let timer:ReturnType<typeof setTimeout>|undefined;let loading=false;
  manager.onStart=(url,loaded,total)=>{if(timer)clearTimeout(timer);timer=undefined;loading=true;previous.start?.(url,loaded,total);element.hidden=false;label.textContent=`Loading local assets · ${loaded} / ${total}`;bar.value=total?loaded/total:0;};
  manager.onProgress=(url,loaded,total)=>{previous.progress?.(url,loaded,total);label.textContent=`Loading local assets · ${loaded} / ${total}`;bar.value=total?loaded/total:0;};
  manager.onError=url=>{previous.error?.(url);failed.add(url);};
  manager.onLoad=()=>{loading=false;previous.load?.();bar.value=1;label.textContent=failed.size?`${failed.size} optional asset${failed.size===1?'':'s'} unavailable · procedural scene active`:'River expedition ready';if(timer)clearTimeout(timer);timer=setTimeout(()=>element.hidden=true,failed.size?8000:1500);};
  timer=setTimeout(()=>{if(!loading)element.hidden=true;},12000);
  return {failed,dispose(){if(timer)clearTimeout(timer);manager.onStart=previous.start;manager.onProgress=previous.progress;manager.onLoad=previous.load;manager.onError=previous.error;element.remove();}};
}
