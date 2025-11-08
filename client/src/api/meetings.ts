import { apiPost, apiGet, apiDelete } from './apiClient';
import {
  CreateMeetingRequest,
  CreateMeetingResponse,
  JoinMeetingRequest,
  JoinMeetingResponse,
  Meeting,
  PaginatedResponse,
  MeetingControlRequest,
  Participant,
  MeetingsResponse,
} from '@/types';

const API_BASE = '/meetings';

/**
 * Create a new meeting
 */
export async function createMeeting(data: CreateMeetingRequest): Promise<CreateMeetingResponse> {
  return apiPost<CreateMeetingResponse>(`${API_BASE}/create`, data);
}

/**
 * Join a meeting
 */
export async function joinMeeting(
  meetingId: string,
  data: JoinMeetingRequest
): Promise<JoinMeetingResponse> {
  return apiPost<JoinMeetingResponse>(`${API_BASE}/${meetingId}/join`, data);
}

/**
 * Get user's meetings
 */
export async function getMeetings(
  page: number = 1,
  limit: number = 10
): Promise<MeetingsResponse> {
  return apiGet<MeetingsResponse>(`${API_BASE}?page=${page}&limit=${limit}`);
}

/**
 * Get meeting participants
 */
export async function getParticipants(meetingId: string): Promise<{ participants: Participant[] }> {
  return apiGet<{ participants: Participant[] }>(`${API_BASE}/${meetingId}/participants`);
}

/**
 * Get meeting status
 */
export async function getMeetingStatus(meetingId: string): Promise<any> {
  return apiGet(`${API_BASE}/${meetingId}/status`);
}

/**
 * Meeting controls (mute, unmute, end, record)
 */
export async function meetingControls(
  meetingId: string,
  data: MeetingControlRequest
): Promise<any> {
  return apiPost(`${API_BASE}/${meetingId}/controls`, data);
}

/**
 * Delete/End meeting
 */
export async function deleteMeeting(meetingId: string): Promise<void> {
  return apiDelete(`${API_BASE}/${meetingId}`);
}

