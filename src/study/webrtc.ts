import type { ReconnectingSocket } from "./wsClient";

export interface PeerVoiceInfo {
  userId: string;
  username: string;
  inVoice: boolean;
  muted: boolean;
}

export type PeerConnStatus = "connecting" | "connected" | "failed" | "disconnected";

export class VoiceMeshManager {
  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudios = new Map<string, HTMLAudioElement>();
  private peerVolumes = new Map<string, number>();
  private peerStatuses = new Map<string, PeerConnStatus>();
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private speakingTimer: number | null = null;
  private iceServers: RTCIceServer[];
  private ws: ReconnectingSocket;
  private myUserId: string;
  private deafened = false;
  private outputDeviceId = "";
  private onSpeakingChange: (speakingIds: Set<string>) => void;
  private onStatusChange: (statuses: Map<string, PeerConnStatus>) => void;
  private onAutoplayBlocked: () => void;
  private analysers = new Map<string, { analyser: AnalyserNode; data: Uint8Array }>();

  constructor(
    ws: ReconnectingSocket,
    myUserId: string,
    iceServers: RTCIceServer[],
    callbacks: {
      onSpeakingChange: (speakingIds: Set<string>) => void;
      onStatusChange: (statuses: Map<string, PeerConnStatus>) => void;
      onAutoplayBlocked: () => void;
    }
  ) {
    this.ws = ws;
    this.myUserId = myUserId;
    this.iceServers = iceServers;
    this.onSpeakingChange = callbacks.onSpeakingChange;
    this.onStatusChange = callbacks.onStatusChange;
    this.onAutoplayBlocked = callbacks.onAutoplayBlocked;
  }

