import React, { useCallback, useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import {
  Pencil,
  Highlighter,
  Eraser,
  Trash2,
  MousePointer,
  Undo2,
  Redo2,
  Square,
  Circle,
  Minus,
  ArrowUpRight,
  Type,
  Hand,
  Grid3x3,
  Download,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { StrokePoint, WhiteboardItem, WhiteboardItemType } from "../study/sync";
import type { ReconnectingSocket } from "../study/wsClient";
import { useToast } from "./ToastProvider";

interface WhiteboardProps {
  strokes: Y.Array<WhiteboardItem>;
  ws: ReconnectingSocket;
  roomId: string;
}

interface RemoteCursor {
  userId: string;
  username: string;
  x: number;
  y: number;
  updatedAt: number;
}

type ToolMode = WhiteboardItemType | "eraser" | "laser" | "pan";
type BgPattern = "plain" | "dots" | "grid";

const COLORS = ["#f7f7f8", "#c9c9cd", "#9b9ba1", "#717178", "#4a4a50", "#2a2a2f"];

function distToSegment(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestItem(item: WhiteboardItem, pt: StrokePoint, radius: number): boolean {
  const pts = item.points;
  if (!pts || pts.length === 0) return false;

  if (item.kind === "text") {
    const p0 = pts[0];
    const approxWidth = Math.max(40, (item.text?.length || 1) * Math.max(8, item.width * 3));
    const approxHeight = Math.max(18, item.width * 5);
    return (
      pt.x >= p0.x - radius &&
      pt.x <= p0.x + approxWidth + radius &&
      pt.y >= p0.y - approxHeight - radius &&
      pt.y <= p0.y + radius
    );
  }

  if (item.kind === "pen" || item.kind === "highlighter") {
    if (pts.length === 1) return Math.hypot(pts[0].x - pt.x, pts[0].y - pt.y) < radius;
    for (let i = 1; i < pts.length; i++) {
      if (distToSegment(pt, pts[i - 1], pts[i]) < radius + item.width / 2) return true;
    }
    return false;
  }

  const a = pts[0];
  const b = pts[pts.length - 1];

  if (item.kind === "line" || item.kind === "arrow") {
    return distToSegment(pt, a, b) < radius + item.width / 2;
  }

  if (item.kind === "rect") {
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const tl = { x: minX, y: minY };
    const tr = { x: maxX, y: minY };
    const br = { x: maxX, y: maxY };
    const bl = { x: minX, y: maxY };
    return (
      distToSegment(pt, tl, tr) < radius ||
      distToSegment(pt, tr, br) < radius ||
      distToSegment(pt, br, bl) < radius ||
      distToSegment(pt, bl, tl) < radius
    );
  }

  if (item.kind === "ellipse") {
    const rx = Math.max(1, Math.abs(b.x - a.x) / 2);
    const ry = Math.max(1, Math.abs(b.y - a.y) / 2);
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2;
    const norm = Math.hypot((pt.x - cx) / rx, (pt.y - cy) / ry);
    const tol = radius / Math.min(rx, ry);
    return Math.abs(norm - 1) <= Math.max(0.15, tol);
  }

  return false;
}

export const Whiteboard: React.FC<WhiteboardProps> = ({ strokes, ws, roomId }) => {
  const { confirm, toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const undoManagerRef = useRef<Y.UndoManager | null>(null);

  const [tool, setTool] = useState<ToolMode>("pen");
  const [color, setColor] = useState(COLORS[1]);
  const [width, setWidth] = useState(3);
  const [bgPattern, setBgPattern] = useState<BgPattern>("dots");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Viewport pan & zoom (coordenadas lógicas consistentes entre pantallas)
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;

  const [spacePressed, setSpacePressed] = useState(false);
  const panStartRef = useRef<{ sx: number; sy: number; vx: number; vy: number } | null>(null);
  const draftRef = useRef<WhiteboardItem | null>(null);

  // Cursor local solo para borrador o láser propio
  const [localCursor, setLocalCursor] = useState<{ sx: number; sy: number } | null>(null);
  const [remoteCursors, setRemoteCursors] = useState<Map<string, RemoteCursor>>(new Map());
  const lastLaserSent = useRef(0);

  // Editor de texto inline sobre el lienzo
  const [textDraft, setTextDraft] = useState<{
    wx: number;
    wy: number;
    sx: number;
    sy: number;
    value: string;
  } | null>(null);

  // Inicializar Y.UndoManager
  useEffect(() => {
    const um = new Y.UndoManager(strokes, { captureTimeout: 350 });
    undoManagerRef.current = um;

    const updateFlags = () => {
      setCanUndo(um.undoStack.length > 0);
      setCanRedo(um.redoStack.length > 0);
    };
    updateFlags();
    um.on("stack-item-added", updateFlags);
    um.on("stack-item-popped", updateFlags);
    um.on("stack-cleared", updateFlags);

    return () => {
      um.destroy();
      undoManagerRef.current = null;
    };
  }, [strokes]);

  // Atajos de teclado: Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Space para pan
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) undoManagerRef.current?.redo();
        else undoManagerRef.current?.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        undoManagerRef.current?.redo();
        return;
      }
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpacePressed(false);
    };
    const onBlur = () => {
      setSpacePressed(false);
      panStartRef.current = null;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Zoom con rueda de ratón (listener nativo non-passive para poder prevenir scroll)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      setView((prev) => {
        const nextZoom = Math.max(0.25, Math.min(4, prev.zoom * factor));
        const scaleChange = nextZoom / prev.zoom;
        return {
          zoom: nextZoom,
          x: sx - (sx - prev.x) * scaleChange,
          y: sy - (sy - prev.y) * scaleChange,
        };
      });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const screenToWorld = (sx: number, sy: number): StrokePoint => {
    const v = viewRef.current;
    return {
      x: (sx - v.x) / v.zoom,
      y: (sy - v.y) / v.zoom,
    };
  };

  const drawItem = (ctx: CanvasRenderingContext2D, item: WhiteboardItem) => {
    const pts = item.points;
    if (!pts || pts.length === 0) return;

    ctx.save();
    ctx.globalAlpha = item.opacity ?? 1;
    ctx.strokeStyle = item.color;
    ctx.fillStyle = item.color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (item.kind === "text" && item.text) {
      ctx.font = `500 ${Math.max(14, item.width * 5)}px Inter, system-ui, sans-serif`;
      ctx.fillText(item.text, pts[0].x, pts[0].y);
      ctx.restore();
      return;
    }

    if (item.kind === "pen" || item.kind === "highlighter") {
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, item.width / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        for (let i = 1; i < pts.length; i++) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          const midX = (p0.x + p1.x) / 2;
          const midY = (p0.y + p1.y) / 2;
          const pressure = p1.p && p1.p > 0 ? 0.5 + p1.p * 0.9 : 1;
          ctx.lineWidth =
            item.kind === "highlighter" ? item.width * 5 : Math.max(1, item.width * pressure);
          ctx.beginPath();
          if (i === 1) {
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(midX, midY);
          } else {
            const prevMidX = (pts[i - 2].x + p0.x) / 2;
            const prevMidY = (pts[i - 2].y + p0.y) / 2;
            ctx.moveTo(prevMidX, prevMidY);
            ctx.quadraticCurveTo(p0.x, p0.y, midX, midY);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
      return;
    }

    const start = pts[0];
    const end = pts[pts.length - 1];
    ctx.lineWidth = item.width;

    if (item.kind === "line") {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    } else if (item.kind === "rect") {
      ctx.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y);
    } else if (item.kind === "ellipse") {
      const rx = Math.abs(end.x - start.x) / 2;
      const ry = Math.abs(end.y - start.y) / 2;
      const cx = (start.x + end.x) / 2;
      const cy = (start.y + end.y) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (item.kind === "arrow") {
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const headLen = Math.max(12, item.width * 4);
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(
        end.x - headLen * Math.cos(angle - Math.PI / 6),
        end.y - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(end.x, end.y);
      ctx.lineTo(
        end.x - headLen * Math.cos(angle + Math.PI / 6),
        end.y - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    }

    ctx.restore();
  };

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const v = viewRef.current;
    ctx.translate(v.x, v.y);
    ctx.scale(v.zoom, v.zoom);

    for (const item of strokes.toArray()) {
      drawItem(ctx, item);
    }

    if (draftRef.current) {
      drawItem(ctx, draftRef.current);
    }

    ctx.restore();
  }, [strokes]);

  // Suscripción a cambios Yjs y resize (separada de pan/zoom)
  useEffect(() => {
    renderCanvas();
    const observer = () => renderCanvas();
    strokes.observe(observer);
    window.addEventListener("resize", renderCanvas);
    return () => {
      strokes.unobserve(observer);
      window.removeEventListener("resize", renderCanvas);
    };
  }, [strokes, renderCanvas]);

  // Redibujar cuando cambia el viewport (pan/zoom)
  useEffect(() => {
    renderCanvas();
  }, [view, renderCanvas]);

  // Punteros láser remotos
  useEffect(() => {
    const unsub = ws.onMessage((msg) => {
      if (msg.type === "cursor" && msg.roomId === roomId) {
        setRemoteCursors((prev) => {
          const next = new Map(prev);
          next.set(msg.fromUserId, {
            userId: msg.fromUserId,
            username: msg.fromUsername || "Par",
            x: msg.x,
            y: msg.y,
            updatedAt: Date.now(),
          });
          return next;
        });
      }
    });
    const prune = window.setInterval(() => {
      const now = Date.now();
      setRemoteCursors((prev) => {
        let changed = false;
        const next = new Map(prev);
        for (const [k, v] of next.entries()) {
          if (now - v.updatedAt > 2000) {
            next.delete(k);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 500);
    return () => {
      unsub();
      window.clearInterval(prune);
    };
  }, [ws, roomId]);

  const eraseAtWorld = (pt: StrokePoint) => {
    const radius = 16 / viewRef.current.zoom;
    const list = strokes.toArray();
    for (let i = list.length - 1; i >= 0; i--) {
      if (hitTestItem(list[i], pt, radius)) {
        strokes.delete(i, 1);
        break;
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    // Pan con botón medio, herramienta Mano o Espacio presionado
    if (tool === "pan" || spacePressed || e.button === 1) {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      panStartRef.current = { sx, sy, vx: viewRef.current.x, vy: viewRef.current.y };
      return;
    }

    if (e.button !== 0) return;

    const worldPt = screenToWorld(sx, sy);
    worldPt.p = e.pointerType === "pen" ? e.pressure : 0.5;

    if (tool === "text") {
      setTextDraft({ wx: worldPt.x, wy: worldPt.y, sx, sy, value: "" });
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (tool === "eraser") {
      eraseAtWorld(worldPt);
      return;
    }

    if (tool === "laser") return;

    draftRef.current = {
      id: crypto.randomUUID(),
      kind: tool,
      points: [worldPt],
      color,
      width,
      opacity: tool === "highlighter" ? 0.3 : 1,
    };
    renderCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (tool === "eraser" || tool === "laser") {
      setLocalCursor({ sx, sy });
    }

    const panStart = panStartRef.current;
    if (panStart) {
      // Capturar valores antes de setView para evitar referencias nulas en el batching de React 18
      const nextX = panStart.vx + (sx - panStart.sx);
      const nextY = panStart.vy + (sy - panStart.sy);
      setView((prev) => ({
        ...prev,
        x: nextX,
        y: nextY,
      }));
      return;
    }

    const worldPt = screenToWorld(sx, sy);
    worldPt.p = e.pointerType === "pen" ? e.pressure : 0.5;

    if (tool === "laser") {
      const now = Date.now();
      if (now - lastLaserSent.current > 40) {
        lastLaserSent.current = now;
        ws.send({ type: "cursor", roomId, x: worldPt.x, y: worldPt.y });
      }
      return;
    }

    if (tool === "eraser" && e.buttons === 1) {
      eraseAtWorld(worldPt);
      return;
    }

    if (draftRef.current) {
      const kind = draftRef.current.kind;
      if (kind === "pen" || kind === "highlighter") {
        if (e.shiftKey) {
          draftRef.current.points = [draftRef.current.points[0], worldPt];
        } else {
          draftRef.current.points.push(worldPt);
        }
      } else {
        let finalPt = worldPt;
        if (e.shiftKey) {
          const p0 = draftRef.current.points[0];
          const dx = worldPt.x - p0.x;
          const dy = worldPt.y - p0.y;
          const size = Math.max(Math.abs(dx), Math.abs(dy));
          finalPt = { x: p0.x + Math.sign(dx || 1) * size, y: p0.y + Math.sign(dy || 1) * size };
        }
        draftRef.current.points = [draftRef.current.points[0], finalPt];
      }
      renderCanvas();
    }
  };

  const finishPointerGesture = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }
    panStartRef.current = null;
    if (draftRef.current) {
      if (draftRef.current.points.length >= 1) {
        strokes.push([draftRef.current]);
      }
      draftRef.current = null;
      renderCanvas();
    }
  };

  const commitTextDraft = () => {
    if (textDraft && textDraft.value.trim()) {
      strokes.push([
        {
          id: crypto.randomUUID(),
          kind: "text",
          points: [{ x: textDraft.wx, y: textDraft.wy }],
          color,
          width,
          text: textDraft.value.trim(),
        },
      ]);
    }
    setTextDraft(null);
  };

  const handleExportPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement("a");
    link.download = `pizarra-${new Date().toISOString().slice(0, 16)}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
    toast("Pizarra exportada como PNG", "success");
  };

  const handleClearCanvas = async () => {
    if (strokes.length === 0) return;
    const ok = await confirm({
      title: "Limpiar pizarra",
      description:
        "Se borrarán todos los trazos visibles para la sala. Puedes revertirlo con Ctrl+Z.",
      confirmLabel: "Limpiar todo",
      danger: true,
    });
    if (ok) {
      strokes.delete(0, strokes.length);
    }
  };

  const bgClass =
    bgPattern === "dots"
      ? "whiteboard-bg-dots"
      : bgPattern === "grid"
      ? "whiteboard-bg-grid"
      : "";

  const bgStep = (bgPattern === "grid" ? 28 : 24) * view.zoom;
  const bgStyle: React.CSSProperties =
    bgPattern === "plain"
      ? {}
      : {
          backgroundPosition: `${view.x}px ${view.y}px`,
          backgroundSize: `${bgStep}px ${bgStep}px`,
        };

  const cursorStyle =
    panStartRef.current
      ? "grabbing"
      : tool === "pan" || spacePressed
      ? "grab"
      : tool === "eraser" || tool === "laser"
      ? "none"
      : tool === "text"
      ? "text"
      : "crosshair";

  return (
    <div className={`whiteboard-container ${bgClass}`} style={bgStyle}>
      <canvas
        ref={canvasRef}
        className="whiteboard-canvas"
        style={{ cursor: cursorStyle }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerGesture}
        onPointerCancel={finishPointerGesture}
        onLostPointerCapture={() => {
          panStartRef.current = null;
        }}
        onPointerLeave={() => setLocalCursor(null)}
      />

      {/* Input inline para texto */}
      {textDraft && (
        <input
          autoFocus
          className="input"
          style={{
            position: "absolute",
            left: textDraft.sx,
            top: textDraft.sy - 16,
            width: 220,
            background: "rgba(17, 19, 24, 0.94)",
            zIndex: 25,
          }}
          placeholder="Escribe y presiona Enter..."
          value={textDraft.value}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitTextDraft();
            if (e.key === "Escape") setTextDraft(null);
          }}
          onBlur={commitTextDraft}
        />
      )}

      {/* Cursor visual local para borrador o láser propio */}
      {localCursor && tool === "eraser" && (
        <div
          style={{
            position: "absolute",
            left: localCursor.sx,
            top: localCursor.sy,
            width: 32,
            height: 32,
            borderRadius: "50%",
            border: "1.5px dashed rgba(255,255,255,0.7)",
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
          }}
        />
      )}
      {localCursor && tool === "laser" && (
        <div
          style={{
            position: "absolute",
            left: localCursor.sx,
            top: localCursor.sy,
            width: 11,
            height: 11,
            borderRadius: "50%",
            background: "#ffffff",
            boxShadow: "0 0 14px rgba(255, 255, 255, 0.9), 0 0 34px rgba(255, 255, 255, 0.35)",
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
          }}
        />
      )}

      {/* Punteros láser remotos */}
      {Array.from(remoteCursors.values()).map((c) => {
        const sx = c.x * view.zoom + view.x;
        const sy = c.y * view.zoom + view.y;
        return (
          <div
            key={c.userId}
            style={{
              position: "absolute",
              left: sx,
              top: sy,
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
              display: "flex",
              alignItems: "center",
              gap: 5,
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: "50%",
                background: "#ffffff",
                boxShadow: "0 0 12px rgba(255, 255, 255, 0.8)",
              }}
            />
            <span
              style={{
                fontSize: 11,
                background: "rgba(0,0,0,0.72)",
                padding: "2px 6px",
                borderRadius: 6,
              }}
            >
              {c.username}
            </span>
          </div>
        );
      })}

      {/* Controles de Zoom y Fondo */}
      <div className="glass-panel floating-zoom toolbar-autohide">
        <button
          className="btn btn-icon btn-ghost"
          onClick={() => setView((v) => ({ ...v, zoom: Math.max(0.25, v.zoom / 1.2) }))}
          title="Alejar"
        >
          <ZoomOut size={14} />
        </button>
        <button
          className="btn btn-ghost"
          style={{ padding: "4px 6px", fontSize: 11.5, fontFamily: "var(--font-mono)" }}
          onClick={() => setView({ x: 0, y: 0, zoom: 1 })}
          title="Restablecer vista (100%)"
        >
          {Math.round(view.zoom * 100)}%
        </button>
        <button
          className="btn btn-icon btn-ghost"
          onClick={() => setView((v) => ({ ...v, zoom: Math.min(4, v.zoom * 1.2) }))}
          title="Acercar"
        >
          <ZoomIn size={14} />
        </button>
        <div className="divider-v" />
        <button
          className="btn btn-icon btn-ghost"
          onClick={() =>
            setBgPattern((p) => (p === "dots" ? "grid" : p === "grid" ? "plain" : "dots"))
          }
          title={`Fondo: ${bgPattern}`}
        >
          <Grid3x3 size={14} />
        </button>
        <button className="btn btn-icon btn-ghost" onClick={handleExportPng} title="Exportar PNG">
          <Download size={14} />
        </button>
      </div>

      {/* Barra flotante principal */}
      <div className="glass-panel floating-toolbar toolbar-autohide">
        <button
          className="btn btn-icon"
          disabled={!canUndo}
          onClick={() => undoManagerRef.current?.undo()}
          title="Deshacer (Ctrl+Z)"
        >
          <Undo2 size={14} />
        </button>
        <button
          className="btn btn-icon"
          disabled={!canRedo}
          onClick={() => undoManagerRef.current?.redo()}
          title="Rehacer (Ctrl+Y)"
        >
          <Redo2 size={14} />
        </button>

        <div className="divider-v" />

        <button
          className={`btn btn-icon ${tool === "pen" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("pen");
            setLocalCursor(null);
          }}
          title="Lápiz (Shift para línea recta)"
        >
          <Pencil size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "highlighter" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("highlighter");
            setLocalCursor(null);
          }}
          title="Resaltador"
        >
          <Highlighter size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "line" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("line");
            setLocalCursor(null);
          }}
          title="Línea"
        >
          <Minus size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "arrow" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("arrow");
            setLocalCursor(null);
          }}
          title="Flecha"
        >
          <ArrowUpRight size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "rect" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("rect");
            setLocalCursor(null);
          }}
          title="Rectángulo (Shift = cuadrado)"
        >
          <Square size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "ellipse" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("ellipse");
            setLocalCursor(null);
          }}
          title="Elipse (Shift = círculo)"
        >
          <Circle size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "text" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("text");
            setLocalCursor(null);
          }}
          title="Texto"
        >
          <Type size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "eraser" ? "btn-active" : ""}`}
          onClick={() => setTool("eraser")}
          title="Borrador"
        >
          <Eraser size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "laser" ? "btn-active" : ""}`}
          onClick={() => setTool("laser")}
          title="Puntero láser"
        >
          <MousePointer size={14} />
        </button>
        <button
          className={`btn btn-icon ${tool === "pan" ? "btn-active" : ""}`}
          onClick={() => {
            setTool("pan");
            setLocalCursor(null);
          }}
          title="Mover lienzo (o mantén Espacio)"
        >
          <Hand size={14} />
        </button>

        <div className="divider-v" />

        {COLORS.map((c) => (
          <button
            key={c}
            onClick={() => {
              setColor(c);
              if (tool === "eraser" || tool === "pan" || tool === "laser") {
                setTool("pen");
                setLocalCursor(null);
              }
            }}
            style={{
              width: 17,
              height: 17,
              borderRadius: "50%",
              border: color === c ? "2px solid #fff" : "1px solid rgba(255,255,255,0.22)",
              background: c,
              cursor: "pointer",
              flexShrink: 0,
            }}
            aria-label={`Color ${c}`}
          />
        ))}

        <select
          value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
          style={{
            background: "transparent",
            border: "var(--glass-border)",
            borderRadius: 6,
            padding: "3px 5px",
            fontSize: 11.5,
          }}
        >
          <option value={2}>Fino</option>
          <option value={3}>Medio</option>
          <option value={6}>Grueso</option>
        </select>

        <button
          className="btn btn-icon btn-danger"
          onClick={handleClearCanvas}
          title="Limpiar pizarra"
        >
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
};
