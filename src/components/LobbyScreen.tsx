import React, { useEffect, useState } from "react";
import {
  Plus,
  LogOut,
  DoorOpen,
  ShieldCheck,
  Users,
  Trash2,
  UserCog,
  X,
  Upload,
} from "lucide-react";
import { api, RoomRecord, UserInfo } from "../api/client";
import { StoredIdentity } from "../crypto/keyStore";
import { generateRoomKey, unwrapRoomKey, wrapRoomKeyForMember } from "../crypto/e2ee";
import { useToast } from "./ToastProvider";

interface LobbyScreenProps {
  user: UserInfo;
  identity: StoredIdentity;
  onUserUpdated: (user: UserInfo) => void;
  onEnterRoom: (room: RoomRecord, roomKey: CryptoKey) => void;
  onLogout: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  user,
  identity,
  onUserUpdated,
  onEnterRoom,
  onLogout,
}) => {
  const { toast, confirm } = useToast();
  const [rooms, setRooms] = useState<RoomRecord[]>([]);
  const [newRoomName, setNewRoomName] = useState("");
  const [loading, setLoading] = useState(true);
  const [profileOpen, setProfileOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

  const fetchRooms = async () => {
    try {
      const data = await api.listRooms();
      setRooms(data.rooms);
    } catch (err: any) {
      toast(err.message || "Error al cargar salas", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRooms();
  }, []);

  useEffect(() => {
    if (!user.avatarBlobId) {
      setAvatarUrl(null);
      return;
    }
    let active = true;
    let objUrl: string | null = null;
    api
      .downloadEncryptedBlob(user.avatarBlobId)
      .then((bytes) => {
        objUrl = URL.createObjectURL(new Blob([bytes]));
        if (active) setAvatarUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [user.avatarBlobId]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      const roomKey = await generateRoomKey();
      const wrapped = await wrapRoomKeyForMember(
        roomKey,
        identity.privateKey,
        identity.publicKeyJwk
      );
      const { room } = await api.createRoom(newRoomName.trim(), wrapped);
      setNewRoomName("");
      onEnterRoom(room, roomKey);
    } catch (err: any) {
      toast(err.message || "No se pudo crear la sala", "error");
    }
  };

  const handleJoinRoom = async (room: RoomRecord) => {
    try {
      const senderPub = room.sender_public_key_jwk || identity.publicKeyJwk;
      const roomKey = await unwrapRoomKey(room.wrapped_room_key, identity.privateKey, senderPub);
      onEnterRoom(room, roomKey);
    } catch (err: any) {
      toast("No se pudo descifrar la llave de esta sala: " + (err.message || ""), "error");
    }
  };

  const handleDeleteOrLeave = async (room: RoomRecord) => {
    const isOwner = room.owner_id === user.id;
    const ok = await confirm({
      title: isOwner ? `Eliminar "${room.name}"` : `Salir de "${room.name}"`,
      description: isOwner
        ? "Se eliminará permanentemente la sala y todo su historial cifrado para todos los miembros."
        : "Perderás acceso a esta sala hasta que alguien vuelva a invitarte.",
      confirmLabel: isOwner ? "Eliminar sala" : "Salir",
      danger: true,
    });
    if (!ok) return;

    try {
      if (isOwner) {
        await api.deleteRoom(room.id);
        toast("Sala eliminada", "success");
      } else {
        await api.leaveRoom(room.id);
        toast("Saliste de la sala", "info");
      }
      setRooms((prev) => prev.filter((r) => r.id !== room.id));
    } catch (err: any) {
      toast(err.message || "Error al actualizar sala", "error");
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { blobId } = await api.uploadEncryptedBlob(bytes);
      await api.updateAvatar(blobId);
      onUserUpdated({ ...user, avatarBlobId: blobId });
      toast("Avatar actualizado", "success");
    } catch (err: any) {
      toast(err.message || "Error actualizando avatar", "error");
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      toast("Contraseña actualizada", "success");
    } catch (err: any) {
      toast(err.message || "Error cambiando contraseña", "error");
    }
  };

  return (
    <div className="lobby-shell">
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 24,
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: "50%",
              background: "var(--accent-soft)",
              border: "var(--glass-border)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              overflow: "hidden",
              fontWeight: 600,
              color: "var(--text-primary)",
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={user.username}
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              user.username.slice(0, 2).toUpperCase()
            )}
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 21, fontWeight: 600 }}>Salas de Estudio</h1>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                color: "var(--text-secondary)",
                fontSize: 13,
                marginTop: 2,
              }}
            >
              <ShieldCheck size={14} color="var(--success)" />
              <span>
                Sesión E2EE activa como <strong>{user.username}</strong>
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn" onClick={() => setProfileOpen(true)}>
            <UserCog size={15} /> Perfil
          </button>
          <button className="btn" onClick={onLogout}>
            <LogOut size={15} /> Salir
          </button>
        </div>
      </header>

      <form
        onSubmit={handleCreateRoom}
        className="glass-panel"
        style={{ padding: 14, display: "flex", gap: 10, alignItems: "center" }}
      >
        <input
          className="input"
          placeholder="Nombre de nueva sala (ej. Cálculo II, Repaso Redes)..."
          value={newRoomName}
          onChange={(e) => setNewRoomName(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          <Plus size={16} /> Crear sala
        </button>
      </form>

      {loading ? (
        <p style={{ color: "var(--text-secondary)", marginTop: 20 }}>Cargando salas...</p>
      ) : rooms.length === 0 ? (
        <p style={{ color: "var(--text-secondary)", marginTop: 24, fontSize: 14 }}>
          Aún no perteneces a ninguna sala. Crea una arriba o pide a un compañero que te invite.
        </p>
      ) : (
        <div className="room-grid">
          {rooms.map((r) => (
            <div
              key={r.id}
              className="glass-panel room-card"
              style={{
                padding: 18,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 14,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{r.name}</h3>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      marginTop: 5,
                      fontSize: 12,
                      color: "var(--text-secondary)",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <Users size={12} /> {r.member_count || 1}
                    </span>
                    <span>Época #{r.key_epoch}</span>
                  </div>
                </div>
                <button
                  className="btn btn-icon btn-ghost"
                  onClick={() => handleDeleteOrLeave(r)}
                  title={r.owner_id === user.id ? "Eliminar sala" : "Salir de la sala"}
                >
                  <Trash2 size={14} color="var(--text-secondary)" />
                </button>
              </div>
              <button className="btn btn-primary" onClick={() => handleJoinRoom(r)}>
                <DoorOpen size={15} /> Entrar a la sala
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Modal de Perfil */}
      {profileOpen && (
        <div className="modal-backdrop" onClick={() => setProfileOpen(false)}>
          <div className="glass-panel modal-card" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 16,
              }}
            >
              <h2 style={{ margin: 0, fontSize: 17 }}>Perfil y seguridad</h2>
              <button className="btn btn-icon btn-ghost" onClick={() => setProfileOpen(false)}>
                <X size={15} />
              </button>
            </div>

            <div style={{ marginBottom: 18 }}>
              <strong style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>Avatar</strong>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
                <label className="btn" style={{ cursor: "pointer" }}>
                  <Upload size={14} /> Subir imagen
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={handleAvatarUpload}
                  />
                </label>
                {user.avatarBlobId && (
                  <button
                    className="btn btn-ghost"
                    onClick={async () => {
                      await api.updateAvatar(null);
                      onUserUpdated({ ...user, avatarBlobId: null });
                    }}
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handlePasswordChange} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <strong style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                Cambiar contraseña
              </strong>
              <input
                type="password"
                className="input"
                placeholder="Contraseña actual"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <input
                type="password"
                className="input"
                placeholder="Nueva contraseña (mínimo 8 caracteres)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
              />
              <button type="submit" className="btn btn-primary">
                Actualizar contraseña
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
