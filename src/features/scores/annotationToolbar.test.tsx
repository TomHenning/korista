import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AnnotationToolbar, ANNOTATION_COLORS } from './AnnotationToolbar';
import type { Tool } from './AnnotationLayer';

const onUndo = vi.fn();

function Harness() {
  const [editMode, setEditMode] = useState(false);
  const [tool, setTool] = useState<Tool | null>(null);
  const [color, setColor] = useState(ANNOTATION_COLORS[0]!);
  return (
    <>
      <AnnotationToolbar
        editMode={editMode}
        onEditMode={setEditMode}
        tool={tool}
        onTool={setTool}
        color={color}
        onColor={setColor}
        canUndo
        onUndo={onUndo}
        layerOptions={[{ key: 'private', label: 'Mine notater' }, { key: 'g1', label: '1. tenor' }]}
        layer="private"
        onLayer={vi.fn()}
        shownLayers={[]}
        onToggleShown={vi.fn()}
        saveState="idle"
      />
      <output data-testid="state">{`${editMode}:${tool}:${color}`}</output>
    </>
  );
}

describe('AnnotationToolbar', () => {
  it('starts as one button and opens the tools with the pen chosen', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rediger notater' }));
    const toolbar = screen.getByRole('toolbar', { name: 'Rediger notater' });
    expect(within(toolbar).getByRole('button', { name: 'Penn' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('state')).toHaveTextContent('true:pen');
  });

  it('switches tools and colours, undoes, and closes with Ferdig', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Rediger notater' }));

    await user.click(screen.getByRole('button', { name: 'Viskelær' }));
    expect(screen.getByRole('button', { name: 'Viskelær' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Penn' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Farge' }));
    await user.click(screen.getByRole('button', { name: 'Farge 2' }));
    expect(screen.getByTestId('state')).toHaveTextContent(`eraser:${ANNOTATION_COLORS[1]}`);
    expect(screen.queryByRole('button', { name: 'Farge 2' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Angre' }));
    expect(onUndo).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Ferdig' }));
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.getByTestId('state')).toHaveTextContent('false:eraser');
  });
});
