/**
 * Mission definitions for the six convoy routes. Each record specifies cargo, checkpoints, objectives and time limits consumed by relief.ts.
 * Referenced by: GameMenus.tsx, cargo.ts, relief.ts.
 */
/**
 * Level data for the six dispatches. Everything that makes one operation different from another
 * (purpose, cargo, challenge, briefing text, star targets) is described here so that the simulation in
 * relief.ts stays generic.
 */
export type CargoKind =
  | 'kit'
  | 'lifejackets'
  | 'food'
  | 'stretcher'
  | 'trauma'
  | 'generator'
  | 'fuel'
  | 'sacks'
  | 'lights'
  | 'medkit';

export interface Depot {
  z: number;
  label: string;
  cargo: CargoKind;
  qty: number;
  extra?: CargoKind[];
}
export interface Briefing {
  where: string;
  why: string;
  vehicle: string;
  win: string;
  newSkill: string;
  harder: string;
}

export interface Level {
  id: number;
  name: string;
  bn: string;
  subtitle: string;
  look: 'day' | 'dusk';
  seconds: number;
  depots: Depot[];
  gates: number;
  trailer: boolean; // long low-bed trailer with a large launch
  bypass: boolean; // damaged or closed road section with a longer smooth bypass
  closedRoad: boolean; // the main road is closed (must take the bypass)
  inspections: { z: number; label: string; task: string }[];
  ferryLights: boolean; // gates are dark until the portable lights are set
  boatScale: number; // visual and collision scale of the rescue launch
  briefing: Briefing;
  stars: { time: number; hull: number }; // thresholds for the end-of-level summary
}

