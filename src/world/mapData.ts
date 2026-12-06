/**
 * Defines positions and properties of village scenery and the spatial lookup structures used for collision queries.
 * Referenced by: App.tsx, Minimap.tsx, boatController.ts, cameraController.ts, npcSystem.ts, proceduralAssets.ts, relief.ts, riverArt.ts, sceneManager.ts.
 */
import {
  AABBCollider,
  BreakablePropDef,
  CircleCollider,
  CurrentZoneDef,
  HouseDefinition,
  Vec2,
} from '../types/game';

export const WORLD_HALF_EXTENT = 195; // Expanded 3-4x navigable basin [-195, 195]
export const BOAT_CAPACITY = 4;
export const BOAT_RADIUS = 2.15;

/**
 * Primary School Shelter positioned so it forms the iconic focal landmark
 * across the central village lagoon, matching the reference composition.
 */
export const SHELTER_CONFIG = {
  id: 'school_shelter',
  name: 'Shapla Primary School (Shelter)',
  banglaName: 'শাপলা বিদ্যালয় (আশ্রয়কেন্দ্র)',
  centerX: 8,
  centerZ: -26,
  width: 22,
  depth: 12,
  // Boat dock is directly in front of the central concrete stairs on the south side (+Z)
  dockX: 8,
  dockZ: -14.5,
  dockRadius: 8.0,
  verandaY: 1.85,
};

/**
 * Medical Supply Depot & Secondary Rescue Dock in the Flooded Bazar (West Sector)
 */
export const MEDICAL_DEPOT_CONFIG = {
  id: 'medical_depot',
  name: 'Flooded Bazar Medical Clinic',
  banglaName: 'বাজার চিকিৎসা ঘাট',
  centerX: -72,
  centerZ: 12,
  dockX: -62,
  dockZ: 12,
  dockRadius: 7.5,
};

/**
 * Partially Submerged Rural Canal Bridge (North-West Canal)
 * Passable normally; dynamically blocked by collapsed timber/debris in Mission 4.
 */
export const CANAL_BRIDGE_CONFIG = {
  id: 'canal_bridge',
  name: 'Kaliganj Canal Bridge',
  banglaName: 'কালীগঞ্জ খাল সেতু',
  centerX: -64,
  centerZ: -58,
  passageHalfWidth: 7.5,
};

/**
 * Strong Monsoon Current Zones (Active in Missions 3 & 5)
 * Physically push the boat along the channel while providing a faster route option.
 */
export const CURRENT_ZONES: CurrentZoneDef[] = [
  {
    id: 'current_east_main',
    name: 'East River Current Channel',
    minX: 52,
    maxX: 112,
    minZ: -115,
    maxZ: 35,
    forceX: -0.45,
    forceZ: 4.8, // Strong southward monsoon flow
  },
  {
    id: 'current_north_cut',
    name: 'North Char Cross-Current',
    minX: -28,
    maxX: 55,
    minZ: -145,
    maxZ: -102,
    forceX: 4.2, // Eastward flow toward main river
    forceZ: 0.6,
  },
];

/**
 * Raised Landmass / Submerged Road Islands (Visual & Shoreline Colliders)
 */
export interface LandIslandDef {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  hasCollider?: boolean;
}

export const LAND_ISLANDS: LandIslandDef[] = [
  // School Shelter raised earthen mound (underneath & behind school)
  { id: 'mound_shelter', x: 8, z: -32, width: 38, depth: 20, height: 0.55 },
  // West Village courtyard bank
  { id: 'mound_west_lane', x: -24, z: 14, width: 22, depth: 28, height: 0.45 },
  // East Village courtyard bank
  { id: 'mound_east_lane', x: 32, z: 16, width: 20, depth: 26, height: 0.45 },
  // Flooded Market raised bazaar platform
  { id: 'mound_market', x: -84, z: 14, width: 26, depth: 44, height: 0.55 },
  // North-West Bamboo Island
  { id: 'mound_nw', x: -108, z: -88, width: 32, depth: 36, height: 0.6 },
  // East Channel Island (separates calm inner route from fast current channel)
  { id: 'mound_east_island', x: 42, z: -64, width: 20, depth: 48, height: 0.65, hasCollider: true },
  // Far East Homestead Char
  { id: 'mound_far_east', x: 132, z: -48, width: 28, depth: 56, height: 0.6 },
  // Far North Char
  { id: 'mound_far_north', x: 8, z: -158, width: 54, depth: 24, height: 0.65 },
];

/**
 * Authored Bangladeshi Village Houses on Stilts across all 5 interconnected zones.
 * Local +Z of each house is the front porch with stairs & wooden railing.
 */
