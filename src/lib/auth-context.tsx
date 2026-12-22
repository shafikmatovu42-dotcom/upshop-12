'use client';

import React, { createContext, useContext, ReactNode, useState, useEffect } from 'react';
import {
  FunctionsFetchError,
  FunctionsHttpError,
  type User as SupabaseUser,
} from '@supabase/supabase-js';
import { generateToken } from './token-utils';
import { setupFetchInterceptor } from './fetch-interceptor';
import {
  cacheOfflineCredential,
  removeOfflineCredential,
  updateOfflineUser,
  verifyOfflineCredential,
} from './offline-auth';
import type { OfflineUser } from './offline-auth';

// Setup fetch interceptor for Tauri environment
setupFetchInterceptor();

async function getSupabaseClient() {
  return (await import('./supabase')).supabase;
}

type User = OfflineUser;

export interface OnboardingPayload {
  operationPeriodMode?: 'weeks' | 'months';
  revenueTarget?: number;
  openingCash?: number;
  initialProducts?: Array<{
    name: string;
    category?: string;
    price: number;
    buyingPrice?: number;
    shopStock?: number;
    warehouseStock?: number;
  }>;
  initialDebtors?: Array<{
    customerName: string;
    total: number;
    dueDate?: string;
    note?: string;
  }>;
  initialCreditors?: Array<{
    supplierName: string;
    supplierContact?: string;
    productName: string;
    quantity?: number;
    totalAmount: number;
    dueDate?: string;
  }>;
}

