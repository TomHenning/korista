import type { RouteObject } from 'react-router'
import { RequireEditor } from '../../components/guards'

export const routes: RouteObject[] = [
  {
    path: '/polls',
    lazy: async () => ({ Component: (await import('./PollsPage')).default }),
  },
  {
    path: '/polls/new',
    lazy: async () => {
      const { default: PollEditPage } = await import('./PollEditPage')
      return {
        element: (
          <RequireEditor>
            <PollEditPage />
          </RequireEditor>
        ),
      }
    },
  },
  {
    path: '/polls/:id',
    lazy: async () => ({ Component: (await import('./PollPage')).default }),
  },
]
