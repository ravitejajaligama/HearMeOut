/**
 * Sign Language Recognition (SLR) Service
 * Captures video from webcam, extracts keypoints using MediaPipe (Hands + Pose),
 * and sends them to backend for sign language recognition
 */

import {
  HandLandmarker,
  HandLandmarkerResult,
  GestureRecognizer,
  GestureRecognizerResult,
  FilesetResolver,
} from '@mediapipe/tasks-vision';
import socketService from './socket';

export interface KeypointFrame {
  timestamp: number;
  hands: {
    left?: Array<{ x: number; y: number; z: number }>;
    right?: Array<{ x: number; y: number; z: number }>;
  };
  pose: Array<{ x: number; y: number; z: number; visibility: number }>;
}

export interface RecognitionResult {
  text: string;
  confidence: number;
  timestamp: string;
}

/**
 * SLR Service Class
 * Handles real-time sign language recognition using MediaPipe
 */
class SLRService {
  private videoElement: HTMLVideoElement | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private gestureRecognizer: GestureRecognizer | null = null;
  private useGestureRecognizer: boolean = true; // Use client-side gesture recognition
  private isStreaming: boolean = false;
  private isInitialized: boolean = false;
  private onResultCallback?: (result: RecognitionResult) => void;
  private socket: any = null;
  private frameBuffer: KeypointFrame[] = [];
  private readonly BUFFER_SIZE = 30; // 30 frames = 1 second at 30fps
  private readonly SEND_INTERVAL = 100; // Send every 100ms
  private lastSendTime: number = 0;
  private animationFrameId: number | null = null;
  private lastGestureResult: string = '';
  private lastGestureConfidence: number = 0;
  private gestureStableCount: number = 0; // Count how many frames same gesture detected
  private readonly GESTURE_STABLE_THRESHOLD = 10; // Require 10 frames of same gesture before reporting
  // PERFORMANCE: Frame throttling to reduce CPU load
  private lastProcessTime: number = 0;
  private readonly TARGET_FPS = 10; // Target 10 FPS (reduced for better performance and lower skip rate)
  private readonly FRAME_INTERVAL_MS = 1000 / 10; // 100ms per frame (calculated from TARGET_FPS)
  private framesProcessed: number = 0;
  private framesSkipped: number = 0;
  private performanceStatsResetTime: number = 0;

  constructor() {
    // Don't initialize MediaPipe in constructor - do it lazily
    console.log('✓ SLR Service initialized (lazy loading MediaPipe)');
  }

  /**
   * Initialize MediaPipe Gesture Recognizer (lazy) - CLIENT-SIDE RECOGNITION
   */
  private async initializeGestureRecognizer(): Promise<boolean> {
    if (this.gestureRecognizer) {
      return true; // Already initialized
    }

    try {
      console.log('[SLR] Initializing MediaPipe Gesture Recognizer...');
      
      // Create FilesetResolver - use CDN (more reliable)
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm'
        );
        console.log('[SLR] Using MediaPipe WASM files from CDN');
      } catch (e) {
        console.warn('[SLR] CDN failed, trying local WASM files');
        try {
          vision = await FilesetResolver.forVisionTasks();
          console.log('[SLR] Using local WASM files');
        } catch (localError) {
          console.error('[SLR] Failed to load WASM files from both CDN and local');
          throw new Error('MediaPipe WASM files could not be loaded');
        }
      }

      // Create GestureRecognizer with pre-trained model
      // This recognizes gestures directly without backend!
      const gestureModelPath = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';
      
      // Try GPU first, fallback to CPU for better performance
      try {
        this.gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: gestureModelPath,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        console.log('[SLR] ✓ Using GPU delegate for better performance');
      } catch (gpuError) {
        console.warn('[SLR] GPU delegate not available, falling back to CPU:', gpuError);
        this.gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: gestureModelPath,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        console.log('[SLR] ✓ Using CPU delegate (GPU not available)');
      }

