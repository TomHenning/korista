import { useState, type ReactElement, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, Field, Icon } from '../../components';
import type { Tool } from './AnnotationLayer';
import styles from './AnnotationToolbar.module.css';

export const ANNOTATION_COLORS: string[] = ['#d00', '#00d', '#080', '#000'];

export interface LayerOption {
  key: string;
  label: string;
}

export interface ShownLayerOption {
  key: string;
  label: string;
  visible: boolean;
  // The layer being drawn on is always shown
  drawing: boolean;
}

export type SaveState = 'idle' | 'saving' | 'saved';

const ICONS: Record<Tool | 'edit' | 'undo' | 'layers' | 'done', ReactNode> = {
  select: <Icon><path d="m4 4 7 17 2.5-7.5L21 11Z" /></Icon>,
  edit: <Icon><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></Icon>,
  pen: <Icon><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></Icon>,
  highlighter: <Icon><path d="m9 11-6 6v3h9l3-3" /><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" /></Icon>,
  text: <Icon><path d="M4 7V4h16v3" /><path d="M9 20h6" /><path d="M12 4v16" /></Icon>,
  eraser: <Icon><path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l10-10a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 19" /><path d="M22 21H7" /><path d="m5 11 9 9" /></Icon>,
  undo: <Icon><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></Icon>,
  layers: <Icon><path d="m12 2 10 5-10 5L2 7Z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" /></Icon>,
  done: <Icon><path d="M20 6 9 17l-5-5" /></Icon>,
};

const TOOLS: { id: Tool; labelKey: string }[] = [
  { id: 'select', labelKey: 'toolSelect' },
  { id: 'pen', labelKey: 'toolPen' },
  { id: 'highlighter', labelKey: 'toolHighlighter' },
  { id: 'text', labelKey: 'toolText' },
  { id: 'eraser', labelKey: 'toolEraser' },
];

/**
 * Note tools as one floating button over the score. Pressing it opens a narrow column of
 * icon buttons at the edge, so the score stays visible while drawing; layers live in a dialog.
 */
export function AnnotationToolbar(props: {
  editMode: boolean;
  onEditMode: (v: boolean) => void;
  tool: Tool | null;
  onTool: (t: Tool) => void;
  color: string;
  onColor: (c: string) => void;
  canUndo: boolean;
  onUndo: () => void;
  layerOptions: LayerOption[];
  layer: string;
  onLayer: (key: string) => void;
  shownLayers: ShownLayerOption[];
  onToggleShown: (key: string, visible: boolean) => void;
  saveState: SaveState;
}): ReactElement {
  const { t } = useTranslation('scores');
  const [colorsOpen, setColorsOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);

  const status = (
    <p role="status" aria-live="polite" className={styles.status}>
      {props.saveState === 'saving' && t('saving')}
      {props.saveState === 'saved' && t('saved')}
    </p>
  );

  if (!props.editMode) {
    return (
      <div className={styles.dock}>
        {status}
        <button
          type="button"
          className={styles.fab}
          aria-label={t('editMode')}
          aria-pressed={false}
          onClick={() => {
            props.onEditMode(true);
            if (!props.tool) props.onTool('pen');
          }}
        >
          {ICONS.edit}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.dock}>
      {status}
      <div role="toolbar" aria-label={t('editMode')} aria-orientation="vertical" className={styles.palette}>
        {TOOLS.map(({ id, labelKey }) => (
          <button
            key={id}
            type="button"
            className={styles.tool}
            aria-label={t(labelKey)}
            title={t(labelKey)}
            aria-pressed={props.tool === id}
            onClick={() => props.onTool(id)}
          >
            {ICONS[id]}
          </button>
        ))}

        <div className={styles.colorWrap}>
          <button
            type="button"
            className={styles.tool}
            aria-label={t('color')}
            title={t('color')}
            aria-expanded={colorsOpen}
            onClick={() => setColorsOpen((o) => !o)}
          >
            <span className={styles.swatch} style={{ background: props.color }} />
          </button>
          {colorsOpen && (
            <div className={styles.colors}>
              {ANNOTATION_COLORS.map((c, index) => (
                <button
                  key={c}
                  type="button"
                  className={styles.tool}
                  aria-label={t('colorLabel', { n: index + 1 })}
                  aria-pressed={props.color === c}
                  onClick={() => {
                    props.onColor(c);
                    setColorsOpen(false);
                  }}
                >
                  <span className={styles.swatch} style={{ background: c }} />
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={styles.tool}
          aria-label={t('undo')}
          title={t('undo')}
          disabled={!props.canUndo}
          onClick={props.onUndo}
        >
          {ICONS.undo}
        </button>
        <button
          type="button"
          className={styles.tool}
          aria-label={t('layers')}
          title={t('layers')}
          onClick={() => setLayersOpen(true)}
        >
          {ICONS.layers}
        </button>
        <button
          type="button"
          className={`${styles.tool} ${styles.done}`}
          aria-label={t('done')}
          title={t('done')}
          onClick={() => {
            setColorsOpen(false);
            props.onEditMode(false);
          }}
        >
          {ICONS.done}
        </button>
      </div>

      <Dialog open={layersOpen} onClose={() => setLayersOpen(false)} title={t('layers')}>
        <div className={styles.layers}>
          <Field as="select" label={t('drawLayer')} value={props.layer} onChange={(e) => props.onLayer(e.target.value)}>
            {props.layerOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </Field>
          <fieldset className={styles.shared}>
            <legend>{t('shownLayers')}</legend>
            {props.shownLayers.map((layer) => (
              <label key={layer.key} className={styles.check}>
                <input
                  type="checkbox"
                  checked={layer.visible || layer.drawing}
                  disabled={layer.drawing}
                  onChange={(e) => props.onToggleShown(layer.key, e.target.checked)}
                />
                {layer.label}
              </label>
            ))}
          </fieldset>
        </div>
      </Dialog>
    </div>
  );
}
