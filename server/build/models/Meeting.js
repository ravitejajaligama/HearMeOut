"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const mongoose_1 = __importStar(require("mongoose"));
// Meeting schema definition
const participantSchema = new mongoose_1.Schema({
    user: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'User',
        required: false, // Optional for guests
    },
    name: {
        type: String,
        required: true,
    },
    role: {
        type: String,
        enum: ['host', 'participant', 'guest'],
        required: true,
    },
    muted: {
        type: Boolean,
        default: false,
    },
    joinedAt: {
        type: Date,
        default: Date.now,
    },
    leftAt: {
        type: Date,
        default: null,
    },
    consent: {
        transcriptAllowed: {
            type: Boolean,
            default: false,
        },
        recordingAllowed: {
            type: Boolean,
            default: false,
        },
        consentAt: {
            type: Date,
        },
        consentSource: {
            type: String,
            trim: true,
        },
    },
}, { _id: true });
const logSchema = new mongoose_1.Schema({
    event: {
        type: String,
        required: true,
    },
    actor: {
        type: String,
        required: true,
    },
    ts: {
        type: Date,
        default: Date.now,
    },
    meta: {
        type: mongoose_1.Schema.Types.Mixed,
        default: {},
    },
}, { _id: true });
const meetingSchema = new mongoose_1.Schema({
    meetingId: {
        type: String,
        required: true,
        unique: true,
        index: true,
    },
    title: {
        type: String,
        required: true,
        trim: true,
    },
    host: {
        type: mongoose_1.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
    },
    isPublic: {
        type: Boolean,
        default: false,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    participants: [participantSchema],
    logs: [logSchema],
}, {
    timestamps: true,
});
// Index for faster queries
meetingSchema.index({ meetingId: 1 });
meetingSchema.index({ host: 1 });
meetingSchema.index({ isActive: 1 });
// Helper method: Add participant
meetingSchema.methods.addParticipant = function (participant) {
    const newParticipant = {
        name: participant.name || 'Guest',
        role: participant.role || 'guest',
        muted: participant.muted ?? false,
        joinedAt: new Date(),
        leftAt: null,
        ...(participant.user && { user: participant.user }),
    };
    // Check if participant already exists (by user ID or name)
    const existingIndex = this.participants.findIndex((p) => (participant.user && p.user && p.user.toString() === participant.user.toString()) ||
        p.name === newParticipant.name);
    if (existingIndex >= 0) {
        // Update existing participant
        this.participants[existingIndex] = {
            ...this.participants[existingIndex],
            ...newParticipant,
            joinedAt: this.participants[existingIndex].joinedAt,
        };
        return this.participants[existingIndex];
    }
    else {
        // Add new participant
        this.participants.push(newParticipant);
        return this.participants[this.participants.length - 1];
    }
};
// Helper method: Remove participant
meetingSchema.methods.removeParticipant = function (userIdOrName) {
    const index = this.participants.findIndex((p) => (p.user && p.user.toString() === userIdOrName) ||
        p.name === userIdOrName);
    if (index >= 0) {
        this.participants[index].leftAt = new Date();
        return true;
    }
    return false;
};
// Helper method: Update participant
meetingSchema.methods.updateParticipant = function (userIdOrName, updates) {
    const participant = this.participants.find((p) => (p.user && p.user.toString() === userIdOrName) ||
        p.name === userIdOrName);
    if (participant) {
        Object.assign(participant, updates);
        return true;
    }
    return false;
};
// Helper method: Add log entry
meetingSchema.methods.addLog = function (event, actor, meta) {
    this.logs.push({
        event,
        actor,
        ts: new Date(),
        meta: meta || {},
    });
};
// Helper method: End meeting
meetingSchema.methods.endMeeting = function () {
    this.isActive = false;
    const now = new Date();
    this.participants.forEach((p) => {
        if (!p.leftAt) {
            p.leftAt = now;
        }
    });
    this.addLog('meeting_ended', 'system', { endedAt: now });
};
// Create and export the Meeting model
const Meeting = mongoose_1.default.model('Meeting', meetingSchema);
exports.default = Meeting;
