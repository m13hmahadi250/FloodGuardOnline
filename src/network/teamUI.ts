/** Shared focus boundaries for in-game team tools; these never pause the room. */
export const RELEASE_GAME_INPUT = 'floodguard:release-game-input';
export function isGameMenuFocus(target:EventTarget|null=document.activeElement):boolean {
  return target instanceof Element&&Boolean(target.closest('input,textarea,select,[contenteditable="true"],[data-game-menu="true"]'));
}
export function releaseGameInput(){window.dispatchEvent(new Event(RELEASE_GAME_INPUT));}
export function containTeamDialog(element:HTMLElement,close:()=>void):()=>void {
  const keydown=(event:KeyboardEvent)=>{
    event.stopPropagation();
    if(event.key==='Escape'){event.preventDefault();close();return;}
    if(event.key!=='Tab')return;
    const controls=Array.from(element.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'))
      .filter(node=>node.getClientRects().length&&!node.closest('[hidden]'));
    if(!controls.length){event.preventDefault();element.focus();return;}
    const first=controls[0],last=controls[controls.length-1];
    if(event.shiftKey&&(document.activeElement===first||document.activeElement===element)){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  const keyup=(event:KeyboardEvent)=>event.stopPropagation();
  element.dataset.gameMenu='true';element.tabIndex=-1;
  element.addEventListener('keydown',keydown);element.addEventListener('keyup',keyup);
  return()=>{element.removeEventListener('keydown',keydown);element.removeEventListener('keyup',keyup);};
}
export function teamButton(label:string,action:()=>void,className=''):HTMLButtonElement {
  const button=document.createElement('button');button.type='button';button.textContent=label;button.className=className;button.onclick=action;return button;
}
export function setText(element:Element,text:string){if(element.textContent!==text)element.textContent=text;}
