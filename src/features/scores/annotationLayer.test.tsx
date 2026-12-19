import { useState } from 'react';
import type { ReactElement } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnnotationLayer, type AnnotationLayerView, type Tool } from './AnnotationLayer';
import { AnnotationToolbar, type LayerOption, type ShownLayerOption } from './AnnotationToolbar';
import type { AnnotationData } from '../../types/db';

const size = { width: 100, height: 200 };

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 100,
    height: 200,
    right: 100,
    bottom: 200,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function getSvg(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('svg not found');
  return svg;
}

// Stateful wrapper so that drawn shapes are visible to the eraser.
function Harness({
  initial,
  tool,
  onChange,
}: {
  initial: AnnotationData;
  tool: Tool;
  onChange: (d: AnnotationData) => void;
}): ReactElement {
  const [data, setData] = useState<AnnotationData>(initial);
  return (
    <AnnotationLayer
      size={size}
      layers={[{ key: 'mine', data, shared: false }]}
      editableLayerKey="mine"
      tool={tool}
      color="#d00"
      onChange={(next) => {
        setData(next);
        onChange(next);
      }}
    />
  );
}

describe('AnnotationLayer', () => {
  it('drawing a pen stroke calls onChange once with one pen shape', () => {
    const onChange = vi.fn();
    const layers: AnnotationLayerView[] = [{ key: 'mine', data: { shapes: [] }, shared: false }];
    const { container } = render(
      <AnnotationLayer
        size={size}
        layers={layers}
        editableLayerKey="mine"
        tool="pen"
        color="#d00"
        onChange={onChange}
      />
    );
    const svg = getSvg(container);

    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 90, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 90, clientY: 20, pointerId: 1 });

    expect(onChange).toHaveBeenCalledTimes(1);
    const arg = onChange.mock.calls[0][0] as AnnotationData;
    expect(arg.shapes).toHaveLength(1);
    expect(arg.shapes[0].t).toBe('pen');
    expect(arg.shapes[0].c).toBe('#d00');
  });

  it('the text tool opens a focused text box on click and saves the text on Enter', async () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial={{ shapes: [] }} tool="text" onChange={onChange} />);
    const svg = getSvg(container);

    // A press alone must not open the box: the browser moves focus while a press starts
    fireEvent.pointerDown(svg, { clientX: 20, clientY: 40, pointerId: 1 });
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 40, pointerId: 1 });
    fireEvent.click(svg, { clientX: 20, clientY: 40 });

    const box = screen.getByRole('textbox');
    expect(box).toHaveFocus();
    await userEvent.type(box, 'Pust{Enter}');

    expect(onChange).toHaveBeenCalledTimes(1);
    const shape = (onChange.mock.calls[0][0] as AnnotationData).shapes[0];
    expect(shape).toMatchObject({ t: 'text', c: '#d00', x: 0.2, y: 0.4, s: 'Pust' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('shows a text cursor for the text tool and a crosshair for drawing', () => {
    const { container, rerender } = render(<Harness initial={{ shapes: [] }} tool="text" onChange={vi.fn()} />);
    expect(getSvg(container).style.cursor).toBe('text');
    rerender(<Harness initial={{ shapes: [] }} tool="pen" onChange={vi.fn()} />);
    expect(getSvg(container).style.cursor).toBe('crosshair');
  });

  it('the select tool drags an own shape to a new place as one change', () => {
    const onChange = vi.fn();
    const stroke = { t: 'pen' as const, c: '#d00', w: 0.004, p: [[0.1, 0.1], [0.3, 0.1]] as [number, number][] };
    const { container } = render(<Harness initial={{ shapes: [stroke] }} tool="select" onChange={onChange} />);
    const svg = getSvg(container);
    expect(svg.style.cursor).toBe('move');

    // Grab the stroke at (20, 10) px = (0.2, 0.1) and drop it 10 px right, 20 px down
    fireEvent.pointerDown(svg, { clientX: 20, clientY: 10, pointerId: 1 });
    expect(screen.getByTestId('selection')).toBeInTheDocument();
    fireEvent.pointerMove(svg, { clientX: 25, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 30, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 30, pointerId: 1 });

    expect(onChange).toHaveBeenCalledTimes(1);
    const [moved] = (onChange.mock.calls[0][0] as AnnotationData).shapes;
    expect(moved.t).toBe('pen');
    const points = (moved as typeof stroke).p;
    expect(points[0][0]).toBeCloseTo(0.2);
    expect(points[0][1]).toBeCloseTo(0.3);
    expect(points[1][0]).toBeCloseTo(0.4);
    expect(points[1][1]).toBeCloseTo(0.3);
  });

  it('the select tool changes nothing when the press misses every shape or does not move', () => {
    const onChange = vi.fn();
    const stroke = { t: 'pen' as const, c: '#d00', w: 0.004, p: [[0.1, 0.1], [0.3, 0.1]] as [number, number][] };
    const { container } = render(<Harness initial={{ shapes: [stroke] }} tool="select" onChange={onChange} />);
    const svg = getSvg(container);

    fireEvent.pointerDown(svg, { clientX: 80, clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 90, clientY: 160, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 90, clientY: 160, pointerId: 1 });
    expect(screen.queryByTestId('selection')).toBeNull();

    fireEvent.pointerDown(svg, { clientX: 20, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 10, pointerId: 1 });
    expect(screen.getByTestId('selection')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('eraser removes a pen stroke it passes over', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <Harness initial={{ shapes: [] }} tool="pen" onChange={onChange} />
    );
    const svg = getSvg(container);

    // Draw the stroke: normalized start point is (0.1, 0.1)
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 60, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 90, clientY: 20, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 90, clientY: 20, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((onChange.mock.calls[0][0] as AnnotationData).shapes).toHaveLength(1);

    // Switch to the eraser (same component instance keeps the state)
    rerender(<Harness initial={{ shapes: [] }} tool="eraser" onChange={onChange} />);

    // Pointer at (10, 10) is exactly on the first point of the stroke
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1 });

    expect(onChange).toHaveBeenCalledTimes(2);
    const last = onChange.mock.calls[onChange.mock.calls.length - 1][0] as AnnotationData;
    expect(last.shapes).toHaveLength(0);
  });

  it('does not call onChange when no layer is editable', () => {
    const onChange = vi.fn();
    const layers: AnnotationLayerView[] = [
      { key: 'mine', data: { shapes: [] }, shared: false },
      {
        key: 'g1',
        data: { shapes: [{ t: 'pen', c: '#00d', w: 0.004, p: [[0.1, 0.1], [0.5, 0.6]] }] },
        shared: true,
        color: '#00d',
      },
    ];
    const { container } = render(
      <AnnotationLayer
        size={size}
        layers={layers}
        editableLayerKey={null}
        tool="pen"
        color="#d00"
        onChange={onChange}
      />
    );
    const svg = getSvg(container);

    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 60, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 90, clientY: 20, pointerId: 1 });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('shared layer group is rendered with pointer-events none', () => {
    const layers: AnnotationLayerView[] = [
      { key: 'mine', data: { shapes: [] }, shared: false },
      {
        key: 'g1',
        data: { shapes: [{ t: 'pen', c: '#00d', w: 0.004, p: [[0.1, 0.1], [0.5, 0.6]] }] },
        shared: true,
        color: '#00d',
      },
    ];
    const { container } = render(
      <AnnotationLayer
        size={size}
        layers={layers}
        editableLayerKey="mine"
        tool="pen"
        color="#d00"
        onChange={() => {}}
      />
    );

    // Shared groups are the only <g> rendered with opacity 0.5
    const sharedGroup = container.querySelector('g[opacity="0.5"]');
    expect(sharedGroup).not.toBeNull();
    expect(sharedGroup?.getAttribute('pointer-events')).toBe('none');
  });
});

