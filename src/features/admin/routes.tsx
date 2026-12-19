import type { RouteObject } from 'react-router';

export const routes: RouteObject[] = [
  {
    path: '/admin/members',
    lazy: async () => ({ Component: (await import('./MembersPage')).default }),
  },
  {
    path: '/admin/codes',
    lazy: async () => ({ Component: (await import('./InviteCodesPage')).default }),
  },
  {
    path: '/admin/voices',
    lazy: async () => ({ Component: (await import('./VoicePartsPage')).default }),
  },
  {
    path: '/admin/groups',
    lazy: async () => ({ Component: (await import('./GroupsPage')).default }),
  },
];
