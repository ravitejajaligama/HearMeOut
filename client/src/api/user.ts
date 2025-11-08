import { apiGet, apiPut } from './apiClient';
import { User, UserPreferences } from '@/types';

const API_BASE = '/user';

/**
 * Get current user profile
 */
export async function getProfile(): Promise<{ user: User }> {
  return apiGet<{ user: User }>(`${API_BASE}/me`);
}

/**
 * Update user profile
 */
export async function updateProfile(data: { name?: string }): Promise<{ user: User }> {
  return apiPut<{ user: User }>(`${API_BASE}/profile`, data);
}

/**
 * Update user preferences
 */
export async function updatePreferences(data: Partial<UserPreferences>): Promise<{ user: User }> {
  return apiPut<{ user: User }>(`${API_BASE}/preferences`, data);
}

