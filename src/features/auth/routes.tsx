import type { RouteObject } from 'react-router'

export const routes: RouteObject[] = [
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('./LoginPage')).default }),
  },
  {
    path: '/join',
    lazy: async () => ({ Component: (await import('./JoinPage')).default }),
  },
]
