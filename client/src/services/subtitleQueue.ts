/**
 * Real-Time Subtitles Integration Service
 * Combines, queues, and displays both speech and sign language subtitles
 * Implements priority queue ordered by timestamp (SRS FR5, SDD Alg. 2)
 */

import { Caption } from '@/types';

export interface QueuedCaption {
  caption: Caption;
  priority: number; // Timestamp-based priority
  queueIndex: number;
}

export interface TranscriptExportOptions {
  format: 'vtt' | 'srt';
  includeTimestamps: boolean;
  includeConfidence: boolean;
  includeType: boolean; // Include 'speech' or 'sign' type
}

/**
 * Subtitle Queue Service
 * Manages priority queue for captions with timestamp ordering
 */
class SubtitleQueueService {
  private captionQueue: QueuedCaption[] = [];
  private displayedCaptions: Map<string, Caption> = new Map(); // userId -> latest caption
  private maxQueueSize: number = 1000; // Maximum captions to keep in queue
  private onCaptionUpdateCallback?: (captions: Map<string, Caption>) => void;

  /**
   * Add caption to priority queue
   * @param caption - Caption to add
   */
  addCaption(caption: Caption): void {
    // DEFENSIVE CHECK: Validate caption before processing
    if (!caption || typeof caption.text !== 'string' || !caption.text.trim()) {
      console.warn('[SubtitleQueue] Invalid caption ignored:', {
        hasCaption: !!caption,
        hasText: !!caption?.text,
        textType: typeof caption?.text,
        caption: caption,
      });
      return;
    }

    // Ensure speakerId exists
    if (!caption.speakerId) {
      console.warn('[SubtitleQueue] Caption missing speakerId, using fallback');
      caption.speakerId = 'unknown';
    }

    const timestamp = new Date(caption.timestamp).getTime();
    const priority = timestamp; // Use timestamp as priority (lower = earlier)

    // Create queued caption
    const queuedCaption: QueuedCaption = {
      caption,
      priority,
      queueIndex: this.captionQueue.length,
    };

    // Insert into queue maintaining priority order (min-heap-like)
    this.insertInOrder(queuedCaption);

    // Trim queue if too large
    if (this.captionQueue.length > this.maxQueueSize) {
      this.captionQueue.shift(); // Remove oldest
    }

    // Update displayed captions map (latest per userId)
    this.displayedCaptions.set(caption.speakerId, caption);

    // Notify callback
    this.onCaptionUpdateCallback?.(this.displayedCaptions);

    // Safe substring with defensive check
    const textPreview = caption.text ? caption.text.substring(0, 30) : '';
    console.log('[SubtitleQueue] Added caption:', {
      speakerId: caption.speakerId,
      text: textPreview,
      type: caption.type,
      timestamp: caption.timestamp,
      queueSize: this.captionQueue.length,
    });
  }

  /**
   * Insert caption in priority order (by timestamp)
   */
  private insertInOrder(queuedCaption: QueuedCaption): void {
    // Binary search for insertion point
    let left = 0;
    let right = this.captionQueue.length;

    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (this.captionQueue[mid].priority <= queuedCaption.priority) {
        left = mid + 1;
      } else {
        right = mid;
      }
    }

