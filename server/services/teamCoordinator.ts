import { levelOf } from "../../src/levels";
import { DOCK, HP, PLACES, SHIP, roadX } from "../../shared/expeditionMap";
import { surveyFor } from "../../shared/vehiclePhysics";
import type { WorldSnapshot, PlayerGameState, VehicleId } from "../../shared/gameTypes";
import type { LobbyPlayer, PlayerRole } from "../../shared/networkTypes";
import { TEAM_COMMANDS, TEAM_LIMITS, type TeamTask, type TeamTarget, type TeamCoordinationState, type TeamTaskRequest, type TeamCommandRequest, type TeamMarkerRequest, type TeamMessage } from "../../shared/coordination";
import { ValidationError } from "../validation/messages";

type Crew = Pick<LobbyPlayer, "id" | "nickname" | "connected" | "role" | "x" | "z">;
type Definition = Omit<TeamTask, "assignedTo" | "status" | "progress" | "progressLabel"> & {
  operator?: VehicleId;
  measure: (world: WorldSnapshot) => [number, string];
  verified: (world: WorldSnapshot) => boolean;
  report?: (world: WorldSnapshot, player: PlayerGameState) => boolean;
};
const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const location = (id: string, label: string, p: { x: number; z: number }, kind: TeamTarget["kind"] = "location"): TeamTarget => ({ id, label, x: p.x, z: p.z, kind });
const ratio = (done: number, total: number): [number, string] => [Math.min(1, done / Math.max(1, total)), `${done} / ${total}`];

