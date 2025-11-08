import { create } from 'zustand';
import { Meeting, VideoTile, Participant, Caption, ChatMessage, ApiError } from '@/types';

interface MeetingState {
  // Current meeting state
  currentMeeting: Meeting | null;
  participants: Participant[];
  videoTiles: VideoTile[];
  captions: Caption[];
  chatMessages: ChatMessage[];
  unreadMessageCount: number;
  
  // Meeting list state
  meetings: Meeting[];
  meetingsLoading: boolean;
  meetingsError: string | null;

  // Current meeting UI state
  isMuted: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  isRecording: boolean;
  isCaptionEnabled: boolean;
  showChat: boolean;
  activeScreenShareParticipantId: string | null;
  
  // Meeting controls state
  controlsLoading: boolean;
  controlsError: string | null;

  // Actions
  setCurrentMeeting: (meeting: Meeting | null) => void;
  setParticipants: (participants: Participant[]) => void;
  addParticipant: (participant: Participant) => void;
  removeParticipant: (participantId: string) => void;
  updateParticipant: (participantId: string, updates: Partial<Participant>) => void;
  currentUserId: string | null;
  setCurrentUserId: (userId: string | null) => void;
  addCaption: (caption: Caption) => void;
  clearCaptions: () => void;
  addChatMessage: (message: ChatMessage) => void;
  incrementUnreadCount: () => void;
  resetUnreadCount: () => void;
  toggleChat: () => void;
  
  setMeetings: (meetings: Meeting[]) => void;
  setMeetingsLoading: (loading: boolean) => void;
  setMeetingsError: (error: string | null) => void;
  
  toggleMute: () => void;
  toggleVideo: () => void;
  setScreenSharing: (sharing: boolean) => void;
  setActiveScreenShareParticipantId: (participantId: string | null) => void;
  setRecording: (recording: boolean) => void;
  setCaptionEnabled: (enabled: boolean) => void;
  
  setControlsLoading: (loading: boolean) => void;
  setControlsError: (error: string | null) => void;
  
  resetMeeting: () => void;
}

/**
 * Meeting store for managing meeting state
 */
