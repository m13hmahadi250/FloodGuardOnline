import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clipboard,
  Compass,
  Copy,
  Crown,
  DoorOpen,
  Globe2,
  LifeBuoy,
  LoaderCircle,
  LockKeyhole,
  Radio,
  Settings2,
  ShieldCheck,
  Signal,
  Truck,
  Users,
  Waves,
  X,
} from "lucide-react";
import * as THREE from "three";
import { createHuman } from "../graphics/humanFigure";
import { normalizeServerAddress, buildInvitationUrl } from "../network/serverAddress";
import { parseServerDirectory, probeServerDirectory, type ServerProbe } from "../network/serverDirectory";
import { LEVELS, levelOf } from "../levels";
import {
  MultiplayerClient,
  PLAYER_COLORS,
  PLAYER_ROLES,
  connectionError,
  defaultServerUrl,
  readPreferences,
  savePreferences,
  type PlayerProfile,
  type PlayerRole,
} from "../network/multiplayerClient";
import "../multiplayer.css";

const ROLE_LABELS: Record<PlayerRole, string> = {
  driver: "Truck driver",
  ferry: "Ferry operator",
  crane: "Crane operator",
  rescue: "Rescue assistant",
  pilot: "Helicopter pilot",
};
const APPEARANCES = [
  "Rescue crew · A",
  "Rescue crew · B",
  "Field medic · A",
  "Field medic · B",
];
// Original garage order is the network variant index; every crew uses one shared fleet.
const TRUCK_VARIANTS = [
  "Riverline flatbed",
  "Rapid-response carrier",
  "Six-wheel heavy haul",
];
const BOAT_VARIANTS = [
  "Open rescue launch",
  "Canopy ambulance",
  "Inflatable patrol RIB",
];

/** The same original human rig/materials used in the expedition, lit for the roster. */
function CharacterPreview({
  appearance,
  color,
}: {
  appearance: number;
  color: string;
}) {
  const mount = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mount.current) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      return;
    }
    const element = mount.current;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setSize(210, 238);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    element.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 210 / 238, 0.1, 30);
    camera.position.set(2.15, 1.55, 3.2);
    camera.lookAt(0, 0.98, 0);
    const model = createHuman({
      outfit: appearance % 2 ? "salwar" : "lungi_shirt",
      primary: parseInt(color.slice(1), 16),
      secondary: appearance >= 2 ? 0xe7ebe2 : 0x183e49,
      uniform: true,
      female: !!(appearance % 2),
      lifeJacket: true,
      orangeCap: true,
      seed: 60 + appearance * 31,
      height: 1.75,
    });
    model.rotation.y = -0.2;
    scene.add(model);
    scene.add(new THREE.HemisphereLight(0xfff1d7, 0x38584c, 3));
    const key = new THREE.DirectionalLight(0xffedce, 3.5);
    key.position.set(3, 5, 4);
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x65c1b6, 2);
    fill.position.set(-3, 2, -2);
    scene.add(fill);
    const foot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.6, 0.07, 48),
      new THREE.MeshStandardMaterial({ color: 0x30594c, roughness: 0.9 }),
    );
    foot.position.y = -0.04;
    scene.add(foot);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.53, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.005;
    scene.add(ring);
    let frame = 0;
    let last = 0;
    let visible = true;
    let disposed = false;
    const upper = model.getObjectByName("upperBody");
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const animate = (t: number) => {
      frame = 0;
      if (disposed || document.hidden || !visible) return;
      if (reducedMotion.matches) { renderer.render(scene, camera); return; }
      frame = requestAnimationFrame(animate);
      if (t - last < 33) return;
      last = t - (t - last) % (1000 / 30);
      model.rotation.y = -0.2 + Math.sin(t * 0.0004) * 0.14;
      if (upper) upper.position.y = Math.sin(t * 0.0017) * 0.004;
      renderer.render(scene, camera);
    };
    const updateVisibility = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      if (!disposed && !document.hidden && visible) frame = requestAnimationFrame(animate);
    };
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
      visible = entries[0]?.isIntersecting ?? true;
      updateVisibility();
    });
    observer?.observe(element);
    document.addEventListener("visibilitychange", updateVisibility);
    reducedMotion.addEventListener("change", updateVisibility);
    updateVisibility();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
      reducedMotion.removeEventListener("change", updateVisibility);
      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();
      const textures = new Set<THREE.Texture>();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          geometries.add(object.geometry);
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material]) {
            materials.add(material);
            for (const value of Object.values(material))
              if (value instanceof THREE.Texture) textures.add(value);
          }
        }
      });
      geometries.forEach((g) => g.dispose());
      textures.forEach((t) => {
        if (!t.userData.sharedProceduralSurface) t.dispose();
      });
      materials.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [appearance, color]);
  return (
    <div
      className="mp-character"
      ref={mount}
      aria-label={`${APPEARANCES[appearance]} character preview`}
    />
  );
}

