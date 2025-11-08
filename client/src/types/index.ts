/**
 * Type definitions for HearMeOut client
 */

// User types
export interface User {
  id: string;
  email: string;
  name?: string;
  preferences: UserPreferences;
}

export interface UserPreferences {
  fontSize: 'small' | 'medium' | 'large';
  contrast: 'normal' | 'high';
  signLanguage: 'none' | 'isl';
}

// Auth types
export interface AuthResponse {
  token: string;
  user: User;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest extends LoginRequest {
  name?: string;
}

// Meeting types
export interface Meeting {
  id?: string;
  meetingId: string;
  title: string;
  host: string;
  isPublic: boolean;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt?: Date | string;
}

export interface CreateMeetingRequest {
  title: string;
  isPublic?: boolean;
}

export interface CreateMeetingResponse {
  meeting: {
    id: string;
    meetingId: string;
    title: string;
    host: string;
    isActive: boolean;
    isPublic: boolean;
    createdAt: string;
  };
  joinToken: string;
  peerJoinToken: string;
}

export interface JoinMeetingRequest {
  meetingId?: string;
  joinToken?: string;
  name?: string;
}

export interface JoinMeetingResponse {
  meeting: {
    meetingId: string;
    title: string;
    isActive: boolean;
    isPublic: boolean;
  };
  peerJoinToken: string;
  participant: {
    name: string;
    role: 'host' | 'participant' | 'guest';
    muted: boolean;
    joinedAt: string;
  };
  iceServers: any[];
}

export interface Participant {
  id?: string; // socketId or user ID
  socketId?: string; // socket connection ID
  name: string;
  role: 'host' | 'participant' | 'guest';
  muted?: boolean; // Legacy field
  isMuted?: boolean; // Preferred field
  isVideoEnabled?: boolean;
  joinedAt?: Date | string;
}

// Consent types
export interface ConsentStatus {
  transcriptAllowed: boolean;
  recordingAllowed: boolean;
  shareTranscripts?: 'none' | 'host-only' | 'organization' | 'public';
  consentSource?: string;
}

export interface UpdateConsentRequest {
  transcriptAllowed?: boolean;
  recordingAllowed?: boolean;
  shareTranscripts?: 'none' | 'host-only' | 'organization' | 'public';
  consentSource?: string;
}

export interface SessionConsentRequest {
  meetingId: string;
  transcriptAllowed?: boolean;
  recordingAllowed?: boolean;
  consentSource?: string;
  name?: string;
}

// Caption types
export interface Caption {
  speakerId: string;
  text: string;
  timestamp: Date | string;
  type: 'speech' | 'sign';
  confidence?: number;
}

// Video tile types
export interface VideoTile {
  participantId: string;
  participantName: string;
  role: 'host' | 'participant' | 'guest';
  videoStream?: MediaStream;
  audioStream?: MediaStream;
  isMuted: boolean;
  isVideoEnabled: boolean;
  caption?: Caption;
  isScreenShare?: boolean;
}

// Chat message types
export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  message: string;
  timestamp: Date | string;
  type?: 'message' | 'system';
  isPrivate?: boolean;
  recipientId?: string | null;
  recipientName?: string | null;
}

// Meeting controls
export type MeetingControlAction = 'mute' | 'unmute' | 'end' | 'record_start' | 'record_stop';

export interface MeetingControlRequest {
  action: MeetingControlAction;
  targetParticipantId?: string;
}

// API Error types
export interface ApiError {
  error: string;
  message?: string;
  details?: any;
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface ErrorResponse {
  error: string;
  details?: ValidationError[];
}

// Pagination
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface MeetingsResponse {
  meetings: Meeting[];
  pagination: PaginationMeta;
}

// UI state types
export interface LoadingState {
  isLoading: boolean;
  error?: string | null;
}

export interface ModalState {
  isOpen: boolean;
  content?: React.ReactNode;
}

