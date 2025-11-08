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
// Audit log schema definition
const auditLogSchema = new mongoose_1.Schema({
    actor: {
        type: mongoose_1.Schema.Types.Mixed, // Can be ObjectId or String
        required: true,
    },
    actorIp: {
        type: String,
        trim: true,
    },
    meetingId: {
        type: String,
        trim: true,
        index: true,
    },
    action: {
        type: String,
        required: true,
        index: true,
    },
    target: {
        type: {
            type: String,
            required: false,
        },
        id: {
            type: String,
            required: false,
        },
    },
    details: {
        type: mongoose_1.Schema.Types.Mixed,
        default: {},
    },
    ts: {
        type: Date,
        default: Date.now,
        required: true,
        index: true,
    },
}, {
    timestamps: false, // We use ts field instead
});
// Indexes for efficient querying
auditLogSchema.index({ ts: 1 });
auditLogSchema.index({ actor: 1, ts: -1 });
auditLogSchema.index({ meetingId: 1, ts: -1 });
auditLogSchema.index({ action: 1, ts: -1 });
// TTL index for automatic deletion if retention days is set
const retentionDays = parseInt(process.env.CONSENT_AUDIT_RETENTION_DAYS || '0', 10);
if (retentionDays > 0) {
    // TTL index in seconds (retentionDays * 24 * 60 * 60)
    auditLogSchema.index({ ts: 1 }, {
        expireAfterSeconds: retentionDays * 24 * 60 * 60,
        name: 'auditLogTTL',
    });
}
const AuditLog = mongoose_1.default.model('AuditLog', auditLogSchema);
exports.default = AuditLog;
