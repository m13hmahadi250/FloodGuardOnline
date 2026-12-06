// World-space survey of the west ferry approach. The chart and ground meshes sample this bend.
export const westBankX = -660;
export const rampCentre = westBankX + 0.4;
export const rampWidth = 6;
export function approachOffset(z: number) {
  if (z <= 32 || z >= 126) return 0;
  return 15 * Math.sin(Math.PI * (z - 32) / 94) ** 2;
}
export function landingSupport(x: number, z: number, halfDeck: number, deckZ: number) {
  if (z >= 21) return false; // the road embankment supplies support here
  if (z >= 19.6 && Math.abs(x - rampCentre) <= rampWidth / 2) return true;
  return Math.abs(x - westBankX) <= 6.9 && Math.abs(z - deckZ) <= halfDeck;
}
