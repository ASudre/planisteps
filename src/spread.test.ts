import { describe, expect, it } from 'vitest';
import { spread } from './spread';

const pin = (x: number, y = 0) => ({ x, y, w: 32, h: 32 });

describe('spread', () => {
  it('leaves what does not overlap', () => {
    expect(spread([pin(0), pin(40)])).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
  });

  it('puts pins of a same place side by side', () => {
    expect(spread([pin(0), pin(0), pin(0)]).map((o) => o.dx)).toEqual([0, 33, -33]);
  });
});
