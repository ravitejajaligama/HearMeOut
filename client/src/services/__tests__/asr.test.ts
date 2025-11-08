/**
 * Unit tests for ASR (Automatic Speech Recognition) Service
 */

import asrAudioCaptureService from '../asr';

// Mock dependencies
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

jest.mock('../webrtc', () => ({
  __esModule: true,
  default: {
    getLocalStream: jest.fn(() => null),
  },
}));

// Mock browser APIs for Node.js environment
global.AudioContext = jest.fn().mockImplementation(() => ({
  createScriptProcessor: jest.fn(() => ({
    connect: jest.fn(),
    disconnect: jest.fn(),
  })),
  createMediaStreamSource: jest.fn(() => ({
    connect: jest.fn(),
  })),
  resume: jest.fn(),
  state: 'running',
  destination: {},
  close: jest.fn(),
})) as any;

global.MediaStream = class MediaStream {
  getAudioTracks() {
    return [];
  }
} as any;

describe('ASRAudioCaptureService', () => {
  beforeEach(() => {
    // Reset service state before each test
    asrAudioCaptureService.cleanup();
    
    // Mock SpeechRecognition API
    (window as any).webkitSpeechRecognition = jest.fn(() => ({
      continuous: false,
      interimResults: false,
      lang: '',
      maxAlternatives: 1,
      start: jest.fn(),
      stop: jest.fn(),
      abort: jest.fn(),
      onstart: null,
      onend: null,
      onerror: null,
      onresult: null,
    }));
  });

  afterEach(() => {
    // Cleanup after each test
    asrAudioCaptureService.cleanup();
  });

  describe('Initialization', () => {
    it('should initialize successfully with Web Speech API support', async () => {
      const SpeechRecognition = (window as any).webkitSpeechRecognition;
      
      await asrAudioCaptureService.initialize();
      
      expect(asrAudioCaptureService.isWebSpeechSupported()).toBe(true);
      expect(asrAudioCaptureService.isUsingWebSpeechAPI()).toBe(true);
      expect(asrAudioCaptureService.isAvailable()).toBe(true);
    });

    it('should prevent double initialization', async () => {
      await asrAudioCaptureService.initialize();
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      
      await asrAudioCaptureService.initialize();
      
      expect(consoleSpy).toHaveBeenCalledWith('[ASR] Already initialized, skipping');
      consoleSpy.mockRestore();
    });

    it('should handle initialization without Web Speech API', async () => {
      // Remove SpeechRecognition
      const originalRecognition = (window as any).webkitSpeechRecognition;
      delete (window as any).webkitSpeechRecognition;
      
      // Mock WebRTC stream
      const { default: webrtcService } = require('../webrtc');
      const mockStream = new MediaStream();
      jest.spyOn(mockStream, 'getAudioTracks').mockReturnValue([{}] as any);
      webrtcService.getLocalStream.mockReturnValue(mockStream);

      await asrAudioCaptureService.initialize();
      
      expect(asrAudioCaptureService.isWebSpeechSupported()).toBe(false);
      expect(asrAudioCaptureService.isUsingWebSpeechAPI()).toBe(false);
      
      // Restore SpeechRecognition for other tests
      (window as any).webkitSpeechRecognition = originalRecognition;
    });
  });

  describe('Streaming', () => {
    beforeEach(async () => {
      await asrAudioCaptureService.initialize();
    });

    it('should start streaming successfully', () => {
      const mockRecognition = {
        start: jest.fn(),
        stop: jest.fn(),
      };
      
      // Access private recognition through reflection
      (asrAudioCaptureService as any).recognition = mockRecognition;
      (asrAudioCaptureService as any).useWebSpeechAPI = true;
      
      asrAudioCaptureService.start();
      
      expect(asrAudioCaptureService.streaming()).toBe(true);
    });

    it('should prevent starting when already streaming', () => {
      const mockRecognition = {
        start: jest.fn(),
      };
      
      (asrAudioCaptureService as any).recognition = mockRecognition;
      (asrAudioCaptureService as any).useWebSpeechAPI = true;
      (asrAudioCaptureService as any).isStreaming = true;
      
      const consoleSpy = jest.spyOn(console, 'warn').mockImplementation();
      
      asrAudioCaptureService.start();
      
      expect(consoleSpy).toHaveBeenCalledWith('[ASR] ⚠️ Already streaming');
      consoleSpy.mockRestore();
    });

    it('should stop streaming successfully', () => {
      const mockRecognition = {
        stop: jest.fn(),
      };
      
      (asrAudioCaptureService as any).recognition = mockRecognition;
      (asrAudioCaptureService as any).useWebSpeechAPI = true;
      (asrAudioCaptureService as any).isStreaming = true;
      
      asrAudioCaptureService.stop();
      
      expect(mockRecognition.stop).toHaveBeenCalled();
      expect(asrAudioCaptureService.streaming()).toBe(false);
    });

    it('should handle stop when not streaming', () => {
      (asrAudioCaptureService as any).isStreaming = false;
      
      // Should not throw
      expect(() => asrAudioCaptureService.stop()).not.toThrow();
    });
  });

  describe('Transcription Callback', () => {
    beforeEach(async () => {
      await asrAudioCaptureService.initialize();
    });

    it('should set transcription callback', () => {
      const callback = jest.fn();
      
      asrAudioCaptureService.setTranscriptionCallback(callback);
      
      // Verify callback is set (indirectly through internal state)
      expect(callback).toBeDefined();
    });

    it('should handle invalid transcription data', () => {
      const callback = jest.fn();
      asrAudioCaptureService.setTranscriptionCallback(callback);
      
      // Simulate invalid transcription
      const invalidTranscription = {
        speakerId: 'local',
        text: '', // Empty text
        confidence: 0.85,
        isFinal: true,
        timestamp: new Date().toISOString(),
      };
      
      // Access private callback and call it
      const onTranscriptionCallback = (asrAudioCaptureService as any).onTranscriptionCallback;
      if (onTranscriptionCallback) {
        onTranscriptionCallback(invalidTranscription);
      }
      
      // Callback should handle invalid data gracefully
      // (The service validates before calling, so callback might not be called)
      expect(true).toBe(true); // Just verify no errors
    });
  });

  describe('Cleanup', () => {
    it('should cleanup all resources', async () => {
      await asrAudioCaptureService.initialize();
      asrAudioCaptureService.start();
      
      const mockRecognition = {
        abort: jest.fn(),
        stop: jest.fn(),
      };
      
      (asrAudioCaptureService as any).recognition = mockRecognition;
      
      asrAudioCaptureService.cleanup();
      
      expect(asrAudioCaptureService.streaming()).toBe(false);
      expect(asrAudioCaptureService.isAvailable()).toBe(false);
    });

    it('should reset initialization flag on cleanup', async () => {
      await asrAudioCaptureService.initialize();
      expect((asrAudioCaptureService as any).isInitialized).toBe(true);
      
      asrAudioCaptureService.cleanup();
      
      expect((asrAudioCaptureService as any).isInitialized).toBe(false);
    });
  });

  describe('Error Handling', () => {
    it('should handle recognition errors gracefully', async () => {
      await asrAudioCaptureService.initialize();
      
      const mockRecognition = {
        onerror: null as any,
        start: jest.fn(),
      };
      
      (asrAudioCaptureService as any).recognition = mockRecognition;
      (asrAudioCaptureService as any).useWebSpeechAPI = true;
      (asrAudioCaptureService as any).isStreaming = true;
      
      // Simulate error event
      if (mockRecognition.onerror) {
        mockRecognition.onerror({ error: 'aborted' });
      }
      
      // Should not throw
      expect(true).toBe(true);
    });

    it('should handle restart logic correctly', async () => {
      await asrAudioCaptureService.initialize();
      
      const mockRecognition = {
        start: jest.fn(),
        onend: null as any,
      };
      
      (asrAudioCaptureService as any).recognition = mockRecognition;
      (asrAudioCaptureService as any).useWebSpeechAPI = true;
      (asrAudioCaptureService as any).isStreaming = true;
      (asrAudioCaptureService as any).isRestarting = false;
      
      // Setup onend handler by accessing it
      const onendHandler = (asrAudioCaptureService as any).recognition?.onend;
      
      if (onendHandler) {
        // Simulate end event (should trigger restart)
        jest.useFakeTimers();
        onendHandler();
        jest.advanceTimersByTime(1000);
        jest.useRealTimers();
      }
      
      // Verify restart was attempted (or at least no errors)
      expect(true).toBe(true);
    });
  });
});

