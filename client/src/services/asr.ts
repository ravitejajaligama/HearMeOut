/**
 * Frontend ASR (Automatic Speech Recognition) Service
 * Captures audio from microphone using Web Speech API or streams to backend
 */

import socketService from './socket';
import webrtcService from './webrtc';
import { meetingStore } from '../stores/meetingStore';

export interface TranscriptionEvent {
  speakerId: string;
  text: string;
  confidence: number;
  isFinal: boolean;
  timestamp: string;
}

/**
 * ASR Service Class
 * Handles audio capture and transcription using Web Speech API as primary,
 * with optional backend streaming fallback
 */
class ASRAudioCaptureService {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private recognition: any = null; // SpeechRecognition or webkitSpeechRecognition
  private isStreaming: boolean = false;
  private isInitialized: boolean = false;
  private onTranscriptionCallback?: (transcription: TranscriptionEvent) => void;
  private socket: any = null;
  private bufferSize: number = 4096;
  private useWebSpeechAPI: boolean = false;
  private speechSupported: boolean = false;
  private restartTimeout: ReturnType<typeof setTimeout> | null = null;
  private isRestarting: boolean = false;
  private consecutiveAborts: number = 0;
  private lastAbortTime: number = 0;
  private intentionallyStopped: boolean = false;
  private abortHistory: number[] = []; // Track abort timestamps for better pattern detection
  private minRestartInterval: number = 3000; // Minimum time between restart attempts (ms)
  // Remote stream processors: Map of peerId -> { audioContext, processor, source }
  private remoteStreamProcessors: Map<string, {
    audioContext: AudioContext;
    processor: ScriptProcessorNode;
    source: MediaStreamAudioSourceNode;
  }> = new Map();

  /**
   * Initialize ASR audio capture
   */
  async initialize(): Promise<void> {
    // Prevent double initialization
    if (this.isInitialized) {
      console.log('[ASR] Already initialized, skipping');
      return;
    }

    try {
      // Check for Web Speech API support (Chrome, Edge, Safari)
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      this.speechSupported = !!SpeechRecognition;

      if (this.speechSupported) {
        console.log('✓ Using browser-native Web Speech API for ASR');
        this.useWebSpeechAPI = true;
        this.initializeWebSpeechAPI();
      } else {
        console.log('✓ Web Speech API not available, using backend ASR streaming');
        this.useWebSpeechAPI = false;
        await this.initializeBackendStreaming();
      }

      // Setup socket for streaming
      this.socket = socketService.getSocket();

      this.isInitialized = true;
      console.log('✓ ASR audio capture initialized');
    } catch (error) {
      console.error('Failed to initialize ASR audio capture:', error);
      this.isInitialized = false;
      throw error;
    }
  }

