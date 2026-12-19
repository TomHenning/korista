import { describe, it, expect } from 'vitest';
import type { Shape, AnnotationData, HighlightShape, PenShape } from '../../types/db';
import {
  toNormalized,
  fromNormalized,
  simplifyStroke,
  textBox,
  boundingBox,
  hitTest,
  addShape,
  removeShape,
  createEmptyData,
  createHistory,
  push,
  undo,
  moveShape,
  shapeAt,
  replaceShape,
} from './shapes';

describe('toNormalized / fromNormalized', () => {
  it('converts using page width for both axes', () => {
    const result = toNormalized({ x: 50, y: 100 }, { width: 200, height: 300 });
    expect(result.x).toBeCloseTo(0.25);
    expect(result.y).toBeCloseTo(0.5);
  });

  it('round trips for several points and page sizes', () => {
    const sizes = [
      { width: 200, height: 300 },
      { width: 595, height: 842 },
      { width: 1024, height: 1400 },
    ];
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 123.5, y: 456.25 },
      { x: 595, y: 842 },
    ];
    for (const size of sizes) {
      for (const p of points) {
        const back = fromNormalized(toNormalized(p, size), size);
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.y).toBeCloseTo(p.y, 9);
      }
    }
  });
});

describe('simplifyStroke', () => {
  it('drops points closer than 0.002 and keeps far points and the last point', () => {
    const input: [number, number][] = [
      [0, 0],
      [0.001, 0],
      [0.0015, 0],
      [0.01, 0],
      [0.011, 0],
    ];
    expect(simplifyStroke(input)).toEqual([
      [0, 0],
      [0.01, 0],
      [0.011, 0],
    ]);
  });

  it('returns an empty array for empty input', () => {
    expect(simplifyStroke([])).toEqual([]);
  });

  it('returns a single point unchanged', () => {
    expect(simplifyStroke([[0.5, 0.5]])).toEqual([[0.5, 0.5]]);
  });

  it('keeps the last point even when it is close to the previous kept point', () => {
    const input: [number, number][] = [
      [0, 0],
      [0.5, 0],
      [0.5005, 0],
    ];
    expect(simplifyStroke(input)).toEqual([
      [0, 0],
      [0.5, 0],
      [0.5005, 0],
    ]);
  });
});

describe('hitTest', () => {
  const pen: Shape = {
    t: 'pen',
    c: '#d00',
    w: 0.004,
    p: [
      [0, 0],
      [0.5, 0],
    ],
  };

  it('hits a pen stroke near a segment', () => {
    expect(hitTest(pen, { x: 0.25, y: 0.001 }, 0.002)).toBe(true);
  });

  it('misses a pen stroke far away', () => {
    expect(hitTest(pen, { x: 0.25, y: 0.1 }, 0.002)).toBe(false);
  });

  it('respects tolerance for a pen stroke', () => {
    expect(hitTest(pen, { x: 0.25, y: 0.005 }, 0.01)).toBe(true);
    expect(hitTest(pen, { x: 0.25, y: 0.005 }, 0.001)).toBe(false);
  });

  it('misses past the end of a pen segment beyond tolerance', () => {
    expect(hitTest(pen, { x: 0.6, y: 0 }, 0.01)).toBe(false);
  });

  it('hits a single-point pen within tolerance', () => {
    const dot: Shape = { t: 'pen', c: '#d00', w: 0.004, p: [[0.3, 0.3]] };
    expect(hitTest(dot, { x: 0.305, y: 0.3 }, 0.01)).toBe(true);
    expect(hitTest(dot, { x: 0.4, y: 0.3 }, 0.01)).toBe(false);
  });

  const highlight: Shape = { t: 'hl', c: '#ff0', x: 0.1, y: 0.1, wd: 0.2, h: 0.05 };

  it('hits a highlight inside the rectangle', () => {
    expect(hitTest(highlight, { x: 0.2, y: 0.12 }, 0)).toBe(true);
  });

  it('misses a highlight outside the rectangle', () => {
    expect(hitTest(highlight, { x: 0.5, y: 0.5 }, 0)).toBe(false);
  });

  it('uses tolerance at the highlight edge', () => {
    expect(hitTest(highlight, { x: 0.095, y: 0.12 }, 0.01)).toBe(true);
    expect(hitTest(highlight, { x: 0.095, y: 0.12 }, 0)).toBe(false);
  });

  const text: Shape = { t: 'text', c: '#00d', x: 0.1, y: 0.1, s: 'Hei' };

  it('hits text inside its box, above the baseline', () => {
    expect(hitTest(text, { x: 0.12, y: 0.08 }, 0)).toBe(true);
    expect(hitTest(text, { x: 0.12, y: 0.12 }, 0)).toBe(false);
  });

  it('misses text outside its box', () => {
    expect(hitTest(text, { x: 0.5, y: 0.5 }, 0)).toBe(false);
  });

  it('uses tolerance at the text edge', () => {
    // text box width is 0.045, so right edge is at 0.145
    expect(hitTest(text, { x: 0.15, y: 0.09 }, 0.01)).toBe(true);
    expect(hitTest(text, { x: 0.15, y: 0.09 }, 0)).toBe(false);
  });
});

