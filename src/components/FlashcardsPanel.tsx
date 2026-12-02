import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Shuffle,
  CheckCircle2,
  Edit3,
  Check,
} from "lucide-react";
import type * as Y from "yjs";
import type { FlashcardItem } from "../study/sync";
import { renderMarkdownWithLatex } from "./NotesEditor";

interface FlashcardsPanelProps {
  flashcards: Y.Array<FlashcardItem>;
  roomId: string;
}

export const FlashcardsPanel: React.FC<FlashcardsPanelProps> = ({ flashcards, roomId }) => {
  const storageKey = `study_mastered_${roomId}`;
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [order, setOrder] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");

  const [mastered, setMastered] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(storageKey) || "[]"));
    } catch {
      return new Set();
    }
  });

  useEffect(() => {
    const sync = () => {
      const list = flashcards.toArray();
      setCards(list);
      setOrder((prev) => {
        const ids = new Set(list.map((c) => c.id));
        const kept = prev.filter((id) => ids.has(id));
        const added = list.map((c) => c.id).filter((id) => !kept.includes(id));
        return [...kept, ...added];
      });
    };
    sync();
    flashcards.observe(sync);
    return () => flashcards.unobserve(sync);
  }, [flashcards]);

  const orderedCards = useMemo(() => {
    const byId = new Map(cards.map((c) => [c.id, c]));
    const full = order.map((id) => byId.get(id)).filter(Boolean) as FlashcardItem[];
    return onlyPending ? full.filter((c) => !mastered.has(c.id)) : full;
  }, [cards, order, onlyPending, mastered]);

  useEffect(() => {
    if (index >= orderedCards.length && orderedCards.length > 0) {
      setIndex(orderedCards.length - 1);
    }
  }, [orderedCards.length, index]);

  // Atajos de teclado: Espacio para voltear, ← / → para navegar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (editing) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.tagName === "BUTTON")
      ) {
        return;
      }
      if (orderedCards.length === 0) return;

      if (e.code === "Space") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => Math.max(0, i - 1));
        setFlipped(false);
      } else if (e.key === "ArrowRight") {
        setIndex((i) => Math.min(orderedCards.length - 1, i + 1));
        setFlipped(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [orderedCards.length, editing]);

  const toggleMastered = (cardId: string) => {
    setMastered((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId);
      else next.add(cardId);
      localStorage.setItem(storageKey, JSON.stringify(Array.from(next)));
      return next;
    });
  };

  const shuffleOrder = () => {
    setOrder((prev) => {
      const copy = [...prev];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    });
    setIndex(0);
    setFlipped(false);
  };

  const addCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) return;
    flashcards.push([{ id: crypto.randomUUID(), front: front.trim(), back: back.trim() }]);
    setFront("");
    setBack("");
  };

  const current = orderedCards[index];
  const masteredCount = cards.filter((c) => mastered.has(c.id)).length;
  const pct = cards.length > 0 ? Math.round((masteredCount / cards.length) * 100) : 0;

  const saveEdit = () => {
    if (!current || !editFront.trim() || !editBack.trim()) return;
    const rawIdx = flashcards.toArray().findIndex((c) => c.id === current.id);
    if (rawIdx >= 0) {
      flashcards.doc?.transact(() => {
        flashcards.delete(rawIdx, 1);
        flashcards.insert(rawIdx, [
          { ...current, front: editFront.trim(), back: editBack.trim() },
        ]);
      });
    }
    setEditing(false);
  };

  const deleteCurrent = () => {
    if (!current) return;
    const rawIdx = flashcards.toArray().findIndex((c) => c.id === current.id);
    if (rawIdx >= 0) flashcards.delete(rawIdx, 1);
    setFlipped(false);
    setEditing(false);
  };

  return (
    <div
      className="flashcards-shell"
      style={{
        height: "100%",
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px 24px 80px",
        gap: 18,
      }}
    >
      {cards.length > 0 && (
        <div style={{ width: "100%", maxWidth: 540 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
              fontSize: 12.5,
              color: "var(--text-secondary)",
            }}
          >
            <span>
              Dominadas: <strong>{masteredCount}</strong> / {cards.length} ({pct}%)
            </span>
            <div style={{ display: "flex", gap: 6 }}>
              <button
                className={`btn ${onlyPending ? "btn-active" : ""}`}
                style={{ padding: "4px 9px", fontSize: 12 }}
                onClick={() => {
                  setOnlyPending((v) => !v);
                  setIndex(0);
                  setFlipped(false);
                }}
              >
                Solo por repasar
              </button>
              <button
                className="btn"
                style={{ padding: "4px 9px", fontSize: 12 }}
                onClick={shuffleOrder}
                title="Mezclar orden"
              >
                <Shuffle size={13} /> Mezclar
              </button>
            </div>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {current ? (
        <div style={{ width: "100%", maxWidth: 540 }}>
          {editing ? (
            <div
              className="glass-panel"
              style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}
            >
              <textarea
                className="input"
                rows={3}
                value={editFront}
                onChange={(e) => setEditFront(e.target.value)}
                placeholder="Frente (soporta Markdown y $LaTeX$)"
              />
              <textarea
                className="input"
                rows={3}
                value={editBack}
                onChange={(e) => setEditBack(e.target.value)}
                placeholder="Reverso (soporta Markdown y $LaTeX$)"
              />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button className="btn" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
                <button className="btn btn-primary" onClick={saveEdit}>
                  <Check size={14} /> Guardar
                </button>
              </div>
            </div>
          ) : (
            <div
              onClick={() => setFlipped((f) => !f)}
              className="glass-panel flashcard"
              style={{
                minHeight: 220,
                padding: 28,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                cursor: "pointer",
                userSelect: "none",
                borderColor: mastered.has(current.id)
                  ? "rgba(168, 192, 176, 0.45)"
                  : undefined,
              }}
            >
              <span style={{ fontSize: 11, color: "var(--text-secondary)", marginBottom: 10 }}>
                {flipped ? "RESPUESTA" : "PREGUNTA"} ({index + 1} / {orderedCards.length}) · Espacio
                para voltear
              </span>
              <div
                className="notes-preview"
                style={{ padding: 0, height: "auto", fontSize: 17 }}
                dangerouslySetInnerHTML={{
                  __html: renderMarkdownWithLatex(flipped ? current.back : current.front),
                }}
              />
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: 12,
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <button
              className="btn"
              disabled={index <= 0}
              onClick={() => {
                setIndex((i) => Math.max(0, i - 1));
                setFlipped(false);
              }}
            >
              <ChevronLeft size={15} /> Anterior
            </button>
            <div style={{ display: "flex", gap: 6 }}>
              <button className="btn" onClick={() => setFlipped((f) => !f)}>
                <RotateCw size={14} /> Voltear
              </button>
              <button
                className={`btn ${mastered.has(current.id) ? "btn-active" : ""}`}
                onClick={() => toggleMastered(current.id)}
                title="Marcar progreso local"
              >
                <CheckCircle2 size={14} />{" "}
                {mastered.has(current.id) ? "Dominada" : "Marcar dominada"}
              </button>
              <button
                className="btn btn-icon"
                onClick={() => {
                  setEditFront(current.front);
                  setEditBack(current.back);
                  setEditing(true);
                }}
                title="Editar tarjeta"
              >
                <Edit3 size={14} />
              </button>
              <button
                className="btn btn-icon btn-danger"
                onClick={deleteCurrent}
                title="Eliminar tarjeta"
              >
                <Trash2 size={14} />
              </button>
            </div>
            <button
              className="btn"
              disabled={index >= orderedCards.length - 1}
              onClick={() => {
                setIndex((i) => Math.min(orderedCards.length - 1, i + 1));
                setFlipped(false);
              }}
            >
              Siguiente <ChevronRight size={15} />
            </button>
          </div>
        </div>
      ) : (
        <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>
          {cards.length === 0
            ? "El mazo está vacío. Agrega la primera tarjeta abajo."
            : "¡Dominaste todas las tarjetas! Desactiva el filtro para repasar de nuevo."}
        </p>
      )}

      <form
        onSubmit={addCard}
        className="glass-panel"
        style={{
          width: "100%",
          maxWidth: 540,
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 8,
        }}
      >
        <input
          className="input"
          placeholder="Frente (soporta Markdown y $LaTeX$)"
          value={front}
          onChange={(e) => setFront(e.target.value)}
        />
        <input
          className="input"
          placeholder="Reverso (respuesta)"
          value={back}
          onChange={(e) => setBack(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          <Plus size={15} /> Agregar al mazo compartido
        </button>
      </form>
    </div>
  );
};