  /**
   * Initialize Web Speech API (browser-native)
   */
  private initializeWebSpeechAPI(): void {
    try {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      
      if (!SpeechRecognition) {
        console.error('❌ SpeechRecognition not available in this browser');
        return;
      }
      
      console.log('✓ Creating SpeechRecognition instance');
      this.recognition = new SpeechRecognition();
      
      // Configure recognition
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'en-US';
      this.recognition.maxAlternatives = 1;

      // Set up event handlers
      this.recognition.onresult = (event: any) => {
        // CRITICAL: Check if user is muted - don't process results when muted
        try {
          const isMuted = meetingStore.getState().isMuted;
          if (isMuted) {
            // User is muted, ignore speech recognition results
            console.log('[ASR] Ignoring speech result - user is muted');
            return;
          }
        } catch (error) {
          // If we can't check mute state, continue processing (fail open)
          console.warn('[ASR] Could not check mute state, continuing speech recognition');
        }

        console.log('[ASR] Speech result received:', event);
        let interimTranscript = '';
        let finalTranscript = '';
        
        for (let i = event.resultIndex; i < event.results.length; i++) {
          // DEFENSIVE: Check if result structure is valid
          if (!event.results[i] || !event.results[i][0]) {
            console.warn('[ASR] Invalid result structure:', event.results[i]);
            continue;
          }

          const transcript = event.results[i][0].transcript;
          // Validate transcript before using
          if (!transcript || typeof transcript !== 'string') {
            console.warn('[ASR] Invalid transcript in result:', transcript);
            continue;
          }

          if (event.results[i].isFinal) {
            finalTranscript += transcript;
          } else {
            interimTranscript += transcript;
          }
        }

        // OPTIMIZED: Use interim results for INSTANT display, final results for broadcasting
        // Send interim results immediately for real-time captions
        const textToDisplay = finalTranscript || interimTranscript;
        
        // DEFENSIVE: Validate transcript before processing
        if (!textToDisplay || typeof textToDisplay !== 'string') {
          return;
        }

        const text = textToDisplay.trim();
        if (!text || text.length === 0) {
          return;
        }

        const isFinal = !!finalTranscript;
        
        // INSTANT CAPTION UPDATE: Call callback immediately for both interim and final
        if (this.onTranscriptionCallback && text) {
          // Use requestAnimationFrame for non-blocking UI update
          requestAnimationFrame(() => {
            this.onTranscriptionCallback!({
              speakerId: 'local',
              text: text,
              confidence: 0.85,
              isFinal: isFinal,
              timestamp: new Date().toISOString(),
            });
          });
        }

        // Broadcast final results to other participants
        if (isFinal && text && this.socket && this.socket.connected) {
            // Use socket.id as speakerId instead of 'local' for multi-user support
            const speakerId = this.socket.id || 'local';
            console.log('[ASR] Broadcasting transcription to others via socket');
            console.log('[ASR] Socket connected:', this.socket.connected);
            console.log('[ASR] Socket ID (speakerId):', speakerId);
            
            // Validate before broadcasting
            if (!speakerId || !text || text.trim().length === 0) {
              console.warn('[ASR] Invalid caption data, skipping broadcast:', { speakerId, text });
              return;
            }

            const captionData = {
              speakerId: speakerId,
              text: text,
              confidence: 0.85,
              timestamp: new Date().toISOString(),
              type: 'speech',
            };
            console.log('[ASR] Emitting chat:caption with data:', captionData);
            this.socket.emit('chat:caption', captionData);
            console.log('[ASR] ✓ Caption broadcast sent');
          } else if (isFinal && text && (!this.socket || !this.socket.connected)) {
            console.warn('[ASR] ⚠️ Cannot broadcast: socket not available', { hasSocket: !!this.socket, connected: this.socket?.connected });
          }
      };

      this.recognition.onerror = (event: any) => {
        const errorType = event.error || 'unknown';
        
        // Common errors:
        // - 'no-speech': No speech detected
        // - 'audio-capture': Audio capture failed
        // - 'not-allowed': Permission denied
        // - 'aborted': Recognition aborted (expected during normal operation)
        // - 'network': Network error
        
        // Don't log 'aborted' as error - it's expected when recognition stops
        // Track consecutive aborts to prevent restart loops
        if (errorType === 'aborted') {
          const now = Date.now();
          
          // Track abort history (keep last 10 aborts, older than 30s are removed)
          this.abortHistory = this.abortHistory.filter(time => now - time < 30000);
          this.abortHistory.push(now);
          
          // Count recent aborts (within last 10 seconds)
          const recentAborts = this.abortHistory.filter(time => now - time < 10000).length;
          
          // If we had an abort recently (within 5 seconds), increment counter
          if (now - this.lastAbortTime < 5000) {
            this.consecutiveAborts++;
          } else {
            // Reset counter if enough time has passed
            this.consecutiveAborts = 1;
          }
          this.lastAbortTime = now;
          
          // If we have too many consecutive aborts OR too many recent aborts, try backend fallback
          // This handles both rapid consecutive aborts and frequent aborts over time
          if (this.consecutiveAborts >= 3 || recentAborts >= 5) {
            console.warn(`[ASR] Too many aborts (consecutive: ${this.consecutiveAborts}, recent: ${recentAborts}), detecting microphone conflict.`);
            
            // Try to fallback to backend streaming if Web Speech API is failing
            // Note: Backend streaming requires backend ASR service configured
            if (this.useWebSpeechAPI) {
              console.log('[ASR] Web Speech API conflicts detected. For best results with multiple instances on same device:');
              console.log('[ASR]   1. Use separate devices for each participant (recommended)');
              console.log('[ASR]   2. Or ensure only one instance has microphone active at a time');
              console.log('[ASR]   3. Or configure backend Google Cloud ASR for fallback support');
              this.isStreaming = false;
            } else {
              // Already using backend or backend not available
              console.warn('[ASR] Pausing restart attempts due to microphone conflicts.');
              this.isStreaming = false;
            }
            
            this.consecutiveAborts = 0; // Reset counter
            this.abortHistory = []; // Clear history
          } else {
            console.log(`[ASR] Recognition aborted (consecutive: ${this.consecutiveAborts}/3, recent: ${recentAborts}/5) - will restart if needed`);
          }
          
          this.isRestarting = false;
          if (this.restartTimeout) {
            clearTimeout(this.restartTimeout);
            this.restartTimeout = null;
          }
          return; // Don't treat as error
        } else {
          // Reset abort counter on other errors
          this.consecutiveAborts = 0;
          this.abortHistory = [];
          console.error('[ASR] Speech recognition error:', errorType);
        }

        if (errorType === 'not-allowed') {
          console.error('[ASR] ❌ Microphone permission denied!');
          this.isStreaming = false; // Stop trying
        } else if (errorType === 'audio-capture') {
          console.error('[ASR] ❌ Audio capture failed!');
          this.isStreaming = false; // Stop trying
        } else if (errorType === 'network') {
          console.log('[ASR] Network error, will retry if still streaming...');
          // Don't auto-retry immediately - let the onend handler manage restarts
        } else {
          // Log other errors but don't spam
          if (errorType !== 'no-speech') {
            console.warn('[ASR] Unexpected error type:', errorType);
          }
        }
      };

      this.recognition.onstart = () => {
        console.log('[ASR] ✓ Speech recognition started');
        // Reset abort counter on successful start (but keep some history for pattern detection)
        // Only reset if we've been stable for a bit (recognition lasted more than 5 seconds)
        const now = Date.now();
        if (now - this.lastAbortTime > 5000) {
          this.consecutiveAborts = 0;
          // Keep abort history but mark that we've recovered
          this.abortHistory = this.abortHistory.filter(time => now - time < 10000);
        }
        this.isRestarting = false;
      };

      this.recognition.onend = () => {
        console.log('[ASR] Speech recognition ended');
        
        // Don't restart if we intentionally stopped it
        if (this.intentionallyStopped) {
          console.log('[ASR] Skipping restart - intentionally stopped');
          this.intentionallyStopped = false;
          return;
        }
        
        // CRITICAL: Don't restart if user is muted
        try {
          const isMuted = meetingStore.getState().isMuted;
          if (isMuted) {
            console.log('[ASR] Skipping restart - user is muted');
            return;
          }
        } catch (error) {
          console.warn('[ASR] Could not check mute state, proceeding with restart check');
        }
        
        // Don't restart if we've had too many aborts
        const now = Date.now();
        const recentAborts = this.abortHistory.filter(time => now - time < 10000).length;
        
        if (this.consecutiveAborts >= 3 || recentAborts >= 5) {
          console.log(`[ASR] Skipping restart - too many aborts (consecutive: ${this.consecutiveAborts}, recent: ${recentAborts})`);
          return;
        }
        
        // Don't restart too soon after last abort (rate limiting)
        if (now - this.lastAbortTime < this.minRestartInterval) {
          const waitTime = this.minRestartInterval - (now - this.lastAbortTime);
          console.log(`[ASR] Skipping restart - rate limiting (wait ${waitTime}ms more)`);
          return;
        }
        
        // Auto-restart recognition if still streaming
        // Chrome auto-stops recognition after ~60 seconds of silence, restart keeps it going
        // CRITICAL: Check if still streaming AND recognition still exists before restarting
        if (this.isStreaming && this.recognition && !this.isRestarting) {
          // Verify socket is still connected before restarting
          if (!this.socket || !this.socket.connected) {
            console.warn('[ASR] Socket not connected, reconnecting before restart...');
            this.socket = socketService.getSocket();
            if (!this.socket || !this.socket.connected) {
              console.error('[ASR] Cannot restart - socket not available');
              return;
            }
          }
          
          // Use exponential backoff if we've had recent aborts, with minimum interval
          const baseDelay = Math.max(this.minRestartInterval, 1000);
          const backoffDelay = this.consecutiveAborts > 0 
            ? Math.min(baseDelay * Math.pow(2, this.consecutiveAborts - 1), 8000) 
            : baseDelay;
          console.log(`[ASR] Auto-restarting recognition after ${backoffDelay}ms delay...`);
          this.isRestarting = true;
          
          // Clear any existing restart timeout
          if (this.restartTimeout) {
            clearTimeout(this.restartTimeout);
            this.restartTimeout = null;
          }
          
          // Use longer delay to prevent rapid restart attempts and allow state to stabilize
          this.restartTimeout = setTimeout(() => {
            this.isRestarting = false;
            
            // CRITICAL: Check mute state before restarting
            try {
              const isMuted = meetingStore.getState().isMuted;
              if (isMuted) {
                console.log('[ASR] Skipping restart - user is muted');
                this.restartTimeout = null;
                return;
              }
            } catch (error) {
              console.warn('[ASR] Could not check mute state, proceeding with restart');
            }
            
            // Double-check state before restarting - recognition might have been cleaned up
            if (this.isStreaming && this.recognition && !this.isRestarting && this.socket && this.socket.connected) {
              try {
                // Check if recognition is already running before starting
                // Web Speech API doesn't expose a direct state, but we can try-catch
                this.recognition.start();
                // Reset abort counter on successful restart
                this.consecutiveAborts = 0;
                console.log('[ASR] ✓ Recognition restarted after silence timeout');
              } catch (error: any) {
                // Ignore "already started" errors - recognition might have restarted automatically
                const errorMsg = error?.message || error?.toString() || '';
                if (errorMsg.includes('already') || errorMsg.includes('started')) {
                  console.log('[ASR] Recognition already started (safe to ignore)');
                  this.consecutiveAborts = 0; // Reset on successful state
                  this.isRestarting = false;
                } else if (errorMsg.includes('aborted')) {
                  // Aborted during restart attempt - wait for next natural end event
                  console.log('[ASR] Recognition aborted during restart, will wait for next end event');
                  this.isRestarting = false;
                  // Don't increment abort counter here - it will be handled by onerror
                } else {
                  console.warn('[ASR] Error restarting recognition:', errorMsg);
                  this.isRestarting = false;
                  // Don't retry immediately - wait for next natural end event or manual restart
                }
              }
            } else {
              console.log('[ASR] Skipping restart - recognition cleaned up, streaming stopped, or socket disconnected');
              this.isRestarting = false;
            }
            this.restartTimeout = null;
          }, backoffDelay);
        } else if (!this.isStreaming) {
          console.log('[ASR] Skipping restart - not streaming');
        } else if (this.isRestarting) {
          console.log('[ASR] Skipping restart - already restarting');
        }
      };

      console.log('✓ Web Speech API initialized');
    } catch (error) {
      console.error('Failed to initialize Web Speech API:', error);
    }
  }