/** Describe work using original mission facts. No task can write the simulation. */
function plan(world: WorldSnapshot): Definition[] {
  const w = world, level = levelOf(w.missionId), defs: Definition[] = [];
  const add = (id: string, title: string, description: string, kind: TeamTask["kind"], target: TeamTarget, role: PlayerRole,
    verified: Definition["verified"], measure?: Definition["measure"], operator?: VehicleId) => {
    defs.push({ id, title, description, kind, target, suggestedRole: role, optional: false, verified,
      measure: measure || ((q) => verified(q) ? [1, "Verified from shared mission state"] : [0, "Work together; progress is verified by the server"]), operator });
  };
  const report = (id: string, title: string, description: string, kind: TeamTask["kind"], target: TeamTarget, role: PlayerRole,
    check: (q: WorldSnapshot, p: PlayerGameState) => boolean = (_q, p) => distance(p, target) <= 35) => {
    defs.push({ id, title, description, kind, target, suggestedRole: role, optional: true,
      verified: () => false, report: check, measure: () => [0, "Optional: approach the target, then Verify / report"] });
  };
  // Supply collection is shared. A parked truck can now be loaded by its driver,
  // a passenger or a nearby crew member using the same proximity-checked E action.
  for (let i = 0; i < level.depots.length; i++) {
    const depot = level.depots[i];
    add(`depot:${i}`, `Load ${depot.label}`, "Stop the truck beside the depot. A nearby crew member or passenger can hold E to load the actual supplies.", "supply",
      location(`depot:${i}`, depot.label, { x: roadX(w.missionId, depot.z), z: depot.z }, "cargo"), "rescue", q => !!q.depots[i]);
  }
  if (w.stage === 0) add("convoy:collection", "Drive the supply collection route", "Take the truck controls and visit the marked depots; other crew can load at each stop.", "transport", location("truck", "Supply truck", w.vehicles.truck, "vehicle"), "driver", q => q.depots.every(Boolean), q => ratio(q.depots.filter(Boolean).length, q.depots.length), "truck");
  if (w.stage >= 1) {
    level.inspections.forEach((check, i) => add(`inspection:${i}`, check.label, check.task, "preparation", location(`inspection:${i}`, check.label, { x: roadX(w.missionId, check.z), z: check.z }, "objective"), "rescue", q => q.inspection > i));
    add("convoy:ferry", "Park the convoy on the ferry", "The driver aligns the complete truck in the deck bay. Crew can report safe ramp alignment from the actual ramp.", "transport", location("ferry", "Ferry deck", w.vehicles.ferry, "vehicle"), "driver", q => q.stage >= 2, undefined, "truck");
  }
  if (w.stage >= 2) {
    add("ferry:crossing", "Operate the ferry crossing", "Take the ferry helm, pass every buoy gate, stop at the transfer berth and hold E to moor.", "transport", location("moor", "Transfer ghat", { x: DOCK.ferryX, z: DOCK.ferryZ }, "objective"), "ferry", q => q.stage >= 3, undefined, "ferry");
    add("ferry:channel", "Guide the ferry through its channel", "Use the tactical map and danger/stop commands while the helm passes the actual channel gates.", "navigation", location("channel", "Next channel gate", surveyFor(w.missionId).gates[Math.min(w.channelGate, level.gates - 1)] || w.vehicles.ferry), "ferry", q => q.channelGate >= level.gates || q.stage > 2, q => ratio(Math.min(q.channelGate, level.gates), level.gates));
  }
  if (w.stage >= 3) {
    add("convoy:crane", "Position the truck in the crane bay", "Take the truck off the ferry, align the entire bed in the bay, stop and confirm with E.", "transport", location("bay", "Crane loading bay", { x: 87, z: -82.5 }, "objective"), "driver", q => q.stage >= 4, undefined, "truck");
    if (w.missionId === 6) add("medical:kit", "Deliver the medical kit to the helipad", "The original helipad handover must be completed before the aerial rescue.", "supply", location("helipad", "Medical kit handover", HP.pad, "cargo"), "rescue", q => q.dockPhase >= 2 || q.stage >= 4);
  }
  if (w.stage >= 4) {
    add("launch:lashings", "Release the launch lashings", "Walk beside the launch and hold E while the crane operator prepares the controls.", "preparation", location("boat", "Launch straps", w.items.boat || w.vehicles.boat, "cargo"), "rescue", q => q.S.released);
    add("launch:boat", w.missionId === 5 ? "Lift the launch onto the ship" : "Launch the rescue boat", "Operate the real gantry: align, hook, lift, traverse, lower and release at the correct destination.", "transport", location("crane", "Crane controls", DOCK.console, "vehicle"), "crane", q => q.S.boatAfloat || q.S.boatOnShip, undefined, "crane");
    add("launch:supplies", "Transfer the supply lift", "Use the second physical crane lift to transfer the collected supplies. The server verifies the actual cargo locations.", "supply", location("cargo-bundle", "Supply pallet", w.items["cargo-bundle"] || w.vehicles.truck, "cargo"), "crane", q => q.stage >= 5);
  }
  if (w.stage >= 5) {
    if (w.missionId === 5) {
      add("ship:anchor", "Sail the cargo ship to its anchorage", "Operate the ship along the deep channel and anchor inside the marked ring.", "transport", location("anchor", "Ship anchorage", SHIP.anchor, "objective"), "ferry", q => q.shipPhase >= 1, undefined, "ship");
      add("ship:launch", "Lower the launch and supplies", "At anchor, hold E at the ship controls to lower the small boat and its cargo.", "supply", location("ship", "Anchored cargo ship", w.vehicles.ship, "vehicle"), "crane", q => q.shipPhase >= 2);
    }
    if (w.missionId === 6) {
      add("heli:roof", "Fly and winch the roof patient", "Pilot the helicopter and hold a stable hover above the roof until the real winch rescue finishes.", "rescue", location("patient:2", "School roof patient", HP.roof, "npc"), "pilot", q => q.heliPhase >= 5 || q.S.sheltered.includes(2), q => [q.heliPhase >= 5 ? 1 : Math.min(.95, q.heliPhase / 6 + q.winchT * .15), `Helicopter phase ${q.heliPhase} · winch ${Math.round(q.winchT * 100)}%`], "heli");
      add("heli:clinic", "Hand over the airlifted patient", "Land at the field clinic and hold E to hand the patient to medical staff.", "rescue", location("patient-clinic:2", "Field clinic helipad", HP.clinic, "npc"), "pilot", q => q.S.sheltered.includes(2), undefined, "heli");
    }
    const families = w.missionId === 3 ? [{ id: "patient", label: "Stretcher patient", ids: [2], pos: PLACES.A }]
      : w.missionId === 5 ? [{ id: "famB", label: "Bridgehead family", ids: [3, 4], pos: PLACES.B }]
      : [{ id: "famA", label: "Stranded family", ids: [0, 1], pos: PLACES.A },
        ...([4, 6].includes(w.missionId) ? [{ id: "famPorch", label: "Bridgehead resident", ids: [3], pos: PLACES.B }, { id: "famChar", label: "Char resident", ids: [4], pos: PLACES.CHAR }] : [])];
    for (const family of families) {
      add(`rescue:${family.id}`, `Board ${family.label.toLowerCase()}`, "Bring the boat beside this landing. A stopped-boat operator, passenger or crew member at the bank can hold E to board the people; retain enough free places.", "rescue", location(family.id, `${family.label} pickup site`, family.pos, "npc"), "rescue", q => family.ids.every(id => q.S.aboard.includes(id) || q.S.sheltered.includes(id)), q => { const n = family.ids.filter(id => q.S.aboard.includes(id) || q.S.sheltered.includes(id)).length; return [n / family.ids.length, `${n} / ${family.ids.length} aboard or safe`]; });
      add(`shelter:${family.id}`, `Shelter ${family.label.toLowerCase()}`, "Transport the rescued people to the correct shelter/clinic and hold E to complete the handover.", "rescue", location(`shelter:${family.id}`, w.missionId === 3 ? "Clinic ghat" : "School shelter", w.missionId === 3 ? PLACES.CLINIC : PLACES.SCHOOL, "npc"), "rescue", q => family.ids.every(id => q.S.sheltered.includes(id)), q => { const n = family.ids.filter(id => q.S.sheltered.includes(id)).length; return [n / family.ids.length, `${n} / ${family.ids.length} safe at shelter`]; });
    }
    const deliveries = w.missionId === 2 ? [{ id: "lifejackets", label: "Lifejackets", count: 2, pos: PLACES.A }, { id: "food", label: "Dry food", count: 2, pos: PLACES.CLINIC }]
      : w.missionId === 5 ? [{ id: "generator", label: "Generator", count: 1, pos: SHIP.anchor }, { id: "fuel", label: "Fuel", count: 1, pos: SHIP.anchor }, { id: "sacks", label: "Relief sacks", count: 1, pos: PLACES.CHAR }] : [];
    for (const delivery of deliveries) add(`delivery:${delivery.id}`, `Deliver ${delivery.label.toLowerCase()}`, "Use the actual mission cargo transfer at the marked destination. A task button cannot award supplies.", "supply", location(delivery.id, `${delivery.label} destination`, delivery.pos, "cargo"), "rescue", q => (q.S.delivered[delivery.id] || 0) >= delivery.count, q => ratio(Math.min(delivery.count, q.S.delivered[delivery.id] || 0), delivery.count));
    add("rescue:transport", "Operate rescue transport", "Drive the available rescue launch between outstanding landings and shelters. Other crew can navigate and perform safe stopped-boat interactions.", "transport", location("boat", "Rescue launch", w.vehicles.boat, "vehicle"), "ferry", q => q.done && q.success, undefined, "boat");
  }
  // At least four useful jobs exist with four crew, but every support job is
  // optional and no new two-player gate or role restriction is introduced.
  if (!w.done) {
    const target = location(`route:${w.objective.id}`, w.objective.label, w.objective, "objective");
    report(`support:${w.stage}:route`, "Scout the current route or landing", "Approach within 35 m of the real objective, then Verify / report, send Scout, or place a task-linked waypoint. This optional report never completes a mission objective.", "navigation", target, "ferry");
    const supportVehicle = w.stage < 2 || w.stage === 3 ? w.vehicles.truck : w.stage === 2 ? w.vehicles.ferry : w.stage === 4 ? w.vehicles.truck : w.vehicles.boat;
    const vehicleTarget = location(supportVehicle.id, `${supportVehicle.kind} preparation point`, supportVehicle, "vehicle");
    report(`support:${w.stage}:equipment`, "Check equipment and crew readiness", "Stand beside or ride in this stationary vehicle, then Verify / report to tell the team its equipment and crew are ready. This is an optional coordination check.", "preparation", vehicleTarget, "rescue", (q, p) => { const v = q.vehicles[supportVehicle.id]; return distance(p, v) <= 16 && Math.abs(v.speed) < .6 && p.jumpOffset < .05; });
    report(`support:${w.stage}:lookout`, "Act as the vehicle lookout", "Stay within 25 m of the working vehicle and report a clear route, stop request or danger using the team commands. Verify / report confirms your current lookout position.", "spotting", vehicleTarget, "driver", (q, p) => distance(p, q.vehicles[supportVehicle.id]) <= 25);
    if (w.stage === 4) report("support:launch:landing", "Prepare the launch landing", "Walk near the actual launch landing and Verify / report while the crane operator performs the lifts.", "preparation", location("launch-landing", "Launch landing", DOCK.launch), "rescue");
    if (w.stage === 5) {
      const needed = w.missionId === 3 && w.fleet.boat === 1 ? 1 : 2;
      report("support:rescue:seats", "Make room for rescued people", `Free at least ${needed} passenger/cargo places, remain within 16 m of the stopped launch, then Verify / report. Crew can step onto the bank to make space.`, "preparation", location("boat-seats", "Rescue launch places", w.vehicles.boat, "vehicle"), "rescue", (q, p) => distance(p, q.vehicles.boat) <= 16 && Math.abs(q.vehicles.boat.speed) < .6 && q.S.seat.filter(s => !s).length >= needed);
    }
  }
  return defs;
}

