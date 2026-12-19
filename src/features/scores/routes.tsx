import type { RouteObject } from 'react-router'

export const routes: RouteObject[] = [
  {
    path: '/songs/:id/scores/:fileId',
    lazy: async () => {
      const m = await import('./ScorePage')
      return { Component: m.default }
    },
  },
]