interface AuthContextProps {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<{ offlineReady: boolean }>;
  resendSignupConfirmation: (email: string) => Promise<void>;
  verifySignupCode: (email: string, token: string) => Promise<void>;
  updateMotto: (motto: string) => Promise<void>;
  updateAccountDetails: (details: {
    username: string;
    fullName: string;
    motto: string;
    currentPassword: string;
    newPassword?: string;
  }) => Promise<{ offlineReady: boolean }>;
  signup: (
    username: string,
    email: string,
    password: string, 
    fullName: string, 
    businessName: string, 
    location: string,
    onboardingData?: OnboardingPayload
  ) => Promise<{ confirmationRequired: boolean }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextProps | undefined>(undefined);

function getUserFromSupabase(authUser: SupabaseUser): User {
  const metadata = authUser.user_metadata ?? {};
  const appMetadata = authUser.app_metadata ?? {};
  const stringValue = (key: string, fallback = ''): string =>
    typeof metadata[key] === 'string' ? metadata[key] : fallback;
  const mode = stringValue('operation_period_mode', 'weeks');
  const role = appMetadata.account_role === 'agent' ? 'agent' : 'admin';
  const adminId = typeof appMetadata.admin_id === 'string' ? appMetadata.admin_id : undefined;
  const email = authUser.email ?? '';

  return {
    id: authUser.id,
    email,
    username: stringValue('username', email.split('@')[0].toLowerCase()),
    fullName: stringValue('full_name'),
    businessName: stringValue('business_name'),
    location: stringValue('location'),
    currentWeek: stringValue('current_period', 'Week 1'),
    photoUrl: stringValue('photo_url'),
    motto: stringValue('motto'),
    operationPeriodMode: mode === 'months' ? 'months' : 'weeks',
    revenueTarget:
      typeof metadata.revenue_target === 'number' ? metadata.revenue_target : 0,
    role,
    ...(role === 'agent' && adminId ? { adminId } : {}),
  };
}

async function cacheSupabaseUser(authUser: SupabaseUser): Promise<User> {
  const { saveAgent, saveUser } = await import('./db-client');
  const user = getUserFromSupabase(authUser);
  const now = new Date().toISOString();
  await saveUser({
    ...user,
    passwordHash: '',
    updatedAt: now,
  });

  if (user.role === 'agent' && user.adminId) {
    const metadata = authUser.user_metadata ?? {};
    const stringValue = (key: string, fallback = ''): string =>
      typeof metadata[key] === 'string' ? metadata[key] : fallback;
    await saveUser({
      id: user.adminId,
      email: stringValue('business_owner_email'),
      username: '',
      fullName: stringValue('business_owner_full_name'),
      businessName: user.businessName,
      location: user.location,
      currentWeek: user.currentWeek,
      photoUrl: stringValue('business_owner_photo_url'),
      motto: user.motto,
      operationPeriodMode: user.operationPeriodMode,
      revenueTarget: user.revenueTarget,
      passwordHash: '',
      updatedAt: now,
    });
    await saveAgent({
      id: user.id,
      adminId: user.adminId,
      username: user.username,
      passwordHash: '',
      fullName: user.fullName,
      status: 'Active',
      createdAt: now,
    });
  }

  return user;
}

function createLocalToken(user: User): string {
  if (user.role === 'agent' && user.adminId) {
    return generateToken(user.adminId, { agentId: user.id, role: 'agent' });
  }
  return generateToken(user.id, { role: 'admin' });
}

function restoreLocalSession(user: User, setUser: (user: User) => void, setToken: (token: string) => void) {
  const token = createLocalToken(user);
  setUser(user);
  setToken(token);
  localStorage.setItem('authToken', token);
  localStorage.setItem('authUser', JSON.stringify(user));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    if (window.location.hash.includes('access_token=')) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    const savedTheme = localStorage.getItem('upshop_theme') || 'theme-1';
    document.documentElement.className = savedTheme;

    const restoreLegacySession = () => {
      const storedToken = localStorage.getItem('authToken');
      const storedUser = localStorage.getItem('authUser');
      if (!storedToken || !storedUser) return;

      try {
        const parsedUser = JSON.parse(storedUser) as Omit<User, 'username'> & { username?: string };
        const restoredUser: User = {
          ...parsedUser,
          username: parsedUser.username || parsedUser.email.split('@')[0].toLowerCase(),
        };
        setToken(storedToken);
        setUser(restoredUser);
      } catch (error) {
        console.error('Unable to restore the saved local session.', error);
        localStorage.removeItem('authToken');
        localStorage.removeItem('authUser');
      }
    };

    const initializeAuth = async () => {
      try {
        const supabase = await getSupabaseClient();
        if (!active) return;
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
          if (session?.user) {
            void cacheSupabaseUser(session.user)
              .then((authenticatedUser) => {
                if (!active) return;
                restoreLocalSession(authenticatedUser, setUser, setToken);
              })
              .catch((error: unknown) => {
                console.error('Unable to cache the authenticated user locally.', error);
              });
          } else if (event === 'SIGNED_OUT' && active) {
            setToken(null);
            setUser(null);
          }
        });
        unsubscribe = () => subscription.unsubscribe();

        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;

        if (data.session) {
          const restoredUser = await cacheSupabaseUser(data.session.user);
          if (active) {
            restoreLocalSession(restoredUser, setUser, setToken);
          }
        } else if (active) {
          restoreLegacySession();
        }
      } catch (error) {
        console.error('Unable to restore the Supabase session.', error);
        if (active) restoreLegacySession();
      } finally {
        if (active) setLoading(false);
      }
    };

    void initializeAuth();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const login = async (
    username: string,
    password: string,
  ): Promise<{ offlineReady: boolean }> => {
    const supabase = await getSupabaseClient();
    const normalizedUsername = username.trim().toLowerCase();
    const { data, error } = await supabase.functions.invoke<{
      access_token: string;
      refresh_token: string;
    }>('login-with-username', {
      body: { username: normalizedUsername, password },
    });

    if (error) {
      if (error instanceof FunctionsHttpError) {
        let message = error.message;
        try {
          const response = error.context as Response;
          const body: unknown = await response.clone().json();
          if (
            body &&
            typeof body === 'object' &&
            'error' in body &&
            typeof body.error === 'string'
          ) {
            message = body.error;
          }
        } catch {
          // Keep the SDK error when the function response is not JSON.
        }
        throw new Error(message);
      }

      if (!(error instanceof FunctionsFetchError)) throw error;

      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) throw signOutError;

      const cachedUser = await verifyOfflineCredential(normalizedUsername, password);
      if (cachedUser) {
        restoreLocalSession(cachedUser, setUser, setToken);
        return { offlineReady: true };
      }

      const legacyAgentResponse = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedUsername, password, role: 'agent' }),
      });
      if (legacyAgentResponse.ok) {
        const legacyData = await legacyAgentResponse.json();
        const legacyUser: User = {
          ...legacyData.user,
          username: legacyData.user.username ?? legacyData.user.email,
        };
        restoreLocalSession(legacyUser, setUser, setToken);
        return { offlineReady: false };
      }

      throw new Error('Internet is required for the first sign-in on this device.');
    }

    if (!data?.access_token || !data.refresh_token) {
      throw new Error('The sign-in service returned an incomplete session.');
    }

    const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
    });
    if (sessionError) throw sessionError;
    if (!sessionData.user) throw new Error('Supabase did not return an authenticated user.');

    const authenticatedUser = await cacheSupabaseUser(sessionData.user);
    restoreLocalSession(authenticatedUser, setUser, setToken);

    try {
      await cacheOfflineCredential(normalizedUsername, password, authenticatedUser);
      return { offlineReady: true };
    } catch (offlineError) {
      console.error('Could not prepare offline sign-in on this device.', offlineError);
      return { offlineReady: false };
    }
  };

  const resendSignupConfirmation = async (email: string): Promise<void> => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) throw new Error('Enter the email address used to register.');

    const supabase = await getSupabaseClient();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: normalizedEmail,
    });
    if (error) throw error;
  };

  const verifySignupCode = async (email: string, token: string): Promise<void> => {
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedToken = token.trim();
    if (!normalizedEmail) throw new Error('Enter the email address used to register.');
    if (!/^\d{6}$/.test(normalizedToken)) {
      throw new Error('Enter the six-digit confirmation code from your email.');
    }

    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.auth.verifyOtp({
      email: normalizedEmail,
      token: normalizedToken,
      type: 'signup',
    });
    if (error) throw error;
    if (!data.user || !data.session) {
      throw new Error('Supabase did not return an authenticated user after verification.');
    }

    const authenticatedUser = await cacheSupabaseUser(data.user);
    restoreLocalSession(authenticatedUser, setUser, setToken);
  };

  const updateMotto = async (motto: string) => {
    if (!user || user.role !== 'admin') {
      throw new Error('Only a business admin can edit the business slogan.');
    }

    const supabase = await getSupabaseClient();
    const { saveUser } = await import('./db-client');
    const updatedMotto = motto.trim();
    const { error: profileError } = await supabase
      .from('profiles')
      .update({ motto: updatedMotto })
      .eq('id', user.id);
    if (profileError) throw profileError;

    const { error: metadataError } = await supabase.auth.updateUser({
      data: { motto: updatedMotto },
    });
    if (metadataError) throw metadataError;

    const updatedUser = { ...user, motto: updatedMotto };
    await saveUser({
      ...updatedUser,
      passwordHash: '',
      updatedAt: new Date().toISOString(),
    });
    updateOfflineUser(user.username, updatedUser);
    setUser(updatedUser);
    localStorage.setItem('authUser', JSON.stringify(updatedUser));
  };

  const updateAccountDetails = async ({
    username,
    fullName,
    motto,
    currentPassword,
    newPassword,
  }: {
    username: string;
    fullName: string;
    motto: string;
    currentPassword: string;
    newPassword?: string;
  }): Promise<{ offlineReady: boolean }> => {
    if (!user || !currentPassword) {
      throw new Error('Sign in again before changing account details.');
    }

    const normalizedUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(normalizedUsername)) {
      throw new Error('Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.');
    }
    if (newPassword && newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }

    const supabase = await getSupabaseClient();
    const { saveAgent, saveUser } = await import('./db-client');
    const profileChanges = {
      username: normalizedUsername,
      full_name: fullName.trim(),
      ...(user.role === 'admin' ? { motto: motto.trim() } : {}),
    };
    const { error: profileError } = await supabase
      .from('profiles')
      .update(profileChanges)
      .eq('id', user.id);
    if (profileError) throw profileError;

    const metadata = {
      username: normalizedUsername,
      full_name: fullName.trim(),
      ...(user.role === 'admin' ? { motto: motto.trim() } : {}),
    };
    const { error: metadataError } = await supabase.auth.updateUser({
      data: metadata,
      ...(newPassword ? { password: newPassword } : {}),
    });
    if (metadataError) {
      const { error: rollbackError } = await supabase
        .from('profiles')
        .update({
          username: user.username,
          full_name: user.fullName,
          ...(user.role === 'admin' ? { motto: user.motto ?? '' } : {}),
        })
        .eq('id', user.id);
      if (rollbackError) {
        console.error('Unable to roll back the profile after account update failed.', rollbackError);
      }
      throw metadataError;
    }

    const updatedUser: User = {
      ...user,
      username: normalizedUsername,
      fullName: fullName.trim(),
      ...(user.role === 'admin' ? { motto: motto.trim() } : {}),
    };
    const now = new Date().toISOString();
    await saveUser({ ...updatedUser, passwordHash: '', updatedAt: now });
    if (updatedUser.role === 'agent' && updatedUser.adminId) {
      await saveAgent({
        id: updatedUser.id,
        adminId: updatedUser.adminId,
        username: updatedUser.username,
        passwordHash: '',
        fullName: updatedUser.fullName,
        status: 'Active',
        createdAt: now,
      });
    }
    setUser(updatedUser);
    localStorage.setItem('authUser', JSON.stringify(updatedUser));

    let offlineReady = false;
    try {
      await cacheOfflineCredential(
        normalizedUsername,
        newPassword || currentPassword,
        updatedUser,
      );
      if (normalizedUsername !== user.username) {
        removeOfflineCredential(user.username);
      }
      offlineReady = true;
    } catch (offlineError) {
      console.error('Could not refresh offline sign-in data after account update.', offlineError);
    }
    return { offlineReady };
  };

  const signup = async (
    username: string,
    email: string,
    password: string, 
    fullName: string, 
    businessName: string, 
    location: string,
    onboardingData?: OnboardingPayload
  ): Promise<{ confirmationRequired: boolean }> => {
    const mode = onboardingData?.operationPeriodMode ?? 'weeks';
    const now = new Date();
    const currentPeriod =
      mode === 'months'
        ? new Intl.DateTimeFormat('en-US', { month: 'long' }).format(now)
        : 'Week 1';

    const supabase = await getSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          username: username.trim().toLowerCase(),
          full_name: fullName.trim(),
          business_name: businessName.trim(),
          location: location.trim(),
          operation_period_mode: mode,
          revenue_target: onboardingData?.revenueTarget ?? 0,
          current_period: currentPeriod,
          onboarding_data: onboardingData ?? {},
        },
      },
    });
    if (error) throw error;
    if (!data.user) throw new Error('Supabase did not return the created user.');

    if (data.session) {
      const authenticatedUser = await cacheSupabaseUser(data.user);
      restoreLocalSession(authenticatedUser, setUser, setToken);
      try {
        await cacheOfflineCredential(username, password, authenticatedUser);
      } catch (offlineError) {
        console.error('Could not prepare offline sign-in on this device.', offlineError);
      }
      return { confirmationRequired: false };
    }

    return { confirmationRequired: true };
  };

  const logout = async () => {
    const supabase = await getSupabaseClient();
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;

    setToken(null);
    setUser(null);
    localStorage.removeItem('authToken');
    localStorage.removeItem('authUser');
  };

  return (
    <AuthContext.Provider value={{
      user,
      token,
      loading,
      login,
      resendSignupConfirmation,
      verifySignupCode,
      updateMotto,
      updateAccountDetails,
      signup,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}

export function useUser() {
  const { user, token, loading } = useAuth();
  return { user, loading };
}
