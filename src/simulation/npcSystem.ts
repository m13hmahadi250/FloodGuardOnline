/**
 * Tracks villagers from their waiting positions through boarding and delivery. The scene manager uses these transitions to update mission progress.
 * Referenced by: sceneManager.ts.
 */
import * as THREE from 'three';
import {
  createFloatingMarkerSprite,
  createVillagerCharacterMesh,
  setVillagerPostureAndVest,
} from '../graphics/proceduralAssets';
import {
  InteractionPromptType,
  MissionDefinition,
  NpcState,
  PickupStatus,
  VillagerInstance,
} from '../types/game';
import {
  BOAT_CAPACITY,
  MEDICAL_DEPOT_CONFIG,
  SHELTER_CONFIG,
  SpatialHashGrid,
  VILLAGE_HOUSES,
  segmentIntersectsAABB,
} from '../world/mapData';
import { BoatController } from './boatController';

/**
 * Villager outfits matching the reference image:
 * - Index 0 & 1 match the foreground porch pair: Man in blue-green lungi + grey/white shirt, Woman in yellow & crimson saree!
 * - Index 2 & 3 match the boat passengers: Woman in purple hijab/salwar, Man in white prayer cap (tupi)!
 */
const VILLAGER_OUTFITS: {
  outfit: 'lungi_shirt' | 'saree' | 'salwar' | 'tupi_kurta';
  primary: number;
  secondary: number;
}[] = [
  { outfit: 'lungi_shirt', primary: 0x0d9488, secondary: 0xe2e8f0 }, // Blue-green lungi + light collared shirt
  { outfit: 'saree', primary: 0xeab308, secondary: 0xb91c1c }, // Yellow saree + crimson border/blouse
  { outfit: 'salwar', primary: 0x7e22ce, secondary: 0x6b21a8 }, // Purple hijab/salwar
  { outfit: 'tupi_kurta', primary: 0x334155, secondary: 0xd6d3d1 }, // White tupi prayer cap + beige kurta
  { outfit: 'saree', primary: 0xdc2626, secondary: 0xf59e0b }, // Red & gold saree
  { outfit: 'lungi_shirt', primary: 0x1e40af, secondary: 0x93c5fd }, // Indigo lungi + sky shirt
];

const MAX_INTERACT_SPEED = 3.3;
const PICKUP_DOCK_RANGE = 8.4;
const MEDICAL_CARGO_TOKEN = '__MEDICAL_CARGO__';

export class NpcRescueManager {
  public villagers: VillagerInstance[] = [];
  public villagerMeshes = new Map<string, THREE.Group>();
  public pickupMarkers = new Map<string, THREE.Group>();
  public pickupRingMeshes = new Map<string, THREE.Mesh>();
  public npcContainer = new THREE.Group();

  // Preview passengers shown on the boat during Title Screen / Menu
  private menuPreviewPassengers: THREE.Group[] = [];

  // Explicit Seat Occupancy (4 seats on boat; Seat 3 can hold MEDICAL_CARGO_TOKEN)
  private seatOccupantIds: (string | null)[] = [null, null, null, null];
  public hasMedicalCargo = false;
  public medicalDeliveredPickupIds = new Set<string>();
  public firstPickupCompleted = false;

  private shelterSlotCounter = 0;
  private priorityRescuedCount = 0;
  private interactionLockTimer = 0;

  // Current frame's evaluated contextual interaction
  public activePromptType: InteractionPromptType = 'none';
  public activePromptMessage = '';
  public activeTargetId: string | null = null;
  public activeTargetName = '';

  constructor(scene: THREE.Scene) {
    this.npcContainer.name = 'NpcRescueContainer';
    scene.add(this.npcContainer);
  }