export const VILLAGE_HOUSES: HouseDefinition[] = [
  // =========================================================================
  // ZONE 1: CENTRAL VILLAGE HUB (Reference Composition Frame)
  // =========================================================================
  {
    id: 'house_p1',
    name: 'Kadamtali Bamboo House',
    banglaName: 'কদমতলী বাড়ি',
    x: -13,
    z: 14,
    rotationY: Math.PI / 2, // Porch faces +X (towards central lane x = -5.5)
    width: 9.2,
    depth: 7.2,
    roofColor: 0xb8c2cc,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: -4.2, z: 14 },
    porchWorldPos: { x: -8.6, y: 1.4, z: 14 },
  },
  {
    id: 'house_p2',
    name: 'Palpara Tin Homestead',
    banglaName: 'পালপাড়া ঘর',
    x: 24,
    z: 8,
    rotationY: -Math.PI / 2, // Porch faces -X (towards central lane x = 16.5)
    width: 9.2,
    depth: 7.2,
    roofColor: 0xadb8c4,
    wallStyle: 'mud_tin',
    hasPickupZone: true,
    dockSideOffset: { x: 15.2, z: 8 },
    porchWorldPos: { x: 19.6, y: 1.4, z: 8 },
  },
  {
    id: 'house_p3',
    name: 'South Ghat Courtyard',
    banglaName: 'দক্ষিণ ঘাট বাড়ি',
    x: -22,
    z: 48,
    rotationY: 0, // Porch faces +Z (z = 53)
    width: 9.5,
    depth: 7.2,
    roofColor: 0xb0bac4,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: -22, z: 56.8 },
    porchWorldPos: { x: -22, y: 1.4, z: 52.4 },
  },

  // =========================================================================
  // ZONE 2: WEST FLOODED MARKET & CANAL (ডুবন্ত বাজার)
  // =========================================================================
  {
    id: 'house_p4',
    name: 'Bazar Merchant House',
    banglaName: 'বাজার মহাজন বাড়ি',
    x: -76,
    z: 42,
    rotationY: Math.PI / 2, // Porch faces +X (x = -67)
    width: 9.6,
    depth: 7.4,
    roofColor: 0x9aa6b2,
    wallStyle: 'tin',
    hasPickupZone: true,
    dockSideOffset: { x: -66.8, z: 42 },
    porchWorldPos: { x: -71.4, y: 1.4, z: 42 },
  },
  {
    id: 'house_p5',
    name: 'paschim Para Weaver Home',
    banglaName: 'পশ্চিম পাড়া তাঁতি বাড়ি',
    x: -118,
    z: 8,
    rotationY: Math.PI / 2, // Porch faces +X (x = -109)
    width: 9.2,
    depth: 7.2,
    roofColor: 0xb5bfc9,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: -109.0, z: 8 },
    porchWorldPos: { x: -113.5, y: 1.4, z: 8 },
  },

  // =========================================================================
  // ZONE 3: NORTH-WEST BRIDGE & BAMBOO GROVE (বাঁশবাগান ও সেতু খাল)
  // =========================================================================
  {
    id: 'house_p6',
    name: 'Banshbagan Canal House',
    banglaName: 'বাঁশবাগান খাল বাড়ি',
    x: -94,
    z: -86,
    rotationY: Math.PI / 2, // Porch faces +X (x = -85)
    width: 9.4,
    depth: 7.2,
    roofColor: 0xa8b3be,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: -85.0, z: -86 },
    porchWorldPos: { x: -89.5, y: 1.4, z: -86 },
  },
  {
    id: 'house_p7',
    name: 'Bridgehead Homestead',
    banglaName: 'সেতু পাড়ের বাড়ি',
    x: -42,
    z: -94,
    rotationY: 0, // Porch faces +Z (z = -85)
    width: 9.2,
    depth: 7.2,
    roofColor: 0xbcc6d0,
    wallStyle: 'mud_tin',
    hasPickupZone: true,
    dockSideOffset: { x: -42, z: -85.0 },
    porchWorldPos: { x: -42, y: 1.4, z: -89.5 },
  },

  // =========================================================================
  // ZONE 4: EAST OPEN CURRENT CHANNEL (প্রবল স্রোত খাল)
  // =========================================================================
  {
    id: 'house_p8',
    name: 'Purba Char Homestead',
    banglaName: 'পূর্ব চর বাড়ি',
    x: 118,
    z: -24,
    rotationY: -Math.PI / 2, // Porch faces -X (x = 109)
    width: 9.5,
    depth: 7.2,
    roofColor: 0xaeb9c4,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: 109.0, z: -24 },
    porchWorldPos: { x: 113.5, y: 1.4, z: -24 },
  },
  {
    id: 'house_p9',
    name: 'Nodirakul Fisherman House',
    banglaName: 'নদীরকূল জেলে বাড়ি',
    x: 118,
    z: -76,
    rotationY: -Math.PI / 2, // Porch faces -X (x = 109)
    width: 9.5,
    depth: 7.2,
    roofColor: 0x9da9b5,
    wallStyle: 'tin',
    hasPickupZone: true,
    dockSideOffset: { x: 109.0, z: -76 },
    porchWorldPos: { x: 113.5, y: 1.4, z: -76 },
  },

  // =========================================================================
  // ZONE 5: FAR NORTH CHAR (উত্তর চর পাড়া)
  // =========================================================================
  {
    id: 'house_p10',
    name: 'Uttar Char Elder Courtyard',
    banglaName: 'উত্তর চর বড়বাড়ি',
    x: 8,
    z: -146,
    rotationY: 0, // Porch faces +Z (z = -137)
    width: 10.0,
    depth: 7.4,
    roofColor: 0xb4bec8,
    wallStyle: 'bamboo',
    hasPickupZone: true,
    dockSideOffset: { x: 8, z: -136.8 },
    porchWorldPos: { x: 8, y: 1.4, z: -141.4 },
  },

  // =========================================================================
  // NEIGHBORING VILLAGE HOUSES (Framing Lanes & Matching Reference Density)
  // =========================================================================
  {
    id: 'house_dec_ref_right',
    name: 'Central Right Neighbor',
    banglaName: 'মধ্যপাড়া ঘর',
    x: 19,
    z: 22,
    rotationY: -Math.PI / 2 + 0.08,
    width: 8.8,
    depth: 6.8,
    roofColor: 0xb2bcc6,
    wallStyle: 'mud_tin',
  },
  {
    id: 'house_dec_ref_midleft',
    name: 'Central Mid-Left House',
    banglaName: 'মধ্যপাড়া উত্তর ঘর',
    x: -16,
    z: -4,
    rotationY: 0.25,
    width: 8.2,
    depth: 6.5,
    roofColor: 0xa5b1bd,
    wallStyle: 'mud_tin',
  },
  {
    id: 'house_dec_ref_farleft',
    name: 'West Background House',
    banglaName: 'পশ্চিম পাড়া ঘর',
    x: -34,
    z: -18,
    rotationY: 0.15,
    width: 8.5,
    depth: 6.8,
    roofColor: 0x9ca8b4,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_ref_farright',
    name: 'East Background House',
    banglaName: 'পূর্ব পাড়া ঘর',
    x: 36,
    z: 14,
    rotationY: -0.3,
    width: 8.5,
    depth: 6.8,
    roofColor: 0xb8c2cc,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_market_1',
    name: 'Bazar Rice Shed',
    banglaName: 'ধানের আড়ত',
    x: -88,
    z: 24,
    rotationY: Math.PI / 2,
    width: 9.0,
    depth: 6.8,
    roofColor: 0x96a2ae,
    wallStyle: 'tin',
  },
  {
    id: 'house_dec_market_2',
    name: 'Bazar Tea & Grocery Stall',
    banglaName: 'মুদি দোকান',
    x: -88,
    z: 2,
    rotationY: Math.PI / 2,
    width: 8.5,
    depth: 6.5,
    roofColor: 0xaab5c0,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_nw_1',
    name: 'NW Grove Annex',
    banglaName: 'উত্তর পশ্চিম ঘর',
    x: -112,
    z: -76,
    rotationY: 0.4,
    width: 8.4,
    depth: 6.6,
    roofColor: 0xb0bac4,
    wallStyle: 'mud_tin',
  },
  {
    id: 'house_dec_nw_2',
    name: 'NW Canal Shed',
    banglaName: 'খালপাড় ঘর',
    x: -112,
    z: -98,
    rotationY: 0.1,
    width: 8.4,
    depth: 6.6,
    roofColor: 0xa2aeb9,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_east_1',
    name: 'East Island Hut',
    banglaName: 'চরপাড়া ঘর',
    x: 42,
    z: -54,
    rotationY: Math.PI,
    width: 8.0,
    depth: 6.4,
    roofColor: 0xb5bfc9,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_east_2',
    name: 'East Island North Hut',
    banglaName: 'চরপাড়া উত্তর ঘর',
    x: 42,
    z: -74,
    rotationY: 0,
    width: 8.0,
    depth: 6.4,
    roofColor: 0x9da8b3,
    wallStyle: 'mud_tin',
  },
  {
    id: 'house_dec_far_east_1',
    name: 'Riverbank Annex',
    banglaName: 'নদীর পাড় ঘর',
    x: 134,
    z: -36,
    rotationY: -Math.PI / 2,
    width: 8.5,
    depth: 6.6,
    roofColor: 0xadb8c3,
    wallStyle: 'tin',
  },
  {
    id: 'house_dec_far_east_2',
    name: 'Riverbank North Annex',
    banglaName: 'নদীর পাড় উত্তর ঘর',
    x: 134,
    z: -62,
    rotationY: -Math.PI / 2,
    width: 8.5,
    depth: 6.6,
    roofColor: 0xb7c0c9,
    wallStyle: 'bamboo',
  },
  {
    id: 'house_dec_north_1',
    name: 'Uttar Char West House',
    banglaName: 'উত্তর চর পশ্চিম ঘর',
    x: -10,
    z: -156,
    rotationY: 0.15,
    width: 8.6,
    depth: 6.8,
    roofColor: 0xa5b1bd,
    wallStyle: 'mud_tin',
  },
  {
    id: 'house_dec_north_2',
    name: 'Uttar Char East House',
    banglaName: 'উত্তর চর পূর্ব ঘর',
    x: 26,
    z: -156,
    rotationY: -0.15,
    width: 8.6,
    depth: 6.8,
    roofColor: 0xb4bec8,
    wallStyle: 'bamboo',
  },
];