  /**
   * Initialize backend streaming ASR
   */
  private async initializeBackendStreaming(): Promise<void> {
    try {
      // Reuse the existing WebRTC stream instead of requesting new mic access
      // This avoids conflicts and permissions issues
      this.mediaStream = webrtcService.getLocalStream();
      
      if (!this.mediaStream) {
        throw new Error('No local media stream available from WebRTC');
      }

      // Create audio context with specific sample rate
      this.audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 16000,
      });

      // Create script processor for audio processing
      // Note: createScriptProcessor is deprecated but still widely supported
      // Consider using AudioWorklet in the future for better performance
      this.processor = this.audioContext.createScriptProcessor(this.bufferSize, 1, 1);

      // Set up audio processing callback
      this.processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (this.isStreaming && this.socket) {
          this.processAudio(event.inputBuffer);
        }
      };

      // Connect audio source to processor
      const source = this.audioContext.createMediaStreamSource(this.mediaStream);
      source.connect(this.processor);
      this.processor.connect(this.audioContext.destination);

      console.log('✓ Backend ASR streaming initialized');
    } catch (error) {
      console.error('Failed to initialize backend ASR streaming:', error);
      throw error;
    }
  }

  /**
   * Process audio data and send to backend
   */
  private processAudio(inputBuffer: AudioBuffer): void {
    if (!this.socket || !this.isStreaming) {
      return;
    }

    // CRITICAL: Check if user is muted - don't process audio when muted
    try {
      const isMuted = meetingStore.getState().isMuted;
      if (isMuted) {
        // User is muted, don't process audio
        return;
      }
    } catch (error) {
      // If we can't check mute state, continue processing (fail open)
      console.warn('[ASR] Could not check mute state, continuing audio processing');
    }

    try {
      // Get audio data from input buffer
      const inputData = inputBuffer.getChannelData(0);
      
      // Convert Float32Array to Int16Array (required format for Google Speech API)
      const int16Data = new Int16Array(inputData.length);
      for (let i = 0; i < inputData.length; i++) {
        // Clamp to -1 to 1 range and convert to Int16
        const s = Math.max(-1, Math.min(1, inputData[i]));
        int16Data[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }

      // Send audio data to backend via WebSocket
      this.socket.emit('asr:audio', {
        audioData: int16Data.buffer,
      });
    } catch (error) {
      console.error('Error processing audio:', error);
    }
  }

  /**
   * Start audio streaming for ASR
   */
  start(): void {
    console.log('[ASR] start() called');
    
    // CRITICAL: Don't start ASR if user is muted
    try {
      const isMuted = meetingStore.getState().isMuted;
      if (isMuted) {
        console.log('[ASR] ⚠️ Cannot start ASR - user is muted');
        return;
      }
    } catch (error) {
      console.warn('[ASR] Could not check mute state, proceeding with start');
    }
    
    console.log('[ASR] Current state:', {
      hasAudioContext: !!this.audioContext,
      hasRecognition: !!this.recognition,
      useWebSpeechAPI: this.useWebSpeechAPI,
      isStreaming: this.isStreaming,
      hasSocket: !!this.socket,
    });

    if (!this.audioContext && !this.recognition) {
      console.error('[ASR] ❌ ASR not initialized');
      return;
    }

    if (this.isStreaming) {
      console.warn('[ASR] ⚠️ Already streaming');
      // Double-check that recognition is actually running (for Web Speech API)
      if (this.useWebSpeechAPI && this.recognition) {
        // Check if recognition state indicates it's not running
        // Note: Web Speech API doesn't expose a direct state, but we can check if socket is connected
        if (this.socket && !this.socket.connected) {
          console.warn('[ASR] Socket disconnected, stopping and restarting...');
          this.isStreaming = false;
          this.stop();
          // Will restart below
        } else {
          return; // Already running
        }
      } else {
        return; // Already streaming with backend
      }
    }

    try {
      if (this.useWebSpeechAPI && this.recognition) {
        console.log('[ASR] Starting Web Speech API recognition...');
        // Ensure socket is still connected
        if (this.socket && !this.socket.connected) {
          console.warn('[ASR] Socket not connected, re-getting socket reference');
          this.socket = socketService.getSocket();
        }
        // Start Web Speech API recognition
        this.recognition.start();
        this.isStreaming = true;
        this.intentionallyStopped = false; // Reset intentional stop flag
        // Don't reset abort counter on manual start - keep history for pattern detection
        // Only reset if it's been a while since last abort
        const now = Date.now();
        if (now - this.lastAbortTime > 10000) {
          this.consecutiveAborts = 0;
          this.abortHistory = [];
        }
        console.log('[ASR] ✓ ASR streaming started (Web Speech API)');
      } else if (this.audioContext && this.socket) {
        console.log('[ASR] Starting backend ASR streaming...');
        
        // Ensure we have the latest local stream reference
        const currentLocalStream = webrtcService.getLocalStream();
        if (currentLocalStream && currentLocalStream !== this.mediaStream) {
          console.log('[ASR] Local stream reference changed, re-initializing backend streaming...');
          // Stream changed, need to re-initialize
          this.mediaStream = currentLocalStream;
          // Re-initialize backend streaming with new stream
          this.initializeBackendStreaming();
        }
        
        // Start backend streaming
        // Ensure audio context is running
        if (this.audioContext.state === 'suspended') {
          console.log('[ASR] Resuming suspended audio context');
          this.audioContext.resume();
        }

        // Notify backend to start ASR stream
        this.socket.emit('asr:start');
        
        this.isStreaming = true;
        console.log('[ASR] ✓ ASR streaming started (backend)');
      } else {
        console.error('[ASR] ❌ No valid ASR method available', {
          useWebSpeechAPI: this.useWebSpeechAPI,
          hasRecognition: !!this.recognition,
          hasAudioContext: !!this.audioContext,
          hasSocket: !!this.socket,
        });
      }
    } catch (error) {
      console.error('[ASR] ❌ Error starting ASR streaming:', error);
      console.error('[ASR] Error details:', error);
    }
  }

  /**
   * Verify that ASR is still running and restart if needed
   * This should be called periodically or after events that might interrupt ASR
   */
  verifyAndRestart(): void {
    if (!this.isStreaming) {
      return; // ASR not supposed to be running
    }

    try {
      if (this.useWebSpeechAPI && this.recognition) {
        // For Web Speech API, we rely on the onend handler to restart
        // But we can verify socket is still connected
        if (this.socket && !this.socket.connected) {
          console.warn('[ASR] Socket disconnected, attempting to reconnect...');
          this.socket = socketService.getSocket();
          if (this.socket && this.socket.connected) {
            console.log('[ASR] ✓ Socket reconnected');
          }
        }
      } else if (this.audioContext && this.socket) {
        // For backend streaming, verify audio context state and stream
        if (this.audioContext.state === 'suspended') {
          console.log('[ASR] Audio context suspended, resuming...');
          this.audioContext.resume();
        }
        
        // Verify local stream is still valid
        const currentLocalStream = webrtcService.getLocalStream();
        if (!currentLocalStream) {
          console.warn('[ASR] Local stream lost, cannot continue');
          this.isStreaming = false;
        } else if (currentLocalStream !== this.mediaStream) {
          console.log('[ASR] Local stream changed, re-initializing...');
          this.mediaStream = currentLocalStream;
          this.initializeBackendStreaming();
        }
      }
      
      // Verify remote stream processors are still active
      this.remoteStreamProcessors.forEach((processorData, peerId) => {
        try {
          // Check audio context state
          if (processorData.audioContext.state === 'suspended') {
            console.log(`[ASR] Remote stream ${peerId} audio context suspended, resuming...`);
            processorData.audioContext.resume().catch(err => {
              console.error(`[ASR] Failed to resume remote stream ${peerId} audio context:`, err);
            });
          }
          
          // Verify socket is still connected
          if (!this.socket || !this.socket.connected) {
            console.warn(`[ASR] Socket disconnected, remote stream ${peerId} may stop processing`);
            this.socket = socketService.getSocket();
          }
        } catch (error) {
          console.error(`[ASR] Error verifying remote stream ${peerId}:`, error);
        }
      });
    } catch (error) {
      console.error('[ASR] Error verifying ASR state:', error);
    }
  }

  /**
   * Stop audio streaming for ASR
   */
  stop(): void {
    // Clear any pending restart
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }
    this.isRestarting = false;
    this.intentionallyStopped = true; // Mark as intentionally stopped
    this.consecutiveAborts = 0; // Reset abort counter
    this.abortHistory = []; // Clear abort history

    if (!this.isStreaming) {
      return;
    }

    try {
      if (this.useWebSpeechAPI && this.recognition) {
        // Stop Web Speech API recognition
        this.recognition.stop();
        this.isStreaming = false;
        console.log('✓ ASR streaming stopped (Web Speech API)');
      } else if (this.socket) {
        // Notify backend to stop ASR stream
        this.socket.emit('asr:stop');
        this.isStreaming = false;
        console.log('✓ ASR streaming stopped (backend)');
      }
    } catch (error) {
      console.error('Error stopping ASR streaming:', error);
    }
  }

  /**
   * Set callback for transcription events
   */
  setTranscriptionCallback(callback: (transcription: TranscriptionEvent) => void): void {
    this.onTranscriptionCallback = callback;
    this.setupSocketListeners();
  }

  /**
   * Setup socket event listeners for transcription
   */
  private setupSocketListeners(): void {
    if (!this.socket) {
      // Wait for socket to be available
      setTimeout(() => this.setupSocketListeners(), 100);
      return;
    }

    // Remove existing listeners to prevent duplicates
    this.socket.off('asr:transcription');
    this.socket.off('asr:error');

    // Listen for transcription events from backend (for both local and remote participants)
    this.socket.on('asr:transcription', (transcription: TranscriptionEvent) => {
      console.log('[ASR] Received ASR transcription from backend:', {
        speakerId: transcription.speakerId,
        text: transcription.text?.substring(0, 50),
        isFinal: transcription.isFinal,
        timestamp: transcription.timestamp,
      });
      
      // DEFENSIVE: Validate transcription before calling callback
      if (!transcription || typeof transcription.text !== 'string' || !transcription.text.trim()) {
        console.warn('[ASR] Invalid transcription from backend, ignoring:', transcription);
        return;
      }

      if (this.onTranscriptionCallback) {
        // Ensure transcription has required fields
        const validTranscription: TranscriptionEvent = {
          speakerId: transcription.speakerId || 'unknown',
          text: transcription.text.trim(),
          confidence: transcription.confidence || 0.85,
          isFinal: transcription.isFinal !== undefined ? transcription.isFinal : true,
          timestamp: transcription.timestamp || new Date().toISOString(),
        };
        
        // Call callback for both local and remote transcriptions
        // The speakerId will identify which participant it's from
        this.onTranscriptionCallback(validTranscription);
        console.log('[ASR] ✓ Processed transcription callback for speaker:', validTranscription.speakerId);
      } else {
        console.warn('[ASR] No transcription callback set, transcription ignored');
      }
    });

    // Listen for ASR errors
    this.socket.on('asr:error', (error: any) => {
      console.error('[ASR] ASR error from backend:', error);
    });
  }

  /**
   * Register a remote audio stream for transcription via backend ASR
   * This allows transcribing remote participants' audio that Web Speech API cannot process
   */
  async registerRemoteStream(peerId: string, audioStream: MediaStream): Promise<void> {
    if (this.remoteStreamProcessors.has(peerId)) {
      console.log(`[ASR] Remote stream ${peerId} already registered, re-registering...`);
      // Unregister existing stream first
      this.unregisterRemoteStream(peerId);
    }

    // Ensure socket is available
    if (!this.socket) {
      this.socket = socketService.getSocket();
    }

    if (!this.socket || !this.socket.connected) {
      console.warn(`[ASR] Cannot register remote stream ${peerId}: socket not connected. Will retry...`);
      // Retry after socket connects
      const retryInterval = setInterval(() => {
        this.socket = socketService.getSocket();
        if (this.socket && this.socket.connected) {
          clearInterval(retryInterval);
          // Retry registration
          this.registerRemoteStream(peerId, audioStream).catch(err => {
            console.error(`[ASR] Failed to register remote stream ${peerId} on retry:`, err);
          });
        }
      }, 500);
      
      // Stop retrying after 10 seconds
      setTimeout(() => clearInterval(retryInterval), 10000);
      return;
    }

    try {
      // Get audio track from stream
      const audioTrack = audioStream.getAudioTracks()[0];
      if (!audioTrack) {
        console.warn(`[ASR] No audio track found in stream for peer ${peerId}`);
        return;
      }

      console.log(`[ASR] Registering remote stream for transcription: ${peerId}`);

      // Create a separate audio context for this remote stream
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 16000,
      });

      // Create script processor for audio processing
      const processor = audioContext.createScriptProcessor(this.bufferSize, 1, 1);

      // Create media stream source from remote audio
      const source = audioContext.createMediaStreamSource(audioStream);

      // Set up audio processing callback
      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!this.socket || !this.socket.connected) {
          // Try to reconnect socket
          this.socket = socketService.getSocket();
          if (!this.socket || !this.socket.connected) {
            return;
          }
        }

        // Note: Remote audio processing doesn't check mute state
        // because this is for transcribing OTHER participants' audio
        // Only local audio processing checks mute state

        try {
          // Ensure audio context is running
          if (audioContext.state === 'suspended') {
            console.log(`[ASR] Resuming suspended audio context for remote stream ${peerId}`);
            audioContext.resume().catch(err => {
              console.error(`[ASR] Failed to resume audio context for ${peerId}:`, err);
            });
          }

          // Get audio data from input buffer
          const inputData = event.inputBuffer.getChannelData(0);
          
          // Check if audio has actual content (not silence)
          const hasAudio = inputData.some(sample => Math.abs(sample) > 0.01);
          if (!hasAudio) {
            // Skip silent audio to reduce processing
            return;
          }
          
          // Convert Float32Array to Int16Array (required format for Google Speech API)
          const int16Data = new Int16Array(inputData.length);
          for (let i = 0; i < inputData.length; i++) {
            // Clamp to -1 to 1 range and convert to Int16
            const s = Math.max(-1, Math.min(1, inputData[i]));
            int16Data[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
          }

          // Send audio data to backend via WebSocket with peerId for identification
          // Backend will process this and return transcripts with the correct speakerId
          this.socket.emit('asr:remote-audio', {
            peerId: peerId,
            audioData: int16Data.buffer,
          });
        } catch (error) {
          console.error(`[ASR] Error processing remote audio for ${peerId}:`, error);
        }
      };

      // Connect audio source to processor
      source.connect(processor);
      processor.connect(audioContext.destination);

      // Ensure audio context is running
      if (audioContext.state === 'suspended') {
        audioContext.resume().then(() => {
          console.log(`[ASR] Audio context resumed for remote stream ${peerId}`);
        }).catch(err => {
          console.error(`[ASR] Failed to resume audio context for ${peerId}:`, err);
        });
      }

      // Store processor references
      this.remoteStreamProcessors.set(peerId, {
        audioContext,
        processor,
        source,
      });

      // Notify backend to start ASR stream for this peer
      // We'll use a special event to indicate this is a remote stream
      this.socket.emit('asr:start-remote', {
        peerId: peerId,
      });

      // Monitor audio track state and restart if needed
      audioTrack.onended = () => {
        console.log(`[ASR] Remote audio track ended for ${peerId}, cleaning up`);
        this.unregisterRemoteStream(peerId);
      };

      // Monitor audio context state
      audioContext.addEventListener('statechange', () => {
        if (audioContext.state === 'suspended') {
          console.log(`[ASR] Audio context suspended for ${peerId}, attempting to resume...`);
          audioContext.resume().catch(err => {
            console.error(`[ASR] Failed to resume audio context for ${peerId}:`, err);
          });
        }
      });

      console.log(`[ASR] ✓ Registered remote stream for transcription: ${peerId}`, {
        audioContextState: audioContext.state,
        trackState: audioTrack.readyState,
        trackEnabled: audioTrack.enabled,
      });
    } catch (error) {
      console.error(`[ASR] Error registering remote stream ${peerId}:`, error);
    }
  }

  /**
   * Unregister a remote audio stream from transcription
   */
  unregisterRemoteStream(peerId: string): void {
    const processorData = this.remoteStreamProcessors.get(peerId);
    if (!processorData) {
      return;
    }

    try {
      // Disconnect and cleanup
      processorData.processor.disconnect();
      processorData.source.disconnect();
      
      // Close audio context
      if (processorData.audioContext.state !== 'closed') {
        processorData.audioContext.close();
      }

      this.remoteStreamProcessors.delete(peerId);

      // Notify backend to stop ASR stream for this peer
      if (this.socket && this.socket.connected) {
        this.socket.emit('asr:stop-remote', {
          peerId: peerId,
        });
      }

      console.log(`[ASR] ✓ Unregistered remote stream: ${peerId}`);
    } catch (error) {
      console.error(`[ASR] Error unregistering remote stream ${peerId}:`, error);
    }
  }

  /**
   * Check if ASR is available
   */
  isAvailable(): boolean {
    if (this.useWebSpeechAPI) {
      return !!this.recognition;
    }
    return !!this.audioContext && !!this.mediaStream && !!this.socket;
  }

  /**
   * Check if Web Speech API is being used
   */
  isUsingWebSpeechAPI(): boolean {
    return this.useWebSpeechAPI;
  }

  /**
   * Check if Web Speech API is supported
   */
  isWebSpeechSupported(): boolean {
    return this.speechSupported;
  }

  /**
   * Check if streaming
   */
  streaming(): boolean {
    return this.isStreaming;
  }

  /**
   * Cleanup resources
   */
  cleanup(): void {
    // Clear any pending restart
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }
    this.isRestarting = false;
    this.isStreaming = false;
    this.isInitialized = false;
    this.intentionallyStopped = false;
    this.consecutiveAborts = 0;
    this.lastAbortTime = 0;
    this.abortHistory = [];
    
    this.stop();

    // Cleanup remote stream processors
    this.remoteStreamProcessors.forEach((processorData, peerId) => {
      try {
        processorData.processor.disconnect();
        processorData.source.disconnect();
        if (processorData.audioContext.state !== 'closed') {
          processorData.audioContext.close();
        }
      } catch (error) {
        console.error(`[ASR] Error cleaning up remote stream ${peerId}:`, error);
      }
    });
    this.remoteStreamProcessors.clear();

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch (error) {
        console.warn('[ASR] Error aborting recognition:', error);
      }
      this.recognition = null;
    }

    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }

    if (this.audioContext) {
      // Don't close audioContext - we may be sharing it with WebRTC
      this.audioContext = null;
    }

    // Don't stop mediaStream tracks - we're reusing the WebRTC stream
    // The WebRTC service will handle cleanup
    this.mediaStream = null;

    this.socket = null;
    this.onTranscriptionCallback = undefined;
    console.log('[ASR] ✓ ASR audio capture cleaned up');
  }
}

// Export singleton instance
export const asrAudioCaptureService = new ASRAudioCaptureService();
export default asrAudioCaptureService;

