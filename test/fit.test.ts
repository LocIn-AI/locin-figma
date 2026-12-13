import { describe, expect, it } from 'vitest';
import { decideFit, fitText, lineCount, shrinkSteps, type Box } from '../src/shared/fit';

const box = (width: number, height: number, lines: number): Box => ({ width, height, lines });

describe('decideFit', () => {
  it('fixed box: fits when height and line count stay within the original', () => {
    expect(decideFit('NONE', box(200, 40, 2), box(200, 40, 2)).fits).toBe(true);
    expect(decideFit('NONE', box(200, 40, 2), box(200, 20, 1)).fits).toBe(true);
  });

  it('fixed box: taller than the box does not fit', () => {
    const d = decideFit('NONE', box(200, 40, 2), box(200, 60, 3));
    expect(d.fits).toBe(false);
    expect(d.reason).toContain('60px');
  });

  it('fixed box: an extra line does not fit even when the box has room', () => {
    const d = decideFit('NONE', box(200, 100, 1), box(200, 40, 2));
    expect(d).toEqual({ fits: false, reason: '2 lines, the original has 1' });
  });

  it('fixed box: ignores sub-pixel differences', () => {
    expect(decideFit('TRUNCATE', box(200, 40, 2), box(200, 40.4, 2)).fits).toBe(true);
  });

  it('auto height: fits while it wraps to no more lines', () => {
    expect(decideFit('HEIGHT', box(200, 20, 1), box(200, 20, 1)).fits).toBe(true);
    expect(decideFit('HEIGHT', box(200, 20, 1), box(200, 40, 2)).fits).toBe(false);
  });

  it('auto width: allows 5% (at least 2px) more width', () => {
    expect(decideFit('WIDTH_AND_HEIGHT', box(100, 20, 1), box(105, 20, 1)).fits).toBe(true);
    expect(decideFit('WIDTH_AND_HEIGHT', box(100, 20, 1), box(106, 20, 1)).fits).toBe(false);
    expect(decideFit('WIDTH_AND_HEIGHT', box(20, 20, 1), box(22, 20, 1)).fits).toBe(true);
    expect(decideFit('WIDTH_AND_HEIGHT', box(100, 20, 1), box(130, 20, 1), 0.5).fits).toBe(true);
  });
});

describe('lineCount', () => {
  it('rounds height over line height and is at least 1', () => {
    expect(lineCount(48, 24)).toBe(2);
    expect(lineCount(50, 24)).toBe(2);
    expect(lineCount(10, 24)).toBe(1);
    expect(lineCount(10, 0)).toBe(1);
  });
});

describe('shrinkSteps', () => {
  it('steps down by half pixels to at most 10% smaller', () => {
    expect(shrinkSteps(16)).toEqual([15.5, 15, 14.5]);
    expect(shrinkSteps(12)).toEqual([11.5, 11]);
    expect(shrinkSteps(10)).toEqual([9.5, 9]);
  });
  it('starts on the half-pixel grid below an odd size', () => {
    expect(shrinkSteps(15.7)[0]).toBe(15.5);
  });
  it('never goes below the floor', () => {
    for (const size of [8, 13, 17.3, 48, 72]) {
      for (const s of shrinkSteps(size)) {
        expect(s).toBeLessThan(size);
        expect(s).toBeGreaterThanOrEqual(size * 0.9 - 1e-9);
      }
    }
  });
});

describe('fitText', () => {
  // Text whose width scales with font size, in an auto-width box 100px wide at 16px.
  const widthAt = (natural: number) => (size: number) => box((natural * size) / 16, 20, 1);

  it('keeps the size when it fits', async () => {
    const o = await fitText({ mode: 'WIDTH_AND_HEIGHT', original: box(100, 20, 1), fontSize: 16, measure: widthAt(90) });
    expect(o).toMatchObject({ status: 'fit', fontSize: 16, tried: [16] });
  });

  it('shrinks to the largest size that fits', async () => {
    // 112px at 16px; 15px gives 105px, within 5% of 100.
    const o = await fitText({ mode: 'WIDTH_AND_HEIGHT', original: box(100, 20, 1), fontSize: 16, measure: widthAt(112) });
    expect(o).toMatchObject({ status: 'shrunk', fontSize: 15, tried: [16, 15.5, 15] });
  });

  it('fails after 10% and keeps the original size', async () => {
    const o = await fitText({ mode: 'WIDTH_AND_HEIGHT', original: box(100, 20, 1), fontSize: 16, measure: widthAt(140) });
    expect(o.status).toBe('failed');
    expect(o.fontSize).toBe(16);
    expect(o.tried).toEqual([16, 15.5, 15, 14.5]);
    expect(o.reason).toContain('even at 14.5px');
  });

  it('works with async measuring and line-based boxes', async () => {
    const measure = async (size: number) => box(200, size >= 15 ? 40 : 20, size >= 15 ? 2 : 1);
    const o = await fitText({ mode: 'HEIGHT', original: box(200, 20, 1), fontSize: 16, measure });
    expect(o).toMatchObject({ status: 'shrunk', fontSize: 14.5 });
  });
});
