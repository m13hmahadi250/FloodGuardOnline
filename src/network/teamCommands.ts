import {TEAM_COMMANDS,TEAM_LIMITS,type TeamCommandKey,type TeamCoordinationState,type TeamTask,type TeamTarget} from '../../shared/coordination';
import {PLAYER_ROLES} from '../../shared/networkTypes';
import type {WorldSnapshot} from '../../shared/gameTypes';
import type {MultiplayerClient} from './multiplayerClient';
import {containTeamDialog,releaseGameInput,setText,teamButton} from './teamUI';
import './teamTools.css';

type TeamTab='commands'|'tasks'|'chat';
interface TaskRow {root:HTMLElement;title:HTMLElement;description:HTMLElement;meta:HTMLElement;progress:HTMLProgressElement;progressText:HTMLElement;actions:HTMLElement;actionsKey:string;}

/** Commands and task requests are only displayed as confirmed after a server snapshot. */
export class TeamCommands {
  readonly element=document.createElement('section');
  private tab:TeamTab='commands';
  private tabs=new Map<TeamTab,HTMLButtonElement>();
  private panels=new Map<TeamTab,HTMLElement>();
  private taskRows=new Map<string,TaskRow>();
  private targetPlayer:HTMLSelectElement;
  private taskContext:HTMLSelectElement;
  private role:HTMLSelectElement;
  private feedback:HTMLElement;
  private taskList:HTMLElement;
  private chatLog:HTMLElement;
  private chatInput:HTMLInputElement;
  private chatSubmit:HTMLButtonElement;
  private chatCount:HTMLElement;
  private summary:HTMLElement;
  private report:HTMLElement;
  private messages=new Map<string,HTMLElement>();
  private profilesKey='';private taskOptionsKey='';
  private previousFocus:HTMLElement|null=null;
  private coordination:TeamCoordinationState|null=null;
  private pendingChat:{text:string;at:number;seen:Set<string>}|null=null;
  private cleanFocus:()=>void;

