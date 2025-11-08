import React, { useEffect, Suspense, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PhoneOff, Mic, MicOff, Video, VideoOff, Settings, Users, MessageCircle, Download, Copy, Share2, Monitor, MonitorOff, Check } from 'lucide-react';
import { Button, IconButton } from '../../../components/ui';
import { meetingStore } from '../../../stores/meetingStore';
import { uiStore } from '../../../stores/uiStore';
import { authStore } from '../../../stores/authStore';
import * as meetingsApi from '../../../api/meetings';
import { announceToScreenReader } from '../../../utils/accessibility';
import socketService from '../../../services/socket';
import webrtcService from '../../../services/webrtc';
import asrAudioCaptureService from '../../../services/asr';
import slrService from '../../../services/slr';
import subtitleQueueService from '../../../services/subtitleQueue';
import VideoTile from '../components/VideoTile';
import ChatPanel from '../components/ChatPanel';
import ParticipantsPanel from '../components/ParticipantsPanel';
import { ChatMessage, VideoTile as VideoTileType, Caption } from '@/types';

const ConsentModal = React.lazy(() => import('../../consent/components/ConsentModal'));
const SettingsModal = React.lazy(() => import('../../settings/components/SettingsModal'));

const MeetingRoomPage: React.FC = () => {
  const { t } = useTranslation();
  const { meetingId: rawMeetingId } = useParams<{ meetingId: string }>();
  const meetingId = rawMeetingId?.trim().toUpperCase() || '';
  const navigate = useNavigate();
  const localVideoRef = useRef<HTMLVideoElement>(null);
  
  const [videoTiles, setVideoTiles] = useState<VideoTileType[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [meetingStartTime] = useState<Date>(new Date());
  const [meetingTime, setMeetingTime] = useState<string>('00:00');
  const [copiedMeetingId, setCopiedMeetingId] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [expandedTileId, setExpandedTileId] = useState<string | null>(null);
  const [displayNameInput, setDisplayNameInput] = useState<string>('');
  const [localDisplayName, setLocalDisplayName] = useState<string>('');
  const [isNamePromptVisible, setIsNamePromptVisible] = useState(true);
  const [hasConfirmedName, setHasConfirmedName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [showParticipantsPanel, setShowParticipantsPanel] = useState(false);

  const slrInitialized = useRef(false);
  const slrInitializing = useRef(false); // Track if SLR initialization is in progress
  const asrInitialized = useRef(false);
  
  const registeredASRStreams = useRef<Set<string>>(new Set());
  
  const videoTileIds = useRef<Set<string>>(new Set()); // Set of all participant IDs that have video tiles
  const videoTileIdMap = useRef<Map<string, string>>(new Map()); // Maps peerId/socketId -> actual participantId
  const processingTracks = useRef<Set<string>>(new Set()); // Track peers currently being processed to prevent race conditions
  const meetingInitializedRef = useRef(false);
  const namePrefillAppliedRef = useRef(false);
  const localDisplayNameRef = useRef<string>('');

  const emitLocalDisplayName = useCallback(() => {
    const trimmedName = localDisplayNameRef.current.trim();
    if (!trimmedName) {
      return;
    }
    socketService.setParticipantName(trimmedName);
  }, []);

  const detectScreenShare = useCallback(
    (stream: MediaStream | null, participantId: string, previousTile?: VideoTileType): boolean => {
      const storeState = meetingStore.getState();
      const currentUserIdFromStore = storeState.currentUserId;
      const socketId = socketService.getSocket()?.id;

      const candidateIds = new Set<string>();
      candidateIds.add(participantId);
      if (previousTile?.participantId) {
        candidateIds.add(previousTile.participantId);
      }
      const mappedId = videoTileIdMap.current.get(participantId);
      if (mappedId) {
        candidateIds.add(mappedId);
      }

      const activePresenterId = storeState.activeScreenShareParticipantId;
      if (activePresenterId && candidateIds.has(activePresenterId)) {
        return true;
      }

      if (!activePresenterId) {
        // No active screen share announced – rely on explicit local state only
        if (!storeState.isScreenSharing && !candidateIds.has('local')) {
          return false;
        }
      }

      const isLocalParticipant =
        participantId === 'local' ||
        participantId === currentUserIdFromStore ||
        participantId === socketId ||
        previousTile?.participantId === 'local';

      if (isLocalParticipant && storeState.isScreenSharing) {
        return true;
      }

      if (!stream) {
        return previousTile?.isScreenShare ?? false;
      }

      const [videoTrack] = stream.getVideoTracks();
      if (!videoTrack) {
        return false;
      }

      if (isLocalParticipant && storeState.isScreenSharing) {
        return true;
      }

      let settings: MediaTrackSettings = {};
      try {
        settings = typeof videoTrack.getSettings === 'function' ? videoTrack.getSettings() : {};
      } catch (err) {
        console.warn('[MeetingRoom] Unable to read video track settings for screen share detection', err);
      }

      const displaySurface = typeof settings.displaySurface === 'string'
        ? settings.displaySurface.toLowerCase()
        : undefined;

      if (displaySurface && displaySurface !== 'camera') {
        return true;
      }

      const label = (videoTrack.label || '').toLowerCase();
      const contentHint = (videoTrack.contentHint || '').toLowerCase();

      if (
        label.includes('screen') ||
        label.includes('share') ||
        label.includes('display') ||
        label.includes('monitor') ||
        label.includes('window')
      ) {
        return true;
      }

      if (contentHint && ['detail', 'text', 'graphics'].some((hint) => contentHint.includes(hint))) {
        return true;
      }

      const width = settings.width ?? 0;
      const height = settings.height ?? 0;

      if ((width >= 1600 || height >= 900) && !label.includes('camera')) {
        return true;
      }

      return false;
    },
    []
  );

  const updateVideoTile = (
    peerId: string,
    stream: MediaStream | null,
    participantName?: string,
    role?: 'host' | 'participant' | 'guest',
    isMuted?: boolean,
    isVideoEnabled?: boolean,
    socketId?: string
  ) => {
    setVideoTiles((prev) => {
      // ✅ CRITICAL: Check tracking structures FIRST before building maps
      // This prevents race conditions when multiple calls happen simultaneously
      const finalParticipantId = socketId || peerId;
      
      // Quick check: if this participantId is already in our Set, find and update existing tile
      if (videoTileIds.current.has(finalParticipantId)) {
        const existingTile = prev.find((t) => t.participantId === finalParticipantId);
        if (existingTile) {
          const hasUpdates = participantName !== undefined || role !== undefined || isMuted !== undefined || isVideoEnabled !== undefined;
          const isScreenShareTile = detectScreenShare(stream, finalParticipantId, existingTile);
          const updatedTile: VideoTileType = {
            ...existingTile,
            ...(stream && {
              videoStream: stream,
              audioStream: stream,
            }),
            ...(participantName !== undefined && { participantName }),
            ...(role !== undefined && { role }),
            ...(isMuted !== undefined && { isMuted }),
            ...(isVideoEnabled !== undefined && { isVideoEnabled }),
            isScreenShare: isScreenShareTile,
          };
          
          if (hasUpdates || stream) {
            console.log(`[VideoTile] ✅ Updated existing tile (Set check): ${finalParticipantId}${participantName ? ` (${participantName})` : ''}${role ? `, role: ${role}` : ''}`);
          }
          
          videoTileIdMap.current.set(peerId, finalParticipantId);
          if (socketId && socketId !== peerId) {
            videoTileIdMap.current.set(socketId, finalParticipantId);
          }
          return prev.map((t) => (t.participantId === finalParticipantId ? updatedTile : t));
        }
      }
      
      // ✅ Build Map of existing tiles by all possible IDs for efficient lookup
      const tilesById = new Map<string, VideoTileType>();
      prev.forEach((tile) => {
        tilesById.set(tile.participantId, tile);
        // Also map any known aliases
        for (const [key, value] of videoTileIdMap.current.entries()) {
          if (value === tile.participantId) {
            tilesById.set(key, tile);
          }
        }
      });

      // Check all possible ID variations
      const possibleIds = [peerId, socketId, finalParticipantId].filter(Boolean) as string[];
      let existingTile: VideoTileType | undefined;
      let actualParticipantId: string | undefined;

      // Find existing tile by any ID variation
      for (const id of possibleIds) {
        if (tilesById.has(id)) {
          existingTile = tilesById.get(id);
          actualParticipantId = existingTile?.participantId;
          break;
        }
        // Check mapped IDs
        if (videoTileIdMap.current.has(id)) {
          const mappedId = videoTileIdMap.current.get(id);
          if (mappedId && tilesById.has(mappedId)) {
            existingTile = tilesById.get(mappedId);
            actualParticipantId = mappedId;
            break;
          }
        }
      }

      if (existingTile && actualParticipantId) {
        // ✅ Duplicate detected - update existing tile instead of creating new one
        // Allow updating name/role even without stream (for late joiners)
        const hasUpdates = participantName !== undefined || role !== undefined || isMuted !== undefined || isVideoEnabled !== undefined;
        const isScreenShareTile = detectScreenShare(stream, actualParticipantId, existingTile);
        const updatedTile: VideoTileType = {
          ...existingTile,
          ...(stream && {
            videoStream: stream,
            audioStream: stream,
          }),
          ...(participantName !== undefined && { participantName }),
          ...(role !== undefined && { role }),
          ...(isMuted !== undefined && { isMuted }),
          ...(isVideoEnabled !== undefined && { isVideoEnabled }),
          isScreenShare: isScreenShareTile,
        };
        
        // Update ID mappings
        videoTileIdMap.current.set(peerId, actualParticipantId);
        if (socketId && socketId !== peerId) {
          videoTileIdMap.current.set(socketId, actualParticipantId);
        }
        videoTileIds.current.add(actualParticipantId);
        
        if (hasUpdates || stream) {
          console.log(`[VideoTile] ✅ Updated existing tile: ${actualParticipantId}${participantName ? ` (${participantName}, role: ${role || existingTile.role})` : ''}`);
        }
        return prev.map((t) => (t.participantId === actualParticipantId ? updatedTile : t));
      }
      
      
      // ✅ Create new tile only if it doesn't exist and we have a stream
      // If we're just trying to update name/role without stream, return early (tile will be created when stream arrives)
      if (!stream && (participantName !== undefined || role !== undefined)) {
        // This is an update call without stream - tile might not exist yet, which is fine
        // It will be created when the stream arrives, and the sync will happen then
        console.log(`[VideoTile] Update call without stream for ${peerId} - tile will be created when stream arrives`);
        return prev;
      }
      
      if (!stream) {
        console.warn(`[VideoTile] Cannot create tile without stream`);
        return prev;
      }
      
      // ✅ CRITICAL: Add to tracking structures IMMEDIATELY before creating tile
      // This prevents race conditions when multiple calls happen simultaneously
      // Check again right before adding (double-check pattern)
      if (videoTileIds.current.has(finalParticipantId)) {
        // Another call must have added it between our check and now
        const existingTile = prev.find((t) => t.participantId === finalParticipantId);
        if (existingTile) {
          const hasUpdates = participantName !== undefined || role !== undefined || isMuted !== undefined || isVideoEnabled !== undefined;
          const isScreenShareTile = detectScreenShare(stream, finalParticipantId, existingTile);
          const updatedTile: VideoTileType = {
            ...existingTile,
            ...(stream && {
              videoStream: stream,
              audioStream: stream,
            }),
            ...(participantName !== undefined && { participantName }),
            ...(role !== undefined && { role }),
            ...(isMuted !== undefined && { isMuted }),
            ...(isVideoEnabled !== undefined && { isVideoEnabled }),
            isScreenShare: isScreenShareTile,
          };
          
          if (hasUpdates || stream) {
            console.log(`[VideoTile] ✅ Updated existing tile (race condition): ${finalParticipantId}${participantName ? ` (${participantName})` : ''}${role ? `, role: ${role}` : ''}`);
          }
          
          videoTileIdMap.current.set(peerId, finalParticipantId);
          if (socketId && socketId !== peerId) {
            videoTileIdMap.current.set(socketId, finalParticipantId);
          }
          return prev.map((t) => (t.participantId === finalParticipantId ? updatedTile : t));
        }
      }
      
      // Mark as existing IMMEDIATELY to prevent concurrent creation
      videoTileIds.current.add(finalParticipantId);
      videoTileIdMap.current.set(peerId, finalParticipantId);
      if (socketId && socketId !== peerId) {
        videoTileIdMap.current.set(socketId, finalParticipantId);
      }
      
      const isScreenShareTile = detectScreenShare(stream, finalParticipantId);
      const newTile: VideoTileType = {
        participantId: finalParticipantId,
        participantName: participantName || `Participant ${finalParticipantId.substring(0, 8)}`,
        role: role || 'participant',
        videoStream: stream,
        audioStream: stream,
        isMuted: isMuted ?? false,
        isVideoEnabled: isVideoEnabled ?? true,
        isScreenShare: isScreenShareTile,
      };
      
      console.log(`[VideoTile] ✅ Added new video tile: ${finalParticipantId}${participantName ? ` (${participantName})` : ''}${role ? `, role: ${role}` : ''}`);
      return [...prev, newTile];
    });
  };

  const resolveDisplayName = (...candidates: (string | null | undefined)[]) => {
    for (const candidate of candidates) {
      if (!candidate) continue;
      const trimmed = candidate.trim();
      if (!trimmed) continue;
      if (
        trimmed.startsWith('Participant ') ||
        trimmed.startsWith('Host ') ||
        trimmed.startsWith('User-') ||
        trimmed.toLowerCase() === 'participant' ||
        trimmed.toLowerCase() === 'host' ||
        trimmed.toLowerCase() === 'guest' ||
        trimmed.toLowerCase() === 'none' ||
        trimmed.toLowerCase() === 'unknown'
      ) {
        continue;
      }
      return trimmed;
    }
    return candidates.find((c) => typeof c === 'string' && c.trim())?.trim() || null;
  };

  const updateParticipantInfo = (
    peerId: string,
    socketId: string,
    participantName?: string,
    role?: 'host' | 'participant' | 'guest',
    isMuted?: boolean,
    isVideoEnabled?: boolean
  ) => {
    // ✅ CRITICAL: Prevent adding local user as a participant
    // Check against both currentUserId and socket.id to catch all cases
    const socket = socketService.getSocket();
    const currentSocketId = socket?.id || currentUserId;
    const isLocalUser = 
      peerId === currentSocketId || 
      socketId === currentSocketId ||
      peerId === currentUserId ||
      socketId === currentUserId;
    
    if (isLocalUser) {
      console.log(`[Participant] ⚠️ Skipping local user in updateParticipantInfo: ${socketId}`);
      return;
    }
    
    const currentParticipants = meetingStore.getState().participants;
    
    // ✅ Use Map for efficient duplicate detection
    const participantsMap = new Map<string, typeof currentParticipants[0]>();
    currentParticipants.forEach((p) => {
      const pAny = p as any;
      const pId = pAny.id || pAny.socketId;
      const pSocketId = pAny.socketId || pAny.id;
      
      // Store by all possible ID variations
      if (pId) participantsMap.set(pId, p);
      if (pSocketId && pSocketId !== pId) participantsMap.set(pSocketId, p);
      if (pAny.peerId && pAny.peerId !== pId && pAny.peerId !== pSocketId) {
        participantsMap.set(pAny.peerId, p);
      }
    });
    
    // Check if participant already exists by any ID variation
    const existingParticipant = participantsMap.get(peerId) || 
                                 participantsMap.get(socketId) ||
                                 (peerId === socketId ? undefined : participantsMap.get(peerId));

    if (existingParticipant) {
      // ✅ Duplicate detected - update existing participant
      const participantId = existingParticipant.id || existingParticipant.socketId || peerId;
      const updates: any = {};
      
      if (participantName !== undefined) {
        // Only update name if it's not a generic placeholder or if current name is generic
        const currentNameIsGeneric =
          !existingParticipant.name ||
          existingParticipant.name.startsWith('Participant ') ||
          existingParticipant.name.startsWith('User-') ||
          existingParticipant.name.startsWith('Host ');
        
        const hasValidName =
          participantName &&
          !participantName.startsWith('Participant ') &&
          !participantName.startsWith('User-') &&
          !participantName.startsWith('Host ');

        if ((currentNameIsGeneric && hasValidName) || (hasValidName && participantName !== existingParticipant.name)) {
          updates.name = participantName;
        }
      }
      if (role !== undefined) updates.role = role;
      if (isMuted !== undefined) updates.isMuted = isMuted;
      if (isVideoEnabled !== undefined) updates.isVideoEnabled = isVideoEnabled;

      if (Object.keys(updates).length > 0) {
        console.log(`[Participant] ⚠️ Duplicate participant skipped - updated existing: ${participantId}${participantName ? ` (${participantName})` : ''}`);
        updateParticipant(participantId, updates);
      } else {
        console.log(`[Participant] ⚠️ Duplicate participant skipped - no updates needed: ${participantId}`);
      }
    } else {
      // ✅ Add new participant (no duplicate found)
      // CRITICAL: Always use socketId as the primary ID to prevent duplicates
      // Normalize peerId to socketId if they're the same or if socketId is available
      const primaryId = socketId || peerId;
      const emailPrefix = participantName?.includes('@')
        ? participantName.split('@')[0]
        : undefined;
      const finalName =
        resolveDisplayName(
          participantName,
          emailPrefix,
          role === 'host' ? `Host ${primaryId.substring(0, 8)}` : undefined
        ) ||
        (role === 'host'
          ? `Host ${primaryId.substring(0, 8)}`
          : `Participant ${primaryId.substring(0, 8)}`);
      const finalRole = role || 'participant';
      console.log(`[Participant] ✅ Added new participant: ${primaryId} (${finalName})`, {
        socketId: primaryId,
        usingId: primaryId
      });
      addParticipant({
        id: primaryId, // Always use socketId (or peerId if socketId not available) as primary ID
        socketId: primaryId, // Ensure socketId matches id to prevent duplicates
        name: finalName,
        role: finalRole,
        isMuted: isMuted ?? false,
        isVideoEnabled: isVideoEnabled ?? true,
        joinedAt: new Date(),
      });
    }
  };

  // Helper function to sync participant name and role to video tile
  const syncParticipantNameToTile = useCallback((peerId: string, participantName?: string, participantRole?: 'host' | 'participant' | 'guest') => {
    const currentParticipants = meetingStore.getState().participants;
    
    // Search through all possible ID variations
    const participant = currentParticipants.find((p) => {
      const pAny = p as any;
      const pId = pAny.id || pAny.socketId;
      const pSocketId = pAny.socketId || pAny.id;
      return (
        pId === peerId ||
        pSocketId === peerId ||
        p.id === peerId ||
        p.socketId === peerId ||
        pAny.peerId === peerId
      );
    });

    // Use provided name/role or get from participant store
    const displayName = participantName || participant?.name;
    const role = participantRole || participant?.role || 'participant'; // Default to 'participant' if not available
    
    if (displayName) {
      // Get the actual participantId to use (could be id, socketId, or peerId)
      const participantId = participant?.id || participant?.socketId || peerId;
      const socketId = participant?.socketId || participantId;
      
      console.log(`[VideoTile] Syncing name and role for ${peerId} -> ${participantId}: "${displayName}" (role: ${role})`);
      
      setVideoTiles((prev) =>
        prev.map((tile) => {
          // ✅ Check if tile matches by peerId, socketId, or mapped ID
          const tileMatches = 
            tile.participantId === peerId ||
            tile.participantId === participantId ||
            tile.participantId === socketId ||
            videoTileIdMap.current.get(peerId) === tile.participantId ||
            videoTileIdMap.current.get(participantId) === tile.participantId ||
            videoTileIdMap.current.get(socketId) === tile.participantId;
            
          if (tileMatches) {
            // Always update if name is different, role is different, or if current name is generic
            const isGenericName = tile.participantName?.startsWith('Participant ') || 
                                 tile.participantName?.startsWith('Host ');
            const shouldUpdate = tile.participantName !== displayName || 
                               tile.role !== role ||
                               (isGenericName && !displayName.startsWith('Participant ') && !displayName.startsWith('Host '));
            
            if (shouldUpdate) {
              console.log(
                `[VideoTile] ✅ Updating tile name and role for ${tile.participantId}: "${tile.participantName}" (${tile.role}) -> "${displayName}" (${role})`
              );
              // Update mapping
              videoTileIdMap.current.set(peerId, tile.participantId);
              if (socketId !== peerId) {
                videoTileIdMap.current.set(socketId, tile.participantId);
              }
              return {
                ...tile,
                participantName: displayName,
                role: role as 'host' | 'participant' | 'guest',
              };
            }
          }
          return tile;
        })
      );
    } else {
      console.warn(`[VideoTile] ⚠️ No participant found or missing info for ${peerId} when syncing name/role`, {
        hasParticipant: !!participant,
        displayName,
        role,
      });
    }
  }, []);

  const participants = meetingStore((state) => state.participants);
  const isMuted = meetingStore((state) => state.isMuted);
  const isVideoEnabled = meetingStore((state) => state.isVideoEnabled);
  const isScreenSharing = meetingStore((state) => state.isScreenSharing);
  const showChat = meetingStore((state) => state.showChat);
  const captions = meetingStore((state) => state.captions);
  const unreadMessageCount = meetingStore((state) => state.unreadMessageCount);
  const activeScreenShareParticipantId = meetingStore((state) => state.activeScreenShareParticipantId);

  const activeScreenShareTile = useMemo(() => {
    if (!videoTiles.length) return undefined;
    if (activeScreenShareParticipantId) {
      const directMatch = videoTiles.find((tile) => tile.participantId === activeScreenShareParticipantId);
      if (directMatch) {
        return directMatch;
      }
      const mappedMatch = videoTiles.find((tile) => videoTileIdMap.current.get(tile.participantId) === activeScreenShareParticipantId);
      if (mappedMatch) {
        return mappedMatch;
      }
    }
    return undefined;
  }, [videoTiles, activeScreenShareParticipantId]);

  const expandedTile = useMemo(
    () => (expandedTileId ? videoTiles.find((tile) => tile.participantId === expandedTileId) : undefined),
    [expandedTileId, videoTiles]
  );

  const isScreenShareActive = Boolean(activeScreenShareParticipantId);
  const priorityTile = isScreenShareActive ? activeScreenShareTile : expandedTile;

  const hiddenTiles = useMemo(
    () => (priorityTile ? videoTiles.filter((tile) => tile.participantId !== priorityTile.participantId) : []),
    [videoTiles, priorityTile]
  );

  useEffect(() => {
    if (expandedTileId && !videoTiles.some((tile) => tile.participantId === expandedTileId)) {
      setExpandedTileId(null);
    }
  }, [expandedTileId, videoTiles]);
  
  const toggleMute = meetingStore((state) => state.toggleMute);
  const toggleVideo = meetingStore((state) => state.toggleVideo);
  const toggleChat = meetingStore((state) => state.toggleChat);
  const setScreenSharing = meetingStore((state) => state.setScreenSharing);
  const setActiveScreenShareParticipantId = meetingStore((state) => state.setActiveScreenShareParticipantId);
  const resetMeeting = meetingStore((state) => state.resetMeeting);
  const addChatMessage = meetingStore((state) => state.addChatMessage);
  const incrementUnreadCount = meetingStore((state) => state.incrementUnreadCount);
  const addCaption = meetingStore((state) => state.addCaption);
  const removeParticipant = meetingStore((state) => state.removeParticipant);
  const addParticipant = meetingStore((state) => state.addParticipant);
  const updateParticipant = meetingStore((state) => state.updateParticipant);
  const setCurrentUserId = meetingStore((state) => state.setCurrentUserId);
  const currentUserId = meetingStore((state) => state.currentUserId);
  
  const openSettingsModal = uiStore((state) => state.openSettingsModal);
  const openConsentModal = uiStore((state) => state.openConsentModal);
  const closeConsentModal = uiStore((state) => state.closeConsentModal);
  const isConsentModalOpen = uiStore((state) => state.isConsentModalOpen);
  const isSettingsModalOpen = uiStore((state) => state.isSettingsModalOpen);
  const closeSettingsModal = uiStore((state) => state.closeSettingsModal);
  
  const currentUser = authStore((state) => state.user);

  useEffect(() => {
    localDisplayNameRef.current = localDisplayName.trim();
  }, [localDisplayName]);

  useEffect(() => {
    if (hasConfirmedName) {
      return;
    }

    const currentValue = displayNameInput.trim();
    if (namePrefillAppliedRef.current && currentValue && currentValue.toLowerCase() !== 'you') {
      return;
    }

    const candidate = resolveDisplayName(
      currentUser?.name,
      currentUser?.email ? currentUser.email.split('@')[0] : undefined,
      currentValue || undefined,
      'You'
    );

    const sanitized = (candidate || '').trim();
    if (!sanitized) {
      return;
    }

    if (sanitized !== currentValue) {
      setDisplayNameInput(sanitized);
      setLocalDisplayName(sanitized);
      localDisplayNameRef.current = sanitized;
    }

    namePrefillAppliedRef.current = true;
  }, [currentUser, hasConfirmedName, displayNameInput]);

  // Meeting timer
  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - meetingStartTime.getTime()) / 1000);
      const minutes = Math.floor(elapsed / 60);
      const seconds = elapsed % 60;
      setMeetingTime(`${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`);
    }, 1000);

    return () => clearInterval(interval);
  }, [meetingStartTime]);

  useEffect(() => {
    if (!meetingId) {
      navigate('/dashboard');
      return;
    }

    // Reset local name state when meeting changes
    setIsNamePromptVisible(true);
    setHasConfirmedName(false);
    setDisplayNameInput('');
    setLocalDisplayName('');
    setNameError(null);
    setShowParticipantsPanel(false);
    namePrefillAppliedRef.current = false;
    localDisplayNameRef.current = '';
    meetingInitializedRef.current = false;

    return () => {
      cleanup();
      meetingInitializedRef.current = false;
    };
  }, [meetingId]);

  useEffect(() => {
    if (!meetingId || !hasConfirmedName) {
      return;
    }

    const trimmedName = localDisplayNameRef.current.trim();
    if (!trimmedName) {
      return;
    }

    if (meetingInitializedRef.current) {
      return;
    }

    meetingInitializedRef.current = true;
    void initializeMeeting(trimmedName);
  }, [meetingId, hasConfirmedName]);

  const initializeMeeting = async (displayNameOverride?: string) => {
    if (!meetingId) return;
    
    // ROOM SYNC FIX: Log normalized meetingId for debugging
    console.log('[MeetingRoom] 🚀 Starting meeting initialization...', {
      rawMeetingIdFromParams: rawMeetingId,
      normalizedMeetingId: meetingId,
    });
    
    // OPTIMISTIC UI UPDATE: Set connecting state immediately
    setIsConnecting(true);
    setMediaError(null);
    
    const startTime = performance.now();

    try {
      // PARALLEL INITIALIZATION: Start API call and media access simultaneously
      const trimmedDisplayName = displayNameOverride?.trim();
      const joinPayload = trimmedDisplayName ? { name: trimmedDisplayName } : {};

      const [response, localStream] = await Promise.all([
        meetingsApi.joinMeeting(meetingId, joinPayload),
        webrtcService.initializeLocalStream(true, true).catch(err => {
          console.error('Media access error:', err);
          setMediaError('Permission denied. Please allow camera and microphone access.');
          throw err;
        })
      ]);
      
      console.log(`[MeetingRoom] ⚡ Parallel init completed in ${(performance.now() - startTime).toFixed(0)}ms`);
      const resolvedLocalName =
        resolveDisplayName(
          trimmedDisplayName,
          response.participant?.name,
          localDisplayNameRef.current,
          currentUser?.name,
          currentUser?.email ? currentUser.email.split('@')[0] : undefined,
          'You'
        ) || 'You';
      const localParticipantRole = response.participant?.role || 'participant';

      if (resolvedLocalName !== localDisplayNameRef.current) {
        setLocalDisplayName(resolvedLocalName);
        setDisplayNameInput(resolvedLocalName);
        localDisplayNameRef.current = resolvedLocalName;
      }
      
      // OPTIMISTIC UI UPDATE: Show local video immediately
      try {
        
        // Clone the stream for SLR to avoid conflicts with WebRTC
        // This ensures SLR has its own independent reference to the video track
        const slrStream = new MediaStream();
        const videoTracks = localStream.getVideoTracks();
        const audioTracks = localStream.getAudioTracks();
        
        // Add all video tracks to SLR stream (we only need video for SLR)
        videoTracks.forEach(track => {
          slrStream.addTrack(track);
        });
        
        // Set up hidden video element for SLR processing
        // Wait a bit for the video element to be mounted
        const setupSLRVideo = () => {
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = slrStream;
            localVideoRef.current.play().catch((err) => {
              console.warn('[SLR] Video play error (non-critical):', err);
            });
            console.log('[MeetingRoom] SLR video stream assigned');
          } else {
            // Retry if element not mounted yet
            setTimeout(setupSLRVideo, 100);
          }
        };
        setupSLRVideo();

        // ✅ Create local video tile (uses original stream for display)
        const localTile: VideoTileType = {
          participantId: 'local',
          participantName: resolvedLocalName,
          role: localParticipantRole,
          videoStream: localStream,
          audioStream: localStream,
          isMuted: false,
          isVideoEnabled: true,
        };
        // Add to tracking structures
        videoTileIds.current.add('local');
        videoTileIdMap.current.set('local', 'local');
        setVideoTiles([localTile]);
        console.log(`[VideoTile] ✅ Added local video tile`);
      } catch (error) {
        console.error('Media permission error:', error);
        setMediaError('Permission denied. Please allow camera and microphone access.');
      }

      // Initialize Socket.IO connection (NON-BLOCKING)
      let socketUrl = import.meta.env.VITE_API_URL || '';
      
      if (!socketUrl) {
        const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
        const hostname = window.location.hostname;
        socketUrl = `${protocol}://${hostname}:4000`;
      }
      
      if (socketUrl.includes('/api')) {
        socketUrl = socketUrl.replace('/api', '');
      }
      
      if (socketUrl.startsWith('/')) {
        const protocol = window.location.protocol === 'https:' ? 'https' : 'http';
        const hostname = window.location.hostname;
        socketUrl = `${protocol}://${hostname}:4000`;
      }
      
      if (window.location.protocol === 'https:' && socketUrl.startsWith('http://')) {
        socketUrl = socketUrl.replace('http://', 'https://');
      }
      
      console.log('[MeetingRoom] Connecting to socket server:', socketUrl);
      console.log('[MeetingRoom] ROOM SYNC: Joining meeting with ID:', meetingId, 'peerJoinToken:', response.peerJoinToken?.substring(0, 20) + '...');
      socketService.connect(socketUrl, response.peerJoinToken);

      // OPTIMISTIC: Start setup while socket connects in background
      const socket = socketService.getSocket();
      if (!socket) {
        throw new Error('Failed to create socket connection');
      }

      // NON-BLOCKING: Wait for socket with shorter timeout and proceed if already connected
      const socketConnectPromise = new Promise<void>((resolve, reject) => {
        if (socket.connected) {
          console.log('[MeetingRoom] Socket already connected');
          resolve();
          return;
        }

        const timeout = setTimeout(() => {
          console.warn('[MeetingRoom] Socket connection taking longer than expected, proceeding anyway...');
          // Don't reject, just resolve to allow app to continue
          resolve();
        }, 3000); // Reduced from 10s to 3s

        socket.once('connect', () => {
          clearTimeout(timeout);
          console.log(`[MeetingRoom] ⚡ Socket connected in ${(performance.now() - startTime).toFixed(0)}ms`);
          resolve();
        });

        socket.once('connect_error', (error) => {
          clearTimeout(timeout);
          console.error('[MeetingRoom] Socket connection error:', error);
          // Don't reject, allow UI to show error state but continue
          resolve();
        });
      });

      // Wait briefly for socket, but don't block everything
      await socketConnectPromise;
      
      const socketConnectedTime = performance.now();
      console.log('[MeetingRoom] Socket connected with ID:', socket.id);

      // Set currentUserId immediately after connection
      if (socket.id) {
        setCurrentUserId(socket.id);
        console.log('[MeetingRoom] currentUserId set to:', socket.id);
      } else {
        console.warn('[MeetingRoom] Socket ID not available after connection');
      }

      socket.on('connect', emitLocalDisplayName);
      socket.on('reconnect', emitLocalDisplayName);
      emitLocalDisplayName();

      // Initialize WebRTC with socket (NON-BLOCKING)
      webrtcService.initialize(socket, response.iceServers);

      // Setup WebRTC callbacks
      // These callbacks are triggered by the WebRTC service when:
      // - onTrack: A remote participant's media stream is received (video/audio)
      // - onPeerConnected: A peer connection is established
      // - onPeerDisconnected: A peer connection is lost
      webrtcService.setCallbacks({
        onTrack: (peerId: string, stream: MediaStream) => {
          console.log(`[MeetingRoom] 📹 Received remote track from ${peerId}, creating/updating video tile`);
          handleRemoteTrack(peerId, stream);
        },
        onPeerConnected: (peerId: string) => {
          console.log(`[MeetingRoom] ✅ Peer connected: ${peerId} (${((performance.now() - socketConnectedTime) / 1000).toFixed(2)}s)`);
        },
        onPeerDisconnected: (peerId: string) => {
          console.log(`[MeetingRoom] ❌ Peer disconnected: ${peerId}`);
          handleParticipantLeft(peerId);
        },
      });

      // Setup socket event handlers (after connection is established)
      setupSocketHandlers(socket);

      // Add local user to participants list immediately (OPTIMISTIC UPDATE)
      if (socket.id) {
        addParticipant({
          id: socket.id,
          socketId: socket.id,
          name: resolvedLocalName,
          role: localParticipantRole as 'host' | 'participant' | 'guest',
          isMuted: false,
          isVideoEnabled: true,
          joinedAt: new Date(),
        });
      }

      // Request initial meeting state and join room (PARALLEL)
      socketService.requestMeetingState();
      socketService.joinRoom();
      console.log('[MeetingRoom] ✓ Joined room notification sent');

      // OPTIMISTIC UI UPDATE: Mark as connected before async services complete
      setIsConnecting(false);
      console.log(`[MeetingRoom] 🎉 Meeting ready in ${((performance.now() - startTime) / 1000).toFixed(2)}s`);

      // NON-BLOCKING: Initialize ASR in background (don't await)
      const initASR = async () => {
        if (asrInitialized.current) {
          console.log('[MeetingRoom] ASR already initialized, skipping');
          return;
        }
        
        console.log('[MeetingRoom] Initializing ASR service (background)...');
        try {
          await asrAudioCaptureService.initialize();
          asrInitialized.current = true;
          console.log('[MeetingRoom] ASR service initialized successfully');
        
          console.log('[MeetingRoom] Setting up transcription callback...');
          asrAudioCaptureService.setTranscriptionCallback((transcription) => {
          console.log('[MeetingRoom] Received transcription:', {
            speakerId: transcription.speakerId,
            text: transcription.text?.substring(0, 50),
            isFinal: transcription.isFinal,
            source: 'ASR',
          });
          
          // DEFENSIVE: Validate transcription before processing
          if (!transcription || typeof transcription.text !== 'string' || !transcription.text.trim()) {
            console.warn('[MeetingRoom] Invalid transcription received, ignoring:', transcription);
            return;
          }

          // Get current socket ID for speaker identification
          const socket = socketService.getSocket();
          const currentSocketId = socket?.id || currentUserId;
          
          // Determine the correct speakerId:
          // - If speakerId is 'local', it's from local user's Web Speech API
          // - If speakerId is a socket ID, it's from backend ASR (could be local or remote)
          // - For remote participants, speakerId should be their socket ID (peerId)
          let finalSpeakerId: string;
          
          if (transcription.speakerId === 'local') {
            // Local user's transcription from Web Speech API
            finalSpeakerId = currentSocketId || 'local';
          } else if (transcription.speakerId && transcription.speakerId !== 'unknown') {
            // Backend ASR transcription - speakerId is the socket ID of the speaker
            // This could be local (if using backend ASR) or remote participant
            finalSpeakerId = transcription.speakerId;
          } else {
            // Fallback to current user
            finalSpeakerId = currentSocketId || 'local';
          }
          
          console.log('[MeetingRoom] Processing transcription:', {
            originalSpeakerId: transcription.speakerId,
            finalSpeakerId: finalSpeakerId,
            isLocal: finalSpeakerId === currentSocketId || finalSpeakerId === 'local',
            currentSocketId: currentSocketId,
          });
          
          const caption: Caption = {
            speakerId: finalSpeakerId,
            text: transcription.text.trim(),
            timestamp: new Date(transcription.timestamp),
            confidence: transcription.confidence || 0.85,
            type: 'speech',
          };

          // Double-check before adding
          if (!caption.text || caption.text.length === 0) {
            console.warn('[MeetingRoom] Caption text is empty after trimming, skipping');
            return;
          }

          addCaption(caption);
          
          // Add to subtitle queue (will validate again there)
          subtitleQueueService.addCaption(caption);
          
          // Broadcast caption to other participants (only for final transcriptions from local user)
          // Remote participants' captions are already broadcast by the server
          const isLocalUser = finalSpeakerId === currentSocketId || finalSpeakerId === 'local';
          if (transcription.isFinal && isLocalUser && socket && socket.connected) {
            socketService.sendCaption(finalSpeakerId, caption.text, caption.confidence || 0.85, 'speech');
          }
          
          console.log('[MeetingRoom] ✓ Caption added to store with speakerId:', finalSpeakerId, {
            isLocal: isLocalUser,
            text: caption.text.substring(0, 30),
          });
          });
        
          console.log('[MeetingRoom] Starting ASR streaming...');
          asrAudioCaptureService.start();
          console.log('[MeetingRoom] ✓ ASR audio capture started');
          
          // Set up periodic verification to ensure ASR continues running
          const asrVerificationInterval = setInterval(() => {
            try {
              asrAudioCaptureService.verifyAndRestart();
            } catch (error) {
              console.error('[MeetingRoom] Error verifying ASR:', error);
            }
          }, 5000); // Check every 5 seconds
          
          // Store interval ID for cleanup
          (window as any).__asrVerificationInterval = asrVerificationInterval;
        } catch (error) {
          console.error('[MeetingRoom] ❌ Failed to initialize ASR:', error);
          console.error('[MeetingRoom] Error details:', error);
          asrInitialized.current = false;
          // Continue without ASR - not critical
        }
      };
      
      // Start ASR initialization in background (non-blocking)
      initASR().catch(err => {
        console.error('[MeetingRoom] ASR init error (non-critical):', err);
      });

      // NON-BLOCKING: Initialize SLR in background (truly async, no await)
      const initializeSLR = async () => {
        // Prevent double initialization or concurrent initialization
        if (slrInitialized.current) {
          console.log('[MeetingRoom] SLR already initialized, skipping');
          return;
        }
        
        if (slrInitializing.current) {
          console.log('[MeetingRoom] SLR initialization already in progress, skipping');
          return;
        }
        
        // Mark as initializing
        slrInitializing.current = true;
        
        // Small delay to ensure video stream is ready
        await new Promise(resolve => setTimeout(resolve, 300));
        
        console.log('[MeetingRoom] Initializing SLR service...');
        
        // Wait for video element to be ready with retry
        let retries = 0;
        const maxRetries = 15; // Increased retries
        const retryDelay = 500;
        
        while (retries < maxRetries) {
          const videoElement = localVideoRef.current;
          
          // Check if video element exists and has stream
          if (!videoElement) {
            retries++;
            console.log(`[MeetingRoom] Video element not mounted, retrying... (${retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, retryDelay));
            continue;
          }
          
          // Check if video has stream assigned
          if (!videoElement.srcObject) {
            retries++;
            console.log(`[MeetingRoom] Video stream not assigned, retrying... (${retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, retryDelay));
            continue;
          }
          
          // Check video readyState: 0=HAVE_NOTHING, 1=HAVE_METADATA, 2=HAVE_CURRENT_DATA, 3=HAVE_FUTURE_DATA, 4=HAVE_ENOUGH_DATA
          // We need at least HAVE_METADATA (1) to proceed
          if (videoElement.readyState < 1) {
            retries++;
            console.log(`[MeetingRoom] Video not ready (readyState: ${videoElement.readyState}), retrying... (${retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, retryDelay));
            continue;
          }
          
          // Check if SLR service is available
          if (!slrService.isAvailable()) {
            retries++;
            console.log(`[MeetingRoom] SLR service not available, retrying... (${retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, retryDelay));
            continue;
          }
          
          // All checks passed, initialize SLR
          try {
            console.log('[MeetingRoom] Video element ready:', {
              hasElement: !!videoElement,
              hasStream: !!videoElement.srcObject,
              readyState: videoElement.readyState,
              videoWidth: videoElement.videoWidth,
              videoHeight: videoElement.videoHeight,
            });
            
            await slrService.initialize(videoElement);
            slrInitialized.current = true; // Mark as initialized
            slrInitializing.current = false; // Mark as no longer initializing
            console.log('[MeetingRoom] ✓ SLR service initialized successfully');
            
            console.log('[MeetingRoom] Setting up SLR result callback...');
            slrService.setResultCallback((result) => {
              console.log('[MeetingRoom] Received SLR result:', result);
              
              // DEFENSIVE: Validate SLR result before processing
              if (!result || typeof result.text !== 'string' || !result.text.trim()) {
                console.warn('[MeetingRoom] Invalid SLR result received, ignoring:', result);
                return;
              }

              // Get current socket ID for speaker identification
              const socket = socketService.getSocket();
              const speakerId = socket?.id || currentUserId || 'local';
              
              const caption: Caption = {
                speakerId: speakerId,
                text: result.text.trim(),
                timestamp: new Date(result.timestamp),
                confidence: result.confidence || 0.85,
                type: 'sign',
              };

              // Double-check before adding
              if (!caption.text || caption.text.length === 0) {
                console.warn('[MeetingRoom] SLR caption text is empty after trimming, skipping');
                return;
              }

              addCaption(caption);
              
              // Add to subtitle queue (will validate again there)
              subtitleQueueService.addCaption(caption);
              
              // Broadcast caption to other participants
              if (socket && socket.connected) {
                socketService.sendCaption(speakerId, caption.text, caption.confidence || 0.85, 'sign');
              }
              
              console.log('[MeetingRoom] Sign caption added to store with speakerId:', speakerId);
            });
            
            console.log('[MeetingRoom] Starting SLR streaming...');
            await slrService.start();
            console.log('[MeetingRoom] ✓ SLR streaming started');
            return; // Success, exit retry loop
          } catch (error) {
            console.error('[MeetingRoom] ❌ Failed to initialize SLR:', error);
            console.error('[MeetingRoom] Error details:', error);
            slrInitializing.current = false; // Reset flag on error
            // Don't retry on initialization error - it's likely a MediaPipe or other issue
            return;
          }
        }
        
        // Exhausted retries
        slrInitializing.current = false; // Reset flag after retries exhausted
        console.warn('[MeetingRoom] SLR not available after all retries');
        console.warn('[MeetingRoom] Final state:', {
          hasRef: !!localVideoRef.current,
          hasSrcObject: !!localVideoRef.current?.srcObject,
          readyState: localVideoRef.current?.readyState,
          isAvailable: slrService.isAvailable()
        });
      };
      
      // Start SLR initialization in background (non-blocking)
      initializeSLR().catch(err => {
        console.error('[MeetingRoom] SLR init error (non-critical):', err);
      });
    } catch (error: any) {
      console.error('Failed to initialize meeting:', error);
      setMediaError(error.message || 'Failed to initialize meeting');
      setIsConnecting(false);
      meetingInitializedRef.current = false;
      setHasConfirmedName(false);
      setIsNamePromptVisible(true);
      
      // Show consent modal after a brief delay (if error is not critical)
      if (!error.message?.includes('Permission denied')) {
        setNameError('Failed to join meeting. Please try again.');
        setTimeout(() => openConsentModal(), 500);
      }
    }
  };

  const setupSocketHandlers = (socketInstance: any) => {
    // Chat message handler
    socketService.onChatMessage = (data: any) => {
      // Only add if not already in local state (prevent duplicates)
      const existingMessage = meetingStore.getState().chatMessages.find(
        (msg) => msg.id === data.id || (msg.senderId === data.senderId && msg.message === data.message && Math.abs(new Date(msg.timestamp).getTime() - new Date(data.timestamp).getTime()) < 1000)
      );
      
      if (!existingMessage) {
        const senderId = data.senderId || socketInstance.id || 'unknown';
        const participantsState = meetingStore.getState().participants;
        const recipientId = data.recipientId || data.targetSocketId || data.targetId || null;
        const isPrivate = Boolean(data.isPrivate || recipientId);
        const matchedParticipant = participantsState.find((participant) => {
          const pAny = participant as any;
          const pId = pAny.id || pAny.socketId;
          const pSocketId = pAny.socketId || pAny.id;
          return pId === senderId || pSocketId === senderId;
        });

        const normalizedSenderName =
          resolveDisplayName(
            matchedParticipant?.name,
            data.senderName,
            data?.username,
            data?.participant?.name
          ) || matchedParticipant?.name || data.senderName || 'Unknown';

        const messageType: ChatMessage['type'] = data.type === 'system' ? 'system' : 'message';

        const recipientParticipant = recipientId
          ? participantsState.find((participant) => {
              const pAny = participant as any;
              const pId = pAny.id || pAny.socketId;
              const pSocketId = pAny.socketId || pAny.id;
              return pId === recipientId || pSocketId === recipientId;
            })
          : undefined;

        const state = meetingStore.getState();
        const currentUserIdFromStore = state.currentUserId;
        const localNameCandidate = resolveDisplayName(
          localDisplayNameRef.current,
          currentUser?.name,
          currentUser?.email?.split('@')[0]
        );

        const isFromCurrentUser =
          senderId === currentUser?.id || senderId === currentUserIdFromStore || senderId === socketInstance.id;

        const isForCurrentUser = !isPrivate
          ? true
          : recipientId === socketInstance.id || recipientId === currentUserIdFromStore || recipientId === currentUser?.id;

        // Discard private messages not involving the local user (safety guard)
        if (isPrivate && !isFromCurrentUser && !isForCurrentUser) {
          return;
        }

        const normalizedRecipientName = recipientId
          ? resolveDisplayName(
              recipientParticipant?.name,
              data.recipientName,
              data.targetName,
              data?.recipient?.name
            ) ||
            (isForCurrentUser ? localNameCandidate || 'You' : recipientParticipant?.name || data.recipientName || data.targetName || null)
          : null;

        const message: ChatMessage = {
          id: data.id || `${senderId}-${Date.now()}`,
          senderId,
          senderName: normalizedSenderName,
          message: data.message,
          timestamp: data.timestamp ? new Date(data.timestamp) : new Date(),
          type: messageType,
          isPrivate,
          recipientId: recipientId || null,
          recipientName: normalizedRecipientName,
        };
        addChatMessage(message);
        
        // Increment unread count if message is from another user and chat is not open
        const isChatOpen = state.showChat;
        
        if (!isFromCurrentUser && !isChatOpen) {
          incrementUnreadCount();
        }
      }
    };

    socketService.onParticipantNameUpdated = (data: any) => {
      const targetSocketId = data?.socketId || data?.peerId || data?.id;
      const rawName = typeof data?.name === 'string' ? data.name : data?.username;
      const incomingName = typeof rawName === 'string' ? rawName.trim() : '';

      if (!targetSocketId || !incomingName) {
        return;
      }

      const finalName =
        resolveDisplayName(
          incomingName,
          data?.username,
          data?.participant?.name
        ) || incomingName;

      const resolvedRole =
        (data?.role as 'host' | 'participant' | 'guest') ||
        (data?.participant?.role as 'host' | 'participant' | 'guest') ||
        'participant';

      const isLocalParticipant =
        targetSocketId === socketInstance.id ||
        targetSocketId === currentUserId;

      if (isLocalParticipant) {
        if (localDisplayNameRef.current !== finalName) {
          setLocalDisplayName(finalName);
          setDisplayNameInput(finalName);
          localDisplayNameRef.current = finalName;
        }
        namePrefillAppliedRef.current = true;

        setVideoTiles((prev) =>
          prev.map((tile) =>
            tile.participantId === 'local'
              ? { ...tile, participantName: finalName, role: resolvedRole }
              : tile
          )
        );

        if (socketInstance.id) {
          updateParticipant(socketInstance.id, { name: finalName, role: resolvedRole });
        }

        return;
      }

      updateParticipantInfo(
        targetSocketId,
        targetSocketId,
        finalName,
        resolvedRole,
        data?.isMuted,
        data?.isVideoEnabled
      );

      syncParticipantNameToTile(targetSocketId, finalName, resolvedRole);
      updateVideoTile(
        targetSocketId,
        null,
        finalName,
        resolvedRole,
        data?.isMuted,
        data?.isVideoEnabled,
        targetSocketId
      );
    };

    // Caption handler - receives captions from remote participants
    socketService.onCaption = (data: any) => {
      console.log('[MeetingRoom] Received caption from socket:', {
        speakerId: data.speakerId,
        text: data.text?.substring(0, 50),
        type: data.type,
        timestamp: data.timestamp,
      });
      console.log('[MeetingRoom] Checking speakerId match:', { 
        receivedSpeakerId: data.speakerId, 
        currentUserId,
        socketId: socketInstance.id,
        isFromSelf: data.speakerId === socketInstance.id || data.speakerId === currentUserId,
      });
      
      // DEFENSIVE: Validate incoming caption data
      if (!data || typeof data.text !== 'string' || !data.text.trim()) {
        console.warn('[MeetingRoom] Invalid remote caption data received, ignoring:', data);
        return;
      }

      // Server now sends actual socket.id, so check if it's from another participant
      // Skip captions from ourselves (they're already added locally via ASR callback)
      const isFromSelf = data.speakerId === socketInstance.id || data.speakerId === currentUserId || data.speakerId === 'local';
      if (isFromSelf) {
        console.log('[MeetingRoom] Skipping caption from self (already added locally)');
        return;
      }
      
      // This is a caption from a remote participant
      console.log('[MeetingRoom] Processing remote caption from participant:', data.speakerId);
      
      const caption: Caption = {
        speakerId: data.speakerId,
        text: data.text.trim(),
        timestamp: new Date(data.timestamp || new Date().toISOString()),
        confidence: data.confidence || 0.85,
        type: data.type || 'speech',
      };

      // Double-check before adding
      if (!caption.text || caption.text.length === 0) {
        console.warn('[MeetingRoom] Remote caption text is empty after trimming, skipping');
        return;
      }

      addCaption(caption);
      
      // Add to subtitle queue (will validate again there)
      subtitleQueueService.addCaption(caption);
      console.log('[MeetingRoom] ✓ Remote caption added from participant:', data.speakerId, {
        text: caption.text.substring(0, 30),
      });
    };

    // Participant joined handler
    // Debounce participant joined to prevent duplicates
    // Participant joined handler (with sync and duplicate fix)
    let participantJoinedTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();

    socketService.onParticipantJoined = (data: any) => {
      if (!data?.socketId || data.socketId === socketInstance.id) return;

      // Debounce duplicate join events
      const existingTimer = participantJoinedTimers.get(data.socketId);
      if (existingTimer) clearTimeout(existingTimer);

      const timer = setTimeout(() => {
        participantJoinedTimers.delete(data.socketId);
        const peerId = data.peerId || data.socketId;

        console.log("[MeetingRoom] Participant joined event:", {
          socketId: data.socketId,
          name: data.name,
          username: data.username,
          participantName: data.participant?.name,
          role: data.role,
          fullData: data,
        });

        // 1️⃣ ---- EXTRACT CLEAN NAME + ROLE ----
        // Try multiple sources for name, prioritizing real usernames over generic IDs
        const participantName =
          data.username ||
          data.name ||
          data.participant?.name ||
          (data.participant?.user && typeof data.participant.user === 'object' ? (data.participant.user as any).name : null) ||
          (data.user && typeof data.user === 'object' ? (data.user as any).name : null) ||
          data.participant?.user?.name ||
          data.user?.name ||
          null;

        const participantRole =
          data.participant?.role || data.role || "participant";
        
        console.log('[MeetingRoom] Extracted participant info:', {
          socketId: data.socketId,
          participantName,
          participantRole,
          rawData: {
            username: data.username,
            name: data.name,
            participant: data.participant,
            user: data.user,
            role: data.role
          }
        });

        // 2️⃣ ---- UPDATE OR ADD PARTICIPANT ----
        // CRITICAL: Always use socketId as the primary identifier to prevent duplicates
        // Normalize peerId to socketId to ensure consistency
        const primaryId = data.socketId || peerId;

        // Only use generic name if we don't have a real name
        // Check if participantName is a real name (not generic)
        const isGenericPlaceholder = participantName && 
          (participantName.startsWith('Participant ') || 
           participantName.startsWith('Host ') ||
           participantName.startsWith('User-'));
        
        const finalName = participantName && !isGenericPlaceholder
          ? participantName
          : participantName || 
            (participantRole === "host"
              ? `Host ${primaryId?.substring(0, 6)}`
              : `Participant ${primaryId?.substring(0, 6)}`);
        
        // This will update existing participant or create new one
        updateParticipantInfo(
          primaryId, // Use socketId as peerId for consistency
          primaryId, // socketId is the primary identifier
          finalName,
          participantRole as "host" | "participant" | "guest",
          data.isMuted,
          data.isVideoEnabled !== undefined ? data.isVideoEnabled : true
        );

        // 3️⃣ ---- SYNC NAME AND ROLE TO VIDEO TILE (if tile exists) ----
        // Video tile may have been created by handleRemoteTrack with temporary name
        // Pass name and role explicitly to ensure they're synced correctly
        syncParticipantNameToTile(primaryId, finalName, participantRole as "host" | "participant" | "guest");
        
        // Also update video tile directly to ensure role is set
        updateVideoTile(
          primaryId,
          null, // No stream update needed
          finalName,
          participantRole as "host" | "participant" | "guest",
          data.isMuted,
          data.isVideoEnabled !== undefined ? data.isVideoEnabled : true,
          primaryId // socketId
        );
        
        // Also sync after a delay to ensure it catches the update
        setTimeout(() => {
          syncParticipantNameToTile(primaryId, finalName, participantRole as "host" | "participant" | "guest");
        }, 200);
        
        // Additional sync after participant info is fully updated
        setTimeout(() => {
          syncParticipantNameToTile(primaryId, finalName, participantRole as "host" | "participant" | "guest");
        }, 500);

        // 5️⃣ ---- NOTIFY NEW USER ABOUT EXISTING PARTICIPANTS ----
        // So that newly joined user can get everyone's proper names
        const socket = socketService.getSocket();
        if (socket && socket.connected) {
          socket.emit("meeting-state:request", {
            requesterId: socketInstance.id,
          });
        }

        // ✅ WebRTC automatically handles peer connections:
        // - The WebRTC service listens to 'participant:joined' socket events
        // - When a participant joins, WebRTC creates an offer and sends it
        // - When an offer/answer is received, WebRTC establishes the connection
        // - When media tracks arrive, 'onTrack' callback is triggered
        // - This handler just updates participant info; WebRTC handles the connection
      }, 100);

      participantJoinedTimers.set(data.socketId, timer);
    };

    // Participant left handler
    socketService.onParticipantLeft = (data: any) => {
      console.log('Participant left:', data);
      handleParticipantLeft(data.socketId);
    };

    socketService.onScreenShareState = (data: any) => {
      if (!data) return;
      const socket = socketService.getSocket();
      const localSocketId = socket?.id;
      const rawPresenterId = data.presenterId;
      const tileId = rawPresenterId && rawPresenterId === localSocketId ? 'local' : rawPresenterId;

      if (!tileId) return;

      if (data.active) {
        setActiveScreenShareParticipantId(tileId);
        setExpandedTileId(null);
        setVideoTiles((prev) =>
          prev.map((tile) => ({
            ...tile,
            isScreenShare: tile.participantId === tileId,
          }))
        );
      } else {
        const currentActive = meetingStore.getState().activeScreenShareParticipantId;
        const normalizedCurrent = currentActive === 'local' && rawPresenterId === localSocketId ? 'local' : currentActive;
        const shouldClear = normalizedCurrent === tileId || (!normalizedCurrent && tileId === 'local');

        if (shouldClear) {
          setActiveScreenShareParticipantId(null);
          setVideoTiles((prev) =>
            prev.map((tile) => ({
              ...tile,
              isScreenShare: false,
            }))
          );
        }
      }
    };

    // Mute state handler
    socketInstance.on('participant:mute', (data: any) => {
      if (data.socketId && data.socketId !== socketInstance.id) {
        // Update video tile
        updateVideoTile(data.socketId, null, undefined, undefined, data.isMuted, undefined);
        // Update participant in store
        updateParticipantInfo(data.socketId, data.socketId, undefined, undefined, data.isMuted, undefined);
      }
    });

    // Video state handler
    socketInstance.on('participant:video', (data: any) => {
      if (data.socketId && data.socketId !== socketInstance.id) {
        // Update video tile
        updateVideoTile(data.socketId, null, undefined, undefined, undefined, data.isVideoEnabled);
        // Update participant in store
        updateParticipantInfo(data.socketId, data.socketId, undefined, undefined, undefined, data.isVideoEnabled);
      }
    });

    // Meeting state handler - sync participants when state is received (DEBOUNCED)
    let meetingStateDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    socketService.onMeetingState = (data: any) => {
      if (meetingStateDebounceTimer) clearTimeout(meetingStateDebounceTimer);

      meetingStateDebounceTimer = setTimeout(() => {
        meetingStateDebounceTimer = null;
        console.log("[MeetingRoom] Received meeting state:", data);

        if (!data?.participants || !Array.isArray(data.participants)) return;

        const currentSocketId = socketInstance.id;
        const activeParticipantsMap = new Map<string, any>();

        // ✅ Normalize participant info
        data.participants.forEach((p: any) => {
          // CRITICAL: Always use socketId as the primary identifier to prevent duplicates
          // The server sends peerId = socketId, but we normalize to ensure consistency
          const socketId = (p.socketId || p.id || p.peerId || "").trim();
          const peerId = (p.peerId || p.socketId || p.id || "").trim();
          
          // ✅ CRITICAL: Filter out local user by checking all possible ID variations
          // Check against both currentSocketId and currentUserId to catch all cases
          const isLocalUser = 
            !socketId || 
            socketId === currentSocketId ||
            peerId === currentSocketId || 
            socketId === currentUserId ||
            peerId === currentUserId ||
            (p.id && (p.id === currentSocketId || p.id === currentUserId));
          
          if (isLocalUser) {
            console.log(`[MeetingRoom] Skipping local user in meeting state: ${socketId}`);
            return;
          }

          // Extract name from multiple possible sources, prioritizing real names
          const participantName =
            p.username ||
            p.name ||
            p.participant?.name ||
            p.user?.name ||
            (p.participant?.user && typeof p.participant.user === 'object' && (p.participant.user as any).name) ||
            (p.user && typeof p.user === 'object' && (p.user as any).name) ||
            null;
          
          // Only use generic name if we really don't have one
          const finalName = participantName || `User-${socketId.slice(0, 6)}`;
          
          console.log(`[MeetingRoom] Extracted participant name:`, {
            socketId,
            username: p.username,
            name: p.name,
            participantName: p.participant?.name,
            user: p.user,
            finalName
          });

          // Use socketId as the map key to ensure consistency
          activeParticipantsMap.set(socketId, {
            ...p,
            socketId, // Ensure socketId is always set
            peerId: socketId, // Normalize peerId to socketId to prevent duplicates
            name: finalName,
            role: p.role || p.participant?.role || 'participant',
          });

          console.log(`[MeetingRoom] Found participant: ${finalName} (socketId: ${socketId}, role: ${p.role || p.participant?.role || 'participant'})`);
        });

        const currentParticipants = meetingStore.getState().participants;
        const currentParticipantsMap = new Map<string, any>();
        currentParticipants.forEach((p) => {
          const pAny = p as any;
          const idKey = pAny.socketId || pAny.id || pAny.name;
          if (idKey && idKey !== currentSocketId) {
            currentParticipantsMap.set(idKey, p);
          }
        });

          // ✅ Remove stale participants
          for (const [socketId] of currentParticipantsMap) {
            if (!activeParticipantsMap.has(socketId)) {
              const peer = webrtcService.getPeer(socketId);
              if (!peer || ["closed", "failed"].includes(peer.connection.connectionState)) {
                console.log("[MeetingRoom] Removing stale participant:", socketId);
                
                // Clean up ASR stream if registered
                if (registeredASRStreams.current.has(socketId)) {
                  try {
                    asrAudioCaptureService.unregisterRemoteStream(socketId);
                    registeredASRStreams.current.delete(socketId);
                  } catch (error) {
                    console.error(`[MeetingRoom] Error unregistering ASR for stale participant ${socketId}:`, error);
                  }
                }
                
                // ✅ Remove video tile and clean up all tracking structures
                setVideoTiles((prev) => {
                  const filtered = prev.filter((t) => {
                    const shouldRemove = t.participantId === socketId;
                    if (shouldRemove) {
                      // Clean up tracking structures
                      videoTileIds.current.delete(t.participantId);
                      videoTileIdMap.current.delete(socketId);
                      
                      // Also check if any other keys map to this participantId
                      for (const [key, value] of videoTileIdMap.current.entries()) {
                        if (value === t.participantId) {
                          videoTileIdMap.current.delete(key);
                        }
                      }
                      
                      console.log(`[MeetingRoom] ✅ Removed stale video tile: ${socketId}`);
                    }
                    return !shouldRemove;
                  });
                  return filtered;
                });
                
                removeParticipant(socketId);
              }
            }
          }

          // ✅ Add or update active participants using helper function
          for (const [socketId, participantData] of activeParticipantsMap) {
            // socketId is now the map key, so it's always consistent
            const participantName = participantData.name?.trim();
            const role = participantData.role || "participant";

            // Update or add participant (helper function handles duplicate prevention and name updates)
            // Pass socketId as both peerId and socketId to ensure consistency
            updateParticipantInfo(
              socketId, // Use socketId as peerId for consistency
              socketId, // socketId is the primary identifier
              participantName,
              role as "host" | "participant" | "guest",
              participantData.isMuted !== undefined ? !!participantData.isMuted : undefined,
              participantData.isVideoEnabled !== undefined ? participantData.isVideoEnabled : undefined
            );

            // Sync name and role to video tile if it exists - pass explicitly to ensure correct sync
            syncParticipantNameToTile(socketId, participantName, role as "host" | "participant" | "guest");
            
            // Also update video tile directly to ensure role is set
            updateVideoTile(
              socketId,
              null, // No stream update needed
              participantName,
              role as "host" | "participant" | "guest",
              participantData.isMuted !== undefined ? !!participantData.isMuted : undefined,
              participantData.isVideoEnabled !== undefined ? participantData.isVideoEnabled : undefined,
              socketId // socketId
            );
          }
          
          // Trigger a re-render to ensure video tiles sync (useEffect will handle it)
          // This is a workaround to ensure the useEffect that syncs tiles runs
          setVideoTiles(prev => [...prev]);
      }, 300);
    };
  };

  const handleRemoteTrack = async (peerId: string, stream: MediaStream) => {
    // ✅ CRITICAL: Check if we're already processing this peer to prevent duplicate tile creation
    // This prevents race conditions when handleRemoteTrack is called multiple times rapidly
    if (processingTracks.current.has(peerId)) {
      console.log(`[MeetingRoom] ⚠️ Already processing track, skipping duplicate call`);
      return;
    }
    
    // ✅ Check all possible ID variations before processing
    // We need to check both peerId and potential socketId variations
    const possibleIds = [peerId];
    // Also check mapped IDs in case we have a socketId mapping
    for (const [key, value] of videoTileIdMap.current.entries()) {
      if (key === peerId || value === peerId) {
        possibleIds.push(value, key);
      }
    }
    
    // Check if any variation already exists
    const tileExists = possibleIds.some(id => videoTileIds.current.has(id));
    if (tileExists) {
      console.log(`[MeetingRoom] ⚠️ Video tile already exists (checked: ${possibleIds.join(', ')}), will update existing tile`);
      // Still process to update the tile, but mark as processing to prevent duplicate creation
    }
    
    // Mark as processing
    processingTracks.current.add(peerId);
    
    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    
    console.log(`[MeetingRoom] handleRemoteTrack:`, {
      hasVideo: !!videoTrack,
      hasAudio: !!audioTrack,
      videoEnabled: videoTrack?.enabled,
      audioEnabled: audioTrack?.enabled,
      audioReadyState: audioTrack?.readyState,
      streamId: stream.id,
      trackCounts: { audio: stream.getAudioTracks().length, video: stream.getVideoTracks().length },
      currentVideoTiles: videoTiles.length,
      totalParticipants: participants.length,
      tileAlreadyExists: videoTileIds.current.has(peerId),
    });
    
    // Determine initial mute/video state from tracks
    // ✅ CRITICAL FIX: Check if video track exists and is LIVE, not just enabled
    // A track can be live but temporarily disabled - we should still show video if track exists
    const isVideoEnabled = videoTrack && videoTrack.readyState === 'live' ? true : false;
    const isMuted = audioTrack ? !audioTrack.enabled : false;
    
    console.log(`[MeetingRoom] Video state detection for ${peerId}:`, {
      hasVideoTrack: !!videoTrack,
      videoTrackEnabled: videoTrack?.enabled,
      videoTrackReadyState: videoTrack?.readyState,
      isVideoEnabled,
      hasAudioTrack: !!audioTrack,
      audioTrackEnabled: audioTrack?.enabled,
      isMuted,
    });

    // Register remote audio stream for transcription if audio track is available
    // This allows transcribing remote participants' speech even though Web Speech API can't process it directly
    // CRITICAL: This must happen for remote participants to have their speech transcribed
    // ✅ Check if stream is already registered to prevent duplicate registrations
    if (audioTrack && audioTrack.readyState === 'live') {
      // Check if this stream is already registered
      if (!registeredASRStreams.current.has(peerId)) {
        try {
          console.log(`[MeetingRoom] Registering remote audio stream for ASR`, {
            trackId: audioTrack.id,
            trackEnabled: audioTrack.enabled,
            trackReadyState: audioTrack.readyState,
            streamId: stream.id,
          });
          
          // Small delay to ensure stream is fully ready
          await new Promise(resolve => setTimeout(resolve, 100));
          
          await asrAudioCaptureService.registerRemoteStream(peerId, stream);
          // Mark as registered
          registeredASRStreams.current.add(peerId);
          console.log(`[MeetingRoom] ✓ Remote audio stream registered for ASR`);
          
          // Verify registration after a short delay
          setTimeout(() => {
            const socket = socketService.getSocket();
            if (socket && socket.connected) {
              console.log(`[MeetingRoom] Verifying remote ASR registration...`);
              // The registration should have started processing by now
            }
          }, 500);
        } catch (error) {
          console.error(`[MeetingRoom] ❌ Failed to register remote audio stream for ASR`, error);
          // Remove from registered set on error so we can retry
          registeredASRStreams.current.delete(peerId);
          // Non-critical error - continue with meeting even if ASR fails
          // But log it prominently so user knows remote ASR isn't working
        }
      } else {
        console.log(`[MeetingRoom] ⚠️ ASR stream already registered, skipping duplicate registration`);
      }
    } else {
      console.warn(`[MeetingRoom] Cannot register remote ASR:`, {
        hasAudioTrack: !!audioTrack,
        trackReadyState: audioTrack?.readyState,
        trackEnabled: audioTrack?.enabled,
      });
    }

    // ✅ Get the latest participant info from store (may have been updated by participant:joined or meeting-state)
    // Use Map-based lookup for efficiency
    const currentParticipants = meetingStore.getState().participants;
    const participantsMap = new Map<string, typeof currentParticipants[0]>();
    currentParticipants.forEach((p) => {
      const pAny = p as any;
      const pId = pAny.id || pAny.socketId;
      const pSocketId = pAny.socketId || pAny.id;
      if (pId) participantsMap.set(pId, p);
      if (pSocketId && pSocketId !== pId) participantsMap.set(pSocketId, p);
    });
    
    const existingParticipant = participantsMap.get(peerId);

    // ✅ Update or add participant (with temporary name if needed)
    // The name will be updated when participant:joined or meeting-state events fire
    // updateParticipantInfo now handles duplicate prevention internally
    if (existingParticipant) {
      // Update existing participant (preserve name, only update media state)
      updateParticipantInfo(peerId, peerId, undefined, undefined, isMuted, isVideoEnabled);
    } else {
      // Add new participant with temporary name
      // This will be updated by participant:joined or meeting-state events
      // updateParticipantInfo will check for duplicates before adding
      updateParticipantInfo(peerId, peerId, undefined, 'participant', isMuted, isVideoEnabled);
    }

    // ✅ Get participant info for video tile (use existing name if available)
    // Check by both peerId and socketId to find the correct participant
    const participant = participantsMap.get(peerId) || 
                       currentParticipants.find((p) => {
                         const pAny = p as any;
                         return (
                           p.id === peerId ||
                           p.socketId === peerId ||
                           pAny.peerId === peerId
                         );
                       });

    // Get socketId from participant if available, otherwise use peerId
    const socketId = participant?.socketId || peerId;

    // ✅ Update or create video tile with stream and participant info
    // updateVideoTile now handles duplicate prevention internally
    updateVideoTile(
      peerId,
      stream,
      participant?.name,
      participant?.role as 'host' | 'participant' | 'guest' | undefined,
      isMuted,
      isVideoEnabled,
      socketId
    );
    
    // ✅ Sync participant name and role to video tile after creation
    // This ensures that if participant info becomes available after tile creation, it's synced
    if (participant?.name && participant?.role) {
      // Sync immediately if we have the info
      syncParticipantNameToTile(peerId, participant.name, participant.role as 'host' | 'participant' | 'guest');
    } else {
      // Try to sync after a delay in case participant info arrives later
      setTimeout(() => {
        syncParticipantNameToTile(peerId);
      }, 300);
    }
    
    // ✅ Remove from processing set after a short delay to allow state to update
    // This prevents immediate duplicate calls but allows legitimate updates
    setTimeout(() => {
      processingTracks.current.delete(peerId);
    }, 500);
  };

  const handleParticipantLeft = (peerId: string) => {
    // ✅ Remove from processing tracks immediately
    processingTracks.current.delete(peerId);
    
    const currentActivePresenter = meetingStore.getState().activeScreenShareParticipantId;
    const mappedId = videoTileIdMap.current.get(peerId);
    if (currentActivePresenter && (currentActivePresenter === peerId || currentActivePresenter === mappedId)) {
      setActiveScreenShareParticipantId(null);
      setVideoTiles((prev) => prev.map((tile) => ({ ...tile, isScreenShare: false })));
    }

    // Unregister remote audio stream from ASR
    if (registeredASRStreams.current.has(peerId)) {
      try {
        console.log(`[MeetingRoom] Unregistering remote audio stream from ASR`);
        asrAudioCaptureService.unregisterRemoteStream(peerId);
        registeredASRStreams.current.delete(peerId);
        console.log(`[MeetingRoom] ✓ Remote audio stream unregistered from ASR`);
      } catch (error) {
        console.error(`[MeetingRoom] Error unregistering remote audio stream`, error);
        // Remove from set even on error
        registeredASRStreams.current.delete(peerId);
      }
    }

    // Remove user's captions from subtitle queue
    subtitleQueueService.removeUserCaptions(peerId);

    // ✅ Remove video tile and clean up all tracking structures
    setVideoTiles((prev) => {
      const filtered = prev.filter((t) => {
        // Check if this tile should be removed (by participantId or any mapped ID)
        const shouldRemove = 
          t.participantId === peerId ||
          videoTileIdMap.current.get(peerId) === t.participantId;
          
        if (shouldRemove) {
          // Clean up tracking structures
          videoTileIds.current.delete(t.participantId);
          videoTileIdMap.current.delete(peerId);
          
          // Also check if any other keys map to this participantId
          for (const [key, value] of videoTileIdMap.current.entries()) {
            if (value === t.participantId) {
              videoTileIdMap.current.delete(key);
            }
          }
          
          console.log(`[MeetingRoom] ✅ Removed video tile for participant: ${t.participantId}`);
        }
        return !shouldRemove;
      });
      return filtered;
    });
    
    // Remove participant from store
    removeParticipant(peerId);
  };

  const handleToggleParticipantsPanel = useCallback(() => {
    setShowParticipantsPanel((prev) => {
      const next = !prev;
      if (next && showChat) {
        toggleChat();
      }
      return next;
    });
  }, [showChat, toggleChat]);

  const handleToggleChatPanel = useCallback(() => {
    if (!showChat && showParticipantsPanel) {
      setShowParticipantsPanel(false);
    }
    toggleChat();
  }, [showChat, showParticipantsPanel, toggleChat]);

  const handleTileToggle = useCallback((tileId: string) => {
    setExpandedTileId((prev) => (prev === tileId ? null : tileId));
  }, []);

  const handleDisplayNameChange = useCallback((value: string) => {
    setDisplayNameInput(value);
    namePrefillAppliedRef.current = true;
    if (nameError) {
      setNameError(null);
    }
  }, [nameError]);

  const handleConfirmDisplayName = useCallback(() => {
    const trimmed = displayNameInput.trim();
    if (!trimmed) {
      setNameError('Please enter your name to join the meeting.');
      return;
    }

    const sanitized = trimmed;
    setNameError(null);
    if (sanitized !== localDisplayName) {
      setLocalDisplayName(sanitized);
    }
    setDisplayNameInput(sanitized);
    localDisplayNameRef.current = sanitized;
    namePrefillAppliedRef.current = true;
    setIsNamePromptVisible(false);
    setHasConfirmedName(true);
  }, [displayNameInput, localDisplayName]);

  const handleDisplayNameKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleConfirmDisplayName();
    }
  };

  const handleToggleMute = async () => {
    // OPTIMIZED: Update UI immediately, then apply changes in background
    const currentIsMuted = meetingStore.getState().isMuted;
    const newMutedState = !currentIsMuted;
    const enabled = !newMutedState;
    
    console.log('[Mute] Toggling mute:', { currentIsMuted, newMutedState, enabled });
    
    // OPTIMISTIC UI UPDATE: Update store immediately for instant feedback
    toggleMute();
    
    // Update UI immediately
    setVideoTiles((prev) =>
      prev.map((tile) =>
        tile.participantId === 'local'
          ? { ...tile, isMuted: newMutedState }
          : tile
      )
    );
    
    try {
      // CRITICAL: Stop/start ASR based on mute state
      if (newMutedState) {
        // Muting: Stop ASR immediately to prevent audio processing
        console.log('[Mute] Stopping ASR service...');
        asrAudioCaptureService.stop();
      } else {
        // Unmuting: Start ASR to resume transcription
        console.log('[Mute] Starting ASR service...');
        asrAudioCaptureService.start();
      }
      
      // Apply WebRTC changes (disable/enable audio track)
      await webrtcService.toggleAudio(enabled);
      console.log('[Mute] Audio track toggled:', enabled);
      
      // Update participant in background
      if (currentUserId) {
        updateParticipant(currentUserId, { isMuted: newMutedState });
      }
    } catch (err) {
      console.error('[Mute] Toggle audio error:', err);
      // Revert on error
      toggleMute();
      // Revert ASR state
      if (newMutedState) {
        // If we tried to mute but failed, try to restart ASR
        asrAudioCaptureService.start();
      } else {
        // If we tried to unmute but failed, stop ASR
        asrAudioCaptureService.stop();
      }
    }
  };

  const handleToggleVideo = () => {
    // OPTIMIZED: Update UI immediately, then apply changes in background
    const currentIsVideoEnabled = meetingStore.getState().isVideoEnabled;
    const newVideoState = !currentIsVideoEnabled;
    
    // OPTIMISTIC UI UPDATE: Update store immediately for instant feedback
    toggleVideo();
    
    // Update UI immediately
    setVideoTiles((prev) =>
      prev.map((tile) =>
        tile.participantId === 'local'
          ? { ...tile, isVideoEnabled: newVideoState }
          : tile
      )
    );
    
    // Apply WebRTC changes in background (non-blocking)
    webrtcService.toggleVideo(newVideoState).catch(err => {
      console.error('Toggle video error:', err);
      // Revert on error
      toggleVideo();
    });
    
    // Update participant in background
    if (currentUserId) {
      updateParticipant(currentUserId, { isVideoEnabled: newVideoState });
    }
  };

  const handleToggleScreenShare = async () => {
    try {
      if (isScreenSharing) {
        await webrtcService.stopScreenShare();
        setScreenSharing(false);
        const currentActive = meetingStore.getState().activeScreenShareParticipantId;
        if (currentActive === 'local') {
          setActiveScreenShareParticipantId(null);
        }
        // Update local video tile to reflect screen share end
        setVideoTiles((prev) =>
          prev.map((tile) =>
            tile.participantId === 'local'
              ? { ...tile, isVideoEnabled: meetingStore.getState().isVideoEnabled, isScreenShare: false }
              : tile
          )
        );
      } else {
        await webrtcService.startScreenShare();
        setScreenSharing(true);
        setActiveScreenShareParticipantId('local');
        setExpandedTileId(null);
        // Update local video tile to show screen share
        setVideoTiles((prev) =>
          prev.map((tile) =>
            tile.participantId === 'local'
              ? { ...tile, isVideoEnabled: true, isScreenShare: true }
              : tile
          )
        );
      }
    } catch (error) {
      console.error('Screen share error:', error);
      // If user cancels screen share dialog, don't show error
      if (error instanceof Error && !error.message.includes('NotAllowedError') && !error.message.includes('cancel')) {
        alert('Failed to start screen sharing. Please try again.');
      }
    }
  };

  const handleCopyMeetingId = async () => {
    try {
      await navigator.clipboard.writeText(meetingId);
      setCopiedMeetingId(true);
      setTimeout(() => setCopiedMeetingId(false), 2000);
      announceToScreenReader('Meeting ID copied to clipboard');
    } catch (error) {
      console.error('Failed to copy meeting ID:', error);
    }
  };

  const handleShareLink = async () => {
    try {
      const meetingUrl = window.location.href;
      await navigator.clipboard.writeText(meetingUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
      announceToScreenReader('Meeting link copied to clipboard');
    } catch (error) {
      console.error('Failed to copy link:', error);
    }
  };

  const handleLeaveMeeting = () => {
    cleanup();
    resetMeeting();
    navigate('/dashboard');
  };

  const cleanup = () => {
    console.log('[MeetingRoom] Cleaning up meeting...');
    
    // Clear ASR verification interval if it exists
    if ((window as any).__asrVerificationInterval) {
      clearInterval((window as any).__asrVerificationInterval);
      delete (window as any).__asrVerificationInterval;
    }
    
    // Reset initialization flags
    slrInitialized.current = false;
    slrInitializing.current = false;
    asrInitialized.current = false;
    
    // Clear registered ASR streams tracking
    registeredASRStreams.current.clear();
    
    // ✅ Clear video tile tracking structures
    videoTileIds.current.clear();
    videoTileIdMap.current.clear();
    processingTracks.current.clear();
    
    // Stop all services first
    webrtcService.cleanup();
    asrAudioCaptureService.cleanup();
    slrService.cleanup();
    
    // Clear subtitle queue
    subtitleQueueService.clear();
    
    // Disconnect socket
    const activeSocket = socketService.getSocket();
    if (activeSocket) {
      activeSocket.off('connect', emitLocalDisplayName);
      activeSocket.off('reconnect', emitLocalDisplayName);
    }
    socketService.disconnect();
    socketService.onScreenShareState = undefined;
    socketService.onParticipantNameUpdated = undefined;
    
    // Reset all meeting state
    resetMeeting();
    setActiveScreenShareParticipantId(null);
    
    // Clear local state
    setVideoTiles([]);
    setIsConnecting(false);
    setMediaError(null);
    setExpandedTileId(null);
    setShowParticipantsPanel(false);
    
    console.log('[MeetingRoom] ✓ Cleanup complete');
  };

  // Map captions to video tiles - OPTIMIZED with requestAnimationFrame for instant updates
  // Fixed: Only show captions less than 5 seconds old to prevent buffering/flickering
  useEffect(() => {
    // Use requestAnimationFrame for non-blocking caption updates
    const updateCaptions = () => {
      const now = Date.now();
      const CAPTION_MAX_AGE = 5000; // 5 seconds
      
      // DEFENSIVE: Filter out invalid captions and old captions before processing
      const validCaptions = captions.filter(
        (c) => {
          if (!c || typeof c.text !== 'string' || !c.text.trim() || !c.speakerId) {
            return false;
          }
          // Only include captions that are less than 5 seconds old
          const captionAge = now - new Date(c.timestamp).getTime();
          return captionAge < CAPTION_MAX_AGE;
        }
      );
    
      // Get the most recent caption for each participant (optimized)
      const captionMap = new Map<string, Caption>();
      
      // Process in reverse order to get most recent first (faster)
      for (let i = validCaptions.length - 1; i >= 0; i--) {
        const caption = validCaptions[i];
        
        let participantId: string;
        
        // Check if this caption is from the current user
        if (caption.speakerId === currentUserId || caption.speakerId === 'local') {
          participantId = 'local';
        } else {
          participantId = caption.speakerId;
        }
        
        // Only add if we don't have a newer one already
        if (!captionMap.has(participantId)) {
          captionMap.set(participantId, caption);
        }
      }

      // Update video tiles with captions (optimized, no logging in hot path)
      setVideoTiles((prev) =>
        prev.map((tile) => {
          const matchingCaption = captionMap.get(tile.participantId);
          if (matchingCaption) {
            // Only update if it's a different caption (by timestamp) to prevent unnecessary re-renders
            const currentCaption = tile.caption;
            if (!currentCaption || currentCaption.timestamp !== matchingCaption.timestamp) {
              return { ...tile, caption: matchingCaption };
            }
            return tile;
          } else {
            // No matching caption in valid captions - clear it if it exists
            if (tile.caption) {
              return { ...tile, caption: undefined };
            }
            return tile;
          }
        })
      );
    };
    
    // Schedule update in next frame for non-blocking
    requestAnimationFrame(updateCaptions);
  }, [captions, currentUserId, videoTiles.length]);

  // Auto-disappear captions after 5 seconds (backup cleanup)
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      setVideoTiles((prev) =>
        prev.map((tile) => {
          // Clear old captions (older than 5 seconds - auto-disappear)
          if (tile.caption) {
            const captionAge = now - new Date(tile.caption.timestamp).getTime();
            if (captionAge > 5000) {
              return { ...tile, caption: undefined };
            }
          }
          return tile;
        })
      );
    }, 1000); // Check every second

    return () => clearInterval(interval);
  }, []);

  // Cleanup duplicate local user entries - keep only the one matching currentUserId
  useEffect(() => {
    if (!currentUserId) return;
    
    const currentParticipants = meetingStore.getState().participants;
    const socket = socketService.getSocket();
    const currentSocketId = socket?.id || currentUserId;
    
    // Find all participants that match the local user (by ID or socketId)
    const localUserDuplicates = currentParticipants.filter((p) => {
      const pAny = p as any;
      const pId = pAny.id || pAny.socketId;
      const pSocketId = pAny.socketId || pAny.id;
      return (
        pId === currentSocketId ||
        pSocketId === currentSocketId ||
        pId === currentUserId ||
        pSocketId === currentUserId
      );
    });
    
    // If we have duplicates, keep only the one that exactly matches currentUserId
    if (localUserDuplicates.length > 1) {
      console.log(`[MeetingRoom] Found ${localUserDuplicates.length} duplicate local user entries, cleaning up...`);
      
      // Find the correct one (matching currentUserId exactly)
      const correctParticipant = localUserDuplicates.find((p) => {
        const pAny = p as any;
        return (pAny.id === currentUserId || pAny.socketId === currentUserId);
      });
      
      // Remove all duplicates, then re-add the correct one if found
      localUserDuplicates.forEach((dup) => {
        const dupAny = dup as any;
        const dupId = dupAny.id || dupAny.socketId;
        removeParticipant(dupId);
      });
      
      // Re-add the correct one if we found it
      if (correctParticipant) {
        const correctAny = correctParticipant as any;
        addParticipant({
          id: correctAny.id || currentUserId,
          socketId: correctAny.socketId || currentUserId,
          name: correctAny.name,
          role: correctAny.role,
          isMuted: correctAny.isMuted ?? false,
          isVideoEnabled: correctAny.isVideoEnabled ?? true,
          joinedAt: correctAny.joinedAt || new Date(),
        });
        console.log(`[MeetingRoom] ✅ Kept correct local user entry: ${currentUserId}`);
      }
    }
  }, [currentUserId, participants.length, removeParticipant, addParticipant]);

  // Sync participant names from store to video tiles - more aggressive syncing
  useEffect(() => {
    setVideoTiles((prev) =>
      prev.map((tile) => {
        // Skip local participant - name is already set correctly
        if (tile.participantId === 'local') {
          return tile;
        }
        
        // Find matching participant in store - check all possible ID variations
        const matchingParticipant = participants.find((p) => {
          const pAny = p as any;
          const pId = pAny.id || pAny.socketId;
          const pSocketId = pAny.socketId || pAny.id;
          return (
            pId === tile.participantId ||
            pSocketId === tile.participantId ||
            p.id === tile.participantId ||
            p.socketId === tile.participantId ||
            videoTileIdMap.current.get(tile.participantId) === pId ||
            videoTileIdMap.current.get(tile.participantId) === pSocketId
          );
        });
        
        if (matchingParticipant && matchingParticipant.name) {
          const currentName = tile.participantName || '';
          const newName = matchingParticipant.name;
          const isGenericName = currentName.startsWith('Participant ') || 
                               currentName.startsWith('Host ') ||
                               currentName.startsWith('User-');
          const isNewNameGeneric = newName.startsWith('Participant ') || 
                                  newName.startsWith('Host ') ||
                                  newName.startsWith('User-');
          
          // Update if name changed, role changed, or if we're replacing a generic name with a real one
          const shouldUpdate = 
            currentName !== newName || 
            tile.role !== matchingParticipant.role ||
            (isGenericName && !isNewNameGeneric);
          
          if (shouldUpdate) {
            console.log(`[MeetingRoom] ✅ Syncing video tile name for ${tile.participantId}: "${currentName}" -> "${newName}"`);
            
            // Update mapping
            const pAny = matchingParticipant as any;
            const pId = pAny.id || pAny.socketId;
            if (pId) {
              videoTileIdMap.current.set(tile.participantId, pId);
            }
            
            return {
              ...tile,
              participantName: newName,
              role: matchingParticipant.role as 'host' | 'participant' | 'guest',
            };
          }
        } else {
          // Participant not found in store - try to sync by calling the sync function
          if (tile.participantId && tile.participantId !== 'local') {
            syncParticipantNameToTile(tile.participantId);
          }
        }
        
        return tile;
      })
    );
  }, [participants, syncParticipantNameToTile]);


  // Calculate grid layout based on number of tiles and panel visibility
  // Supports up to 4+ participants with equal-sized tiles
  const getGridCols = () => {
    const count = videoTiles.length;
    const hasSidePanel = showChat || showParticipantsPanel;
    
    if (hasSidePanel) {
      if (count <= 1) return 'grid-cols-1 md:grid-cols-2';
      if (count <= 4) return 'grid-cols-2';
      if (count <= 6) return 'grid-cols-2 lg:grid-cols-3';
      if (count <= 9) return 'grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
      return 'grid-cols-2 lg:grid-cols-4 xl:grid-cols-5';
    }
    
    // Optimize for 4 participants: 2x2 grid (equal-sized tiles)
    if (count === 1) return 'grid-cols-1';
    if (count === 2) return 'grid-cols-2';
    if (count === 3) return 'grid-cols-2'; // 2 columns, 3 participants (2 rows: 2 + 1)
    if (count === 4) return 'grid-cols-2'; // 2x2 grid for 4 participants (perfect square)
    if (count <= 6) return 'grid-cols-3'; // 3x2 grid for 5-6 participants
    if (count <= 9) return 'grid-cols-3'; // 3x3 grid for 7-9 participants
    return 'grid-cols-4'; // 4 columns for 10+ participants
  };

  const socket = socketService.getSocket();

  return (
    <div className="relative min-h-screen bg-gray-950">
      <a href="#main-content" className="skip-link">
        {t('accessibility.skipToContent')}
      </a>

      {isNamePromptVisible && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
          <div className="w-full max-w-md rounded-2xl bg-gray-900 border border-gray-800 shadow-2xl p-6 space-y-4">
            <div>
              <h2 className="text-white text-xl font-semibold">Enter your name</h2>
              <p className="text-gray-400 text-sm mt-1">
                This name will be visible to everyone in the meeting.
              </p>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={displayNameInput}
                onChange={(event) => handleDisplayNameChange(event.target.value)}
                onKeyDown={handleDisplayNameKeyDown}
                className="w-full rounded-lg border border-gray-700 bg-gray-800 text-white px-4 py-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                placeholder="Your name"
                autoFocus
                aria-label="Enter your display name"
                disabled={isConnecting}
              />
              {nameError && (
                <p className="text-sm text-red-400">{nameError}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-3">
              <Button
                type="button"
                onClick={handleConfirmDisplayName}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                disabled={displayNameInput.trim().length === 0 || isConnecting}
              >
                Join Meeting
              </Button>
            </div>
          </div>
        </div>
      )}

      <main
        id="main-content"
        className="h-screen flex flex-col relative overflow-hidden"
        aria-hidden={isNamePromptVisible}
      >
        {/* Top Bar */}
        <header className="bg-gray-900/95 backdrop-blur-sm border-b border-gray-800 px-4 md:px-6 py-3 flex items-center justify-between z-30">
          <div className="flex items-center gap-4">
            {/* Meeting ID with Copy */}
            <div className="flex items-center gap-2">
              <span className="text-white text-sm font-medium">Meeting ID:</span>
              <div className="flex items-center gap-2 bg-gray-800 px-3 py-1.5 rounded-lg">
                <span className="text-white font-mono text-sm">{meetingId}</span>
                <button
                  onClick={handleCopyMeetingId}
                  className="text-gray-400 hover:text-white transition-colors p-1 rounded hover:bg-gray-700"
                  aria-label="Copy meeting ID"
                >
                  {copiedMeetingId ? (
                    <Check className="h-4 w-4 text-green-400" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Share Link Button */}
            <button
              onClick={handleShareLink}
              className="flex items-center gap-2 bg-gray-800 hover:bg-gray-700 text-white px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4 text-green-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" />
                  <span>Share Link</span>
                </>
              )}
            </button>
          </div>

          {/* Timer */}
          <div className="flex items-center gap-4">
            <div className="text-white text-sm font-mono bg-gray-800 px-3 py-1.5 rounded-lg">
              {meetingTime}
            </div>
          </div>
        </header>

        {/* Connection Status */}
        {isConnecting && (
          <div className="bg-blue-600 text-white px-6 py-2 text-center text-sm">
            Connecting to meeting...
          </div>
        )}

        {mediaError && (
          <div className="bg-red-600 text-white px-6 py-2 text-center text-sm">
            {mediaError}
          </div>
        )}

        {/* Hidden video element for SLR processing */}
        {videoTiles.some(tile => tile.participantId === 'local') && (
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            style={{ position: 'absolute', width: '1px', height: '1px', opacity: 0, pointerEvents: 'none' }}
            className="hidden"
          />
        )}

        {/* Main Content Area */}
        <div className="flex-1 flex overflow-hidden relative">
          {/* Video Grid Area */}
          <div className={`flex-1 overflow-hidden relative transition-all duration-300 ${
            showChat || showParticipantsPanel ? 'mr-96' : ''
          }`}>
            {videoTiles.length === 0 && !isConnecting ? (
              <div className="h-full flex items-center justify-center bg-gray-900">
                <div className="text-center text-gray-400">
                  <Users className="h-16 w-16 mx-auto mb-4 opacity-50" />
                  <p className="text-lg">Waiting for participants to join...</p>
                </div>
              </div>
            ) : priorityTile ? (
              <div className="h-full w-full p-2 md:p-4">
                <div className="relative h-full w-full bg-black rounded-lg overflow-hidden">
                  <VideoTile
                    key={priorityTile.participantId}
                    tile={priorityTile}
                    isLocal={priorityTile.participantId === 'local'}
                    className="w-full h-full min-h-0 rounded-none md:rounded-lg"
                    onToggleExpand={() => handleTileToggle(priorityTile.participantId)}
                  />
                  {hiddenTiles.length > 0 && (
                    <div className="pointer-events-none absolute inset-0 opacity-0">
                      {hiddenTiles.map((tile) => (
                        <VideoTile
                          key={`hidden-${tile.participantId}`}
                          tile={tile}
                          isLocal={tile.participantId === 'local'}
                          className="w-full h-full"
                          onToggleExpand={() => handleTileToggle(tile.participantId)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className={`grid ${getGridCols()} gap-2 md:gap-4 p-2 md:p-4 h-full auto-rows-fr`}>
                {videoTiles.map((tile) => (
                  <VideoTile
                    key={tile.participantId}
                    tile={tile}
                    isLocal={tile.participantId === 'local'}
                    className="w-full h-full min-h-0 rounded-lg overflow-hidden"
                    onToggleExpand={() => handleTileToggle(tile.participantId)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Side Panels */}
          <div className="absolute right-0 top-0 bottom-0 flex gap-0 z-20">
            {showParticipantsPanel && (
              <div className="transition-transform duration-300 translate-x-0">
                <ParticipantsPanel
                  isOpen={showParticipantsPanel}
                  onClose={handleToggleParticipantsPanel}
                  participants={participants}
                  localParticipantId={currentUserId || socket?.id || null}
                />
              </div>
            )}
            {/* Chat Panel */}
            {showChat && (
              <div className="transition-transform duration-300 translate-x-0">
                <ChatPanel
                  isOpen={showChat}
                  onClose={handleToggleChatPanel}
                  socket={socket}
                  localParticipantId={currentUserId || socket?.id || null}
                  localParticipantName={localDisplayNameRef.current || localDisplayName}
                />
              </div>
            )}
          </div>
        </div>

        {/* Bottom Controls Bar */}
        <div className="bg-gray-900/95 backdrop-blur-sm border-t border-gray-800 px-4 md:px-6 py-4 flex items-center justify-center gap-2 z-30">
          <div className="flex items-center gap-2">
            {/* Mute/Unmute */}
            <button
              onClick={handleToggleMute}
              className={`flex items-center justify-center w-12 h-12 rounded-full transition-all ${
                isMuted
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              aria-label={isMuted ? t('meeting.unmute') : t('meeting.mute')}
            >
              {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            {/* Video Toggle */}
            <button
              onClick={handleToggleVideo}
              className={`flex items-center justify-center w-12 h-12 rounded-full transition-all ${
                !isVideoEnabled
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              aria-label={isVideoEnabled ? t('meeting.cameraOff') : t('meeting.cameraOn')}
            >
              {isVideoEnabled ? <Video className="h-5 w-5" /> : <VideoOff className="h-5 w-5" />}
            </button>

            {/* Screen Share */}
            <button
              onClick={handleToggleScreenShare}
              className={`flex items-center justify-center w-12 h-12 rounded-full transition-all ${
                isScreenSharing
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              aria-label={isScreenSharing ? 'Stop sharing' : 'Share screen'}
            >
              {isScreenSharing ? <MonitorOff className="h-5 w-5" /> : <Monitor className="h-5 w-5" />}
            </button>

            {/* Participants */}
            <button
              onClick={handleToggleParticipantsPanel}
              className={`relative flex items-center justify-center w-12 h-12 rounded-full transition-all ${
                showParticipantsPanel
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              aria-label="Toggle participants"
            >
              <Users className="h-5 w-5" />
              <span className="sr-only">Toggle participants panel</span>
            </button>

            {/* Chat */}
            <button
              onClick={handleToggleChatPanel}
              className={`relative flex items-center justify-center w-12 h-12 rounded-full transition-all ${
                showChat
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-gray-800 hover:bg-gray-700 text-white'
              }`}
              aria-label="Toggle chat"
            >
              <MessageCircle className="h-5 w-5" />
              {unreadMessageCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-600 text-white text-xs font-bold rounded-full min-w-[20px] h-5 flex items-center justify-center px-1.5 border-2 border-gray-900">
                  {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
                </span>
              )}
            </button>

            {/* Settings */}
            <button
              onClick={openSettingsModal}
              className="flex items-center justify-center w-12 h-12 rounded-full bg-gray-800 hover:bg-gray-700 text-white transition-all"
              aria-label={t('settings.title')}
            >
              <Settings className="h-5 w-5" />
            </button>
          </div>

          {/* Leave Meeting Button */}
          <div className="absolute right-4 md:right-6">
            <Button
              variant="destructive"
              onClick={handleLeaveMeeting}
              className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-full font-medium transition-all"
            >
              <PhoneOff className="h-5 w-5" />
              <span className="hidden sm:inline">{t('meeting.leave')}</span>
            </Button>
          </div>
        </div>
      </main>

      {/* Modals */}
      <Suspense fallback={null}>
        {isConsentModalOpen && meetingId && (
          <ConsentModal
            isOpen={isConsentModalOpen}
            onClose={closeConsentModal}
            meetingId={meetingId}
          />
        )}
        {isSettingsModalOpen && (
          <SettingsModal isOpen={isSettingsModalOpen} onClose={closeSettingsModal} />
        )}
      </Suspense>
    </div>
  );
};

export default MeetingRoomPage;

