import { useState } from 'react';
import { Outlet } from 'react-router';
import { BottomNav } from './BottomNav';
import { HeaderEndContext } from './ShellContext';
import { UserMenu } from './UserMenu';
import { UpdateNotice } from './UpdateNotice';
import { UnreadProvider, useUnread } from '../features/messages/UnreadProvider';
import { VoicePartsProvider } from '../lib/voiceParts';
import ui from './ui.module.css';
import nav from './more.module.css';

const SIDEBAR_KEY = 'korista-sidebar';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === 'collapsed';
  } catch {
    return false;
  }
}

function AppLayoutContent() {
  const { total } = useUnread();
  // Only the wide-screen sidebar collapses; phones always show the tab bar.
  const [collapsed, setCollapsed] = useState(readCollapsed);

  const toggle = () => {
    setCollapsed((was) => {
      const next = !was;
      try {
        if (next) localStorage.setItem(SIDEBAR_KEY, 'collapsed');
        else localStorage.removeItem(SIDEBAR_KEY);
      } catch {
        // Private mode: remembered until the page is closed.
      }
      return next;
    });
  };

  return (
    <HeaderEndContext.Provider value={<UserMenu />}>
      <div className={[ui.inShell, nav.shell, collapsed && nav.collapsed].filter(Boolean).join(' ')}>
        <Outlet />
        <BottomNav unread={total} collapsed={collapsed} onToggleCollapsed={toggle} />
        <UpdateNotice />
      </div>
    </HeaderEndContext.Provider>
  );
}

export function AppLayout() {
  return (
    <VoicePartsProvider>
      <UnreadProvider>
        <AppLayoutContent />
      </UnreadProvider>
    </VoicePartsProvider>
  );
}
