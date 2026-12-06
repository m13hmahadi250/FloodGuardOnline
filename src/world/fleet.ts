/**
 * Lists performance characteristics of the selectable rescue boats. The campaign reads draft, acceleration and turn rate from these tables.
 * Referenced by: boatController.ts, relief.ts, sceneManager.ts.
 */
// Shared by the motor pool, convoy simulation and village river missions.
export const BOAT_SPECS = {
  max: [21, 18, 26],
  acc: [4.4, 3.9, 5.2],
  turn: [1, 0.82, 1.18],
  draft: [0.36, 0.52, 0.24],
};
export function selectedBoatIndex(value: string | null): number {
  return value === '1' ? 1 : value === '2' ? 2 : 0;
}
