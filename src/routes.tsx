import { createBrowserRouter, type RouteObject } from 'react-router';
import { RequireActive, RequireRole } from './components/guards';
import { AppLayout } from './components/AppLayout';
import { routes as authRoutes } from './features/auth/routes';
import { routes as homeRoutes } from './features/home/routes';
import { routes as songsRoutes } from './features/songs/routes';
import { routes as scoresRoutes } from './features/scores/routes';
import { routes as lyricsRoutes } from './features/lyrics/routes';
import { routes as calendarRoutes } from './features/calendar/routes';
import { routes as setlistsRoutes } from './features/setlists/routes';
import { routes as messagesRoutes } from './features/messages/routes';
import { routes as pollsRoutes } from './features/polls/routes';
import { routes as profileRoutes } from './features/profile/routes';
import { routes as adminRoutes } from './features/admin/routes';
import { routes as practiceListsRoutes } from './features/practiceLists/routes';

export function buildRoutes(): RouteObject[] {
  return [
    ...authRoutes,
    {
      element: <RequireActive><AppLayout /></RequireActive>,
      children: [
        ...homeRoutes,
        ...songsRoutes,
        ...scoresRoutes,
        ...lyricsRoutes,
        ...calendarRoutes,
        ...setlistsRoutes,
        ...practiceListsRoutes,
        ...messagesRoutes,
        ...pollsRoutes,
        ...profileRoutes,
        {
          element: <RequireRole role="admin" />,
          children: adminRoutes,
        },
      ],
    },
  ];
}

export const router = createBrowserRouter(buildRoutes());
