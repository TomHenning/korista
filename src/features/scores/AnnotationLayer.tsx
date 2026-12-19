import { useRef, useState, useEffect, useCallback } from 'react';
import type {
  ReactElement,
  PointerEvent as ReactPointerEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { AnnotationData, PenShape, Shape } from '../../types/db';
import {
  toNormalized,
  simplifyStroke,
  hitTest,
  addShape,
  removeShape,
  boundingBox,
  moveShape,
  replaceShape,
  shapeAt,
} from './shapes';

export type Tool = 'select' | 'pen' | 'highlighter' | 'text' | 'eraser';

export interface AnnotationLayerView {
  key: string;
  data: AnnotationData;
  shared: boolean;
  color?: string;
}

export interface AnnotationLayerProps {
  size: { width: number; height: number };
  layers: AnnotationLayerView[];
  editableLayerKey: string | null;
  tool: Tool | null;
  color: string;
  onChange: (data: AnnotationData) => void;
}

type Point = { x: number; y: number };
type PreviewRect = { x: number; y: number; wd: number; h: number };
type Drag = { index: number; from: Point; to: Point };

const ERASER_TOLERANCE = 0.008;
const CURSORS: Record<Tool, string> = {
  select: 'move',
  pen: 'crosshair',
  highlighter: 'crosshair',
  text: 'text',
  eraser: 'crosshair',
};
const PEN_WIDTH = 0.004;
const TEXT_SIZE = 0.03;

function renderShape(shape: Shape, index: number, overrideColor?: string): ReactElement {
  const strokeColor = overrideColor ?? shape.c;
  if (shape.t === 'pen') {
    const points = shape.p.map(([x, y]) => `${x},${y}`).join(' ');
    return (
      <polyline
        key={`pen-${index}`}
        points={points}
        fill="none"
        stroke={strokeColor}
        strokeWidth={shape.w}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    );
  }
  if (shape.t === 'hl') {
    return (
      <rect
        key={`hl-${index}`}
        x={shape.x}
        y={shape.y}
        width={shape.wd}
        height={shape.h}
        fill={strokeColor}
        opacity={0.35}
      />
    );
  }
  return (
    <text
      key={`text-${index}`}
      x={shape.x}
      y={shape.y}
      fontSize={TEXT_SIZE}
      fill={strokeColor}
    >
      {shape.s}
    </text>
  );
}

function SelectionFrame({ shape }: { shape: Shape }): ReactElement {
  const box = boundingBox(shape);
  const pad = ERASER_TOLERANCE;
  return (
    <rect
      data-testid="selection"
      x={box.x - pad}
      y={box.y - pad}
      width={box.width + 2 * pad}
      height={box.height + 2 * pad}
      fill="none"
      // The score is white paper in both themes (inverted colours turn the frame white with it)
      stroke="#000"
      strokeWidth={1.5}
      strokeDasharray="4 3"
      vectorEffect="non-scaling-stroke"
      pointerEvents="none"
    />
  );
}

export function AnnotationLayer(props: AnnotationLayerProps): ReactElement {
  const { size, layers, editableLayerKey, tool, color, onChange } = props;
  const { t } = useTranslation('scores');

  const svgRef = useRef<SVGSVGElement>(null);

  const [previewStroke, setPreviewStroke] = useState<[number, number][] | null>(null);
  const [previewRect, setPreviewRect] = useState<PreviewRect | null>(null);
  const [pendingTextPoint, setPendingTextPoint] = useState<Point | null>(null);
  const [textInputValue, setTextInputValue] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  const editableLayer = layers.find((l) => l.key === editableLayerKey);
  const editableData = editableLayer?.data;
  const editableDataRef = useRef<AnnotationData>(editableData ?? { shapes: [] });

  useEffect(() => {
    if (editableData) {
      editableDataRef.current = editableData;
    }
  }, [editableData]);

  const getNormalizedPoint = useCallback((clientX: number, clientY: number): Point => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return toNormalized(
      { x: clientX - rect.left, y: clientY - rect.top },
      { width: rect.width, height: rect.height }
    );
  }, []);

  // Removes every own shape the point touches; reports only if something changed.
  const eraseAt = useCallback(
    (point: Point): void => {
      const current = editableDataRef.current;
      let next = current;
      for (let i = current.shapes.length - 1; i >= 0; i--) {
        const shape = current.shapes[i];
        if (shape && hitTest(shape, point, ERASER_TOLERANCE)) {
          next = removeShape(next, i);
        }
      }
      if (next.shapes.length !== current.shapes.length) {
        editableDataRef.current = next;
        onChange(next);
      }
    },
    [onChange]
  );

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      if (!editableLayerKey || !tool) return;
      const svg = svgRef.current;
      if (!svg) return;
      svg.setPointerCapture?.(e.pointerId);

      const point = getNormalizedPoint(e.clientX, e.clientY);

      if (tool === 'pen') {
        setPreviewStroke([[point.x, point.y]]);
      } else if (tool === 'highlighter') {
        setPreviewRect({ x: point.x, y: point.y, wd: 0, h: 0 });
      } else if (tool === 'eraser') {
        eraseAt(point);
      } else if (tool === 'select') {
        const index = shapeAt(editableDataRef.current, point, ERASER_TOLERANCE);
        setSelected(index >= 0 ? index : null);
        setDrag(index >= 0 ? { index, from: point, to: point } : null);
      }
    },
    [editableLayerKey, tool, getNormalizedPoint, eraseAt]
  );

  // The text box opens on click, not on pointerdown: the browser moves focus when a press
  // starts, which would take it straight away from the new box and close it again.
  const handleClick = useCallback(
    (e: ReactMouseEvent<SVGSVGElement>) => {
      if (!editableLayerKey || tool !== 'text') return;
      setPendingTextPoint(getNormalizedPoint(e.clientX, e.clientY));
      setTextInputValue('');
    },
    [editableLayerKey, tool, getNormalizedPoint]
  );

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      if (!editableLayerKey || !tool) return;
      const point = getNormalizedPoint(e.clientX, e.clientY);

      if (tool === 'pen' && previewStroke) {
        setPreviewStroke([...previewStroke, [point.x, point.y]]);
      } else if (tool === 'highlighter' && previewRect) {
        setPreviewRect({
          x: Math.min(previewRect.x, point.x),
          y: Math.min(previewRect.y, point.y),
          wd: Math.abs(point.x - previewRect.x),
          h: Math.abs(point.y - previewRect.y),
        });
      } else if (tool === 'eraser') {
        eraseAt(point);
      } else if (tool === 'select' && drag) {
        setDrag({ ...drag, to: point });
      }
    },
    [editableLayerKey, tool, previewStroke, previewRect, drag, getNormalizedPoint, eraseAt]
  );

  const handlePointerUp = useCallback(
    (e: ReactPointerEvent<SVGSVGElement>) => {
      if (!editableLayerKey || !tool) return;
      svgRef.current?.releasePointerCapture?.(e.pointerId);

      if (tool === 'pen' && previewStroke && previewStroke.length >= 2) {
        const penShape: PenShape = {
          t: 'pen',
          c: color,
          w: PEN_WIDTH,
          p: simplifyStroke(previewStroke),
        };
        const next = addShape(editableDataRef.current, penShape);
        editableDataRef.current = next;
        onChange(next);
      } else if (
        tool === 'highlighter' &&
        previewRect &&
        (previewRect.wd > 0 || previewRect.h > 0)
      ) {
        const hlShape: Shape = {
          t: 'hl',
          c: color,
          x: previewRect.x,
          y: previewRect.y,
          wd: previewRect.wd,
          h: previewRect.h,
        };
        const next = addShape(editableDataRef.current, hlShape);
        editableDataRef.current = next;
        onChange(next);
      } else if (tool === 'select' && drag) {
        const shape = editableDataRef.current.shapes[drag.index];
        const dx = drag.to.x - drag.from.x;
        const dy = drag.to.y - drag.from.y;
        if (shape && (dx !== 0 || dy !== 0)) {
          const next = replaceShape(editableDataRef.current, drag.index, moveShape(shape, dx, dy));
          editableDataRef.current = next;
          onChange(next);
        }
      }

      setPreviewStroke(null);
      setPreviewRect(null);
      setDrag(null);
    },
    [editableLayerKey, tool, previewStroke, previewRect, drag, color, onChange]
  );

  const closeTextInput = useCallback(() => {
    setPendingTextPoint(null);
    setTextInputValue('');
  }, []);

  const handleTextKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const value = textInputValue.trim();
        if (value && pendingTextPoint) {
          const textShape: Shape = {
            t: 'text',
            c: color,
            x: pendingTextPoint.x,
            y: pendingTextPoint.y,
            s: value,
          };
          const next = addShape(editableDataRef.current, textShape);
          editableDataRef.current = next;
          onChange(next);
        }
        closeTextInput();
      } else if (e.key === 'Escape') {
        closeTextInput();
      }
    },
    [textInputValue, pendingTextPoint, color, onChange, closeTextInput]
  );

  const viewBoxHeight = size.height / size.width;
  // Saved text uses fontSize TEXT_SIZE in viewBox units, i.e. TEXT_SIZE * width pixels.
  const textPx = Math.max(12, TEXT_SIZE * size.width);

  return (
    <div style={{ position: 'relative', width: size.width, height: size.height }}>
      <svg
        ref={svgRef}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size.width,
          height: size.height,
          // While a tool is active, a finger draws instead of scrolling the page.
          touchAction: editableLayerKey && tool ? 'none' : undefined,
          cursor: editableLayerKey && tool ? CURSORS[tool] : undefined,
          // Dragging over a text note would otherwise select its letters instead of moving it
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        viewBox={`0 0 1 ${viewBoxHeight}`}
        preserveAspectRatio="none"
        pointerEvents={editableLayerKey && tool ? 'auto' : 'none'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onClick={handleClick}
      >
        {layers.map((layer) => {
          const isEditable = layer.key === editableLayerKey;
          const shapes = layer.data.shapes;

          if (layer.shared) {
            return (
              <g key={layer.key} pointerEvents="none" opacity={0.5}>
                {shapes.map((shape, index) => renderShape(shape, index, layer.color))}
              </g>
            );
          }

          // The shape being dragged is drawn where it would land; the selected one gets a frame
          const placed = (shape: Shape, index: number) =>
            isEditable && drag?.index === index
              ? moveShape(shape, drag.to.x - drag.from.x, drag.to.y - drag.from.y)
              : shape;
          const selectedShape =
            isEditable && tool === 'select' && selected !== null ? shapes[selected] : undefined;
          return (
            <g key={layer.key}>
              {shapes.map((shape, index) => renderShape(placed(shape, index), index))}
              {selectedShape && selected !== null && (
                <SelectionFrame shape={placed(selectedShape, selected)} />
              )}
              {isEditable && previewStroke && previewStroke.length > 1 && (
                <polyline
                  key="preview-pen"
                  points={previewStroke.map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke={color}
                  strokeWidth={PEN_WIDTH}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.7}
                />
              )}
              {isEditable && previewRect && (
                <rect
                  key="preview-hl"
                  x={previewRect.x}
                  y={previewRect.y}
                  width={previewRect.wd}
                  height={previewRect.h}
                  fill={color}
                  opacity={0.2}
                />
              )}
            </g>
          );
        })}
      </svg>

      {pendingTextPoint && (
        <input
          type="text"
          value={textInputValue}
          onChange={(e) => setTextInputValue(e.target.value)}
          onKeyDown={handleTextKeyDown}
          onBlur={closeTextInput}
          autoFocus
          aria-label={t('textPlaceholder')}
          placeholder={t('textPlaceholder')}
          style={{
            position: 'absolute',
            // Both axes are normalised by the page width (see shapes.ts), and the text's y is
            // its baseline: lift the box so typed text sits where the saved text will be.
            left: pendingTextPoint.x * size.width,
            top: pendingTextPoint.y * size.width - textPx,
            fontSize: `${textPx}px`,
            lineHeight: 1,
            minWidth: '80px',
            padding: '2px 4px',
            border: '1px solid currentColor',
            borderRadius: '2px',
            background: 'rgba(255,255,255,0.9)',
            outline: 'none',
            zIndex: 10,
            pointerEvents: 'auto',
          }}
        />
      )}
    </div>
  );
}
