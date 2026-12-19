import type { ReactNode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { AnnotationData, Group, ScoreAnnotation } from '../../types/db';
import type { AnnotationLayerProps } from './AnnotationLayer';
import type { AnnotationToolbar } from './AnnotationToolbar';
import { usePdf } from './usePdf';
import { listForFile, saveLayer, myGroups } from './annotationsApi';
import ScorePage from './ScorePage';

type ToolbarProps = Parameters<typeof AnnotationToolbar>[0];

const api = vi.hoisted(() => ({
  listForFile: vi.fn(),
  saveLayer: vi.fn(),
  myGroups: vi.fn(),
}));

const h = vi.hoisted(() => ({
  layerProps: null as AnnotationLayerProps | null,
  toolbarProps: null as ToolbarProps | null,
  isEditor: false,
}));

vi.mock('./annotationsApi', () => api);

vi.mock('./usePdf', () => ({ usePdf: vi.fn() }));

vi.mock('../songs/api', () => ({ getSong: vi.fn(async () => null) }));

vi.mock('../../lib/auth', () => ({
  useAuth: () => ({ profile: { id: 'me' }, isEditor: h.isEditor }),
}));

vi.mock('./PdfCanvas', async () => {
  const { useEffect } = await import('react');
  return {
    PdfCanvas: ({
      children,
      onSize,
    }: {
      children?: ReactNode;
      onSize?: (size: { width: number; height: number }) => void;
    }) => {
      useEffect(() => {
        onSize?.({ width: 600, height: 800 });
      }, [onSize]);
      return <div data-testid="pdf-canvas">{children}</div>;
    },
  };
});

vi.mock('./AnnotationLayer', () => ({
  AnnotationLayer: (props: AnnotationLayerProps) => {
    h.layerProps = props;
    return (
      <div data-testid="annotation-layer">
        {props.layers.map((l) => (
          <div key={l.key} data-testid={`layer-${l.key}`} data-shared={String(l.shared)} />
        ))}
      </div>
    );
  },
}));

vi.mock('./AnnotationToolbar', () => ({
  ANNOTATION_COLORS: ['#d00', '#00d', '#080', '#000'],
  AnnotationToolbar: (props: ToolbarProps) => {
    h.toolbarProps = props;
    return <div data-testid="save-state">{props.saveState}</div>;
  },
}));

const GROUP: Group = {
  id: 'group-1',
  slug: 'styret',
  name_nb: 'Styret',
  name_en: 'Board',
  kind: 'custom',
  voice_part: null,
  created_at: '2024-01-01T00:00:00Z',
};

const ALL: Group = { ...GROUP, id: 'group-all', slug: 'alle', name_nb: 'Alle', name_en: 'All', kind: 'all' };

const PEN: AnnotationData = {
  shapes: [{ t: 'pen', c: '#d00', w: 0.004, p: [[0.1, 0.1], [0.2, 0.2]] }],
};

function row(over: Partial<ScoreAnnotation>): ScoreAnnotation {
  return {
    id: 'ann-1',
    created_at: '2024-01-01T00:00:00Z',
    file_id: 'f1',
    page: 1,
    author_id: 'me',
    group_id: null,
    data: { shapes: [] },
    updated_at: '2024-01-01T00:00:00Z',
    ...over,
  };
}

function renderPage(path = '/songs/s1/scores/f1?page=1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/songs/:id/scores/:fileId" element={<ScorePage />} />
      </Routes>
    </MemoryRouter>
  );
}

