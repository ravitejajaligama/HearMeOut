import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface UIState {
  // Theme and appearance
  theme: 'light' | 'dark';
  
  // Modals
  isCreateMeetingModalOpen: boolean;
  isJoinMeetingModalOpen: boolean;
  isSettingsModalOpen: boolean;
  isConsentModalOpen: boolean;
  
  // Sidebar
  isSidebarOpen: boolean;
  
  // Actions
  toggleTheme: () => void;
  setTheme: (theme: 'light' | 'dark') => void;
  
  openCreateMeetingModal: () => void;
  closeCreateMeetingModal: () => void;
  
  openJoinMeetingModal: () => void;
  closeJoinMeetingModal: () => void;
  
  openSettingsModal: () => void;
  closeSettingsModal: () => void;
  
  openConsentModal: () => void;
  closeConsentModal: () => void;
  
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;
}

/**
 * UI store for managing global UI state
 */
export const uiStore = create<UIState>()(
  persist(
    (set) => ({
      // Initial state
      theme: 'light',
      isCreateMeetingModalOpen: false,
      isJoinMeetingModalOpen: false,
      isSettingsModalOpen: false,
      isConsentModalOpen: false,
      isSidebarOpen: true,

      // Actions
      toggleTheme: () => {
        set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' }));
      },

      setTheme: (theme) => {
        set({ theme });
      },

      openCreateMeetingModal: () => {
        set({ isCreateMeetingModalOpen: true });
      },

      closeCreateMeetingModal: () => {
        set({ isCreateMeetingModalOpen: false });
      },

      openJoinMeetingModal: () => {
        set({ isJoinMeetingModalOpen: true });
      },

      closeJoinMeetingModal: () => {
        set({ isJoinMeetingModalOpen: false });
      },

      openSettingsModal: () => {
        set({ isSettingsModalOpen: true });
      },

      closeSettingsModal: () => {
        set({ isSettingsModalOpen: false });
      },

      openConsentModal: () => {
        set({ isConsentModalOpen: true });
      },

      closeConsentModal: () => {
        set({ isConsentModalOpen: false });
      },

      toggleSidebar: () => {
        set((state) => ({ isSidebarOpen: !state.isSidebarOpen }));
      },

      setSidebarOpen: (open) => {
        set({ isSidebarOpen: open });
      },
    }),
    {
      name: 'ui-storage',
      partialize: (state) => ({
        theme: state.theme,
        isSidebarOpen: state.isSidebarOpen,
      }),
    }
  )
);

