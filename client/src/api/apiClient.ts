import axios, { AxiosInstance, AxiosError, AxiosRequestConfig, AxiosResponse } from 'axios';
import { ApiError, ErrorResponse } from '@/types';
import { authStore } from '@/stores/authStore';

/**
 * Create axios instance with base configuration
 */
const resolvedBaseURL = (() => {
  const envUrl = import.meta.env.VITE_API_URL?.trim();
  if (envUrl) {
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(envUrl, window.location.origin);
        const pageProtocol = window.location.protocol;

        if (pageProtocol === 'https:' && url.protocol !== 'https:') {
          url.protocol = 'https:';
          if (!url.port) {
            url.port = '4000';
          }
        }

        return url.toString().replace(/\/$/, '');
      } catch (error) {
        console.warn('[apiClient] Unable to normalize VITE_API_URL, falling back as-is:', error);
      }
    }

    return envUrl;
  }

  if (typeof window !== 'undefined') {
    try {
      const location = window.location;
      const protocol = location.protocol === 'http:' ? 'http:' : 'https:';
      const hostname = location.hostname;
      const port = location.port;
      const devPorts = new Set(['5173', '5174', '5175', '4173']);
      const fallbackPort = import.meta.env.VITE_DEV_API_PORT?.trim() || '4000';
      const isDevPort = !port || devPorts.has(port);
      const hostWithPort = isDevPort ? `${hostname}:${fallbackPort}` : port ? `${hostname}:${port}` : hostname;
      const base = `${protocol}//${hostWithPort}`;

      if (import.meta.env.DEV) {
        console.log('[apiClient] Derived baseURL from window.location:', {
          hostname,
          port,
          isDevPort,
          fallbackPort,
          base,
        });
      }

      return isDevPort ? base : `${base}/api`;
    } catch (error) {
      console.warn('[apiClient] Unable to derive baseURL from window.location:', error);
    }
  }

  return '/api';
})();

const apiClient: AxiosInstance = axios.create({
  baseURL: resolvedBaseURL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000, // 30 seconds
});

// Log base URL for debugging
if (import.meta.env.DEV) {
  console.log('API Client initialized with baseURL:', resolvedBaseURL);
}

/**
 * Helper function to get token from store or localStorage
 * This ensures token is always retrieved correctly even if store hasn't rehydrated
 */
function getAuthToken(): string | null {
  // Try store first (will work after rehydration)
  let token = authStore.getState().token;
  
  if (import.meta.env.DEV) {
    console.log('[getAuthToken] Store check:', { hasToken: !!token });
  }
  
  // If not in store, check localStorage directly (Zustand persist format)
  if (!token) {
    try {
      const stored = localStorage.getItem('auth-storage');
      if (import.meta.env.DEV) {
        console.log('[getAuthToken] localStorage check:', { hasStored: !!stored });
      }
      
      if (stored) {
        const parsed = JSON.parse(stored);
        // Zustand persist v4 with partialize stores as: { state: { token, user }, version: X }
        // Check both possible formats
        token = parsed?.state?.token || parsed?.token || null;
        
        if (import.meta.env.DEV) {
          console.log('[getAuthToken] Parsed localStorage:', {
            hasState: !!parsed?.state,
            hasToken: !!parsed?.token,
            foundToken: !!token,
            tokenLength: token?.length,
            storageKeys: Object.keys(parsed),
            parsedStructure: parsed,
          });
        }
      } else {
        if (import.meta.env.DEV) {
          console.warn('[getAuthToken] No auth-storage in localStorage');
        }
      }
    } catch (e) {
      if (import.meta.env.DEV) {
        console.error('[getAuthToken] Error reading token from localStorage:', e);
      }
    }
  }
  
  return token;
}

/**
 * Request interceptor: Add auth token
 */
