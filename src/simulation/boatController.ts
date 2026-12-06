/**
 * Integrates the village boat dynamics, tests collision candidates and synchronizes the rendered hull with the simulated state.
 * Referenced by: cameraController.ts, npcSystem.ts, sceneManager.ts.
 */
import { BOAT_SPECS } from '../world/fleet';
import * as THREE from 'three';
import { BoatCollisionEvent } from '../types/game';
import { sampleWaterHeight } from '../graphics/waterAndEffects';
import {
  BOAT_RADIUS,
  CURRENT_ZONES,
  SHELTER_CONFIG,
  SpatialHashGrid,
  WORLD_HALF_EXTENT,
} from '../world/mapData';

export interface BoatInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  analogSteer: number;
  analogThrottle: number;
}

export class BoatController {
  // Physics / Collision Ground-Truth Coordinates (2D horizontal plane)
  public x = 2.5;
  public z = 24;
  public heading = 0.12;

  // Previous tick state for fixed-step render interpolation
  public prevX = 2.5;
  public prevZ = 24;
  public prevHeading = 0.12;

  // 2D World Velocity Vector (m/s) + signed longitudinal speed (m/s)
  public vx = 0;
  public vz = 0;
  public speed = 0;
  public angularVelocity = 0;

  // Hull Integrity & Hazard States
  public hullHealth = 100; // 0..100, repaired at Shelter Dock; 0 = disabled
  public inCurrentZone = false;
  public inSoftVegetation = false;

  // Decorative Visual States (synchronized with shared water wave formula)
  public visualBobY = 0;
  public visualPitch = 0;
  public visualRoll = 0;
  private waterTime = 0;

  // Constants tuned for responsive yet weighty motorboat feel
  public readonly maxForwardSpeed: number;
  public readonly maxReverseSpeed: number;
  public readonly forwardAccel: number;
  public readonly reverseAccel = 9.5;
  public readonly brakeDecel = 19.5;
  public readonly waterDrag = 2.15;
  public readonly lateralKeelGrip = 8.5;
  public readonly baseTurnRate: number;

  constructor(model = 0) {
    this.maxForwardSpeed = BOAT_SPECS.max[model];
    this.maxReverseSpeed = -this.maxForwardSpeed * 0.36;
    this.forwardAccel = BOAT_SPECS.acc[model];
    this.baseTurnRate = 2.2 * BOAT_SPECS.turn[model];
  }

  public collisionsCount = 0;
  private collisionCooldown = 0;
  private softVegSoundCooldown = 0;
  public groundSpeed = 0;
  public recoveryCooldown = 0;

  // Collision events emitted during the latest physics step
  public lastCollisionEvents: BoatCollisionEvent[] = [];

  public reset(x: number, z: number, heading: number): void {
    this.x = x;
    this.z = z;
    this.heading = heading;
    this.prevX = x;
    this.prevZ = z;
    this.prevHeading = heading;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.angularVelocity = 0;
    this.hullHealth = 100;
    this.inCurrentZone = false;
    this.inSoftVegetation = false;
    this.visualBobY = 0;
    this.visualPitch = 0;
    this.visualRoll = 0;
    this.collisionsCount = 0;
    this.collisionCooldown = 0;
    this.softVegSoundCooldown = 0;
    this.recoveryCooldown = 0;
    this.groundSpeed = 0;
    this.lastCollisionEvents = [];
  }

  public repairHull(): void {
    this.hullHealth = 100;
  }

