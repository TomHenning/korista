import type { RouteObject } from 'react-router';
import { RequireEditor } from '../../components/guards';

export const routes: RouteObject[] = [
  {
    path: '/setlists',
    lazy: async () => ({ Component: (await import('./SetlistsPage')).default }),
  },
  {
    path: '/setlists/new',
    lazy: async () => {
      const { default: SetlistEditPage } = await import('./SetlistEditPage');
      return {
        element: (
          <RequireEditor>
            <SetlistEditPage />
          </RequireEditor>
        ),
      };
    },
  },
  {
    path: '/setlists/:id',
    lazy: async () => ({ Component: (await import('./SetlistPage')).default }),
  },
  {
    path: '/setlists/:id/program',
    lazy: async () => ({ Component: (await import('./ProgramPage')).default }),
  },
  {
    path: '/setlists/:id/edit',
    lazy: async () => {
      const { default: SetlistEditPage } = await import('./SetlistEditPage');
      return {
        element: (
          <RequireEditor>
            <SetlistEditPage />
          </RequireEditor>
        ),
      };
    },
  },
];