export const meetingStore = create<MeetingState>((set) => ({
  // Initial state
  currentMeeting: null,
  participants: [],
  videoTiles: [],
  captions: [],
  chatMessages: [],
  unreadMessageCount: 0,
  
  meetings: [],
  meetingsLoading: false,
  meetingsError: null,
  
  isMuted: false,
  isVideoEnabled: true,
  isScreenSharing: false,
  isRecording: false,
  isCaptionEnabled: true,
  showChat: false,
  activeScreenShareParticipantId: null,
  
  controlsLoading: false,
  controlsError: null,
  
  currentUserId: null,

  // Actions
  setCurrentMeeting: (meeting) => {
    set({ currentMeeting: meeting });
  },

  setParticipants: (participants) => {
    set({ participants });
  },

  addParticipant: (participant) => {
    set((state) => {
      const pAny = participant as any;
      const normalizedId = pAny.id || pAny.socketId;
      const normalizedSocketId = pAny.socketId || pAny.id;
  
      // Skip invalid participant data
      if (!normalizedId) {
        console.warn("[MeetingStore] Skipping participant with no id/socketId:", participant);
        return state;
      }
  
      // Normalize generic name detection
      const isGenericName = (name?: string) => {
        return (
          !name ||
          name.startsWith("Participant ") ||
          name.startsWith("Host ") ||
          name === "participant" ||
          name === "host"
        );
      };
  
      // Find if participant already exists in store
      const existingIndex = state.participants.findIndex((p) => {
        const existing = p as any;
        const existingId = existing.id || existing.socketId;
        const existingSocketId = existing.socketId || existing.id;
        return (
          normalizedId === existingId ||
          normalizedId === existingSocketId ||
          normalizedSocketId === existingId ||
          normalizedSocketId === existingSocketId
        );
      });
  
      if (existingIndex >= 0) {
        // ✅ Update existing participant
        const updatedParticipants = state.participants.map((p, i) => {
          if (i !== existingIndex) return p;
  
          const existing = p as any;
          const incomingName = pAny.name;
          const finalName =
            isGenericName(incomingName) && !isGenericName(existing.name)
              ? existing.name
              : incomingName || existing.name;
  
          const merged = {
            ...existing,
            ...participant,
            id: normalizedId,
            socketId: normalizedSocketId,
            name: finalName,
          };
  
          // Preserve joinedAt if already set
          if (!merged.joinedAt) merged.joinedAt = existing.joinedAt || new Date();
  
          return merged;
        });
  
        console.log(`[MeetingStore] Updated participant: ${normalizedId}`);
        return { participants: updatedParticipants };
      }
  
      // ✅ Add new participant (no duplicates)
      const cleanName =
        !isGenericName(pAny.name) && pAny.name
          ? pAny.name
          : pAny.role === "host"
          ? `Host ${normalizedId.substring(0, 8)}`
          : `Participant ${normalizedId.substring(0, 8)}`;
  
      const newParticipant = {
        ...participant,
        id: normalizedId,
        socketId: normalizedSocketId,
        name: cleanName,
        joinedAt: pAny.joinedAt || new Date(),
      };
  
      console.log(`[MeetingStore] Added new participant: ${cleanName} (${normalizedId})`);
      return { participants: [...state.participants, newParticipant] };
    });
  },
  
  removeParticipant: (participantId) => {
    set((state) => {
      // Normalize participantId for safe comparison
      const targetId = participantId?.trim?.() || participantId;
  
      const filtered = state.participants.filter((p) => {
        const pAny = p as any;
        const id = pAny.id || pAny.socketId;
        const socketId = pAny.socketId || pAny.id;
  
        // Remove if any ID or socketId matches the target
        const match =
          id === targetId ||
          socketId === targetId ||
          p.name === targetId;
  
        return !match; // keep only non-matching participants
      });
  
      if (filtered.length !== state.participants.length) {
        console.log(`[MeetingStore] Participant removed: ${participantId}`);
      } else {
        console.warn(`[MeetingStore] Tried to remove unknown participant: ${participantId}`);
      }
  
      return { participants: filtered };
    });
  },
  
  updateParticipant: (participantId, updates) => {
    set((state) => {
      const normalizedId = participantId;
      const updatedParticipants = state.participants.map((p) => {
        const pAny = p as any;
        const existingId = pAny.id || pAny.socketId;
        const existingSocketId = pAny.socketId || pAny.id;
  
        const isMatch =
          normalizedId === existingId ||
          normalizedId === existingSocketId ||
          normalizedId === p.name;
  
        if (!isMatch) return p;
  
        // Normalize name updates — don’t overwrite real names with generic placeholders
        const incomingName = updates.name;
        const isGeneric = (name?: string) =>
          !name ||
          name.startsWith("Participant ") ||
          name.startsWith("Host ") ||
          name === "participant" ||
          name === "host";
  
        const finalName =
          incomingName && !isGeneric(incomingName)
            ? incomingName
            : !isGeneric(p.name)
            ? p.name
            : incomingName || p.name;
  
        return {
          ...p,
          ...updates,
          name: finalName,
          id: existingId,
          socketId: existingSocketId,
        };
      });
  
      return { participants: updatedParticipants };
    });
  },
  

  setCurrentUserId: (userId) => {
    set({ currentUserId: userId });
  },

  addCaption: (caption) => {
    set((state) => ({
      captions: [...state.captions, caption],
    }));
  },

  clearCaptions: () => {
    set({ captions: [] });
  },

  addChatMessage: (message) => {
    set((state) => ({
      chatMessages: [...state.chatMessages, message],
    }));
  },

  incrementUnreadCount: () => {
    set((state) => ({
      unreadMessageCount: state.unreadMessageCount + 1,
    }));
  },

  resetUnreadCount: () => {
    set({ unreadMessageCount: 0 });
  },

  toggleChat: () => {
    set((state) => {
      const newShowChat = !state.showChat;
      // Reset unread count when opening chat
      if (newShowChat) {
        return { showChat: newShowChat, unreadMessageCount: 0 };
      }
      return { showChat: newShowChat };
    });
  },

  setMeetings: (meetings) => {
    set({ meetings });
  },

  setMeetingsLoading: (loading) => {
    set({ meetingsLoading: loading });
  },

  setMeetingsError: (error) => {
    set({ meetingsError: error });
  },

  toggleMute: () => {
    set((state) => ({ isMuted: !state.isMuted }));
  },

  toggleVideo: () => {
    set((state) => ({ isVideoEnabled: !state.isVideoEnabled }));
  },

  setScreenSharing: (sharing) => {
    set({ isScreenSharing: sharing });
  },

  setActiveScreenShareParticipantId: (participantId) => {
    set({ activeScreenShareParticipantId: participantId });
  },

  setRecording: (recording) => {
    set({ isRecording: recording });
  },

  setCaptionEnabled: (enabled) => {
    set({ isCaptionEnabled: enabled });
  },

  setControlsLoading: (loading) => {
    set({ controlsLoading: loading });
  },

  setControlsError: (error) => {
    set({ controlsError: error });
  },

  resetMeeting: () => {
    set({
      currentMeeting: null,
      participants: [],
      videoTiles: [],
      captions: [],
      chatMessages: [],
      unreadMessageCount: 0,
      isMuted: false,
      isVideoEnabled: true,
      isScreenSharing: false,
      isRecording: false,
      isCaptionEnabled: true,
      showChat: false,
      activeScreenShareParticipantId: null,
      controlsLoading: false,
      controlsError: null,
      currentUserId: null,
    });
  },
}));

