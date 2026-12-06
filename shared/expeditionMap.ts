/** Renderer-free survey of the existing six expedition maps. Coordinates and
 * footprints come from relief.ts; the original river survey is imported directly. */
import { levelOf } from "../src/levels";
import {
  riverLand,
  cargoChannel,
  terminals,
  itinerary,
} from "../src/world/atlasRiver";
import { approachOffset, westBankX } from "../src/world/westLanding";
import { roadSection } from "../src/world/shoreHandling";
export { riverLand, cargoChannel };
export const GHAT_X = westBankX;
export const DOCK = {
  ferryX: 53.8,
  ferryZ: -52,
  heading: -Math.PI / 2,
  apron: { minx: 73, maxx: 185, minz: -100, maxz: 6 },
  bay: { cx: 87, halfW: 4.3, minz: -96, maxz: -69 },
  console: { x: 95.6, z: -68.4 },
  legZ: -66,
  launch: { x: 87, z: -108 },
};
export const HP = {
  pad: { x: 124, z: -48, r: 7.5, top: 1.145 },
  roof: { x: -60, z: -560, top: 8.6 },
  clinic: { x: 285, z: -640, top: 1.45 },
};
export const SHIP = {
  x: 87,
  z: -121,
  deckY: 3.15,
  cradleZ: 2.5,
  slotZ: [15, 11, 7],
  anchor: { x: terminals.anchor[0], z: terminals.anchor[1], r: 16 },
  half: 39,
};
export const PLACES = {
  A: { x: -153, z: -349 },
  B: { x: 319, z: -505 },
  CLINIC: { x: 255, z: -659 },
  SCHOOL: { x: 510, z: -210 },
  CHAR: { x: 405, z: -285 },
};
export const BYPASS = { z0: 505, z1: 675, amp: 24, min: 565, max: 620 };
export const ROAD_STYLES = [
  { half: 9, curves: [30, 150, 9, 64] },
  { half: 11, curves: [38, 130, 12, 68] },
  { half: 12, curves: [52, 118, 16, 55] },
  { half: 16, curves: [34, 175, 7, 82] },
  { half: 18, curves: [24, 210, 5, 95] },
  { half: 13, curves: [56, 108, 18, 50] },
];
export const clamp = (n: number, a: number, b: number) =>
  Math.max(a, Math.min(b, n));
