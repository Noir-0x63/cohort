import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Send,
  Smile,
  X,
  ImagePlus,
  Search,
  Reply,
  Edit3,
  Trash2,
  Check,
  ChevronUp,
} from "lucide-react";
import { api } from "../api/client";
import { decryptBytes, encryptBytes, encryptJson } from "../crypto/e2ee";
import { LOCAL_STICKER_PACK } from "../study/stickers";
import type { ReconnectingSocket } from "../study/wsClient";
import { useToast } from "./ToastProvider";

export interface DecryptedChatMessage {
  id: string; // msgId lógico único
  eventId?: number;
  senderId: string;
  senderUsername: string;
  type: "chat" | "sticker" | "image";
  text?: string;
  stickerId?: string;
  blobId?: string;
  mimeType?: string;
  replyTo?: { id: string; senderUsername: string; snippet: string };
  reactions?: Record<string, string[]>; // emoji -> usernames[]
  edited?: boolean;
  deleted?: boolean;
  createdAt: number;
}

interface ChatPanelProps {
  messages: DecryptedChatMessage[];
  hasMoreHistory: boolean;
  loadingHistory: boolean;
  onLoadMore: () => void;
  roomKey: CryptoKey;
  keyEpoch: number;
  keyRing: Map<number, CryptoKey>;
  ws: ReconnectingSocket;
  roomId: string;
  myUserId: string;
  myUsername: string;
  typingUsers: string[];
  onLocalSend: (msg: DecryptedChatMessage) => void;
  onLocalAction: (action: any, senderUsername: string) => void;
  onClose: () => void;
}

const QUICK_REACTIONS = ["👍", "💡", "❤️", "✅"];