export const LEVELS: Level[] = [
  {
    id: 1,
    name: 'Bhola Char · First Call',
    bn: 'ভোলার চরের ডাক',
    subtitle: 'Light truck · easy road · learn every control',
    look: 'day',
    seconds: 1120,
    depots: [{ z: 764, label: 'Relief depot', cargo: 'kit', qty: 1 }],
    gates: 2,
    trailer: false,
    bypass: false,
    closedRoad: false,
    inspections: [],
    ferryLights: false,
    boatScale: 1,
    briefing: {
      where:
        'Two villagers are waiting at a bamboo landing on a fictional Bhola char. The river has taken the village road; only the ferry and the crane ghat are left.',
      why: 'A light truck is enough: it carries the rescue launch and one rope-and-stretcher kit.',
      vehicle: 'Light flatbed truck, rescue launch, ferry, gantry crane.',
      win: 'Bring the family to the raised Shapla school shelter. A spare seat can carry an elder from Bridgehead. Wrong parking or a wrong crane move can simply be retried on the spot.',
      newSkill: 'Drive onto the ferry ramp, park on the stripes, start the ferry, work the crane.',
      harder: 'Nothing yet: this is the learning level.',
    },
    stars: { time: 600, hull: 80 },
  },
  {
    id: 2,
    name: 'Relief and Rescue',
    bn: 'ত্রাণ সরবরাহ ও পরিবার উদ্ধার',
    subtitle: 'Two depots · load the launch · seats or crates?',
    look: 'day',
    seconds: 1220,
    depots: [
      { z: 884, label: 'Lifejacket depot', cargo: 'lifejackets', qty: 2 },
      { z: 567, label: 'Dry-food depot', cargo: 'food', qty: 2 },
    ],
    gates: 3,
    trailer: false,
    bypass: false,
    closedRoad: false,
    inspections: [],
    ferryLights: false,
    boatScale: 1,
    briefing: {
      where:
        'Two ghats need supplies: lifejackets at Kadamtali, dry food at the Bazar ghat. A family at Kadamtali also waits for a boat.',
      why: 'The truck is now a load carrier. A loaded truck accelerates slowly and needs more room to stop.',
      vehicle: 'Truck with four crates, rescue launch with four places.',
      win: 'All four crates delivered and the family sheltered. The family needs two places in the launch, so you cannot carry everything in one trip.',
      newSkill: 'Lift the four crates together. Deliver the lifejackets to free two seats for the family.',
      harder: 'Ferry parking and crane work now run with a heavier truck and three channel gates.',
    },
    stars: { time: 780, hull: 75 },
  },
  {
    id: 3,
    name: 'Medical Convoy',
    bn: 'মেডিক্যাল কনভয়',
    subtitle: 'Damaged road or long smooth bypass · stretcher · gentle handover',
    look: 'day',
    seconds: 1320,
    depots: [
      { z: 842, label: 'Clinic depot', cargo: 'trauma', qty: 1 },
      { z: 718, label: 'Stretcher store', cargo: 'stretcher', qty: 1 },
    ],
    gates: 3,
    trailer: false,
    bypass: true,
    closedRoad: false,
    inspections: [
      {
        z: 505,
        label: 'Clinic seal check',
        task: 'Stop at the check point. Hold E to check the cargo seals.',
      },
    ],
    ferryLights: false,
    boatScale: 1,
    briefing: {
      where:
        'A patient on a stretcher waits at the Paschim Para porch. The clinic ghat on the far bank is the only place with a doctor.',
      why: 'The road ahead is broken for 250 m. A smooth bypass exists but is much longer. Rough driving shakes the load and the patient.',
      vehicle: 'Medical truck, ambulance launch (a stretcher bay) or any launch with two places cleared.',
      win: 'Hand the patient over at the clinic ghat calmly. Picking the patient up is not enough.',
      newSkill:
        'Handle a stretcher patient and keep a comfort level high with steady driving and gentle docking.',
      harder: 'Docking and ferry parking are repeated, but now every bump costs comfort.',
    },
    stars: { time: 900, hull: 85 },
  },
  {
    id: 4,
    name: 'Heavy Rescue Carrier',
    bn: 'ভারী রেসকিউ ট্রাক',
    subtitle: 'Fixed-bed rescue truck · ferry crossing · two families',
    look: 'day',
    seconds: 1520,
    depots: [{ z: 780, label: 'Rescue-gear store', cargo: 'kit', qty: 1 }],
    gates: 4,
    trailer: false,
    bypass: false,
    closedRoad: false,
    inspections: [
      { z: 505, label: 'Launch strap check', task: 'Stop. Hold E to check the lashings on the flatbed.' },
    ],
    ferryLights: false,
    boatScale: 1,
    briefing: {
      where:
        'Two families on opposite banks and a school shelter. The big rescue launch can take them all but must first be put in the water.',
      why: 'The launch and relief supplies share one long truck bed. Centre the truck in the marked bay so the crane can reach both lifts.',
      vehicle: 'Rigid three-axle carrier, ferry and rescue launch.',
      win: 'Park the whole rig on the ferry, drive the truck into the bay, launch the boat and shelter both families.',
      newSkill:
        'Make a slow, wide turn with the loaded carrier and align its bed under the crane.',
      harder: 'Fit the full truck on deck and reach families on opposite banks.',
    },
    stars: { time: 1000, hull: 80 },
  },
  {
    id: 5,
    name: 'Cargo Ship and the Chars',
    bn: 'কার্গো জাহাজ ও চরাঞ্চল',
    subtitle: 'Heavy truck · pallets · load the ship · small boat for the shoals',
    look: 'day',
    seconds: 1620,
    depots: [
      { z: 858, label: 'Generator yard', cargo: 'generator', qty: 1 },
      { z: 650, label: 'Fuel and sacks depot', cargo: 'fuel', qty: 1, extra: ['sacks'] },
    ],
    gates: 5,
    trailer: false,
    bypass: false,
    closedRoad: false,
    inspections: [
      { z: 505, label: 'Pallet strap check', task: 'Stop. Hold E to check the pallet straps.' },
      {
        z: 275,
        label: 'Radio clearance',
        task: 'Stop at the signal post. Hold E to request river clearance.',
      },
    ],
    ferryLights: false,
    boatScale: 1,
    briefing: {
      where:
        'A cargo ship waits at the quay. A char settlement downstream is cut off and the river there is too shallow for the ship.',
      why: 'Heavy pallets (generator, fuel drums, relief sacks) go onto the ship. The deck crew distributes the single sling load across the marked bays.',
      vehicle: 'Heavy six-wheel truck, gantry crane, cargo ship, small launch carried on the ship.',
      win: 'Transfer the supply pallet, sail the deep channel to the anchorage, put the small launch in the water and reach the char.',
      newSkill: 'A two-lift transfer, then piloting a heavy ship before switching to the small boat.',
      harder: 'Crane work with heavy items; the ferry is a longer crossing.',
    },
    stars: { time: 1200, hull: 80 },
  },
  {
    id: 6,
    name: 'Storm Night Coordination · Helicopter Rescue',
    bn: 'সন্ধ্যার সমন্বিত উদ্ধার · হেলিকপ্টার অভিযান',
    subtitle: 'Closed road · dark ghat · helicopter · rigid truck · rescue priority',
    look: 'dusk',
    seconds: 1920,
    depots: [
      { z: 811, label: 'Medical kit store', cargo: 'medkit', qty: 1 },
      { z: 702, label: 'Rescue-gear store', cargo: 'kit', qty: 1 },
    ],
    gates: 5,
    trailer: false,
    bypass: true,
    closedRoad: true,
    inspections: [
      {
        z: 275,
        label: 'Radio clearance',
        task: 'Stop at the signal post. Hold E to request river clearance.',
      },
    ],
    ferryLights: true,
    boatScale: 1,
    briefing: {
      where:
        'After the storm the main road is closed, the ferry ghat is dark, and two urgent calls came in. A patient is stuck on the roof of a flooded school.',
      why: 'The helicopter is the only thing that can reach the roof. The medical kit must reach the helipad first; the boat team follows once the patient is safe.',
      vehicle: 'Fixed-bed truck, helicopter, rescue launch, medical kit.',
      win: 'Deliver the medical kit, fly the roof rescue, land at the field clinic pad, then use the boat for the remaining calls. Decide which call comes first.',
      newSkill: 'Fly the helicopter: take off, hover on a marked spot, winch the patient, land.',
      harder: 'Loaded truck parking, crane launch, current and shallow water together, in the dark.',
    },
    stars: { time: 1400, hull: 75 },
  },
];

export const levelOf = (n: number): Level => LEVELS[Math.min(6, Math.max(1, Math.round(n))) - 1];
