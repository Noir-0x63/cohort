import React, { createContext, useCallback, useContext, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from "lucide-react";

type ToastKind = "info" | "success" | "warning" | "error";

interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  resolve: (accepted: boolean) => void;
}

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void;
  confirm: (opts: {
    title: string;
    description: string;
    confirmLabel?: string;
    danger?: boolean;
  }) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmReq, setConfirmReq] = useState<ConfirmRequest | null>(null);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
      window.setTimeout(() => dismiss(id), 4200);
    },
    [dismiss]
  );

  const confirm = useCallback(
    (opts: {
      title: string;
      description: string;
      confirmLabel?: string;
      danger?: boolean;
    }) => {
      return new Promise<boolean>((resolve) => {
        setConfirmReq({ ...opts, resolve });
      });
    },
    []
  );

  const handleConfirmChoice = (accepted: boolean) => {
    if (!confirmReq) return;
    confirmReq.resolve(accepted);
    setConfirmReq(null);
  };

  const renderIcon = (kind: ToastKind) => {
    switch (kind) {
      case "success":
        return <CheckCircle2 size={16} color="var(--success)" />;
      case "warning":
        return <AlertTriangle size={16} color="var(--warning)" />;
      case "error":
        return <XCircle size={16} color="var(--danger)" />;
      default:
        return <Info size={16} color="var(--accent)" />;
    }
  };

  return (
    <ToastContext.Provider value={{ toast, confirm }}>
      {children}

      {/* Stack de Toasts */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`glass-panel toast-item toast-${t.kind}`}>
            {renderIcon(t.kind)}
            <span style={{ flex: 1 }}>{t.message}</span>
            <button
              className="btn btn-icon"
              style={{ padding: 4, border: "none", background: "transparent" }}
              onClick={() => dismiss(t.id)}
              aria-label="Cerrar notificación"
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>

      {/* Modal de confirmación */}
      {confirmReq && (
        <div className="modal-backdrop" onClick={() => handleConfirmChoice(false)}>
          <div className="glass-panel modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 8px", fontSize: 16 }}>{confirmReq.title}</h3>
            <p style={{ margin: "0 0 18px", fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.55 }}>
              {confirmReq.description}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button className="btn" onClick={() => handleConfirmChoice(false)}>
                Cancelar
              </button>
              <button
                className={`btn ${confirmReq.danger ? "btn-danger" : "btn-primary"}`}
                onClick={() => handleConfirmChoice(true)}
                autoFocus
              >
                {confirmReq.confirmLabel || "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