export interface BambooWalkwayDef {
  id: string;
  x: number;
  z: number;
  length: number;
  rotationY: number;
}

export const BAMBOO_WALKWAYS: BambooWalkwayDef[] = [
  { id: 'walk_1', x: -24, z: -11, length: 8.0, rotationY: 0.3 },
  { id: 'walk_2', x: 28, z: 16, length: 7.5, rotationY: -0.2 },
  { id: 'walk_3', x: -82, z: 32, length: 7.5, rotationY: Math.PI / 2 },
  { id: 'walk_4', x: -104, z: -82, length: 8.0, rotationY: 0.2 },
  { id: 'walk_5', x: 126, z: -30, length: 7.5, rotationY: 0.2 },
  { id: 'walk_6', x: -1, z: -152, length: 7.5, rotationY: 0 },
];

export interface DebrisDef {
  id: string;
  kind: 'log' | 'branch_log' | 'crate_cluster' | 'bamboo_raft';
  x: number;
  z: number;
  rotationY: number;
  radius: number;
  driftAmplitudeZ?: number;
  driftSpeed?: number;
}

export const DEBRIS_ITEMS: DebrisDef[] = [
  // Reference-inspired floating logs in central lane (clear of boat spawn & main path)
  { id: 'deb_ref_1', kind: 'branch_log', x: 8.5, z: 22.5, rotationY: 0.35, radius: 1.35 },
  { id: 'deb_ref_2', kind: 'log', x: 9.8, z: 11.5, rotationY: -0.25, radius: 1.3 },
  { id: 'deb_ref_3', kind: 'branch_log', x: 0.5, z: -3, rotationY: 0.15, radius: 1.35 },
  { id: 'deb_4', kind: 'log', x: -42, z: 22, rotationY: 0.6, radius: 1.6 },
  { id: 'deb_5', kind: 'bamboo_raft', x: -52, z: -18, rotationY: -0.4, radius: 1.8 },
  { id: 'deb_6', kind: 'branch_log', x: 64, z: 18, rotationY: 0.9, radius: 1.6 },
  { id: 'deb_7', kind: 'crate_cluster', x: -92, z: -28, rotationY: 0.3, radius: 1.7 },
  { id: 'deb_8', kind: 'log', x: 18, z: -82, rotationY: -0.5, radius: 1.6 },
  // Extra / Drifting Debris for Missions 2-5
  {
    id: 'deb_m2_1',
    kind: 'branch_log',
    x: -38,
    z: 6,
    rotationY: 0.4,
    radius: 1.6,
    driftAmplitudeZ: 10,
    driftSpeed: 0.8,
  },
  {
    id: 'deb_m2_2',
    kind: 'crate_cluster',
    x: -54,
    z: 32,
    rotationY: -0.3,
    radius: 1.7,
    driftAmplitudeZ: 8,
    driftSpeed: 0.9,
  },
  {
    id: 'deb_m3_1',
    kind: 'branch_log',
    x: 82,
    z: -15,
    rotationY: 0.2,
    radius: 1.7,
    driftAmplitudeZ: 18,
    driftSpeed: 1.35,
  },
  {
    id: 'deb_m3_2',
    kind: 'log',
    x: 88,
    z: -58,
    rotationY: -0.4,
    radius: 1.7,
    driftAmplitudeZ: 18,
    driftSpeed: 1.45,
  },
  {
    id: 'deb_m4_1',
    kind: 'bamboo_raft',
    x: -18,
    z: -64,
    rotationY: 0.5,
    radius: 1.8,
    driftAmplitudeZ: 12,
    driftSpeed: 1.0,
  },
  {
    id: 'deb_m5_1',
    kind: 'branch_log',
    x: 12,
    z: -115,
    rotationY: -0.6,
    radius: 1.7,
    driftAmplitudeZ: 14,
    driftSpeed: 1.25,
  },
];

