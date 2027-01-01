import {
  CharacterId,
  MapId,
  MultiplayerMember,
  RemotePlayerUpdate,
  RoomState,
  RoomSummary,
  TeamId,
  WeaponId,
} from './types';

export interface MultiplayerEvents {
  onStatus?: (connected: boolean) => void;
  onError?: (message: string) => void;
  onRoomUpdate?: (room: RoomState | null, playerId: string | null) => void;
  onMatchStarted?: (room: RoomState, spawn: { x: number; z: number; yaw: number }) => void;
  onReturnedLobby?: () => void;
  onRemoteState?: (state: RemotePlayerUpdate) => void;
  onPlayerLeft?: (id: string) => void;
  onRemoteFire?: (data: {
    id: string;
    x: number;
    y: number;
    z: number;
    dx: number;
    dy: number;
    dz: number;
    weaponId: WeaponId;
  }) => void;
  onYouWereHit?: (data: { hp: number; fromId: string; fromName: string; isHeadshot: boolean }) => void;
  onPlayerKilled?: (data: {
    killerId: string;
    killerName: string;
    killerTeam: TeamId;
    victimId: string;
    victimName: string;
    victimTeam: TeamId;
    weaponId: WeaponId;
    isHeadshot: boolean;
    teamBlueScore: number;
    teamRedScore: number;
  }) => void;
  onPlayerRespawned?: (data: { id: string; spawn: { x: number; z: number; yaw: number } }) => void;
  onMatchEnded?: (winnerTeam: TeamId, room: RoomState) => void;
}

const WEAPON_DAMAGE: Record<WeaponId, number> = {
  ak47: 27,
  mp5: 20,
  m24: 68,
  m870: 54,
};

function getOfflineTeamSpawn(mapId: MapId, team: TeamId, slotIndex: number): { x: number; z: number; yaw: number } {
  const spread = ((slotIndex % 6) - 2.5) * 4.5;
  if (mapId === 'rooppur') {
    return team === 0
      ? { x: -12 + spread, z: 126, yaw: 0 }
      : { x: -12 + spread, z: -118, yaw: Math.PI };
  }
  if (mapId === 'hatirjheel' || mapId === 'vice_city') {
    return team === 0
      ? { x: -10 + spread, z: 112, yaw: 0 }
      : { x: -10 + spread, z: -116, yaw: Math.PI };
  }
  if (mapId === 'alpine') {
    return team === 0
      ? { x: spread, z: 112, yaw: 0 }
      : { x: spread, z: -96, yaw: Math.PI };
  }
  if (mapId === 'desert') {
    return team === 0
      ? { x: spread, z: 96, yaw: 0 }
      : { x: spread, z: -102, yaw: Math.PI };
  }
  return team === 0
    ? { x: spread, z: 88, yaw: 0 }
    : { x: spread, z: -98, yaw: Math.PI };
}

function generateOfflineCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function encodeToken(prefix: 'AW1:' | 'AW2:', payload: unknown): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return `${prefix}${btoa(bin)}`;
}

