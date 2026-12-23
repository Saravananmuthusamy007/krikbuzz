import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  authService,
  clearStoredAuth,
  getStoredToken,
  getStoredUser,
  persistAuth,
} from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(Boolean(getStoredToken()));

  const logout = useCallback((silent = false) => {
    clearStoredAuth();
    setToken(null);
    setUser(null);
    if (!silent) {
      toast.success('Signed out successfully');
    }
  }, []);

  useEffect(() => {
    const handleExpired = () => {
      logout(true);
      toast.error('Your session expired. Please sign in again.');
    };
    window.addEventListener('krikbuzz:auth-expired', handleExpired);
    return () => window.removeEventListener('krikbuzz:auth-expired', handleExpired);
  }, [logout]);

  useEffect(() => {
    let active = true;
    if (!token) {
      setLoading(false);
      return undefined;
    }

    authService
      .me()
      .then((data) => {
        if (!active) return;
        setUser(data.user);
        persistAuth(token, data.user);
      })
      .catch(() => {
        if (!active) return;
        clearStoredAuth();
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const login = useCallback(async (email, password) => {
    const data = await authService.login({ email, password });
    persistAuth(data.token, data.user);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const signup = useCallback(async (name, email, password) => {
    const data = await authService.signup({ name, email, password });
    persistAuth(data.token, data.user);
    setToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const getWsTicket = useCallback(async () => {
    if (!token) return null;
    const data = await authService.getWsTicket();
    return data.ticket;
  }, [token]);

  const value = {
    user,
    token,
    loading,
    isAuthenticated: Boolean(user && token),
    isAdmin: user?.role === 'admin',
    login,
    signup,
    logout,
    getWsTicket,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
