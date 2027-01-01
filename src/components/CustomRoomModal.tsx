import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Crown,
  Lock,
  LogOut,
  Play,
  RefreshCw,
  Send,
  Shield,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { MAP_ORDER, MAPS } from '../game/constants';
import { MultiplayerClient } from '../game/multiplayer';
import { CharacterId, MapId, RoomState, RoomSummary, TeamId } from '../game/types';

interface CustomRoomModalProps {
  open: boolean;
  onClose: () => void;
  mp: MultiplayerClient;
  room: RoomState | null;
  playerId: string | null;
  characterId: CharacterId;
  defaultMapId: MapId;
  initialJoinCode?: string;
  errorMsg: string | null;
  onClearError: () => void;
}

export function CustomRoomModal({
  open,
  onClose,
  mp,
  room,
  playerId,
  characterId,
  defaultMapId,
  initialJoinCode = '',
  errorMsg,
  onClearError,
}: CustomRoomModalProps) {
  const [tab, setTab] = useState<'create' | 'join'>(initialJoinCode ? 'join' : 'create');
  const [playerName, setPlayerName] = useState(() => {
    try {
      return localStorage.getItem('anomah_war_player_name') || '';
    } catch {
      return '';
    }
  });
  const [createCode, setCreateCode] = useState('');
  const [createPass, setCreatePass] = useState('');
  const [createMap, setCreateMap] = useState<MapId>(defaultMapId);
  const [createTarget, setCreateTarget] = useState(15);
  const [createBots, setCreateBots] = useState(false);

  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [joinPass, setJoinPass] = useState('');
  const [serverAddr, setServerAddr] = useState('');
  const [p2pInviteToken, setP2pInviteToken] = useState('');
  const [p2pAnswerInput, setP2pAnswerInput] = useState('');
  const [p2pOfferInput, setP2pOfferInput] = useState('');
  const [p2pAnswerOut, setP2pAnswerOut] = useState('');
  const [p2pStatus, setP2pStatus] = useState<string | null>(null);
  const [roomsList, setRoomsList] = useState<RoomSummary[]>([]);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [copiedP2p, setCopiedP2p] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCode(initialJoinCode);
      setTab('join');
    }
  }, [initialJoinCode]);

  const refreshLists = async () => {
    const addr = serverAddr.trim() || undefined;
    const [rList, urls] = await Promise.all([mp.fetchRooms(addr), mp.fetchLanUrls(addr)]);
    setRoomsList(rList);
    setLanUrls(urls);
  };

  useEffect(() => {
    if (!open) return;
    refreshLists();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, room?.code]);

  useEffect(() => {
    if (!room) {
      setQrDataUrl('');
      return;
    }
    const base = window.location.origin;
    const shareUrl = `${base}/?room=${room.code}`;
    QRCode.toDataURL(shareUrl, { width: 120, margin: 1 })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [room]);

  if (!open) return null;

  const saveName = (val: string) => {
    setPlayerName(val);
    try {
      localStorage.setItem('anomah_war_player_name', val);
    } catch {
      // ignore
    }
  };

  const handleCreate = async () => {
    onClearError();
    setP2pStatus(null);
    setP2pInviteToken('');
    setP2pAnswerInput('');
    setBusy(true);
    try {
      await mp.createRoom({
        name: playerName.trim() || 'হোস্ট',
        code: createCode.trim() || undefined,
        password: createPass.trim() || undefined,
        mapId: createMap,
        characterId,
        includeBots: createBots,
        targetKills: createTarget,
        maxPlayers: 12,
        serverAddr: serverAddr.trim() || undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (codeOverride?: string) => {
    const targetCode = (codeOverride ?? joinCode).trim().toUpperCase();
    if (!targetCode) return;
    onClearError();
    setBusy(true);
    try {
      await mp.joinRoom({
        name: playerName.trim() || 'সৈনিক',
        code: targetCode,
        password: joinPass.trim() || undefined,
        characterId,
        serverAddr: serverAddr.trim() || undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateP2pInvite = async () => {
    onClearError();
    setP2pStatus(null);
    setBusy(true);
    try {
      const token = await mp.createOfflineInvite();
      setP2pInviteToken(token);
      setP2pStatus('ইনভাইট কোড তৈরি হয়েছে! এটি কপি করে বন্ধুর ফোনে দিন।');
    } catch (err) {
      setP2pStatus(err instanceof Error ? err.message : 'ইনভাইট কোড তৈরি করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptP2pOffer = async () => {
    if (!p2pOfferInput.trim()) return;
    onClearError();
    setP2pStatus(null);
    setBusy(true);
    try {
      const reply = await mp.acceptOfflineInvite(p2pOfferInput.trim(), {
        name: playerName.trim() || 'বন্ধু',
        characterId,
        password: joinPass.trim() || undefined,
      });
      setP2pAnswerOut(reply);
      setP2pStatus('Reply কোড (AW2) তৈরি হয়েছে! এটি কপি করে হোস্টের ফোনে দিলে রুম চালু হয়ে যাবে।');
    } catch (err) {
      setP2pStatus(err instanceof Error ? err.message : 'অফলাইন কোডটি সঠিক নয়।');
    } finally {
      setBusy(false);
    }
  };

  const handleConnectP2pAnswer = async () => {
    if (!p2pAnswerInput.trim()) return;
    onClearError();
    setP2pStatus(null);
    setBusy(true);
    try {
      await mp.completeOfflineInvite(p2pAnswerInput.trim());
      setP2pInviteToken('');
      setP2pAnswerInput('');
      setP2pStatus('বন্ধু অফলাইনে সফলভাবে রুমে যুক্ত হয়েছেন!');
    } catch (err) {
      setP2pStatus(err instanceof Error ? err.message : 'Reply কোডটি যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const copyText = async (text: string, isP2p = false) => {
    try {
      await navigator.clipboard.writeText(text);
      if (isP2p) {
        setCopiedP2p(true);
        setTimeout(() => setCopiedP2p(false), 1800);
      } else {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // ignore
    }
  };

  const handleCopyLink = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.code}`;
    await copyText(url, false);
  };

  const isHost = Boolean(room && playerId && room.hostId === playerId);
  const myMember = room?.members.find((m) => m.id === playerId) ?? null;
  const blueTeam = room?.members.filter((m) => m.team === 0) ?? [];
  const redTeam = room?.members.filter((m) => m.team === 1) ?? [];

  const renderTeamColumn = (team: TeamId, label: string, colorClass: string, members: typeof blueTeam) => {
    const isBlue = team === 0;
    const onThisTeam = myMember?.team === team;
    return (
      <div className={`flex-1 rounded border p-2 flex flex-col gap-1.5 ${isBlue ? 'bg-[#1a2b3d]/70 border-[#4b8bbe]/50' : 'bg-[#3b1d1b]/70 border-[#dc4c3e]/50'}`}>
        <div className="flex items-center justify-between gap-2">
          <div className={`text-xs font-bold ${colorClass}`}>
            {label} ({members.length})
          </div>
          {!onThisTeam && room?.status === 'lobby' && (
            <button
              type="button"
              onClick={() => mp.switchTeam(team)}
              className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                isBlue ? 'bg-[#4b8bbe] text-white' : 'bg-[#dc4c3e] text-white'
              }`}
            >
              যোগ দিন
            </button>
          )}
        </div>
        <div className="space-y-1 min-h-[58px]">
          {members.length === 0 ? (
            <div className="text-[10px] text-white/45 py-2 text-center">এই দলে এখনো কেউ নেই</div>
          ) : (
            members.map((m) => (
              <div
                key={m.id}
                className="flex items-center justify-between gap-1 px-2 py-1 rounded bg-black/35 border border-white/10 text-[11px]"
              >
                <div className="flex items-center gap-1 min-w-0">
                  {m.isHost && <Crown className="w-3 h-3 text-[#f0b429] shrink-0" />}
                  <span className="truncate text-[#edf0ec] font-medium">
                    {m.name} {m.id === playerId ? '(আপনি)' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {m.ready && <span className="text-[9px] text-[#5ce08d]">রেডি</span>}
                  {isHost && m.id !== playerId && (
                    <button
                      type="button"
                      onClick={() => mp.kickPlayer(m.id)}
                      className="text-[9px] text-[#ff8a80] hover:underline cursor-pointer"
                    >
                      সরান
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center p-2 md:p-4 bg-[#0d1210]/86">
      <div className="w-full max-w-3xl max-h-[94%] flex flex-col bg-[#141a17] border border-white/15 rounded-md overflow-hidden text-[#edf0ec]">
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-[#111613] shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#d98a2b]" />
            <span className="font-display text-sm font-bold">
              কাস্টম রুম · ২ দল (রিয়েল মানুষ PvP)
            </span>
            {room && mp.isOfflineMode && (
              <span className="px-1.5 py-0.5 rounded bg-[#2a6b43]/60 border border-[#5ce08d]/40 text-[#9df0ba] text-[10px] font-semibold">
                অফলাইন / হটস্পট হোস্ট
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#a3aca6] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {errorMsg && (
            <div className="px-2.5 py-1.5 rounded bg-[#5c1e1b] border border-[#dc4c3e]/60 text-[#ffd5d0] text-[11px] flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button type="button" onClick={onClearError} className="text-white/80 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {room ? (
            // ===== INSIDE LIVE ROOM LOBBY =====
            <div className="space-y-2.5">
              {/* Top Room Info Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded bg-black/35 border border-white/10">
                <div className="flex items-center gap-2.5">
                  <div>
                    <div className="text-[10px] text-[#a3aca6]">রুম কোড</div>
                    <div className="font-display text-base font-bold text-[#d98a2b] tracking-widest">
                      {room.code}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 border border-white/15 text-[10px] flex items-center gap-1 cursor-pointer"
                  >
                    {copied ? <Check className="w-3 h-3 text-[#5ce08d]" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? 'কপি হয়েছে' : 'লিঙ্ক কপি'}</span>
                  </button>
                  {room.hasPassword && (
                    <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#d98a2b]/20 text-[#f0c06d] text-[10px]">
                      <Lock className="w-3 h-3" /> পাসওয়ার্ড
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => mp.toggleReady()}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      myMember?.ready ? 'bg-[#2a6b43] text-white' : 'bg-white/10 text-[#d0d6d2]'
                    }`}
                  >
                    {myMember?.ready ? 'রেডি আছেন ✓' : 'রেডি হন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => mp.leaveRoom()}
                    className="px-2.5 py-1 rounded bg-[#5c1e1b] hover:bg-[#732622] text-white text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" /> বের হন
                  </button>
                </div>
              </div>

              {/* Host Settings Bar */}
              <div className="flex flex-wrap items-center gap-2 p-2 rounded bg-white/5 border border-white/10 text-[11px]">
                <Shield className="w-3.5 h-3.5 text-[#4b8bbe]" />
                <span>ম্যাপ:</span>
                {isHost ? (
                  <select
                    value={room.mapId}
                    onChange={(e) => mp.updateConfig({ mapId: e.target.value as MapId })}
                    className="bg-[#1b221e] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
                  >
                    {MAP_ORDER.map((mid) => (
                      <option key={mid} value={mid}>
                        {MAPS[mid].name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong className="text-[#d98a2b]">{MAPS[room.mapId].name}</strong>
                )}

                <span className="ml-1">টার্গেট কিল:</span>
                {isHost ? (
                  <select
                    value={room.targetKills}
                    onChange={(e) => mp.updateConfig({ targetKills: Number(e.target.value) })}
                    className="bg-[#1b221e] border border-white/15 rounded px-1.5 py-0.5 text-[11px]"
                  >
                    {[10, 15, 20, 30, 50].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                ) : (
                  <strong>{room.targetKills}</strong>
                )}

                <label className="flex items-center gap-1 ml-1 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isHost}
                    checked={!room.includeBots}
                    onChange={(e) => mp.updateConfig({ includeBots: !e.target.checked })}
                  />
                  <span>০ বট (শুধু মানুষ)</span>
                </label>

                {isHost && (
                  <button
                    type="button"
                    onClick={() => mp.startMatch()}
                    className="ml-auto px-3 py-1 rounded bg-[#d98a2b] hover:bg-[#e59a3e] text-[#111613] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" /> ম্যাচ শুরু করুন
                  </button>
                )}
              </div>

              {/* Two Teams + QR Share side-by-side */}
              <div className="flex flex-col sm:flex-row gap-2">
                {renderTeamColumn(0, 'টিম নীল', 'text-[#6fb3ff]', blueTeam)}
                {renderTeamColumn(1, 'টিম লাল', 'text-[#ff8075]', redTeam)}
                {qrDataUrl && (
                  <div className="sm:w-[130px] shrink-0 rounded bg-white/5 border border-white/10 p-1.5 flex flex-col items-center justify-center text-center">
                    <img src={qrDataUrl} alt="Room QR" className="w-24 h-24 rounded bg-white p-0.5" />
                    <div className="text-[9px] text-[#a3aca6] mt-1">বন্ধুরা স্ক্যান করে যোগ দিন</div>
                  </div>
                )}
              </div>

              {/* Quick Squad Chat */}
              <div className="rounded border border-white/10 bg-black/30 p-2 space-y-1.5">
                <div className="max-h-16 overflow-y-auto space-y-0.5 text-[10px]">
                  {room.chat.length === 0 ? (
                    <div className="text-white/40">রুম চ্যাট ফাঁকা — বন্ধুদের মেসেজ লিখুন...</div>
                  ) : (
                    room.chat.map((c) => (
                      <div key={c.id}>
                        <span className={c.team === 0 ? 'text-[#6fb3ff] font-semibold' : 'text-[#ff8075] font-semibold'}>
                          {c.sender}:
                        </span>{' '}
                        <span className="text-[#e0e5e2]">{c.text}</span>
                      </div>
                    ))
                  )}
                </div>
                <form
                  className="flex gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!chatInput.trim()) return;
                    mp.sendChat(chatInput.trim());
                    setChatInput('');
                  }}
                >
                  <input
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="মেসেজ লিখুন..."
                    maxLength={120}
                    className="flex-1 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-[11px] outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded bg-[#4b8bbe] hover:bg-[#5c9bd0] text-white cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>

              {/* Offline Hotspot / Wi-Fi Peer-to-Peer Invite Panel (works inside APK without internet!) */}
              {mp.isOfflineMode && isHost && (
                <div className="rounded border border-[#5ce08d]/30 bg-[#12261c]/80 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-[#8ef0b2]">
                      হটস্পট / অফলাইন বন্ধু যুক্ত করুন (ইন্টারনেট ছাড়াই P2P)
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGenerateP2pInvite}
                      className="px-2.5 py-1 rounded bg-[#2a6b43] hover:bg-[#358554] text-white text-[10px] font-semibold cursor-pointer disabled:opacity-60"
                    >
                      ১. ইনভাইট কোড (AW1) তৈরি করুন
                    </button>
                  </div>

                  {p2pStatus && (
                    <div className="text-[10px] text-[#ffd58a]">{p2pStatus}</div>
                  )}

                  {p2pInviteToken && (
                    <div className="space-y-1.5">
                      <div className="flex gap-1.5">
                        <input
                          readOnly
                          value={p2pInviteToken}
                          className="flex-1 bg-black/45 border border-white/15 rounded px-2 py-1 text-[10px] text-[#a8f0c0] font-mono outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => copyText(p2pInviteToken, true)}
                          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          {copiedP2p ? <Check className="w-3 h-3 text-[#5ce08d]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedP2p ? 'কপি' : 'কপি AW1'}</span>
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          value={p2pAnswerInput}
                          onChange={(e) => setP2pAnswerInput(e.target.value)}
                          placeholder="২. বন্ধুর পাঠানো Reply কোড (AW2:...) এখানে পেস্ট করুন..."
                          className="flex-1 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-[10px] outline-none"
                        />
                        <button
                          type="button"
                          disabled={busy || !p2pAnswerInput.trim()}
                          onClick={handleConnectP2pAnswer}
                          className="px-2.5 py-1 rounded bg-[#d98a2b] hover:bg-[#e59a3e] text-[#111613] font-bold text-[10px] cursor-pointer disabled:opacity-50 shrink-0"
                        >
                          কানেক্ট করুন
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            // ===== CREATE / JOIN TABS =====
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <input
                  value={playerName}
                  onChange={(e) => saveName(e.target.value)}
                  placeholder="আপনার নাম লিখুন (যেমন: Mahi)"
                  maxLength={22}
                  className="flex-1 bg-[#1b221e] border border-white/15 rounded px-2.5 py-1.5 text-xs outline-none"
                />
                <div className="grid grid-cols-2 p-0.5 rounded bg-black/40 border border-white/10">
                  <button
                    type="button"
                    onClick={() => setTab('create')}
                    className={`px-3 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      tab === 'create' ? 'bg-[#d98a2b] text-[#111613]' : 'text-[#b7c0ba]'
                    }`}
                  >
                    রুম তৈরি
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('join')}
                    className={`px-3 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      tab === 'join' ? 'bg-[#4b8bbe] text-white' : 'text-[#b7c0ba]'
                    }`}
                  >
                    রুমে যোগ দিন
                  </button>
                </div>
              </div>

              {tab === 'create' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded bg-white/5 border border-white/10">
                  <div>
                    <label className="text-[10px] text-[#a3aca6]">রুম কোড (ফাঁকা রাখলে অটো তৈরি হবে)</label>
                    <input
                      value={createCode}
                      onChange={(e) => setCreateCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                      placeholder="যেমন: BD2026"
                      className="w-full mt-0.5 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#a3aca6]">রুম পাসওয়ার্ড (ঐচ্ছিক)</label>
                    <input
                      type="password"
                      value={createPass}
                      onChange={(e) => setCreatePass(e.target.value)}
                      placeholder="বন্ধুদের জন্য পাসওয়ার্ড"
                      className="w-full mt-0.5 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#a3aca6]">ম্যাপ নির্বাচন</label>
                    <select
                      value={createMap}
                      onChange={(e) => setCreateMap(e.target.value as MapId)}
                      className="w-full mt-0.5 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-xs"
                    >
                      {MAP_ORDER.map((mid) => (
                        <option key={mid} value={mid}>
                          {MAPS[mid].name} ({MAPS[mid].sizeLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] text-[#a3aca6]">টার্গেট কিল</label>
                      <select
                        value={createTarget}
                        onChange={(e) => setCreateTarget(Number(e.target.value))}
                        className="w-full mt-0.5 bg-[#1b221e] border border-white/15 rounded px-2 py-1 text-xs"
                      >
                        {[10, 15, 20, 30, 50].map((n) => (
                          <option key={n} value={n}>
                            {n} কিল
                          </option>
                        ))}
                      </select>
                    </div>
                    <label className="flex items-center gap-1 pb-1.5 text-[11px] cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={!createBots}
                        onChange={(e) => setCreateBots(!e.target.checked)}
                      />
                      <span>০ বট</span>
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreate}
                    className="sm:col-span-2 py-2 rounded bg-[#d98a2b] hover:bg-[#e59a3e] text-[#111613] font-bold text-xs cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'তৈরি হচ্ছে...' : 'রুম তৈরি করুন ও ২-দলের লবি খুলুন'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded bg-white/5 border border-white/10">
                    <input
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                      placeholder="রুম কোড (যেমন: AB12C)"
                      className="bg-[#1b221e] border border-white/15 rounded px-2 py-1.5 text-xs outline-none"
                    />
                    <input
                      type="password"
                      value={joinPass}
                      onChange={(e) => setJoinPass(e.target.value)}
                      placeholder="পাসওয়ার্ড (যদি থাকে)"
                      className="bg-[#1b221e] border border-white/15 rounded px-2 py-1.5 text-xs outline-none"
                    />
                    <input
                      value={serverAddr}
                      onChange={(e) => setServerAddr(e.target.value)}
                      placeholder="ঐচ্ছিক: হটস্পট সার্ভার IP (যেমন: 192.168.43.1:3000)"
                      className="bg-[#1b221e] border border-white/15 rounded px-2 py-1.5 text-[11px] outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy || !joinCode.trim()}
                      onClick={() => handleJoin()}
                      className="py-1.5 rounded bg-[#4b8bbe] hover:bg-[#5c9bd0] text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {busy ? 'যোগ দিচ্ছে...' : 'রুমে প্রবেশ করুন'}
                    </button>
                  </div>

                  {/* Offline / Hotspot P2P Join Box (works inside APK with ZERO server!) */}
                  <div className="rounded border border-[#5ce08d]/30 bg-[#12261c]/80 p-2.5 space-y-2">
                    <div className="text-[11px] font-bold text-[#8ef0b2]">
                      অফলাইন / হটস্পট P2P কোড দিয়ে যোগ দিন (সার্ভার ছাড়াই)
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        value={p2pOfferInput}
                        onChange={(e) => setP2pOfferInput(e.target.value)}
                        placeholder="হোস্টের দেওয়া AW1:... কোড এখানে পেস্ট করুন"
                        className="flex-1 bg-[#1b221e] border border-white/15 rounded px-2 py-1.5 text-[10px] outline-none"
                      />
                      <button
                        type="button"
                        disabled={busy || !p2pOfferInput.trim()}
                        onClick={handleAcceptP2pOffer}
                        className="px-2.5 py-1.5 rounded bg-[#2a6b43] hover:bg-[#358554] text-white font-bold text-[10px] cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        Reply তৈরি করুন
                      </button>
                    </div>
                    {p2pStatus && (
                      <div className="text-[10px] text-[#ffd58a]">{p2pStatus}</div>
                    )}
                    {p2pAnswerOut && (
                      <div className="flex gap-1.5">
                        <input
                          readOnly
                          value={p2pAnswerOut}
                          className="flex-1 bg-black/45 border border-white/15 rounded px-2 py-1 text-[10px] text-[#a8f0c0] font-mono outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => copyText(p2pAnswerOut, true)}
                          className="px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          {copiedP2p ? <Check className="w-3 h-3 text-[#5ce08d]" /> : <Copy className="w-3 h-3" />}
                          <span>{copiedP2p ? 'কপি' : 'কপি AW2'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="rounded border border-white/10 bg-black/30 p-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#a3aca6]">
                      <span>চলমান রুমসমূহ ({roomsList.length})</span>
                      <button
                        type="button"
                        onClick={refreshLists}
                        className="flex items-center gap-1 text-[#6fb3ff] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" /> রিফ্রেশ
                      </button>
                    </div>
                    {roomsList.length === 0 ? (
                      <div className="text-[11px] text-white/45 text-center py-2">
                        এখনো কোনো রুম নেই — "রুম তৈরি" ট্যাব থেকে নতুন রুম খুলুন!
                      </div>
                    ) : (
                      <div className="space-y-1 max-h-28 overflow-y-auto">
                        {roomsList.map((r) => (
                          <div
                            key={r.code}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-white/5 border border-white/10 text-[11px]"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-display font-bold text-[#d98a2b]">{r.code}</span>
                              {r.hasPassword && <Lock className="w-3 h-3 text-[#f0c06d]" />}
                              <span className="truncate">{MAPS[r.mapId]?.name ?? r.mapId}</span>
                              <span className="text-[#a3aca6] tabular-nums">
                                {r.playerCount}/{r.maxPlayers}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setJoinCode(r.code);
                                if (!r.hasPassword) handleJoin(r.code);
                              }}
                              className="px-2 py-0.5 rounded bg-[#4b8bbe] text-white text-[10px] cursor-pointer shrink-0"
                            >
                              {r.hasPassword ? 'কোড নিন' : 'যোগ দিন'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Honest Wi-Fi/Hotspot LAN & Bluetooth/Wi-Fi Direct note */}
              <div className="p-2 rounded bg-[#18242c] border border-[#4b8bbe]/30 text-[10px] text-[#bfd4e3] flex items-start gap-2">
                <Wifi className="w-4 h-4 text-[#6fb3ff] shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div>
                    <strong>Bluetooth Tethering / হটস্পট / মোবাইল ডেটা (০ বট):</strong> ইন্টারনেট ছাড়া শুধু <strong>Bluetooth Tethering</strong> বা <strong>হটস্পট</strong> চালু করে, অথবা শুধু <strong>মোবাইল ডেটায়</strong> P2P কোড (AW1/AW2) দিয়ে শুধু মানুষ বনাম মানুষ কাস্টম ম্যাচ খেলা যাবে!
                    {lanUrls.length > 0 && (
                      <span className="ml-1 text-[#ffd58a]">(LAN: {lanUrls[0]})</span>
                    )}
                  </div>
                  <div className="text-white/65">
                    নোট: ব্রাউজারের নিরাপত্তা সীমাবদ্ধতার কারণে সরাসরি নেটিভ Bluetooth বা Wi-Fi Direct হার্ডওয়্যার কানেকশন শুধু আলাদা Android/iOS অ্যাপ (APK) বানালে চালু করা যায়।
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