  public clear(): void {
    this.npcContainer.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material?.dispose();
      }
    });
    this.npcContainer.clear();
    this.villagers = [];
    this.villagerMeshes.clear();
    this.pickupMarkers.clear();
    this.pickupRingMeshes.clear();
    this.menuPreviewPassengers = [];
    this.seatOccupantIds = [null, null, null, null];
    this.hasMedicalCargo = false;
    this.medicalDeliveredPickupIds.clear();
    this.firstPickupCompleted = false;
    this.shelterSlotCounter = 0;
    this.priorityRescuedCount = 0;
    this.interactionLockTimer = 0;
  }

  public initMission(
    mission: MissionDefinition,
    safeVillagerSlots: THREE.Vector3[],
    deliveredNpcIds: string[] = [],
    medicalDeliveredIds: string[] = [],
    restoredHasMedicalCargo = false,
  ): void {
    this.clear();
    const deliveredSet = new Set(deliveredNpcIds);
    this.medicalDeliveredPickupIds = new Set(medicalDeliveredIds);
    this.hasMedicalCargo = restoredHasMedicalCargo;
    if (this.hasMedicalCargo) {
      this.seatOccupantIds[3] = MEDICAL_CARGO_TOKEN;
    }

    // Create two seated preview passengers for the Title Screen so the boat looks identical to the reference image!
    const pLeft = createVillagerCharacterMesh('salwar', 0x7e22ce, 0x6b21a8, true, true, false);
    const pRight = createVillagerCharacterMesh('tupi_kurta', 0x334155, 0xd6d3d1, true, true, false);
    this.menuPreviewPassengers = [pLeft, pRight];
    this.npcContainer.add(pLeft, pRight);

    let globalIdx = 0;
    for (const pickup of mission.pickups) {
      const house = VILLAGE_HOUSES.find((h) => h.id === pickup.houseId);
      if (!house || !house.porchWorldPos || !house.dockSideOffset) continue;

      const needsMedNow = !!pickup.requiresMedical && !this.medicalDeliveredPickupIds.has(pickup.id);

      const markerGroup = this.createPickupBeacon(
        house.dockSideOffset.x,
        house.dockSideOffset.z,
        house.porchWorldPos.x,
        house.porchWorldPos.z,
        !!pickup.isPriority,
        needsMedNow,
      );
      this.npcContainer.add(markerGroup.group);
      this.pickupMarkers.set(pickup.id, markerGroup.group);
      this.pickupRingMeshes.set(pickup.id, markerGroup.ringMesh);

      for (let i = 0; i < pickup.villagerCount; i++) {
        const npcId = `${mission.id}_${pickup.id}_npc_${i}`;
        const style = VILLAGER_OUTFITS[globalIdx % VILLAGER_OUTFITS.length];
        globalIdx++;

        // Spread villagers across the house porch
        const spreadOffset = (i - (pickup.villagerCount - 1) * 0.5) * 1.02;
        const isRot90 = Math.abs(Math.sin(house.rotationY)) > 0.7;
        const homeX = house.porchWorldPos.x + (isRot90 ? 0 : spreadOffset);
        const homeZ = house.porchWorldPos.z + (isRot90 ? spreadOffset : 0);
        const homeY = house.porchWorldPos.y;

        const alreadyDelivered = deliveredSet.has(npcId);
        let initPos = { x: homeX, y: homeY, z: homeZ };
        let slotIdx = -1;

        if (alreadyDelivered) {
          this.firstPickupCompleted = true;
          slotIdx = this.shelterSlotCounter++;
          const safeVec = safeVillagerSlots[slotIdx % safeVillagerSlots.length];
          initPos = { x: safeVec.x, y: safeVec.y, z: safeVec.z };
          if (pickup.isPriority) {
            this.priorityRescuedCount++;
          }
        }

        const villager: VillagerInstance = {
          id: npcId,
          pickupId: pickup.id,
          name: `${pickup.name} #${i + 1}`,
          outfit: style.outfit,
          primaryColor: style.primary,
          secondaryColor: style.secondary,
          state: alreadyDelivered ? NpcState.SAFE : NpcState.WAITING,
          isPriority: !!pickup.isPriority,
          homePos: { x: homeX, y: homeY, z: homeZ },
          currentPos: { ...initPos },
          animStartPos: { ...initPos },
          animTargetPos: { ...initPos },
          animProgress: 0,
          seatIndex: -1,
          shelterSlotIndex: slotIdx,
          wavePhase: globalIdx * 1.2,
        };

        this.villagers.push(villager);

        // Waiting villagers on porches stand in traditional Bangladeshi attire; they put on life jackets when rescued!
        const mesh = createVillagerCharacterMesh(
          villager.outfit,
          villager.primaryColor,
          villager.secondaryColor,
          alreadyDelivered,
          false,
          false,
        );
        mesh.position.set(villager.currentPos.x, villager.currentPos.y, villager.currentPos.z);
        mesh.lookAt(house.dockSideOffset.x, homeY, house.dockSideOffset.z);
        this.npcContainer.add(mesh);
        this.villagerMeshes.set(npcId, mesh);
      }
    }
  }

  private createPickupBeacon(
    dockX: number,
    dockZ: number,
    porchX: number,
    porchZ: number,
    isPriority: boolean,
    needsMedical: boolean,
  ): { group: THREE.Group; ringMesh: THREE.Mesh } {
    const group = new THREE.Group();
    const colorHex = needsMedical ? 0xef4444 : isPriority ? 0xf59e0b : 0x22c55e;

    // 1. Subtle Water Docking Ring showing where to stop the boat
    const ringGeo = new THREE.RingGeometry(2.5, 2.95, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.68,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(dockX, 0.07, dockZ);
    group.add(ringMesh);

    // 2. Floating Speech-Bubble Sprite above the Porch (matches reference image!)
    const spriteKind = needsMedical ? 'medical_needed' : isPriority ? 'priority' : 'villagers';
    const sprite = createFloatingMarkerSprite(spriteKind);
    sprite.name = 'floatingSprite';
    sprite.position.set(porchX, 4.15, porchZ);
    group.add(sprite);

    return { group, ringMesh };
  }

  public getFreeSeatCount(): number {
    return this.seatOccupantIds.filter((id) => id === null).length;
  }

  public getCounts(): {
    waiting: number;
    onboard: number;
    safe: number;
    freeSeats: number;
    priorityRemaining: number;
    priorityRescued: number;
  } {
    let waiting = 0;
    let onboard = 0;
    let safe = 0;
    let priorityRemaining = 0;

    for (const v of this.villagers) {
      if (v.state === NpcState.WAITING) {
        waiting++;
        if (v.isPriority) priorityRemaining++;
      } else if (
        v.state === NpcState.RESERVED ||
        v.state === NpcState.BOARDING ||
        v.state === NpcState.ONBOARD ||
        v.state === NpcState.DISEMBARKING
      ) {
        onboard++;
        if (v.isPriority) priorityRemaining++;
      } else if (v.state === NpcState.SAFE) {
        safe++;
      }
    }

    return {
      waiting,
      onboard,
      safe,
      freeSeats: this.getFreeSeatCount(),
      priorityRemaining,
      priorityRescued: this.priorityRescuedCount,
    };
  }

  public getDeliveredNpcIds(): string[] {
    return this.villagers.filter((v) => v.state === NpcState.SAFE).map((v) => v.id);
  }

  public isAnimatingTransfer(): boolean {
    return this.villagers.some(
      (v) =>
        v.state === NpcState.RESERVED || v.state === NpcState.BOARDING || v.state === NpcState.DISEMBARKING,
    );
  }

  public needsMedicalCratePickup(mission: MissionDefinition): boolean {
    if (!mission.hasMedicalSupplyObjective || this.hasMedicalCargo) return false;
    return mission.pickups.some((p) => p.requiresMedical && !this.medicalDeliveredPickupIds.has(p.id));
  }

  public getPickupStatuses(mission: MissionDefinition): PickupStatus[] {
    return mission.pickups.map((p) => {
      const house = VILLAGE_HOUSES.find((h) => h.id === p.houseId)!;
      const waitingCount = this.villagers.filter(
        (v) => v.pickupId === p.id && v.state === NpcState.WAITING,
      ).length;
      return {
        id: p.id,
        name: p.name,
        banglaName: p.banglaName,
        dockX: house.dockSideOffset?.x ?? house.x,
        dockZ: house.dockSideOffset?.z ?? house.z,
        porchX: house.porchWorldPos?.x ?? house.x,
        porchZ: house.porchWorldPos?.z ?? house.z,
        waitingCount,
        totalCount: p.villagerCount,
        isPriority: !!p.isPriority,
        requiresMedical: !!p.requiresMedical,
        medicalDelivered: this.medicalDeliveredPickupIds.has(p.id),
      };
    });
  }

  public evaluateInteraction(
    boat: BoatController,
    mission: MissionDefinition,
    colliderGrid: SpatialHashGrid,
  ): void {
    this.activePromptType = 'none';
    this.activePromptMessage = '';
    this.activeTargetId = null;
    this.activeTargetName = '';

    const counts = this.getCounts();
    const absSpeed = boat.groundSpeed;

    // 1. Check Shelter Dock Drop-Off & Hull Repair Eligibility
    const distToShelterDock = Math.hypot(boat.x - SHELTER_CONFIG.dockX, boat.z - SHELTER_CONFIG.dockZ);
    const hasReadyPassengers = this.villagers.some((v) => v.state === NpcState.ONBOARD);

    if (distToShelterDock < SHELTER_CONFIG.dockRadius + 4.5 && hasReadyPassengers) {
      this.activeTargetId = SHELTER_CONFIG.id;
      this.activeTargetName = SHELTER_CONFIG.name;

      if (distToShelterDock > SHELTER_CONFIG.dockRadius) {
        this.activePromptType = 'move_closer_dock';
        this.activePromptMessage = 'Move closer to the School Shelter dock';
        return;
      }
      if (absSpeed > MAX_INTERACT_SPEED) {
        this.activePromptType = 'slow_down';
        this.activePromptMessage = 'Slow down to dock at Shelter';
        return;
      }
      this.activePromptType = 'dropoff_ready';
      this.activePromptMessage = 'Press E to unload villagers at Shelter';
      return;
    }

    // 2. Check Medical Supply Depot Pickup Eligibility
    if (this.needsMedicalCratePickup(mission)) {
      const distToMedDock = Math.hypot(
        boat.x - MEDICAL_DEPOT_CONFIG.dockX,
        boat.z - MEDICAL_DEPOT_CONFIG.dockZ,
      );
      if (distToMedDock < MEDICAL_DEPOT_CONFIG.dockRadius + 5.0) {
        this.activeTargetId = MEDICAL_DEPOT_CONFIG.id;
        this.activeTargetName = MEDICAL_DEPOT_CONFIG.name;

        if (distToMedDock > MEDICAL_DEPOT_CONFIG.dockRadius) {
          this.activePromptType = 'move_closer_dock';
          this.activePromptMessage = 'Move closer to the Medical Clinic dock';
          return;
        }
        if (absSpeed > MAX_INTERACT_SPEED) {
          this.activePromptType = 'slow_down';
          this.activePromptMessage = 'Slow down to dock';
          return;
        }
        if (counts.freeSeats <= 0) {
          this.activePromptType = 'boat_full';
          this.activePromptMessage = 'Boat full — return to shelter first';
          return;
        }
        this.activePromptType = 'pickup_medical_ready';
        this.activePromptMessage = 'Press E to load Medical Supplies (occupies 1 seat)';
        return;
      }
    }

    // 3. Find closest Pickup House with WAITING villagers
    let bestPickup: {
      pickupId: string;
      name: string;
      houseId: string;
      dockX: number;
      dockZ: number;
      porchX: number;
      porchZ: number;
      distToDock: number;
      requiresMedical: boolean;
    } | null = null;

    for (const p of mission.pickups) {
      const waitingHere = this.villagers.filter(
        (v) => v.pickupId === p.id && v.state === NpcState.WAITING,
      ).length;
      if (waitingHere === 0) continue;

      const house = VILLAGE_HOUSES.find((h) => h.id === p.houseId);
      if (!house || !house.dockSideOffset || !house.porchWorldPos) continue;

      const distToDock = Math.hypot(boat.x - house.dockSideOffset.x, boat.z - house.dockSideOffset.z);

      if (distToDock < 15.0 && (!bestPickup || distToDock < bestPickup.distToDock)) {
        bestPickup = {
          pickupId: p.id,
          name: p.name,
          houseId: house.id,
          dockX: house.dockSideOffset.x,
          dockZ: house.dockSideOffset.z,
          porchX: house.porchWorldPos.x,
          porchZ: house.porchWorldPos.z,
          distToDock,
          requiresMedical: !!p.requiresMedical && !this.medicalDeliveredPickupIds.has(p.id),
        };
      }
    }

    if (!bestPickup) return;

    this.activeTargetId = bestPickup.pickupId;
    this.activeTargetName = bestPickup.name;

    // Check line of sight wall obstruction
    const nearby = colliderGrid.queryNearby(boat.x, boat.z, 16);
    for (const box of nearby.aabbs) {
      if (box.id === bestPickup.houseId) continue;
      if (segmentIntersectsAABB(boat.x, boat.z, bestPickup.porchX, bestPickup.porchZ, box)) {
        this.activePromptType = 'move_closer_dock';
        this.activePromptMessage = 'Move to the open porch dock side';
        return;
      }
    }

    if (bestPickup.distToDock > PICKUP_DOCK_RANGE) {
      this.activePromptType = 'move_closer_dock';
      this.activePromptMessage = 'Move closer to the dock';
      return;
    }

    if (absSpeed > MAX_INTERACT_SPEED) {
      this.activePromptType = 'slow_down';
      this.activePromptMessage = 'Slow down to dock';
      return;
    }

    // Check if this group requires medical supplies first
    if (bestPickup.requiresMedical && !this.hasMedicalCargo) {
      this.activePromptType = 'medical_required';
      this.activePromptMessage = 'Medical supplies required — collect crate at Bazar Clinic';
      return;
    }

    if (bestPickup.requiresMedical && this.hasMedicalCargo) {
      this.activePromptType = 'deliver_medical_ready';
      this.activePromptMessage = 'Press E to deliver Medical Supplies & rescue villagers';
      return;
    }

    if (counts.freeSeats <= 0) {
      this.activePromptType = 'boat_full';
      this.activePromptMessage = 'Boat full — return to shelter';
      return;
    }

    this.activePromptType = 'rescue_ready';
    this.activePromptMessage = `Press E to rescue (${counts.freeSeats} ${
      counts.freeSeats === 1 ? 'seat' : 'seats'
    } available)`;
  }

  public triggerAction(
    boatGroup: THREE.Group,
    seatAnchors: THREE.Vector3[],
    safeVillagerSlots: THREE.Vector3[],
  ): 'rescue' | 'dropoff' | 'medical_loaded' | 'none' {
    if (this.interactionLockTimer > 0) return 'none';

    // 1. Load Medical Supply Crate at Bazar Clinic
    if (this.activePromptType === 'pickup_medical_ready') {
      const cargoSeat =
        this.seatOccupantIds[3] === null ? 3 : this.seatOccupantIds.findIndex((id) => id === null);
      if (cargoSeat === -1) return 'none';

      this.seatOccupantIds[cargoSeat] = MEDICAL_CARGO_TOKEN;
      this.hasMedicalCargo = true;
      this.interactionLockTimer = 0.45;
      return 'medical_loaded';
    }

    // 2. Deliver Medical Supplies & Board Villagers (or Normal Rescue Boarding)
    if (
      (this.activePromptType === 'rescue_ready' || this.activePromptType === 'deliver_medical_ready') &&
      this.activeTargetId
    ) {
      if (this.activePromptType === 'deliver_medical_ready') {
        this.hasMedicalCargo = false;
        this.medicalDeliveredPickupIds.add(this.activeTargetId);
        const cargoIdx = this.seatOccupantIds.findIndex((id) => id === MEDICAL_CARGO_TOKEN);
        if (cargoIdx !== -1) {
          this.seatOccupantIds[cargoIdx] = null;
        }
      }

      const waitingVillagers = this.villagers.filter(
        (v) => v.pickupId === this.activeTargetId && v.state === NpcState.WAITING,
      );
      if (waitingVillagers.length === 0) return 'none';

      let boardedAny = false;
      for (const villager of waitingVillagers) {
        const freeSeatIdx = this.seatOccupantIds.findIndex((id) => id === null);
        if (freeSeatIdx === -1) break;

        villager.state = NpcState.RESERVED;
        this.seatOccupantIds[freeSeatIdx] = villager.id;
        villager.seatIndex = freeSeatIdx;
        villager.animStartPos = { ...villager.currentPos };

        const worldSeat = seatAnchors[freeSeatIdx].clone().applyMatrix4(boatGroup.matrixWorld);
        villager.animTargetPos = {
          x: worldSeat.x,
          y: worldSeat.y,
          z: worldSeat.z,
        };
        villager.animProgress = 0;
        villager.state = NpcState.BOARDING;

        // Put on orange life jacket as they step onto the boat!
        const mesh = this.villagerMeshes.get(villager.id);
        if (mesh) {
          setVillagerPostureAndVest(mesh, false, true);
        }
        boardedAny = true;
      }

      if (boardedAny) {
        this.firstPickupCompleted = true;
        this.interactionLockTimer = 0.45;
        return 'rescue';
      }
    } else if (this.activePromptType === 'dropoff_ready') {
      const onboardVillagers = this.villagers.filter((v) => v.state === NpcState.ONBOARD);
      if (onboardVillagers.length === 0) return 'none';

      for (const villager of onboardVillagers) {
        if (villager.seatIndex >= 0) {
          this.seatOccupantIds[villager.seatIndex] = null;
        }
        const slotIdx = this.shelterSlotCounter++;
        villager.shelterSlotIndex = slotIdx;
        const targetVec = safeVillagerSlots[slotIdx % safeVillagerSlots.length];

        villager.animStartPos = { ...villager.currentPos };
        villager.animTargetPos = {
          x: targetVec.x,
          y: targetVec.y,
          z: targetVec.z,
        };
        villager.animProgress = 0;
        villager.seatIndex = -1;
        villager.state = NpcState.DISEMBARKING;

        const mesh = this.villagerMeshes.get(villager.id);
        if (mesh) {
          setVillagerPostureAndVest(mesh, false, true);
        }
      }

      this.interactionLockTimer = 0.45;
      return 'dropoff';
    }

    return 'none';
  }

  public update(
    dt: number,
    elapsedTime: number,
    boat: BoatController,
    boatGroup: THREE.Group,
    seatAnchors: THREE.Vector3[],
    isMenuPreview: boolean,
    onDeliveryCompleted?: (countDeliveredNow: number) => void,
  ): void {
    if (this.interactionLockTimer > 0) {
      this.interactionLockTimer = Math.max(0, this.interactionLockTimer - dt);
    }

    // Position the two seated preview passengers on the boat during Title Screen / Briefing!
    for (let i = 0; i < this.menuPreviewPassengers.length; i++) {
      const pm = this.menuPreviewPassengers[i];
      pm.visible = isMenuPreview;
      if (isMenuPreview && seatAnchors[i]) {
        const seatWorld = seatAnchors[i].clone().applyMatrix4(boatGroup.matrixWorld);
        pm.position.copy(seatWorld);
        pm.rotation.order = 'YXZ';
        pm.rotation.y = boat.heading + Math.PI;
        pm.rotation.x = boat.visualPitch;
        pm.rotation.z = boat.visualRoll;
      }
    }

    let newlySafeCount = 0;

    for (const v of this.villagers) {
      const mesh = this.villagerMeshes.get(v.id);
      if (!mesh) continue;

      if (mesh.userData?.mixer) {
        (mesh.userData.mixer as THREE.AnimationMixer).update(dt);
      }

      const upper = mesh.getObjectByName('upperBody');
      const rightArm = upper?.getObjectByName('rightArmPivot');

      if (v.state === NpcState.WAITING) {
        const distToBoat = Math.hypot(boat.x - v.currentPos.x, boat.z - v.currentPos.z);
        if (rightArm) {
          if (distToBoat < 28) {
            rightArm.rotation.z = Math.PI * 0.78 + Math.sin(elapsedTime * 7.5 + v.wavePhase) * 0.35;
          } else {
            rightArm.rotation.z = -0.1;
          }
        }
        mesh.position.set(
          v.homePos.x,
          v.homePos.y + Math.sin(elapsedTime * 2.5 + v.wavePhase) * 0.015,
          v.homePos.z,
        );
      } else if (v.state === NpcState.BOARDING) {
        if (rightArm) rightArm.rotation.z = -0.1;
        v.animProgress = Math.min(1, v.animProgress + dt * 2.3);

        const seatWorld = seatAnchors[v.seatIndex].clone().applyMatrix4(boatGroup.matrixWorld);
        v.animTargetPos.x = seatWorld.x;
        v.animTargetPos.y = seatWorld.y;
        v.animTargetPos.z = seatWorld.z;

        const t = THREE.MathUtils.smoothstep(v.animProgress, 0, 1);
        const arcHop = Math.sin(t * Math.PI) * 1.05;

        v.currentPos.x = THREE.MathUtils.lerp(v.animStartPos.x, v.animTargetPos.x, t);
        v.currentPos.y = THREE.MathUtils.lerp(v.animStartPos.y, v.animTargetPos.y, t) + arcHop;
        v.currentPos.z = THREE.MathUtils.lerp(v.animStartPos.z, v.animTargetPos.z, t);

        mesh.position.set(v.currentPos.x, v.currentPos.y, v.currentPos.z);
        mesh.rotation.y = boat.heading + Math.PI;

        if (v.animProgress >= 1) {
          v.state = NpcState.ONBOARD;
          setVillagerPostureAndVest(mesh, true, true);
        }
      } else if (v.state === NpcState.ONBOARD) {
        if (rightArm) rightArm.rotation.z = -0.1;
        const seatWorld = seatAnchors[v.seatIndex].clone().applyMatrix4(boatGroup.matrixWorld);
        v.currentPos.x = seatWorld.x;
        v.currentPos.y = seatWorld.y;
        v.currentPos.z = seatWorld.z;

        mesh.position.set(v.currentPos.x, v.currentPos.y, v.currentPos.z);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = boat.heading + Math.PI;
        mesh.rotation.x = boat.visualPitch;
        mesh.rotation.z = boat.visualRoll;
      } else if (v.state === NpcState.DISEMBARKING) {
        v.animProgress = Math.min(1, v.animProgress + dt * 2.1);
        const t = THREE.MathUtils.smoothstep(v.animProgress, 0, 1);
        const arcHop = Math.sin(t * Math.PI) * 1.1;

        v.currentPos.x = THREE.MathUtils.lerp(v.animStartPos.x, v.animTargetPos.x, t);
        v.currentPos.y = THREE.MathUtils.lerp(v.animStartPos.y, v.animTargetPos.y, t) + arcHop;
        v.currentPos.z = THREE.MathUtils.lerp(v.animStartPos.z, v.animTargetPos.z, t);

        mesh.position.set(v.currentPos.x, v.currentPos.y, v.currentPos.z);
        mesh.rotation.set(0, 0, 0);

        if (v.animProgress >= 1) {
          v.state = NpcState.SAFE;
          if (v.isPriority) {
            this.priorityRescuedCount++;
          }
          newlySafeCount++;
        }
      } else if (v.state === NpcState.SAFE) {
        mesh.position.set(v.animTargetPos.x, v.animTargetPos.y, v.animTargetPos.z);
        mesh.rotation.set(0, 0, 0);
        if (rightArm) {
          rightArm.rotation.z = -0.1;
        }
      }
    }

    // Update Pickup Floating Sprites & Water Rings
    for (const [pickupId, markerGroup] of this.pickupMarkers.entries()) {
      const remainingAtPickup = this.villagers.filter(
        (v) => v.pickupId === pickupId && v.state === NpcState.WAITING,
      ).length;

      markerGroup.visible = remainingAtPickup > 0;
      if (remainingAtPickup > 0) {
        const sprite = markerGroup.getObjectByName('floatingSprite');
        if (sprite) {
          sprite.position.y = 4.15 + Math.sin(elapsedTime * 2.8) * 0.18;
        }
        const ring = this.pickupRingMeshes.get(pickupId);
        if (ring) {
          const isTarget = this.activeTargetId === pickupId;
          const scale = isTarget ? 1.08 + Math.sin(elapsedTime * 5) * 0.05 : 1.0;
          ring.scale.setScalar(scale);
        }
      }
    }

    if (newlySafeCount > 0 && onDeliveryCompleted) {
      onDeliveryCompleted(newlySafeCount);
    }
  }
}