  constructor(host:HTMLElement,private client:MultiplayerClient,private locate:(target:TeamTarget,taskId?:string)=>void){
    const root=this.element;root.hidden=true;root.className='team-tools-dialog team-command-dialog';
    root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Team coordination');
    root.innerHTML='<div class="team-dialog-shell"><div class="team-dialog-heading"><div><small>FLOOD GUARD · CREW DISPATCH</small><h2>Work together</h2><p class="team-coordination-summary"></p></div></div><div class="team-tabs" role="tablist" aria-label="Coordination tools"></div><p class="team-feedback" role="status" aria-live="polite"></p><div class="team-tab-body"></div></div>';
    root.querySelector('.team-dialog-heading')!.append(teamButton('Close',()=>this.close(),'team-close'));
    this.summary=root.querySelector('.team-coordination-summary')!;
    this.feedback=root.querySelector('.team-feedback')!;
    const tabs=root.querySelector('.team-tabs')!,body=root.querySelector('.team-tab-body')!;
    for(const [id,label] of [['commands','Quick commands'],['tasks','Team tasks'],['chat','Team chat']] as const){
      const button=teamButton(label,()=>this.selectTab(id));button.setAttribute('role','tab');button.id=`team-tab-${id}`;
      const panel=document.createElement('div');panel.className=`team-tab-panel team-${id}-panel`;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',button.id);panel.id=`team-panel-${id}`;
      button.setAttribute('aria-controls',panel.id);tabs.append(button);body.append(panel);this.tabs.set(id,button);this.panels.set(id,panel);
    }
    const commandPanel=this.panels.get('commands')!;
    commandPanel.innerHTML='<p class="team-explanation">Ask for help or volunteer for the next job. Any teammate can operate an available vehicle; roles are preferences.</p><div class="team-command-context"></div><div class="team-command-grid"></div><div class="team-role-picker"></div>';
    const select=(label:string,parent:Element)=>{const row=document.createElement('label');row.textContent=label;const input=document.createElement('select');input.setAttribute('aria-label',label);row.append(input);parent.append(row);return input;};
    this.targetPlayer=select('Address',commandPanel.querySelector('.team-command-context')!);
    this.taskContext=select('Task context',commandPanel.querySelector('.team-command-context')!);
    const names:Record<TeamCommandKey,string>={help:'Need help',stop:'Hold position',follow:'Follow me',ready:'Ready to move',drive:'Truck driver',boat:'Boat operator',crane:'Crane operator',rescue:'Rescue help',supplies:'Supplies help',pickup:'Pick me up',deliver:'Make delivery',scout:'Scout route',regroup:'Regroup',danger:'Danger here',thanks:'Thank you',ferry:'Ferry operator',helicopter:'Helicopter help',shelter:'Head to shelter',complete:'Task completed'};
    for(const [key,text] of Object.entries(TEAM_COMMANDS)){
      const button=teamButton(names[key as TeamCommandKey],()=>{
        if(!this.canSend())return;
        if(key==='complete'&&!this.coordination?.tasks.some(task=>task.id===this.taskContext.value&&task.status==='complete')){setText(this.feedback,'Choose a completed task in Task context before announcing completion.');return;}
        this.client.send('teamCommand',{key,targetPlayerId:this.targetPlayer.value||undefined,taskId:this.taskContext.value||undefined});
        setText(this.feedback,'Command submitted to the crew.');
      });
      button.title=text;button.dataset.teamCommand=key;commandPanel.querySelector('.team-command-grid')!.append(button);
    }
    this.role=select('Your preferred role',commandPanel.querySelector('.team-role-picker')!);
    const roles:Record<string,string>={driver:'Truck driver',ferry:'Ferry operator',crane:'Crane operator',rescue:'Rescue assistant',pilot:'Helicopter pilot'};
    for(const value of PLAYER_ROLES)this.role.add(new Option(roles[value],value));
    this.role.onchange=()=>{if(this.canSend())this.client.send('profile',{role:this.role.value});};
    const taskPanel=this.panels.get('tasks')!;
    taskPanel.innerHTML='<p class="team-explanation">Volunteer for any open task. The host can suggest assignments; teammates accept them. Progress follows the expedition, and optional reports require visiting the real site.</p><div class="team-task-list"></div><section class="team-report" hidden></section>';
    this.taskList=taskPanel.querySelector('.team-task-list')!;this.report=taskPanel.querySelector('.team-report')!;
    const chatPanel=this.panels.get('chat')!;
    chatPanel.innerHTML='<p class="team-explanation">Messages are shared with this room. Keep rescue instructions short.</p><div class="team-chat-log" role="log" aria-live="polite" aria-label="Team messages"></div><form class="team-chat-form"><label>Message your crew<input type="text" name="teamMessage" autocomplete="off" aria-label="Team message" placeholder="Where do you need help?"></label><div><small class="team-chat-count"></small><button type="submit">Send message</button></div></form>';
    this.chatLog=chatPanel.querySelector('.team-chat-log')!;this.chatInput=chatPanel.querySelector('input')!;this.chatSubmit=chatPanel.querySelector('button')!;this.chatCount=chatPanel.querySelector('.team-chat-count')!;
    this.chatInput.maxLength=TEAM_LIMITS.chatLength;this.chatInput.oninput=()=>this.updateChatControls();
    chatPanel.querySelector('form')!.onsubmit=event=>{
      event.preventDefault();const text=this.chatInput.value.trim();
      if(!text||this.pendingChat||!this.canSend())return;
      this.pendingChat={text,at:Date.now(),seen:new Set((this.coordination?.messages||[]).map(message=>message.id))};this.client.send('teamChat',{text});this.updateChatControls();setText(this.feedback,'Waiting for the crew server to confirm your message…');
    };
    this.cleanFocus=containTeamDialog(root,()=>this.close());host.append(root);this.selectTab('commands');this.updateChatControls();
  }
  get isOpen(){return !this.element.hidden;}
  open(tab:TeamTab='commands',taskId?:string){
    if(!this.isOpen)this.previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
    this.element.hidden=false;releaseGameInput();document.exitPointerLock?.();this.selectTab(tab);
    if(taskId){this.taskContext.value=taskId;this.taskRows.get(taskId)?.root.scrollIntoView({block:'nearest'});}
    if(tab==='chat')this.chatInput.focus();else this.tabs.get(tab)!.focus();
  }
  close(restoreFocus=true){if(!this.isOpen)return;this.element.hidden=true;releaseGameInput();if(restoreFocus)this.previousFocus?.focus();}
  private selectTab(tab:TeamTab){this.tab=tab;for(const [id,panel] of this.panels){panel.hidden=id!==tab;const button=this.tabs.get(id)!;button.setAttribute('aria-selected',String(id===tab));button.tabIndex=id===tab?0:-1;}}
  private canSend(){if(this.client.connected)return true;setText(this.feedback,'The connection is recovering. Wait before sending a team request.');return false;}
  private updateChatControls(){setText(this.chatCount,`${this.chatInput.value.length}/${TEAM_LIMITS.chatLength}`);this.chatSubmit.disabled=!this.client.connected||!this.chatInput.value.trim()||!!this.pendingChat;}
  update(world:WorldSnapshot,state:TeamCoordinationState|null){
    this.coordination=state;
    const profiles=this.client.snapshot?.players||{},profileIds=Object.keys(profiles);
    const profileKey=profileIds.map(id=>`${id}:${profiles[id].nickname}:${profiles[id].connected}:${profiles[id].role}`).join('|');
    if(profileKey!==this.profilesKey){
      const selected=this.targetPlayer.value;this.targetPlayer.replaceChildren(new Option('Whole crew',''));
      for(const id of profileIds)if(profiles[id].connected&&id!==this.client.sessionId)this.targetPlayer.add(new Option(profiles[id].nickname,id));
      this.targetPlayer.value=profileIds.includes(selected)?selected:'';this.profilesKey=profileKey;
    }
    if(document.activeElement!==this.role)this.role.value=profiles[this.client.sessionId]?.role||'rescue';
    const tasks=state?.tasks||[],completed=tasks.filter(task=>task.status==='complete').length,optional=tasks.filter(task=>task.optional).length;
    setText(this.summary,`${Object.values(profiles).filter(player=>player.connected).length} crew connected · ${completed}/${tasks.length} tasks complete · ${world.S.aboard.length} aboard · ${world.S.sheltered.length} safe`);
    const taskOptionsKey=tasks.map(task=>task.id+task.title+task.status).join('|');
    if(taskOptionsKey!==this.taskOptionsKey){
      const selected=this.taskContext.value;this.taskContext.replaceChildren(new Option('No task selected',''));
      for(const task of tasks)this.taskContext.add(new Option(`${task.status==='complete'?'Completed · ':''}${task.title}`,task.id));
      this.taskContext.value=tasks.some(task=>task.id===selected)?selected:'';this.taskOptionsKey=taskOptionsKey;
    }
    const ids=new Set(tasks.map(task=>task.id));
    for(const [id,row] of this.taskRows)if(!ids.has(id)){row.root.remove();this.taskRows.delete(id);}
    for(const task of tasks)this.updateTask(task,profileKey);
    this.taskList.classList.toggle('team-empty',!tasks.length);
    this.taskList.setAttribute('aria-label',tasks.length?`${tasks.length} team tasks, ${optional} optional`:'Team tasks appear when the expedition starts');
    this.updateMessages(state);
    this.report.hidden=!state?.summary;
    if(state?.summary){
      const report=state.summary;
      setText(this.report,`${report.success?'Team rescue completed':'Expedition ended'} · ${report.rescued} people safe · ${report.delivered} supplies delivered · ${report.completedTasks} tasks completed (${report.optionalTasks} optional). ${report.crew.map(member=>`${member.nickname}: ${member.tasksCompleted} tasks`).join(' · ')}${report.failure?' · '+report.failure:''}`);
    }
    this.updateChatControls();
  }
  private updateTask(task:TeamTask,profileKey:string){
    let row=this.taskRows.get(task.id);
    if(!row){
      const root=document.createElement('div');root.setAttribute('role','article');root.className='team-task-card';root.dataset.taskId=task.id;
      root.innerHTML='<div class="team-task-top"><h3></h3><small></small></div><p class="team-task-description"></p><progress max="1"></progress><p class="team-task-progress"></p><div class="team-task-actions"></div>';
      row={root,title:root.querySelector('h3')!,description:root.querySelector('.team-task-description')!,meta:root.querySelector('small')!,progress:root.querySelector('progress')!,progressText:root.querySelector('.team-task-progress')!,actions:root.querySelector('.team-task-actions')!,actionsKey:''};
      this.taskRows.set(task.id,row);this.taskList.append(root);
    }
    const profiles=this.client.snapshot?.players||{},mine=task.assignedTo===this.client.sessionId,host=this.client.snapshot?.hostId===this.client.sessionId;
    row.root.dataset.taskStatus=task.status;row.root.dataset.taskAssigned=task.assignedTo||'';
    setText(row.title,task.title);setText(row.description,task.description);
    setText(row.meta,`${task.optional?'Optional':'Mission'} · ${task.status}${task.assignedTo?' · '+(mine?'you':profiles[task.assignedTo]?.nickname||'reserved teammate'):''}`);
    row.progress.value=Math.max(0,Math.min(1,task.progress));row.progress.setAttribute('aria-label',`${task.title} progress`);
    setText(row.progressText,`${task.progressLabel} · Suggested role: ${task.suggestedRole}`);
    const key=[task.status,task.assignedTo,host,this.client.connected,profileKey].join('|');
    if(key===row.actionsKey)return;row.actionsKey=key;row.actions.replaceChildren();
    const send=(action:'claim'|'accept'|'release'|'complete',playerId?:string)=>{
      if(this.canSend())this.client.send('teamTask',{action,taskId:task.id,playerId});
    };
    row.actions.append(teamButton('Locate',()=>{const latest=this.coordination?.tasks.find(item=>item.id===task.id)||task;this.locate(latest.target,latest.id);}));
    if(task.status==='complete')return;
    if(!task.assignedTo)row.actions.append(teamButton('Volunteer',()=>send('claim')));
    if(mine&&task.status==='assigned')row.actions.append(teamButton('Accept task',()=>send('accept')));
    if(mine){row.actions.append(teamButton('Verify / report',()=>send('complete')),teamButton('Release task',()=>send('release')));}
    if(host){
      const select=document.createElement('select');select.setAttribute('aria-label',`Assign ${task.title}`);select.add(new Option('Choose teammate',''));
      for(const [id,profile] of Object.entries(profiles))if(profile.connected)select.add(new Option(profile.nickname,id));
      select.value=task.assignedTo||'';
      row.actions.append(select,teamButton('Assign',()=>{if(select.value&&this.canSend())this.client.send('teamTask',{action:'assign',taskId:task.id,playerId:select.value});}));
    }
    for(const button of row.actions.querySelectorAll<HTMLButtonElement>('button'))if(button.textContent!=='Locate')button.disabled=!this.client.connected;
  }
  private updateMessages(state:TeamCoordinationState|null){
    const messages=state?.messages||[],ids=new Set(messages.map(message=>message.id));
    for(const [id,node] of this.messages)if(!ids.has(id)){node.remove();this.messages.delete(id);}
    const atBottom=this.chatLog.scrollTop+this.chatLog.clientHeight>=this.chatLog.scrollHeight-35;
    let appended=false;
    for(const message of messages){
      if(!this.messages.has(message.id)){
        const row=document.createElement('p'),name=document.createElement('strong'),text=document.createElement('span');
        row.dataset.messageId=message.id;row.dataset.messageKind=message.kind;
        name.textContent=message.nickname+(message.playerId===this.client.sessionId?' · you':'');
        name.style.color=this.client.snapshot?.players[message.playerId]?.color||'#e6c480';
        text.textContent=message.text;row.append(name,text);this.chatLog.append(row);this.messages.set(message.id,row);appended=true;
      }
      if(this.pendingChat&&message.kind==='chat'&&message.playerId===this.client.sessionId&&!this.pendingChat.seen.has(message.id)&&message.at>=this.pendingChat.at+this.client.serverTimeOffset-1000){
        if(this.chatInput.value.trim()===this.pendingChat.text)this.chatInput.value='';this.pendingChat=null;setText(this.feedback,'Message delivered to the crew.');
      }
    }
    if(appended&&atBottom)this.chatLog.scrollTop=this.chatLog.scrollHeight;
    if(this.pendingChat&&Date.now()-this.pendingChat.at>10000){this.pendingChat=null;setText(this.feedback,'No confirmation yet. Your draft is kept; check the connection before resending.');}
  }
  dispose(){this.cleanFocus();this.element.remove();this.taskRows.clear();this.messages.clear();}
}
