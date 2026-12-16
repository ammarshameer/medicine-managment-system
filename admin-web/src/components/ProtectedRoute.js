import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { Loader2 } from 'lucide-react';
import { userHasMenuAccess, getDefaultHomePath } from '../utils/menuAccess';

export const ProtectedRoute = ({ children, allowedRoles, menuKey }) => {
  const { isAuthenticated, loading, user, activeBusinessId } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary-600" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // Menu-based access check for tenant pages configured by the Business Owner.
  if (menuKey && user) {
    const isPlatformRole = user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT';
    const permitted =
      user.role === 'BUSINESS_OWNER' ||
      user.role === 'SUPPORT' ||
      (isPlatformRole && Boolean(activeBusinessId)) ||
      (user.role === 'STAFF' && userHasMenuAccess(user, menuKey));

    if (!permitted) {
      return <Navigate to={getDefaultHomePath(user, activeBusinessId)} replace />;
    }
    return children;
  }

  // SUPPORT is the hidden platform identity with full cross-tenant access.
  // A platform admin inside a selected business is allowed into owner-only
  // pages without changing its underlying role.
  if (allowedRoles && user) {
    const isPlatformRole = user.role === 'SUPER_ADMIN' || user.role === 'SUPPORT';
    const permitted = user.role === 'SUPPORT' ||
      allowedRoles.includes(user.role) ||
      (isPlatformRole && Boolean(activeBusinessId) && allowedRoles.includes('BUSINESS_OWNER'));
    if (!permitted) {
      return <Navigate to={getDefaultHomePath(user, activeBusinessId)} replace />;
    }
  }

  return children;
};