describe('AnnotationToolbar', () => {
  const layerOptions: LayerOption[] = [
    { key: 'private', label: 'Mine notater' },
    { key: 'g1', label: 'Styret' },
  ];
  const shownLayers: ShownLayerOption[] = [
    { key: 'private', label: 'Mine notater', visible: true, drawing: true },
    { key: 'g1', label: 'Styret', visible: true, drawing: false },
  ];

  function renderToolbar(overrides: Partial<Parameters<typeof AnnotationToolbar>[0]> = {}) {
    const handlers = {
      onEditMode: vi.fn(),
      onTool: vi.fn(),
      onColor: vi.fn(),
      onUndo: vi.fn(),
      onLayer: vi.fn(),
      onToggleShown: vi.fn(),
    };
    const utils = render(
      <AnnotationToolbar
        editMode={false}
        tool={null}
        color="#d00"
        canUndo={true}
        layerOptions={layerOptions}
        layer="private"
        shownLayers={shownLayers}
        saveState="idle"
        {...handlers}
        {...overrides}
      />
    );
    return { ...utils, handlers };
  }

  it('the closed toolbar is one button that turns editing on', async () => {
    const { handlers } = renderToolbar();
    expect(screen.queryByRole('button', { name: 'Penn' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Rediger notater' }));
    expect(handlers.onEditMode).toHaveBeenCalledWith(true);
    expect(handlers.onTool).toHaveBeenCalledWith('pen');
  });

  it('toolbar buttons call their handlers', async () => {
    const { handlers } = renderToolbar({ editMode: true, tool: 'pen' });

    await userEvent.click(screen.getByRole('button', { name: 'Markeringspenn' }));
    expect(handlers.onTool).toHaveBeenCalledWith('highlighter');

    await userEvent.click(screen.getByRole('button', { name: 'Farge' }));
    await userEvent.click(screen.getByRole('button', { name: 'Farge 2' }));
    expect(handlers.onColor).toHaveBeenCalledWith('#00d');

    await userEvent.click(screen.getByRole('button', { name: 'Angre' }));
    expect(handlers.onUndo).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Ferdig' }));
    expect(handlers.onEditMode).toHaveBeenCalledWith(false);

    await userEvent.click(screen.getByRole('button', { name: 'Lag' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Tegn i', hidden: true }), 'g1');
    expect(handlers.onLayer).toHaveBeenCalledWith('g1');

    await userEvent.click(screen.getByRole('checkbox', { name: 'Styret', hidden: true }));
    expect(handlers.onToggleShown).toHaveBeenCalledWith('g1', false);

    // The layer being drawn on is always shown
    const drawing = screen.getByRole('checkbox', { name: 'Mine notater', hidden: true });
    expect(drawing).toBeChecked();
    expect(drawing).toBeDisabled();
  });

  it('shows the saving and saved state text', () => {
    const { unmount } = renderToolbar({ saveState: 'saving' });
    expect(screen.getByText('Lagrer…')).toBeTruthy();
    unmount();

    renderToolbar({ saveState: 'saved' });
    expect(screen.getByText('Lagret')).toBeTruthy();
  });

  it('undo button is disabled when canUndo is false', () => {
    renderToolbar({ canUndo: false, editMode: true });
    const undoButton = screen.getByRole('button', { name: 'Angre' }) as HTMLButtonElement;
    expect(undoButton.disabled).toBe(true);
  });
});
