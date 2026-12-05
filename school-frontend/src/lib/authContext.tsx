import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { Role, ROLE_LABELS } from './permissions';
import { useAuthStore } from '../features/auth/store';

interface AuthContextType {
  activeRole: Role;
  setActiveRole: (role: Role) => void;
  tenantId: string | null;
  setTenantId: (tenantId: string | null) => void;
  mfaVerified: boolean;
  setMfaVerified: (status: boolean) => void;
  mfaRequired: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const normalizeRole = (rawRole?: string): Role => {
  if (!rawRole) return 'school_admin';
  if (rawRole === 'admin') return 'school_admin';
  if (rawRole in ROLE_LABELS) return rawRole as Role;
  return 'school_admin';
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const user = useAuthStore((s) => s.user);
  const [activeRole, setActiveRole] = useState<Role>(() => normalizeRole(user?.role));
  const [tenantId, setTenantId] = useState<string | null>(() => user?.tenantId || null);
  const [mfaVerified, setMfaVerified] = useState<boolean>(true);

  useEffect(() => {
    if (user) {
      setActiveRole(normalizeRole(user.role));
      setTenantId(user.tenantId || null);
    }
  }, [user]);

  const mfaRequired = false;

  return (
    <AuthContext.Provider value={{ 
      activeRole, 
      setActiveRole,
      tenantId,
      setTenantId,
      mfaVerified,
      setMfaVerified,
      mfaRequired
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
