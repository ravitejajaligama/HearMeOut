import { apiGet, apiPost, apiPut } from './apiClient';
import { ConsentStatus, UpdateConsentRequest, SessionConsentRequest } from '@/types';

const API_BASE = '/consent';

/**
 * Get current user consent status
 */
export async function getConsent(meetingId?: string): Promise<{ consent: ConsentStatus }> {
  const url = meetingId ? `${API_BASE}/me?meetingId=${meetingId}` : `${API_BASE}/me`;
  return apiGet<{ consent: ConsentStatus }>(url);
}

/**
 * Update user consent defaults
 */
export async function updateConsent(data: UpdateConsentRequest): Promise<{ consent: ConsentStatus }> {
  return apiPut<{ consent: ConsentStatus }>(`${API_BASE}/me`, data);
}

/**
 * Set session-level consent for a meeting
 */
export async function setSessionConsent(data: SessionConsentRequest): Promise<any> {
  const { meetingId, ...consentData } = data;
  return apiPost(`${API_BASE}/meetings/${meetingId}`, consentData);
}

/**
 * Revoke consent globally
 */
export async function revokeConsent(scopes: string[], reason?: string): Promise<any> {
  return apiPost(`${API_BASE}/revoke`, { scopes, reason });
}

