import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../components';
import { useAuth } from '../../lib/auth';
import { getSong } from '../songs/api';
import { PdfCanvas, type PdfSize } from './PdfCanvas';
import { usePdf } from './usePdf';
import { usePinchZoom, clampZoom } from './usePinchZoom';
import { listForFile, saveLayer, myGroups } from './annotationsApi';
import { AnnotationLayer, type AnnotationLayerView, type Tool } from './AnnotationLayer';
import {
  AnnotationToolbar,
  ANNOTATION_COLORS,
  type LayerOption,
  type SaveState,
  type ShownLayerOption,
} from './AnnotationToolbar';
import type { AnnotationData, Group, ScoreAnnotation } from '../../types/db';
import styles from './ScorePage.module.css';

const ZOOM_STEP = 0.25;
const SWIPE_PX = 50;
const AUTOSAVE_DELAY = 1000;
const EDITABLE_KEY = 'editable';
const SHARED_COLOR = '#888';
const EMPTY_DATA: AnnotationData = { shapes: [] };
const INVERT_KEY = 'score-invert';

type PendingSave = {
  fileId: string;
  page: number;
  groupId: string | null;
  data: AnnotationData;
};

// The score page can also render outside AuthProvider; then the user is unknown and no editor.
function useViewer(): { id: string; isEditor: boolean } {
  try {
    const auth = useAuth();
    return { id: auth.profile?.id ?? '', isEditor: auth.isEditor === true };
  } catch {
    return { id: '', isEditor: false };
  }
}

const PRIVATE_KEY = 'private';

function layerKeyOf(groupId: string | null): string {
  return groupId ?? PRIVATE_KEY;
}

// Storage can be blocked (private mode); the choice then lasts only for this visit
function readInverted(): boolean {
  try {
    return localStorage.getItem(INVERT_KEY) === 'on';
  } catch {
    return false;
  }
}

function storeInverted(on: boolean): void {
  try {
    localStorage.setItem(INVERT_KEY, on ? 'on' : 'off');
  } catch {
    // Not saved; the page still inverts for this visit
  }
}

function TopBar({ songId, title, children }: { songId: string; title: string; children?: ReactNode }) {
  const { t } = useTranslation('scores');
  return (
    <header className={styles.header}>
      <Link to={`/songs/${songId}`} className={styles.backLink} aria-label={t('back')}>
        ‹
      </Link>
      <h1 className={styles.title}>{title}</h1>
      {children ?? <div className={styles.controls} />}
    </header>
  );
}

