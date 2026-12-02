export type ConnectionState = "connecting" | "connected" | "reconnecting" | "offline";

export class ReconnectingSocket {
  private url: string;
  private ws: WebSocket | null = null;
  private closedManually = false;
  private attempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private messageListeners = new Set<(data: any) => void>();
  private stateListeners = new Set<(state: ConnectionState) => void>();
  private openListeners = new Set<() => void>();
  private state: ConnectionState = "connecting";

  constructor(url: string) {
    this.url = url;
    window.addEventListener("online", this.handleOnline);
    window.addEventListener("offline", this.handleOffline);
    this.connect();
  }

  private setState(next: ConnectionState): void {
    if (this.state === next) return;
    this.state = next;
    for (const cb of this.stateListeners) cb(next);
  }

  getState(): ConnectionState {
    return this.state;
  }

  isOpen(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  send(payload: unknown): boolean {
    if (!this.isOpen()) return false;
    this.ws!.send(JSON.stringify(payload));
    return true;
  }

  onMessage(cb: (data: any) => void): () => void {
    this.messageListeners.add(cb);
    return () => this.messageListeners.delete(cb);
  }

  onStateChange(cb: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(cb);
    cb(this.state);
    return () => this.stateListeners.delete(cb);
  }

  onOpen(cb: () => void): () => void {
    this.openListeners.add(cb);
    return () => this.openListeners.delete(cb);
  }

  close(): void {
    this.closedManually = true;
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("offline", this.handleOffline);
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.ws?.close();
    this.ws = null;
  }

  private handleOnline = () => {
    if (this.closedManually) return;
    this.attempt = 0;
    this.connect();
  };

  private handleOffline = () => {
    this.setState("offline");
  };

  private connect(): void {
    if (this.closedManually) return;
    if (!navigator.onLine) {
      this.setState("offline");
      return;
    }

    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }

    this.setState(this.attempt === 0 ? "connecting" : "reconnecting");
    const socket = new WebSocket(this.url);
    this.ws = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.setState("connected");
      if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.isOpen()) {
          socket.send(JSON.stringify({ type: "ping" }));
        }
      }, 20_000);
      for (const cb of this.openListeners) cb();
    };

    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "pong") return;
        for (const cb of this.messageListeners) cb(msg);
      } catch {
        // ignore
      }
    };

    socket.onclose = (ev) => {
      if (this.pingTimer !== null) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.closedManually || ev.code === 4003 || ev.code === 4004 || ev.code === 4001) {
        return;
      }
      this.scheduleReconnect();
    };

    socket.onerror = () => {
      // onclose manejará el reintento
    };
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    this.attempt += 1;
    const delay = Math.min(15_000, 1000 * Math.pow(1.6, Math.min(this.attempt, 6)));
    this.setState(navigator.onLine ? "reconnecting" : "offline");
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }
}
