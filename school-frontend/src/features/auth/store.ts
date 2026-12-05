import { create } from 'zustand';

export interface BackendUser {
  id: string;
  email: string;
  role: string;
  roles: string[];
  firstName?: string;
  lastName?: string;
  fullName?: string;
  avatarUrl?: string | null;
  tenantId: string;
}

export interface BackendSchool {
  code: string;
  tenantId: string;
  name: string;
}

export interface Session {
  orgcode: number;
  branchCode?: number;
  userScd: string;
  roles: string[];
  accessCodes: number[];
  id?: string;
  email?: string;
  fullName?: string;
  tenantId?: string;
}

interface AuthState {
  user: BackendUser | null;
  school: BackendSchool | null;
  session: Session | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setSession: (session: Session | null) => void;
  setUserSession: (user: BackendUser | null, school?: BackendSchool | null) => void;
  clearSession: () => void;
  logout: () => void;
}

const isBrowser = typeof window !== 'undefined';
const isAuthPage =
  isBrowser &&
  ['/login', '/signup', '/forgot-password', '/verify-otp', '/reset-password', '/403'].some((path) =>
    window.location.pathname.startsWith(path)
  );
const hasSessionHint =
  isBrowser &&
  (localStorage.getItem('is_logged_in') === 'true' || !!localStorage.getItem('access_token'));

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  school: null,
  session: null,
  isAuthenticated: false,
  isLoading: !isAuthPage && hasSessionHint,

  setSession: (session) =>
    set({
      session,
      isAuthenticated: !!session,
      isLoading: false,
    }),

  setUserSession: (user, school = null) => {
    if (!user) {
      if (isBrowser) {
        localStorage.removeItem('is_logged_in');
        localStorage.removeItem('access_token');
        localStorage.removeItem('tenant_id');
      }
      set({ user: null, school: null, session: null, isAuthenticated: false, isLoading: false });
      return;
    }

    const roles = Array.isArray(user.roles) && user.roles.length > 0
      ? user.roles
      : [user.role || 'school_admin'];

    const session: Session = {
      orgcode: Number(user.tenantId) || 1,
      branchCode: 1,
      userScd: user.email || user.fullName || 'User',
      roles,
      accessCodes: [1, 2, 3, 101, 102, 103],
      id: String(user.id),
      email: user.email,
      fullName: user.fullName || `${user.firstName || ''} ${user.lastName || ''}`.trim(),
      tenantId: String(user.tenantId),
    };

    if (isBrowser) {
      localStorage.setItem('is_logged_in', 'true');
      if (user.tenantId) {
        localStorage.setItem('tenant_id', String(user.tenantId));
      }
    }

    set({
      user,
      school,
      session,
      isAuthenticated: true,
      isLoading: false,
    });
  },

  clearSession: () => {
    if (isBrowser) {
      localStorage.removeItem('is_logged_in');
      localStorage.removeItem('access_token');
      localStorage.removeItem('tenant_id');
    }
    set({
      user: null,
      school: null,
      session: null,
      isAuthenticated: false,
      isLoading: false,
    });
  },

  logout: () => {
    const wasLoggedIn = isBrowser && localStorage.getItem('is_logged_in') === 'true';
    if (isBrowser) {
      localStorage.removeItem('is_logged_in');
      localStorage.removeItem('access_token');
      localStorage.removeItem('tenant_id');
    }
    set({
      user: null,
      school: null,
      session: null,
      isAuthenticated: false,
      isLoading: false,
    });
    // Only inform backend logout if the user was actually logged in
    if (wasLoggedIn) {
      const baseApi = import.meta.env.VITE_API_BASE_URL || '/api';
      fetch(`${baseApi}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    }
  },
}));