  async joinVoice(existingVoicePeers: PeerVoiceInfo[], inputDeviceId?: string): Promise<void> {
    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      ...(inputDeviceId ? { deviceId: { exact: inputDeviceId } } : {}),
    };

    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: false,
    });

    this.setupAnalyser(this.myUserId, this.localStream);
    this.startSpeakingLoop();

    this.ws.send({ type: "voice_state", inVoice: true, muted: false });

    for (const peer of existingVoicePeers) {
      if (peer.userId === this.myUserId || !peer.inVoice) continue;
      await this.createOffer(peer.userId);
    }
  }

  async switchInputDevice(deviceId: string): Promise<void> {
    if (!this.localStream) return;
    const wasMuted = this.localStream.getAudioTracks()[0]?.enabled === false;
    const nextStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: { exact: deviceId },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    const newTrack = nextStream.getAudioTracks()[0];
    if (!newTrack) return;
    newTrack.enabled = !wasMuted;

    for (const pc of this.peers.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "audio");
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
    }

    for (const old of this.localStream.getTracks()) old.stop();
    this.localStream = nextStream;
    this.setupAnalyser(this.myUserId, nextStream);
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    this.outputDeviceId = deviceId;
    for (const audio of this.remoteAudios.values()) {
      if (typeof (audio as any).setSinkId === "function") {
        await (audio as any).setSinkId(deviceId).catch(() => {});
      }
    }
  }

  setMuted(muted: boolean): void {
    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    this.ws.send({ type: "voice_state", inVoice: true, muted });
  }

  setDeafened(deafened: boolean): void {
    this.deafened = deafened;
    for (const [peerId, audio] of this.remoteAudios.entries()) {
      audio.muted = deafened;
      if (!deafened) {
        audio.volume = this.peerVolumes.get(peerId) ?? 1;
      }
    }
    if (deafened) {
      this.setMuted(true);
    }
  }

  setPeerVolume(peerId: string, volume: number): void {
    const clamped = Math.max(0, Math.min(1, volume));
    this.peerVolumes.set(peerId, clamped);
    const audio = this.remoteAudios.get(peerId);
    if (audio) {
      audio.volume = clamped;
    }
  }

  getPeerVolume(peerId: string): number {
    return this.peerVolumes.get(peerId) ?? 1;
  }

  async resumeBlockedAudio(): Promise<void> {
    for (const audio of this.remoteAudios.values()) {
      await audio.play().catch(() => {});
    }
  }

  leaveVoice(): void {
    if (this.speakingTimer !== null) {
      window.clearInterval(this.speakingTimer);
      this.speakingTimer = null;
    }

    for (const pc of this.peers.values()) {
      pc.close();
    }
    this.peers.clear();
    this.peerStatuses.clear();

    for (const audio of this.remoteAudios.values()) {
      audio.srcObject = null;
      audio.remove();
    }
    this.remoteAudios.clear();
    this.analysers.clear();

    if (this.localStream) {
      for (const t of this.localStream.getTracks()) t.stop();
      this.localStream = null;
    }

    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    this.ws.send({ type: "voice_state", inVoice: false, muted: false });
    this.onSpeakingChange(new Set());
    this.onStatusChange(new Map());
  }

  async handleSignal(msg: any): Promise<void> {
    if (!this.localStream) return;
    const fromUserId = msg.fromUserId as string;
    if (!fromUserId || fromUserId === this.myUserId) return;

    if (msg.type === "rtc_offer") {
      const pc = this.getOrCreatePeer(fromUserId);
      await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.ws.send({
        type: "rtc_answer",
        targetUserId: fromUserId,
        sdp: pc.localDescription,
      });
    } else if (msg.type === "rtc_answer") {
      const pc = this.peers.get(fromUserId);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      }
    } else if (msg.type === "rtc_ice" && msg.candidate) {
      const pc = this.peers.get(fromUserId);
      if (pc) {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
      }
    }
  }

  pruneDisconnectedPeers(activeVoiceUserIds: Set<string>): void {
    let changed = false;
    for (const [peerId, pc] of this.peers.entries()) {
      if (!activeVoiceUserIds.has(peerId)) {
        pc.close();
        this.peers.delete(peerId);
        this.peerStatuses.delete(peerId);
        this.analysers.delete(peerId);
        const audio = this.remoteAudios.get(peerId);
        if (audio) {
          audio.srcObject = null;
          audio.remove();
          this.remoteAudios.delete(peerId);
        }
        changed = true;
      }
    }
    if (changed) {
      this.onStatusChange(new Map(this.peerStatuses));
    }
  }

  private async createOffer(targetUserId: string): Promise<void> {
    const pc = this.getOrCreatePeer(targetUserId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.ws.send({
      type: "rtc_offer",
      targetUserId,
      sdp: pc.localDescription,
    });
  }

  private getOrCreatePeer(remoteUserId: string): RTCPeerConnection {
    const existing = this.peers.get(remoteUserId);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.peers.set(remoteUserId, pc);
    this.peerStatuses.set(remoteUserId, "connecting");
    this.onStatusChange(new Map(this.peerStatuses));

    if (this.localStream) {
      for (const track of this.localStream.getAudioTracks()) {
        const sender = pc.addTrack(track, this.localStream);
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = 32_000;
        sender.setParameters(params).catch(() => {});
      }
    }

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      const mapped: PeerConnStatus =
        st === "connected"
          ? "connected"
          : st === "failed"
          ? "failed"
          : st === "disconnected" || st === "closed"
          ? "disconnected"
          : "connecting";
      this.peerStatuses.set(remoteUserId, mapped);
      this.onStatusChange(new Map(this.peerStatuses));
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.ws.send({
          type: "rtc_ice",
          targetUserId: remoteUserId,
          candidate: ev.candidate,
        });
      }
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0];
      if (!stream) return;
      let audio = this.remoteAudios.get(remoteUserId);
      if (!audio) {
        audio = document.createElement("audio");
        audio.autoplay = true;
        audio.muted = this.deafened;
        audio.volume = this.peerVolumes.get(remoteUserId) ?? 1;
        audio.style.display = "none";
        document.body.appendChild(audio);
        this.remoteAudios.set(remoteUserId, audio);
      }
      if (this.outputDeviceId && typeof (audio as any).setSinkId === "function") {
        (audio as any).setSinkId(this.outputDeviceId).catch(() => {});
      }
      audio.srcObject = stream;
      audio.play().catch(() => {
        this.onAutoplayBlocked();
      });
      this.setupAnalyser(remoteUserId, stream);
    };

    return pc;
  }

  private setupAnalyser(userId: string, stream: MediaStream): void {
    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      const src = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.analysers.set(userId, {
        analyser,
        data: new Uint8Array(analyser.frequencyBinCount),
      });
    } catch {
      // ignore
    }
  }

  private startSpeakingLoop(): void {
    if (this.speakingTimer !== null) return;
    this.speakingTimer = window.setInterval(() => {
      const speaking = new Set<string>();
      for (const [uid, entry] of this.analysers.entries()) {
        entry.analyser.getByteFrequencyData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) sum += entry.data[i];
        if (sum / entry.data.length > 14) speaking.add(uid);
      }
      this.onSpeakingChange(speaking);
    }, 180);
  }
}
