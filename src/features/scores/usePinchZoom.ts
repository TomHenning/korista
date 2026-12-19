import { useEffect, useRef, type RefObject } from 'react';

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3;
const WHEEL_SPEED = 0.01;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

// A point on the page, as a fraction of its size, and where on screen it should stay.
type Anchor = { fx: number; fy: number; x: number; y: number };

interface PinchZoomOptions {
  zoom: number;
  setZoom: (zoom: number) => void;
  enabled: boolean;
  // Changes when the page has been drawn at a new size
  renderedSize: unknown;
}

/**
 * Pinch (two fingers) or ctrl + wheel to zoom around a point, and mouse drag to move
 * a zoomed page. One-finger panning is left to the browser (see `touch-action`).
 */
export function usePinchZoom(
  viewportRef: RefObject<HTMLElement | null>,
  pageRef: RefObject<HTMLElement | null>,
  { zoom, setZoom, enabled, renderedSize }: PinchZoomOptions
) {
  const zoomRef = useRef(zoom);
  const anchorRef = useRef<Anchor | null>(null);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // Once the page is drawn at the new zoom, drop the pinch preview and scroll the anchor back in place
  useEffect(() => {
    const page = pageRef.current;
    const viewport = viewportRef.current;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!page || !viewport) return;
    page.style.transform = '';
    if (!anchor) return;
    const rect = page.getBoundingClientRect();
    viewport.scrollLeft += rect.left + anchor.fx * rect.width - anchor.x;
    viewport.scrollTop += rect.top + anchor.fy * rect.height - anchor.y;
  }, [renderedSize, pageRef, viewportRef]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const page = pageRef.current;
    if (!enabled || !viewport || !page) return;

    const anchorAt = (x: number, y: number): Anchor => {
      const rect = page.getBoundingClientRect();
      return { fx: (x - rect.left) / rect.width, fy: (y - rect.top) / rect.height, x, y };
    };

    const zoomTo = (next: number, anchor: Anchor) => {
      if (next === zoomRef.current) {
        page.style.transform = '';
        return;
      }
      zoomRef.current = next;
      anchorRef.current = anchor;
      setZoom(next);
    };

    let pinch: { distance: number; anchor: Anchor; scale: number } | null = null;

    const onTouchStart = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      if (e.touches.length !== 2 || !a || !b) return;
      const anchor = anchorAt((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      pinch = { distance: distance(a, b), anchor, scale: 1 };
      page.style.transformOrigin = `${anchor.fx * 100}% ${anchor.fy * 100}%`;
    };

    const onTouchMove = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]];
      if (!pinch || e.touches.length !== 2 || !a || !b) return;
      e.preventDefault();
      const current = zoomRef.current;
      pinch.scale = clampZoom((current * distance(a, b)) / pinch.distance) / current;
      page.style.transform = `scale(${pinch.scale})`;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      zoomTo(clampZoom(zoomRef.current * pinch.scale), pinch.anchor);
      pinch = null;
    };

    const onWheel = (e: WheelEvent) => {
      // Trackpad pinch arrives as ctrl + wheel
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(clampZoom(zoomRef.current * Math.exp(-e.deltaY * WHEEL_SPEED)), anchorAt(e.clientX, e.clientY));
    };

    let drag: { x: number; y: number } | null = null;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button === 0) drag = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag) return;
      viewport.scrollLeft += drag.x - e.clientX;
      viewport.scrollTop += drag.y - e.clientY;
      drag = { x: e.clientX, y: e.clientY };
    };

    const endDrag = () => {
      drag = null;
    };

    viewport.addEventListener('touchstart', onTouchStart);
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', onTouchEnd);
    viewport.addEventListener('touchcancel', onTouchEnd);
    viewport.addEventListener('wheel', onWheel, { passive: false });
    viewport.addEventListener('pointerdown', onPointerDown);
    viewport.addEventListener('pointermove', onPointerMove);
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointerleave', endDrag);
    return () => {
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', onTouchEnd);
      viewport.removeEventListener('touchcancel', onTouchEnd);
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('pointerdown', onPointerDown);
      viewport.removeEventListener('pointermove', onPointerMove);
      viewport.removeEventListener('pointerup', endDrag);
      viewport.removeEventListener('pointerleave', endDrag);
      page.style.transform = '';
    };
  }, [enabled, setZoom, pageRef, viewportRef]);
}

function distance(a: Touch, b: Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}
