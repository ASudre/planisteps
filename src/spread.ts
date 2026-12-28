/** Something drawn on the map, centred on a point, in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Beside first, then below and above, then the corners.
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];

const overlap = (a: Box, b: Box) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

/**
 * How far to move each box so that none hides another. The first ones keep their place,
 * the following ones take the closest free one around their own.
 */
export function spread(boxes: Box[]): { dx: number; dy: number }[] {
  const placed: Box[] = [];
  return boxes.map((box) => {
    let spot = box;
    for (let ring = 1; ring <= 6 && placed.some((other) => overlap(spot, other)); ring++) {
      spot =
        DIRECTIONS.map(([x, y]) => ({ ...box, x: box.x + x * ring * (box.w + 1), y: box.y + y * ring * (box.h + 1) }))
          .find((candidate) => !placed.some((other) => overlap(candidate, other))) ?? spot;
    }
    placed.push(spot);
    return { dx: spot.x - box.x, dy: spot.y - box.y };
  });
}