export const smooth = (x: number, a: number, b: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const roadX = (mission: number, z: number) => {
  const c = ROAD_STYLES[mission - 1].curves;
  return (
    GHAT_X +
    (z < 126
      ? approachOffset(z)
      : c[0] * (1 - Math.cos((z - 126) / c[1])) +
        c[2] * (1 - Math.cos((z - 126) / c[3])))
  );
};
export const bypassX = (mission: number, z: number) =>
  roadX(mission, z) +
  (z > BYPASS.z0 && z < BYPASS.z1
    ? BYPASS.amp *
      Math.sin((Math.PI * (z - BYPASS.z0)) / (BYPASS.z1 - BYPASS.z0)) ** 2
    : 0);
export const nearestRoad = (mission: number, x: number, z: number) => {
  const a = roadX(mission, z),
    b = bypassX(mission, z);
  return levelOf(mission).bypass &&
    z > BYPASS.z0 &&
    z < BYPASS.z1 &&
    Math.abs(x - b) < Math.abs(x - a)
    ? b
    : a;
};
export const onWestQuay = (x: number, z: number) =>
  (Math.abs(x - (GHAT_X - 18)) <= 17 && Math.abs(z - 53) <= 31) ||
  (Math.abs(x - (GHAT_X + 35)) <= 14 && Math.abs(z - 91) <= 23);
export function roadRise(z: number, mission: number) {
  const t = (z - 305) / 195;
  return t <= 0 || t >= 1
    ? 0
    : Math.sin(Math.PI * t) ** 2 *
        (0.12 + mission * 0.026) *
        (0.6 + 0.4 * Math.cos(t * Math.PI * (10 + mission)));
}
export function muddy(mission: number, x: number, z: number) {
  const half = ROAD_STYLES[mission - 1].half;
  const strips = [{ z: 360 + mission * 9, length: 105 + mission * 4 }];
  if (mission >= 3) strips.push({ z: 160, length: 62 + mission * 4 });
  return (
    strips.some(
      (s) =>
        ((z - (s.z - s.length * 0.5 - 16)) / 12) ** 2 +
          ((x - roadX(mission, z)) / (half * 0.85)) ** 2 <
        1,
    ) ||
    strips.some(
      (s) =>
        Math.abs(z - s.z) < s.length / 2 &&
        Math.abs(x - roadX(mission, z)) < half + 3,
    )
  );
}
export function groundAt(x: number, z: number) {
  if (Math.abs(x - HP.roof.x) < 13.4 && Math.abs(z - HP.roof.z) < 5.9)
    return HP.roof.top;
  if (Math.hypot(x - HP.clinic.x, z - HP.clinic.z) < 8.5) return HP.clinic.top;
  const a = DOCK.apron;
  if (x >= a.minx && x <= a.maxx && z >= a.minz && z <= a.maxz) return 1.145;
  return Math.max(0.6, riverLand(x, z));
}
export function truckGround(
  mission: number,
  x: number,
  z: number,
  stage: number,
) {
  if (stage >= 3) return 1.17;
  const base =
    z > 25.2
      ? 1.34 + roadRise(z, mission)
      : z < 19.6
        ? 1.17
        : 1.17 + 0.17 * smooth(z, 19.6, 25.2);
  const section = roadSection(
    Math.abs(x - nearestRoad(mission, x, z)),
    ROAD_STYLES[mission - 1].half,
  );
  return z > 25 && section.mud ? section.height : base;
}
export function channelDistance(x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < cargoChannel.length; i++) {
    const [ax, az] = cargoChannel[i - 1],
      [bx, bz] = cargoChannel[i],
      dx = bx - ax,
      dz = bz - az,
      t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
  }
  return best;
}
export function worldPoint(
  parent: { x: number; y: number; z: number; heading: number },
  x: number,
  y: number,
  z: number,
) {
  const c = Math.cos(parent.heading),
    s = Math.sin(parent.heading);
  return {
    x: parent.x + c * x + s * z,
    y: parent.y + y,
    z: parent.z - s * x + c * z,
  };
}
export function localPoint(
  parent: { x: number; y: number; z: number; heading: number },
  x: number,
  y: number,
  z: number,
) {
  const c = Math.cos(parent.heading),
    s = Math.sin(parent.heading),
    dx = x - parent.x,
    dz = z - parent.z;
  return { x: c * dx - s * dz, y: y - parent.y, z: s * dx + c * dz };
}
export interface Shoal {
  x: number;
  z: number;
  r: number;
  depth: number;
  solid: boolean;
}
export interface Rect {
  name: string;
  minx: number;
  maxx: number;
  minz: number;
  maxz: number;
}
export function expeditionSurvey(mission: number) {
  const level = levelOf(mission),
    half = level.trailer ? 20 : 18,
    ferryZ = 20.45 - half - 0.15,
    dx = 73 - half - 1.2 - GHAT_X,
    dz = DOCK.ferryZ - ferryZ,
    run = Math.hypot(dx, dz);
  const gates = Array.from({ length: level.gates }, (_, i) => {
    const along = (i + 1) / (level.gates + 1),
      offset = Math.sin(along * Math.PI * 2) * Math.min(14, mission * 2.4);
    return {
      x: GHAT_X + dx * along - (offset * dz) / run,
      z: ferryZ + dz * along + (offset * dx) / run,
    };
  });
  const shallow = { x: 385, z: -440, r: 58, depth: 0.4 };
  const avoid = [
    ...Object.values(PLACES).map((p) => ({ ...p, r: 34 })),
    { x: 87, z: -108, r: 30 },
    { x: 87, z: -140, r: 30 },
    { x: 360, z: -345, r: 40 },
    { x: -60, z: -560, r: 34 },
    { x: 285, z: -640, r: 28 },
    { ...shallow, r: shallow.r + 8 },
  ];
  for (let t = 0; t <= 1; t += 0.1)
    avoid.push({ x: GHAT_X + dx * t, z: ferryZ + dz * t, r: 24 });
  for (const [x, z] of [
    [87, -230],
    [150, -330],
    [300, -345],
  ])
    avoid.push({ x, z, r: 46 });
  for (let z = -140; z > -330; z -= 25)
    avoid.push({ x: 87 + (z + 140) * -0.33, z, r: 44 });
  for (let i = 1; i < cargoChannel.length; i++) {
    const a = cargoChannel[i - 1],
      b = cargoChannel[i],
      n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20);
    for (let j = 0; j <= n; j++)
      avoid.push({
        x: a[0] + ((b[0] - a[0]) * j) / n,
        z: a[1] + ((b[1] - a[1]) * j) / n,
        r: 28,
      });
  }
  for (let id = 1; id <= 6; id++) {
    const path = itinerary(id);
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12);
      for (let j = 0; j < n; j++)
        avoid.push({
          x: a[0] + ((b[0] - a[0]) * j) / n,
          z: a[1] + ((b[1] - a[1]) * j) / n,
          r: 8,
        });
    }
  }
  let seed = 13;
  const rnd = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shoals: Shoal[] = [];
  const free = (x: number, z: number, r: number) =>
    avoid.every((a) => Math.hypot(x - a.x, z - a.z) > a.r + r) &&
    shoals.every((o) => Math.hypot(x - o.x, z - o.z) > o.r + r + 6);
  // Consume the decorative generator's draws so collision sandbars match its exact seeded positions.
  const add = (s: Shoal) => {
    shoals.push(s);
    if (s.solid) {
      const count = 1 + Math.floor(rnd() * 6);
      rnd();
      for (let i = 0; i < count; i++) {
        rnd();
        rnd();
        rnd();
        rnd();
        if (rnd() >= 0.45) rnd();
      }
    }
    const n = Math.floor(s.r * (s.solid ? 1.6 : 1.1));
    for (let i = 0; i < n; i++) {
      rnd();
      rnd();
      rnd();
    }
  };
  for (const [hx, hz] of [
    [-95, -290],
    [105, -480],
    [319, -517],
    [405, -294],
  ])
    for (let k = 0; k < 2; k++)
      for (let tries = 0; tries < 14; tries++) {
        const a = rnd() * 6.28,
          d = 20 + rnd() * 12 + k * 14,
          r = 8 + rnd() * 6,
          x = hx + Math.cos(a) * d,
          z = hz + Math.sin(a) * d;
        if (!free(x, z, r * 1.6)) continue;
        add({ x, z, r, depth: 0.28 + rnd() * 0.1, solid: false });
        break;
      }
  for (const [x, z, r] of [
    [-20, -430, 16],
    [190, -230, 14],
    [40, -640, 20],
    [455, -585, 18],
    [215, -90, 12],
    [560, -400, 15],
  ])
    if (free(x, z, r * 1.7)) add({ x, z, r, depth: 0.22, solid: true });
  const wetObstacles: number[][] = [
    [510, -217.6, 3.8, 9.8],
    [GHAT_X - 32, 9, 8.2, 35],
    [GHAT_X - 50, 13, 8.2, 35],
    [87 - 5.9, -66, 2.4, 2.4],
    [87 + 5.9, -66, 2.4, 2.4],
    [-160, -350, 5.7, 1.1],
  ];
  for (const [x, z] of [
    [-153, -349],
    [255, -659],
    [319, -505],
    [405, -285],
  ])
    wetObstacles.push([x, z - 3.7, 5, 3.2]);
  const walls: Rect[] = [];
  const obstacles: { x: number; z: number; r: number }[] = [];
  function house(x: number, z: number, size = 1) {
    const variant = Math.abs(Math.round(13 * x + 7 * z)) % 5,
      width = 7.7 + 0.43 * variant,
      depth = 6.2 + 0.29 * ((variant + 2) % 5);
    obstacles.push({ x, z, r: Math.min(width, depth) * 0.53 * size });
    if (z > 0) {
      const yaw = ((x < roadX(mission, z) ? 1 : -1) * Math.PI) / 2,
        cx = x - Math.sin(yaw) * depth * 0.16 * size;
      walls.push({
        name: "house wall",
        minx: cx - depth * 0.32 * size,
        maxx: cx + depth * 0.32 * size,
        minz: z - width * 0.46 * size,
        maxz: z + width * 0.46 * size,
      });
    }
  }
  const startZ = 960 + mission * 18,
    pads: { x: number; z: number }[] = [];
  for (const [n, z] of [
    startZ - 30,
    level.depots[0].z,
    705,
    255,
    100,
  ].entries()) {
    if (
      level.bypass &&
      z >= BYPASS.z0 - 60 &&
      z <= BYPASS.z1 + 60 &&
      z !== level.depots[0].z
    )
      continue;
    const side = n % 2 ? 1 : -1,
      x = roadX(mission, z) + side * 37;
    pads.push({ x, z });
    house(x - 7, z - 9, 1.25);
    house(x + 8, z + 8, 1.45);
  }
  for (const [x, z, size] of [
    [-118, -310, 0.95],
    [348, -523, 1.05],
    [-153, -358.2, 1],
    [255, -668.2, 1],
  ])
    house(x, z, size);
  for (const [x, z] of [
    [-95, -290],
    [105, -480],
    [319, -517],
    [405, -294],
  ]) {
    house(x, z, 1.3);
    house(x + 15, z - 8, 0.95);
  }
  const dockObstacles: (Rect & { miny: number; maxy: number })[] = [];
  for (const z of [-58, -46, -64, -40])
    dockObstacles.push({
      name: "bollard",
      minx: 74.65,
      maxx: 75.35,
      minz: z - 0.35,
      maxz: z + 0.35,
      miny: 1.1,
      maxy: 1.8,
    });
  for (const side of [-1, 1]) {
    dockObstacles.push({
      name: "bay kerb post",
      minx: 87 + side * 4.65 - 0.3,
      maxx: 87 + side * 4.65 + 0.3,
      minz: -96.6,
      maxz: -96,
      miny: 1.1,
      maxy: 2,
    });
    dockObstacles.push({
      name: "crane leg",
      minx: 87 + side * 5.9 - 0.65,
      maxx: 87 + side * 5.9 + 0.65,
      minz: -66.65,
      maxz: -65.35,
      miny: 1.1,
      maxy: 11.9,
    });
  }
  dockObstacles.push(
    {
      name: "bay end kerb",
      minx: 82,
      maxx: 92,
      minz: -97.3,
      maxz: -96.5,
      miny: 1.1,
      maxy: 1.7,
    },
    {
      name: "crane booth",
      minx: 96.7,
      maxx: 99.7,
      minz: -69.9,
      maxz: -66.9,
      miny: 1.1,
      maxy: 4,
    },
  );
  const boardingObstacles: Rect[] = [],
    ferryObstacles: Rect[] = [];
  const fitting = (
    x: number,
    z: number,
    width: number,
    depth: number,
    name: string,
  ) => {
    boardingObstacles.push({
      name,
      minx: GHAT_X + x - width / 2,
      maxx: GHAT_X + x + width / 2,
      minz: ferryZ + z - depth / 2,
      maxz: ferryZ + z + depth / 2,
    });
    ferryObstacles.push({
      name,
      minx: DOCK.ferryX - z - depth / 2,
      maxx: DOCK.ferryX - z + depth / 2,
      minz: DOCK.ferryZ + x - width / 2,
      maxz: DOCK.ferryZ + x + width / 2,
    });
  };
  for (const side of [-1, 1]) {
    fitting(side * 6.88, 0, 0.13, half * 2 - 3, "deck rail");
    for (const end of [-1, 1])
      fitting(side * 3.05, end * (half - 0.65), 0.24, 0.32, "ramp tower");
    for (const z of [-half * 0.66, 0, half * 0.66])
      fitting(-3.65 + side * 1.24, z, 0.13, 0.13, "passenger gallery post");
  }
  fitting(-1.9, -half - 1.05 + 3.05, 2, 2.6, "wheelhouse");
  fitting(4.18, -half * 0.28 + 6.5, 1.16, 9.1, "stairs");
  for (const [baseX, baseZ, count, side] of [
    [GHAT_X - 20, 66, 4, 1],
    [GHAT_X + 38, 74, 3, -1],
  ])
    for (let i = 0; i < count; i++) {
      const z = baseZ - side * i * 7.2;
      boardingObstacles.push(
        {
          name: "market wall",
          minx: baseX - side * 0.35 - 1.75,
          maxx: baseX - side * 0.35 + 1.75,
          minz: z - 2.75,
          maxz: z + 2.75,
        },
        {
          name: "market counter",
          minx: baseX + side * 1.85 - 0.45,
          maxx: baseX + side * 1.85 + 0.45,
          minz: z - 2.7,
          maxz: z + 2.7,
        },
      );
    }
  return {
    half,
    ferryZ,
    parkRel: level.trailer || mission !== 1 ? -half + 3.7 : 0.6,
    gates,
    shoals,
    wetObstacles,
    walls,
    obstacles,
    pads,
    shallow,
    startZ,
    dockObstacles,
    boardingObstacles,
    ferryObstacles,
  };
}
export function sandHeight(x: number, z: number, shoals: Shoal[]) {
  let height = riverLand(x, z);
  for (const s of shoals) {
    const t = 1 - smooth(Math.hypot(x - s.x, z - s.z) / s.r, 0.7, 1.3);
    height = Math.max(height, -2 + t * (s.solid ? 3.08 : 2.15));
  }
  return height;
}
