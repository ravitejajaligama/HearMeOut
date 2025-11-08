/**
 * WebRTC service for managing peer-to-peer connections
 * Handles offers, answers, ICE candidates, and media streams
 */

import { meetingStore } from '../stores/meetingStore';

export interface PeerConnection {
  peerId: string;
  connection: RTCPeerConnection;
  audioTrack?: MediaStreamTrack;
  videoTrack?: MediaStreamTrack;
  combinedStream?: MediaStream; // Combined stream for all tracks from this peer
}

/**
 * WebRTC Manager Class
 * Manages all peer connections for a meeting
 */
class WebRTCService {
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private originalVideoTrack: MediaStreamTrack | null = null;
  private isScreenSharing: boolean = false;
  private peers: Map<string, PeerConnection> = new Map();
  private iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  private socket: any = null;
  private onTrackCallback?: (peerId: string, stream: MediaStream) => void;
  private onPeerConnected?: (peerId: string) => void;
  private onPeerDisconnected?: (peerId: string) => void;
  // Prevent duplicate offers
  private pendingOffers: Set<string> = new Set();
  private offerDebounceTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();

  /**
   * Initialize WebRTC service
   */
  initialize(socket: any, iceServers?: RTCIceServer[]): void {
    this.socket = socket;
    if (iceServers && iceServers.length > 0) {
      this.iceServers = iceServers;
    }

    // Setup socket event listeners
    this.setupSocketListeners();
  }

  /**
   * Setup socket listeners for signaling
   */
  private setupSocketListeners(): void {
    if (!this.socket) return;

    // Remove existing listeners to prevent duplicates
    this.socket.off('signal:offer');
    this.socket.off('signal:answer');
    this.socket.off('signal:ice');
    this.socket.off('participant:joined');
    this.socket.off('participant:left');

    this.socket.on('signal:offer', async (data: any) => {
      if (data.from && data.offer) {
        await this.handleOffer(data.from, data.offer);
      } else {
        console.warn('[WebRTC] Invalid offer data received:', data);
      }
    });

    this.socket.on('signal:answer', async (data: any) => {
      if (data.from && data.answer) {
        await this.handleAnswer(data.from, data.answer);
      } else {
        console.warn('[WebRTC] Invalid answer data received:', data);
      }
    });

    this.socket.on('signal:ice', async (data: any) => {
      if (data.from && data.candidate) {
        await this.handleIceCandidate(data.from, data.candidate);
      } else {
        console.warn('[WebRTC] Invalid ICE candidate data received:', data);
      }
    });

    this.socket.on('participant:joined', async (data: any) => {
      const peerId = data.socketId || data.from || data.peerId;
      if (peerId) {
        await this.handleParticipantJoined(peerId);
      } else {
        console.warn('[WebRTC] Invalid participant:joined data received:', data);
      }
    });

    this.socket.on('participant:left', async (data: any) => {
      const peerId = data.socketId || data.from || data.peerId;
      if (peerId) {
        await this.handleParticipantLeft(peerId);
      } else {
        console.warn('[WebRTC] Invalid participant:left data received:', data);
      }
    });
  }

