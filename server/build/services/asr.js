"use strict";
/**
 * ASR (Automatic Speech Recognition) Service
 * Handles real-time speech-to-text transcription using Google Cloud Speech-to-Text API
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.asrService = void 0;
const speech_1 = require("@google-cloud/speech");
/**
 * ASR Service Class
 * Manages Google Cloud Speech-to-Text streaming recognition sessions
 */
class ASRService {
    constructor() {
        this.speechClient = null;
        this.activeStreams = new Map();
        this.io = null;
        // Lazy initialization - don't create client immediately
        // Client will be created on first use
        this.config = {
            encoding: 'LINEAR16',
            sampleRateHertz: 16000,
            languageCode: 'en-US',
            alternativeLanguageCodes: [],
            enableAutomaticPunctuation: true,
            enableWordTimeOffsets: false,
            maxAlternatives: 1,
        };
        console.log('✓ ASR Service initialized (lazy mode)');
    }
    /**
     * Lazy initialization of Google Cloud Speech client
     */
    async ensureSpeechClient() {
        if (this.speechClient) {
            return;
        }
        // Only create client if credentials are available
        const hasCredentials = !!process.env.GOOGLE_APPLICATION_CREDENTIALS;
        if (!hasCredentials) {
            console.log('ASR: Google Cloud credentials not configured. Speech-to-text disabled.');
            return;
        }
        try {
            this.speechClient = new speech_1.SpeechClient({
                // Set credentials via environment variable or service account file
                projectId: process.env.GOOGLE_CLOUD_PROJECT_ID,
            });
            console.log('✓ ASR: Google Cloud Speech client initialized');
        }
        catch (error) {
            console.error('✗ Failed to initialize ASR Speech client:', error);
            console.log('ASR features will be disabled.');
        }
    }
    /**
     * Initialize Socket.IO instance
     */
    initialize(io) {
        this.io = io;
        console.log('✓ ASR Service connected to Socket.IO');
    }
    /**
     * Check if ASR is available
     */
    isAvailable() {
        return this.speechClient !== null && this.io !== null;
    }
    /**
     * Start streaming recognition for a participant
     */
    async startStream(socketId, meetingId) {
        if (!this.io) {
            console.warn('ASR Socket.IO not initialized, skipping stream start');
            return;
        }
        // Lazy initialize the speech client
        await this.ensureSpeechClient();
        if (!this.speechClient) {
            console.warn('ASR: Google Cloud Speech client not available, skipping stream start');
            return;
        }
        // End existing stream if any
        this.endStream(socketId);
        try {
            const streamId = `${meetingId}_${socketId}`;
            // Create recognition stream
            const recognizeStream = this.speechClient
                .streamingRecognize({
                config: {
                    encoding: this.config.encoding,
                    sampleRateHertz: this.config.sampleRateHertz,
                    languageCode: this.config.languageCode,
                    enableAutomaticPunctuation: this.config.enableAutomaticPunctuation,
                },
            })
                .on('error', (error) => {
                console.error(`ASR stream error for ${socketId}:`, error);
                this.io?.to(`meeting:${meetingId}`).emit('asr:error', {
                    socketId,
                    error: error.message,
                });
            })
                .on('data', (data) => {
                this.handleTranscriptionResult(socketId, meetingId, data);
            });
            // Store stream
            this.activeStreams.set(streamId, {
                stream: recognizeStream,
                socketId,
                meetingId,
                createdAt: new Date(),
            });
            console.log(`✓ Started ASR stream for ${socketId} in meeting ${meetingId}`);
        }
        catch (error) {
            console.error(`Error starting ASR stream for ${socketId}:`, error);
        }
    }
    /**
     * End streaming recognition for a participant
     */
    endStream(socketId) {
        const streamId = Object.keys(Object.fromEntries(this.activeStreams)).find((id) => id.endsWith(`_${socketId}`));
        if (streamId) {
            const streamData = this.activeStreams.get(streamId);
            if (streamData && streamData.stream) {
                try {
                    streamData.stream.end();
                }
                catch (error) {
                    console.error(`Error ending stream for ${socketId}:`, error);
                }
            }
            this.activeStreams.delete(streamId);
            console.log(`✓ Ended ASR stream for ${socketId}`);
        }
    }
    /**
     * Process audio data from a participant
     */
    async processAudio(socketId, audioData) {
        const streamId = Object.keys(Object.fromEntries(this.activeStreams)).find((id) => id.endsWith(`_${socketId}`));
        if (!streamId) {
            console.warn(`No active stream found for ${socketId}`);
            return;
        }
        const streamData = this.activeStreams.get(streamId);
        if (!streamData || !streamData.stream) {
            console.warn(`Stream not found for ${socketId}`);
            return;
        }
        try {
            // Write audio data to stream
            streamData.stream.write(audioData);
        }
        catch (error) {
            console.error(`Error processing audio for ${socketId}:`, error);
        }
    }
    /**
     * Handle transcription results from Google Cloud Speech
     */
    handleTranscriptionResult(socketId, meetingId, data) {
        try {
            const results = data.results;
            if (!results || results.length === 0) {
                return;
            }
            // Get all results
            let transcript = '';
            let isFinal = false;
            let confidence = 0;
            for (const result of results) {
                if (result.alternatives && result.alternatives.length > 0) {
                    const alternative = result.alternatives[0];
                    transcript += alternative.transcript + ' ';
                    confidence = Math.max(confidence, alternative.confidence || 0.8);
                }
                if (result.isFinalResult) {
                    isFinal = true;
                }
            }
            // SERVER-SIDE VALIDATION: Ensure transcript is valid before broadcasting
            const trimmedTranscript = transcript.trim();
            if (trimmedTranscript && trimmedTranscript.length > 0) {
                // Validate speakerId
                if (!socketId || typeof socketId !== 'string') {
                    console.warn(`[ASR] Invalid socketId for transcription, skipping broadcast`);
                    return;
                }
                // Broadcast transcription to meeting participants
                const transcription = {
                    speakerId: socketId,
                    text: trimmedTranscript,
                    confidence: typeof confidence === 'number' ? Math.max(0, Math.min(1, confidence)) : 0.85,
                    isFinal: !!isFinal,
                    timestamp: new Date().toISOString(),
                };
                console.log(`[ASR] Broadcasting transcription for ${socketId}:`, {
                    text: transcription.text.substring(0, 50), // Log preview only
                    isFinal: transcription.isFinal,
                    confidence: transcription.confidence,
                });
                // Broadcast via Socket.IO
                if (this.io) {
                    this.io.to(`meeting:${meetingId}`).emit('asr:transcription', transcription);
                }
            }
            else {
                console.log(`[ASR] Empty transcript from ${socketId}, skipping broadcast`);
            }
        }
        catch (error) {
            console.error('Error handling transcription result:', error);
        }
    }
    /**
     * End all streams for a meeting
     */
    endMeetingStreams(meetingId) {
        const meetingStreams = Object.keys(Object.fromEntries(this.activeStreams)).filter((id) => id.startsWith(`${meetingId}_`));
        meetingStreams.forEach((streamId) => {
            const streamData = this.activeStreams.get(streamId);
            if (streamData) {
                this.endStream(streamData.socketId);
            }
        });
        console.log(`✓ Ended all ASR streams for meeting ${meetingId}`);
    }
    /**
     * Get active stream count
     */
    getActiveStreamCount() {
        return this.activeStreams.size;
    }
    /**
     * Cleanup all streams
     */
    cleanup() {
        this.activeStreams.forEach((streamData, streamId) => {
            if (streamData.stream) {
                try {
                    streamData.stream.end();
                }
                catch (error) {
                    console.error(`Error ending stream ${streamId}:`, error);
                }
            }
        });
        this.activeStreams.clear();
        console.log('✓ ASR Service cleaned up');
    }
}
// Export singleton instance
exports.asrService = new ASRService();
exports.default = exports.asrService;
