import type { MultiplayerClient } from "./multiplayerClient";
import type { WorldSnapshot } from "../../shared/gameTypes";
import {readCoordination,type TeamCoordinationState} from '../../shared/coordination';
import {TeamCommands} from './teamCommands';
import {TeamMap} from './teamMap';
import "./multiplayerHUD.css";

/** A DOM HUD kept outside the existing expedition HUD. User-provided strings are always text nodes. */
export class MultiplayerHUD {
  readonly root = document.createElement("section");
  private roster: HTMLElement;
  private status: HTMLElement;
  private notice: HTMLElement;
  private result: HTMLElement;
  private resultTitle: HTMLElement;
  private resultText: HTMLElement;
  private restart: HTMLButtonElement;
  private nextUpdate = 0;
  private rows = new Map<string, HTMLElement>();
  private holdButton: HTMLButtonElement;
  private commands:TeamCommands;
  private teamMap:TeamMap;
  private taskSummary:HTMLButtonElement;
  private coordinationRaw='';
  private coordination:TeamCoordinationState|null=null;
  interacting = false;
  get blocksGameplayInput(){return this.commands.isOpen||this.teamMap.isOpen;}
  get activePanel(){return this.teamMap.isOpen?this.teamMap.element:this.commands.isOpen?this.commands.element:null;}
  constructor(
    host: HTMLElement,
    private client: MultiplayerClient,
  ) {
    this.root.className = "coop-hud";
    this.root.setAttribute("aria-label", "Online co-op team");
    this.root.innerHTML =
      '<header><span class="coop-live-dot"></span><b>ONLINE CO-OP</b><span class="coop-ping"></span></header><div class="coop-roster"></div><div class="coop-actions"></div><p class="coop-notice" role="status" aria-live="polite"></p><div class="coop-result" hidden><small>FLOOD GUARD / TEAM DISPATCH</small><h2></h2><p></p><div></div></div>';
    this.roster = this.root.querySelector(".coop-roster")!;
    this.status = this.root.querySelector(".coop-ping")!;
    this.notice = this.root.querySelector(".coop-notice")!;
    this.result = this.root.querySelector(".coop-result")!;
    this.resultTitle = this.result.querySelector("h2")!;
    this.resultText = this.result.querySelector("p")!;
    const actions = this.root.querySelector(".coop-actions")!;
    const button = (label: string, callback: () => void, parent = actions) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => {
        document.exitPointerLock?.();
        callback();
      };
      parent.append(b);
      return b;
    };
    button("V · Drive", () => client.sendAction({ type: "enter" }));
    button("G · Ride", () => client.sendAction({ type: "passenger" }));
    button("F · Exit", () => client.sendAction({ type: "exit" }));
    this.holdButton = button("Hold E · Interact", () => {});
    this.holdButton.onpointerdown = (e) => {
      e.preventDefault();
      this.holdButton.setPointerCapture(e.pointerId);
      this.interacting = true;
    };
    this.holdButton.onpointerup = this.holdButton.onpointercancel = () => {
      this.interacting = false;
    };
    this.teamMap=new TeamMap(host,client,taskId=>{this.teamMap.close(false);this.commands.open('tasks',taskId);});
    this.commands=new TeamCommands(host,client,(target,taskId)=>{this.commands.close(false);this.teamMap.open(target,taskId);});
    button('Team commands',()=>{this.interacting=false;this.teamMap.close(false);this.commands.open('commands');});
    button('Team map',()=>{this.interacting=false;this.commands.close(false);this.teamMap.open();});
    this.taskSummary=button('Team tasks · waiting for dispatch',()=>{this.interacting=false;this.teamMap.close(false);this.commands.open('tasks');},this.root);
    this.taskSummary.className='coop-team-summary';
    const group = this.result.querySelector("div")!;
    this.restart = button(
      "Restart expedition",
      () => client.send("restart", {}),
      group,
    );
    button(
      "Leave room",
      () => {
        void client.leave().finally(() => {
          location.href = "/#multiplayer";
          location.reload();
        });
      },
      group,
    );
    host.append(this.root);
  }
  update(world: WorldSnapshot, now: number): void {
    if (now < this.nextUpdate) return;
    this.nextUpdate = now + 150;
    const state = this.client.snapshot,
      profiles = state?.players || {},
      me = world.players[this.client.sessionId];
    const raw=state?.coordination||'';
    if(raw!==this.coordinationRaw){this.coordinationRaw=raw;this.coordination=readCoordination(raw);}
    this.commands.update(world,this.coordination);this.teamMap.update(world,this.coordination,now);
    const tasks=this.coordination?.tasks||[],mine=tasks.filter(task=>task.assignedTo===this.client.sessionId&&task.status!=='complete');
    this.taskSummary.textContent=tasks.length?`Tasks ${tasks.filter(task=>task.status==='complete').length}/${tasks.length} complete · ${mine.length} for you`:'Team tasks · waiting for dispatch';
    this.status.textContent = this.client.connected
      ? `${this.client.latency} ms · ${state?.code || ""}`
      : this.client.connectionStatus.toUpperCase();
    this.root.dataset.connection = this.client.connectionStatus;
    for (const [id, row] of this.rows)
      if (!profiles[id]) {
        row.remove();
        this.rows.delete(id);
      }
    for (const [id, info] of Object.entries(profiles)) {
      let row = this.rows.get(id);
      if (!row) {
        row = document.createElement("div");
        row.innerHTML = "<i></i><strong></strong><span></span>";
        this.rows.set(id, row);
        this.roster.append(row);
      }
      row.querySelector("i")!.style.background = info.color;
      row.querySelector("strong")!.textContent =
        `${info.nickname}${id === this.client.sessionId ? " · you" : ""}${id === state?.hostId ? " ★" : ""}`;
      const p = world.players[id];
      const distance =
        p && me ? Math.round(Math.hypot(p.x - me.x, p.z - me.z)) : 0;
      row.querySelector("span")!.textContent = !info.connected
        ? "reconnecting"
        : p?.vehicleId
          ? `${p.vehicleId} · ${p.seat === -1 ? "operator" : "riding"}`
          : `${info.role} · ${distance} m`;
    }
    const latest = this.client.notices[this.client.notices.length - 1];
    this.notice.textContent =
      latest && Date.now() - latest.at < 9000
        ? latest.text
        : !this.client.connected
          ? this.client.error ||
            "Your controls are paused while the connection recovers. Use Menu to leave the room."
          : "";
    this.result.hidden = !world.done;
    if (world.done) {
      document.exitPointerLock?.();
      this.resultTitle.textContent = world.success
        ? "Rescue complete. Together."
        : "Expedition ended";
      this.resultText.textContent = (world.success
        ? `${world.S.sheltered.length} people safe · ${Math.floor(world.elapsed / 60)}m ${Math.floor(world.elapsed % 60)}s · ${"★".repeat(world.stars)}${"☆".repeat(Math.max(0, 3 - world.stars))}`
        : world.failure)+(this.coordination?.summary?` · ${this.coordination.summary.completedTasks} tasks completed · ${this.coordination.summary.optionalTasks} optional reports`: '');
      this.restart.hidden = state?.hostId !== this.client.sessionId;
    }
  }
  dispose(): void {
    this.commands.dispose();this.teamMap.dispose();this.interacting=false;
    this.root.remove();
  }
}
