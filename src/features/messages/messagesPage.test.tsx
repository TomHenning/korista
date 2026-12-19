// Tests for linkify and the message item.
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import MessageItem from './MessageItem';
import { linkify } from './linkify';
import type { MessageView } from './api';
import { CHOIR_NAME } from '../../config';

const messageView: MessageView = {
  id: 'msg-1',
  group_id: 'group-1',
  author_id: 'user-1',
  body: 'Test message',
  parent_id: null,
  created_at: '2024-01-15T10:00:00Z',
  edited_at: null,
  as_choir: false,
  author_name: 'Ole Jensen',
  author_voice_part: 'T1',
  author_avatar: null,
  comment_count: 0,
};

describe('linkify', () => {
  it('leaves sentence punctuation out of the link and keeps line breaks', () => {
    const { container } = render(<div>{linkify('Se https://example.org/kor. Takk!\nNeste linje')}</div>);
    expect(container.querySelector('a')).toHaveAttribute('href', 'https://example.org/kor');
    expect(container.textContent).toBe('Se https://example.org/kor. Takk!Neste linje');
    expect(container.querySelectorAll('br')).toHaveLength(1);
  });

  it('creates safe anchors and escapes HTML', () => {
    const result = linkify('se https://example.com <b>x</b>');
    const { container } = render(<div>{result}</div>);

    const anchor = container.querySelector('a');
    expect(anchor).toBeInTheDocument();
    expect(anchor).toHaveAttribute('href', 'https://example.com');
    expect(anchor).toHaveAttribute('target', '_blank');
    expect(anchor?.getAttribute('rel')).toContain('noopener');
    expect(anchor?.getAttribute('rel')).toContain('noreferrer');

    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByText('<b>x</b>', { exact: false })).toBeInTheDocument();
  });
});

describe('MessageItem', () => {
  it('shows Rediger and Slett buttons for own message', () => {
    render(
      <MessageItem
        message={messageView}
        own={true}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    const buttonTexts = screen.getAllByRole('button').map((btn) => btn.textContent);
    expect(buttonTexts).toContain('Rediger');
    expect(buttonTexts).toContain('Slett');
  });

  it('does not show edit or delete buttons for others messages', () => {
    render(
      <MessageItem
        message={messageView}
        own={false}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onOpenComments={vi.fn()}
      />
    );

    const buttonTexts = screen.getAllByRole('button').map((btn) => btn.textContent);
    expect(buttonTexts).not.toContain('Rediger');
    expect(buttonTexts).not.toContain('Slett');
    expect(buttonTexts).toContain('Kommenter');
  });

  it('shows initials, and a grouped message names its author only for screen readers', () => {
    const { rerender } = render(<MessageItem message={messageView} own={false} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('OJ')).toBeInTheDocument();

    rerender(<MessageItem message={messageView} own={false} grouped onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByText('OJ')).not.toBeInTheDocument();
    expect(screen.getByText('Ole Jensen')).toBeInTheDocument();
  });

  it('shows the choir instead of the author for a choir post', () => {
    render(
      <MessageItem
        message={{ ...messageView, as_choir: true }}
        own={false}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />
    );
    expect(screen.getByText(CHOIR_NAME)).toBeInTheDocument();
    expect(screen.queryByText('Ole Jensen')).not.toBeInTheDocument();
    expect(screen.queryByText('T1')).not.toBeInTheDocument();
  });

  it('shows an own choir post as the choir card, not as an own bubble, and keeps edit and delete', () => {
    const { container } = render(
      <MessageItem message={{ ...messageView, as_choir: true }} own={true} onEdit={vi.fn()} onDelete={vi.fn()} />
    );
    const item = container.firstElementChild as HTMLElement;
    expect(item.className).toContain('choirPost');
    expect(item.className).not.toMatch(/\bown\b|_own_/);
    expect(screen.getByRole('button', { name: 'Rediger' })).toBeInTheDocument();
  });
});
