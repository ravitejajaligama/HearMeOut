/**
 * Caption service for real-time speech-to-text transcription
 * Uses Web Speech API for speech recognition
 */

export interface CaptionResult {
  speakerId: string;
  text: string;
  timestamp: Date;
  confidence: number;
}

/**
 * Caption Service Class
 * Handles speech recognition and caption generation
 */
class CaptionService {
  private recognition: any = null;
  private isListening: boolean = false;
  private isRecognizing: boolean = false; // Track if recognition is actively running
  private restartTimeout: NodeJS.Timeout | null = null;
  private onCaptionCallback?: (caption: CaptionResult) => void;
  private speakerId: string = 'local';

  /**
   * Initialize speech recognition
   */
  initialize(speakerId: string = 'local'): void {
    this.speakerId = speakerId;

    // Check browser support
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      console.warn('Speech recognition not supported in this browser');
      return;
    }

    // Initialize recognition
    this.recognition = new SpeechRecognition();
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.lang = 'en-US';

    // Event handlers
    this.recognition.onstart = () => {
      console.log('[ASR] Speech recognition started');
      this.isListening = true;
      this.isRecognizing = true;
    };

    this.recognition.onend = () => {
      console.log('[ASR] Speech recognition ended');
      this.isRecognizing = false;
      
      // Save listening state before auto-restart logic
      const shouldContinueListening = this.isListening;
      
      // Safe restart mechanism - only restart if we should be listening
      if (shouldContinueListening) {
        // Clear any pending restart
        if (this.restartTimeout) {
          clearTimeout(this.restartTimeout);
        }
        // Delayed restart to prevent immediate re-start errors
        this.restartTimeout = setTimeout(() => {
          if (this.isListening && !this.isRecognizing) {
            this.startRecognition();
          }
        }, 500);
      }
    };

    this.recognition.onerror = (event: any) => {
      const errorType = event.error || 'unknown';
      console.error('[ASR] Speech recognition error:', errorType);
      
      this.isRecognizing = false;
      
      // Handle specific error types
      if (errorType === 'no-speech') {
        // No speech detected - restart after delay
        if (this.restartTimeout) {
          clearTimeout(this.restartTimeout);
        }
        this.restartTimeout = setTimeout(() => {
          if (this.isListening) {
            this.startRecognition();
          }
        }, 1000);
      } else if (errorType === 'aborted') {
        // Recognition was aborted - don't restart automatically
        console.log('[ASR] Recognition aborted, waiting for manual restart');
      } else if (errorType === 'not-allowed') {
        console.error('[ASR] Microphone permission denied');
        this.isListening = false;
      } else if (errorType === 'audio-capture') {
        console.error('[ASR] Audio capture failed');
        this.isListening = false;
      } else {
        // Other errors - attempt safe restart
        if (this.isListening && this.restartTimeout === null) {
          this.restartTimeout = setTimeout(() => {
            if (this.isListening && !this.isRecognizing) {
              this.startRecognition();
            }
          }, 1000);
        }
      }
    };

    // Handle speech end event
    this.recognition.onspeechend = () => {
      console.log('[ASR] Speech ended, recognition will continue...');
    };

    this.recognition.onresult = (event: any) => {
      let interimTranscript = '';
      let finalTranscript = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;
        const confidence = event.results[i][0].confidence || 0.8;

        if (event.results[i].isFinal) {
          finalTranscript += transcript + ' ';
        } else {
          interimTranscript += transcript;
        }

        // Call callback with final transcript
        if (event.results[i].isFinal && finalTranscript.trim()) {
          this.onCaptionCallback?.({
            speakerId: this.speakerId,
            text: finalTranscript.trim(),
            timestamp: new Date(),
            confidence: confidence,
          });
        }
      }

      // Call callback with interim transcript for real-time feedback
      // DEFENSIVE: Validate interim transcript before calling callback
      const trimmedInterim = interimTranscript.trim();
      if (trimmedInterim && trimmedInterim.length > 0 && this.onCaptionCallback) {
        this.onCaptionCallback({
          speakerId: this.speakerId,
          text: trimmedInterim,
          timestamp: new Date(),
          confidence: 0.5,
        });
      }
    };
  }

  /**
   * Internal method to start recognition safely
   */
  private startRecognition(): void {
    if (!this.recognition) {
      console.error('[ASR] Speech recognition not initialized');
      return;
    }

    // Prevent multiple start() calls
    if (this.isRecognizing) {
      console.warn('[ASR] Already recognizing, skipping start()');
      return;
    }

    try {
      this.recognition.start();
      console.log('[ASR] Recognition start() called');
    } catch (error: any) {
      // Handle "already started" errors gracefully
      const errorMsg = error?.message || error?.toString() || '';
      if (errorMsg.includes('already') || errorMsg.includes('started')) {
        console.log('[ASR] Recognition already started (safe to ignore)');
        this.isRecognizing = true;
      } else {
        console.error('[ASR] Error starting speech recognition:', error);
        this.isRecognizing = false;
      }
    }
  }

  /**
   * Start listening for speech (public API)
   */
  start(): void {
    if (!this.recognition) {
      console.error('[ASR] Speech recognition not initialized');
      return;
    }

    // Clear any pending restart
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    this.isListening = true;
    this.startRecognition();
  }

  /**
   * Stop listening for speech
   */
  stop(): void {
    if (!this.recognition) {
      return;
    }

    // Clear any pending restart
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    this.isListening = false;
    this.isRecognizing = false;

    try {
      this.recognition.stop();
      console.log('[ASR] Recognition stopped');
    } catch (error: any) {
      // Ignore errors if recognition wasn't running
      const errorMsg = error?.message || error?.toString() || '';
      if (!errorMsg.includes('not started')) {
        console.error('[ASR] Error stopping speech recognition:', error);
      }
    }
  }

  /**
   * Set callback for caption results
   */
  setCallback(callback: (caption: CaptionResult) => void): void {
    this.onCaptionCallback = callback;
  }

  /**
   * Check if supported
   */
  isSupported(): boolean {
    return !!(window as any).SpeechRecognition || !!(window as any).webkitSpeechRecognition;
  }

  /**
   * Check if listening
   */
  listening(): boolean {
    return this.isListening;
  }

  /**
   * Cleanup
   */
  cleanup(): void {
    // Clear any pending restart
    if (this.restartTimeout) {
      clearTimeout(this.restartTimeout);
      this.restartTimeout = null;
    }

    this.stop();
    this.recognition = null;
    this.onCaptionCallback = undefined;
    this.isListening = false;
    this.isRecognizing = false;
  }
}

// Export singleton instance
export const captionService = new CaptionService();
export default captionService;