  /**
   * Advances boat physics by one fixed simulation step (dt = 1/60s).
   * Implements tangential velocity sliding, glancing yaw deflection,
   * dynamic debris momentum transfer, soft vegetation drag, and breakable props.
   */
  public stepPhysics(
    dt: number,
    input: BoatInputState,
    colliderGrid: SpatialHashGrid,
    hasActiveCurrents = false,
  ): boolean {
    this.prevX = this.x;
    this.prevZ = this.z;
    this.prevHeading = this.heading;
    this.lastCollisionEvents = [];

    if (this.collisionCooldown > 0) {
      this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    }
    if (this.softVegSoundCooldown > 0) {
      this.softVegSoundCooldown = Math.max(0, this.softVegSoundCooldown - dt);
    }
    if (this.recoveryCooldown > 0) {
      this.recoveryCooldown = Math.max(0, this.recoveryCooldown - dt);
    }

    // If hull is critically damaged (0%), disable engine thrust
    const hullDisabled = this.hullHealth <= 0;

    // 1. Determine throttle input
    let throttle = hullDisabled ? 0 : input.analogThrottle;
    if (!hullDisabled) {
      if (input.forward && !input.backward) throttle = 1;
      else if (input.backward && !input.forward) throttle = -1;
    }

    // 2. Determine steering input (+1 = turn left, -1 = turn right)
    let steerInput = hullDisabled ? 0 : -input.analogSteer;
    if (!hullDisabled) {
      if (input.left && !input.right) steerInput = 1;
      else if (input.right && !input.left) steerInput = -1;
    }

    // Moderate hull damage slightly trims top speed (minimum 75% while health > 0)
    const healthFactor = hullDisabled ? 0 : 0.75 + 0.25 * (this.hullHealth / 100);
    const effectiveMaxSpeed = this.maxForwardSpeed * healthFactor;

    // Decompose current 2D velocity vector into boat-local longitudinal and lateral components
    const initFx = -Math.sin(this.heading);
    const initFz = -Math.cos(this.heading);
    const initRx = Math.cos(this.heading);
    const initRz = -Math.sin(this.heading);

    let vLong = this.vx * initFx + this.vz * initFz;
    let vLat = this.vx * initRx + this.vz * initRz;

    // 3. Apply Acceleration / Braking / Reverse along longitudinal axis
    if (throttle > 0.05) {
      if (vLong < 0) {
        vLong += this.brakeDecel * throttle * dt;
      } else {
        vLong += this.forwardAccel * throttle * dt;
      }
    } else if (throttle < -0.05) {
      if (vLong > 0.3) {
        vLong += this.brakeDecel * throttle * dt;
      } else {
        vLong += this.reverseAccel * throttle * dt;
      }
    } else {
      const dragStep = dt * (0.34 + 0.021 * vLong * vLong);
      if (Math.abs(vLong) <= dragStep) {
        vLong = 0;
      } else {
        vLong -= Math.sign(vLong) * dragStep;
      }
    }

    vLong = THREE.MathUtils.clamp(vLong, this.maxReverseSpeed, effectiveMaxSpeed);

    // Damp lateral slip via hull keel resistance in water
    vLat = THREE.MathUtils.damp(vLat, 0, this.lateralKeelGrip, dt);

    // 4. Speed-dependent Steering (also allows low-speed rudder pivoting to turn away from walls)
    const speedRatio = Math.min(Math.abs(vLong) / this.maxForwardSpeed, 1);
    const throttleAssist = Math.abs(throttle) > 0.05 ? 0.14 : 0;
    const steerEffectiveness = 0.32 + throttleAssist + 0.68 * Math.pow(speedRatio, 0.55);
    const reverseFlip = vLong < -0.25 ? -1 : 1;
    const targetAngVel = steerInput * this.baseTurnRate * steerEffectiveness * reverseFlip;

    this.angularVelocity = THREE.MathUtils.damp(this.angularVelocity, targetAngVel, 10, dt);
    this.heading += this.angularVelocity * dt;

    // Updated forward & right unit vectors after steering
    const forwardX = -Math.sin(this.heading);
    const forwardZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    // Reconstruct world velocity vector (vx, vz)
    this.vx = forwardX * vLong + rightX * vLat;
    this.vz = forwardZ * vLong + rightZ * vLat;
    this.speed = vLong;

    // Check if boat is inside or approaching an active Current Zone
    let currentForceX = 0;
    let currentForceZ = 0;
    this.inCurrentZone = false;

    if (hasActiveCurrents) {
      for (const cz of CURRENT_ZONES) {
        if (
          this.x >= cz.minX - 10 &&
          this.x <= cz.maxX + 10 &&
          this.z >= cz.minZ - 10 &&
          this.z <= cz.maxZ + 10
        ) {
          this.inCurrentZone = true;
        }
        if (this.x >= cz.minX && this.x <= cz.maxX && this.z >= cz.minZ && this.z <= cz.maxZ) {
          currentForceX += cz.forceX;
          currentForceZ += cz.forceZ;
        }
      }
    }

    // 5. Step dynamic floating debris physics (drift & water drag)
    let anyDebrisMoved = false;
    for (const c of colliderGrid.allCircles) {
      if (c.type === 'debris') {
        const cvx = c.vx ?? 0;
        const cvz = c.vz ?? 0;
        const angV = c.angularVel ?? 0;
        if (Math.abs(cvx) > 0.005 || Math.abs(cvz) > 0.005 || Math.abs(angV) > 0.005) {
          c.x += cvx * dt;
          c.z += cvz * dt;
          c.rotationY = (c.rotationY ?? 0) + angV * dt;
          c.vx = THREE.MathUtils.damp(cvx, 0, 1.85, dt);
          c.vz = THREE.MathUtils.damp(cvz, 0, 1.85, dt);
          c.angularVel = THREE.MathUtils.damp(angV, 0, 2.1, dt);
          anyDebrisMoved = true;
        }
      }
    }
    if (anyDebrisMoved) {
      colliderGrid.rebuildCircleIndex();
    }

    // 6. Sub-stepped Translation & 4-Category Collision Resolution
    const subSteps = 2;
    const subDt = dt / subSteps;
    let impactOccurred = false;
    this.inSoftVegetation = false;

    for (let s = 0; s < subSteps; s++) {
      this.x += (this.vx + currentForceX) * subDt;
      this.z += (this.vz + currentForceZ) * subDt;

      // Clamp to World Map Boundaries smoothly with sliding
      const maxCoord = WORLD_HALF_EXTENT - BOAT_RADIUS;
      if (this.x < -maxCoord) {
        this.x = -maxCoord;
        if (this.vx < 0) this.vx = 0;
      } else if (this.x > maxCoord) {
        this.x = maxCoord;
        if (this.vx > 0) this.vx = 0;
      }
      if (this.z < -maxCoord) {
        this.z = -maxCoord;
        if (this.vz < 0) this.vz = 0;
      } else if (this.z > maxCoord) {
        this.z = maxCoord;
        if (this.vz > 0) this.vz = 0;
      }

      const nearby = colliderGrid.queryNearby(this.x, this.z, BOAT_RADIUS + 5.5);

      // =====================================================================
      // CATEGORY A: Solid AABB Structures (Houses, School Shelter, Bridge, Piers)
      // =====================================================================
      for (const box of nearby.aabbs) {
        const closestX = THREE.MathUtils.clamp(this.x, box.minX, box.maxX);
        const closestZ = THREE.MathUtils.clamp(this.z, box.minZ, box.maxZ);
        const dx = this.x - closestX;
        const dz = this.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < BOAT_RADIUS * BOAT_RADIUS) {
          const dist = Math.sqrt(distSq);
          let nx = 0;
          let nz = 1;
          let penetration = BOAT_RADIUS - dist;

          if (dist > 1e-5) {
            nx = dx / dist;
            nz = dz / dist;
          } else {
            const leftPen = Math.abs(this.x - box.minX);
            const rightPen = Math.abs(box.maxX - this.x);
            const topPen = Math.abs(this.z - box.minZ);
            const botPen = Math.abs(box.maxZ - this.z);
            const minPen = Math.min(leftPen, rightPen, topPen, botPen);
            if (minPen === leftPen) {
              nx = -1;
              nz = 0;
            } else if (minPen === rightPen) {
              nx = 1;
              nz = 0;
            } else if (minPen === topPen) {
              nx = 0;
              nz = -1;
            } else {
              nx = 0;
              nz = 1;
            }
            penetration = BOAT_RADIUS + minPen;
          }

          // Resolve overlap with a tiny epsilon buffer so the boat never latches onto walls
          this.x += nx * (penetration + 0.004);
          this.z += nz * (penetration + 0.004);

          const vn = this.vx * nx + this.vz * nz;
          if (vn < 0) {
            const impactSpeed = -vn;

            // Remove inward normal velocity (with subtle 6% rebound) and keep tangential sliding velocity
            const restitution = 0.06;
            this.vx -= (1 + restitution) * vn * nx;
            this.vz -= (1 + restitution) * vn * nz;

            // Light tangential wall friction so the boat slides smoothly along walls/piers
            this.vx *= 0.985;
            this.vz *= 0.985;

            // Angular yaw deflection on glancing hits so the bow guides along the wall tangent
            const fx = -Math.sin(this.heading);
            const fz = -Math.cos(this.heading);
            const dotFN = fx * nx + fz * nz;
            const tangentSteerSign = fz * nx - fx * nz;
            if (Math.abs(dotFN) > 0.08 && Math.abs(dotFN) < 0.94) {
              this.heading += Math.sign(tangentSteerSign) * Math.min(impactSpeed * 0.14, 0.75) * subDt * 14;
            }

            // Proportional Hull Damage only above meaningful impact threshold (2.6 m/s)
            if (impactSpeed > 2.6 && this.collisionCooldown <= 0) {
              const severity = THREE.MathUtils.clamp((impactSpeed - 2.6) / 11.5, 0.08, 1.0);
              const dmg = Math.round(4 + severity * 14);
              this.collisionsCount++;
              this.hullHealth = Math.max(0, this.hullHealth - dmg);
              this.collisionCooldown = 0.85;
              impactOccurred = true;
              this.lastCollisionEvents.push({
                category: 'solid',
                impactSpeed,
                severity,
                damageDealt: dmg,
                targetId: box.id,
              });
            } else if (impactSpeed > 0.9 && this.collisionCooldown <= 0) {
              // Gentle docking bump — audible soft thud, zero damage
              this.lastCollisionEvents.push({
                category: 'solid',
                impactSpeed,
                severity: 0.12,
                damageDealt: 0,
                targetId: box.id,
              });
              this.collisionCooldown = 0.45;
            }
          }
        }
      }

      // =====================================================================
      // CATEGORIES A (Rooted Trees), B (Floating Debris), C (Soft Vegetation), D (Breakable Props)
      // =====================================================================
      for (const c of nearby.circles) {
        const dx = this.x - c.x;
        const dz = this.z - c.z;
        const minDist = BOAT_RADIUS + c.radius;
        const distSq = dx * dx + dz * dz;

        if (distSq >= minDist * minDist) continue;

        // -------------------------------------------------------------------
        // CATEGORY C: Soft Vegetation (Floating Water Hyacinth & Reed Patches)
        // -------------------------------------------------------------------
        if (c.type === 'soft_vegetation') {
          this.inSoftVegetation = true;
          // Apply gentle vegetation drag (~14% speed damping per second) — no stop or damage!
          const vegDamp = Math.max(0.85, 1 - 0.16 * subDt);
          this.vx *= vegDamp;
          this.vz *= vegDamp;

          if (Math.hypot(this.vx, this.vz) > 1.8 && this.softVegSoundCooldown <= 0) {
            this.softVegSoundCooldown = 0.9;
            this.lastCollisionEvents.push({
              category: 'soft_vegetation',
              impactSpeed: Math.hypot(this.vx, this.vz),
              severity: 0.2,
              damageDealt: 0,
              targetId: c.id,
            });
          }
          continue;
        }

        // -------------------------------------------------------------------
        // CATEGORY D: Breakable Lightweight Props (Weathered Bamboo Fences / Fish Traps)
        // -------------------------------------------------------------------
        if (c.type === 'breakable_prop') {
          if (c.intact === false) continue;

          const dist = Math.max(0.001, Math.sqrt(distSq));
          const nx = dx / dist;
          const nz = dz / dist;
          const relVn = -(this.vx * nx + this.vz * nz);
          const totalSpeed = Math.hypot(this.vx, this.vz);
          const breakThreshold = c.breakSpeedThreshold ?? 3.2;

          if (relVn >= breakThreshold) {
            // Break the bamboo barrier once!
            c.intact = false;
            this.vx *= 0.84;
            this.vz *= 0.84;
            this.lastCollisionEvents.push({
              category: 'breakable_prop',
              impactSpeed: Math.max(relVn, totalSpeed),
              severity: 0.65,
              damageDealt: 0,
              targetId: c.id,
              brokeProp: true,
            });
          } else {
            if (c.id.startsWith('tree_')) {
              this.vx *= Math.exp(-1.1 * subDt);
              this.vz *= Math.exp(-1.1 * subDt);
              continue;
            }
            // Very low-speed nudge against intact bamboo fence: gentle deflection, 0 damage
            const penetration = minDist - dist;
            this.x += nx * (penetration + 0.004);
            this.z += nz * (penetration + 0.004);
            const vn = this.vx * nx + this.vz * nz;
            if (vn < 0) {
              this.vx -= 1.05 * vn * nx;
              this.vz -= 1.05 * vn * nz;
            }
          }
          continue;
        }

        // -------------------------------------------------------------------
        // CATEGORY B: Floating Dynamic Debris (Logs, Branch Logs, Crates, Bamboo Rafts)
        // -------------------------------------------------------------------
        if (c.type === 'debris') {
          const dist = Math.max(0.001, Math.sqrt(distSq));
          const nx = dx / dist;
          const nz = dz / dist;
          const penetration = minDist - dist;

          // Push floating debris away (65%) and boat slightly back (35%)
          this.x += nx * penetration * 0.35;
          this.z += nz * penetration * 0.35;
          c.x -= nx * penetration * 0.65;
          c.z -= nz * penetration * 0.65;

          const dvx = this.vx - (c.vx ?? 0);
          const dvz = this.vz - (c.vz ?? 0);
          const relVn = dvx * nx + dvz * nz;

          if (relVn < 0) {
            const impactSpeed = -relVn;
            const debrisMass = c.mass ?? 1.5;
            const boatMass = 4.5;
            const impulse = ((1 + 0.25) * impactSpeed) / (1 / boatMass + 1 / debrisMass);

            // Boat loses only a modest fraction of inward normal speed and slides past
            this.vx += (impulse / boatMass) * nx;
            this.vz += (impulse / boatMass) * nz;

            // Debris receives physical push impulse + rotational torque
            c.vx = (c.vx ?? 0) - (impulse / debrisMass) * nx * 1.35;
            c.vz = (c.vz ?? 0) - (impulse / debrisMass) * nz * 1.35;

            const fx = -Math.sin(this.heading);
            const fz = -Math.cos(this.heading);
            const torqueSign = fx * nz - fz * nx >= 0 ? 1 : -1;
            c.angularVel = (c.angularVel ?? 0) + torqueSign * Math.min(impactSpeed * 0.45, 3.2);

            // Floating debris deals light hull damage only at high impact speed (> 3.8 m/s)
            if (impactSpeed > 3.8 && this.collisionCooldown <= 0) {
              const severity = THREE.MathUtils.clamp((impactSpeed - 3.8) / 11.0, 0.1, 0.85);
              const dmg = Math.round(3 + severity * 7);
              this.collisionsCount++;
              this.hullHealth = Math.max(0, this.hullHealth - dmg);
              this.collisionCooldown = 0.85;
              impactOccurred = true;
              this.lastCollisionEvents.push({
                category: 'floating_debris',
                impactSpeed,
                severity,
                damageDealt: dmg,
                targetId: c.id,
              });
            } else if (impactSpeed > 1.0 && this.collisionCooldown <= 0) {
              this.lastCollisionEvents.push({
                category: 'floating_debris',
                impactSpeed,
                severity: 0.25,
                damageDealt: 0,
                targetId: c.id,
              });
              this.collisionCooldown = 0.4;
            }
          }
          continue;
        }

        // -------------------------------------------------------------------
        // CATEGORY A (Circle): Rooted Large Trees & Pilings
        // -------------------------------------------------------------------
        const dist = Math.max(0.001, Math.sqrt(distSq));
        const nx = dx / dist;
        const nz = dz / dist;
        const penetration = minDist - dist;

        this.x += nx * (penetration + 0.004);
        this.z += nz * (penetration + 0.004);

        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          const impactSpeed = -vn;
          this.vx -= 1.06 * vn * nx;
          this.vz -= 1.06 * vn * nz;
          this.vx *= 0.92;
          this.vz *= 0.92;

          if (impactSpeed > 2.6 && this.collisionCooldown <= 0) {
            const severity = THREE.MathUtils.clamp((impactSpeed - 2.6) / 11.5, 0.08, 1.0);
            const dmg = Math.round(4 + severity * 12);
            this.collisionsCount++;
            this.hullHealth = Math.max(0, this.hullHealth - dmg);
            this.collisionCooldown = 0.85;
            impactOccurred = true;
            this.lastCollisionEvents.push({
              category: 'solid',
              impactSpeed,
              severity,
              damageDealt: dmg,
              targetId: c.id,
            });
          } else if (impactSpeed > 0.9 && this.collisionCooldown <= 0) {
            this.lastCollisionEvents.push({
              category: 'solid',
              impactSpeed,
              severity: 0.15,
              damageDealt: 0,
              targetId: c.id,
            });
            this.collisionCooldown = 0.45;
          }
        }
      }