export class TeamCoordinator {
  readonly state: TeamCoordinationState = { revision: 0, round: 0, crewSize: 0, tasks: [], messages: [], markers: [], summary: null };
  private definitions = new Map<string, Definition>();
  private completions = new Map<string, string | null>();
  private optionalCompletions = new Set<string>();
  private declined = new Map<string, string>();
  private knownCrew = new Map<string, string>();
  private crewSignature = "";
  private sequence = 0;
  private signature = "";
  private world?: WorldSnapshot;
  private crew: Crew[] = [];

  reset(round: number) {
    this.state.round = round; this.state.tasks = []; this.state.messages = []; this.state.markers = []; this.state.summary = null;
    this.definitions.clear(); this.completions.clear(); this.optionalCompletions.clear(); this.declined.clear(); this.knownCrew.clear(); this.crewSignature = ""; this.signature = "";
    this.world = undefined; this.state.revision++;
  }
  sync(world: WorldSnapshot | undefined, profiles: Crew[], now = Date.now()): string {
    this.world = world; this.crew = profiles;
    const connected = profiles.filter(p => p.connected), ids = new Set(connected.map(p => p.id));
    for (const p of profiles) this.knownCrew.set(p.id, p.nickname);
    this.state.crewSize = connected.length;
    this.state.markers = this.state.markers.filter(m => ids.has(m.playerId) && m.expiresAt > now);
    if (world) {
      if (this.state.round !== world.round) { this.reset(world.round); this.world = world; this.crew = profiles; for (const p of profiles) this.knownCrew.set(p.id, p.nickname); this.state.crewSize = connected.length; }
      const definitions = plan(world);
      this.definitions = new Map(definitions.map(d => [d.id, d]));
      const previous = new Map(this.state.tasks.map(t => [t.id, t]));
      // Completed optional work remains visible in the report, without retaining
      // an unbounded history of obsolete, unfinished phase-local instructions.
      const history = this.state.tasks.filter(t => t.status === "complete" && !this.definitions.has(t.id)).slice(-8);
      const next = definitions.map(d => {
        const old = previous.get(d.id), [progress, progressLabel] = d.measure(world);
        const complete = this.completions.has(d.id) || d.verified(world);
        if (complete && !this.completions.has(d.id)) this.completions.set(d.id, old?.assignedTo || null);
        const assignedTo = old?.assignedTo && (complete || ids.has(old.assignedTo)) ? old.assignedTo : null;
        return { id: d.id, title: d.title, description: d.description, kind: d.kind, target: d.target, optional: d.optional, suggestedRole: d.suggestedRole,
          assignedTo, status: complete ? "complete" : assignedTo ? old!.status : "available", progress: complete ? 1 : Math.min(.99, Math.max(0, progress)), progressLabel: complete ? "Verified complete" : progressLabel } as TeamTask;
      });
      const crewSignature = connected.map(p => `${p.id}:${p.role}`).sort().join("|");
      if (crewSignature !== this.crewSignature) {
        this.declined.clear();
        for (const task of next) if (task.status === "assigned") { task.assignedTo = null; task.status = "available"; }
        this.crewSignature = crewSignature;
      }
      if (!world.done) {
        const workload = new Map(connected.map(p => [p.id, next.filter(t => t.assignedTo === p.id && t.status !== "complete").length]));
        const assignable = next.filter(t => !t.assignedTo && t.status !== "complete");
        // Current-stage transport and rescue/supply work come before support reports.
        assignable.sort((a, b) => Number(a.optional) - Number(b.optional) || Number(b.kind === "transport") - Number(a.kind === "transport"));
        for (const task of assignable) {
          const definition = this.definitions.get(task.id)!, operator = definition.operator && world.vehicles[definition.operator]?.owner;
          const candidates = connected.filter(p => (workload.get(p.id) || 0) < 2 && this.declined.get(task.id) !== p.id);
          candidates.sort((a, b) => ((workload.get(a.id) || 0) - (workload.get(b.id) || 0)) * 20 + Number(a.role !== task.suggestedRole) * 3 - Number(b.role !== task.suggestedRole) * 3 - Number(a.id === operator) * 12 + Number(b.id === operator) * 12 || a.id.localeCompare(b.id));
          const chosen = candidates[0];
          if (chosen) { task.assignedTo = chosen.id; task.status = "assigned"; workload.set(chosen.id, (workload.get(chosen.id) || 0) + 1); }
        }
      }
      this.state.tasks = [...next.filter(t => t.status !== "complete"), ...next.filter(t => t.status === "complete"), ...history].slice(0, TEAM_LIMITS.maxTasks);
      if (world.done && !this.state.summary) this.state.summary = {
        success: world.success, elapsed: Math.round(world.elapsed), rescued: world.S.sheltered.length,
        delivered: Object.values(world.S.delivered).reduce((n, q) => n + q, 0), completedTasks: this.completions.size,
        optionalTasks: this.optionalCompletions.size,
        crew: [...this.knownCrew].map(([playerId, nickname]) => ({ playerId, nickname, tasksCompleted: [...this.completions.values()].filter(id => id === playerId).length })), failure: world.failure,
      };
    }
    return this.serialize();
  }
  private serialize() {
    const value = JSON.stringify({ ...this.state, revision: 0 });
    if (value !== this.signature) { this.signature = value; this.state.revision++; }
    return JSON.stringify(this.state);
  }
  private player(id: string): Crew {
    const p = this.crew.find(p => p.id === id && p.connected);
    if (!p) throw new ValidationError("NOT_CONNECTED", "Reconnect before coordinating with your team.");
    return p;
  }
  private task(id: string) {
    const task = this.state.tasks.find(t => t.id === id);
    if (!task) throw new ValidationError("TASK_UNAVAILABLE", "That task has changed. Select a current team task.");
    return task;
  }
  taskRequest(playerId: string, hostId: string, request: TeamTaskRequest) {
    this.player(playerId);
    if (!this.world || this.world.done) throw new ValidationError("NOT_PLAYING", "Tasks are active during the expedition.");
    const task = this.task(request.taskId);
    if (task.status === "complete") return;
    if (request.action === "assign") {
      if (playerId !== hostId) throw new ValidationError("HOST_ONLY", "Only the host can assign another crew member.");
      this.player(request.playerId || ""); task.assignedTo = request.playerId!; task.status = "assigned"; this.declined.delete(task.id); return;
    }
    if (request.action === "claim") {
      if (task.assignedTo && task.assignedTo !== playerId) throw new ValidationError("TASK_ASSIGNED", "Ask the assigned teammate to release the task, or ask the host to reassign it.");
      task.assignedTo = playerId; task.status = "accepted"; this.declined.delete(task.id); return;
    }
    if (task.assignedTo !== playerId) throw new ValidationError("TASK_ASSIGNED", "Only this task's assigned crew member can accept, release or report it.");
    if (request.action === "accept") { task.status = "accepted"; return; }
    if (request.action === "release") { this.declined.set(task.id, playerId); task.assignedTo = null; task.status = "available"; return; }
    const definition = this.definitions.get(task.id), actor = this.world.players[playerId];
    if (!definition || !actor || (!definition.verified(this.world) && !(definition.report && definition.report(this.world, actor))))
      throw new ValidationError("TASK_NOT_COMPLETE", "The server has not verified this task. Perform the described action at its actual location first.");
    this.completions.set(task.id, playerId); if (task.optional) this.optionalCompletions.add(task.id);
    task.status = "complete"; task.progress = 1; task.progressLabel = "Verified complete";
  }
  command(playerId: string, request: TeamCommandRequest, now = Date.now()): TeamMessage {
    const p = this.player(playerId);
    if (request.targetPlayerId) this.player(request.targetPlayerId);
    if (request.taskId) this.task(request.taskId);
    if (request.key === "complete" && (!request.taskId || this.task(request.taskId).status !== "complete"))
      throw new ValidationError("TASK_NOT_COMPLETE", "Select a task the server has already verified complete before announcing completion.");
    const message: TeamMessage = { id: `message:${++this.sequence}`, kind: "command", playerId, nickname: p.nickname, text: TEAM_COMMANDS[request.key], key: request.key,
      ...(request.targetPlayerId ? { targetPlayerId: request.targetPlayerId } : {}), ...(request.taskId ? { taskId: request.taskId } : {}), x: p.x, z: p.z, at: now };
    this.append(message);
    if (request.taskId && ["scout", "ready", "danger", "stop"].includes(request.key)) this.tryReport(playerId, request.taskId);
    return message;
  }
  chat(playerId: string, text: string, now = Date.now()): TeamMessage {
    const p = this.player(playerId), message: TeamMessage = { id: `message:${++this.sequence}`, kind: "chat", playerId, nickname: p.nickname, text, x: p.x, z: p.z, at: now };
    this.append(message); return message;
  }
  private append(message: TeamMessage) { this.state.messages = [...this.state.messages.slice(-(TEAM_LIMITS.messages - 1)), message]; }
  marker(playerId: string, request: TeamMarkerRequest, now = Date.now()) {
    this.player(playerId);
    const task = request.taskId ? this.task(request.taskId) : undefined;
    const mine = this.state.markers.filter(m => m.playerId === playerId && m.expiresAt > now).slice(-(TEAM_LIMITS.markersPerPlayer - 1));
    this.state.markers = [...this.state.markers.filter(m => m.playerId !== playerId && m.expiresAt > now), ...mine,
      { id: `marker:${++this.sequence}`, kind: request.kind, playerId, x: request.x, z: request.z,
        label: task?.title || request.kind, ...(request.taskId ? { taskId: request.taskId } : {}), createdAt: now, expiresAt: now + TEAM_LIMITS.markerLifetimeMs }];
    if (task && distance(request, task.target) <= 35) this.tryReport(playerId, task.id);
  }
  private tryReport(playerId: string, taskId: string) {
    const task = this.task(taskId), definition = this.definitions.get(taskId), p = this.world?.players[playerId];
    if (task.optional && task.assignedTo === playerId && p && this.world && definition?.report?.(this.world, p)) {
      this.completions.set(taskId, playerId); this.optionalCompletions.add(taskId);
      task.status = "complete"; task.progress = 1; task.progressLabel = "Verified complete";
    }
  }
}
