"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.isValidMeetingId = exports.generateMeetingId = void 0;
const nanoid_1 = require("nanoid");
const config_1 = __importDefault(require("../config"));
const Meeting_1 = __importDefault(require("../models/Meeting"));
/**
 * Generate a secure, URL-safe meeting ID
 * Uses nanoid with configurable alphabet and length
 * Handles collisions by retrying if ID already exists
 *
 * @returns Promise<string> - Unique meeting ID
 */
const generateMeetingId = async (maxRetries = 5) => {
    const alphabet = config_1.default.meeting.idAlphabet;
    const length = config_1.default.meeting.idLength;
    // Create nanoid generator with custom alphabet
    const generateId = (0, nanoid_1.customAlphabet)(alphabet, length);
    for (let attempt = 0; attempt < maxRetries; attempt++) {
        const meetingId = generateId();
        // Check if meeting ID already exists
        const existing = await Meeting_1.default.findOne({ meetingId });
        if (!existing) {
            return meetingId;
        }
        // If we've exhausted retries, throw error
        if (attempt === maxRetries - 1) {
            throw new Error(`Failed to generate unique meeting ID after ${maxRetries} attempts. Consider increasing MEETING_ID_LENGTH or changing MEETING_ID_ALPHABET.`);
        }
    }
    // This should never be reached, but TypeScript needs it
    throw new Error('Failed to generate meeting ID');
};
exports.generateMeetingId = generateMeetingId;
/**
 * Validate meeting ID format
 * Ensures ID matches expected length and character set
 *
 * @param meetingId - Meeting ID to validate
 * @returns boolean - True if valid format
 */
const isValidMeetingId = (meetingId) => {
    const expectedLength = config_1.default.meeting.idLength;
    const alphabet = config_1.default.meeting.idAlphabet;
    if (meetingId.length !== expectedLength) {
        return false;
    }
    // Check if all characters are in the allowed alphabet
    for (const char of meetingId) {
        if (!alphabet.includes(char)) {
            return false;
        }
    }
    return true;
};
exports.isValidMeetingId = isValidMeetingId;
