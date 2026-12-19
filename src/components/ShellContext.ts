import { createContext, type ReactNode } from 'react';

/**
 * Content for the right end of every page header inside the app shell (the user menu).
 * Pages outside the shell (login, join) get nothing.
 */
export const HeaderEndContext = createContext<ReactNode>(null);