function Multiplayer({
  onLaunch,
}: {
  onLaunch: (client: MultiplayerClient) => void;
}) {
  const initial = useRef(readPreferences()).current;
  const directory = useRef((() => {
    try { return { regions: parseServerDirectory(import.meta.env.VITE_MULTIPLAYER_SERVERS, location.protocol), error: "" }; }
    catch (error) { return { regions: [], error: String((error as Error).message) }; }
  })()).current;
  const regions = directory.regions;
  const inviteRegion = new URLSearchParams(location.search).get("region") || "";
  const [regionId, setRegionId] = useState(() => {
    if (regions.some(r => r.id === inviteRegion)) return inviteRegion;
    try {
      const prior = normalizeServerAddress(initial.serverUrl || "", location.protocol);
      return regions.find(r => r.url === prior)?.id || "auto";
    } catch { return "auto"; }
  });
  const [regionProbes, setRegionProbes] = useState<ServerProbe[]>([]);
  const [regionNotice, setRegionNotice] = useState("");
  const [selectingRegion, setSelectingRegion] = useState(false);
  const [nickname, setNickname] = useState(initial.nickname || "");
  const [color, setColor] = useState<string>(
    PLAYER_COLORS.includes(initial.color as any)
      ? initial.color!
      : PLAYER_COLORS[0],
  );
  const [appearance, setAppearance] = useState(
    initial.appearance && initial.appearance >= 0 && initial.appearance < 4
      ? initial.appearance
      : 0,
  );
  const [role, setRole] = useState<PlayerRole>(
    PLAYER_ROLES.includes(initial.role as PlayerRole)
      ? initial.role!
      : "rescue",
  );
  const [serverUrl, setServerUrl] = useState(
    regions.find(r => r.id === regionId)?.url || regions[0]?.url || import.meta.env.VITE_MULTIPLAYER_URL?.trim() || initial.serverUrl || defaultServerUrl(),
  );
  const [mode, setMode] = useState<"create" | "join" | "quick">(
    new URLSearchParams(location.search).has("room") ? "join" : "create",
  );
  const [code, setCode] = useState(
    new URLSearchParams(location.search).get("room") || "",
  );
  const [missionId, setMissionId] = useState(1);
  const [capacity, setCapacity] = useState(4);
  const [isPublic, setIsPublic] = useState(false);
  const [truckVariant, setTruckVariant] = useState(0);
  const [boatVariant, setBoatVariant] = useState(0);
  const [client, setClient] = useState<MultiplayerClient | null>(null);
  const [formError, setFormError] = useState("");
  const [copied, setCopied] = useState(false);
  const [noMatch, setNoMatch] = useState(false);
  const [showServer, setShowServer] = useState(() => !serverUrl.trim());
  const [restoring, setRestoring] = useState(true);
  const [, refresh] = useState(0);
  const launched = useRef(false);
  const nickInput = useRef<HTMLInputElement>(null);
  const state = client?.room ? client.snapshot : null;
  const inRoom = !!state && !!client?.room;
  const busy = restoring || selectingRegion || client?.status === "connecting";
  const me = state?.players[client?.sessionId || ""];
  const isHost = !!state && state.hostId === client?.sessionId;
  const current = levelOf(state?.missionId || missionId);
  const roster = state ? Object.entries(state.players) : [];
  const allReady =
    roster.length >= 2 && roster.every(([, p]) => p.ready && p.connected);
  const profile = (): PlayerProfile => ({
    nickname: nickname.trim(),
    color,
    appearance,
    role,
  });

  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    void (async () => {
      try {
        if (directory.error) throw new Error(directory.error);
        if (inviteRegion && !regions.some(r => r.id === inviteRegion)) throw new Error("This invitation uses a server region that is not configured on this website. Ask the host for a current invitation link.");
        let endpoint = serverUrl;
        if (regions.length && regionId === "auto") {
          setRegionNotice("Finding a nearby available server…");
          const probe = await probeServerDirectory(regions, { signal: abort.signal });
          if (!active) return;
          setRegionProbes(probe.results);
          const selected = probe.selected || regions[0];
          endpoint = selected.url;
          setRegionNotice(probe.selected ? `Selected ${selected.name} using measured connection latency.` : "No region answered the health check. You can still retry the selected server.");
        }
        if (!active) return;
        setServerUrl(endpoint);
        const connection = new MultiplayerClient(endpoint);
        setClient(connection);
        await connection.restore();
      } catch (error) {
        if (active) setFormError(connectionError(error));
      } finally { if (active) setRestoring(false); }
    })();
    return () => {
      active = false;
      abort.abort();
    };
    // Connection is intentionally retained when the lobby hands off to the expedition.
  }, []);

  const chooseRegion = async (id: string) => {
    if (inRoom || busy) return;
    setSelectingRegion(true);setFormError("");setNoMatch(false);setRegionId(id);
    try {
      let selected = regions.find(region => region.id === id);
      if (id === "auto") {
        setRegionNotice("Measuring available regions…");
        const probe = await probeServerDirectory(regions);
        setRegionProbes(probe.results); selected = probe.selected || regions[0];
        setRegionNotice(probe.selected ? `Selected ${selected!.name} using measured connection latency.` : "No region answered. Retry when your connection is available.");
      } else setRegionNotice("");
      if (selected) {
        client?.dispose();
        setServerUrl(selected.url);setClient(new MultiplayerClient(selected.url));
      }
    } catch (error) { setFormError(connectionError(error)); }
    finally { setSelectingRegion(false); }
  };
  useEffect(() => {
    if (!client) return;
    const unsubscribe = client.subscribe(() => refresh((n) => n + 1));
    refresh((n) => n + 1);
    return unsubscribe;
  }, [client]);
  useEffect(() => {
    if (!state || !client) return;
    setMissionId(state.missionId);
    setCapacity(state.capacity);
    setIsPublic(state.isPublic);
    setTruckVariant(state.truckVariant ?? 0);
    setBoatVariant(state.boatVariant ?? 0);
    if (me) {
      setNickname(me.nickname);
      setColor(me.color);
      setAppearance(me.appearance);
      setRole(me.role);
    }
    if (state.phase !== "lobby" && !launched.current) {
      launched.current = true;
      onLaunch(client);
    }
  }, [state, client, onLaunch]);

  const connect = async (
    action: "create" | "join" | "quick",
    publicFallback = false,
  ) => {
    if (busy) return;
    setFormError("");
    setNoMatch(false);
    if (nickname.trim().length < 2) {
      setFormError("Enter a nickname with at least two characters.");
      nickInput.current?.focus();
      return;
    }
    let connection = client;
    try {
      const normalized = normalizeServerAddress(serverUrl, location.protocol);
      if (!connection || connection.serverUrl !== normalized) {
        connection?.dispose();
        connection = new MultiplayerClient(serverUrl);
        setClient(connection);
      }
      savePreferences(profile(), serverUrl);
      if (action === "create")
        await connection.create({
          ...profile(),
          missionId,
          capacity,
          isPublic: publicFallback || isPublic,
          truckVariant,
          boatVariant,
        });
      if (action === "join" || action === "quick") {
        // Codes work across the configured regional directory. An invitation's
        // explicit region remains pinned to its host; never guess from geography.
        const searchRegions = !inviteRegion && (action === "join" || regionId === "auto") ? regions : [];
        const candidates = [...new Set([connection.serverUrl, ...searchRegions.map(region => region.url)])];
        let lastError: unknown;
        for (let index = 0; index < candidates.length; index++) {
          if (index) {
            connection.dispose();connection = new MultiplayerClient(candidates[index]);setClient(connection);
          }
          try {
            if (action === "join") await connection.join(code, profile());
            else await connection.quickMatch(profile());
            setServerUrl(connection.serverUrl);savePreferences(profile(), connection.serverUrl);
            lastError = undefined;break;
          } catch (error) {
            lastError = error;
            if (!/no rooms found|not found|not available|does not exist|expired|invalid room|fetch|network|timeout|connect/i.test(String((error as Error).message))) throw error;
          }
        }
        if (lastError) throw lastError;
      }
    } catch (e) {
      if (
        action === "quick" &&
        /no rooms found|not found|not available/i.test((e as Error).message)
      ) {
        setNoMatch(true);
        connection?.clearError();
      } else setFormError(connectionError(e));
    }
  };
  const updateProfile = (patch: Partial<PlayerProfile>) => {
    if (inRoom) {
      client!.clearError();
      client!.request("profile", { ...profile(), ...patch });
      return;
    }
    if (patch.color) setColor(patch.color);
    if (patch.appearance !== undefined) setAppearance(patch.appearance);
    if (patch.role) setRole(patch.role);
  };
  const updateSettings = (patch: {
    missionId?: number;
    capacity?: number;
    isPublic?: boolean;
    truckVariant?: number;
    boatVariant?: number;
  }) => {
    if (inRoom) {
      if (isHost) {
        client!.clearError();
        // Send only the changed setting so a rapid second selection cannot
        // overwrite an earlier setting while its authoritative patch is in flight.
        client!.request("settings", patch);
      }
      return;
    }
    if (patch.missionId !== undefined) setMissionId(patch.missionId);
    if (patch.capacity !== undefined) setCapacity(patch.capacity);
    if (patch.isPublic !== undefined) setIsPublic(patch.isPublic);
    if (patch.truckVariant !== undefined) setTruckVariant(patch.truckVariant);
    if (patch.boatVariant !== undefined) setBoatVariant(patch.boatVariant);
  };
  const copyInvite = async (invite: boolean) => {
    const roomCode = state?.code || "";
    const region = regions.find(region => region.url === client?.serverUrl);
    let link = "";
    try {
      if (invite) link = buildInvitationUrl(location.href, import.meta.env.VITE_PUBLIC_APP_URL, roomCode, region?.id);
      await navigator.clipboard.writeText(invite ? link : roomCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFormError(
        link || !invite ? `Copy this ${invite ? "invite link" : "room code"}: ${invite ? link : roomCode}` : "The invitation website URL is not valid. Share the room code instead.",
      );
    }
  };
  const leave = async () => {
    await client?.leave();
    launched.current = false;
    setFormError("");
    setNoMatch(false);
  };
  const error = formError || client?.error;

  return (
    <main className="mp-shell">
      <div className="mp-scenery" aria-hidden="true" />
      <header className="mp-header">
        <a
          href={location.pathname}
          onClick={(event) => {
            if (client && (client.room || busy)) {
              event.preventDefault();
              void client
                .leave()
                .finally(() => location.assign(location.pathname));
            }
          }}
          className="mp-back"
          aria-label="Back to single player menu"
        >
          <ArrowLeft size={17} />
          <span>Main menu</span>
        </a>
        <div className="mp-wordmark">
          <Waves size={27} />
          <strong>FLOODGUARD</strong>
          <span>ONLINE CO-OP</span>
        </div>
        <div
          className={`mp-status mp-${client?.status || "idle"}`}
          role="status"
        >
          <span className="mp-status-dot" />
          {client?.status === "connected" ? (
            <>
              <Signal size={15} />
              {client.pingMs ? `${client.pingMs} ms` : "Connected"}
            </>
          ) : client?.status === "reconnecting" ? (
            "Reconnecting…"
          ) : busy ? (
            "Connecting…"
          ) : (
            "2–4 rescuers"
          )}
        </div>
      </header>
      <div className="mp-content">
        <div className="mp-title-row">
          <div>
            <span className="mp-kicker">
              RIVER ATLAS OF BANGLADESH / COOPERATIVE EXPEDITIONS
            </span>
            <h1>
              {inRoom ? "Your rescue crew." : "Every rescue takes a team."}
            </h1>
            <p>
              {inRoom
                ? "Gather your crew, review the operation, and signal ready."
                : "One river. One mission. Join your friends on the water."}
            </p>
          </div>
          <span className="mp-stamp">
            <LifeBuoy />
            FIELD
            <br />
            OPERATIONS
          </span>
        </div>
        {error && (
          <div className="mp-alert" role="alert">
            <ShieldCheck size={19} />
            <span>{error}</span>
            <button
              onClick={() => {
                setFormError("");
                client?.clearError();
              }}
              aria-label="Dismiss message"
            >
              <X size={17} />
            </button>
          </div>
        )}
        {client?.status === "reconnecting" && (
          <div className="mp-alert mp-alert-info" role="status">
            <LoaderCircle className="mp-spin" size={19} /> Your seat is reserved
            while we reconnect. Your team’s mission continues on the server.
          </div>
        )}
        <div className="mp-grid">
          <section
            className="mp-paper mp-crew-card"
            aria-labelledby="crew-heading"
          >
            <div className="mp-section-heading">
              <div>
                <span className="mp-kicker">01 / THE CREW</span>
                <h2 id="crew-heading">
                  {inRoom ? "Expedition roster" : "Your field identity"}
                </h2>
              </div>
              <Users size={22} />
            </div>
            {!inRoom ? (
              <>
                <div className="mp-profile">
                  <CharacterPreview appearance={appearance} color={color} />
                  <div className="mp-profile-fields">
                    <label htmlFor="mp-name">Nickname</label>
                    <input
                      ref={nickInput}
                      id="mp-name"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      placeholder="Your name on the radio"
                      maxLength={24}
                      minLength={2}
                      autoComplete="nickname"
                      aria-describedby="mp-name-help"
                    />
                    <small id="mp-name-help">
                      Visible to your crew · 2–24 characters
                    </small>
                    <label htmlFor="mp-appearance">Appearance</label>
                    <select
                      id="mp-appearance"
                      value={appearance}
                      onChange={(e) =>
                        updateProfile({ appearance: +e.target.value })
                      }
                    >
                      {APPEARANCES.map((name, i) => (
                        <option key={name} value={i}>
                          {name}
                        </option>
                      ))}
                    </select>
                    <label>Team color</label>
                    <div
                      className="mp-swatches"
                      role="group"
                      aria-label="Player color"
                    >
                      {PLAYER_COLORS.map((c, i) => (
                        <button
                          key={c}
                          type="button"
                          className={color === c ? "selected" : ""}
                          style={{ "--swatch": c } as React.CSSProperties}
                          aria-label={["Amber", "Teal", "Blue", "Rose"][i]}
                          aria-pressed={color === c}
                          onClick={() => updateProfile({ color: c })}
                        >
                          {color === c && <Check size={16} />}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <label htmlFor="mp-role">Preferred role</label>
                <select
                  id="mp-role"
                  value={role}
                  onChange={(e) =>
                    updateProfile({ role: e.target.value as PlayerRole })
                  }
                >
                  {PLAYER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <p className="mp-footnote">
                  Roles help you coordinate. Any player can take an available
                  vehicle during the expedition.
                </p>
              </>
            ) : (
              <>
                <div className="mp-room-code">
                  <div>
                    <small>ROOM CODE</small>
                    <strong>{state!.code}</strong>
                  </div>
                  <button
                    onClick={() => void copyInvite(false)}
                    title="Copy room code"
                    aria-label="Copy room code"
                  >
                    {copied ? <Check /> : <Copy />}
                  </button>
                </div>
                <button
                  className="mp-link-button"
                  onClick={() => void copyInvite(true)}
                >
                  <Clipboard size={14} />
                  {copied ? "Copied to clipboard" : "Copy invitation link"}
                </button>
                <div className="mp-roster" aria-label="Connected players">
                  {roster.map(([id, p], i) => (
                    <div
                      className={`mp-player-row ${id === client!.sessionId ? "mp-you" : ""}`}
                      key={id}
                    >
                      <span
                        className="mp-avatar"
                        style={
                          { "--crew-color": p.color } as React.CSSProperties
                        }
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <div className="mp-player-info">
                        <strong>
                          {p.nickname}{" "}
                          {id === client!.sessionId && <em>you</em>}
                          {id === state!.hostId && (
                            <Crown size={13} aria-label="Host" />
                          )}
                        </strong>
                        <small>
                          {ROLE_LABELS[p.role] || "Rescue crew"} ·{" "}
                          {p.connected
                            ? p.ready
                              ? "Ready to depart"
                              : "Preparing"
                            : "Reconnecting"}
                        </small>
                      </div>
                      {p.connected && p.ready ? (
                        <CheckCircle2 className="mp-ready-icon" size={20} />
                      ) : (
                        <span
                          className={`mp-roster-dot ${p.connected ? "" : "offline"}`}
                        />
                      )}
                      {isHost && id !== client!.sessionId && (
                        <button
                          className="mp-kick"
                          onClick={() =>
                            client!.request("kick", { sessionId: id })
                          }
                          aria-label={`Remove ${p.nickname} from room`}
                          title={`Remove ${p.nickname}`}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                  {Array.from(
                    { length: Math.max(0, state!.capacity - roster.length) },
                    (_, i) => (
                      <div className="mp-empty-slot" key={i}>
                        <Users size={18} />
                        <span>Waiting for a teammate</span>
                        <small>OPEN</small>
                      </div>
                    ),
                  )}
                </div>
                <div className="mp-lobby-profile">
                  <label htmlFor="mp-lobby-role">Your role</label>
                  <select
                    id="mp-lobby-role"
                    value={role}
                    onChange={(e) =>
                      updateProfile({ role: e.target.value as PlayerRole })
                    }
                  >
                    {PLAYER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <div className="mp-inline-profile">
                    <select
                      aria-label="Your appearance"
                      value={appearance}
                      onChange={(e) =>
                        updateProfile({ appearance: +e.target.value })
                      }
                    >
                      {APPEARANCES.map((a, i) => (
                        <option key={a} value={i}>
                          {a}
                        </option>
                      ))}
                    </select>
                    <div
                      className="mp-swatches"
                      role="group"
                      aria-label="Your color"
                    >
                      {PLAYER_COLORS.map((c, i) => (
                        <button
                          key={c}
                          aria-label={["Amber", "Teal", "Blue", "Rose"][i]}
                          aria-pressed={c === color}
                          style={{ "--swatch": c } as React.CSSProperties}
                          className={c === color ? "selected" : ""}
                          onClick={() => updateProfile({ color: c })}
                        >
                          {color === c && <Check size={13} />}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <button
                  className={`mp-ready-button ${me?.ready ? "is-ready" : ""}`}
                  disabled={!client?.connected}
                  onClick={() =>
                    client!.request("ready", { ready: !me?.ready })
                  }
                >
                  <CheckCircle2 size={20} />
                  {me?.ready ? "Ready · click to stand down" : "Mark ready"}
                  <span>
                    {roster.filter(([, p]) => p.ready).length}/{roster.length}
                  </span>
                </button>
                <button
                  className="mp-link-button mp-leave"
                  onClick={() => void leave()}
                >
                  <DoorOpen size={15} />
                  Leave room
                </button>
              </>
            )}
            <div className="mp-coop-note">
              <Radio size={20} />
              <p>
                <strong>One shared operation</strong>
                <span>
                  Drive, ferry, lift, rescue. Share vehicles and complete the
                  original mission together.
                </span>
              </p>
            </div>
          </section>
          <section
            className="mp-paper mp-operation-card"
            aria-labelledby="operation-heading"
          >
            <div className="mp-section-heading">
              <div>
                <span className="mp-kicker">02 / THE OPERATION</span>
                <h2 id="operation-heading">
                  {inRoom ? "Mission briefing" : "Find your expedition"}
                </h2>
              </div>
              <Compass size={23} />
            </div>
            {!inRoom && (
              <div
                className="mp-tabs"
                role="tablist"
                aria-label="Matchmaking mode"
              >
                <button
                  role="tab"
                  aria-selected={mode === "create"}
                  className={mode === "create" ? "active" : ""}
                  onClick={() => {
                    setMode("create");
                    setFormError("");
                    setNoMatch(false);
                  }}
                >
                  <Users size={16} />
                  Create room
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "join"}
                  className={mode === "join" ? "active" : ""}
                  onClick={() => {
                    setMode("join");
                    setFormError("");
                    setNoMatch(false);
                  }}
                >
                  <ArrowRight size={16} />
                  Join room
                </button>
                <button
                  role="tab"
                  aria-selected={mode === "quick"}
                  className={mode === "quick" ? "active" : ""}
                  onClick={() => {
                    setMode("quick");
                    setFormError("");
                    setNoMatch(false);
                  }}
                >
                  <Globe2 size={16} />
                  Quick match
                </button>
              </div>
            )}
            {(inRoom || mode === "create") && (
              <>
                <div className="mp-mission-cover">
                  <span className="mp-mission-number">
                    {String(current.id).padStart(2, "0")}
                  </span>
                  <span className="mp-mission-look">
                    {current.look === "dusk"
                      ? "MONSOON DUSK"
                      : "RIVER DAYLIGHT"}
                  </span>
                  <div>
                    <small>
                      CO-OP EXPEDITION / {Math.round(current.seconds / 60)} MIN
                      LIMIT
                    </small>
                    <h3>{current.name}</h3>
                    <p lang="bn">{current.bn}</p>
                  </div>
                </div>
                <label htmlFor="mp-mission">Selected mission</label>
                <select
                  id="mp-mission"
                  value={current.id}
                  disabled={inRoom && !isHost}
                  onChange={(e) =>
                    updateSettings({ missionId: +e.target.value })
                  }
                >
                  {LEVELS.map((level) => (
                    <option key={level.id} value={level.id}>
                      {level.id}. {level.name}
                    </option>
                  ))}
                </select>
                <div className="mp-briefing">
                  <p>{current.briefing.where}</p>
                  <div>
                    <span>OBJECTIVE</span>
                    <strong>{current.briefing.win}</strong>
                  </div>
                  <div>
                    <span>FIELD EQUIPMENT</span>
                    <p>{current.briefing.vehicle}</p>
                  </div>
                  {inRoom && (
                    <div>
                      <span>SHARED FLEET</span>
                      <p>
                        {TRUCK_VARIANTS[truckVariant]} ·{" "}
                        {BOAT_VARIANTS[boatVariant]}
                      </p>
                    </div>
                  )}
                </div>
                <div className="mp-room-settings">
                  <div>
                    <label htmlFor="mp-truck-variant">Truck variant</label>
                    <select
                      id="mp-truck-variant"
                      value={truckVariant}
                      disabled={inRoom && !isHost}
                      onChange={(e) =>
                        updateSettings({ truckVariant: +e.target.value })
                      }
                    >
                      {TRUCK_VARIANTS.map((name, index) => (
                        <option value={index} key={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mp-boat-variant">Boat variant</label>
                    <select
                      id="mp-boat-variant"
                      value={boatVariant}
                      disabled={inRoom && !isHost}
                      onChange={(e) =>
                        updateSettings({ boatVariant: +e.target.value })
                      }
                    >
                      {BOAT_VARIANTS.map((name, index) => (
                        <option value={index} key={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="mp-start-hint">
                  {inRoom
                    ? "Your crew shares this fleet. Changing a vehicle asks everyone to mark ready again."
                    : "Choose the original truck and rescue boat your crew will share."}
                </p>
                <div className="mp-room-settings">
                  <div>
                    <label htmlFor="mp-capacity">Crew capacity</label>
                    <select
                      id="mp-capacity"
                      value={capacity}
                      disabled={inRoom && !isHost}
                      onChange={(e) =>
                        updateSettings({ capacity: +e.target.value })
                      }
                    >
                      {[2, 3, 4].map((n) => (
                        <option value={n} key={n}>
                          {n} rescuers
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mp-visibility">Room visibility</label>
                    <select
                      id="mp-visibility"
                      value={isPublic ? "public" : "private"}
                      disabled={inRoom && !isHost}
                      onChange={(e) =>
                        updateSettings({
                          isPublic: e.target.value === "public",
                        })
                      }
                    >
                      <option value="private">Private · invite code</option>
                      <option value="public">Public · quick match</option>
                    </select>
                  </div>
                </div>
                {inRoom ? (
                  <>
                    <p className="mp-start-hint">
                      {!isHost
                        ? "The host will start once everyone is ready."
                        : roster.length < 2
                          ? "Invite at least one teammate to begin."
                          : !allReady
                            ? "Waiting for every teammate to mark ready."
                            : "Crew ready. Start your shared expedition."}
                    </p>
                    {isHost && (
                      <button
                        className="mp-primary"
                        onClick={() => client!.request("start")}
                        disabled={!allReady || !client?.connected}
                      >
                        <LifeBuoy size={20} />
                        Start expedition
                        <ArrowRight size={20} />
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    className="mp-primary"
                    disabled={busy}
                    onClick={() => void connect("create")}
                  >
                    {busy ? (
                      <LoaderCircle className="mp-spin" size={20} />
                    ) : isPublic ? (
                      <Globe2 size={20} />
                    ) : (
                      <LockKeyhole size={20} />
                    )}
                    Create {isPublic ? "public" : "private"} room
                    <ArrowRight size={20} />
                  </button>
                )}
              </>
            )}
            {!inRoom && mode === "join" && (
              <div className="mp-join-panel">
                <div className="mp-large-icon">
                  <Radio size={43} />
                </div>
                <h3>Your crew is waiting.</h3>
                <p>
                  Ask your friend for their room code. You will join the same
                  mission and the same world.
                </p>
                <label htmlFor="mp-code">Room code</label>
                <input
                  id="mp-code"
                  className="mp-code-input"
                  placeholder="FLOOD-7KR2M9"
                  value={code}
                  maxLength={12}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  onChange={(e) =>
                    setCode(e.target.value.toUpperCase().replace(/\s/g, ""))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void connect("join");
                  }}
                />
                <button
                  className="mp-primary"
                  disabled={busy}
                  onClick={() => void connect("join")}
                >
                  {busy ? (
                    <LoaderCircle className="mp-spin" size={20} />
                  ) : (
                    <Users size={20} />
                  )}
                  Join expedition
                  <ArrowRight size={20} />
                </button>
                <p className="mp-footnote">
                  Join from any internet connection. Invitation links select
                  the host’s server region automatically.
                </p>
              </div>
            )}
            {!inRoom && mode === "quick" && (
              <div className="mp-join-panel">
                <div className="mp-large-icon">
                  <Globe2 size={48} />
                </div>
                <h3>A river full of possibilities.</h3>
                <p>
                  Find a public crew with an open seat. You can review the
                  mission and your role before departing.
                </p>
                {noMatch ? (
                  <div className="mp-no-match">
                    <strong>No public crew is waiting yet.</strong>
                    <p>Create a public room and let other rescuers join you.</p>
                    <button
                      className="mp-primary"
                      disabled={busy}
                      onClick={() => void connect("create", true)}
                    >
                      <Users size={20} />
                      Create a public room
                      <ArrowRight size={20} />
                    </button>
                    <button
                      className="mp-link-button"
                      disabled={busy}
                      onClick={() => void connect("quick")}
                    >
                      Search again
                    </button>
                  </div>
                ) : (
                  <button
                    className="mp-primary"
                    disabled={busy}
                    onClick={() => void connect("quick")}
                  >
                    {busy ? (
                      <LoaderCircle className="mp-spin" size={20} />
                    ) : (
                      <Globe2 size={20} />
                    )}
                    Find a crew
                    <ArrowRight size={20} />
                  </button>
                )}
                <div className="mp-match-facts">
                  <span>
                    <ShieldCheck size={15} />
                    Shared mission state
                  </span>
                  <span>
                    <Users size={15} />
                    2–4 players
                  </span>
                  <span>
                    <Truck size={15} />
                    Flexible roles
                  </span>
                </div>
              </div>
            )}
            {regions.length > 0 && (
              <div className="mp-server-settings mp-region-settings">
                <label htmlFor="mp-region">Server region</label>
                <select id="mp-region" value={inRoom ? (regions.find(region => region.url === client?.serverUrl)?.id || regionId) : regionId}
                  disabled={inRoom || busy} onChange={event => void chooseRegion(event.target.value)}>
                  <option value="auto">Auto · lowest measured latency</option>
                  {regions.map(region => {
                    const probe = regionProbes.find(result => result.region.id === region.id);
                    return <option key={region.id} value={region.id}>{region.name}{probe?.rttMs != null ? ` · ${Math.round(probe.rttMs)} ms` : ""}</option>;
                  })}
                </select>
                <small role="status">{inRoom ? "Your crew shares this room’s region. You can play from different networks and countries." : regionNotice || "Use the same invitation or room code as your crew. No shared Wi-Fi is required."}</small>
              </div>
            )}
            {!inRoom && (import.meta.env.DEV || (!import.meta.env.VITE_MULTIPLAYER_URL && regions.length === 0)) && (
              <div className="mp-server-settings">
                <button
                  aria-expanded={showServer}
                  onClick={() => setShowServer(!showServer)}
                >
                  <Settings2 size={14} />
                  Server connection
                  <ChevronDown
                    className={showServer ? "rotated" : ""}
                    size={15}
                  />
                </button>
                {showServer && (
                  <div>
                    <label htmlFor="mp-server">
                      Multiplayer server address
                    </label>
                    <input
                      id="mp-server"
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder="wss://your-server.example"
                      spellCheck={false}
                    />
                    <small>
                      Advanced connection override for development or custom hosting.
                      Once a public server is configured, the website connects to it automatically. Without one, single-player remains available.
                    </small>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
        <footer className="mp-footer">
          <span>
            <Waves size={15} />
            Built for the rivers of Bangladesh.
          </span>
          <span>Six original missions · Shared vehicles · One team</span>
        </footer>
      </div>
    </main>
  );
}

/** The lobby and the expedition share one client: no reconnect or independent simulation on handoff. */
export function mountMultiplayer(host: HTMLElement): void {
  const lobbyHost = document.createElement("div");
  const gameHost = document.createElement("div");
  gameHost.hidden = true;
  host.replaceChildren(lobbyHost, gameHost);
  const root = createRoot(lobbyHost);
  const launch = async (client: MultiplayerClient) => {
    const state = client.snapshot;
    if (!state) return;
    const url = new URL(location.href);
    url.searchParams.delete("room");
    url.searchParams.set("campaign", String(state.missionId));
    url.searchParams.set("online", "1");
    url.hash = "multiplayer";
    history.replaceState(null, "", url);
    lobbyHost.hidden = true;
    gameHost.hidden = false;
    gameHost.innerHTML =
      '<section class="atlas-loading" role="status"><div><small>YOUR CREW IS CONNECTED</small><h1>FLOODGUARD</h1><p>Opening the shared expedition…</p><progress aria-label="Loading world"></progress></div></section>';
    try {
      const relief = await import("../relief");
      relief.startRelief(gameHost, client);
      root.unmount();
      lobbyHost.remove();
    } catch (error) {
      gameHost.replaceChildren();
      const card = document.createElement("section");
      card.className = "atlas-loading";
      const inner = document.createElement("div");
      const title = document.createElement("h1");
      title.textContent = "Expedition could not start";
      const description = document.createElement("p");
      description.textContent =
        "Check WebGL support, then reconnect to your reserved session.";
      const retry = document.createElement("button");
      retry.textContent = "Reconnect";
      retry.onclick = () => location.reload();
      const menu = document.createElement("button");
      menu.textContent = "Leave room";
      menu.onclick = () => {
        void client.leave().finally(() => location.assign(location.pathname));
      };
      inner.append(title, description, retry, menu);
      card.append(inner);
      gameHost.append(card);
      console.error("Multiplayer expedition loading failed", error);
    }
  };
  root.render(<Multiplayer onLaunch={(client) => void launch(client)} />);
}