export interface TreePlacement {
  x: number;
  z: number;
  scale: number;
  rotationY: number;
  kind: 'coconut' | 'banana' | 'mango' | 'bamboo' | 'bush';
}

/**
 * Dense Bangladeshi Tropical Flora matching the reference image:
 * - Foreground & porch-side Banana plants
 * - Tall Coconut Palms rising behind roofs
 * - Dense Mango/Jackfruit canopies & Bamboo groves framing every canal
 */
export const VEGETATION_PLACEMENTS: TreePlacement[] = [
  // --- Central Reference Frame Flora (Left & Right of Starting Boat & School) ---
  { x: -8.5, z: 22.5, scale: 1.15, rotationY: 0.4, kind: 'banana' },
  { x: -8.2, z: 6.5, scale: 1.1, rotationY: 1.2, kind: 'banana' },
  { x: -12.5, z: 4.5, scale: 1.25, rotationY: 0.7, kind: 'coconut' },
  { x: -19, z: 19, scale: 1.35, rotationY: 1.8, kind: 'mango' },
  { x: -22, z: 8, scale: 1.25, rotationY: 2.3, kind: 'coconut' },
  { x: 16.5, z: 14.5, scale: 1.1, rotationY: 2.1, kind: 'banana' },
  { x: 25, z: 16, scale: 1.25, rotationY: 0.8, kind: 'coconut' },
  { x: 28, z: 2, scale: 1.3, rotationY: 1.5, kind: 'mango' },
  { x: -3.5, z: -12, scale: 1.2, rotationY: 0.5, kind: 'coconut' },
  { x: -9, z: -24, scale: 1.1, rotationY: 1.9, kind: 'banana' },
  { x: 24, z: -20, scale: 1.25, rotationY: 1.1, kind: 'coconut' },
  { x: 28, z: -30, scale: 1.35, rotationY: 2.4, kind: 'mango' },

  // Dense Horizon Canopy Behind School Shelter (matches lush green skyline in reference)
  { x: -24, z: -38, scale: 1.45, rotationY: 0.3, kind: 'mango' },
  { x: -12, z: -41, scale: 1.35, rotationY: 1.4, kind: 'coconut' },
  { x: 0, z: -42, scale: 1.5, rotationY: 2.1, kind: 'mango' },
  { x: 12, z: -42, scale: 1.4, rotationY: 0.8, kind: 'bamboo' },
  { x: 22, z: -40, scale: 1.45, rotationY: 1.7, kind: 'mango' },
  { x: 34, z: -36, scale: 1.3, rotationY: 2.6, kind: 'coconut' },

  // --- South Village & Entrance Groves ---
  { x: -30, z: 46, scale: 1.2, rotationY: 0.9, kind: 'coconut' },
  { x: -15, z: 50, scale: 1.05, rotationY: 1.6, kind: 'banana' },
  { x: -25, z: 58, scale: 1.35, rotationY: 2.2, kind: 'mango' },
  { x: 24, z: 44, scale: 1.25, rotationY: 0.4, kind: 'bamboo' },
  { x: 34, z: 52, scale: 1.3, rotationY: 1.8, kind: 'coconut' },

  // --- West Flooded Market & Clinic Groves ---
  { x: -68, z: 2, scale: 1.15, rotationY: 0.6, kind: 'banana' },
  { x: -82, z: 50, scale: 1.25, rotationY: 1.4, kind: 'coconut' },
  { x: -95, z: 36, scale: 1.35, rotationY: 2.5, kind: 'mango' },
  { x: -96, z: 12, scale: 1.3, rotationY: 0.8, kind: 'bamboo' },
  { x: -94, z: -8, scale: 1.25, rotationY: 1.9, kind: 'coconut' },
  { x: -126, z: 16, scale: 1.35, rotationY: 0.3, kind: 'mango' },
  { x: -124, z: 0, scale: 1.15, rotationY: 2.1, kind: 'banana' },

  // --- North-West Bridge & Bamboo Grove Sector ---
  { x: -78, z: -56, scale: 1.2, rotationY: 0.5, kind: 'coconut' },
  { x: -50, z: -56, scale: 1.15, rotationY: 1.7, kind: 'banana' },
  { x: -104, z: -70, scale: 1.35, rotationY: 2.3, kind: 'bamboo' },
  { x: -104, z: -96, scale: 1.4, rotationY: 1.1, kind: 'bamboo' },
  { x: -88, z: -94, scale: 1.1, rotationY: 0.4, kind: 'banana' },
  { x: -122, z: -86, scale: 1.35, rotationY: 2.8, kind: 'mango' },
  { x: -50, z: -98, scale: 1.25, rotationY: 1.5, kind: 'coconut' },
  { x: -34, z: -96, scale: 1.1, rotationY: 0.7, kind: 'banana' },

  // --- East Channel Island & Riverbank Groves ---
  { x: 42, z: -42, scale: 1.25, rotationY: 0.9, kind: 'coconut' },
  { x: 42, z: -64, scale: 1.4, rotationY: 2.0, kind: 'mango' },
  { x: 42, z: -84, scale: 1.25, rotationY: 1.2, kind: 'bamboo' },
  { x: 35, z: -58, scale: 1.1, rotationY: 0.3, kind: 'banana' },
  { x: 126, z: -14, scale: 1.3, rotationY: 1.6, kind: 'coconut' },
  { x: 112, z: -32, scale: 1.1, rotationY: 2.4, kind: 'banana' },
  { x: 128, z: -48, scale: 1.4, rotationY: 0.7, kind: 'mango' },
  { x: 112, z: -68, scale: 1.15, rotationY: 1.9, kind: 'banana' },
  { x: 126, z: -86, scale: 1.3, rotationY: 2.8, kind: 'coconut' },

  // --- Far North Char Groves ---
  { x: -20, z: -154, scale: 1.3, rotationY: 0.4, kind: 'coconut' },
  { x: -2, z: -158, scale: 1.4, rotationY: 1.8, kind: 'mango' },
  { x: 18, z: -158, scale: 1.35, rotationY: 2.5, kind: 'bamboo' },
  { x: 36, z: -152, scale: 1.25, rotationY: 0.9, kind: 'coconut' },
  { x: 16, z: -142, scale: 1.1, rotationY: 1.3, kind: 'banana' },
];