export default function ScorePage() {
  const { t } = useTranslation('scores');
  const { id: myUserId, isEditor } = useViewer();
  const { id = '', fileId = '' } = useParams<{ id: string; fileId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [songTitle, setSongTitle] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [inverted, setInverted] = useState<boolean>(readInverted);
  const swipeStartX = useRef<number | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  const { doc, numPages, loading, error, retry } = usePdf(fileId);

  const [annotations, setAnnotations] = useState<ScoreAnnotation[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [canvasSize, setCanvasSize] = useState<PdfSize | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<string, AnnotationData>>>({});
  const [history, setHistory] = useState<Partial<Record<string, AnnotationData[]>>>({});
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [layerVisibility, setLayerVisibility] = useState<Partial<Record<string, boolean>>>({});
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [editMode, setEditMode] = useState<boolean>(false);
  const [tool, setTool] = useState<Tool | null>(null);
  const [color, setColor] = useState<string>(ANNOTATION_COLORS[0] ?? '#d00');

  const drawing = editMode && tool !== null;
  usePinchZoom(mainRef, pageRef, {
    zoom,
    setZoom,
    enabled: doc !== null && !drawing,
    renderedSize: canvasSize,
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<PendingSave | null>(null);

  // Song title
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getSong(id)
      .then((data) => {
        if (!cancelled && data) setSongTitle(data.song.title);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Annotations and groups: a failure falls back to empty lists
  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    listForFile(fileId)
      .catch((): ScoreAnnotation[] => [])
      .then((rows) => {
        if (!cancelled) setAnnotations(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  useEffect(() => {
    if (!fileId) return;
    let cancelled = false;
    myGroups()
      .catch((): Group[] => [])
      .then((rows) => {
        if (!cancelled) setGroups(rows);
      });
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  // Page from URL
  const requested = parseInt(searchParams.get('page') ?? '1', 10);
  const page = Number.isNaN(requested)
    ? 1
    : Math.min(Math.max(requested, 1), Math.max(numPages, 1));
  // Only editors draw on the layer for the whole choir (the database enforces the same rule)
  const drawableGroups = groups.filter((g) => g.kind !== 'all' || isEditor);
  const drawGroupId = drawableGroups.some((g) => g.id === selectedGroupId) ? selectedGroupId : null;
  const groupKey = layerKeyOf(drawGroupId);
  const layerKey = `${page}:${groupKey}`;

  // Saves the pending layer now. Used by the timer, page change and unmount.
  const flushSave = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    setSaveState('saving');
    saveLayer(pending.fileId, pending.page, pending.groupId, pending.data)
      .then(() => setSaveState('saved'))
      .catch(() => setSaveState('idle'));
  }, []);

  // Changing page (or file) or unmounting saves the pending layer of the previous page at once
  useEffect(() => {
    return () => {
      flushSave();
    };
  }, [page, fileId, flushSave]);

  const goToPage = (target: number) => {
    if (target < 1 || target > numPages) return;
    setSearchParams({ page: String(target) }, { replace: true });
  };

  // The editable layer: local draft, else the user's saved row for this page and group
  const ownRow = annotations.find(
    (a) => a.page === page && a.author_id === myUserId && a.group_id === drawGroupId
  );
  const editableData: AnnotationData = drafts[layerKey] ?? ownRow?.data ?? EMPTY_DATA;

  // Records a change: updates the draft, keeps undo history and schedules the autosave
  const commit = (data: AnnotationData, previous: AnnotationData | null) => {
    setDrafts((prev) => ({ ...prev, [layerKey]: data }));
    if (previous) {
      setHistory((prev) => ({ ...prev, [layerKey]: [...(prev[layerKey] ?? []), previous] }));
    }
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    pendingRef.current = { fileId, page, groupId: drawGroupId, data };
    setSaveState('saving');
    timerRef.current = setTimeout(flushSave, AUTOSAVE_DELAY);
  };

  const handleAnnotationChange = (data: AnnotationData) => {
    commit(data, editableData);
  };

  const undoStack = history[layerKey] ?? [];
  const canUndo = undoStack.length > 0;

  const handleUndo = () => {
    const previous = undoStack[undoStack.length - 1];
    if (!previous) return;
    setHistory((prev) => ({ ...prev, [layerKey]: undoStack.slice(0, -1) }));
    commit(previous, null);
  };

  const toggleInverted = () => {
    const next = !inverted;
    setInverted(next);
    storeInverted(next);
  };

  // Layers for the current page: every shown layer read-only, the drawing layer on top
  const isShown = (key: string) => key === groupKey || layerVisibility[key] !== false;
  const readOnlyRows = annotations.filter(
    (a) =>
      a.page === page &&
      !(a.author_id === myUserId && a.group_id === drawGroupId) &&
      isShown(layerKeyOf(a.group_id))
  );

  const layers: AnnotationLayerView[] = [
    ...readOnlyRows.map((a) =>
      a.author_id === myUserId
        ? { key: `own-${a.id}`, data: a.data, shared: true }
        : { key: `other-${a.id}`, data: a.data, shared: true, color: SHARED_COLOR }
    ),
    { key: EDITABLE_KEY, data: editableData, shared: false },
  ];

  const allLayers = [
    { key: PRIVATE_KEY, label: t('layerPrivate') },
    ...groups.map((g) => ({ key: g.id, label: g.name_nb })),
  ];
  const layerOptions: LayerOption[] = allLayers.filter(
    (l) => l.key === PRIVATE_KEY || drawableGroups.some((g) => g.id === l.key)
  );
  const shownLayers: ShownLayerOption[] = allLayers.map((l) => ({
    ...l,
    visible: isShown(l.key),
    drawing: l.key === groupKey,
  }));

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') goToPage(page - 1);
      else if (e.key === 'ArrowRight') goToPage(page + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page, numPages, setSearchParams]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    // Drawing, panning a zoomed page and pinching must not turn the page
    if (drawing || zoom > 1 || !e.isPrimary) {
      swipeStartX.current = null;
      return;
    }
    swipeStartX.current = e.clientX;
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    const start = swipeStartX.current;
    swipeStartX.current = null;
    if (start === null) return;
    const dx = e.clientX - start;
    if (dx <= -SWIPE_PX) goToPage(page + 1);
    else if (dx >= SWIPE_PX) goToPage(page - 1);
  };

  if (loading) {
    return (
      <div className={styles.container}>
        <TopBar songId={id} title={songTitle} />
        <main className={styles.main} role="status">
          <span className={styles.loading}>{t('loading')}</span>
        </main>
      </div>
    );
  }

  if (error) {
    return (
      <div className={styles.container}>
        <TopBar songId={id} title={songTitle} />
        <main className={styles.main} role="alert">
          <div className={styles.error}>
            <span>{t('loadError')}</span>
            <button type="button" onClick={retry}>
              {t('retry')}
            </button>
          </div>
        </main>
      </div>
    );
  }

  if (!doc || numPages === 0) {
    return (
      <div className={styles.container}>
        <TopBar songId={id} title={songTitle} />
        <main className={styles.main} role="status">
          <span className={styles.noPages}>{t('noPages')}</span>
        </main>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <TopBar songId={id} title={songTitle}>
        <span className={styles.pageInfo}>{t('pageOf', { page, total: numPages })}</span>
        <div className={styles.controls}>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z - ZOOM_STEP))}
            aria-label={t('zoomOut')}
            className={styles.zoomBtn}
          >
            −
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z + ZOOM_STEP))}
            aria-label={t('zoomIn')}
            className={styles.zoomBtn}
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label={t('fitWidth')}
            className={styles.zoomBtn}
          >
            ↔
          </button>
          <button
            type="button"
            onClick={toggleInverted}
            aria-label={t('invert')}
            aria-pressed={inverted}
            className={styles.zoomBtn}
          >
            <Icon>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor" />
            </Icon>
          </button>
        </div>
      </TopBar>
      <main
        ref={mainRef}
        className={`${styles.main} ${zoom > 1 ? styles.zoomed : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
      >
        <PdfCanvas
          ref={pageRef}
          doc={doc}
          pageNumber={page}
          zoom={zoom}
          onSize={setCanvasSize}
          inverted={inverted}
        >
          {fileId !== '' && canvasSize !== null && (
            <AnnotationLayer
              size={canvasSize}
              layers={layers}
              editableLayerKey={EDITABLE_KEY}
              tool={editMode ? tool : null}
              color={color}
              onChange={handleAnnotationChange}
            />
          )}
        </PdfCanvas>
        <div className={styles.nav}>
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1}
            aria-label={t('previousPage')}
            className={styles.navBtn}
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => goToPage(page + 1)}
            disabled={page >= numPages}
            aria-label={t('nextPage')}
            className={styles.navBtn}
          >
            →
          </button>
        </div>
      </main>
      <AnnotationToolbar
        editMode={editMode}
        onEditMode={setEditMode}
        tool={tool}
        onTool={setTool}
        color={color}
        onColor={setColor}
        canUndo={canUndo}
        onUndo={handleUndo}
        layerOptions={layerOptions}
        layer={groupKey}
        onLayer={(key) => setSelectedGroupId(key === PRIVATE_KEY ? null : key)}
        shownLayers={shownLayers}
        onToggleShown={(key, visible) =>
          setLayerVisibility((prev) => ({ ...prev, [key]: visible }))
        }
        saveState={saveState}
      />
    </div>
  );
}
