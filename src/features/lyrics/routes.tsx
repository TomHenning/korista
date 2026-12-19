import type { RouteObject } from 'react-router';

export const routes: RouteObject[] = [
  {
    path: '/songs/:id/lyrics',
    lazy: async () => ({
      Component: (await import('./LyricsPage')).default,
    }),
  },
];
