import type { RouteObject } from 'react-router';
import { RequireEditor } from '../../components/guards';

export const routes: RouteObject[] = [
  {
    path: '/songs',
    lazy: async () => ({
      Component: (await import('./SongsPage')).default,
    }),
  },
  {
    path: '/songs/new',
    lazy: async () => {
      const { default: SongEditPage } = await import('./SongEditPage');
      return {
        element: (
          <RequireEditor>
            <SongEditPage />
          </RequireEditor>
        ),
      };
    },
  },
  {
    path: '/songs/:id',
    lazy: async () => ({
      Component: (await import('./SongPage')).default,
    }),
  },
  {
    path: '/songs/:id/edit',
    lazy: async () => {
      const { default: SongEditPage } = await import('./SongEditPage');
      return {
        element: (
          <RequireEditor>
            <SongEditPage />
          </RequireEditor>
        ),
      };
    },
  },
  {
    path: '/songs/:id/lyrics/edit',
    lazy: async () => {
      const { default: LyricsEditPage } = await import('./LyricsEditPage');
      return {
        element: (
          <RequireEditor>
            <LyricsEditPage />
          </RequireEditor>
        ),
      };
    },
  },
];