apiClient.interceptors.request.use(
  (config) => {
    const token = getAuthToken();
    
    // Always set Authorization header if token exists
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
      
      if (import.meta.env.DEV) {
        console.log('[API Request] Token attached:', {
          method: config.method?.toUpperCase(),
          url: config.url,
          headerSet: !!config.headers.Authorization,
          tokenPreview: token.substring(0, 20) + '...',
        });
      }
    } else {
      // Explicitly remove Authorization header if no token
      delete config.headers.Authorization;
      
      if (import.meta.env.DEV) {
        console.warn('[API Request] No token available:', {
          method: config.method?.toUpperCase(),
          url: config.url,
          isAuthEndpoint: config.url?.includes('/auth/'),
        });
      }
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

/**
 * Response interceptor: Handle errors globally
 */
apiClient.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError<ErrorResponse>) => {
    // Log error details for debugging
    console.error('API Request Error:', {
      url: error.config?.url,
      method: error.config?.method,
      baseURL: error.config?.baseURL,
      code: error.code,
      message: error.message,
      status: error.response?.status,
      responseData: error.response?.data,
    });

    // Handle timeout errors specifically
    if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
      const timeoutError: ApiError & { code?: string } = {
        error: 'Request timeout',
        message: 'The request took too long to complete. Please check your connection and try again.',
        details: { code: error.code, timeout: error.config?.timeout },
        code: error.code, // Preserve error code for authStore handling
      };
      return Promise.reject(timeoutError);
    }

    // Handle network errors (server not reachable)
    if (error.code === 'ECONNREFUSED' || error.code === 'ERR_NETWORK' || (!error.response && error.request)) {
      const networkError: ApiError & { code?: string } = {
        error: 'Network error',
        message: 'Cannot connect to server. Please ensure the backend is running and accessible.',
        details: { code: error.code, message: error.message },
        code: error.code, // Preserve error code for authStore handling
      };
      return Promise.reject(networkError);
    }

    // Handle 401 Unauthorized - token expired or invalid
    if (error.response?.status === 401) {
      // Don't handle 401 errors on auth endpoints (login/register)
      const isAuthEndpoint = error.config?.url?.includes('/auth/');
      
      if (!isAuthEndpoint) {
        const currentToken = authStore.getState().token;
        const hadToken = !!currentToken;
        
        console.warn('401 Unauthorized:', {
          url: error.config?.url,
          hadToken,
          tokenPreview: hadToken ? `${currentToken.substring(0, 20)}...` : 'none',
        });
        
        // Only clear auth and redirect if we actually had a token
        // This means we were authenticated but the token is now invalid/expired
        if (hadToken) {
          console.warn('Token was present but invalid - clearing auth state');
          
          // Clear auth state
          authStore.getState().logout();
          
          // Use setTimeout to allow component error handling first, then redirect
          setTimeout(() => {
            // Only redirect if we're still not on login/register pages
            if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
              window.location.href = '/login';
            }
          }, 100);
        } else {
          // No token was present - this might be an error in how the token is retrieved
          console.error('401 Unauthorized but no token found in store. Request config:', {
            url: error.config?.url,
            headers: error.config?.headers,
          });
        }
      }
    }

    // Extract error message
    const errorMessage = error.response?.data?.error || error.message || 'An error occurred';
    const details = error.response?.data?.details;
    
    // Create standardized error object
    const apiError: ApiError = {
      error: errorMessage,
      message: (error as any).response?.data?.message,
      details: details,
    };

    return Promise.reject(apiError);
  }
);

/**
 * Generic API request wrapper
 */
export async function apiRequest<T>(
  config: AxiosRequestConfig
): Promise<T> {
  try {
    const response = await apiClient.request<T>(config);
    return response.data;
  } catch (error) {
    throw error;
  }
}

/**
 * GET request
 */
export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return apiRequest<T>({ ...config, method: 'GET', url });
}

/**
 * POST request
 */
export async function apiPost<T>(
  url: string,
  data?: any,
  config?: AxiosRequestConfig
): Promise<T> {
  return apiRequest<T>({ ...config, method: 'POST', url, data });
}

/**
 * PUT request
 */
export async function apiPut<T>(
  url: string,
  data?: any,
  config?: AxiosRequestConfig
): Promise<T> {
  return apiRequest<T>({ ...config, method: 'PUT', url, data });
}

/**
 * PATCH request
 */
export async function apiPatch<T>(
  url: string,
  data?: any,
  config?: AxiosRequestConfig
): Promise<T> {
  return apiRequest<T>({ ...config, method: 'PATCH', url, data });
}

/**
 * DELETE request
 */
export async function apiDelete<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return apiRequest<T>({ ...config, method: 'DELETE', url });
}

export default apiClient;