// Trees rooted behind homesteads, leaving the pickup docks and channels clear.
for (const [cx, cz, length] of [
  [6, -47, 52],
  [-30, 11, 22],
  [37, 10, 24],
  [4, -161, 46],
]) {
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    VEGETATION_PLACEMENTS.push({
      x: cx + (t - 0.5) * length,
      z: cz - 3 * Math.sin(i * 2.39),
      scale: 1.12 + 0.41 * Math.abs(Math.sin(i * 1.91)),
      rotationY: i * 2.399,
      kind: i % 4 === 1 ? 'coconut' : 'mango',
    });
  }
}
// Add dense perimeter forest tree-line belt around the entire horizon so no artificial edge is ever visible
for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 28) {
  const rad = 198 + Math.sin(angle * 7) * 8;
  const kinds: TreePlacement['kind'][] = ['mango', 'coconut', 'bamboo', 'banana'];
  const idx = Math.round((angle / (Math.PI * 2)) * 56) % kinds.length;
  VEGETATION_PLACEMENTS.push({
    x: Math.cos(angle) * rad,
    z: Math.sin(angle) * rad,
    scale: 1.45 + (idx % 2) * 0.25,
    rotationY: angle,
    kind: kinds[idx],
  });
}

export const WATER_HYACINTH_PATCHES: { x: number; z: number; radius: number }[] = [
  { x: -6, z: 25, radius: 3.2 },
  { x: 16, z: 18, radius: 3.4 },
  { x: -6, z: -8, radius: 3.5 },
  { x: 22, z: -14, radius: 3.8 },
  { x: -48, z: 36, radius: 4.5 },
  { x: -64, z: -12, radius: 4.2 },
  { x: -82, z: -68, radius: 4.5 },
  { x: 62, z: -36, radius: 4.5 },
  { x: 96, z: -52, radius: 4.8 },
  { x: -18, z: -124, radius: 4.6 },
  { x: 34, z: -128, radius: 4.6 },
];

/**
 * Category D: Breakable Lightweight Props (Weathered Bamboo Canal Fences & Fish-Trap Barriers)
 * Placed across secondary shortcuts and side-channels. Break cleanly into floating bamboo poles
 * when struck above breakSpeedThreshold (~3.2 m/s) and reset on mission reload.
 */
export const BREAKABLE_PROPS: BreakablePropDef[] = [
  {
    id: 'brk_fence_1',
    kind: 'bamboo_fence',
    x: -24,
    z: 28,
    rotationY: 0.25,
    radius: 1.75,
    breakSpeedThreshold: 3.0,
  },
  {
    id: 'brk_trap_2',
    kind: 'fish_trap_barrier',
    x: 24,
    z: -4,
    rotationY: -0.35,
    radius: 1.75,
    breakSpeedThreshold: 3.0,
  },
  {
    id: 'brk_fence_3',
    kind: 'bamboo_fence',
    x: -46,
    z: 14,
    rotationY: 1.35,
    radius: 1.8,
    breakSpeedThreshold: 3.2,
  },
  {
    id: 'brk_trap_4',
    kind: 'fish_trap_barrier',
    x: -64,
    z: -32,
    rotationY: 0.1,
    radius: 1.8,
    breakSpeedThreshold: 3.2,
  },
  {
    id: 'brk_fence_5',
    kind: 'bamboo_fence',
    x: 54,
    z: -12,
    rotationY: -0.45,
    radius: 1.8,
    breakSpeedThreshold: 3.2,
  },
  {
    id: 'brk_trap_6',
    kind: 'fish_trap_barrier',
    x: 16,
    z: -54,
    rotationY: 0.2,
    radius: 1.8,
    breakSpeedThreshold: 3.2,
  },
];

