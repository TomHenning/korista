import type { RouteObject } from 'react-router';
import { RequireEditor } from '../../components/guards';

export const routes: RouteObject[] = [
  {
    path: '/practice-lists/new',
    lazy: async () => {
      const { default: PracticeListEditPage } = await import('./PracticeListEditPage');
      return {
        element: (
          <RequireEditor>
            <PracticeListEditPage />
          </RequireEditor>
        ),
      };
    },
  },
  {
    path: '/practice-lists',
    lazy: async () => ({ Component: (await import('./PracticeListsPage')).default }),
  },
  {
    path: '/practice-lists/:id',
    lazy: async () => ({ Component: (await import('./PracticeListPage')).default }),
  },
  {
    path: '/practice-lists/:id/edit',
    lazy: async () => {
      const { default: PracticeListEditPage } = await import('./PracticeListEditPage');
      return {
        element: (
          <RequireEditor>
            <PracticeListEditPage />
          </RequireEditor>
        ),
      };
    },
  },
];
