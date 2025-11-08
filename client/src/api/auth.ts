import { apiPost } from './apiClient';
import { AuthResponse, LoginRequest, RegisterRequest, User } from '@/types';

const API_BASE = '/auth';

/**
 * Login user
 */
export async function login(credentials: LoginRequest): Promise<AuthResponse> {
  return apiPost<AuthResponse>(`${API_BASE}/login`, credentials);
}

/**
 * Register new user
 */
export async function register(userData: RegisterRequest): Promise<AuthResponse> {
  return apiPost<AuthResponse>(`${API_BASE}/register`, userData);
}

/**
 * Fetch current user profile
 */
export async function getMe(): Promise<{ user: User }> {
  const apiGet = (await import('./apiClient')).apiGet;
  return apiGet<{ user: User }>('/user/me');
}

/**
 * Logout (handled by auth store)
 */
export function logout(): void {
  // Logout is handled by authStore
}

