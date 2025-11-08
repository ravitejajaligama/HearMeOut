"use strict";
/**
 * Sign Language Recognition (SLR) Service
 * Communicates with Python ML service for sign recognition
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.slrService = void 0;
const axios_1 = __importDefault(require("axios"));
/**
 * SLR Service Class
 * Manages communication with Python ML service
 */
class SLRService {
    constructor() {
        this.activeProcessors = new Map();
        this.mlServiceUrl = process.env.ML_SERVICE_URL || 'http://localhost:5000';
        console.log('✓ SLR Service initialized');
    }
    /**
     * Check if ML service is available
     */
    async isAvailable() {
        try {
            const response = await axios_1.default.get(`${this.mlServiceUrl}/health`, {
                timeout: 5000,
            });
            return response.data.status === 'healthy';
        }
        catch (error) {
            console.warn('ML service not available:', error);
            return false;
        }
    }
    /**
     * Recognize sign from keypoint frames
     */
    async recognize(frames) {
        try {
            const response = await axios_1.default.post(`${this.mlServiceUrl}/recognize`, { frames }, { timeout: 3000 });
            return response.data;
        }
        catch (error) {
            console.error('SLR recognition error:', error);
            return {
                text: '[Camera Unclear]',
                confidence: 0.0,
                timestamp: new Date().toISOString(),
            };
        }
    }
    /**
     * Process keypoints for a participant
     */
    processKeypoints(socketId, frames) {
        // Clear existing processor
        const existingProcessor = this.activeProcessors.get(socketId);
        if (existingProcessor) {
            clearTimeout(existingProcessor);
        }
        // Process frames (debounced)
        const processor = setTimeout(async () => {
            try {
                const result = await this.recognize(frames);
                // Emit result via socket
                // Note: Socket reference needs to be passed from calling code
                console.log(`SLR result for ${socketId}:`, result);
                // Remove processor
                this.activeProcessors.delete(socketId);
            }
            catch (error) {
                console.error(`SLR processing error for ${socketId}:`, error);
                this.activeProcessors.delete(socketId);
            }
        }, 100); // Wait 100ms for more frames to arrive
        this.activeProcessors.set(socketId, processor);
    }
    /**
     * Stop processing for a participant
     */
    stopProcessing(socketId) {
        const processor = this.activeProcessors.get(socketId);
        if (processor) {
            clearTimeout(processor);
            this.activeProcessors.delete(socketId);
        }
    }
    /**
     * Cleanup all processors
     */
    cleanup() {
        this.activeProcessors.forEach((processor) => {
            clearTimeout(processor);
        });
        this.activeProcessors.clear();
        console.log('✓ SLR Service cleaned up');
    }
}
// Export singleton instance
exports.slrService = new SLRService();
exports.default = exports.slrService;
