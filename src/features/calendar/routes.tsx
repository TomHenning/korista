import type { RouteObject } from 'react-router';
import { ComingSoon } from '../../components/ComingSoon';

export const routes: RouteObject[] = [
  {
    path: '/calendar',
    lazy: async () => {
      const { default: Component } = await import('./CalendarPage');
      return { Component };
    },
  },
  {
    path: '/calendar/new',
    lazy: async () => {
      const { default: Component } = await import('./EventEditPage');
      return { Component };
    },
  },
  {
    path: '/calendar/report',
    lazy: async () => {
      const { default: Component } = await import('./AttendanceReportPage');
      return { Component };
    },
  },
  {
    path: '/calendar/:id',
    lazy: async () => {
      const { default: Component } = await import('./EventPage');
      return { Component };
    },
  },
  {
    path: '/calendar/:id/edit',
    lazy: async () => {
      const { default: Component } = await import('./EventEditPage');
      return { Component };
    },
  },
];