      // Sync signed longitudinal speed after collision resolution
      const curFx = -Math.sin(this.heading);
      const curFz = -Math.cos(this.heading);
      this.speed = this.vx * curFx + this.vz * curFz;
    }

    // 7. Update Shared Water Wave Bobbing, Wave Slope Pitch, Throttle Pitch, and Turning Roll
    this.waterTime += dt;
    const waveCenter = sampleWaterHeight(this.x, this.z, this.waterTime);
    const bowX = this.x - Math.sin(this.heading) * 1.8;
    const bowZ = this.z - Math.cos(this.heading) * 1.8;
    const sternX = this.x + Math.sin(this.heading) * 1.8;
    const sternZ = this.z + Math.cos(this.heading) * 1.8;
    const waveSlopePitch =
      (sampleWaterHeight(bowX, bowZ, this.waterTime) - sampleWaterHeight(sternX, sternZ, this.waterTime)) *
      0.22;

    this.visualBobY = waveCenter;
    const targetPitch = THREE.MathUtils.clamp(this.speed * 0.0065, -0.04, 0.085) + waveSlopePitch;
    const targetRoll = THREE.MathUtils.clamp(
      -this.angularVelocity * (this.speed / this.maxForwardSpeed) * 0.13,
      -0.16,
      0.16,
    );
    this.visualPitch = THREE.MathUtils.damp(this.visualPitch, targetPitch, 8, dt);
    this.visualRoll = THREE.MathUtils.damp(this.visualRoll, targetRoll, 8, dt);

    this.groundSpeed = Math.hypot(this.x - this.prevX, this.z - this.prevZ) / dt;
    return impactOccurred;
  }

  /**
   * Syncs the Three.js boat Group, propeller, and steering wheel to the current state,
   * using fixed-step render interpolation alpha (0..1) for smooth frame pacing.
   */
  public syncMesh(
    boatGroup: THREE.Group,
    propeller: THREE.Object3D,
    steeringWheel: THREE.Object3D,
    dt: number,
    freezeWater: boolean,
    alpha = 1.0,
  ): void {
    const t = THREE.MathUtils.clamp(alpha, 0, 1);
    const renderX = THREE.MathUtils.lerp(this.prevX, this.x, t);
    const renderZ = THREE.MathUtils.lerp(this.prevZ, this.z, t);
    const renderHeading = THREE.MathUtils.lerp(this.prevHeading, this.heading, t);

    boatGroup.position.set(renderX, freezeWater ? 0 : this.visualBobY, renderZ);
    boatGroup.rotation.order = 'YXZ';
    boatGroup.rotation.y = renderHeading;
    boatGroup.rotation.x = this.visualPitch;
    boatGroup.rotation.z = this.visualRoll;

    propeller.rotation.z += (this.speed * 2.5 + 1.5) * dt;
    steeringWheel.rotation.z = this.angularVelocity * 0.65;
  }

  /**
   * Recovers the boat to a verified collider-free safe water spot near the School Shelter Dock,
   * resetting residual velocity and applying a cooldown.
   */
  public recoverToSafeWater(colliderGrid?: SpatialHashGrid): boolean {
    if (this.recoveryCooldown > 0) return false;

    const candidates = [
      { x: SHELTER_CONFIG.dockX, z: SHELTER_CONFIG.dockZ + 6.5 },
      { x: SHELTER_CONFIG.dockX, z: SHELTER_CONFIG.dockZ + 9.5 },
      { x: 3.5, z: 10.0 },
      { x: 2.5, z: 24.0 },
    ];

    let chosen = candidates[0];
    if (colliderGrid) {
      for (const cand of candidates) {
        const nearby = colliderGrid.queryNearby(cand.x, cand.z, BOAT_RADIUS + 1.0);
        let clear = true;
        for (const box of nearby.aabbs) {
          const cx = THREE.MathUtils.clamp(cand.x, box.minX, box.maxX);
          const cz = THREE.MathUtils.clamp(cand.z, box.minZ, box.maxZ);
          if (Math.hypot(cand.x - cx, cand.z - cz) < BOAT_RADIUS + 0.4) {
            clear = false;
            break;
          }
        }
        if (clear) {
          for (const c of nearby.circles) {
            if (
              c.type !== 'soft_vegetation' &&
              c.intact !== false &&
              Math.hypot(cand.x - c.x, cand.z - c.z) < BOAT_RADIUS + c.radius + 0.4
            ) {
              clear = false;
              break;
            }
          }
        }
        if (clear) {
          chosen = cand;
          break;
        }
      }
    }

    this.x = chosen.x;
    this.z = chosen.z;
    this.heading = 0; // Facing North (-Z) toward School Shelter
    this.prevX = chosen.x;
    this.prevZ = chosen.z;
    this.prevHeading = 0;
    this.vx = 0;
    this.vz = 0;
    this.speed = 0;
    this.angularVelocity = 0;
    if (this.hullHealth <= 0) {
      this.hullHealth = 50;
    }
    this.groundSpeed = 0;
    this.recoveryCooldown = 8.0;
    return true;
  }
}
