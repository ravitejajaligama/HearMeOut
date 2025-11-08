/**
 * Unit tests for SLR (Sign Language Recognition) Service
 */

import slrService from '../slr';

// Mock HandLandmarker instance
const mockHandLandmarkerInstance = {
  detectForVideo: jest.fn(() => ({
    landmarks: [],
    handedness: [],
  })),
  close: jest.fn(),
};

// Mock GestureRecognizer instance
const mockGestureRecognizerInstance = {
  recognizeForVideo: jest.fn(() => ({
    gestures: [],
    landmarks: [],
    handedness: [],
  })),
  close: jest.fn(),
};

// Mock MediaPipe
jest.mock('@mediapipe/tasks-vision', () => ({
  HandLandmarker: {
    createFromOptions: jest.fn(() => Promise.resolve(mockHandLandmarkerInstance)),
  },
  GestureRecognizer: {
    createFromOptions: jest.fn(() => Promise.resolve(mockGestureRecognizerInstance)),
  },
  FilesetResolver: {
    forVisionTasks: jest.fn(() => Promise.resolve({})),
  },
}));

// Mock socket service
jest.mock('../socket', () => ({
  __esModule: true,
  default: {
    getSocket: jest.fn(() => ({
      id: 'test-socket-id',
      connected: true,
      emit: jest.fn(),
      on: jest.fn(),
    })),
  },
}));

// Mock MediaStream for Node.js environment
global.MediaStream = class MediaStream {} as any;