function renderFormattedText(text: string): React.ReactNode[] {
  const urlRe = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRe);
  return parts.map((part, i) => {
    if (/^https?:\/\//.test(part)) {
      return (
        <a
          key={i}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "var(--accent)", textDecoration: "underline" }}
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

const EncryptedChatImage: React.FC<{
  blobId: string;
  mimeType?: string;
  roomKey: CryptoKey;
  keyRing: Map<number, CryptoKey>;
  onOpenLightbox: (url: string) => void;
}> = ({ blobId, mimeType, roomKey, keyRing, onOpenLightbox }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    (async () => {
      try {
        const packed = await api.downloadEncryptedBlob(blobId);
        const iv = packed.slice(0, 12);
        const ct = packed.slice(12);
        const keys = [roomKey, ...Array.from(keyRing.values()).filter((k) => k !== roomKey)];
        for (const k of keys) {
          try {
            const plain = await decryptBytes(k, iv, ct);
            objectUrl = URL.createObjectURL(
              new Blob([plain], { type: mimeType || "image/png" })
            );
            if (active) setUrl(objectUrl);
            return;
          } catch {
            // probar siguiente llave
          }
        }
      } catch {
        // error descargando imagen
      }
    })();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [blobId, mimeType, roomKey, keyRing]);

  if (!url) {
    return (
      <div style={{ fontSize: 12, color: "var(--text-muted)", padding: "8px 0" }}>
        Descifrando imagen...
      </div>
    );
  }

  return (
    <img
      src={url}
      alt="Imagen cifrada"
      onClick={() => onOpenLightbox(url)}
      style={{
        maxWidth: "100%",
        maxHeight: 220,
        borderRadius: 8,
        cursor: "zoom-in",
        display: "block",
        marginTop: 4,
      }}
    />
  );
};

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  hasMoreHistory,
  loadingHistory,
  onLoadMore,
  roomKey,
  keyEpoch,
  keyRing,
  ws,
  roomId,
  myUserId,
  myUsername,
  typingUsers,
  onLocalSend,
  onLocalAction,
  onClose,
}) => {
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [showStickers, setShowStickers] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [replyTarget, setReplyTarget] = useState<DecryptedChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSent = useRef(0);

  useEffect(() => {
    if (!searchQuery) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages.length, searchQuery]);

  const filteredMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter(
      (m) =>
        m.text?.toLowerCase().includes(q) ||
        m.senderUsername.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const sendEncryptedMessage = async (
    type: "chat" | "sticker" | "image",
    payload: {
      text?: string;
      stickerId?: string;
      blobId?: string;
      mimeType?: string;
    }
  ) => {
    if (!ws.isOpen()) {
      toast("Sin conexión al servidor", "warning");
      return;
    }
    const msgId = crypto.randomUUID();
    const replyTo = replyTarget
      ? {
          id: replyTarget.id,
          senderUsername: replyTarget.senderUsername,
          snippet: (replyTarget.text || (replyTarget.type === "image" ? "[Imagen]" : "[Sticker]")).slice(
            0,
            60
          ),
        }
      : undefined;

    const fullPayload = { msgId, ...payload, replyTo };
    const { iv, ciphertext } = await encryptJson(roomKey, fullPayload);
    ws.send({
      type,
      roomId,
      keyEpoch,
      iv,
      ciphertext,
    });
    onLocalSend({
      id: msgId,
      senderId: myUserId,
      senderUsername: myUsername,
      type,
      ...payload,
      replyTo,
      createdAt: Date.now(),
    });
    setReplyTarget(null);
  };

  const sendAction = async (action: {
    action: "react" | "edit" | "delete";
    targetMsgId: string;
    emoji?: string;
    text?: string;
  }) => {
    if (!ws.isOpen()) return;
    const { iv, ciphertext } = await encryptJson(roomKey, action);
    ws.send({
      type: "chat_action",
      roomId,
      keyEpoch,
      iv,
      ciphertext,
    });
    onLocalAction(action, myUsername);
  };

  const uploadEncryptedImage = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast("Solo se permiten archivos de imagen", "warning");
      return;
    }
    setUploadingImg(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { iv, ciphertext } = await encryptBytes(roomKey, bytes);
      const packed = new Uint8Array(iv.length + ciphertext.length);
      packed.set(iv, 0);
      packed.set(ciphertext, iv.length);
      const { blobId } = await api.uploadEncryptedBlob(packed);
      await sendEncryptedMessage("image", { blobId, mimeType: file.type });
    } catch (err: any) {
      toast(err.message || "Error subiendo imagen", "error");
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    setText("");
    ws.send({ type: "typing", roomId, isTyping: false });
    await sendEncryptedMessage("chat", { text: trimmed });
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLInputElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await uploadEncryptedImage(file);
        }
        return;
      }
    }
  };

  const handleTextChange = (val: string) => {
    setText(val);
    const now = Date.now();
    if (val.trim() && now - lastTypingSent.current > 2000) {
      lastTypingSent.current = now;
      ws.send({ type: "typing", roomId, isTyping: true });
    }
  };

  return (
    <aside className="chat-drawer">
      <div
        style={{
          padding: "10px 12px",
          borderBottom: "var(--glass-border)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 6,
        }}
      >
        <strong style={{ fontSize: 13 }}>Chat cifrado E2EE</strong>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            className={`btn btn-icon btn-ghost ${searchOpen ? "btn-active" : ""}`}
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setSearchQuery("");
            }}
            title="Buscar en el chat"
          >
            <Search size={14} />
          </button>
          <button className="btn btn-icon btn-ghost" onClick={onClose} title="Ocultar chat">
            <X size={14} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div style={{ padding: "8px 10px", borderBottom: "var(--glass-border)" }}>
          <input
            className="input"
            placeholder="Buscar mensajes..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ fontSize: 12.5, padding: "6px 9px" }}
            autoFocus
          />
        </div>
      )}

      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: 12,
          display: "flex",
          flexDirection: "column",
          gap: 10,
        }}
      >
        {hasMoreHistory && (
          <button
            className="btn"
            style={{ width: "100%", fontSize: 12 }}
            disabled={loadingHistory}
            onClick={onLoadMore}
          >
            <ChevronUp size={14} />
            {loadingHistory ? "Cargando..." : "Cargar mensajes anteriores"}
          </button>
        )}

        {filteredMessages.map((m) => {
          const sticker = m.stickerId
            ? LOCAL_STICKER_PACK.find((s) => s.id === m.stickerId)
            : null;
          const isMine = m.senderId === myUserId;

          return (
            <div
              key={m.id}
              className={`chat-msg ${isMine ? "chat-msg-mine" : "chat-msg-peer"}`}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 11,
                  color: "var(--text-secondary)",
                  marginBottom: 4,
                }}
              >
                <span style={{ fontWeight: 600, color: isMine ? "var(--text-primary)" : "var(--text-secondary)" }}>
                  {m.senderUsername}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span>
                    {new Date(m.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {!m.deleted && (
                    <>
                      <button
                        className="btn btn-icon btn-ghost"
                        style={{ padding: 2 }}
                        onClick={() => setReplyTarget(m)}
                        title="Responder"
                      >
                        <Reply size={12} />
                      </button>
                      {isMine && m.type === "chat" && (
                        <button
                          className="btn btn-icon btn-ghost"
                          style={{ padding: 2 }}
                          onClick={() => {
                            setEditingId(m.id);
                            setEditingText(m.text || "");
                          }}
                          title="Editar"
                        >
                          <Edit3 size={12} />
                        </button>
                      )}
                      {isMine && (
                        <button
                          className="btn btn-icon btn-ghost"
                          style={{ padding: 2 }}
                          onClick={() =>
                            sendAction({ action: "delete", targetMsgId: m.id })
                          }
                          title="Eliminar"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {m.replyTo && !m.deleted && (
                <div
                  style={{
                    fontSize: 11.5,
                    padding: "4px 8px",
                    marginBottom: 6,
                    borderLeft: "2px solid var(--accent)",
                    background: "rgba(255,255,255,0.05)",
                    borderRadius: 4,
                    color: "var(--text-secondary)",
                  }}
                >
                  <strong>{m.replyTo.senderUsername}:</strong> {m.replyTo.snippet}
                </div>
              )}

              {m.deleted ? (
                <span style={{ fontStyle: "italic", color: "var(--text-muted)", fontSize: 12 }}>
                  Mensaje eliminado
                </span>
              ) : editingId === m.id ? (
                <div style={{ display: "flex", gap: 4 }}>
                  <input
                    className="input"
                    style={{ fontSize: 12.5, padding: "5px 7px" }}
                    value={editingText}
                    onChange={(e) => setEditingText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && editingText.trim()) {
                        sendAction({
                          action: "edit",
                          targetMsgId: m.id,
                          text: editingText.trim(),
                        });
                        setEditingId(null);
                      }
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    autoFocus
                  />
                  <button
                    className="btn btn-icon btn-primary"
                    style={{ padding: 5 }}
                    onClick={() => {
                      if (editingText.trim()) {
                        sendAction({
                          action: "edit",
                          targetMsgId: m.id,
                          text: editingText.trim(),
                        });
                      }
                      setEditingId(null);
                    }}
                  >
                    <Check size={12} />
                  </button>
                </div>
              ) : m.type === "sticker" && sticker ? (
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                  <span style={{ fontSize: 28 }}>{sticker.emoji}</span>
                  <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                    {sticker.label}
                  </span>
                </div>
              ) : m.type === "image" && m.blobId ? (
                <EncryptedChatImage
                  blobId={m.blobId}
                  mimeType={m.mimeType}
                  roomKey={roomKey}
                  keyRing={keyRing}
                  onOpenLightbox={setLightboxUrl}
                />
              ) : (
                <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: 1.45 }}>
                  {renderFormattedText(m.text || "")}
                  {m.edited && (
                    <span style={{ fontSize: 10.5, color: "var(--text-muted)", marginLeft: 5 }}>
                      (editado)
                    </span>
                  )}
                </div>
              )}

              {/* Reacciones */}
              {!m.deleted && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 4,
                    marginTop: 6,
                    flexWrap: "wrap",
                  }}
                >
                  {Object.entries(m.reactions || {}).map(([emoji, users]) =>
                    users.length > 0 ? (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() =>
                          sendAction({ action: "react", targetMsgId: m.id, emoji })
                        }
                        className={`reaction-chip${users.includes(myUsername) ? " is-mine" : ""}`}
                        title={users.join(", ")}
                      >
                        {emoji} {users.length}
                      </button>
                    ) : null
                  )}
                  <div style={{ display: "inline-flex", gap: 2, opacity: 0.55 }}>
                    {QUICK_REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() =>
                          sendAction({ action: "react", targetMsgId: m.id, emoji })
                        }
                        style={{
                          background: "transparent",
                          border: "none",
                          cursor: "pointer",
                          fontSize: 11,
                          padding: "1px 3px",
                        }}
                        title={`Reaccionar con ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {typingUsers.length > 0 && (
        <div className="chat-typing">
          <span className="dot" />
          <span className="dot" />
          <span className="dot" />
          <span>{typingUsers.join(", ")} {typingUsers.length === 1 ? "está" : "están"} escribiendo…</span>
        </div>
      )}

      {replyTarget && (
        <div
          style={{
            padding: "6px 10px",
            borderTop: "var(--glass-border)",
            background: "rgba(255,255,255,0.05)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 12,
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            Respondiendo a <strong>{replyTarget.senderUsername}</strong>
          </span>
          <button
            className="btn btn-icon btn-ghost"
            style={{ padding: 2 }}
            onClick={() => setReplyTarget(null)}
          >
            <X size={13} />
          </button>
        </div>
      )}

      {showStickers && (
        <div
          style={{
            padding: 10,
            borderTop: "var(--glass-border)",
            display: "grid",
            gridTemplateColumns: "repeat(4, 1fr)",
            gap: 6,
            background: "rgba(10,11,13,0.72)",
          }}
        >
          {LOCAL_STICKER_PACK.map((s) => (
            <button
              key={s.id}
              type="button"
              className="btn"
              style={{ flexDirection: "column", padding: 6, gap: 2 }}
              onClick={() => {
                sendEncryptedMessage("sticker", { stickerId: s.id });
                setShowStickers(false);
              }}
            >
              <span style={{ fontSize: 20 }}>{s.emoji}</span>
              <span style={{ fontSize: 10, color: "var(--text-secondary)" }}>{s.label}</span>
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        style={{
          padding: 10,
          borderTop: "var(--glass-border)",
          display: "flex",
          gap: 5,
          alignItems: "center",
        }}
      >
        <button
          type="button"
          className={`btn btn-icon btn-ghost ${showStickers ? "btn-active" : ""}`}
          onClick={() => setShowStickers((v) => !v)}
          title="Stickers"
        >
          <Smile size={15} />
        </button>
        <label
          className="btn btn-icon btn-ghost"
          style={{ cursor: "pointer" }}
          title="Enviar imagen cifrada (o pega con Ctrl+V)"
        >
          <ImagePlus size={15} />
          <input
            type="file"
            accept="image/*"
            style={{ display: "none" }}
            disabled={uploadingImg}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) uploadEncryptedImage(f);
              e.target.value = "";
            }}
          />
        </label>
        <input
          className="input"
          placeholder={uploadingImg ? "Cifrando imagen..." : "Mensaje o Ctrl+V captura..."}
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          onPaste={handlePaste}
          style={{ fontSize: 13, padding: "7px 10px" }}
        />
        <button type="submit" className="btn btn-icon btn-primary" title="Enviar">
          <Send size={14} />
        </button>
      </form>

      {lightboxUrl && (
        <div className="modal-backdrop" onClick={() => setLightboxUrl(null)}>
          <img
            src={lightboxUrl}
            alt="Vista ampliada"
            style={{ maxWidth: "92vw", maxHeight: "90vh", borderRadius: 12 }}
          />
        </div>
      )}
    </aside>
  );
};
