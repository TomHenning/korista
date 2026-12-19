import { ROLES, type Role } from '../types/db';

/**
 * "Vis som": an editor or admin can look at the app as a lower role.
 * Only the interface changes; the database still knows the real role.
 * It can only lower the role, never raise it, and lasts until the tab is closed.
 */
const KEY = 'korista-view-as';

export function roleRank(role: Role): number {
  return ROLES.indexOf(role);
}

/** The role the interface acts on: the chosen one if it is lower than the real one, else the real one. */
export function effectiveRole(real: Role, chosen: Role | null): Role {
  return chosen && roleRank(chosen) < roleRank(real) ? chosen : real;
}

/** Roles a user may choose to view as: their own and every lower one, highest first. */
export function viewableRoles(real: Role): Role[] {
  return ROLES.slice(0, roleRank(real) + 1).reverse();
}

export function readViewAs(): Role | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return (ROLES as readonly string[]).includes(v ?? '') ? (v as Role) : null;
  } catch {
    return null;
  }
}

export function storeViewAs(role: Role | null): void {
  try {
    if (role) sessionStorage.setItem(KEY, role);
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice lasts until reload.
  }
}
