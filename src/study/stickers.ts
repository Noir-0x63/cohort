export interface LocalSticker {
  id: string;
  label: string;
  emoji: string;
}

export const LOCAL_STICKER_PACK: LocalSticker[] = [
  { id: "focus_on", label: "Modo foco", emoji: "🎯" },
  { id: "pomodoro_break", label: "Descanso", emoji: "☕" },
  { id: "eureka", label: "¡Eureka!", emoji: "💡" },
  { id: "notes_ok", label: "Anotado", emoji: "📝" },
  { id: "clap", label: "Bien hecho", emoji: "👏" },
  { id: "brain_power", label: "Repasando", emoji: "🧠" },
  { id: "question", label: "Duda", emoji: "❓" },
  { id: "gg", label: "Listo", emoji: "✅" },
];
