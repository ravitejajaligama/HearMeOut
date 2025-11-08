import { create } from 'zustand';
import { ConsentStatus } from '@/types';

interface ConsentState {
  // User consent defaults
  userConsent: ConsentStatus | null;
  
  // Session consent (for current meeting)
  sessionConsent: ConsentStatus | null;
  
  loading: boolean;
  error: string | null;

  // Actions
  setUserConsent: (consent: ConsentStatus) => void;
  setSessionConsent: (consent: ConsentStatus) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  clearSessionConsent: () => void;
}

/**
 * Consent store for managing user and session consent
 */
export const consentStore = create<ConsentState>((set) => ({
  // Initial state
  userConsent: null,
  sessionConsent: null,
  loading: false,
  error: null,

  // Actions
  setUserConsent: (consent) => {
    set({ userConsent: consent });
  },

  setSessionConsent: (consent) => {
    set({ sessionConsent: consent });
  },

  setLoading: (loading) => {
    set({ loading });
  },

  setError: (error) => {
    set({ error });
  },

  clearSessionConsent: () => {
    set({ sessionConsent: null });
  },
}));

