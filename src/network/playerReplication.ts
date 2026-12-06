import { levelOf } from '../levels';
import { BOAT_SPECS } from '../world/fleet';
import { sampleEnvironment } from '../world/environment';
import * as T from "three";
import { createHuman, poseHuman, updateHumanRealism } from "../graphics/humanFigure";
import type { WorldSnapshot, PlayerGameState } from "../../shared/gameTypes";
import type { MultiplayerClient, LobbyPlayer } from "./multiplayerClient";
import { seatPosition } from "../../shared/vehiclePhysics";

interface Avatar {
  root: T.Group;
  body: T.Group;
  label: T.Sprite;
  canvas: HTMLCanvasElement;
  material: T.SpriteMaterial;
  signature: string;
  labelText: string;
  seated: boolean;
  legs: (T.Object3D | undefined)[];
  arms: (T.Object3D | undefined)[];
  stride: number;
  x: number;
  z: number;
  ring: T.Mesh;
}
const roleLabel = (p: PlayerGameState, info?: LobbyPlayer) =>
  !p.connected
    ? "Reconnecting…"
    : p.vehicleId
      ? `${p.vehicleId.toUpperCase()} · ${p.seat < 0 ? "operator" : "passenger"}`
      : `${info?.role || "rescue"} · on foot`;