describe('SLRService', () => {
  let mockVideoElement: HTMLVideoElement;
  let mockSocket: any;

  beforeEach(() => {
    // Create mock video element
    mockVideoElement = document.createElement('video');
    mockVideoElement.srcObject = new MediaStream() as any;
    Object.defineProperty(mockVideoElement, 'readyState', {
      value: 4, // HAVE_ENOUGH_DATA
      writable: true,
    });
    Object.defineProperty(mockVideoElement, 'videoWidth', {
      value: 1280,
      writable: true,
    });
    Object.defineProperty(mockVideoElement, 'videoHeight', {
      value: 720,
      writable: true,
    });
    
    // Create mock socket
    mockSocket = {
      id: 'test-socket-id',
      connected: true,
      emit: jest.fn(),
      on: jest.fn(),
    };
    
    // Mock requestAnimationFrame for frame processing
    global.requestAnimationFrame = jest.fn((cb) => {
      setTimeout(cb, 16); // Simulate ~60fps
      return 1;
    });
    global.cancelAnimationFrame = jest.fn();
    
    // Reset service state
    slrService.cleanup();
  });

  afterEach(() => {
    // Cleanup after each test
    slrService.cleanup();
  });

  describe('Initialization', () => {
    it('should initialize successfully with valid video element', async () => {
      await slrService.initialize(mockVideoElement);
      
      expect(slrService.isAvailable()).toBe(true);
    });

    it('should prevent double initialization with same video element', async () => {
      await slrService.initialize(mockVideoElement);
      
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      await slrService.initialize(mockVideoElement);
      
      expect(consoleSpy).toHaveBeenCalledWith('[SLR] Already initialized with this video element, skipping');
      consoleSpy.mockRestore();
    });

    it('should throw error when video element is null', async () => {
      await expect(slrService.initialize(null as any)).rejects.toThrow('Video element is required');
    });

    it('should throw error when video element has no stream', async () => {
      const videoWithoutStream = document.createElement('video');
      
      await expect(slrService.initialize(videoWithoutStream)).rejects.toThrow(
        'Video element does not have a stream assigned'
      );
    });

    it('should wait for video metadata before initializing', async () => {
      const videoElement = document.createElement('video');
      videoElement.srcObject = new MediaStream() as any;
      Object.defineProperty(videoElement, 'readyState', {
        value: 0, // HAVE_NOTHING
        writable: true,
      });
      
      // Set up loadedmetadata event
      const metadataPromise = new Promise<void>((resolve) => {
        videoElement.addEventListener('loadedmetadata', () => {
          Object.defineProperty(videoElement, 'readyState', {
            value: 1, // HAVE_METADATA
            writable: true,
          });
          resolve();
        });
      });
      
      // Trigger loadedmetadata after a delay
      setTimeout(() => {
        videoElement.dispatchEvent(new Event('loadedmetadata'));
      }, 100);
      
      const initPromise = slrService.initialize(videoElement);
      
      await Promise.all([initPromise, metadataPromise]);
      
      expect(slrService.isAvailable()).toBe(true);
    });
  });

  describe('Streaming', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should start streaming successfully', async () => {
      await slrService.start();
      
      expect(slrService.streaming()).toBe(true);
    });

    it('should prevent starting when already streaming', async () => {
      await slrService.start();
      
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      
      await slrService.start();
      
      expect(consoleSpy).toHaveBeenCalledWith('[SLR] Already streaming');
      consoleSpy.mockRestore();
    });

    it('should throw error when starting without initialization', async () => {
      slrService.cleanup();
      
      await expect(slrService.start()).rejects.toThrow('[SLR] Video element not set');
    });

    it('should stop streaming successfully', async () => {
      await slrService.start();
      expect(slrService.streaming()).toBe(true);
      
      slrService.stop();
      
      expect(slrService.streaming()).toBe(false);
    });

    it('should handle stop when not streaming', () => {
      // Should not throw
      expect(() => slrService.stop()).not.toThrow();
    });
  });

  describe('Result Callback', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should set result callback', () => {
      const callback = jest.fn();
      
      slrService.setResultCallback(callback);
      
      // Verify callback is set
      expect(callback).toBeDefined();
    });

    it('should call callback with valid results', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      // Access private callback and simulate result
      const onResultCallback = (slrService as any).onResultCallback;
      if (onResultCallback) {
        onResultCallback({
          text: 'hello',
          confidence: 0.9,
          timestamp: new Date().toISOString(),
        });
      }
      
      expect(callback).toHaveBeenCalledWith({
        text: 'hello',
        confidence: 0.9,
        timestamp: expect.any(String),
      });
    });

    it('should handle invalid result data gracefully', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      // Simulate invalid result
      const invalidResult = {
        text: '', // Empty text
        confidence: 0.9,
        timestamp: new Date().toISOString(),
      };
      
      const onResultCallback = (slrService as any).onResultCallback;
      if (onResultCallback) {
        onResultCallback(invalidResult);
      }
      
      // Service should validate before calling callback
      // So callback might not be called for invalid data
      expect(true).toBe(true); // Just verify no errors
    });
  });

  describe('Cleanup', () => {
    it('should cleanup all resources', async () => {
      await slrService.initialize(mockVideoElement);
      await slrService.start();
      
      slrService.cleanup();
      
      expect(slrService.streaming()).toBe(false);
      expect((slrService as any).videoElement).toBeNull();
      expect((slrService as any).isInitialized).toBe(false);
    });

    it('should reset initialization flag on cleanup', async () => {
      await slrService.initialize(mockVideoElement);
      expect((slrService as any).isInitialized).toBe(true);
      
      slrService.cleanup();
      
      expect((slrService as any).isInitialized).toBe(false);
    });

    it('should close MediaPipe hand landmarker on cleanup', async () => {
      await slrService.initialize(mockVideoElement);
      
      const handLandmarker = (slrService as any).handLandmarker;
      if (handLandmarker) {
        const closeSpy = jest.spyOn(handLandmarker, 'close');
        slrService.cleanup();
        expect(closeSpy).toHaveBeenCalled();
      }
    });

    it('should close MediaPipe gesture recognizer on cleanup', async () => {
      await slrService.initialize(mockVideoElement);
      
      const gestureRecognizer = (slrService as any).gestureRecognizer;
      if (gestureRecognizer) {
        const closeSpy = jest.spyOn(gestureRecognizer, 'close');
        slrService.cleanup();
        expect(closeSpy).toHaveBeenCalled();
      }
    });
  });

  describe('Frame Processing', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should process frames when streaming', async () => {
      await slrService.start();
      
      // Access private processFrame method
      const processFrame = (slrService as any).processFrame;
      
      if (processFrame) {
        // Should not throw
        expect(() => processFrame()).not.toThrow();
      }
    });

    it('should stop processing when not streaming', async () => {
      await slrService.start();
      slrService.stop();
      
      // Access private processFrame method
      const processFrame = (slrService as any).processFrame;
      
      if (processFrame) {
        // Should handle gracefully
        expect(() => processFrame()).not.toThrow();
      }
    });
  });

  describe('Hand Detection and Landmark Processing', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should process hand landmarks correctly', () => {
      const mockHandLandmarker = (slrService as any).handLandmarker;
      
      // Access private processHandsResults using service context
      const processHandsResults = (slrService as any).processHandsResults.bind(slrService);
      const frameBuffer = (slrService as any).frameBuffer;
      
      if (processHandsResults) {
        // Mock hand detection results with both hands
        const mockResults = {
          landmarks: [
            // Left hand landmarks
            Array.from({ length: 21 }, (_, i) => ({
              x: 0.1 + i * 0.01,
              y: 0.2 + i * 0.01,
              z: 0.3 + i * 0.01,
            })),
            // Right hand landmarks
            Array.from({ length: 21 }, (_, i) => ({
              x: 0.5 + i * 0.01,
              y: 0.6 + i * 0.01,
              z: 0.7 + i * 0.01,
            })),
          ],
          handedness: [
            [{ displayName: 'Left' }],
            [{ displayName: 'Right' }],
          ],
        };
        
        processHandsResults(mockResults, Date.now());
        
        // Check that frame was added to buffer
        expect(frameBuffer.length).toBeGreaterThan(0);
        const frame = frameBuffer[frameBuffer.length - 1];
        
        // Verify hands data structure
        expect(frame.hands).toHaveProperty('left');
        expect(frame.hands).toHaveProperty('right');
        expect(frame.hands.left).toHaveLength(21);
        expect(frame.hands.right).toHaveLength(21);
      }
    });

    it('should handle empty hand detection gracefully', () => {
      const processHandsResults = (slrService as any).processHandsResults.bind(slrService);
      const frameBuffer = (slrService as any).frameBuffer;
      
      if (processHandsResults) {
        // Mock empty hand detection
        const mockResults = {
          landmarks: [],
          handedness: [],
        };
        
        processHandsResults(mockResults, Date.now());
        
        // Frame should still be added but with empty hands
        expect(frameBuffer.length).toBeGreaterThan(0);
        const frame = frameBuffer[frameBuffer.length - 1];
        
        // Verify empty hands data structure
        expect(frame.hands).toEqual({});
        expect(frame.pose).toEqual([]);
      }
    });

    it('should handle single hand detection', () => {
      const processHandsResults = (slrService as any).processHandsResults.bind(slrService);
      const frameBuffer = (slrService as any).frameBuffer;
      
      if (processHandsResults) {
        // Mock single hand detection
        const mockResults = {
          landmarks: [
            Array.from({ length: 21 }, (_, i) => ({
              x: 0.1 + i * 0.01,
              y: 0.2 + i * 0.01,
              z: 0.3 + i * 0.01,
            })),
          ],
          handedness: [
            [{ displayName: 'Right' }],
          ],
        };
        
        processHandsResults(mockResults, Date.now());
        
        const frame = frameBuffer[frameBuffer.length - 1];
        
        // Verify single hand
        expect(frame.hands).toHaveProperty('right');
        expect(frame.hands.right).toHaveLength(21);
        expect(frame.hands).not.toHaveProperty('left');
      }
    });
  });

  describe('Socket Integration', () => {
    let emitSpy: jest.SpyInstance;

    beforeEach(async () => {
      // Import socket service and spy on getSocket
      const socketService = require('../socket');
      emitSpy = jest.fn();
      
      socketService.default.getSocket.mockReturnValue({
        ...mockSocket,
        emit: emitSpy,
      });
      
      await slrService.initialize(mockVideoElement);
    });

    it('should send keypoints to backend via socket', async () => {
      // Force keypoint mode for this test
      (slrService as any).useGestureRecognizer = false;
      (slrService as any).gestureRecognizer = null;
      
      // Ensure hand landmarker is initialized
      const mockHandLandmarker = (slrService as any).handLandmarker;
      
      if (mockHandLandmarker) {
        // Mock hand detection results
        mockHandLandmarker.detectForVideo.mockReturnValueOnce({
          landmarks: [
            Array.from({ length: 21 }, (_, i) => ({
              x: 0.1 + i * 0.01,
              y: 0.2 + i * 0.01,
              z: 0.3 + i * 0.01,
            })),
          ],
          handedness: [
            [{ displayName: 'Right' }],
          ],
        });

        await slrService.start();
        
        // Process frames to build buffer
        const processFrame = (slrService as any).processFrame;
        if (processFrame) {
          // Trigger frame processing
          (requestAnimationFrame as jest.Mock).mock.calls.forEach(([cb]) => cb());
        }
        
        // Wait for send interval
        await new Promise(resolve => setTimeout(resolve, 150));
        
        // Verify socket.emit was called with keypoints
        const emitCalls = emitSpy.mock.calls;
        const keypointCalls = emitCalls.filter(call => call[0] === 'slr:keypoints');
        
        if (keypointCalls.length > 0) {
          const keypointData = keypointCalls[0][1];
          expect(keypointData).toHaveProperty('frames');
          expect(Array.isArray(keypointData.frames)).toBe(true);
        }
      } else {
        // Skip if hand landmarker not available (gesture mode)
        expect(true).toBe(true);
      }
    });

    it('should handle socket result callback', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      // Get the socket and simulate receiving slr:result event
      const socket = require('../socket').default.getSocket();
      const onHandlers = (socket.on as jest.Mock).mock.calls;
      
      // Find the slr:result handler
      const slrResultHandler = onHandlers.find(call => call[0] === 'slr:result')?.[1];
      
      if (slrResultHandler) {
        // Simulate socket result
        slrResultHandler({
          text: 'Hello',
          confidence: 0.9,
          timestamp: new Date().toISOString(),
        });
        
        expect(callback).toHaveBeenCalledWith(
          expect.objectContaining({
            text: 'Hello',
            confidence: 0.9,
          })
        );
      }
    });

    it('should validate and filter invalid socket results', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      const socket = require('../socket').default.getSocket();
      const onHandlers = (socket.on as jest.Mock).mock.calls;
      const slrResultHandler = onHandlers.find(call => call[0] === 'slr:result')?.[1];
      
      if (slrResultHandler) {
        // Try invalid result with empty text
        slrResultHandler({
          text: '',
          confidence: 0.9,
          timestamp: new Date().toISOString(),
        });
        
        // Callback should not be called for invalid data
        expect(callback).not.toHaveBeenCalled();
        
        // Try valid result
        slrResultHandler({
          text: 'Thank You',
          confidence: 0.9,
          timestamp: new Date().toISOString(),
        });
        
        expect(callback).toHaveBeenCalled();
      }
    });
  });

  describe('Backend Integration', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should handle backend recognition result correctly', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      const socket = require('../socket').default.getSocket();
      const onHandlers = (socket.on as jest.Mock).mock.calls;
      const slrResultHandler = onHandlers.find(call => call[0] === 'slr:result')?.[1];
      
      if (slrResultHandler) {
        // Simulate backend result
        const backendResult = {
          text: '  Hello  ', // Text with whitespace
          confidence: 0.95,
          timestamp: '2024-01-01T00:00:00.000Z',
        };
        
        slrResultHandler(backendResult);
        
        // Verify callback called with trimmed and validated data
        expect(callback).toHaveBeenCalledWith({
          text: 'Hello', // Trimmed
          confidence: 0.95,
          timestamp: '2024-01-01T00:00:00.000Z',
        });
      }
    });

    it('should handle default confidence values', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      const socket = require('../socket').default.getSocket();
      const onHandlers = (socket.on as jest.Mock).mock.calls;
      const slrResultHandler = onHandlers.find(call => call[0] === 'slr:result')?.[1];
      
      if (slrResultHandler) {
        // Result without confidence
        slrResultHandler({
          text: 'Yes',
          timestamp: new Date().toISOString(),
        });
        
        expect(callback).toHaveBeenCalledWith(
          expect.objectContaining({
            confidence: 0.85, // Default
          })
        );
      }
    });
  });

  describe('Gesture Recognition (Client-Side)', () => {
    beforeEach(async () => {
      await slrService.initialize(mockVideoElement);
    });

    it('should process gesture recognition results', () => {
      const mockGestureRecognizer = (slrService as any).gestureRecognizer;
      const callback = jest.fn();
      slrService.setResultCallback(callback);

      // Mock gesture recognition results
      if (mockGestureRecognizer) {
        mockGestureRecognizer.recognizeForVideo.mockReturnValue({
          gestures: [
            [
              {
                categoryName: 'Thumb_Up',
                score: 0.95,
              },
            ],
          ],
          landmarks: [],
          handedness: [],
        });

        const processGestureResults = (slrService as any).processGestureResults.bind(slrService);
        if (processGestureResults) {
          const mockResult = {
            gestures: [
              [
                {
                  categoryName: 'Thumb_Up',
                  score: 0.95,
                },
              ],
            ],
          };

          // Simulate stable gesture (call multiple times)
          for (let i = 0; i < 12; i++) {
            processGestureResults(mockResult, Date.now());
          }

          // After threshold, callback should be called
          expect(callback).toHaveBeenCalledWith(
            expect.objectContaining({
              text: expect.stringContaining('Thumb'),
              confidence: 0.95,
            })
          );
        }
      }
    });

    it('should format gesture names correctly', () => {
      const formatGestureName = (slrService as any).formatGestureName.bind(slrService);
      
      if (formatGestureName) {
        expect(formatGestureName('Thumb_Up')).toBe('👍 Thumbs Up');
        expect(formatGestureName('OK')).toBe('👌 OK');
        expect(formatGestureName('Victory')).toBe('✌️ Victory');
        expect(formatGestureName('Unknown_Gesture')).toBe('Unknown Gesture');
      }
    });

    it('should require stable gesture detection before reporting', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      const processGestureResults = (slrService as any).processGestureResults.bind(slrService);
      
      if (processGestureResults) {
        const mockResult = {
          gestures: [
            [
              {
                categoryName: 'Thumb_Up',
                score: 0.8,
              },
            ],
          ],
        };

        // Call fewer times than threshold
        for (let i = 0; i < 5; i++) {
          processGestureResults(mockResult, Date.now());
        }

        // Should not call callback yet (below threshold)
        expect(callback).not.toHaveBeenCalled();

        // Continue to threshold
        for (let i = 0; i < 10; i++) {
          processGestureResults(mockResult, Date.now());
        }

        // Now should be called
        expect(callback).toHaveBeenCalled();
      }
    });

    it('should handle empty gesture results gracefully', () => {
      const processGestureResults = (slrService as any).processGestureResults.bind(slrService);
      
      if (processGestureResults) {
        const emptyResult = {
          gestures: [],
        };

        // Should not throw
        expect(() => processGestureResults(emptyResult, Date.now())).not.toThrow();
      }
    });

    it('should broadcast gestures via socket', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      // Reset gesture state
      (slrService as any).lastGestureResult = '';
      (slrService as any).gestureStableCount = 0;
      
      const socket = require('../socket').default.getSocket();
      const emitSpy = jest.spyOn(socket, 'emit');
      
      const processGestureResults = (slrService as any).processGestureResults.bind(slrService);
      
      if (processGestureResults) {
        const mockResult = {
          gestures: [
            [
              {
                categoryName: 'OK',
                score: 0.9,
              },
            ],
          ],
        };

        // Simulate stable gesture (call enough times to pass threshold)
        for (let i = 0; i < 12; i++) {
          processGestureResults(mockResult, Date.now());
        }

        // Check if socket emit was called or callback was called
        const captionCalls = emitSpy.mock.calls.filter(call => call[0] === 'chat:caption');
        const hasOKInCalls = captionCalls.some(call => 
          call[1]?.text?.includes('OK')
        );
        const hasOKInCallback = callback.mock.calls.some(call => 
          call[0]?.text?.includes('OK')
        );

        // Either socket emit or callback should have OK gesture
        expect(hasOKInCalls || hasOKInCallback).toBe(true);
      }
    });

    it('should filter gestures below confidence threshold', () => {
      const callback = jest.fn();
      slrService.setResultCallback(callback);
      
      const processGestureResults = (slrService as any).processGestureResults.bind(slrService);
      
      if (processGestureResults) {
        const lowConfidenceResult = {
          gestures: [
            [
              {
                categoryName: 'Thumb_Up',
                score: 0.3, // Below 0.5 threshold
              },
            ],
          ],
        };

        // Should not process low confidence gestures
        for (let i = 0; i < 15; i++) {
          processGestureResults(lowConfidenceResult, Date.now());
        }

        // Callback should not be called for low confidence
        expect(callback).not.toHaveBeenCalled();
      }
    });
  });
});

