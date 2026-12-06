/**
 * Computes a camera pose from the boat and the selected view. Smoothing reduces sudden changes as the boat turns.
 * Referenced by: sceneManager.ts.
 */
import * as THREE from 'three';
import { CameraMode } from '../types/game';
import { SpatialHashGrid, segmentIntersectsAABB } from '../world/mapData';
import { BoatController } from './boatController';

/**
 * Manages Perspective (Reference-matched Low Chase & Elevated Overview) and Orthographic cameras
 * with frame-rate-independent damping, velocity look-ahead, and building obstruction avoidance.
 */
export class CameraController {
  public perspectiveCamera: THREE.PerspectiveCamera;
  public orthoCamera: THREE.OrthographicCamera;
  public mode: CameraMode = 'chase';

  private currentPos = new THREE.Vector3(2.5, 5.2, 34);
  private currentLookAt = new THREE.Vector3(1.5, 1.8, 8);
  private desiredPos = new THREE.Vector3();
  private desiredLookAt = new THREE.Vector3();
  private frustumHalfSize = 48;

  constructor(aspect: number) {
    // 44-degree FOV matches the natural telephoto compression in the reference image
    this.perspectiveCamera = new THREE.PerspectiveCamera(44, aspect, 0.5, 480);
    this.orthoCamera = new THREE.OrthographicCamera(
      -this.frustumHalfSize * aspect,
      this.frustumHalfSize * aspect,
      this.frustumHalfSize,
      -this.frustumHalfSize,
      0.5,
      480,
    );
    this.perspectiveCamera.layers.enable(1);
    this.orthoCamera.layers.enable(1);
  }

  public getActiveCamera(): THREE.Camera {
    return this.mode === 'orthographic' ? this.orthoCamera : this.perspectiveCamera;
  }

  public cycleMode(): CameraMode {
    if (this.mode === 'chase') this.mode = 'elevated';
    else if (this.mode === 'elevated') this.mode = 'orthographic';
    else this.mode = 'chase';
    return this.mode;
  }

  public resize(width: number, height: number): void {
    const aspect = Math.max(0.5, width / Math.max(1, height));
    this.perspectiveCamera.aspect = aspect;
    this.perspectiveCamera.updateProjectionMatrix();

    this.orthoCamera.left = -this.frustumHalfSize * aspect;
    this.orthoCamera.right = this.frustumHalfSize * aspect;
    this.orthoCamera.top = this.frustumHalfSize;
    this.orthoCamera.bottom = -this.frustumHalfSize;
    this.orthoCamera.updateProjectionMatrix();
  }

  public snapToBoat(boat: BoatController): void {
    const sinH = Math.sin(boat.heading);
    const cosH = Math.cos(boat.heading);
    const rightX = cosH;
    const rightZ = -sinH;
    this.currentPos.set(boat.x + sinH * 9.8 - rightX * 0.75, 3.75, boat.z + cosH * 9.8 - rightZ * 0.75);
    this.currentLookAt.set(boat.x - sinH * 10.5, 1.15, boat.z - cosH * 10.5);
    this.perspectiveCamera.position.copy(this.currentPos);
    this.perspectiveCamera.lookAt(this.currentLookAt);
  }

  /**
   * Updates camera transform smoothly using exponential damping.
   */
  public update(
    dt: number,
    boat: BoatController,
    colliderGrid: SpatialHashGrid,
    reducedMotion: boolean,
    isMenuOrbit: boolean,
    elapsedTime: number,
  ): void {
    if (isMenuOrbit) {
      // Gentle cinematic sway around the reference composition frame on the Title Screen!
      const swayX = Math.sin(elapsedTime * 0.35) * 1.4;
      const swayZ = Math.cos(elapsedTime * 0.25) * 0.9;
      this.currentPos.set(2.2 + swayX, 4.7, 33.2 + swayZ);
      this.currentLookAt.set(-1.5 + swayX * 0.3, 2.1, -6.0);
      this.perspectiveCamera.position.copy(this.currentPos);
      this.perspectiveCamera.lookAt(this.currentLookAt);
      return;
    }

    const sinH = Math.sin(boat.heading);
    const cosH = Math.cos(boat.heading);
    const forwardX = -sinH;
    const forwardZ = -cosH;
    const rightX = cosH;
    const rightZ = -sinH;

    const lookAheadDist = reducedMotion ? 8.5 : 10.0 + Math.max(0, boat.speed) * 0.32;

    this.desiredLookAt.set(boat.x + forwardX * lookAheadDist, 1.15, boat.z + forwardZ * lookAheadDist);

    if (this.mode === 'chase') {
      // Closer, lower third-person chase camera matching the attached reference image!
      const followDist = 9.8;
      const followHeight = 3.75;
      const shoulderOffset = -0.65; // Slight port-side offset matching reference angle

      this.desiredPos.set(
        boat.x - forwardX * followDist + rightX * shoulderOffset,
        followHeight,
        boat.z - forwardZ * followDist + rightZ * shoulderOffset,
      );

      // Obstruction check: if a building AABB intersects the sightline between boat and camera,
      // pull the camera closer and slightly higher so it never clips into a roof.
      const nearby = colliderGrid.queryNearby(
        (boat.x + this.desiredPos.x) * 0.5,
        (boat.z + this.desiredPos.z) * 0.5,
        12,
      );
      for (const box of nearby.aabbs) {
        if (box.type === 'house' || box.type === 'shelter') {
          if (segmentIntersectsAABB(boat.x, boat.z, this.desiredPos.x, this.desiredPos.z, box)) {
            this.desiredPos.set(boat.x - forwardX * 5.8, 7.8, boat.z - forwardZ * 5.8);
            break;
          }
        }
      }
    } else if (this.mode === 'elevated') {
      const followDist = 22.0;
      const followHeight = 18.5;
      this.desiredPos.set(boat.x - forwardX * followDist, followHeight, boat.z - forwardZ * followDist);
    } else {
      this.desiredPos.set(boat.x + 28, 42, boat.z + 28);
      this.desiredLookAt.set(boat.x, 0, boat.z);
    }

    const posLambda = reducedMotion ? 12 : 7.5;
    const lookLambda = reducedMotion ? 14 : 10.0;

    this.currentPos.x = THREE.MathUtils.damp(this.currentPos.x, this.desiredPos.x, posLambda, dt);
    this.currentPos.y = THREE.MathUtils.damp(this.currentPos.y, this.desiredPos.y, posLambda, dt);
    this.currentPos.z = THREE.MathUtils.damp(this.currentPos.z, this.desiredPos.z, posLambda, dt);

    this.currentLookAt.x = THREE.MathUtils.damp(this.currentLookAt.x, this.desiredLookAt.x, lookLambda, dt);
    this.currentLookAt.y = THREE.MathUtils.damp(this.currentLookAt.y, this.desiredLookAt.y, lookLambda, dt);
    this.currentLookAt.z = THREE.MathUtils.damp(this.currentLookAt.z, this.desiredLookAt.z, lookLambda, dt);

    const targetFov =
      this.mode === 'elevated' ? 46 : reducedMotion ? 44 : 44 + Math.max(0, boat.speed) * 0.18;
    this.perspectiveCamera.fov = THREE.MathUtils.damp(this.perspectiveCamera.fov, targetFov, 5, dt);
    this.perspectiveCamera.updateProjectionMatrix();

    this.perspectiveCamera.position.copy(this.currentPos);
    this.perspectiveCamera.lookAt(this.currentLookAt);

    this.orthoCamera.position.copy(this.currentPos);
    this.orthoCamera.lookAt(this.currentLookAt);
  }
}