describe('boundingBox and textBox', () => {
  it('computes the bounding box of a pen stroke', () => {
    const pen: Shape = {
      t: 'pen',
      c: '#d00',
      w: 0.004,
      p: [
        [0.1, 0.2],
        [0.4, 0.1],
        [0.3, 0.5],
      ],
    };
    const box = boundingBox(pen);
    expect(box.x).toBeCloseTo(0.1);
    expect(box.y).toBeCloseTo(0.1);
    expect(box.width).toBeCloseTo(0.3);
    expect(box.height).toBeCloseTo(0.4);
  });

  it('uses the stored rectangle for a highlight', () => {
    const hl: Shape = { t: 'hl', c: '#ff0', x: 0.1, y: 0.2, wd: 0.2, h: 0.05 };
    expect(boundingBox(hl)).toEqual({ x: 0.1, y: 0.2, width: 0.2, height: 0.05 });
  });

  it('uses the text box for a text shape, reaching up from the baseline', () => {
    const t: Shape = { t: 'text', c: '#00d', x: 0.1, y: 0.1, s: 'Hei' };
    const box = boundingBox(t);
    expect(box.x).toBeCloseTo(0.1);
    expect(box.y).toBeCloseTo(0.07);
    expect(box.width).toBeCloseTo(0.045);
    expect(box.height).toBeCloseTo(0.03);
  });

  it('gives the minimum width for short text', () => {
    const box = textBox({ t: 'text', c: '#00d', x: 0, y: 0, s: 'a' });
    expect(box.width).toBeCloseTo(0.02);
  });
});

describe('moving shapes', () => {
  const pen: Shape = { t: 'pen', c: '#d00', w: 0.004, p: [[0.1, 0.1], [0.2, 0.3]] };
  const hl: Shape = { t: 'hl', c: '#ff0', x: 0.1, y: 0.2, wd: 0.2, h: 0.05 };
  const text: Shape = { t: 'text', c: '#00d', x: 0.5, y: 0.5, s: 'Pust' };

  it('moves every point of a stroke, and the corner of a highlight or text', () => {
    const moved = moveShape(pen, 0.05, -0.05) as PenShape;
    expect(moved.p[0][0]).toBeCloseTo(0.15);
    expect(moved.p[0][1]).toBeCloseTo(0.05);
    expect(moved.p[1][0]).toBeCloseTo(0.25);
    expect(moved.p[1][1]).toBeCloseTo(0.25);
    const movedHl = moveShape(hl, 0.1, 0.1) as HighlightShape;
    expect(movedHl.x).toBeCloseTo(0.2);
    expect(movedHl.y).toBeCloseTo(0.3);
    expect(movedHl).toMatchObject({ wd: 0.2, h: 0.05 });
    expect(moveShape(text, -0.1, 0)).toMatchObject({ x: 0.4, y: 0.5, s: 'Pust' });
    expect(pen.p[0]).toEqual([0.1, 0.1]);
  });

  it('finds the topmost shape at a point', () => {
    const data = { shapes: [hl, { ...hl, c: '#0f0' }, text] };
    expect(shapeAt(data, { x: 0.15, y: 0.22 }, 0.008)).toBe(1);
    expect(shapeAt(data, { x: 0.52, y: 0.49 }, 0.008)).toBe(2);
    expect(shapeAt(data, { x: 0.9, y: 0.9 }, 0.008)).toBe(-1);
  });

  it('replaces one shape and keeps the rest', () => {
    const next = replaceShape({ shapes: [pen, hl] }, 1, text);
    expect(next.shapes).toEqual([pen, text]);
  });
});