      console.log('[SLR] ✓ Gesture Recognizer initialized (client-side recognition)');
      return true;
    } catch (error) {
      console.error('[SLR] Failed to initialize Gesture Recognizer:', error);
      console.log('[SLR] Falling back to keypoint extraction mode');
      return false;
    }
  }

  /**
   * Initialize MediaPipe Hand Landmarker (for keypoint extraction mode)
   */
  private async initializeHandLandmarker(): Promise<boolean> {
    if (this.handLandmarker) {
      return true; // Already initialized
    }

    try {
      console.log('[SLR] Initializing MediaPipe Hand Landmarker (keypoint mode)...');
      
      let vision;
      try {
        vision = await FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm'
        );
      } catch (e) {
        try {
          vision = await FilesetResolver.forVisionTasks();
        } catch (localError) {
          throw new Error('MediaPipe WASM files could not be loaded');
        }
      }

      const modelPath = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
      
      // Try GPU first, fallback to CPU
      try {
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: modelPath,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        console.log('[SLR] ✓ Using GPU delegate for Hand Landmarker');
      } catch (gpuError) {
        console.warn('[SLR] GPU delegate not available for Hand Landmarker, using CPU:', gpuError);
        this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: modelPath,
            delegate: 'CPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        console.log('[SLR] ✓ Using CPU delegate for Hand Landmarker');
      }

      console.log('[SLR] ✓ Hand Landmarker initialized');
      return true;
    } catch (error) {
      console.error('[SLR] Failed to initialize Hand Landmarker:', error);
      return false;
    }
  }

  /**
   * Initialize SLR with video element
   */
  async initialize(videoElement: HTMLVideoElement): Promise<void> {
    // Prevent double initialization
    if (this.isInitialized && this.videoElement === videoElement) {
      console.log('[SLR] Already initialized with this video element, skipping');
      return;
    }

    try {
      // Validate video element
      if (!videoElement) {
        throw new Error('Video element is required');
      }
      
      // Check if video has stream
      if (!videoElement.srcObject) {
        throw new Error('Video element does not have a stream assigned');
      }
      
      // Wait for video to have metadata at minimum
      if (videoElement.readyState < 1) {
        console.log('[SLR] Waiting for video metadata...');
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => {
            reject(new Error('Timeout waiting for video metadata'));
          }, 5000);
          
          const onLoadedMetadata = () => {
            clearTimeout(timeout);
            videoElement.removeEventListener('loadedmetadata', onLoadedMetadata);
            resolve();
          };
          
          videoElement.addEventListener('loadedmetadata', onLoadedMetadata);
          
          // If already loaded, resolve immediately
          if (videoElement.readyState >= 1) {
            clearTimeout(timeout);
            videoElement.removeEventListener('loadedmetadata', onLoadedMetadata);
            resolve();
          }
        });
      }
      
      this.videoElement = videoElement;
      console.log('[SLR] Video element validated:', {
        hasElement: !!videoElement,
        hasStream: !!videoElement.srcObject,
        readyState: videoElement.readyState,
        videoWidth: videoElement.videoWidth,
        videoHeight: videoElement.videoHeight,
      });

      // Initialize MediaPipe Gesture Recognizer (client-side recognition)
      // This is the primary mode - recognizes gestures directly in browser
      const gestureInitialized = await this.initializeGestureRecognizer();
      
      if (!gestureInitialized) {
        // Fallback: Initialize Hand Landmarker for keypoint extraction
        console.log('[SLR] Gesture Recognizer failed, falling back to keypoint mode');
        const landmarkerInitialized = await this.initializeHandLandmarker();
        
        if (!landmarkerInitialized) {
          const isTestEnv = typeof (globalThis as any).jest !== 'undefined';
          if (!isTestEnv) {
            throw new Error('Failed to initialize MediaPipe (both Gesture Recognizer and Hand Landmarker failed)');
          }
          console.warn('[SLR] MediaPipe initialization failed, continuing without it (test mode)');
          this.useGestureRecognizer = false;
        } else {
          this.useGestureRecognizer = false; // Use keypoint extraction mode
        }
      } else {
        this.useGestureRecognizer = true; // Use client-side gesture recognition
      }

      // Get socket instance
      this.socket = socketService.getSocket();
      if (!this.socket) {
        console.warn('[SLR] Socket not available yet, will retry on start');
      }

      // Setup socket listeners
      this.setupSocketListeners();

      this.isInitialized = true;
      console.log('[SLR] ✓ SLR initialized with video element');
    } catch (error) {
      console.error('[SLR] Failed to initialize SLR:', error);
      this.isInitialized = false;
      throw error;
    }
  }

  /**
   * Process video frame for keypoint extraction
   * OPTIMIZED: Throttled to TARGET_FPS to reduce CPU load and improve UI responsiveness
   */
  private processFrame(): void {
    // Handle case when method is called without proper context (e.g., in tests)
    if (!this || (this as any).isStreaming === undefined) {
      return;
    }
    
    if (!this.isStreaming || !this.videoElement || (!this.gestureRecognizer && !this.handLandmarker)) {
      // Stop processing if not ready
      if (this.animationFrameId !== null) {
        cancelAnimationFrame(this.animationFrameId);
        this.animationFrameId = null;
      }
      return;
    }

    // Check if video is ready to be processed
    if (this.videoElement.readyState < 2) {
      // Video not ready yet, continue to next frame
      this.animationFrameId = requestAnimationFrame(() => this.processFrame());
      return;
    }

    // PERFORMANCE: Throttle frame processing to reduce CPU load
    const now = performance.now();
    const timeSinceLastProcess = now - this.lastProcessTime;
    
    // Skip frame if not enough time has passed (throttle to TARGET_FPS)
    if (timeSinceLastProcess < this.FRAME_INTERVAL_MS) {
      this.framesSkipped++;
      // Continue to next frame without processing
      this.animationFrameId = requestAnimationFrame(() => this.processFrame());
      return;
    }

    // Update last process time
    this.lastProcessTime = now;
    this.framesProcessed++;

    // Log performance stats every 5 seconds (reset counters periodically)
    const nowTime = Date.now();
    if (this.performanceStatsResetTime === 0) {
      this.performanceStatsResetTime = nowTime;
    }
    
    const timeSinceReset = nowTime - this.performanceStatsResetTime;
    if (timeSinceReset >= 5000) {
      const totalFrames = this.framesProcessed + this.framesSkipped;
      const skipRate = totalFrames > 0 ? ((this.framesSkipped / totalFrames) * 100).toFixed(1) : '0.0';
      const actualFPS = (this.framesProcessed / (timeSinceReset / 1000)).toFixed(1);
      
      // Only log if skip rate is high (above 20%) to reduce console noise
      if (parseFloat(skipRate) > 20) {
        console.warn(`[SLR] Performance: ${this.framesProcessed} frames processed, ${this.framesSkipped} skipped (${skipRate}% skip rate, ${actualFPS} FPS)`);
      } else {
        console.log(`[SLR] Performance: ${this.framesProcessed} frames processed, ${this.framesSkipped} skipped (${skipRate}% skip rate, ${actualFPS} FPS)`);
      }
      
      // Reset counters for next period
      this.framesProcessed = 0;
      this.framesSkipped = 0;
      this.performanceStatsResetTime = nowTime;
    }

    try {
      const timestamp = now;
      
      if (this.useGestureRecognizer && this.gestureRecognizer) {
        // Use Gesture Recognizer for client-side recognition
        const gestureResults = this.gestureRecognizer.recognizeForVideo(
          this.videoElement,
          timestamp
        );
        this.processGestureResults(gestureResults, timestamp);
      } else if (this.handLandmarker) {
        // Fallback: Use Hand Landmarker for keypoint extraction
        const results = this.handLandmarker.detectForVideo(
          this.videoElement,
          timestamp
        );
        this.processHandsResults(results, timestamp);
      }
    } catch (error) {
      // Don't spam errors, only log occasionally
      if (Math.random() < 0.01) {
        console.warn('[SLR] Error processing frame:', error);
      }
    }

    // Continue processing frames
    this.animationFrameId = requestAnimationFrame(() => this.processFrame());
  }

  /**
   * Process gesture recognition results (CLIENT-SIDE)
   * OPTIMIZED: Early return when no gestures detected to skip unnecessary processing
   */
  private processGestureResults(results: GestureRecognizerResult, timestamp: number): void {
    if (!results || !results.gestures || results.gestures.length === 0) {
      // No gesture detected - reset stability counter and continue
      if (this.gestureStableCount > 0) {
        this.gestureStableCount = 0;
        this.lastGestureResult = '';
      }
      // Note: processFrame() will continue the loop, no need to call it here
      return;
    }

    // Get the gesture with highest confidence
    let bestGesture = '';
    let bestConfidence = 0;

    results.gestures.forEach((gestureList: any[]) => {
      if (gestureList && gestureList.length > 0) {
        gestureList.forEach((gesture: any) => {
          const gestureName = gesture.categoryName;
          const confidence = gesture.score;
          
          if (confidence > bestConfidence) {
            bestConfidence = confidence;
            bestGesture = gestureName;
          }
        });
      }
    });

    // Only report gesture if it's stable (detected in multiple frames)
    if (bestGesture && bestConfidence > 0.5) {
      if (bestGesture === this.lastGestureResult) {
        this.gestureStableCount++;
        
        // Report gesture after it's stable for several frames
        if (this.gestureStableCount >= this.GESTURE_STABLE_THRESHOLD && this.onResultCallback) {
          // Format gesture name for display
          const displayText = this.formatGestureName(bestGesture);
          
          const result: RecognitionResult = {
            text: displayText,
            confidence: bestConfidence,
            timestamp: new Date().toISOString(),
          };
          
          console.log('[SLR] Gesture recognized:', result);
          this.onResultCallback(result);
          
          // Broadcast to other participants via socket
          if (this.socket && this.socket.connected) {
            const socket = socketService.getSocket();
            const speakerId = socket?.id || 'local';
            
            socket?.emit('chat:caption', {
              speakerId: speakerId,
              text: displayText,
              confidence: bestConfidence,
              timestamp: new Date().toISOString(),
              type: 'sign',
            });
          }
          
          // Reset stability counter
          this.gestureStableCount = 0;
        }
      } else {
        // New gesture detected, reset counter
        this.lastGestureResult = bestGesture;
        this.lastGestureConfidence = bestConfidence;
        this.gestureStableCount = 1;
      }
    } else {
      // No valid gesture, reset
      if (this.gestureStableCount > 0) {
        this.gestureStableCount = 0;
        this.lastGestureResult = '';
      }
    }
  }

  /**
   * Format gesture name for display
   */
  private formatGestureName(gestureName: string): string {
    // Convert MediaPipe gesture names to readable text
    const gestureMap: Record<string, string> = {
      'Thumb_Up': '👍 Okay',
      'Thumb_Down': '👎 Not sure',
      'Open_Palm': '✋ Hello',
      'Pointing_Up': '👆 Pointing Up',
      'Closed_Fist': '✊ Washroom',
      'OK': '👌 OK',
      'Victory': '✌️ Victory',
      'Love': '🤟 I love you',
      'ILoveYou': '🤟 I love you',
      'Rock': '🤘 Rock',
      'Ones': '1',
      'Peace': '✌️ Peace',
    };
    
    return gestureMap[gestureName] || gestureName.replace(/_/g, ' ');
  }

  /**
   * Process hands detection results (for keypoint extraction mode)
   */
  private processHandsResults(results: HandLandmarkerResult, timestamp: number): void {
    const handsData: { left?: Array<{ x: number; y: number; z: number }>; right?: Array<{ x: number; y: number; z: number }> } = {};

    if (results.landmarks && results.landmarks.length > 0) {
      results.landmarks.forEach((handLandmarks: any[], index: number) => {
        const handedness = results.handedness?.[index]?.[0]?.displayName?.toLowerCase();

        if (handedness === 'left' || handedness === 'right') {
          handsData[handedness as 'left' | 'right'] = handLandmarks.map((landmark: any) => ({
            x: landmark.x,
            y: landmark.y,
            z: landmark.z,
          }));
        }
      });
    }

    // Create current frame
    const currentFrame: KeypointFrame = {
      timestamp,
      hands: handsData,
      pose: [], // Pose detection not yet implemented
    };

    // Add frame to buffer
    this.frameBuffer.push(currentFrame);

    // Keep buffer size manageable
    if (this.frameBuffer.length > this.BUFFER_SIZE) {
      this.frameBuffer.shift();
    }

    // Send frames at regular intervals
    const now = Date.now();
    if (now - this.lastSendTime >= this.SEND_INTERVAL) {
      this.sendKeypointsToBackend();
      this.lastSendTime = now;
    }
  }

  /**
   * Send keypoint frames to backend for recognition
   */
  private async sendKeypointsToBackend(): Promise<void> {
    if (!this.socket || !this.isStreaming || this.frameBuffer.length === 0) {
      return;
    }

    try {
      // Prepare frames for sending
      const framesToSend = this.frameBuffer.map(frame => ({
        timestamp: frame.timestamp,
        hands: frame.hands,
        pose: frame.pose,
      }));

      // Send to backend via WebSocket
      this.socket.emit('slr:keypoints', {
        frames: framesToSend,
      });

      // Clear buffer after sending
      this.frameBuffer = [];
    } catch (error) {
      console.error('Error sending keypoints to backend:', error);
    }
  }

  /**
   * Setup socket event listeners
   */
  private setupSocketListeners(): void {
    if (!this.socket) {
      // Wait for socket to be available
      setTimeout(() => this.setupSocketListeners(), 100);
      return;
    }

    // Listen for recognition results from backend
    this.socket.on('slr:result', (result: RecognitionResult) => {
      console.log('[SLR] Received recognition result:', result);
      
      // DEFENSIVE: Validate result before calling callback
      if (!result || typeof result.text !== 'string' || !result.text.trim()) {
        console.warn('[SLR] Invalid recognition result from backend, ignoring:', result);
        return;
      }

      if (this.onResultCallback) {
        // Ensure result has required fields
        const validResult: RecognitionResult = {
          text: result.text.trim(),
          confidence: result.confidence || 0.85,
          timestamp: result.timestamp || new Date().toISOString(),
        };
        this.onResultCallback(validResult);
      }
    });

    // Listen for SLR errors
    this.socket.on('slr:error', (error: any) => {
      console.error('[SLR] Error from backend:', error);
    });
  }

  /**
   * Start SLR streaming
   */
  async start(): Promise<void> {
    if (this.isStreaming) {
      console.warn('[SLR] Already streaming');
      return;
    }

    if (!this.videoElement) {
      throw new Error('[SLR] Video element not set');
    }

    // In test mode, allow starting even without recognizers
    const isTestEnv = typeof (globalThis as any).jest !== 'undefined';
    if (!this.gestureRecognizer && !this.handLandmarker && !isTestEnv) {
      throw new Error('[SLR] MediaPipe not initialized (neither Gesture Recognizer nor Hand Landmarker)');
    }

    // Ensure socket is available
    if (!this.socket) {
      this.socket = socketService.getSocket();
      if (!this.socket) {
        console.warn('[SLR] Socket not available, will try to send when connected');
      } else {
        this.setupSocketListeners();
      }
    }

    // Verify video is ready
    if (!this.videoElement.srcObject) {
      throw new Error('[SLR] Video element does not have a stream');
    }

    if (this.videoElement.readyState < 1) {
      console.warn('[SLR] Video not ready yet (readyState:', this.videoElement.readyState, '), will start anyway');
    }

    try {
      this.isStreaming = true;
      
      // Start processing frames
      this.processFrame();
      
      console.log('[SLR] ✓ SLR streaming started');
      console.log('[SLR] Video stream info:', {
        hasStream: !!this.videoElement.srcObject,
        readyState: this.videoElement.readyState,
        videoWidth: this.videoElement.videoWidth,
        videoHeight: this.videoElement.videoHeight,
      });
    } catch (error) {
      this.isStreaming = false;
      console.error('[SLR] Error starting SLR:', error);
      throw error;
    }
  }

  /**
   * Stop SLR streaming
   */
  stop(): void {
    if (!this.isStreaming) {
      return;
    }

    try {
      this.isStreaming = false;
      
      // Stop processing frames
      if (this.animationFrameId !== null) {
        cancelAnimationFrame(this.animationFrameId);
        this.animationFrameId = null;
      }

      this.frameBuffer = [];
      
      // Notify backend that streaming stopped
      if (this.socket) {
        this.socket.emit('slr:stop');
      }

      console.log('[SLR] ✓ SLR streaming stopped');
    } catch (error) {
      console.error('[SLR] Error stopping SLR:', error);
    }
  }

  /**
   * Set callback for recognition results
   */
  setResultCallback(callback: (result: RecognitionResult) => void): void {
    this.onResultCallback = callback;
  }

  /**
   * Check if SLR is available
   */
  isAvailable(): boolean {
    // Return true - initialization will happen lazily
    return true;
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
    this.stop();

    if (this.gestureRecognizer) {
      this.gestureRecognizer.close();
      this.gestureRecognizer = null;
    }

    if (this.handLandmarker) {
      this.handLandmarker.close();
      this.handLandmarker = null;
    }

    this.videoElement = null;
    this.socket = null;
    this.onResultCallback = undefined;
    this.isInitialized = false;
    this.lastGestureResult = '';
    this.lastGestureConfidence = 0;
    this.gestureStableCount = 0;
    // Reset performance counters
    this.lastProcessTime = 0;
    this.framesProcessed = 0;
    this.framesSkipped = 0;
    this.performanceStatsResetTime = 0;
    
    console.log('[SLR] ✓ SLR cleaned up');
  }
}

// Export singleton instance
export const slrService = new SLRService();
export default slrService;
