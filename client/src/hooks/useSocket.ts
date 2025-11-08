import { useEffect, useCallback } from 'react';
import socketService from '../services/socket';

/**
 * Hook for Socket.IO connection management
 */
export const useSocket = (
  meetingId: string,
  peerJoinToken: string,
  enabled: boolean = true
) => {
  // Connect on mount
  useEffect(() => {
    if (enabled && peerJoinToken) {
      // Use the same base URL as API but remove /api prefix for socket connection
      // Determine socket URL - use HTTPS if current page is HTTPS
      let socketUrl = import.meta.env.VITE_API_URL || '';
      if (!socketUrl) {
        // Use current hostname instead of localhost - allows connection from other devices
        const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
        const hostname = window.location.hostname;
        const devPorts = new Set(['5173', '5174', '5175']);
        const isLocalHost = ['localhost', '127.0.0.1', '::1'].includes(hostname);
        let port = window.location.port;

        if (!port || devPorts.has(port)) {
          port = isLocalHost ? '4000' : '';
        }

        const hostWithPort = port ? `${hostname}:${port}` : hostname;
        socketUrl = `${protocol}://${hostWithPort}`;
      } else if (window.location.protocol === 'https:' && socketUrl.startsWith('http://')) {
        socketUrl = socketUrl.replace('http://', 'https://');
      }
      // If VITE_API_URL includes /api, remove it for socket (socket connects directly to server)
      if (socketUrl.includes('/api')) {
        socketUrl = socketUrl.replace('/api', '');
      }
      // If VITE_API_URL is relative (/api), use the current origin
      if (socketUrl.startsWith('/')) {
        socketUrl = window.location.origin;
      }
      socketService.connect(socketUrl, peerJoinToken);
    }

    // Cleanup on unmount
    return () => {
      if (enabled) {
        socketService.disconnect();
      }
    };
  }, [meetingId, peerJoinToken, enabled]);

  // Note: WebRTC signaling is now handled by webrtcService
  // This hook is kept for backward compatibility
  
  return {
    socket: socketService.getSocket(),
    isConnected: socketService.isConnected(),
  };
};

