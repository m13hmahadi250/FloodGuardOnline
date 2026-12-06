import * as T from 'three';

/** Spatial draw batches for one surveyed grid. Every tile shares the exact
 * source positions, UVs, colours and normals, so borders cannot develop seams.
 * Both index budgets live in one GPU buffer; detail changes only drawRange. */
export interface TerrainTile {
  geometry: T.BufferGeometry;
  fineCount: number;
  coarseCount: number;
}

export function createTerrainTiles(source: T.BufferGeometry, columns: number, rows: number, tileCells = 48): TerrainTile[] {
  const position = source.getAttribute('position'), sourceIndex = source.index;
  if (!sourceIndex || position.count !== (columns + 1) * (rows + 1))
    throw new Error('Terrain tiles require an indexed rectangular survey');
  const size = Math.max(2, Math.floor(tileCells / 2) * 2), tiles: TerrainTile[] = [];
  const point = new T.Vector3();
  for (let r0 = 0; r0 < rows; r0 += size) for (let c0 = 0; c0 < columns; c0 += size) {
    const r1 = Math.min(rows, r0 + size), c1 = Math.min(columns, c0 + size), indices: number[] = [];
    for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
      const start = (r * columns + c) * 6;
      for (let k = 0; k < 6; k++) indices.push(sourceIndex.getX(start + k));
    }
    const fineCount = indices.length;
    for (let r = r0; r < r1; r += 2) for (let c = c0; c < c1; c += 2) {
      const nextRow = Math.min(r + 2, r1), nextCol = Math.min(c + 2, c1);
      const a = r * (columns + 1) + c, b = nextRow * (columns + 1) + c;
      const d = r * (columns + 1) + nextCol, e = nextRow * (columns + 1) + nextCol;
      indices.push(a, b, d, b, e, d);
    }
    const geometry = new T.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
    const Index = position.count > 65535 ? T.Uint32BufferAttribute : T.Uint16BufferAttribute;
    geometry.setIndex(new Index(indices, 1));
    geometry.setDrawRange(0, fineCount);
    const bounds = new T.Box3();
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      point.fromBufferAttribute(position, r * (columns + 1) + c); bounds.expandByPoint(point);
    }
    geometry.boundingBox = bounds;
    geometry.boundingSphere = bounds.getBoundingSphere(new T.Sphere());
    tiles.push({ geometry, fineCount, coarseCount: indices.length - fineCount });
  }
  return tiles;
}

export function setTerrainDetail(tiles: readonly TerrainTile[], low: boolean) {
  for (const tile of tiles) tile.geometry.setDrawRange(low ? tile.fineCount : 0, low ? tile.coarseCount : tile.fineCount);
}
