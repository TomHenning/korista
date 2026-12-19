import type { RouteObject } from 'react-router';

// One page: /messages opens the first channel («Alle»), /messages/:groupId a given one.
const channel = async () => ({ Component: (await import('./ChannelPage')).default });

export const routes: RouteObject[] = [
  { path: '/messages', lazy: channel },
  { path: '/messages/:groupId', lazy: channel },
];