function decodeToken<T>(raw: string, expectedPrefix: 'AW1:' | 'AW2:'): T {
  const trimmed = raw.trim();
  if (!trimmed.startsWith(expectedPrefix)) {
    throw new Error(`Invalid token prefix`);
  }
  const bin = atob(trimmed.slice(expectedPrefix.length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1300): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function normalizeWsUrl(serverAddr?: string): string {
  const clean = (serverAddr ?? '').trim();
  if (clean) {
    if (clean.startsWith('ws://') || clean.startsWith('wss://')) {
      return clean.endsWith('/ws') ? clean : `${clean.replace(/\/$/, '')}/ws`;
    }
    const proto = clean.startsWith('https://') ? 'wss://' : 'ws://';
    const host = clean.replace(/^https?:\/\//, '').replace(/\/$/, '');
    return `${proto}${host}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

interface OfflinePeer {
  id: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null; // reliable control channel
  stateDc: RTCDataChannel | null; // unreliable fast state channel
  joined?: boolean;
  lastState?: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    crouching: boolean;
    weaponId: WeaponId;
    inVehicle: boolean;
  };
}

function getP2pIceConfig(): RTCConfiguration {
  // On pure offline hotspot / Bluetooth PAN, external STUN servers only stall ICE gathering.
  const online = typeof navigator === 'undefined' ? true : navigator.onLine;
  return online
    ? { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] }
    : { iceServers: [] };
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private events: MultiplayerEvents;
  private lastStateSent = 0;
  public playerId: string | null = null;
  public room: RoomState | null = null;
  public connected = false;

  // Offline / Hotspot P2P mode state (zero internet or server required!)
  public isOfflineMode = false;
  private offlineRole: 'none' | 'host' | 'client' = 'none';
  private offlinePassword: string | null = null;
  private offlineChatSeq = 1;
  private offlineMemberSeq = 2;
  private offlinePeers = new Map<string, OfflinePeer>();
  private pendingHostInvites = new Map<string, { id: string; pc: RTCPeerConnection; dc: RTCDataChannel; stateDc: RTCDataChannel }>();
  private clientPc: RTCPeerConnection | null = null;
  private clientDc: RTCDataChannel | null = null;
  private clientStateDc: RTCDataChannel | null = null;
  private respawnTimers = new Map<string, number>();

  constructor(events: MultiplayerEvents) {
    this.events = events;
  }

  public setEvents(events: MultiplayerEvents): void {
    this.events = events;
  }

  private cloneRoom(): RoomState | null {
    if (!this.room) return null;
    return {
      ...this.room,
      members: this.room.members.map((m) => ({ ...m })),
      chat: this.room.chat.map((c) => ({ ...c })),
    };
  }

  private cleanupOffline(): void {
    for (const timer of this.respawnTimers.values()) {
      window.clearTimeout(timer);
    }
    this.respawnTimers.clear();
    for (const pending of this.pendingHostInvites.values()) {
      try {
        pending.stateDc.close();
        pending.dc.close();
        pending.pc.close();
      } catch {
        // ignore
      }
    }
    this.pendingHostInvites.clear();
    for (const peer of this.offlinePeers.values()) {
      try {
        peer.stateDc?.close();
        peer.dc?.close();
        peer.pc.close();
      } catch {
        // ignore
      }
    }
    this.offlinePeers.clear();
    if (this.clientStateDc || this.clientDc || this.clientPc) {
      try {
        this.clientStateDc?.close();
        this.clientDc?.close();
        this.clientPc?.close();
      } catch {
        // ignore
      }
      this.clientStateDc = null;
      this.clientDc = null;
      this.clientPc = null;
    }
    this.isOfflineMode = false;
    this.offlineRole = 'none';
    this.offlinePassword = null;
  }

  public connect(serverAddr?: string, silentOnFallback = false): Promise<boolean> {
    if (!serverAddr && this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve(true);
    }
    if (this.ws && serverAddr) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    return new Promise((resolve) => {
      let settled = false;
      const url = normalizeWsUrl(serverAddr);
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        if (!silentOnFallback) {
          this.events.onError?.('সার্ভারের সাথে সংযোগ করা যায়নি।');
        }
        resolve(false);
        return;
      }
      this.ws = ws;

      const timeoutMs = serverAddr ? 2600 : 1000;
      const timeout = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // ignore
        }
        if (this.ws === ws) this.ws = null;
        if (!silentOnFallback) {
          this.events.onError?.('সার্ভারের সাথে সংযোগ করা যায়নি। পুনরায় চেষ্টা করুন।');
        }
        resolve(false);
      }, timeoutMs);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        this.connected = true;
        this.isOfflineMode = false;
        this.offlineRole = 'none';
        this.events.onStatus?.(true);
        resolve(true);
      };
      ws.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (this.ws === ws) this.ws = null;
        if (!silentOnFallback) {
          this.events.onError?.('সার্ভারের সাথে সংযোগ করা যায়নি। পুনরায় চেষ্টা করুন।');
        }
        resolve(false);
      };
      ws.onclose = () => {
        this.connected = false;
        if (this.ws === ws) this.ws = null;
        this.events.onStatus?.(false);
      };
      ws.onmessage = (ev) => this.handleServerMessage(String(ev.data));
    });
  }

  private handleServerMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(msg.type || '');
    if (type === 'joined') {
      this.playerId = String(msg.playerId || '');
      this.room = msg.room as RoomState;
      this.events.onRoomUpdate?.(this.room, this.playerId);
    } else if (type === 'room_state') {
      this.room = msg.room as RoomState;
      this.events.onRoomUpdate?.(this.room, this.playerId);
    } else if (type === 'left' || type === 'kicked') {
      this.room = null;
      this.playerId = null;
      if (type === 'kicked') this.events.onError?.(String(msg.message || 'রুম থেকে সরানো হয়েছে।'));
      this.events.onRoomUpdate?.(null, null);
      this.events.onReturnedLobby?.();
    } else if (type === 'error') {
      this.events.onError?.(String(msg.message || 'ত্রুটি হয়েছে।'));
    } else if (type === 'match_started') {
      this.room = msg.room as RoomState;
      this.events.onRoomUpdate?.(this.room, this.playerId);
      this.events.onMatchStarted?.(this.room, msg.spawn as { x: number; z: number; yaw: number });
    } else if (type === 'returned_lobby') {
      this.events.onReturnedLobby?.();
    } else if (type === 'remote_state') {
      this.events.onRemoteState?.(msg.state as RemotePlayerUpdate);
    } else if (type === 'player_left') {
      this.events.onPlayerLeft?.(String(msg.id || ''));
    } else if (type === 'remote_fire') {
      this.events.onRemoteFire?.(msg as unknown as {
        id: string;
        x: number;
        y: number;
        z: number;
        dx: number;
        dy: number;
        dz: number;
        weaponId: WeaponId;
      });
    } else if (type === 'you_were_hit') {
      this.events.onYouWereHit?.(msg as unknown as { hp: number; fromId: string; fromName: string; isHeadshot: boolean });
    } else if (type === 'player_killed') {
      if (this.room) {
        this.room.teamBlueScore = Number(msg.teamBlueScore || 0);
        this.room.teamRedScore = Number(msg.teamRedScore || 0);
      }
      this.events.onPlayerKilled?.(msg as unknown as {
        killerId: string;
        killerName: string;
        killerTeam: TeamId;
        victimId: string;
        victimName: string;
        victimTeam: TeamId;
        weaponId: WeaponId;
        isHeadshot: boolean;
        teamBlueScore: number;
        teamRedScore: number;
      });
    } else if (type === 'player_respawned') {
      this.events.onPlayerRespawned?.(msg as unknown as { id: string; spawn: { x: number; z: number; yaw: number } });
    } else if (type === 'match_ended') {
      this.room = msg.room as RoomState;
      this.events.onRoomUpdate?.(this.room, this.playerId);
      this.events.onMatchEnded?.(msg.winnerTeam as TeamId, this.room);
    }
  }

  private httpBase(serverAddr?: string): string {
    const clean = (serverAddr ?? '').trim().replace(/\/$/, '');
    if (!clean) return '';
    if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
    if (clean.startsWith('wss://')) return `https://${clean.slice(6).replace(/\/ws$/, '')}`;
    if (clean.startsWith('ws://')) return `http://${clean.slice(5).replace(/\/ws$/, '')}`;
    return `http://${clean}`;
  }

  public async fetchRooms(serverAddr?: string): Promise<RoomSummary[]> {
    try {
      const res = await fetch(`${this.httpBase(serverAddr)}/api/rooms`);
      if (!res.ok) return [];
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return [];
      const data = (await res.json()) as { rooms?: RoomSummary[] };
      return data.rooms ?? [];
    } catch {
      return [];
    }
  }

  public async fetchLanUrls(serverAddr?: string): Promise<string[]> {
    try {
      const res = await fetch(`${this.httpBase(serverAddr)}/api/lan-info`);
      if (!res.ok) return [];
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('application/json')) return [];
      const data = (await res.json()) as { urls?: string[] };
      return data.urls ?? [];
    } catch {
      return [];
    }
  }

  public async createRoom(opts: {
    name: string;
    code?: string;
    password?: string;
    mapId: MapId;
    characterId: CharacterId;
    includeBots: boolean;
    targetKills: number;
    maxPlayers: number;
    serverAddr?: string;
  }): Promise<void> {
    const ok = await this.connect(opts.serverAddr, true);
    if (ok && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'create_room', ...opts }));
      return;
    }

    // No remote/Node server reachable (e.g. inside Android APK or pure offline) -> Seamless Offline Local Host Room!
    this.cleanupOffline();
    this.isOfflineMode = true;
    this.offlineRole = 'host';
    this.offlinePassword = opts.password?.trim() || null;
    this.playerId = 'host_1';
    const roomCode = (opts.code?.trim().toUpperCase() || generateOfflineCode()).slice(0, 8);
    const hostMember: MultiplayerMember = {
      id: this.playerId,
      name: opts.name.trim() || 'হোস্ট',
      team: 0,
      characterId: opts.characterId,
      ready: true,
      isHost: true,
      kills: 0,
      deaths: 0,
      hp: 100,
      alive: true,
    };
    this.room = {
      code: roomCode,
      hostId: this.playerId,
      mapId: opts.mapId,
      includeBots: opts.includeBots,
      targetKills: opts.targetKills,
      maxPlayers: opts.maxPlayers,
      hasPassword: Boolean(this.offlinePassword),
      status: 'lobby',
      members: [hostMember],
      teamBlueScore: 0,
      teamRedScore: 0,
      winnerTeam: null,
      chat: [],
    };
    this.events.onRoomUpdate?.(this.cloneRoom(), this.playerId);
  }

  public async joinRoom(opts: {
    name: string;
    code: string;
    password?: string;
    characterId: CharacterId;
    serverAddr?: string;
  }): Promise<void> {
    const ok = await this.connect(opts.serverAddr, true);
    if (ok && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'join_room', ...opts }));
      return;
    }
    this.events.onError?.(
      opts.serverAddr?.trim()
        ? 'দেওয়া হোস্ট সার্ভার IP-তে সংযোগ করা যায়নি। একই Wi-Fi/হটস্পটে আছেন কিনা দেখুন।'
        : 'অফলাইনে অন্য ফোনের রুমে যোগ দিতে হোস্টের কাছ থেকে "অফলাইন P2P ইনভাইট কোড (AW1:...)" নিয়ে নিচে পেস্ট করুন, অথবা হোস্ট সার্ভার IP দিন।',
    );
  }

  // ===== SERVERLESS OFFLINE HOTSPOT / BLUETOOTH PAN / P2P (WebRTC Dual DataChannel) =====
  public async createOfflineInvite(): Promise<string> {
    if (!this.isOfflineMode || this.offlineRole !== 'host' || !this.room) {
      throw new Error('অফলাইন হোস্ট রুম চালু নেই');
    }
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('এই ডিভাইসে সরাসরি P2P সাপোর্ট নেই');
    }
    // Keep up to 8 concurrent pending invites so inviting Friend #2 does not drop Friend #1
    if (this.pendingHostInvites.size >= 8) {
      const oldestKey = this.pendingHostInvites.keys().next().value;
      if (oldestKey) {
        const old = this.pendingHostInvites.get(oldestKey);
        try {
          old?.stateDc.close();
          old?.dc.close();
          old?.pc.close();
        } catch {
          // ignore
        }
        this.pendingHostInvites.delete(oldestKey);
      }
    }
    const id = `peer_${this.offlineMemberSeq++}`;
    const pc = new RTCPeerConnection(getP2pIceConfig());
    const dc = pc.createDataChannel('anomah_reliable', { ordered: true });
    const stateDc = pc.createDataChannel('anomah_state', { ordered: false, maxRetransmits: 0 });
    this.pendingHostInvites.set(id, { id, pc, dc, stateDc });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIceGathering(pc, typeof navigator !== 'undefined' && !navigator.onLine ? 650 : 1200);

    return encodeToken('AW1:', {
      id,
      sdp: pc.localDescription?.sdp ?? offer.sdp,
      code: this.room.code,
      mapId: this.room.mapId,
      hasPassword: this.room.hasPassword,
    });
  }

  public async acceptOfflineInvite(
    offerToken: string,
    opts: { name: string; characterId: CharacterId; password?: string },
  ): Promise<string> {
    if (typeof RTCPeerConnection === 'undefined') {
      throw new Error('এই ডিভাইসে সরাসরি P2P সাপোর্ট নেই');
    }
    let decoded: { id?: string; sdp: string; code?: string };
    try {
      decoded = decodeToken<{ id?: string; sdp: string; code?: string }>(offerToken, 'AW1:');
    } catch {
      throw new Error('সঠিক অফলাইন ইনভাইট কোড (AW1:...) দিন');
    }

    this.cleanupOffline();
    this.isOfflineMode = true;
    this.offlineRole = 'client';

    const pc = new RTCPeerConnection(getP2pIceConfig());
    this.clientPc = pc;

    const handleDisconnect = () => {
      if (this.offlineRole === 'client') {
        this.events.onError?.('হোস্টের সাথে অফলাইন কানেকশন বিচ্ছিন্ন হয়েছে।');
        this.leaveRoom();
      }
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        handleDisconnect();
      }
    };

    pc.ondatachannel = (ev) => {
      const ch = ev.channel;
      if (ch.label === 'anomah_state') {
        this.clientStateDc = ch;
        ch.onmessage = (msgEv) => {
          this.handleServerMessage(String(msgEv.data));
        };
        return;
      }
      // reliable control channel (also fallback for legacy single-channel peers)
      this.clientDc = ch;
      ch.onmessage = (msgEv) => {
        this.handleServerMessage(String(msgEv.data));
      };
      ch.onclose = handleDisconnect;
    };

    await pc.setRemoteDescription({ type: 'offer', sdp: decoded.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitForIceGathering(pc, typeof navigator !== 'undefined' && !navigator.onLine ? 650 : 1200);

    return encodeToken('AW2:', {
      id: decoded.id,
      sdp: pc.localDescription?.sdp ?? answer.sdp,
      name: opts.name.trim() || 'বন্ধু',
      characterId: opts.characterId,
      password: opts.password?.trim() || '',
    });
  }

  public async completeOfflineInvite(answerToken: string): Promise<void> {
    if (!this.isOfflineMode || this.offlineRole !== 'host' || !this.room) {
      throw new Error('অফলাইন হোস্ট রুম চালু নেই');
    }
    if (this.pendingHostInvites.size === 0) {
      throw new Error('প্রথমে বন্ধুর জন্য ইনভাইট কোড (AW1) তৈরি করুন');
    }
    let decoded: { id?: string; sdp: string; name?: string; characterId?: CharacterId; password?: string };
    try {
      decoded = decodeToken(answerToken, 'AW2:');
    } catch {
      throw new Error('সঠিক Reply কোড (AW2:...) পেস্ট করুন');
    }

    if (this.offlinePassword && decoded.password !== this.offlinePassword) {
      throw new Error('বন্ধুর দেওয়া রুম পাসওয়ার্ড সঠিক নয়');
    }

    const pending =
      (decoded.id && this.pendingHostInvites.get(decoded.id)) ||
      this.pendingHostInvites.values().next().value;
    if (!pending) {
      throw new Error('এই Reply কোডের সাথে মিলে এমন কোনো ইনভাইট পাওয়া যায়নি');
    }

    const { id, pc, dc, stateDc } = pending;
    this.pendingHostInvites.delete(id);
    const peer: OfflinePeer = { id, pc, dc, stateDc, joined: false };
    this.offlinePeers.set(id, peer);

    const dropPeer = () => {
      if (!this.offlinePeers.has(id)) return;
      this.offlinePeers.delete(id);
      try {
        stateDc.close();
        dc.close();
        pc.close();
      } catch {
        // ignore
      }
      if (this.room) {
        this.room.members = this.room.members.filter((m) => m.id !== id);
        this.events.onPlayerLeft?.(id);
        this.broadcastOffline({ type: 'player_left', id });
        this.syncOfflineRoom();
      }
    };

    const joinPeerMember = (name: string, characterId: CharacterId) => {
      if (!this.room || peer.joined) return;
      peer.joined = true;
      if (!this.room.members.some((m) => m.id === id)) {
        const blueCount = this.room.members.filter((m) => m.team === 0).length;
        const redCount = this.room.members.filter((m) => m.team === 1).length;
        const team: TeamId = blueCount <= redCount ? 0 : 1;
        this.room.members.push({
          id,
          name,
          team,
          characterId,
          ready: false,
          isHost: false,
          kills: 0,
          deaths: 0,
          hp: 100,
          alive: true,
        });
      }
      if (dc.readyState === 'open') {
        dc.send(JSON.stringify({ type: 'joined', playerId: id, room: this.cloneRoom() }));
      }
      this.syncOfflineRoom();
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
        dropPeer();
      }
    };

    dc.onopen = () => {
      joinPeerMember(decoded.name || 'বন্ধু', decoded.characterId || 'desert_fox');
    };
    dc.onmessage = (ev) => {
      this.handleOfflineHostMessage(id, String(ev.data));
    };
    stateDc.onmessage = (ev) => {
      this.handleOfflineHostMessage(id, String(ev.data));
    };
    dc.onclose = dropPeer;

    await pc.setRemoteDescription({ type: 'answer', sdp: decoded.sdp });
  }

  private broadcastOffline(payload: Record<string, unknown>, excludePeerId?: string, unreliable = false): void {
    const raw = JSON.stringify(payload);
    for (const [pid, peer] of this.offlinePeers.entries()) {
      if (pid === excludePeerId) continue;
      const ch = unreliable && peer.stateDc?.readyState === 'open' ? peer.stateDc : peer.dc;
      if (ch && ch.readyState === 'open') {
        try {
          ch.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  private syncOfflineRoom(): void {
    const snap = this.cloneRoom();
    if (!snap) return;
    this.events.onRoomUpdate?.(snap, this.playerId);
    this.broadcastOffline({ type: 'room_state', room: snap });
  }

  private handleOfflineHostMessage(senderId: string, raw: string): void {
    if (!this.room) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(msg.type || '');
    const member = this.room.members.find((m) => m.id === senderId);
    if (!member) return;

    if (type === 'p2p_hello') {
      member.name = String(msg.name || member.name).slice(0, 22);
      member.characterId = (msg.characterId as CharacterId) || member.characterId;
      this.syncOfflineRoom();
    } else if (type === 'switch_team') {
      if (this.room.status !== 'lobby') return;
      member.team = Number(msg.team) === 1 ? 1 : 0;
      this.syncOfflineRoom();
    } else if (type === 'toggle_ready') {
      if (this.room.status !== 'lobby') return;
      member.ready = !member.ready;
      this.syncOfflineRoom();
    } else if (type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 120);
      if (!text) return;
      this.room.chat.push({
        id: this.offlineChatSeq++,
        sender: member.name,
        team: member.team,
        text,
        ts: Date.now(),
      });
      if (this.room.chat.length > 24) this.room.chat.shift();
      this.syncOfflineRoom();
    } else if (type === 'player_state') {
      const stateUpdate: RemotePlayerUpdate = {
        id: senderId,
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 0,
        yaw: Number(msg.yaw) || 0,
        crouching: Boolean(msg.crouching),
        weaponId: (msg.weaponId as WeaponId) || 'ak47',
        inVehicle: Boolean(msg.inVehicle),
        hp: member.hp,
        alive: member.alive,
        team: member.team,
        name: member.name,
        characterId: member.characterId,
      };
      this.events.onRemoteState?.(stateUpdate);
      this.broadcastOffline({ type: 'remote_state', state: stateUpdate }, senderId, true);
    } else if (type === 'player_fire') {
      const firePayload = {
        type: 'remote_fire',
        id: senderId,
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 0,
        dx: Number(msg.dx) || 0,
        dy: Number(msg.dy) || 0,
        dz: Number(msg.dz) || 0,
        weaponId: (msg.weaponId as WeaponId) || 'ak47',
      };
      this.events.onRemoteFire?.(firePayload);
      this.broadcastOffline(firePayload, senderId);
    } else if (type === 'player_hit') {
      this.applyOfflineHit(
        senderId,
        String(msg.targetId || ''),
        (msg.weaponId as WeaponId) || 'ak47',
        Boolean(msg.isHeadshot),
      );
    }
  }

  private applyOfflineHit(attackerId: string, targetId: string, weaponId: WeaponId, isHeadshot: boolean): void {
    if (!this.room || this.room.status !== 'playing') return;
    const attacker = this.room.members.find((m) => m.id === attackerId);
    const target = this.room.members.find((m) => m.id === targetId);
    if (!attacker || !target || !target.alive || attacker.team === target.team) return;

    const baseDmg = WEAPON_DAMAGE[weaponId] ?? 25;
    const dmg = Math.round(baseDmg * (isHeadshot ? 1.85 : 1.0));
    target.hp = Math.max(0, target.hp - dmg);

    if (target.id === this.playerId) {
      this.events.onYouWereHit?.({ hp: target.hp, fromId: attacker.id, fromName: attacker.name, isHeadshot });
    } else {
      const targetPeer = this.offlinePeers.get(target.id);
      if (targetPeer?.dc && targetPeer.dc.readyState === 'open') {
        targetPeer.dc.send(
          JSON.stringify({ type: 'you_were_hit', hp: target.hp, fromId: attacker.id, fromName: attacker.name, isHeadshot }),
        );
      }
    }

    if (target.hp <= 0) {
      target.alive = false;
      target.deaths += 1;
      attacker.kills += 1;
      if (attacker.team === 0) this.room.teamBlueScore += 1;
      else this.room.teamRedScore += 1;

      const killData = {
        type: 'player_killed',
        killerId: attacker.id,
        killerName: attacker.name,
        killerTeam: attacker.team,
        victimId: target.id,
        victimName: target.name,
        victimTeam: target.team,
        weaponId,
        isHeadshot,
        teamBlueScore: this.room.teamBlueScore,
        teamRedScore: this.room.teamRedScore,
      };
      this.events.onPlayerKilled?.(killData);
      this.broadcastOffline(killData);

      if (this.room.teamBlueScore >= this.room.targetKills || this.room.teamRedScore >= this.room.targetKills) {
        const winnerTeam: TeamId = this.room.teamBlueScore >= this.room.teamRedScore ? 0 : 1;
        this.room.status = 'ended';
        this.room.winnerTeam = winnerTeam;
        const snap = this.cloneRoom()!;
        this.events.onRoomUpdate?.(snap, this.playerId);
        this.events.onMatchEnded?.(winnerTeam, snap);
        this.broadcastOffline({ type: 'match_ended', winnerTeam, room: snap });
        return;
      }

      const tId = window.setTimeout(() => {
        if (!this.room || this.room.status !== 'playing') return;
        target.alive = true;
        target.hp = 100;
        const slot = Math.floor(Math.random() * 6);
        const spawn = getOfflineTeamSpawn(this.room.mapId, target.team, slot);
        const respPayload = { type: 'player_respawned', id: target.id, spawn };
        this.events.onPlayerRespawned?.({ id: target.id, spawn });
        this.broadcastOffline(respPayload);
      }, 3500);
      this.respawnTimers.set(target.id, tId);
    }
  }

  private sendWs(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public leaveRoom(): void {
    if (this.isOfflineMode) {
      this.cleanupOffline();
      this.room = null;
      this.playerId = null;
      this.events.onRoomUpdate?.(null, null);
      this.events.onReturnedLobby?.();
      return;
    }
    this.sendWs({ type: 'leave_room' });
    this.room = null;
    this.playerId = null;
    this.events.onRoomUpdate?.(null, null);
  }

  public switchTeam(team: TeamId): void {
    if (this.isOfflineMode && this.room) {
      if (this.offlineRole === 'host') {
        const me = this.room.members.find((m) => m.id === this.playerId);
        if (me && this.room.status === 'lobby') {
          me.team = team;
          this.syncOfflineRoom();
        }
      } else if (this.clientDc?.readyState === 'open') {
        this.clientDc.send(JSON.stringify({ type: 'switch_team', team }));
      }
      return;
    }
    this.sendWs({ type: 'switch_team', team });
  }

  public toggleReady(): void {
    if (this.isOfflineMode && this.room) {
      if (this.offlineRole === 'host') {
        const me = this.room.members.find((m) => m.id === this.playerId);
        if (me && this.room.status === 'lobby') {
          me.ready = !me.ready;
          this.syncOfflineRoom();
        }
      } else if (this.clientDc?.readyState === 'open') {
        this.clientDc.send(JSON.stringify({ type: 'toggle_ready' }));
      }
      return;
    }
    this.sendWs({ type: 'toggle_ready' });
  }

  public updateConfig(partial: { mapId?: MapId; includeBots?: boolean; targetKills?: number }): void {
    if (this.isOfflineMode && this.offlineRole === 'host' && this.room && this.room.status === 'lobby') {
      if (partial.mapId) this.room.mapId = partial.mapId;
      if (typeof partial.includeBots === 'boolean') this.room.includeBots = partial.includeBots;
      if (typeof partial.targetKills === 'number') this.room.targetKills = partial.targetKills;
      this.syncOfflineRoom();
      return;
    }
    this.sendWs({ type: 'update_config', ...partial });
  }

  public kickPlayer(targetId: string): void {
    if (this.isOfflineMode && this.offlineRole === 'host' && this.room) {
      if (targetId === this.playerId) return;
      const peer = this.offlinePeers.get(targetId);
      if (peer) {
        try {
          peer.dc?.send(JSON.stringify({ type: 'kicked', message: 'হোস্ট আপনাকে রুম থেকে সরিয়ে দিয়েছেন।' }));
          peer.stateDc?.close();
          peer.dc?.close();
          peer.pc.close();
        } catch {
          // ignore
        }
        this.offlinePeers.delete(targetId);
      }
      this.room.members = this.room.members.filter((m) => m.id !== targetId);
      this.events.onPlayerLeft?.(targetId);
      this.syncOfflineRoom();
      return;
    }
    this.sendWs({ type: 'kick_player', targetId });
  }

  public sendChat(text: string): void {
    if (this.isOfflineMode && this.room) {
      const me = this.room.members.find((m) => m.id === this.playerId);
      if (!me) return;
      if (this.offlineRole === 'host') {
        this.room.chat.push({
          id: this.offlineChatSeq++,
          sender: me.name,
          team: me.team,
          text: text.trim().slice(0, 120),
          ts: Date.now(),
        });
        if (this.room.chat.length > 24) this.room.chat.shift();
        this.syncOfflineRoom();
      } else if (this.clientDc?.readyState === 'open') {
        this.clientDc.send(JSON.stringify({ type: 'chat', text }));
      }
      return;
    }
    this.sendWs({ type: 'chat', text });
  }

  public startMatch(): void {
    if (this.isOfflineMode && this.offlineRole === 'host' && this.room) {
      this.room.status = 'playing';
      this.room.teamBlueScore = 0;
      this.room.teamRedScore = 0;
      this.room.winnerTeam = null;
      this.room.members.forEach((m) => {
        m.kills = 0;
        m.deaths = 0;
        m.hp = 100;
        m.alive = true;
      });
      const snap = this.cloneRoom()!;
      let hostSpawn = getOfflineTeamSpawn(this.room.mapId, 0, 0);
      this.room.members.forEach((m, idx) => {
        const spawn = getOfflineTeamSpawn(this.room!.mapId, m.team, idx);
        if (m.id === this.playerId) {
          hostSpawn = spawn;
        } else {
          const peer = this.offlinePeers.get(m.id);
          if (peer?.dc && peer.dc.readyState === 'open') {
            peer.dc.send(JSON.stringify({ type: 'match_started', room: snap, spawn }));
          }
        }
      });
      this.events.onRoomUpdate?.(snap, this.playerId);
      this.events.onMatchStarted?.(snap, hostSpawn);
      return;
    }
    this.sendWs({ type: 'start_match' });
  }

  public returnLobby(): void {
    if (this.isOfflineMode && this.offlineRole === 'host' && this.room) {
      this.room.status = 'lobby';
      this.room.winnerTeam = null;
      this.room.members.forEach((m) => {
        m.hp = 100;
        m.alive = true;
      });
      const snap = this.cloneRoom()!;
      this.events.onRoomUpdate?.(snap, this.playerId);
      this.events.onReturnedLobby?.();
      this.broadcastOffline({ type: 'room_state', room: snap });
      this.broadcastOffline({ type: 'returned_lobby' });
      return;
    }
    this.sendWs({ type: 'return_lobby' });
  }

  public sendState(state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    crouching: boolean;
    weaponId: WeaponId;
    inVehicle: boolean;
  }): void {
    if (!this.room) return;
    const now = performance.now();
    if (now - this.lastStateSent < 50) return; // 20Hz throttle
    this.lastStateSent = now;

    if (this.isOfflineMode) {
      const me = this.room.members.find((m) => m.id === this.playerId);
      if (!me) return;
      if (this.offlineRole === 'host') {
        const remoteState: RemotePlayerUpdate = {
          id: me.id,
          ...state,
          hp: me.hp,
          alive: me.alive,
          team: me.team,
          name: me.name,
          characterId: me.characterId,
        };
        this.broadcastOffline({ type: 'remote_state', state: remoteState }, undefined, true);
      } else {
        const ch = this.clientStateDc?.readyState === 'open' ? this.clientStateDc : this.clientDc;
        if (ch?.readyState === 'open') {
          ch.send(JSON.stringify({ type: 'player_state', ...state }));
        }
      }
      return;
    }

    this.sendWs({ type: 'player_state', ...state });
  }

  public sendFire(data: {
    x: number;
    y: number;
    z: number;
    dx: number;
    dy: number;
    dz: number;
    weaponId: WeaponId;
  }): void {
    if (!this.room) return;
    if (this.isOfflineMode) {
      if (this.offlineRole === 'host' && this.playerId) {
        this.broadcastOffline({ type: 'remote_fire', id: this.playerId, ...data });
      } else if (this.clientDc?.readyState === 'open') {
        this.clientDc.send(JSON.stringify({ type: 'player_fire', ...data }));
      }
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'player_fire', ...data }));
  }

  public sendHit(targetId: string, weaponId: WeaponId, isHeadshot: boolean): void {
    if (!this.room) return;
    if (this.isOfflineMode) {
      if (this.offlineRole === 'host' && this.playerId) {
        this.applyOfflineHit(this.playerId, targetId, weaponId, isHeadshot);
      } else if (this.clientDc?.readyState === 'open') {
        this.clientDc.send(JSON.stringify({ type: 'player_hit', targetId, weaponId, isHeadshot }));
      }
      return;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'player_hit', targetId, weaponId, isHeadshot }));
  }

  public dispose(): void {
    this.cleanupOffline();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
