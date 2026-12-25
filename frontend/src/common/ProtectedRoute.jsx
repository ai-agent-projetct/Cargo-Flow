import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../context/PermissionContext';
import LoadingSpinner from './LoadingSpinner';

const Wait = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <LoadingSpinner size="xl" text="Loading CargoFlo..." />
  </div>
);

const ERP = '/admin/cargoflo-erp';
/** Whether a user without the admin role may open this admin screen: the ERP
    for everyone in a work group, users and access rights for who manages them. */
const staffMay = (path, { groups = [], portal, can }) => {
  if (portal || !groups.length) return false;
  if (path === ERP || path.startsWith(`${ERP}/`)) return true;
  return can('app.settings', 'write') && /^\/admin\/(users|access-rights)(\/|$)/.test(path);
};
const isRole = (groups = []) => groups.some((g) => String(g.fullName || g).startsWith('Role / '));

/** Where a user starts: administrators, job roles, portal logins, customers. */
export const StartPage = () => {
  const { isAdmin } = useAuth();
  const perms = usePermissions();
  if (isAdmin()) return <Navigate to="/admin/dashboard" replace />;
  if (perms.loading) return <Wait />;
  if (perms.portal) return <Navigate to="/user/portal" replace />;
  return <Navigate to={isRole(perms.groups) ? ERP : '/user/dashboard'} replace />;
};

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const { isAuthenticated, loading, isAdmin } = useAuth();
  const location = useLocation();
  const perms = usePermissions();

  if (loading) {
    return <Wait />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (adminOnly && !isAdmin()) {
    if (perms.loading) return <Wait />;
    if (!staffMay(location.pathname, perms)) return <Navigate to="/start" replace />;
  }

  return children;
};

export default ProtectedRoute;
