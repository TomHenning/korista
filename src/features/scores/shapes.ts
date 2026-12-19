import type { AnnotationData, PenShape, Shape, TextShape } from '../../types/db';

type Point = { x: number; y: number };
type Size = { width: number; height: number };
type Box = { x: number; y: number; width: number; height: number };

const SIMPLIFY_DISTANCE = 0.002;

/**
 * Convert an absolute point to normalized coordinates.
 * Both axes are divided by the page WIDTH, so y ranges 0..height/width.
 */
export function toNormalized(point: Point, size: Size): Point {
  return {
    x: point.x / size.width,
    y: point.y / size.width,
  };
}

/**
 * Exact inverse of toNormalized.
 */
export function fromNormalized(point: Point, size: Size): Point {
  return {
    x: point.x * size.width,
    y: point.y * size.width,
  };
}

function distanceBetween(a: [number, number], b: [number, number]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Drop points closer than 0.002 to the previous kept point.
 * The first point and the last point are always kept.
 */
export function simplifyStroke(points: [number, number][]): [number, number][] {
  if (points.length <= 1) {
    return points.slice();
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) {
    return [];
  }

  const result: [number, number][] = [first];
  let kept = first;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i];
    if (p === undefined) continue;
    if (distanceBetween(p, kept) >= SIMPLIFY_DISTANCE) {
      result.push(p);
      kept = p;
    }
  }

  result.push(last);
  return result;
}

/**
 * Approximate normalized box of a text shape. Its point is on the baseline, so the box
 * reaches up from there by one text height.
 */
export function textBox(shape: TextShape): Box {
  return {
    x: shape.x,
    y: shape.y - 0.03,
    width: Math.max(0.02, shape.s.length * 0.015), // about half the text height per letter
    height: 0.03,
  };
}

/**
 * Bounding box of any shape.
 */
export function boundingBox(shape: Shape): Box {
  if (shape.t === 'pen') {
    const points = shape.p;
    const first = points[0];
    if (first === undefined) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    let minX = first[0];
    let maxX = first[0];
    let minY = first[1];
    let maxY = first[1];
    for (const [x, y] of points) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  if (shape.t === 'hl') {
    return { x: shape.x, y: shape.y, width: shape.wd, height: shape.h };
  }

  return textBox(shape);
}

function distanceSquaredToSegment(
  px: number,
  py: number,
  a: [number, number],
  b: [number, number]
): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return (px - a[0]) ** 2 + (py - a[1]) ** 2;
  }
  const raw = ((px - a[0]) * dx + (py - a[1]) * dy) / lengthSq;
  const t = Math.max(0, Math.min(1, raw));
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function penHit(shape: PenShape, point: Point, tolerance: number): boolean {
  const points = shape.p;
  const limitSq = tolerance * tolerance;
  const first = points[0];
  if (first === undefined) return false;
  if (points.length === 1) {
    return (point.x - first[0]) ** 2 + (point.y - first[1]) ** 2 <= limitSq;
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === undefined || b === undefined) continue;
    if (distanceSquaredToSegment(point.x, point.y, a, b) <= limitSq) {
      return true;
    }
  }
  return false;
}

/**
 * Hit test for the eraser. Pen: distance to any segment <= tolerance.
 * Highlight and text: inside the box expanded by tolerance.
 */
export function hitTest(shape: Shape, point: Point, tolerance: number): boolean {
  if (shape.t === 'pen') {
    return penHit(shape, point, tolerance);
  }
  const box = boundingBox(shape);
  return (
    point.x >= box.x - tolerance &&
    point.x <= box.x + box.width + tolerance &&
    point.y >= box.y - tolerance &&
    point.y <= box.y + box.height + tolerance
  );
}

/**
 * The shape moved by dx and dy (normalized units). The input is never mutated.
 */
export function moveShape(shape: Shape, dx: number, dy: number): Shape {
  if (shape.t === 'pen') {
    return { ...shape, p: shape.p.map(([x, y]) => [x + dx, y + dy]) };
  }
  return { ...shape, x: shape.x + dx, y: shape.y + dy };
}

/**
 * Index of the topmost shape at the point, or -1. Later shapes are drawn on top.
 */
export function shapeAt(data: AnnotationData, point: Point, tolerance: number): number {
  for (let i = data.shapes.length - 1; i >= 0; i--) {
    const shape = data.shapes[i];
    if (shape && hitTest(shape, point, tolerance)) return i;
  }
  return -1;
}

/**
 * Replace the shape at an array index, returning new data.
 */
export function replaceShape(data: AnnotationData, index: number, shape: Shape): AnnotationData {
  return { shapes: data.shapes.map((s, i) => (i === index ? shape : s)) };
}

/**
 * Empty annotation data.
 */
export function createEmptyData(): AnnotationData {
  return { shapes: [] };
}

/**
 * Append a shape, returning new data. The input is never mutated.
 */
export function addShape(data: AnnotationData, shape: Shape): AnnotationData {
  return { shapes: [...data.shapes, shape] };
}

/**
 * Remove the shape at an array index, returning new data.
 * An out of range index returns a copy with the same shapes.
 */
export function removeShape(data: AnnotationData, index: number): AnnotationData {
  if (index < 0 || index >= data.shapes.length) {
    return { shapes: [...data.shapes] };
  }
  return { shapes: data.shapes.filter((_, i) => i !== index) };
}

/**
 * Immutable undo history of snapshots (state before each change).
 */
export type History = {
  readonly stack: readonly AnnotationData[];
};

export function createHistory(): History {
  return { stack: [] };
}

/**
 * Push a snapshot (the state BEFORE a change). Returns a new history.
 */
export function push(history: History, data: AnnotationData): History {
  return { stack: [...history.stack, data] };
}

/**
 * Pop the last snapshot. Returns the new history and the snapshot,
 * or data null when the stack is empty.
 */
export function undo(history: History): { history: History; data: AnnotationData | null } {
  const last = history.stack[history.stack.length - 1];
  if (last === undefined) {
    return { history, data: null };
  }
  return {
    history: { stack: history.stack.slice(0, -1) },
    data: last,
  };
}
