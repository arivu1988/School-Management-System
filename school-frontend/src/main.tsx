import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/router';
import { AuthProvider } from './lib/authContext';
import { AppProviders } from './app/providers';
import { useAuthStore } from './features/auth/store';
import { api } from './lib/axios';
import './styles/index.css';

function AppRoot() {
  const setUserSession = useAuthStore((s) => s.setUserSession);
  const clearSession = useAuthStore((s) => s.clearSession);

  useEffect(() => {
    const pathname = window.location.pathname;
    const isPublicAuthRoute = [
      '/login',
      '/signup',
      '/forgot-password',
      '/verify-otp',
      '/reset-password',
      '/403',
    ].some((route) => pathname.startsWith(route));

    const wasLoggedIn =
      localStorage.getItem('is_logged_in') === 'true' || !!localStorage.getItem('access_token');

    // Without login or when on public auth routes, do not call any APIs by default
    if (isPublicAuthRoute || !wasLoggedIn) {
      clearSession();
      return;
    }

    // Attempt session hydration only if the user was logged in and is on a protected route
    api
      .get('/auth/me')
      .then((res) => {
        if (res.data?.success && res.data.user) {
          setUserSession(res.data.user, res.data.school);
        } else {
          clearSession();
        }
      })
      .catch(() => {
        clearSession();
      });
  }, [setUserSession, clearSession]);

  return (
    <AuthProvider>
      <AppProviders>
        <RouterProvider router={router} future={{ v7_startTransition: true }} />
      </AppProviders>
    </AuthProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <AppRoot />
);
