import React, { useEffect, useRef } from 'react';
import { Mic, MicOff, VideoOff } from 'lucide-react';
import { VideoTile as VideoTileType } from '@/types';

interface VideoTileProps {
  tile: VideoTileType;
  isLocal?: boolean;
  className?: string;
  onToggleExpand?: (participantId: string) => void;
}

/**
 * VideoTile component for displaying participant video/audio
 */
export const VideoTile: React.FC<VideoTileProps> = ({ tile, isLocal, className, onToggleExpand }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const lastTapRef = useRef<number | null>(null);
  const isScreenShareTile = Boolean(tile.isScreenShare);

  // Log caption changes
  useEffect(() => {
    if (tile.caption && tile.caption.text) {
      console.log('[VideoTile] Caption received:', {
        participantId: tile.participantId,
        participantName: tile.participantName,
        caption: tile.caption.text,
        isLocal,
      });
    }
  }, [tile.caption, tile.participantId, tile.participantName, isLocal]);

  useEffect(() => {
    // Set up video stream - always set it even if disabled, so we can toggle
    if (videoRef.current && tile.videoStream) {
      const videoTracks = tile.videoStream.getVideoTracks();
      console.log(`[VideoTile] Setting video stream for ${tile.participantName} (${tile.participantId}):`, {
        isLocal,
        streamId: tile.videoStream.id,
        videoTrackCount: videoTracks.length,
        videoTracks: videoTracks.map(t => ({
          id: t.id,
          enabled: t.enabled,
          readyState: t.readyState,
          muted: t.muted,
        })),
        isVideoEnabled: tile.isVideoEnabled,
      });
      
      // Only set srcObject if we have video tracks
      if (videoTracks.length > 0) {
        const previousSrcObject = videoRef.current.srcObject;
        videoRef.current.srcObject = tile.videoStream;
        
        // Log if stream changed
        if (previousSrcObject !== tile.videoStream) {
          console.log(`[VideoTile] ✅ Video stream updated for ${tile.participantName} (${tile.participantId})`);
        }
        
        // Ensure video plays even when track is re-enabled
        const playVideo = () => {
          if (!videoRef.current) return;
          
          const playPromise = videoRef.current.play();
          if (playPromise !== undefined) {
            playPromise
              .then(() => {
                console.log(`[VideoTile] ✅ Video playing successfully for ${tile.participantName} (${tile.participantId})`);
              })
              .catch((err: any) => {
                // Handle AbortError gracefully - this happens when a new load interrupts play()
                if (err.name === 'AbortError') {
                  console.log('[VideoTile] Video play() interrupted by new load (safe to ignore)');
                } else if (err.name === 'NotAllowedError') {
                  console.log('[VideoTile] Video play() requires user interaction');
                } else {
                  console.warn(`[VideoTile] Video play error for ${tile.participantName}:`, err.name, err.message);
                }
              });
          }
        };
        
        playVideo();
        
        // Listen for track enabled changes and track additions/removals
        const videoTrack = videoTracks[0];
        if (videoTrack) {
          const handleEnabledChange = () => {
            console.log(`[VideoTile] Video track enabled state changed for ${tile.participantName}:`, {
              enabled: videoTrack.enabled,
              readyState: videoTrack.readyState,
            });
            // Always try to play when track state changes - browser will handle if it can't
            playVideo();
          };
          videoTrack.addEventListener('enabled', handleEnabledChange);
          
          // Also listen for track ended
          const handleTrackEnded = () => {
            console.warn(`[VideoTile] Video track ended for ${tile.participantName}`);
            // Track ended - video should stop showing
          };
          videoTrack.addEventListener('ended', handleTrackEnded);
          
          // Listen for new tracks being added to the stream
          const handleTrackAdded = (event: MediaStreamTrackEvent) => {
            if (event.track.kind === 'video') {
              console.log(`[VideoTile] New video track added for ${tile.participantName}:`, {
                trackId: event.track.id,
                enabled: event.track.enabled,
                readyState: event.track.readyState,
              });
              // Update video element with new stream
              if (videoRef.current && tile.videoStream) {
                videoRef.current.srcObject = tile.videoStream;
                playVideo();
              }
            }
          };
          
          tile.videoStream.addEventListener('addtrack', handleTrackAdded);
          
          return () => {
            videoTrack.removeEventListener('enabled', handleEnabledChange);
            videoTrack.removeEventListener('ended', handleTrackEnded);
            if (tile.videoStream) {
              tile.videoStream.removeEventListener('addtrack', handleTrackAdded);
            }
            if (videoRef.current) {
              videoRef.current.srcObject = null;
            }
          };
        } else {
          console.warn(`[VideoTile] No video track found in stream for ${tile.participantName}`);
        }
      } else {
        console.warn(`[VideoTile] No video tracks in stream for ${tile.participantName} (${tile.participantId})`);
        // Clear srcObject if no tracks
        if (videoRef.current) {
          videoRef.current.srcObject = null;
        }
      }
    } else {
      if (!videoRef.current) {
        console.warn(`[VideoTile] Video ref not available for ${tile.participantName}`);
      }
      if (!tile.videoStream) {
        console.warn(`[VideoTile] No video stream for ${tile.participantName} (${tile.participantId})`);
      }
    }

    // Set up audio stream - ensure it updates when stream changes
    if (audioRef.current && tile.audioStream && !isLocal) {
      // Always update srcObject to ensure we have the latest stream
      // This is important when tracks are replaced
      audioRef.current.srcObject = tile.audioStream;
      console.log('Audio srcObject set/updated for participant:', tile.participantName, {
        streamId: tile.audioStream.id,
        audioTracks: tile.audioStream.getAudioTracks().length,
        trackIds: tile.audioStream.getAudioTracks().map(t => ({ id: t.id, enabled: t.enabled, readyState: t.readyState })),
      });
      
      const playAudio = () => {
        if (audioRef.current && tile.audioStream) {
          // Check if stream has audio tracks
          const audioTracks = tile.audioStream.getAudioTracks();
          console.log(`Attempting to play audio for ${tile.participantName}:`, {
            hasAudioRef: !!audioRef.current,
            hasStream: !!tile.audioStream,
            audioTrackCount: audioTracks.length,
            firstTrack: audioTracks[0] ? {
              id: audioTracks[0].id,
              enabled: audioTracks[0].enabled,
              readyState: audioTracks[0].readyState,
              muted: audioTracks[0].muted,
            } : null,
          });
          
          if (audioTracks.length > 0) {
            const track = audioTracks[0];
            // Try to play even if track is disabled initially (it might be enabled later)
            // The browser will handle the actual audio output based on track state
            const playPromise = audioRef.current.play();
            if (playPromise !== undefined) {
              playPromise
                .then(() => {
                  console.log(`Audio playing successfully for ${tile.participantName}`);
                })
                .catch((err) => {
                  // Some browsers require user interaction - log but don't error
                  if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') {
                    console.warn(`Audio play error for ${tile.participantName}:`, err.name, err.message);
                  } else {
                    console.log(`Audio play deferred for ${tile.participantName} (requires user interaction)`);
                  }
                });
            }
          } else {
            console.warn(`No audio tracks in stream for ${tile.participantName}`);
          }
        }
      };
      
      // Play immediately
      playAudio();
      
      // Listen for track additions/changes in the stream
      const handleTrackAdded = (event: MediaStreamTrackEvent) => {
        console.log('Audio track added to stream:', event.track.kind, event.track.id);
        if (audioRef.current && tile.audioStream) {
          // Update srcObject and play
          audioRef.current.srcObject = tile.audioStream;
          setTimeout(playAudio, 100); // Small delay to ensure stream is ready
        }
      };
      
      const handleTrackRemoved = (event: MediaStreamTrackEvent) => {
        console.log('Audio track removed from stream:', event.track.kind, event.track.id);
      };
      
      // Monitor all audio tracks in the stream
      const audioTracks = tile.audioStream.getAudioTracks();
      
      // Set up listeners for each track
      const trackListeners: Array<{ track: MediaStreamTrack; handler: () => void }> = [];
      
      audioTracks.forEach((audioTrack) => {
        const handleTrackEnabled = () => {
          console.log(`Audio track ${audioTrack.id} enabled state changed:`, audioTrack.enabled);
          if (audioTrack.enabled && audioTrack.readyState === 'live') {
            playAudio();
          }
        };
        
        audioTrack.addEventListener('enabled', handleTrackEnabled);
        trackListeners.push({ track: audioTrack, handler: handleTrackEnabled });
      });
      
      // Listen for stream track changes
      tile.audioStream.addEventListener('addtrack', handleTrackAdded);
      tile.audioStream.addEventListener('removetrack', handleTrackRemoved);
      
      return () => {
        // Cleanup track listeners
        trackListeners.forEach(({ track, handler }) => {
          track.removeEventListener('enabled', handler);
        });
        if (tile.audioStream) {
          tile.audioStream.removeEventListener('addtrack', handleTrackAdded);
          tile.audioStream.removeEventListener('removetrack', handleTrackRemoved);
        }
        if (audioRef.current) {
          audioRef.current.srcObject = null;
        }
      };
    }

    return () => {
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
      if (audioRef.current) {
        audioRef.current.srcObject = null;
      }
    };
  }, [tile.videoStream, tile.audioStream, tile.isVideoEnabled, tile.isMuted, isLocal]);

  // ✅ CRITICAL FIX: Check actual video track state, not just tile.isVideoEnabled
  // If a live video track exists, show the video regardless of isVideoEnabled flag
  // The isVideoEnabled flag might be incorrectly set, but the track state is authoritative
  const videoTracks = tile.videoStream?.getVideoTracks() || [];
  const hasLiveVideoTrack = videoTracks.some(track => track.readyState === 'live');
  // Show video if track is live - isVideoEnabled is just for the icon, not for hiding video
  const shouldShowVideo = hasLiveVideoTrack;
  const containerBgClass = isScreenShareTile ? 'bg-black' : 'bg-gray-800';
  const videoObjectClass = isScreenShareTile ? 'object-contain' : 'object-cover';
  
  const handleExpandToggle = () => {
    if (onToggleExpand) {
      onToggleExpand(tile.participantId);
    }
  };

  const handleTouchEnd = () => {
    if (!onToggleExpand) return;
    const now = Date.now();
    if (lastTapRef.current && now - lastTapRef.current < 300) {
      handleExpandToggle();
      lastTapRef.current = null;
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <div
      className={`relative ${containerBgClass} rounded-lg overflow-hidden ${onToggleExpand ? 'cursor-pointer' : ''} ${className || ''}`}
      onDoubleClick={onToggleExpand ? handleExpandToggle : undefined}
      onTouchEnd={onToggleExpand ? handleTouchEnd : undefined}
    >
      {/* Video Element */}
      {/* Always render video element if stream exists, check track state for display */}
      {tile.videoStream && hasLiveVideoTrack ? (
        <>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={isLocal}
            className={`w-full h-full absolute inset-0 ${videoObjectClass}`}
            style={{ display: shouldShowVideo ? 'block' : 'none' }}
          />
          {!shouldShowVideo && (
            <div className="w-full h-full flex items-center justify-center bg-gray-700">
              <div className="text-center">
                <div className="h-24 w-24 bg-gray-600 rounded-full mx-auto mb-4 flex items-center justify-center">
                  <span className="text-2xl font-bold text-white">
                    {tile.participantName.charAt(0).toUpperCase()}
                  </span>
                </div>
                <p className="text-white text-sm">{tile.participantName}</p>
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-gray-700">
          <div className="text-center">
            <div className="h-24 w-24 bg-gray-600 rounded-full mx-auto mb-4 flex items-center justify-center">
              <span className="text-2xl font-bold text-white">
                {tile.participantName.charAt(0).toUpperCase()}
              </span>
            </div>
            <p className="text-white text-sm">{tile.participantName}</p>
          </div>
        </div>
      )}

      {/* Audio Element (hidden) - Always render for remote participants to ensure audio playback */}
      {!isLocal && (
        <audio 
          ref={audioRef} 
          autoPlay 
          playsInline 
          className="hidden" 
          muted={false}
        />
      )}

      {/* Participant Info Overlay */}
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-white text-sm font-medium">
              {tile.participantName}
            </span>
            {tile.role === 'host' && (
              <span className="text-xs bg-blue-600 text-white px-2 py-0.5 rounded">
                Host
              </span>
            )}
            {isScreenShareTile && (
              <span className="text-xs bg-orange-500 text-white px-2 py-0.5 rounded">
                Presenting
              </span>
            )}
          </div>

          {/* Status Icons */}
          <div className="flex items-center gap-2">
            {tile.isMuted ? (
              <MicOff className="h-4 w-4 text-red-400" />
            ) : (
              <Mic className="h-4 w-4 text-green-400" />
            )}
            {(!tile.isVideoEnabled || !hasLiveVideoTrack) && (
              <VideoOff className="h-4 w-4 text-red-400" />
            )}
          </div>
        </div>

        {/* Caption Overlay */}
        {tile.caption && tile.caption.text && (
          <div className="mt-2 bg-black/70 text-white text-sm px-3 py-2 rounded animate-fadeIn">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
              <span>{tile.caption.text}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VideoTile;
