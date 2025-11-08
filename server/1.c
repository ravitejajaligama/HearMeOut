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
      let port = location.port;

      const devPorts = new Set(['5173', '5174', '5175']);
      if (!port || devPorts.has(port)) {
        port = '4000';
      }

      return `${protocol}//${hostname}:${port}`;
    } catch (error) {
      console.warn('[apiClient] Unable to derive baseURL from window.location:', error);
    }
  }

  return '/api';
})();

apiClient.interceptors.request.use(
  (config) => {
    const token = getAuthToken();

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      delete config.headers.Authorization;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);