/**
 * Navigable Water Waypoint Graph for Minimap Route Guidance.
 * Supports dynamic edge disabling when the Canal Bridge is blocked in Mission 4!
 */
export interface WaterNode {
  id: string;
  x: number;
  z: number;
  neighbors: string[];
}

export const WATER_WAYPOINT_GRAPH: WaterNode[] = [
  { id: 'n_start', x: 4, z: 32, neighbors: ['n_lane_mid', 'n_south_w', 'n_south_east'] },
  { id: 'n_south_east', x: 30, z: 34, neighbors: ['n_start', 'n_east_entry'] },
  { id: 'n_lane_mid', x: 3.5, z: 10, neighbors: ['n_start', 'n_shelter_dock', 'n_west_entry'] },
  { id: 'n_west_entry', x: -24, z: 2, neighbors: ['n_lane_mid', 'n_west_canal'] },
  { id: 'n_shelter_dock', x: 8, z: -12, neighbors: ['n_lane_mid', 'n_shelter_east_pass'] },
  { id: 'n_shelter_east_pass', x: 26, z: -14, neighbors: ['n_shelter_dock', 'n_shelter_ne', 'n_east_entry'] },
  { id: 'n_shelter_ne', x: 26, z: -48, neighbors: ['n_shelter_east_pass', 'n_inner_north'] },
  { id: 'n_south_w', x: -22, z: 42, neighbors: ['n_start', 'n_west_canal', 'n_market_south'] },
  {
    id: 'n_west_canal',
    x: -34,
    z: 12,
    neighbors: ['n_west_entry', 'n_south_w', 'n_market_dock', 'n_bridge_south'],
  },
  { id: 'n_market_south', x: -58, z: 42, neighbors: ['n_south_w', 'n_market_dock'] },
  {
    id: 'n_market_dock',
    x: -58,
    z: 12,
    neighbors: ['n_west_canal', 'n_market_south', 'n_market_north', 'n_bridge_south'],
  },
  {
    id: 'n_market_north',
    x: -58,
    z: -10,
    neighbors: ['n_market_dock', 'n_bridge_south', 'n_far_west_north'],
  },
  { id: 'n_far_west_north', x: -102, z: -10, neighbors: ['n_market_north', 'n_far_west', 'n_nw_outer'] },
  { id: 'n_far_west', x: -102, z: 8, neighbors: ['n_far_west_north'] },
  {
    id: 'n_bridge_south',
    x: -64,
    z: -38,
    neighbors: ['n_west_canal', 'n_market_dock', 'n_market_north', 'n_bridge_north'],
  },
  { id: 'n_bridge_north', x: -64, z: -78, neighbors: ['n_bridge_south', 'n_nw_outer', 'n_north_west_join'] },
  { id: 'n_nw_outer', x: -82, z: -86, neighbors: ['n_far_west_north', 'n_bridge_north'] },
  { id: 'n_inner_north', x: 14, z: -64, neighbors: ['n_shelter_ne', 'n_north_west_join', 'n_north_char'] },
  { id: 'n_north_west_join', x: -32, z: -78, neighbors: ['n_bridge_north', 'n_inner_north', 'n_north_char'] },
  {
    id: 'n_east_entry',
    x: 64,
    z: 10,
    neighbors: ['n_south_east', 'n_shelter_east_pass', 'n_east_channel_s'],
  },
  { id: 'n_east_channel_s', x: 88, z: -24, neighbors: ['n_east_entry', 'n_east_channel_n'] },
  { id: 'n_east_channel_n', x: 88, z: -76, neighbors: ['n_east_channel_s', 'n_north_char'] },
  {
    id: 'n_north_char',
    x: 8,
    z: -124,
    neighbors: ['n_inner_north', 'n_north_west_join', 'n_east_channel_n'],
  },
];

/**
 * Computes a collision-free water path between two world positions using Dijkstra's shortest path,
 * respecting whether the NW Canal Bridge is blocked.
 */
export function computeNavigableWaterPath(
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  bridgeBlocked = false,
): Vec2[] {
  const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);

  if (dist(startX, startZ, goalX, goalZ) < 22) {
    return [
      { x: startX, z: startZ },
      { x: goalX, z: goalZ },
    ];
  }

  let nearestStart = WATER_WAYPOINT_GRAPH[0];
  let nearestGoal = WATER_WAYPOINT_GRAPH[0];
  let bestStartD = Infinity;
  let bestGoalD = Infinity;

  for (const node of WATER_WAYPOINT_GRAPH) {
    const ds = dist(startX, startZ, node.x, node.z);
    if (ds < bestStartD) {
      bestStartD = ds;
      nearestStart = node;
    }
    const dg = dist(goalX, goalZ, node.x, node.z);
    if (dg < bestGoalD) {
      bestGoalD = dg;
      nearestGoal = node;
    }
  }

  const costs: Record<string, number> = {};
  const prev: Record<string, string | null> = {};
  const unvisited = new Set<string>();
  const nodeMap: Record<string, WaterNode> = {};

  for (const node of WATER_WAYPOINT_GRAPH) {
    costs[node.id] = Infinity;
    prev[node.id] = null;
    unvisited.add(node.id);
    nodeMap[node.id] = node;
  }
  costs[nearestStart.id] = 0;

  while (unvisited.size > 0) {
    let u: string | null = null;
    let minCost = Infinity;
    for (const id of unvisited) {
      if (costs[id] < minCost) {
        minCost = costs[id];
        u = id;
      }
    }
    if (!u || u === nearestGoal.id) break;
    unvisited.delete(u);

    const uNode = nodeMap[u];
    for (const vId of uNode.neighbors) {
      if (!unvisited.has(vId)) continue;
      // Skip the blocked bridge edge when bridgeBlocked is active!
      if (
        bridgeBlocked &&
        ((u === 'n_bridge_south' && vId === 'n_bridge_north') ||
          (u === 'n_bridge_north' && vId === 'n_bridge_south'))
      ) {
        continue;
      }
      const vNode = nodeMap[vId];
      const alt = costs[u] + dist(uNode.x, uNode.z, vNode.x, vNode.z);
      if (alt < costs[vId]) {
        costs[vId] = alt;
        prev[vId] = u;
      }
    }
  }

  const waypoints: Vec2[] = [{ x: startX, z: startZ }];
  const chain: WaterNode[] = [];
  let curr: string | null = nearestGoal.id;
  while (curr) {
    chain.unshift(nodeMap[curr]);
    curr = prev[curr];
  }
  for (const n of chain) {
    waypoints.push({ x: n.x, z: n.z });
  }
  waypoints.push({ x: goalX, z: goalZ });
  return waypoints;
}

