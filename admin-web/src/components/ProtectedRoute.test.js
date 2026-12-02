import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ProtectedRoute } from './ProtectedRoute';
import { useAuth } from '../contexts/AuthContext';

jest.mock('../contexts/AuthContext', () => ({
  useAuth: jest.fn(),
}));

const mockAuth = (overrides = {}) => {
  useAuth.mockReturnValue({
    isAuthenticated: true,
    loading: false,
    user: { role: 'BUSINESS_OWNER' },
    activeBusinessId: null,
    ...overrides,
  });
};

const renderRoute = (allowedRoles) =>
  render(
    <MemoryRouter initialEntries={['/secret']}>
      <Routes>
        <Route path="/login" element={<div>Login Page</div>} />
        <Route path="/dashboard" element={<div>Dashboard Page</div>} />
        <Route path="/super-admin/dashboard" element={<div>Super Admin Page</div>} />
        <Route
          path="/secret"
          element={
            <ProtectedRoute allowedRoles={allowedRoles}>
              <div>Secret Content</div>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ProtectedRoute', () => {
  it('shows a loading spinner and no content while auth is loading', () => {
    mockAuth({ loading: true, isAuthenticated: false, user: null });
    const { container } = renderRoute();
    expect(screen.queryByText('Secret Content')).toBeNull();
    expect(screen.queryByText('Login Page')).toBeNull();
    expect(container.querySelector('.animate-spin')).not.toBeNull();
  });

  it('redirects unauthenticated users to /login', () => {
    mockAuth({ isAuthenticated: false, user: null });
    renderRoute();
    expect(screen.getByText('Login Page')).toBeTruthy();
    expect(screen.queryByText('Secret Content')).toBeNull();
  });

  it('renders children for an authenticated user when no roles are restricted', () => {
    mockAuth({ user: { role: 'STAFF' } });
    renderRoute();
    expect(screen.getByText('Secret Content')).toBeTruthy();
  });

  it('renders children when the user role is in allowedRoles', () => {
    mockAuth({ user: { role: 'BUSINESS_OWNER' } });
    renderRoute(['BUSINESS_OWNER']);
    expect(screen.getByText('Secret Content')).toBeTruthy();
  });

  it('redirects a STAFF user away from an owner-only route to /dashboard', () => {
    mockAuth({ user: { role: 'STAFF' } });
    renderRoute(['BUSINESS_OWNER']);
    expect(screen.getByText('Dashboard Page')).toBeTruthy();
    expect(screen.queryByText('Secret Content')).toBeNull();
  });

  it('always permits the hidden SUPPORT role, even on owner-only routes', () => {
    mockAuth({ user: { role: 'SUPPORT' } });
    renderRoute(['BUSINESS_OWNER']);
    expect(screen.getByText('Secret Content')).toBeTruthy();
  });

  it('permits SUPER_ADMIN on an owner-only route only when a business is active', () => {
    mockAuth({ user: { role: 'SUPER_ADMIN' }, activeBusinessId: 42 });
    const { unmount } = renderRoute(['BUSINESS_OWNER']);
    expect(screen.getByText('Secret Content')).toBeTruthy();
    unmount();

    mockAuth({ user: { role: 'SUPER_ADMIN' }, activeBusinessId: null });
    renderRoute(['BUSINESS_OWNER']);
    expect(screen.getByText('Super Admin Page')).toBeTruthy();
    expect(screen.queryByText('Secret Content')).toBeNull();
  });

  it('redirects SUPER_ADMIN with an active business to /dashboard when the role is not allowed at all', () => {
    mockAuth({ user: { role: 'SUPER_ADMIN' }, activeBusinessId: 7 });
    renderRoute(['STAFF']);
    // SUPER_ADMIN is a platform role, but STAFF-only does not include
    // BUSINESS_OWNER, so the owner-route exception does not apply.
    expect(screen.getByText('Dashboard Page')).toBeTruthy();
    expect(screen.queryByText('Secret Content')).toBeNull();
  });
});