  /**
   * Initialize local media stream
   */
  async initializeLocalStream(
    audio: boolean = true,
    video: boolean = true
  ): Promise<MediaStream> {
    try {
      const constraints: MediaStreamConstraints = {
        audio: audio
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : false,
        video: video
          ? {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30 },
            }
          : false,
      };

      this.localStream = await navigator.mediaDevices.getUserMedia(constraints);
      
      // Verify audio tracks were actually obtained
      const audioTracks = this.localStream.getAudioTracks();
      const videoTracks = this.localStream.getVideoTracks();
      
      console.log('Local stream initialized:', {
        audioRequested: audio,
        videoRequested: video,
        audioTracksObtained: audioTracks.length,
        videoTracksObtained: videoTracks.length,
        audioTrackDetails: audioTracks.map(t => ({
          id: t.id,
          enabled: t.enabled,
          readyState: t.readyState,
          muted: t.muted,
          label: t.label,
        })),
      });
      
      if (audio && audioTracks.length === 0) {
        console.error('WARNING: Audio was requested but no audio tracks were obtained!');
      }
      
      return this.localStream;
    } catch (error) {
      console.error('Error accessing media devices:', error);
      throw error;
    }
  }

  /**
   * Get local stream
   */
  getLocalStream(): MediaStream | null {
    return this.localStream;
  }

  /**
   * Create peer connection with optimized configuration
   */
  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection({ 
      iceServers: this.iceServers,
      // Optimize for low latency
      iceCandidatePoolSize: 10,
      // Bundle policy for faster connection
      bundlePolicy: 'max-bundle',
      // Reduce latency
      rtcpMuxPolicy: 'require'
    });
    
    // Set codec preferences for low latency
    const transceivers = pc.getTransceivers();
    transceivers.forEach((transceiver) => {
      if (transceiver.receiver.track?.kind === 'audio') {
        // Prefer Opus codec for low-latency audio
        const opusCodec = { mimeType: 'audio/opus' };
        if ('setCodecPreferences' in transceiver) {
          try {
            (transceiver as any).setCodecPreferences([opusCodec]);
          } catch (e) {
            // Ignore if not supported
          }
        }
      } else if (transceiver.receiver.track?.kind === 'video') {
        // Prefer VP8/VP9 for low-latency video
        const vp8Codec = { mimeType: 'video/VP8' };
        const vp9Codec = { mimeType: 'video/VP9' };
        if ('setCodecPreferences' in transceiver) {
          try {
            (transceiver as any).setCodecPreferences([vp8Codec, vp9Codec]);
          } catch (e) {
            // Ignore if not supported
          }
        }
      }
    });

    // Add local tracks if available
    if (this.localStream) {
      const audioTracks = this.localStream.getAudioTracks();
      const videoTracks = this.localStream.getVideoTracks();
      
      console.log(`Adding local tracks to peer ${peerId}:`, {
        audio: audioTracks.length,
        video: videoTracks.length,
        audioTracks: audioTracks.map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState })),
        videoTracks: videoTracks.map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState })),
      });
      
      this.localStream.getTracks().forEach((track) => {
        try {
          pc.addTrack(track, this.localStream!);
          console.log(`Added ${track.kind} track ${track.id} to peer ${peerId}`);
        } catch (error) {
          console.error(`Error adding ${track.kind} track to peer ${peerId}:`, error);
        }
      });
    } else {
      console.warn(`No local stream available when creating peer connection for ${peerId}`);
    }

    // Handle ICE candidates - send immediately for faster connection
    pc.onicecandidate = (event) => {
      if (event.candidate && this.socket && this.socket.connected) {
        // Send immediately without batching for lower latency
        this.socket.emit('signal:ice', {
          targetSocketId: peerId,
          candidate: event.candidate,
        }, (err?: Error) => {
          if (err) {
            console.warn(`Failed to send ICE candidate to ${peerId}:`, err);
          }
        });
      } else if (event.candidate === null) {
        // ICE gathering complete
        console.log(`ICE gathering complete for peer ${peerId}`);
      }
    };
    
    // Handle ICE connection state for faster feedback
    pc.oniceconnectionstatechange = () => {
      const state = pc.iceConnectionState;
      console.log(`Peer ${peerId} ICE connection state:`, state);
      
      if (state === 'connected' || state === 'completed') {
        // Connection established, trigger callback immediately
        this.onPeerConnected?.(peerId);
      } else if (state === 'failed' || state === 'disconnected') {
        // Handle reconnection if needed
        console.warn(`ICE connection ${state} for peer ${peerId}`);
      }
    };
    
    // Handle ICE gathering state
    pc.onicegatheringstatechange = () => {
      console.log(`Peer ${peerId} ICE gathering state:`, pc.iceGatheringState);
    };

    // Handle connection state changes
    pc.onconnectionstatechange = () => {
      console.log(`Peer ${peerId} connection state:`, pc.connectionState);
      
      if (pc.connectionState === 'connected') {
        this.onPeerConnected?.(peerId);
      } else if (
        ['disconnected', 'failed', 'closed'].includes(pc.connectionState)
      ) {
        this.onPeerDisconnected?.(peerId);
      }
    };

    // Handle incoming tracks
    pc.ontrack = (event) => {
      console.log(`Received track from ${peerId}:`, {
        kind: event.track.kind,
        trackId: event.track.id,
        enabled: event.track.enabled,
        readyState: event.track.readyState,
        muted: event.track.muted,
        streams: event.streams.length,
      });
      
      // Get or create combined stream for this peer
      let peer = this.peers.get(peerId);
      if (!peer) {
        // This shouldn't happen, but handle it gracefully
        console.warn(`Peer ${peerId} not found in peers map`);
        if (this.onTrackCallback) {
          this.onTrackCallback(peerId, event.streams[0]);
        }
        return;
      }
      
      // Store track reference
      if (event.track.kind === 'audio') {
        peer.audioTrack = event.track;
        console.log(`Stored audio track for peer ${peerId}:`, {
          id: event.track.id,
          enabled: event.track.enabled,
          readyState: event.track.readyState,
          muted: event.track.muted,
        });
      } else if (event.track.kind === 'video') {
        peer.videoTrack = event.track;
      }
      
      // Create or update combined stream
      if (!peer.combinedStream) {
        peer.combinedStream = new MediaStream();
        console.log(`Created new combined stream for peer ${peerId}`);
      }
      
      // Add track to combined stream if not already present
      const existingTrack = peer.combinedStream.getTracks().find(
        t => t.id === event.track.id
      );
      
      if (!existingTrack) {
        peer.combinedStream.addTrack(event.track);
        console.log(`Added ${event.track.kind} track to combined stream for peer ${peerId}. Stream now has:`, {
          totalTracks: peer.combinedStream.getTracks().length,
          audioTracks: peer.combinedStream.getAudioTracks().length,
          videoTracks: peer.combinedStream.getVideoTracks().length,
        });
      } else {
        console.log(`Track ${event.track.id} already in combined stream for peer ${peerId}`);
      }
      
      // Notify callback with combined stream
      // This triggers handleRemoteTrack which updates VideoTile
      if (this.onTrackCallback) {
        const audioTracks = peer.combinedStream.getAudioTracks();
        const videoTracks = peer.combinedStream.getVideoTracks();
        console.log(`Notifying onTrackCallback for ${peerId}:`, {
          totalTracks: peer.combinedStream.getTracks().length,
          audioTracks: audioTracks.length,
          videoTracks: videoTracks.length,
          audioTrackStates: audioTracks.map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState, muted: t.muted })),
        });
        this.onTrackCallback(peerId, peer.combinedStream);
      }
    };

    return pc;
  }

  /**
   * Handle participant joined event (debounced to prevent duplicates)
   */
  private async handleParticipantJoined(peerId: string): Promise<void> {
    // Skip if already have connection for this peer
    if (this.peers.has(peerId)) {
      const peer = this.peers.get(peerId);
      if (peer && (peer.connection.signalingState === 'stable' || 
                   peer.connection.signalingState === 'have-local-offer')) {
        console.log(`[WebRTC] Skipping duplicate offer for ${peerId} (already negotiating)`);
        return;
      }
    }

    // Debounce offer creation to prevent duplicates
    const existingTimer = this.offerDebounceTimers.get(peerId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(async () => {
      this.offerDebounceTimers.delete(peerId);
      // Only create offer if not already pending
      if (!this.pendingOffers.has(peerId)) {
        this.pendingOffers.add(peerId);
        try {
          await this.createOffer(peerId);
        } finally {
          // Remove from pending after a short delay to allow negotiation
          setTimeout(() => this.pendingOffers.delete(peerId), 2000);
        }
      }
    }, 100); // 100ms debounce

    this.offerDebounceTimers.set(peerId, timer);
  }

  /**
   * Handle participant left event
   */
  private async handleParticipantLeft(peerId: string): Promise<void> {
    this.removePeer(peerId);
  }

  /**
   * Create offer for peer
   */
  async createOffer(peerId: string): Promise<void> {
    if (!this.localStream) {
      console.warn('[WebRTC] No local stream available for creating offer');
      return;
    }

    // Skip if this is our own socket ID
    if (this.socket && peerId === this.socket.id) {
      console.log(`[WebRTC] Skipping offer to self (${peerId})`);
      return;
    }

    // Prevent duplicate offer creation
    const existingPeer = this.peers.get(peerId);
    if (existingPeer) {
      const signalingState = existingPeer.connection.signalingState;
      // If already have-local-offer or have-remote-offer, skip
      if (signalingState === 'have-local-offer' || signalingState === 'have-remote-offer') {
        console.log(`[WebRTC] Skipping duplicate offer for ${peerId} (state: ${signalingState})`);
        return;
      }
      
      // If connection is already established, skip
      if (existingPeer.connection.connectionState === 'connected' || 
          existingPeer.connection.connectionState === 'connecting') {
        console.log(`[WebRTC] Connection already ${existingPeer.connection.connectionState} for ${peerId}`);
        return;
      }
    }

    // Create or get peer connection
    let peer = this.peers.get(peerId);
    if (!peer) {
      console.log(`[WebRTC] Creating new peer connection for ${peerId}`);
      const pc = this.createPeerConnection(peerId);
      peer = {
        peerId,
        connection: pc,
      };
      this.peers.set(peerId, peer);
      console.log(`[WebRTC] Peer connection created. Total peers: ${this.peers.size}`);
    }

    try {
      // Verify we have local tracks before creating offer
      const localAudioTracks = this.localStream.getAudioTracks();
      const localVideoTracks = this.localStream.getVideoTracks();
      console.log(`[WebRTC] Creating offer for peer ${peerId}:`, {
        hasLocalStream: !!this.localStream,
        audioTracks: localAudioTracks.length,
        videoTracks: localVideoTracks.length,
        senders: peer.connection.getSenders().length,
        transceivers: peer.connection.getTransceivers().length,
        currentPeers: this.peers.size,
      });

      // Ensure local tracks are added to the connection
      const currentSenders = peer.connection.getSenders();
      const hasAudioSender = currentSenders.some(s => s.track?.kind === 'audio');
      const hasVideoSender = currentSenders.some(s => s.track?.kind === 'video');

      // Add missing tracks
      if (localAudioTracks.length > 0 && !hasAudioSender) {
        peer.connection.addTrack(localAudioTracks[0], this.localStream);
        console.log(`[WebRTC] Added audio track to peer ${peerId}`);
      }
      if (localVideoTracks.length > 0 && !hasVideoSender) {
        peer.connection.addTrack(localVideoTracks[0], this.localStream);
        console.log(`[WebRTC] Added video track to peer ${peerId}`);
      }

      // Create offer with optimized configuration for low latency
      const offer = await peer.connection.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });

      // Optimize SDP for low latency (modify SDP to prefer low-latency settings)
      if (offer.sdp) {
        // Replace with optimized SDP if possible
        let optimizedSdp = offer.sdp;
        
        // Prefer Opus with low latency configuration
        optimizedSdp = optimizedSdp.replace(
          /a=fmtp:(\d+) opus/g,
          (match, fmtp) => `a=fmtp:${fmtp} opus;maxplaybackrate=48000;minptime=10;useinbandfec=1;stereo=0;maxaveragebitrate=510000`
        );
        
        // Add low-latency flags to video codecs
        optimizedSdp = optimizedSdp.replace(
          /a=rtcp-fb:(\d+) goog-remb/g,
          'a=rtcp-fb:$1 goog-remb\na=rtcp-fb:$1 transport-cc'
        );
        
        offer.sdp = optimizedSdp;
      }

      // Log SDP to verify audio is included
      console.log(`[WebRTC] Offer SDP for peer ${peerId} (first 200 chars):`, offer.sdp?.substring(0, 200));
      if (offer.sdp) {
        const hasAudio = offer.sdp.includes('m=audio') || offer.sdp.includes('audio');
        const hasVideo = offer.sdp.includes('m=video') || offer.sdp.includes('video');
        console.log(`[WebRTC] Offer SDP contains:`, { audio: hasAudio, video: hasVideo });
      }

      await peer.connection.setLocalDescription(offer);

      // Send offer through socket immediately (non-blocking)
      if (this.socket && this.socket.connected) {
        this.socket.emit('signal:offer', {
          targetSocketId: peerId,
          offer: offer,
        });
        console.log(`[WebRTC] ✅ Sent offer to peer ${peerId}`);
      } else {
        console.warn(`[WebRTC] Cannot send offer - socket not connected`);
      }
    } catch (error) {
      console.error(`[WebRTC] Error creating offer for ${peerId}:`, error);
      // Remove peer on error to allow retry
      this.peers.delete(peerId);
    }
  }

  /**
   * Handle incoming offer
   */
  private async handleOffer(peerId: string, offer: RTCSessionDescriptionInit): Promise<void> {
    // Skip if this is our own socket ID
    if (this.socket && peerId === this.socket.id) {
      console.log(`[WebRTC] Skipping offer from self (${peerId})`);
      return;
    }

    // Create or get peer connection
    let peer = this.peers.get(peerId);
    if (!peer) {
      console.log(`[WebRTC] Creating new peer connection for incoming offer from ${peerId}`);
      const pc = this.createPeerConnection(peerId);
      peer = {
        peerId,
        connection: pc,
      };
      this.peers.set(peerId, peer);
      console.log(`[WebRTC] Peer connection created. Total peers: ${this.peers.size}`);
    }

    // Check if we're already in a signaling state that can't accept this offer
    const signalingState = peer.connection.signalingState;
    if (signalingState === 'have-local-offer') {
      console.log(`[WebRTC] Already have local offer, ignoring incoming offer from ${peerId}`);
      return;
    }

    try {
      console.log(`[WebRTC] Handling offer from peer ${peerId}:`, {
        offerType: offer.type,
        hasLocalStream: !!this.localStream,
        localAudioTracks: this.localStream?.getAudioTracks().length || 0,
        localVideoTracks: this.localStream?.getVideoTracks().length || 0,
        signalingState: peer.connection.signalingState,
        connectionState: peer.connection.connectionState,
      });

      // Ensure local tracks are added before setting remote description
      if (this.localStream) {
        const currentSenders = peer.connection.getSenders();
        const hasAudioSender = currentSenders.some(s => s.track?.kind === 'audio');
        const hasVideoSender = currentSenders.some(s => s.track?.kind === 'video');
        const localAudioTracks = this.localStream.getAudioTracks();
        const localVideoTracks = this.localStream.getVideoTracks();

        if (localAudioTracks.length > 0 && !hasAudioSender) {
          peer.connection.addTrack(localAudioTracks[0], this.localStream);
          console.log(`[WebRTC] Added audio track to peer ${peerId}`);
        }
        if (localVideoTracks.length > 0 && !hasVideoSender) {
          peer.connection.addTrack(localVideoTracks[0], this.localStream);
          console.log(`[WebRTC] Added video track to peer ${peerId}`);
        }
      }

      await peer.connection.setRemoteDescription(offer);
      
      // Create answer with optimized configuration
      const answer = await peer.connection.createAnswer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      
      // Optimize SDP for low latency (same as offer)
      if (answer.sdp) {
        let optimizedSdp = answer.sdp;
        
        optimizedSdp = optimizedSdp.replace(
          /a=fmtp:(\d+) opus/g,
          (match, fmtp) => `a=fmtp:${fmtp} opus;maxplaybackrate=48000;minptime=10;useinbandfec=1;stereo=0;maxaveragebitrate=510000`
        );
        
        optimizedSdp = optimizedSdp.replace(
          /a=rtcp-fb:(\d+) goog-remb/g,
          'a=rtcp-fb:$1 goog-remb\na=rtcp-fb:$1 transport-cc'
        );
        
        answer.sdp = optimizedSdp;
      }

      // Log SDP to verify audio is included
      console.log(`[WebRTC] Answer SDP for peer ${peerId} (first 200 chars):`, answer.sdp?.substring(0, 200));
      if (answer.sdp) {
        const hasAudio = answer.sdp.includes('m=audio') || answer.sdp.includes('audio');
        const hasVideo = answer.sdp.includes('m=video') || answer.sdp.includes('video');
        console.log(`[WebRTC] Answer SDP contains:`, { audio: hasAudio, video: hasVideo });
      }

      await peer.connection.setLocalDescription(answer);

      // Send answer through socket
      if (this.socket && this.socket.connected) {
        this.socket.emit('signal:answer', {
          targetSocketId: peerId,
          answer: answer,
        });
        console.log(`[WebRTC] ✅ Sent answer to peer ${peerId}`);
      } else {
        console.warn(`[WebRTC] Cannot send answer - socket not connected`);
      }
    } catch (error) {
      console.error(`[WebRTC] Error handling offer from ${peerId}:`, error);
      // Don't remove peer on error - allow retry
    }
  }

  /**
   * Handle incoming answer
   */
  private async handleAnswer(peerId: string, answer: RTCSessionDescriptionInit): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) {
      console.warn(`No peer connection found for ${peerId}`);
      return;
    }

    try {
      await peer.connection.setRemoteDescription(answer);
    } catch (error) {
      console.error('Error handling answer:', error);
    }
  }

  /**
   * Handle ICE candidate
   */
  private async handleIceCandidate(
    peerId: string,
    candidate: RTCIceCandidateInit
  ): Promise<void> {
    const peer = this.peers.get(peerId);
    if (!peer) {
      console.warn(`No peer connection found for ${peerId}`);
      return;
    }

    try {
      await peer.connection.addIceCandidate(candidate);
    } catch (error) {
      console.error('Error handling ICE candidate:', error);
    }
  }

  /**
   * Toggle local audio
   */
  async toggleAudio(enabled: boolean): Promise<void> {
    if (!this.localStream) {
      console.error('No local stream available');
      return;
    }

    let audioTracks = this.localStream.getAudioTracks();
    console.log('toggleAudio:', { enabled, trackCount: audioTracks.length, trackStates: audioTracks.map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState })) });
    
    // Check if we need to get a new audio track (only if no tracks exist or all are stopped)
    const needsNewTrack = enabled && (
      audioTracks.length === 0 || 
      audioTracks.every(t => t.readyState === 'ended')
    );
    
    if (needsNewTrack) {
      console.log('Getting new audio track...');
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({ 
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }
        });
        const newAudioTrack = newStream.getAudioTracks()[0];
        console.log('Got new audio track:', { id: newAudioTrack.id, enabled: newAudioTrack.enabled, readyState: newAudioTrack.readyState });
        
        // Remove old stopped tracks
        audioTracks.forEach((track) => {
          if (track.readyState === 'ended') {
            this.localStream!.removeTrack(track);
            track.stop();
          }
        });
        
        // Add the new track to local stream
        this.localStream.addTrack(newAudioTrack);
        
        // Replace track in all peer connections
        for (const peer of this.peers.values()) {
          // Find audio sender - check both by track kind and by track property
          const senders = peer.connection.getSenders();
          let audioSender = senders.find((s) => s.track && s.track.kind === 'audio');
          
          // If no sender with track, try to find by transceiver
          if (!audioSender) {
            const transceivers = peer.connection.getTransceivers();
            const audioTransceiver = transceivers.find((t) => t.sender.track?.kind === 'audio' || (!t.sender.track && t.receiver.track?.kind === 'audio'));
            if (audioTransceiver) {
              audioSender = audioTransceiver.sender;
            }
          }
          
          if (audioSender) {
            try {
              await audioSender.replaceTrack(newAudioTrack);
              console.log('Replaced audio track in peer:', peer.peerId);
            } catch (error) {
              console.error('Error replacing audio track in peer connection:', error);
              // Fallback: try adding track and renegotiating
              try {
                peer.connection.addTrack(newAudioTrack, this.localStream!);
                const offer = await peer.connection.createOffer();
                await peer.connection.setLocalDescription(offer);
                if (this.socket) {
                  this.socket.emit('signal:offer', {
                    targetSocketId: peer.peerId,
                    offer: offer,
                  });
                }
              } catch (fallbackError) {
                console.error('Error in fallback track addition:', fallbackError);
              }
            }
          } else {
            // If no sender exists, add the track and renegotiate
            try {
              peer.connection.addTrack(newAudioTrack, this.localStream!);
              const offer = await peer.connection.createOffer();
              await peer.connection.setLocalDescription(offer);
              if (this.socket) {
                this.socket.emit('signal:offer', {
                  targetSocketId: peer.peerId,
                  offer: offer,
                });
              }
              console.log('Added new audio track to peer:', peer.peerId);
            } catch (error) {
              console.error('Error creating offer for new audio track:', error);
            }
          }
        }
        
        audioTracks = [newAudioTrack];
      } catch (error) {
        console.error('Error getting audio track:', error);
        // If we can't get a new track, just try to enable existing ones if any are live
        audioTracks = this.localStream.getAudioTracks();
      }
    }

    // Enable/disable all audio tracks
    // IMPORTANT: Only set enabled if track is live - if it's ended, we need new track (handled above)
    let anyTrackEnabled = false;
    audioTracks.forEach((track) => {
      if (track.readyState === 'live') {
        const previousEnabled = track.enabled;
        track.enabled = enabled;
        anyTrackEnabled = true;
        console.log(`[WebRTC] Audio track ${track.id} ${enabled ? 'enabled' : 'disabled'} (was ${previousEnabled ? 'enabled' : 'disabled'})`);
        
        // Verify the change took effect
        if (track.enabled !== enabled) {
          console.error(`[WebRTC] Failed to set audio track enabled state! Track ${track.id}: expected ${enabled}, got ${track.enabled}`);
        } else {
          // Log successful state change for debugging
          console.log(`[WebRTC] ✓ Audio track ${track.id} state verified: enabled=${track.enabled}`);
        }
      } else {
        console.warn('[WebRTC] Audio track not live, cannot enable:', { id: track.id, readyState: track.readyState });
      }
    });

    if (enabled && !anyTrackEnabled && audioTracks.length > 0) {
      console.error('Failed to enable audio - no live tracks available');
      // Try to get a new track as fallback
      console.log('Attempting to get new audio track as fallback...');
      // This will be handled by calling toggleAudio again, but for now just return
      return;
    }

    // Update store
    const isMuted = !enabled;
    meetingStore.setState({ isMuted });

    // Broadcast mute state to all peers via socket
    if (this.socket) {
      this.socket.emit('participant:mute', {
        isMuted,
        socketId: this.socket.id,
      });
    }

    console.log(`Audio ${enabled ? 'enabled' : 'disabled'} successfully`);
  }

  /**
   * Toggle local video
   */
  async toggleVideo(enabled: boolean): Promise<void> {
    if (!this.localStream) {
      console.error('No local stream available');
      return;
    }

    let videoTracks = this.localStream.getVideoTracks();
    console.log('toggleVideo:', { enabled, trackCount: videoTracks.length, trackStates: videoTracks.map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState })) });
    
    // Check if we need to get a new video track (only if no tracks exist or all are stopped)
    const needsNewTrack = enabled && (
      videoTracks.length === 0 || 
      videoTracks.every(t => t.readyState === 'ended')
    );
    
    if (needsNewTrack) {
      console.log('Getting new video track...');
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({ 
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          }
        });
        const newVideoTrack = newStream.getVideoTracks()[0];
        console.log('Got new video track:', { id: newVideoTrack.id, enabled: newVideoTrack.enabled, readyState: newVideoTrack.readyState });
        
        // Remove old stopped tracks
        videoTracks.forEach((track) => {
          if (track.readyState === 'ended') {
            this.localStream!.removeTrack(track);
            track.stop();
          }
        });
        
        // Add the new track to local stream
        this.localStream.addTrack(newVideoTrack);
        
        // Replace track in all peer connections
        for (const peer of this.peers.values()) {
          // Find video sender - check both by track kind and by track property
          const senders = peer.connection.getSenders();
          let videoSender = senders.find((s) => s.track && s.track.kind === 'video');
          
          // If no sender with track, try to find by transceiver
          if (!videoSender) {
            const transceivers = peer.connection.getTransceivers();
            const videoTransceiver = transceivers.find((t) => t.sender.track?.kind === 'video' || (!t.sender.track && t.receiver.track?.kind === 'video'));
            if (videoTransceiver) {
              videoSender = videoTransceiver.sender;
            }
          }
          
          if (videoSender) {
            try {
              await videoSender.replaceTrack(newVideoTrack);
              console.log('Replaced video track in peer:', peer.peerId);
            } catch (error) {
              console.error('Error replacing video track in peer connection:', error);
              // Fallback: try adding track and renegotiating
              try {
                peer.connection.addTrack(newVideoTrack, this.localStream!);
                const offer = await peer.connection.createOffer();
                await peer.connection.setLocalDescription(offer);
                if (this.socket) {
                  this.socket.emit('signal:offer', {
                    targetSocketId: peer.peerId,
                    offer: offer,
                  });
                }
              } catch (fallbackError) {
                console.error('Error in fallback track addition:', fallbackError);
              }
            }
          } else {
            // If no sender exists, add the track and renegotiate
            try {
              peer.connection.addTrack(newVideoTrack, this.localStream!);
              const offer = await peer.connection.createOffer();
              await peer.connection.setLocalDescription(offer);
              if (this.socket) {
                this.socket.emit('signal:offer', {
                  targetSocketId: peer.peerId,
                  offer: offer,
                });
              }
              console.log('Added new video track to peer:', peer.peerId);
            } catch (error) {
              console.error('Error creating offer for new video track:', error);
            }
          }
        }
        
        videoTracks = [newVideoTrack];
      } catch (error) {
        console.error('Error getting video track:', error);
        // If we can't get a new track, just try to enable existing ones if any are live
        videoTracks = this.localStream.getVideoTracks();
      }
    }

    // Enable/disable all video tracks
    // IMPORTANT: Only set enabled if track is live - if it's ended, we need new track (handled above)
    let anyTrackEnabled = false;
    videoTracks.forEach((track) => {
      if (track.readyState === 'live') {
        const previousEnabled = track.enabled;
        track.enabled = enabled;
        anyTrackEnabled = true;
        console.log(`Video track ${track.id} ${enabled ? 'enabled' : 'disabled'} (was ${previousEnabled ? 'enabled' : 'disabled'})`);
        
        // Verify the change took effect
        if (track.enabled !== enabled) {
          console.error(`Failed to set video track enabled state! Track ${track.id}: expected ${enabled}, got ${track.enabled}`);
        }
      } else {
        console.warn('Video track not live, cannot enable:', { id: track.id, readyState: track.readyState });
      }
    });

    if (enabled && !anyTrackEnabled && videoTracks.length > 0) {
      console.error('Failed to enable video - no live tracks available');
      // Try to get a new track as fallback
      console.log('Attempting to get new video track as fallback...');
      return;
    }

    // Update store
    meetingStore.setState({ isVideoEnabled: enabled });

    // Broadcast video state to all peers via socket
    if (this.socket) {
      this.socket.emit('participant:video', {
        isVideoEnabled: enabled,
        socketId: this.socket.id,
      });
    }

    console.log(`Video ${enabled ? 'enabled' : 'disabled'} successfully`);
  }

  /**
   * Set callbacks
   */
  setCallbacks(callbacks: {
    onTrack?: (peerId: string, stream: MediaStream) => void;
    onPeerConnected?: (peerId: string) => void;
    onPeerDisconnected?: (peerId: string) => void;
  }): void {
    this.onTrackCallback = callbacks.onTrack;
    this.onPeerConnected = callbacks.onPeerConnected;
    this.onPeerDisconnected = callbacks.onPeerDisconnected;
  }

  /**
   * Remove peer
   */
  private removePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (peer) {
      peer.connection.close();
      this.peers.delete(peerId);
      console.log(`Removed peer: ${peerId}`);
    }
  }

  /**
   * Get all peer connections
   */
  getPeers(): Map<string, PeerConnection> {
    return this.peers;
  }

  /**
   * Get peer by ID
   */
  getPeer(peerId: string): PeerConnection | undefined {
    return this.peers.get(peerId);
  }

  /**
   * Start screen sharing
   */
  async startScreenShare(): Promise<void> {
    try {
      // Get screen stream
      this.screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        } as MediaTrackConstraints,
        audio: false, // Screen share typically doesn't include audio
      });

      const screenVideoTrack = this.screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) {
        throw new Error('No video track in screen stream');
      }

      // Store original video track if we have a local stream
      if (this.localStream) {
        const originalTracks = this.localStream.getVideoTracks();
        if (originalTracks.length > 0) {
          this.originalVideoTrack = originalTracks[0];
        }
      }

      // Replace video track in all peer connections
      for (const peer of this.peers.values()) {
        const senders = peer.connection.getSenders();
        const videoSender = senders.find((s) => s.track && s.track.kind === 'video');

        if (videoSender) {
          await videoSender.replaceTrack(screenVideoTrack);
          console.log(`Replaced video track with screen share for peer: ${peer.peerId}`);
        } else {
          // If no video sender exists, add the track
          if (this.localStream) {
            peer.connection.addTrack(screenVideoTrack, this.localStream);
            // Renegotiate
            const offer = await peer.connection.createOffer();
            await peer.connection.setLocalDescription(offer);
            if (this.socket) {
              this.socket.emit('signal:offer', {
                targetSocketId: peer.peerId,
                offer: offer,
              });
            }
          }
        }
      }

      // Replace track in local stream
      if (this.localStream && this.originalVideoTrack) {
        this.localStream.removeTrack(this.originalVideoTrack);
        this.localStream.addTrack(screenVideoTrack);
      }

      // Handle screen share end (user stops sharing via browser UI)
      screenVideoTrack.onended = async () => {
        console.log('Screen share ended by user');
        this.isScreenSharing = false;
        await this.stopScreenShare();
        // Notify store if available
        try {
          const { meetingStore } = await import('../stores/meetingStore');
          meetingStore.getState().setScreenSharing(false);
        } catch (error) {
          console.warn('Could not update store for screen share end:', error);
        }
      };

      this.isScreenSharing = true;
      if (this.socket) {
        this.socket.emit('screen-share:started', {
          presenterId: this.socket.id,
        });
      }
      console.log('Screen sharing started');
    } catch (error) {
      console.error('Error starting screen share:', error);
      throw error;
    }
  }

  /**
   * Stop screen sharing
   */
  async stopScreenShare(): Promise<void> {
    if (!this.isScreenSharing) {
      return;
    }

    try {
      // Stop screen stream
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((track) => {
          track.stop();
        });
        this.screenStream = null;
      }

      // Restore original video track if available
      if (this.originalVideoTrack && this.originalVideoTrack.readyState === 'live') {
        // Replace screen track with original video track in all peer connections
        for (const peer of this.peers.values()) {
          const senders = peer.connection.getSenders();
          const videoSender = senders.find((s) => s.track && s.track.kind === 'video');

          if (videoSender) {
            await videoSender.replaceTrack(this.originalVideoTrack);
            console.log(`Restored original video track for peer: ${peer.peerId}`);
          }
        }

        // Restore in local stream
        if (this.localStream) {
          const screenTracks = this.localStream.getVideoTracks().filter(
            (t) => t.id !== this.originalVideoTrack!.id
          );
          screenTracks.forEach((track) => {
            this.localStream!.removeTrack(track);
            track.stop();
          });
          if (!this.localStream.getVideoTracks().includes(this.originalVideoTrack)) {
            this.localStream.addTrack(this.originalVideoTrack);
          }
        }
      } else if (this.localStream) {
        // If original track is not available, remove screen tracks and reinitialize video
        const screenTracks = this.localStream.getVideoTracks();
        screenTracks.forEach((track) => {
          this.localStream!.removeTrack(track);
          track.stop();
        });

        // Get new video track
        try {
          const newStream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 30 },
            },
          });
          const newVideoTrack = newStream.getVideoTracks()[0];
          this.localStream.addTrack(newVideoTrack);

          // Replace in all peer connections
          for (const peer of this.peers.values()) {
            const senders = peer.connection.getSenders();
            const videoSender = senders.find((s) => s.track && s.track.kind === 'video');

            if (videoSender) {
              await videoSender.replaceTrack(newVideoTrack);
            }
          }
        } catch (error) {
          console.error('Error getting new video track after screen share:', error);
        }
      }

      this.originalVideoTrack = null;
      this.isScreenSharing = false;
      if (this.socket) {
        this.socket.emit('screen-share:stopped', {
          presenterId: this.socket.id,
        });
      }
      console.log('Screen sharing stopped');
    } catch (error) {
      console.error('Error stopping screen share:', error);
      throw error;
    }
  }

  /**
   * Check if currently screen sharing
   */
  getIsScreenSharing(): boolean {
    return this.isScreenSharing;
  }

  /**
   * Cleanup and disconnect
   */
  cleanup(): void {
    // Stop screen stream
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((track) => {
        track.stop();
      });
      this.screenStream = null;
    }

    // Stop local stream
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        track.stop();
      });
      this.localStream = null;
    }

    this.originalVideoTrack = null;
    this.isScreenSharing = false;

    // Close all peer connections
    this.peers.forEach((peer) => {
      peer.connection.close();
    });
    this.peers.clear();

    // Remove socket listeners
    if (this.socket) {
      this.socket.off('signal:offer');
      this.socket.off('signal:answer');
      this.socket.off('signal:ice');
      this.socket.off('participant:joined');
      this.socket.off('participant:left');
    }

    console.log('WebRTC service cleaned up');
  }
}

// Export singleton instance
export const webrtcService = new WebRTCService();
export default webrtcService;