async function tick(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

describe('ScorePage annotations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    h.layerProps = null;
    h.toolbarProps = null;
    h.isEditor = false;
    vi.mocked(usePdf).mockReturnValue({
      doc: {},
      numPages: 3,
      loading: false,
      error: null,
      retry: vi.fn(),
    } as never);
    api.myGroups.mockResolvedValue([GROUP]);
    api.listForFile.mockResolvedValue([]);
    api.saveLayer.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the drawn private layer 1 second after the last change', async () => {
    renderPage();
    await tick(10);

    act(() => {
      h.layerProps!.onChange(PEN);
    });
    expect(screen.getByTestId('save-state')).toHaveTextContent('saving');
    expect(api.saveLayer).not.toHaveBeenCalled();

    await tick(1000);
    expect(api.saveLayer).toHaveBeenCalledTimes(1);
    expect(api.saveLayer).toHaveBeenCalledWith('f1', 1, null, PEN);
    expect(screen.getByTestId('save-state')).toHaveTextContent('saved');
  });

  it('saves to the selected group layer', async () => {
    renderPage();
    await tick(10);

    act(() => {
      h.toolbarProps!.onLayer('group-1');
    });
    act(() => {
      h.layerProps!.onChange(PEN);
    });
    await tick(1000);

    expect(api.saveLayer).toHaveBeenCalledTimes(1);
    expect(api.saveLayer).toHaveBeenCalledWith('f1', 1, 'group-1', PEN);
  });

  it('saves the pending layer at once when the page changes', async () => {
    renderPage();
    await tick(10);

    act(() => {
      h.layerProps!.onChange(PEN);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Neste side' }));

    expect(api.saveLayer).toHaveBeenCalledTimes(1);
    expect(api.saveLayer).toHaveBeenCalledWith('f1', 1, null, PEN);

    await tick(1000);
    expect(api.saveLayer).toHaveBeenCalledTimes(1);
  });

  it('shows another member shared layer read-only and never saves it', async () => {
    api.listForFile.mockResolvedValue([
      row({
        id: 'ann-2',
        author_id: 'user-2',
        group_id: 'group-1',
        data: { shapes: [{ t: 'hl', c: '#ff0', x: 0.1, y: 0.1, wd: 0.2, h: 0.2 }] },
      }),
    ]);
    renderPage();
    await tick(10);

    const props = h.layerProps!;
    const shared = props.layers.find((l) => l.key === 'other-ann-2');
    expect(shared).toBeDefined();
    expect(shared?.shared).toBe(true);
    expect(screen.getByTestId('layer-other-ann-2')).toHaveAttribute('data-shared', 'true');
    expect(props.editableLayerKey).not.toBe('other-ann-2');
    expect(props.layers.find((l) => l.key === props.editableLayerKey)?.shared).toBe(false);

    await tick(1000);
    expect(api.saveLayer).not.toHaveBeenCalled();
  });

  it('offers the whole-choir layer for drawing to editors only', async () => {
    api.myGroups.mockResolvedValue([ALL, GROUP]);
    renderPage();
    await tick(10);
    expect(h.toolbarProps!.layerOptions.map((o) => o.key)).toEqual(['private', 'group-1']);
    // Members can still choose to show it
    expect(h.toolbarProps!.shownLayers.map((o) => o.key)).toEqual(['private', 'group-all', 'group-1']);
  });

  it('lets an editor draw on the whole-choir layer, but saves privately when viewing as a member', async () => {
    h.isEditor = true;
    api.myGroups.mockResolvedValue([ALL, GROUP]);
    const { rerender } = renderPage();
    await tick(10);
    expect(h.toolbarProps!.layerOptions.map((o) => o.key)).toContain('group-all');

    act(() => {
      h.toolbarProps!.onLayer('group-all');
    });
    expect(h.toolbarProps!.layer).toBe('group-all');

    h.isEditor = false;
    rerender(
      <MemoryRouter initialEntries={['/songs/s1/scores/f1?page=1']}>
        <Routes>
          <Route path="/songs/:id/scores/:fileId" element={<ScorePage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(h.toolbarProps!.layer).toBe('private');
    act(() => {
      h.layerProps!.onChange(PEN);
    });
    await tick(1000);
    expect(api.saveLayer).toHaveBeenCalledWith('f1', 1, null, PEN);
  });

  it('shows several layers at once and hides the ones turned off, but never the drawing layer', async () => {
    api.myGroups.mockResolvedValue([ALL, GROUP]);
    api.listForFile.mockResolvedValue([
      row({ id: 'ann-private', author_id: 'me', group_id: null, data: PEN }),
      row({ id: 'ann-all', author_id: 'editor-1', group_id: 'group-all', data: PEN }),
      row({ id: 'ann-board', author_id: 'user-2', group_id: 'group-1', data: PEN }),
    ]);
    renderPage();
    await tick(10);

    act(() => {
      h.toolbarProps!.onLayer('group-1');
    });
    const keys = () => h.layerProps!.layers.map((l) => l.key);
    expect(keys()).toEqual(['own-ann-private', 'other-ann-all', 'other-ann-board', 'editable']);

    act(() => {
      h.toolbarProps!.onToggleShown('group-all', false);
      h.toolbarProps!.onToggleShown('private', false);
    });
    expect(keys()).toEqual(['other-ann-board', 'editable']);
    expect(h.toolbarProps!.shownLayers.find((l) => l.key === 'group-1')).toMatchObject({ visible: true, drawing: true });

    // Drawing on a hidden layer shows it again
    act(() => {
      h.toolbarProps!.onLayer('private');
    });
    expect(h.layerProps!.layers.find((l) => l.key === 'editable')?.data).toEqual(PEN);
  });
});
