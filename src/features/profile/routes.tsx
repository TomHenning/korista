import type { RouteObject } from 'react-router';

export const routes: RouteObject[] = [
  {
    path: '/profile',
    lazy: async () => ({ Component: (await import('./ProfilePage')).default }),
  },
  {
    path: '/more',
    lazy: async () => ({ Component: (await import('./MorePage')).default }),
  },
  {
    path: '/install',
    lazy: async () => ({ Component: (await import('./InstallPage')).default }),
  },
];
