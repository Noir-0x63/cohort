import React, { useEffect, useState } from "react";
import * as Y from "yjs";
import { UserPlus, UserX, KeyRound, X, Edit3, Trash2, LogOut, Check } from "lucide-react";
import { api, RoomMemberRecord, RoomRecord, UserInfo } from "../api/client";
import { StoredIdentity } from "../crypto/keyStore";
import { encryptBytes, generateRoomKey, wrapRoomKeyForMember } from "../crypto/e2ee";
import { useToast } from "./ToastProvider";

interface RoomSettingsModalProps {
  room: RoomRecord;
  members: RoomMemberRecord[];
  onlineUserIds: Set<string>;
  roomKey: CryptoKey;
  yDoc: Y.Doc | null;
  user: UserInfo;
  identity: StoredIdentity;
  onUpdated: (newRoomKey?: CryptoKey, newEpoch?: number) => Promise<void>;
  onRoomClosed: () => void;
  onClose: () => void;
}

export const RoomSettingsModal: React.FC<RoomSettingsModalProps> = ({
  room,
  members,
  onlineUserIds,
  roomKey,
  yDoc,
  user,
  identity,
  onUpdated,
  onRoomClosed,
  onClose,
}) => {
  const { toast, confirm } = useToast();
  const [inviteQuery, setInviteQuery] = useState("");
  const [suggestions, setSuggestions] = useState<UserInfo[]>([]);
  const [roomName, setRoomName] = useState(room.name);
  const [busy, setBusy] = useState(false);

  const isOwner = room.owner_id === user.id;

  useEffect(() => {
    const q = inviteQuery.trim();
    if (q.length < 1) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .searchUsers(q)
        .then((res) => {
          const memberIds = new Set(members.map((m) => m.id));
          setSuggestions(res.users.filter((u) => !memberIds.has(u.id)));
        })
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(timer);
  }, [inviteQuery, members]);

  const inviteUser = async (target: UserInfo) => {
    setBusy(true);
    try {
      const wrapped = await wrapRoomKeyForMember(
        roomKey,
        identity.privateKey,
        target.publicKeyJwk
      );
      await api.addRoomMember(room.id, target.id, wrapped);
      toast(`Invitación E2EE enviada a ${target.username}`, "success");
      setInviteQuery("");
      setSuggestions([]);
      await onUpdated();
    } catch (err: any) {
      toast(err.message || "No se pudo invitar al usuario", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteQuery.trim()) return;
    setBusy(true);
    try {
      const { user: target } = await api.lookupUser(inviteQuery.trim());
      await inviteUser(target);
    } catch (err: any) {
      toast(err.message || "Usuario no encontrado", "error");
      setBusy(false);
    }
  };

  const handleKickAndRotate = async (kickUserId?: string, kickUsername?: string) => {
    if (!isOwner) return;
    const ok = await confirm({
      title: kickUsername ? `Expulsar a ${kickUsername}` : "Rotar llave de sala",
      description: kickUsername
        ? `${kickUsername} perderá acceso inmediatamente y se generará una nueva llave AES-256-GCM para los miembros restantes.`
        : "Se generará una nueva llave AES-256-GCM y se guardará un snapshot cifrado del estado actual para todos los miembros.",
      confirmLabel: kickUsername ? "Expulsar y rotar" : "Rotar llave",
      danger: Boolean(kickUsername),
    });
    if (!ok) return;

    setBusy(true);
    try {
      const newKey = await generateRoomKey();
      const remaining = members.filter((m) => m.id !== kickUserId);
      const wrappedMembers = await Promise.all(
        remaining.map(async (m) => ({
          userId: m.id,
          wrappedRoomKey: await wrapRoomKeyForMember(
            newKey,
            identity.privateKey,
            m.public_key_jwk
          ),
        }))
      );

      // Re-cifrar snapshot actual del Y.Doc bajo la nueva llave para continuidad sin pérdida
      let snapshot: { iv: number[]; ciphertext: number[] } | undefined;
      if (yDoc) {
        const stateUpdate = Y.encodeStateAsUpdate(yDoc);
        const enc = await encryptBytes(newKey, stateUpdate);
        snapshot = {
          iv: Array.from(enc.iv),
          ciphertext: Array.from(enc.ciphertext),
        };
      }

      const nextEpoch = (room.key_epoch || 1) + 1;
      await api.rotateRoomKey(room.id, {
        kickUserId,
        members: wrappedMembers,
        newEpoch: nextEpoch,
        snapshot,
      });
      toast(
        kickUsername
          ? `${kickUsername} expulsado y llave rotada a época #${nextEpoch}`
          : `Llave rotada a época #${nextEpoch}`,
        "success"
      );
      await onUpdated(newKey, nextEpoch);
    } catch (err: any) {
      toast(err.message || "Error al rotar llave", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomName.trim() || roomName.trim() === room.name) return;
    try {
      await api.renameRoom(room.id, roomName.trim());
      toast("Sala renombrada", "success");
      await onUpdated();
    } catch (err: any) {
      toast(err.message || "Error al renombrar", "error");
    }
  };

  const handleDeleteOrLeave = async () => {
    const ok = await confirm({
      title: isOwner ? "Eliminar esta sala" : "Salir de esta sala",
      description: isOwner
        ? "Esta acción borrará la sala y todo su historial cifrado de forma irreversible."
        : "Dejarás de tener acceso a esta sala.",
      confirmLabel: isOwner ? "Eliminar sala" : "Salir",
      danger: true,
    });
    if (!ok) return;
    try {
      if (isOwner) {
        await api.deleteRoom(room.id);
        toast("Sala eliminada", "info");
      } else {
        await api.leaveRoom(room.id);
        toast("Saliste de la sala", "info");
      }
      onRoomClosed();
    } catch (err: any) {
      toast(err.message || "Error en la operación", "error");
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="glass-panel modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17 }}>Sala, Miembros y Cifrado</h2>
          <button className="btn btn-icon btn-ghost" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {isOwner && (
          <form onSubmit={handleRename} style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            <input
              className="input"
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="Nombre de la sala"
            />
            <button type="submit" className="btn" title="Guardar nombre">
              <Edit3 size={14} /> <Check size={14} />
            </button>
          </form>
        )}

        <div style={{ position: "relative", marginBottom: 16 }}>
          <form onSubmit={handleInviteSubmit} style={{ display: "flex", gap: 8 }}>
            <input
              className="input"
              placeholder="Buscar usuario para invitar..."
              value={inviteQuery}
              onChange={(e) => setInviteQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <UserPlus size={14} /> Invitar
            </button>
          </form>

          {suggestions.length > 0 && (
            <div
              className="glass-panel"
              style={{
                position: "absolute",
                top: "calc(100% + 4px)",
                left: 0,
                right: 0,
                padding: 6,
                zIndex: 10,
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              {suggestions.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="btn btn-ghost"
                  style={{ justifyContent: "space-between" }}
                  onClick={() => inviteUser(u)}
                >
                  <span>{u.username}</span>
                  <span style={{ fontSize: 11, color: "var(--accent)" }}>+ Invitar</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginBottom: 16 }}>
          <strong style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Miembros ({members.length}) · Época de llave #{room.key_epoch}
          </strong>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
            {members.map((m) => {
              const online = onlineUserIds.has(m.id);
              return (
                <div
                  key={m.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "7px 10px",
                    borderRadius: 8,
                    background: "rgba(255,255,255,0.04)",
                    fontSize: 13,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: online ? "var(--success)" : "var(--text-muted)",
                      }}
                      title={online ? "En línea" : "Desconectado"}
                    />
                    <span>
                      {m.username}
                      {m.id === room.owner_id ? " (Creador)" : ""}
                    </span>
                  </div>
                  {isOwner && m.id !== user.id && (
                    <button
                      className="btn btn-icon btn-danger"
                      disabled={busy}
                      onClick={() => handleKickAndRotate(m.id, m.username)}
                      title="Expulsar y rotar llave"
                    >
                      <UserX size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {isOwner && (
            <button
              className="btn"
              style={{ width: "100%" }}
              disabled={busy}
              onClick={() => handleKickAndRotate()}
            >
              <KeyRound size={14} /> Rotar llave AES con snapshot CRDT
            </button>
          )}
          <button
            className="btn btn-danger"
            style={{ width: "100%" }}
            onClick={handleDeleteOrLeave}
          >
            {isOwner ? <Trash2 size={14} /> : <LogOut size={14} />}
            {isOwner ? "Eliminar sala" : "Salir de la sala"}
          </button>
        </div>
      </div>
    </div>
  );
};
