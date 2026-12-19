import { useEffect, useRef, useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { usePinchZoom, clampZoom, MAX_ZOOM, MIN_ZOOM } from './usePinchZoom';

// The page is 400 x 600 px, drawn at the top left of the screen
const PAGE_RECT = { left: 0, top: 0, width: 400, height: 600, right: 400, bottom: 600, x: 0, y: 0 };

let renderedSize = 0;

function Viewer({ enabled = true, onZoom }: { enabled?: boolean; onZoom: (zoom: number) => void }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    if (zoom !== 1) onZoom(zoom);
  }, [zoom, onZoom]);
  usePinchZoom(viewportRef, pageRef, { zoom, setZoom, enabled, renderedSize });
  return (
    <div ref={viewportRef} data-testid="viewport">
      <div
        ref={(el) => {
          pageRef.current = el;
          if (el) el.getBoundingClientRect = () => ({ ...PAGE_RECT, toJSON: () => PAGE_RECT });
        }}
        data-testid="page"
      />
      <output>{zoom}</output>
    </div>
  );
}

const touches = (...points: [number, number][]) => points.map(([clientX, clientY]) => ({ clientX, clientY }));

function pinch(viewport: HTMLElement, from: number, to: number) {
  fireEvent.touchStart(viewport, { touches: touches([200 - from / 2, 300], [200 + from / 2, 300]) });
  fireEvent.touchMove(viewport, { touches: touches([200 - to / 2, 300], [200 + to / 2, 300]) });
}

describe('clampZoom', () => {
  it('keeps zoom between the limits', () => {
    expect(clampZoom(10)).toBe(MAX_ZOOM);
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(1.5)).toBe(1.5);
  });
});

describe('usePinchZoom', () => {
  it('previews a pinch with a CSS scale around the fingers, then sets the zoom', () => {
    const onZoom = vi.fn();
    render(<Viewer onZoom={onZoom} />);
    const viewport = screen.getByTestId('viewport');
    const page = screen.getByTestId('page');

    pinch(viewport, 100, 200);
    expect(page.style.transform).toBe('scale(2)');
    expect(page.style.transformOrigin).toBe('50% 50%');
    expect(onZoom).not.toHaveBeenCalled();

    fireEvent.touchEnd(viewport, { touches: touches([150, 300]) });
    expect(onZoom).toHaveBeenCalledWith(2);
    expect(screen.getByRole('status')).toHaveTextContent('2');
  });

  it('keeps the preview until the page is drawn at the new size', () => {
    const { rerender } = render(<Viewer onZoom={vi.fn()} />);
    const viewport = screen.getByTestId('viewport');
    const page = screen.getByTestId('page');

    pinch(viewport, 100, 200);
    fireEvent.touchEnd(viewport, { touches: [] });
    expect(page.style.transform).toBe('scale(2)');

    renderedSize += 1;
    rerender(<Viewer onZoom={vi.fn()} />);
    expect(page.style.transform).toBe('');
  });

  it('does not zoom past the limits', () => {
    const onZoom = vi.fn();
    render(<Viewer onZoom={onZoom} />);
    const viewport = screen.getByTestId('viewport');

    pinch(viewport, 100, 1000);
    fireEvent.touchEnd(viewport, { touches: [] });
    expect(onZoom).toHaveBeenLastCalledWith(MAX_ZOOM);
  });

  it('zooms with ctrl + wheel (trackpad pinch) but scrolls normally without ctrl', () => {
    const onZoom = vi.fn();
    render(<Viewer onZoom={onZoom} />);
    const viewport = screen.getByTestId('viewport');

    fireEvent.wheel(viewport, { deltaY: 100, clientX: 200, clientY: 300 });
    expect(onZoom).not.toHaveBeenCalled();

    fireEvent.wheel(viewport, { deltaY: -50, ctrlKey: true, clientX: 200, clientY: 300 });
    expect(onZoom).toHaveBeenCalledWith(Math.exp(0.5));
  });

  it('moves the page when dragged with the mouse', () => {
    render(<Viewer onZoom={vi.fn()} />);
    const viewport = screen.getByTestId('viewport');

    fireEvent.pointerDown(viewport, { pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(viewport, { pointerType: 'mouse', clientX: 60, clientY: 70 });
    expect(viewport.scrollLeft).toBe(40);
    expect(viewport.scrollTop).toBe(30);

    fireEvent.pointerUp(viewport, { pointerType: 'mouse' });
    fireEvent.pointerMove(viewport, { pointerType: 'mouse', clientX: 0, clientY: 0 });
    expect(viewport.scrollLeft).toBe(40);
  });

  it('ignores all gestures while disabled (for example while drawing)', () => {
    const onZoom = vi.fn();
    render(<Viewer enabled={false} onZoom={onZoom} />);
    const viewport = screen.getByTestId('viewport');

    pinch(viewport, 100, 200);
    fireEvent.touchEnd(viewport, { touches: [] });
    fireEvent.wheel(viewport, { deltaY: -50, ctrlKey: true });
    fireEvent.pointerDown(viewport, { pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(viewport, { pointerType: 'mouse', clientX: 60, clientY: 70 });

    expect(onZoom).not.toHaveBeenCalled();
    expect(screen.getByTestId('page').style.transform).toBe('');
    expect(viewport.scrollLeft).toBe(0);
  });
});
