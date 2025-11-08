import { io, Socket } from 'socket.io-client';

/**
 * Socket.IO service for real-time signaling
 */
class SocketService {
  private socket: Socket | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;

  /**
   * Initialize Socket.IO connection
   */
  connect(socketUrl: string, peerJoinToken: string): void {
    if (this.socket?.connected) {
      console.log('Socket already connected');
      return;
    }

    console.log('[Socket] Connecting to:', socketUrl);
    
    this.socket = io(socketUrl, {
      auth: {
        peerJoinToken,
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: 1000,
      // Allow self-signed certificates for HTTPS
      rejectUnauthorized: false,
    });

    this.setupEventHandlers();
  }

  /**
   * Setup event handlers
   */
  private setupEventHandlers(): void {
    if (!this.socket) return;

    // Connection events
    this.socket.on('connect', () => {
      console.log('Socket connected:', this.socket?.id);
      this.reconnectAttempts = 0;
    });

    this.socket.on('disconnect', (reason) => {
      console.log('Socket disconnected:', reason);
      if (reason === 'io server disconnect') {
        // Server initiated disconnect, don't reconnect
        this.socket?.disconnect();
      }
    });

    this.socket.on('connect_error', (error) => {
      console.error('Socket connection error:', error);
      this.reconnectAttempts++;
      if (this.reconnectAttempts >= this.maxReconnectAttempts) {
        console.error('Max reconnection attempts reached');
      }
    });

    // Signaling events (matching server event names)
    this.socket.on('signal:offer', (data: any) => {
      this.handleOffer(data);
    });

    this.socket.on('signal:answer', (data: any) => {
      this.handleAnswer(data);
    });

    this.socket.on('signal:ice', (data: any) => {
      this.handleIceCandidate(data);
    });

    // Meeting events
    this.socket.on('participant:joined', (data: any) => {
      this.handleParticipantJoined(data);
    });

    this.socket.on('participant:left', (data: any) => {
      this.handleParticipantLeft(data);
    });

    this.socket.on('participant:nameUpdated', (data: any) => {
      this.handleParticipantNameUpdated(data);
    });

    // Chat events
    this.socket.on('chat:message', (data: any) => {
      this.handleChatMessage(data);
    });

    // Caption events
    this.socket.on('chat:caption', (data: any) => {
      this.handleCaption(data);
    });

    // Meeting state events
    this.socket.on('meeting-state', (data: any) => {
      this.handleMeetingState(data);
    });

    this.socket.on('screen-share:state', (data: any) => {
      this.handleScreenShareState(data);
    });
  }

  /**
   * Send chat message
   */
  sendChatMessage(
    message: string,
    senderName: string,
    options?: { targetSocketId?: string; targetName?: string }
  ): void {
    this.socket?.emit('chat:message', {
      message,
      senderName,
      timestamp: new Date().toISOString(),
      targetSocketId: options?.targetSocketId,
      targetName: options?.targetName,
    });
  }

  /**
   * Send caption
   */
  sendCaption(speakerId: string, text: string, confidence: number, type?: 'speech' | 'sign'): void {
    this.socket?.emit('chat:caption', {
      speakerId,
      text,
      confidence,
      timestamp: new Date().toISOString(),
      type: type || 'speech',
    });
  }

  /**
   * Join meeting room (notify others)
   */
  joinRoom(): void {
    this.socket?.emit('participant:joined');
  }

  /**
   * Leave meeting room (notify others)
   */
  leaveRoom(): void {
    this.socket?.emit('participant:left');
  }

  /**
   * Event handlers (hookable via callbacks)
   */
  private handleOffer(data: any): void {
    console.log('Received offer:', data);
    this.onOffer?.(data);
  }

  private handleAnswer(data: any): void {
    console.log('Received answer:', data);
    this.onAnswer?.(data);
  }

  private handleIceCandidate(data: any): void {
    console.log('Received ICE candidate:', data);
    this.onIceCandidate?.(data);
  }

  private handleParticipantJoined(data: any): void {
    console.log('Participant joined:', data);
    this.onParticipantJoined?.(data);
  }

  private handleParticipantLeft(data: any): void {
    console.log('Participant left:', data);
    this.onParticipantLeft?.(data);
  }

  private handleParticipantNameUpdated(data: any): void {
    console.log('Participant name updated:', data);
    this.onParticipantNameUpdated?.(data);
  }

  private handleCaption(data: any): void {
    console.log('Received caption:', data);
    this.onCaption?.(data);
  }

  private handleChatMessage(data: any): void {
    console.log('Received chat message:', data);
    this.onChatMessage?.(data);
  }

  private handleMeetingState(data: any): void {
    console.log('Received meeting state:', data);
    this.onMeetingState?.(data);
  }

  private handleScreenShareState(data: any): void {
    console.log('Received screen share state:', data);
    this.onScreenShareState?.(data);
  }

  /**
   * Request meeting state
   */
  requestMeetingState(): void {
    this.socket?.emit('meeting-state:request');
  }

  /**
   * Update local participant name
   */
  setParticipantName(name: string): void {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) {
      return;
    }
    this.socket?.emit('setName', { name: trimmed });
  }

  // Callback properties for external handlers
  onOffer?: (data: any) => void;
  onAnswer?: (data: any) => void;
  onIceCandidate?: (data: any) => void;
  onParticipantJoined?: (data: any) => void;
  onParticipantLeft?: (data: any) => void;
  onCaption?: (data: any) => void;
  onChatMessage?: (data: any) => void;
  onMeetingState?: (data: any) => void;
  onScreenShareState?: (data: any) => void;
  onParticipantNameUpdated?: (data: any) => void;

  /**
   * Disconnect socket
   */
  disconnect(): void {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
  }

  /**
   * Get socket instance
   */
  getSocket(): Socket | null {
    return this.socket;
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.socket?.connected || false;
  }
}

// Export singleton instance
export const socketService = new SocketService();
export default socketService;