    this.captionQueue.splice(left, 0, queuedCaption);
  }

  /**
   * Get latest caption for a user
   */
  getLatestCaption(userId: string): Caption | undefined {
    return this.displayedCaptions.get(userId);
  }

  /**
   * Get all displayed captions (latest per user)
   */
  getAllDisplayedCaptions(): Map<string, Caption> {
    return new Map(this.displayedCaptions);
  }

  /**
   * Get captions for a specific user
   */
  getUserCaptions(userId: string): Caption[] {
    return this.captionQueue
      .filter((qc) => qc.caption.speakerId === userId)
      .map((qc) => qc.caption)
      .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  }

  /**
   * Remove user's captions (when user leaves)
   */
  removeUserCaptions(userId: string): void {
    this.captionQueue = this.captionQueue.filter(
      (qc) => qc.caption.speakerId !== userId
    );
    this.displayedCaptions.delete(userId);
    this.onCaptionUpdateCallback?.(this.displayedCaptions);
  }

  /**
   * Clear all captions
   */
  clear(): void {
    this.captionQueue = [];
    this.displayedCaptions.clear();
    this.onCaptionUpdateCallback?.(this.displayedCaptions);
  }

  /**
   * Set callback for caption updates
   */
  setCaptionUpdateCallback(callback: (captions: Map<string, Caption>) => void): void {
    this.onCaptionUpdateCallback = callback;
  }

  /**
   * Export transcript in VTT format
   */
  exportVTT(options: TranscriptExportOptions = {
    format: 'vtt',
    includeTimestamps: true,
    includeConfidence: false,
    includeType: false,
  }): string {
    const sortedCaptions = [...this.captionQueue]
      .sort((a, b) => a.priority - b.priority)
      .map((qc) => qc.caption);

    let vtt = 'WEBVTT\n\n';

    sortedCaptions.forEach((caption, index) => {
      const startTime = this.formatVTTTime(new Date(caption.timestamp));
      // Estimate end time (3 seconds default, or next caption start)
      const endTime = index < sortedCaptions.length - 1
        ? this.formatVTTTime(new Date(sortedCaptions[index + 1].timestamp))
        : this.formatVTTTime(new Date(new Date(caption.timestamp).getTime() + 3000));

      vtt += `${index + 1}\n`;
      vtt += `${startTime} --> ${endTime}\n`;

      // Add metadata if requested (defensive check for text)
      let text = typeof caption.text === 'string' ? caption.text : '';
      if (options.includeType) {
        text += ` [${caption.type}]`;
      }
      if (options.includeConfidence && caption.confidence) {
        text += ` (${Math.round(caption.confidence * 100)}%)`;
      }

      vtt += `<v ${caption.speakerId || 'unknown'}>${text}\n\n`;
    });

    return vtt;
  }

  /**
   * Export transcript in SRT format
   */
  exportSRT(options: TranscriptExportOptions = {
    format: 'srt',
    includeTimestamps: true,
    includeConfidence: false,
    includeType: false,
  }): string {
    const sortedCaptions = [...this.captionQueue]
      .sort((a, b) => a.priority - b.priority)
      .map((qc) => qc.caption);

    let srt = '';

    sortedCaptions.forEach((caption, index) => {
      const startTime = this.formatSRTTime(new Date(caption.timestamp));
      // Estimate end time (3 seconds default, or next caption start)
      const endTime = index < sortedCaptions.length - 1
        ? this.formatSRTTime(new Date(sortedCaptions[index + 1].timestamp))
        : this.formatSRTTime(new Date(new Date(caption.timestamp).getTime() + 3000));

      srt += `${index + 1}\n`;
      srt += `${startTime} --> ${endTime}\n`;

      // Add metadata if requested (defensive check for text)
      let text = typeof caption.text === 'string' ? caption.text : '';
      if (options.includeType) {
        text += ` [${caption.type}]`;
      }
      if (options.includeConfidence && caption.confidence) {
        text += ` (${Math.round(caption.confidence * 100)}%)`;
      }

      srt += `${text}\n\n`;
    });

    return srt;
  }

  /**
   * Format time for VTT (HH:MM:SS.mmm)
   */
  private formatVTTTime(date: Date): string {
    const hours = String(date.getUTCHours()).padStart(2, '0');
    const minutes = String(date.getUTCMinutes()).padStart(2, '0');
    const seconds = String(date.getUTCSeconds()).padStart(2, '0');
    const milliseconds = String(date.getUTCMilliseconds()).padStart(3, '0');
    return `${hours}:${minutes}:${seconds}.${milliseconds}`;
  }

  /**
   * Format time for SRT (HH:MM:SS,mmm)
   */
  private formatSRTTime(date: Date): string {
    const hours = String(date.getUTCHours()).padStart(2, '0');
    const minutes = String(date.getUTCMinutes()).padStart(2, '0');
    const seconds = String(date.getUTCSeconds()).padStart(2, '0');
    const milliseconds = String(date.getUTCMilliseconds()).padStart(3, '0');
    return `${hours}:${minutes}:${seconds},${milliseconds}`;
  }

  /**
   * Download transcript as file
   */
  downloadTranscript(format: 'vtt' | 'srt', filename?: string): void {
    const content = format === 'vtt'
      ? this.exportVTT()
      : this.exportSRT();

    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename || `transcript_${new Date().toISOString()}.${format}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Get queue statistics
   */
  getStats(): {
    totalCaptions: number;
    uniqueUsers: number;
    oldestTimestamp: Date | null;
    newestTimestamp: Date | null;
  } {
    if (this.captionQueue.length === 0) {
      return {
        totalCaptions: 0,
        uniqueUsers: 0,
        oldestTimestamp: null,
        newestTimestamp: null,
      };
    }

    const sorted = [...this.captionQueue].sort((a, b) => a.priority - b.priority);
    const uniqueUsers = new Set(this.captionQueue.map((qc) => qc.caption.speakerId)).size;

    return {
      totalCaptions: this.captionQueue.length,
      uniqueUsers,
      oldestTimestamp: new Date(sorted[0].caption.timestamp),
      newestTimestamp: new Date(sorted[sorted.length - 1].caption.timestamp),
    };
  }
}

// Export singleton instance
export const subtitleQueueService = new SubtitleQueueService();
export default subtitleQueueService;

