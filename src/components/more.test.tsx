import '../i18n';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { useState } from 'react';
import { Badge } from './Badge';
import { Tabs } from './Tabs';
import { Dialog } from './Dialog';
import { BottomNav } from './BottomNav';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  Object.defineProperty(HTMLDialogElement.prototype, 'open', {
    configurable: true,
    get() {
      return this.hasAttribute('open');
    },
    set(v: boolean) {
      if (v) this.setAttribute('open', '');
      else this.removeAttribute('open');
    },
  });
});

afterEach(() => {
  cleanup();
});

describe('Badge', () => {
  it('shows count 3 as text "3"', () => {
    render(<Badge count={3} />);
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('renders nothing for count 0', () => {
    const { container } = render(<Badge count={0} />);
    expect(container.firstChild).toBeNull();
  });

  it('shows "99+" for count 150', () => {
    render(<Badge count={150} />);
    expect(screen.getByText('99+')).toBeInTheDocument();
  });

  it('renders nothing for undefined count', () => {
    const { container } = render(<Badge count={undefined} />);
    expect(container.firstChild).toBeNull();
  });

  it('renders a dot with label as an img with accessible name', () => {
    render(<Badge dot label="Nye" />);
    expect(screen.getByRole('img', { name: 'Nye' })).toBeInTheDocument();
  });
});

const threeTabs = [
  { id: 'a', label: 'Første' },
  { id: 'b', label: 'Andre' },
  { id: 'c', label: 'Tredje' },
];

describe('Tabs', () => {
  it('marks the selected tab with aria-selected', () => {
    render(<Tabs tabs={threeTabs} value="a" onChange={vi.fn()} />);

    expect(screen.getByRole('tab', { name: 'Første' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: 'Andre' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
  });

  it('calls onChange with "b" when ArrowRight is pressed on the first tab', async () => {
    const onChange = vi.fn();
    render(<Tabs tabs={threeTabs} value="a" onChange={onChange} />);

    screen.getByRole('tab', { name: 'Første' }).focus();
    const user = userEvent.setup();
    await user.keyboard('{ArrowRight}');

    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('calls onChange with "c" when End is pressed', async () => {
    const onChange = vi.fn();
    render(<Tabs tabs={threeTabs} value="a" onChange={onChange} />);

    screen.getByRole('tab', { name: 'Første' }).focus();
    const user = userEvent.setup();
    await user.keyboard('{End}');

    expect(onChange).toHaveBeenCalledWith('c');
  });

  it('calls onChange with the tab id when clicked', async () => {
    const onChange = vi.fn();
    render(<Tabs tabs={threeTabs} value="a" onChange={onChange} />);

    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Tredje' }));

    expect(onChange).toHaveBeenCalledWith('c');
  });
});

function DialogHarness({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Åpne
      </button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
        title="Bekreft"
      >
        <p>Innhold</p>
      </Dialog>
    </div>
  );
}

describe('Dialog', () => {
  it('opens on button click and closes on the close button', async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Åpne' }));
    expect(screen.getByRole('dialog', { name: 'Bekreft' })).toHaveAttribute('open');

    await user.click(screen.getByRole('button', { name: 'Lukk' }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
  });

  it('calls onClose when Escape (cancel event) is pressed', async () => {
    const onClose = vi.fn();
    render(<DialogHarness onClose={onClose} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Åpne' }));
    const dialog = screen.getByRole('dialog', { name: 'Bekreft' });
    fireEvent(dialog, new Event('cancel', { cancelable: true }));

    expect(onClose).toHaveBeenCalled();
  });

  it('returns focus to the opener button after closing', async () => {
    render(<DialogHarness onClose={vi.fn()} />);
    const user = userEvent.setup();

    const opener = screen.getByRole('button', { name: 'Åpne' });
    await user.click(opener);
    expect(screen.getByRole('dialog', { name: 'Bekreft' })).toHaveAttribute('open');

    fireEvent.click(screen.getByRole('dialog', { name: 'Bekreft' }));

    expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open');
    expect(document.activeElement).toBe(opener);
  });
});

describe('BottomNav', () => {
  it('shows the full logo in the sidebar, and the mark when the sidebar is collapsed', () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <BottomNav />
      </MemoryRouter>
    );
    expect(container.querySelector('nav img')).toHaveAttribute('src', '/logo.png');
    rerender(
      <MemoryRouter>
        <BottomNav collapsed />
      </MemoryRouter>
    );
    expect(container.querySelector('nav img')).toHaveAttribute('src', '/mark.png');
  });

  it('renders all navigation links with correct labels', () => {
    render(
      <MemoryRouter initialEntries={['/songs']}>
        <BottomNav unread={3} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Hjem/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Repertoar/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Kalender/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Meldinger/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mer/ })).toBeInTheDocument();
  });

  it('marks Repertoar as current page when on /songs', () => {
    render(
      <MemoryRouter initialEntries={['/songs']}>
        <BottomNav unread={0} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Repertoar/ })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('does not mark Hjem as current when on /songs', () => {
    render(
      <MemoryRouter initialEntries={['/songs']}>
        <BottomNav unread={0} />
      </MemoryRouter>
    );

    expect(screen.getByRole('link', { name: /Hjem/ })).not.toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('shows the unread count in the Meldinger link', () => {
    render(
      <MemoryRouter initialEntries={['/songs']}>
        <BottomNav unread={3} />
      </MemoryRouter>
    );

    const messagesLink = screen.getByRole('link', { name: /Meldinger/ });
    expect(within(messagesLink).getByText('3')).toBeInTheDocument();
  });

  it('does not show a 0 badge when unread is 0', () => {
    render(
      <MemoryRouter initialEntries={['/songs']}>
        <BottomNav unread={0} />
      </MemoryRouter>
    );

    const messagesLink = screen.getByRole('link', { name: /Meldinger/ });
    expect(within(messagesLink).queryByText('0')).toBeNull();
  });
});