export class SpatialHashGrid {
  private cellSize: number;
  private aabbCells = new Map<string, AABBCollider[]>();
  private circleCells = new Map<string, CircleCollider[]>();
  public allAABBs: AABBCollider[] = [];
  public allCircles: CircleCollider[] = [];

  constructor(cellSize = 24) {
    this.cellSize = cellSize;
  }

  private key(cx: number, cz: number): string {
    return `${cx},${cz}`;
  }

  public clear(): void {
    this.aabbCells.clear();
    this.circleCells.clear();
    this.allAABBs = [];
    this.allCircles = [];
  }

  public insertAABB(box: AABBCollider): void {
    this.allAABBs.push(box);
    const minCX = Math.floor(box.minX / this.cellSize);
    const maxCX = Math.floor(box.maxX / this.cellSize);
    const minCZ = Math.floor(box.minZ / this.cellSize);
    const maxCZ = Math.floor(box.maxZ / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        let list = this.aabbCells.get(k);
        if (!list) {
          list = [];
          this.aabbCells.set(k, list);
        }
        list.push(box);
      }
    }
  }

  public insertCircle(circle: CircleCollider): void {
    this.allCircles.push(circle);
    this.indexCircle(circle);
  }

  private indexCircle(circle: CircleCollider): void {
    const minCX = Math.floor((circle.x - circle.radius) / this.cellSize);
    const maxCX = Math.floor((circle.x + circle.radius) / this.cellSize);
    const minCZ = Math.floor((circle.z - circle.radius) / this.cellSize);
    const maxCZ = Math.floor((circle.z + circle.radius) / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        let list = this.circleCells.get(k);
        if (!list) {
          list = [];
          this.circleCells.set(k, list);
        }
        list.push(circle);
      }
    }
  }

  /**
   * Re-indexes circle colliders after floating debris moves dynamically.
   */
  public rebuildCircleIndex(): void {
    this.circleCells.clear();
    for (let i = 0; i < this.allCircles.length; i++) {
      this.indexCircle(this.allCircles[i]);
    }
  }

  public queryNearby(
    x: number,
    z: number,
    radius: number,
  ): { aabbs: AABBCollider[]; circles: CircleCollider[] } {
    const minCX = Math.floor((x - radius) / this.cellSize);
    const maxCX = Math.floor((x + radius) / this.cellSize);
    const minCZ = Math.floor((z - radius) / this.cellSize);
    const maxCZ = Math.floor((z + radius) / this.cellSize);

    const aabbSet = new Set<AABBCollider>();
    const circleSet = new Set<CircleCollider>();

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const k = this.key(cx, cz);
        const aList = this.aabbCells.get(k);
        if (aList) {
          for (let i = 0; i < aList.length; i++) aabbSet.add(aList[i]);
        }
        const cList = this.circleCells.get(k);
        if (cList) {
          for (let i = 0; i < cList.length; i++) circleSet.add(cList[i]);
        }
      }
    }

    return {
      aabbs: Array.from(aabbSet),
      circles: Array.from(circleSet),
    };
  }
}

/**
 * Builds the SpatialHashGrid for a specific mission (including bridge state and all 4 physical collider categories).
 */
