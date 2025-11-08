import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User, UserPreferences, ApiError } from '../types';
import * as authApi from '../api/auth';
import { applyAccessibilityPreferences, removeAccessibilityPreferences } from '../utils/accessibility';

interface AuthState {
  // State
  token: string | null;
  user: User | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  logout: () => void;
  fetchCurrentUser: () => Promise<void>;
  clearError: () => void;
  setUserPreferences: (preferences: Partial<UserPreferences>) => void;
}

/**
 * Auth store with persistence
 * Uses localStorage to persist token and user data
 * The persist middleware automatically saves/loads from localStorage
 */
export const authStore = create<AuthState>()(
  persist(
    (set, get) => ({
      // Initial state
      token: null,
      user: null,
      isLoading: false,
      error: null,

      // Login
      login: async (email: string, password: string) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authApi.login({ email, password });
          
          // Ensure token is a valid string
          if (!response.token || typeof response.token !== 'string') {
            throw new Error('Invalid token received from server');
          }
          
          set({
            token: response.token,
            user: response.user,
            isLoading: false,
            error: null,
          });

          // Log successful login for debugging
          if (import.meta.env.DEV) {
            console.log('[AuthStore] Login successful, token saved:', {
              tokenLength: response.token.length,
              tokenPreview: response.token.substring(0, 20) + '...',
              userId: response.user.id,
            });
          }

          // Apply accessibility preferences
          applyAccessibilityPreferences(response.user.preferences);
        } catch (error: any) {
          console.error('Login failed:', error);
          
          // Handle different error types
          let errorMessage = 'Login failed';
          
          if (error?.code === 'ECONNABORTED' || error?.message?.includes('timeout')) {
            errorMessage = 'Request timed out. Please check your connection and try again.';
          } else if (error?.code === 'ECONNREFUSED' || error?.code === 'ERR_NETWORK') {
            errorMessage = 'Cannot connect to server. Please ensure the backend is running.';
          } else if (error?.response?.data?.error) {
            errorMessage = error.response.data.error;
          } else if (error?.error) {
            errorMessage = error.error;
          } else if (error?.message) {
            errorMessage = error.message;
          }
          
          set({
            token: null,
            user: null,
            isLoading: false,
            error: errorMessage,
          });
          throw error;
        }
      },

      // Register
      register: async (email: string, password: string, name?: string) => {
        set({ isLoading: true, error: null });
        try {
          const response = await authApi.register({ email, password, name });
          set({
            token: response.token,
            user: response.user,
            isLoading: false,
            error: null,
          });

          // Apply accessibility preferences
          applyAccessibilityPreferences(response.user.preferences);
        } catch (error: any) {
          console.error('Registration failed:', error);
          
          // Handle different error types
          let errorMessage = 'Registration failed';
          
          if (error?.code === 'ECONNABORTED' || error?.message?.includes('timeout')) {
            errorMessage = 'Request timed out. Please check your connection and try again.';
          } else if (error?.code === 'ECONNREFUSED' || error?.code === 'ERR_NETWORK') {
            errorMessage = 'Cannot connect to server. Please ensure the backend is running.';
          } else if (error?.response?.data?.error) {
            errorMessage = error.response.data.error;
          } else if (error?.error) {
            errorMessage = error.error;
          } else if (error?.message) {
            errorMessage = error.message;
          }
          
          set({
            token: null,
            user: null,
            isLoading: false,
            error: errorMessage,
          });
          throw error;
        }
      },

      // Logout
      logout: () => {
        removeAccessibilityPreferences();
        set({
          token: null,
          user: null,
          isLoading: false,
          error: null,
        });
      },

      // Fetch current user
      fetchCurrentUser: async () => {
        const token = get().token;
        if (!token) return;

        set({ isLoading: true, error: null });
        try {
          const response = await authApi.getMe();
          set({
            user: response.user,
            isLoading: false,
            error: null,
          });

          // Apply accessibility preferences
          applyAccessibilityPreferences(response.user.preferences);
        } catch (error) {
          // If fetch fails, clear auth state
          const apiError = error as ApiError;
          set({
            token: null,
            user: null,
            isLoading: false,
            error: apiError.error || 'Failed to fetch user',
          });
        }
      },

      // Clear error
      clearError: () => {
        set({ error: null });
      },

      // Update preferences in local state
      setUserPreferences: (preferences: Partial<UserPreferences>) => {
        const currentUser = get().user;
        if (currentUser) {
          const updatedUser = {
            ...currentUser,
            preferences: {
              ...currentUser.preferences,
              ...preferences,
            },
          };
          set({ user: updatedUser });
          
          // Apply new preferences immediately
          applyAccessibilityPreferences(updatedUser.preferences);
        }
      },
    }),
    {
      name: 'auth-storage', // localStorage key
      partialize: (state) => ({
        // Only persist token and user, not loading/error states
        token: state.token,
        user: state.user,
      }),
      // Version for migration purposes
      version: 1,
      // On rehydration, log for debugging
      onRehydrateStorage: () => {
        return (state, error) => {
          if (error) {
            console.error('[AuthStore] Rehydration error:', error);
          } else if (state && state.token) {
            if (import.meta.env.DEV) {
              console.log('[AuthStore] Rehydrated from localStorage:', {
                hasToken: !!state.token,
                hasUser: !!state.user,
                tokenLength: state.token.length,
              });
            }
          }
        };
      },
    }
  )
);