describe('addShape and removeShape', () => {
  const a: Shape = { t: 'text', c: '#00d', x: 0.1, y: 0.1, s: 'A' };
  const b: Shape = { t: 'text', c: '#00d', x: 0.2, y: 0.2, s: 'B' };

  it('addShape returns new data with the shape appended and does not mutate', () => {
    const data: AnnotationData = { shapes: [a] };
    const originalArray = data.shapes;
    const result = addShape(data, b);

    expect(data.shapes).toHaveLength(1);
    expect(data.shapes).toBe(originalArray);
    expect(result).not.toBe(data);
    expect(result.shapes).not.toBe(data.shapes);
    expect(result.shapes).toEqual([a, b]);
  });

  it('removeShape returns new data without the index and does not mutate', () => {
    const data: AnnotationData = { shapes: [a, b] };
    const originalArray = data.shapes;
    const result = removeShape(data, 0);

    expect(data.shapes).toHaveLength(2);
    expect(data.shapes).toBe(originalArray);
    expect(data.shapes[0]).toEqual(a);
    expect(result).not.toBe(data);
    expect(result.shapes).toEqual([b]);
  });

  it('removeShape with an out of range index returns a copy with the same shapes', () => {
    const data: AnnotationData = { shapes: [a, b] };
    const negative = removeShape(data, -1);
    const tooBig = removeShape(data, 5);

    expect(negative.shapes).toEqual([a, b]);
    expect(tooBig.shapes).toEqual([a, b]);
    expect(negative.shapes).not.toBe(data.shapes);
    expect(tooBig.shapes).not.toBe(data.shapes);
  });

  it('createEmptyData returns empty shapes', () => {
    expect(createEmptyData()).toEqual({ shapes: [] });
  });
});

describe('undo history', () => {
  const a: Shape = { t: 'text', c: '#00d', x: 0.1, y: 0.1, s: 'A' };

  it('undo returns the last pushed snapshot', () => {
    const d0 = createEmptyData();
    const d1 = addShape(d0, a);
    const h1 = push(createHistory(), d0);
    const h2 = push(h1, d1);

    const first = undo(h2);
    expect(first.data).toBe(d1);
    expect(first.history.stack).toHaveLength(1);

    const second = undo(first.history);
    expect(second.data).toBe(d0);
    expect(second.history.stack).toHaveLength(0);
  });

  it('push is immutable', () => {
    const d0 = createEmptyData();
    const d1 = addShape(d0, a);
    const h0 = createHistory();
    const h1 = push(h0, d0);
    const h2 = push(h1, d1);

    expect(h0.stack).toHaveLength(0);
    expect(h1.stack).toHaveLength(1);
    expect(h2.stack).toHaveLength(2);
    expect(h1).not.toBe(h2);
  });

  it('undo on an empty history returns data null', () => {
    const h = createHistory();
    const result = undo(h);
    expect(result.data).toBeNull();
    expect(result.history.stack).toHaveLength(0);
  });
});