export function buildWorldColliders(extraDebrisIds: string[], bridgeBlocked = false): SpatialHashGrid {
  const grid = new SpatialHashGrid(24);

  // 1. Category A (Solid): School Shelter Building AABB
  grid.insertAABB({
    id: SHELTER_CONFIG.id,
    type: 'shelter',
    category: 'solid',
    minX: SHELTER_CONFIG.centerX - SHELTER_CONFIG.width / 2,
    maxX: SHELTER_CONFIG.centerX + SHELTER_CONFIG.width / 2,
    minZ: SHELTER_CONFIG.centerZ - SHELTER_CONFIG.depth / 2,
    maxZ: SHELTER_CONFIG.centerZ + SHELTER_CONFIG.depth / 2,
    label: SHELTER_CONFIG.name,
  });

  // 2. Category A (Solid): Medical Supply Depot Building AABB
  grid.insertAABB({
    id: MEDICAL_DEPOT_CONFIG.id,
    type: 'house',
    category: 'solid',
    minX: MEDICAL_DEPOT_CONFIG.centerX - 5.5,
    maxX: MEDICAL_DEPOT_CONFIG.centerX + 5.5,
    minZ: MEDICAL_DEPOT_CONFIG.centerZ - 5.0,
    maxZ: MEDICAL_DEPOT_CONFIG.centerZ + 5.0,
    label: MEDICAL_DEPOT_CONFIG.name,
  });

  // 3. Category A (Solid): Canal Bridge Abutments (and center span blockage if bridgeBlocked is true)
  const bx = CANAL_BRIDGE_CONFIG.centerX;
  const bz = CANAL_BRIDGE_CONFIG.centerZ;
  const gap = CANAL_BRIDGE_CONFIG.passageHalfWidth;
  grid.insertAABB({
    id: 'bridge_west_abutment',
    type: 'bridge',
    category: 'solid',
    minX: bx - 16,
    maxX: bx - gap,
    minZ: bz - 3.5,
    maxZ: bz + 3.5,
    label: 'Bridge West Pier',
  });
  grid.insertAABB({
    id: 'bridge_east_abutment',
    type: 'bridge',
    category: 'solid',
    minX: bx + gap,
    maxX: bx + 16,
    minZ: bz - 3.5,
    maxZ: bz + 3.5,
    label: 'Bridge East Pier',
  });
  if (bridgeBlocked) {
    grid.insertAABB({
      id: 'bridge_blocked_span',
      type: 'bridge',
      category: 'solid',
      minX: bx - gap,
      maxX: bx + gap,
      minZ: bz - 3.8,
      maxZ: bz + 3.8,
      label: 'Collapsed Bridge Blockade',
    });
  }

  // 4. Category A (Solid): All Village Houses AABBs
  for (const h of VILLAGE_HOUSES) {
    const isRotated90 = Math.abs(Math.sin(h.rotationY)) > 0.7;
    const halfW = (isRotated90 ? h.depth : h.width) * 0.5;
    const halfD = (isRotated90 ? h.width : h.depth) * 0.5;

    grid.insertAABB({
      id: h.id,
      type: 'house',
      category: 'solid',
      minX: h.x - halfW,
      maxX: h.x + halfW,
      minZ: h.z - halfD,
      maxZ: h.z + halfD,
      label: h.name,
    });
  }

  // 5. Category A (Solid): East Channel Separator Island AABB
  for (const island of LAND_ISLANDS) {
    if (island.hasCollider) {
      grid.insertAABB({
        id: island.id,
        type: 'boundary',
        category: 'solid',
        minX: island.x - island.width * 0.42,
        maxX: island.x + island.width * 0.42,
        minZ: island.z - island.depth * 0.44,
        maxZ: island.z + island.depth * 0.44,
        label: 'Raised Char Bank',
      });
    }
  }

  // 6. Category A (Solid): Bamboo Walkways AABBs
  for (const w of BAMBOO_WALKWAYS) {
    const isRot90 = Math.abs(Math.sin(w.rotationY)) > 0.7;
    const hw = isRot90 ? 0.9 : w.length * 0.5;
    const hd = isRot90 ? w.length * 0.5 : 0.9;
    grid.insertAABB({
      id: w.id,
      type: 'fence',
      category: 'solid',
      minX: w.x - hw,
      maxX: w.x + hw,
      minZ: w.z - hd,
      maxZ: w.z + hd,
      label: 'Bamboo Walkway',
    });
  }

  // 7. Category A (Solid): Inner Village Rooted Tree Trunk Colliders
  VEGETATION_PLACEMENTS.forEach((t, idx) => {
    if (Math.abs(t.x) < 165 && Math.abs(t.z) < 165) {
      grid.insertCircle({
        id: `tree_${idx}`,
        type: t.kind === 'banana' || t.kind === 'bush' ? 'breakable_prop' : 'tree',
        category: t.kind === 'banana' || t.kind === 'bush' ? 'breakable_prop' : 'solid',
        breakSpeedThreshold: 2.35,
        x: t.x,
        z: t.z,
        radius: (t.kind === 'bamboo' ? 0.72 : 0.35) * t.scale,
      });
    }
  });

  // 8. Category B (Floating Dynamic Debris): Floating Logs, Crates, Bamboo Rafts
  const extraSet = new Set(extraDebrisIds);
  for (const d of DEBRIS_ITEMS) {
    const isBase = !d.id.startsWith('deb_m');
    if (isBase || extraSet.has(d.id)) {
      grid.insertCircle({
        id: d.id,
        type: 'debris',
        category: 'floating_debris',
        x: d.x,
        z: d.z,
        radius: d.radius,
        vx: 0,
        vz: 0,
        rotationY: d.rotationY,
        angularVel: 0,
        mass: d.kind === 'bamboo_raft' ? 2.2 : d.kind === 'crate_cluster' ? 1.7 : 1.35,
      });
    }
  }

  // 9. Category C (Flexible Soft Vegetation): Floating Water Hyacinth & Reed Patches
  WATER_HYACINTH_PATCHES.forEach((patch, idx) => {
    grid.insertCircle({
      id: `hyacinth_${idx}`,
      type: 'soft_vegetation',
      category: 'soft_vegetation',
      x: patch.x,
      z: patch.z,
      radius: patch.radius,
    });
  });

  // 10. Category D (Breakable Lightweight Props): Bamboo Canal Fences & Fish-Trap Barriers
  for (const bp of BREAKABLE_PROPS) {
    grid.insertCircle({
      id: bp.id,
      type: 'breakable_prop',
      category: 'breakable_prop',
      x: bp.x,
      z: bp.z,
      radius: bp.radius,
      rotationY: bp.rotationY,
      intact: true,
      breakSpeedThreshold: bp.breakSpeedThreshold,
    });
  }

  return grid;
}

export function segmentIntersectsAABB(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  box: AABBCollider,
): boolean {
  let tmin = 0;
  let tmax = 1;
  const dx = bx - ax;
  const dz = bz - az;

  if (Math.abs(dx) < 1e-6) {
    if (ax < box.minX || ax > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ax) * invD;
    let t2 = (box.maxX - ax) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (az < box.minZ || az > box.maxZ) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - az) * invD;
    let t2 = (box.maxZ - az) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  return true;
}