/** Four cached original human rigs; materials and nameplate textures change only when identity changes. */
export class PlayerReplication {
  private avatars = new Map<string, Avatar>();
  private scratch = new T.Vector3();
  private localFirstPerson=false;
  setLocalFirstPerson(value:boolean){this.localFirstPerson=value;}
  private pings = new Map<
    string,
    { root: T.Group; ring: T.Mesh; label: T.Sprite; expires: number }
  >();
  private unsubscribePing: () => void;
  constructor(
    private scene: T.Scene,
    private client: MultiplayerClient,
  ) {
    this.unsubscribePing = client.onMessage("chat", (message) => {
      if (
        !message ||
        !["help", "stop", "follow"].includes(message.key) ||
        !Number.isFinite(message.x) ||
        !Number.isFinite(message.z)
      )
        return;
      const previous = this.pings.get(message.playerId);
      if (previous) this.removePing(message.playerId);
      const root = new T.Group(),
        color = message.key === "help" ? 0xffc36b : 0x6adecc;
      root.position.set(message.x, 1.4, message.z);
      const ring = new T.Mesh(
        new T.RingGeometry(1.4, 1.62, 48),
        new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      root.add(ring);
      const canvas = document.createElement("canvas");
      canvas.width = 384;
      canvas.height = 112;
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#123540e8";
      g.beginPath();
      g.roundRect(0, 0, 384, 112, 18);
      g.fill();
      g.textAlign = "center";
      g.fillStyle = message.key === "help" ? "#ffca7c" : "#84e9d9";
      g.font = "bold 30px system-ui";
      g.fillText(message.key.toUpperCase(), 192, 43);
      g.fillStyle = "#edf4e8";
      g.font = "24px system-ui";
      g.fillText(String(message.nickname || "Teammate"), 192, 83, 350);
      const texture = new T.CanvasTexture(canvas);
      texture.colorSpace = T.SRGBColorSpace;
      const label = new T.Sprite(
        new T.SpriteMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      label.position.y = 5;
      label.scale.set(7, 2.04, 1);
      root.add(label);
      scene.add(root);
      this.pings.set(message.playerId, {
        root,
        ring,
        label,
        expires: performance.now() + 10000,
      });
    });
  }

  private create(info: LobbyPlayer): Avatar {
    const root = new T.Group();
    root.name = `CoopPlayer:${info.id}`;
    const body = createHuman({
      outfit: info.appearance % 2 ? "salwar" : "lungi_shirt",
      uniform: true,
      primary: new T.Color(info.color).getHex(),
      secondary: info.appearance >= 2 ? 0xe7ebe2 : 0x183e49,
      lifeJacket: true,
      orangeCap: true,
      female: info.appearance % 2 === 1,
      seed: 60 + info.appearance * 31,
      height: 1.75,
    });
    body.traverse((node) => {
      if (node instanceof T.Mesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    root.add(body);
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 128;
    const texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    const material = new T.SpriteMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    const label = new T.Sprite(material);
    label.position.y = 2.5;
    root.add(label);
    const ring = new T.Mesh(
      new T.RingGeometry(0.42, 0.52, 32),
      new T.MeshBasicMaterial({
        color: info.color,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    root.add(ring);
    this.scene.add(root);
    return {
      root,
      body,
      canvas,
      material,
      label,
      ring,
      signature: `${info.appearance}:${info.color}`,
      labelText: "",
      seated: false,
      legs: [body.getObjectByName("legL"), body.getObjectByName("legR")],
      arms: [
        body.getObjectByName("leftArmPivot"),
        body.getObjectByName("rightArmPivot"),
      ],
      stride: 0,
      x: 0,
      z: 0,
    };
  }

  update(
    world: WorldSnapshot,
    camera: T.Camera,
    dt: number,
    time: number,
  ): void {
    for (const [id, ping] of this.pings) {
      if (performance.now() > ping.expires) {
        this.removePing(id);
        continue;
      }
      ping.ring.scale.setScalar(1 + 0.24 * Math.sin(time * 4));
      const size = Math.max(
        5,
        Math.min(28, camera.position.distanceTo(ping.root.position) * 0.06),
      );
      ping.label.scale.set(size, (size * 112) / 384, 1);
    }
    const profiles = this.client.snapshot?.players || {};
    for (const [id, old] of this.avatars)
      if (!world.players[id] || !profiles[id]) {
        this.disposeAvatar(old);
        this.avatars.delete(id);
      }
    for (const [id, p] of Object.entries(world.players)) {
      const info = profiles[id];
      if (!info) continue;
      let a = this.avatars.get(id);
      if (a && a.signature !== `${info.appearance}:${info.color}`) {
        this.disposeAvatar(a);
        this.avatars.delete(id);
        a = undefined;
      }
      if (!a) {
        a = this.create(info);
        this.avatars.set(id, a);
        a.x = p.x;
        a.z = p.z;
      }
      this.scratch.set(p.x, p.y, p.z);
      let yaw = p.heading + Math.PI,
        scale = 1;
      const v = world.vehicles[p.vehicleId];
      const seated = !!v && ["truck", "boat", "heli", "ship"].includes(v.kind);
      if (v) {
        const pose = seatPosition(v, p.seat);
        this.scratch.set(pose.x, pose.y, pose.z);
        if(v.dynamics&&!v.parentId&&v.kind!=='heli'){
          const c=Math.cos(v.heading),sn=Math.sin(v.heading),dx=pose.x-v.x,dz=pose.z-v.z;
          this.scratch.set(c*dx-sn*dz,pose.y-v.y,sn*dx+c*dz).applyEuler(new T.Euler(v.dynamics.pitch,v.heading,v.dynamics.roll,'YXZ'));
          const extraDraft=v.kind==='boat'?Math.max(0,v.dynamics.draft-BOAT_SPECS.draft[world.fleet.boat]*levelOf(world.missionId).boatScale):0;
          this.scratch.add(new T.Vector3(v.x,v.y+(v.kind==='truck'?0:v.dynamics.heave-extraDraft),v.z));
        }
        scale =
          v.kind === "truck"
            ? 0.79
            : v.kind === "boat"
              ? 0.93
              : v.kind === "heli"
                ? 0.8
                : 1;
        yaw = v.heading + Math.PI;
      }
      a.root.position.copy(this.scratch);
      a.body.rotation.y = yaw;
      a.body.scale.setScalar(scale);
      if (a.seated !== seated) {
        poseHuman(a.body, seated, true);
        a.seated = seated;
      }
      const travel = Math.hypot(p.x - a.x, p.z - a.z);
      a.x = p.x;
      a.z = p.z;
      const moving = !v && p.animation !== "idle" && travel < 4;
      a.stride += moving ? travel * 2.4 : dt * 1.2;
      const swing = moving
        ? Math.sin(a.stride) * 0.6
        : Math.sin(time * 1.8 + info.appearance) * 0.025;
      if (!seated) {
        a.legs.forEach((leg, i) => {
          if (leg) leg.rotation.x = (i ? 1 : -1) * swing;
        });
        a.arms.forEach((arm, i) => {
          if (arm)
            arm.rotation.x =
              (i ? -1 : 1) * swing * 0.85 + (p.hold > 0 ? 0.55 : 0);
        });
      }
      updateHumanRealism(a.body,{time,dt,speed:moving?Math.min(5.4,travel/Math.max(.001,dt)):0,distance:moving?travel:0,seated,operator:!!v&&p.seat<0,interacting:p.hold>0,rain:sampleEnvironment(world.environment,world.elapsed,p.x,p.z).rain});
      a.ring.visible = !v;
      const title = `${info.nickname}${id === this.client.sessionId ? " · YOU" : ""}`;
      const detail = roleLabel(p, info);
      const text = `${title}|${detail}`;
      if (text !== a.labelText) {
        a.labelText = text;
        const g = a.canvas.getContext("2d")!;
        g.clearRect(0, 0, 512, 128);
        g.fillStyle = "rgba(8,31,38,.88)";
        g.beginPath();
        g.roundRect(4, 4, 504, 120, 18);
        g.fill();
        g.fillStyle = info.color;
        g.fillRect(20, 23, 5, 77);
        g.textAlign = "center";
        g.fillStyle = "#f4f3e8";
        g.font = "600 34px system-ui,sans-serif";
        g.fillText(title, 266, 52, 452);
        g.fillStyle = p.connected ? "#bfdbd5" : "#efb64e";
        g.font = "24px system-ui,sans-serif";
        g.fillText(detail, 266, 91, 452);
        a.material.map!.needsUpdate = true;
      }
      const distance = camera.position.distanceTo(a.root.position);
      const local = world.players[this.client.sessionId];
      // The roster already lists a shared crew. One operator label identifies a remote vehicle.
      a.label.visible =
        distance < 220 &&
        id !== this.client.sessionId &&
        (!p.vehicleId || (p.seat === -1 && local?.vehicleId !== p.vehicleId));
      const size = Math.max(3.4, Math.min(15, distance * 0.08));
      a.label.scale.set(size, size / 4, 1);
      a.label.position.y = seated ? 2.1 : 2.5;
      a.material.opacity = p.connected ? 1 : 0.6;
      a.root.visible = distance < 450;
      a.body.visible=!(this.localFirstPerson&&id===this.client.sessionId);
      if(!a.body.visible){a.label.visible=false;a.ring.visible=false;}
    }
    // Nearby crew can stand shoulder to shoulder. Keep their models and roster,
    // but suppress overlapping billboards rather than stacking unreadable names.
    if (camera instanceof T.PerspectiveCamera) {
      camera.updateMatrixWorld();
      const occupied: {
        left: number;
        right: number;
        top: number;
        bottom: number;
      }[] = [];
      const labels = [...this.avatars.values()]
        .filter((a) => a.label.visible)
        .sort(
          (a, b) =>
            camera.position.distanceToSquared(a.root.position) -
            camera.position.distanceToSquared(b.root.position),
        );
      for (const a of labels) {
        this.scratch.copy(a.root.position);
        this.scratch.y += a.label.position.y;
        const distance = camera.position.distanceTo(this.scratch);
        this.scratch.project(camera);
        const halfHeight =
          (a.label.scale.y /
            (Math.max(distance, 1) * Math.tan((camera.fov * Math.PI) / 360))) *
          0.5;
        const halfWidth = (halfHeight * 4) / camera.aspect;
        const rect = {
          left: this.scratch.x - halfWidth - 0.012,
          right: this.scratch.x + halfWidth + 0.012,
          top: this.scratch.y + halfHeight + 0.012,
          bottom: this.scratch.y - halfHeight - 0.012,
        };
        if (
          this.scratch.z > 1 ||
          this.scratch.z < -1 ||
          occupied.some(
            (r) =>
              rect.left < r.right &&
              rect.right > r.left &&
              rect.bottom < r.top &&
              rect.top > r.bottom,
          )
        )
          a.label.visible = false;
        else occupied.push(rect);
      }
    }
  }

  private disposeAvatar(a: Avatar): void {
    this.scene.remove(a.root);
    const geometries = new Set<T.BufferGeometry>(),
      materials = new Set<T.Material>(),
      textures = new Set<T.Texture>();
    a.root.traverse((node) => {
      const mesh = node as T.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      for (const mat of Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [])
        materials.add(mat);
    });
    materials.forEach((mat) => {
      for (const value of Object.values(mat))
        if (value instanceof T.Texture) textures.add(value);
      mat.dispose();
    });
    textures.forEach((t) => { if(!t.userData.sharedProceduralSurface)t.dispose(); });
    geometries.forEach((g) => g.dispose());
  }
  private removePing(id: string): void {
    const p = this.pings.get(id);
    if (!p) return;
    p.root.removeFromParent();
    p.ring.geometry.dispose();
    (p.ring.material as T.Material).dispose();
    p.label.material.map?.dispose();
    p.label.material.dispose();
    this.pings.delete(id);
  }
  dispose(): void {
    this.avatars.forEach((a) => this.disposeAvatar(a));
    this.avatars.clear();
    this.unsubscribePing();
    for (const id of this.pings.keys()) this.removePing(id);
  }
}
