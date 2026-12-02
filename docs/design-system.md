# Design System — Carbon Monochrome

Visual layer of Cohort: a monochromatic palette on carbon black, retained
glassmorphism and a unified motion system.

## 1. Palette

Defined as CSS custom properties in `src/styles/theme.css`.

| Token | Value | Usage |
|---|---|---|
| `--carbon-950` | `#08090a` | base canvas |
| `--carbon-900/850/800` | `#0b0c0e` → `#131417` | surfaces and elevation |
| `--bg-canvas` | `var(--carbon-950)` | global background |
| `--text-primary` | `#f3f3f5` | primary ink |
| `--text-secondary` | `#a2a2a8` | metadata |
| `--text-muted` | `#6c6c73` | placeholders and disabled states |
| `--accent` | `#ededef` | monochrome accent (formerly `#7c9aff`) |
| `--accent-soft` | `rgba(255,255,255,.085)` | active-state fills |
| `--line` / `--line-strong` | white 7.5% / 14% | hairlines and dividers |

Semantic signals (`--danger`, `--success`, `--warning`) are deliberately
**desaturated** and used only for discrete indicators (toasts, connection state,
voice pills). All structural surfaces are achromatic.

## 2. Glassmorphism

Glass is retained on neutral smoked surfaces:

```css
--glass-bg: rgba(20,21,24,.55);
--glass-blur: blur(22px) saturate(150%);
--glass-highlight: inset 0 1px 0 rgba(255,255,255,.055);
--glass-shadow: 0 1px 0 rgba(255,255,255,.03), 0 18px 44px -16px rgba(0,0,0,.75);
```

`.glass-panel` combines tint, blur, hairline, inner highlight and layered shadow.
`.auth-card` adds a masked gradient border, and `.lobby-shell` renders slow ambient
halos with `::before`/`::after`.

## 3. Motion

Tokens:

```css
--ease-out-expo: cubic-bezier(.16,1,.3,1);
--ease-spring:   cubic-bezier(.34,1.56,.64,1);
--dur-1..5: 120ms / 200ms / 320ms / 520ms / 760ms;
```

| Interaction | Effect |
|---|---|
| Buttons | 1 px lift, sheen sweep (`sr-sheen`), press to `scale(.965)`, icon `scale(1.08)` |
| Primary button | white-to-gray gradient, black ink, hover glow |
| Inputs | border, background and a 3 px focus ring |
| Room cards | staggered entrance, 3 px lift, radial halo |
| Modals | blurred fading backdrop; card `scale(.94)→1` with spring |
| Popovers | `sr-scale-in` with `transform-origin: bottom` |
| Toasts | drop-in from the top, centered, isolated pointer events |
| Chat | each message enters with `sr-rise-in`; drawer uses `sr-slide-in-right` |
| Typing indicator | three dots animated with `sr-typing` |
| Voice | pill with a pulsing ring while speaking |
| Whiteboard | swatches `scale(1.22)` on hover; white laser with glow |
| Pomodoro | elevated hover state and shadow |
| Progress | expo fill transition with glow |

Accessibility: `@media (prefers-reduced-motion: reduce)` disables animations and
transitions while preserving final states.

### Implementation note: containing blocks

Animations on containers that include `position: fixed` descendants
(`.lobby-shell`, `.chat-drawer`) end in `transform: none` or animate opacity only.
A persistent `filter`/`transform` would turn the ancestor into a containing block and
break modal centering and the lightbox. For the same reason, elements centered with a
static transform (floating toolbar, PDF pins) are never animated by keyframes that
write `transform`; centering uses layout (`margin-inline: auto`).

## 4. Typography

`Inter` → `SF Pro Text` → `system-ui`. Headings use `letter-spacing: -0.02em`, body
text `-0.005em`, and monospace (`JetBrains Mono` / `SF Mono`) for notes and the timer.

## 5. Evidence

Screenshots in `docs/ui/`:

- `auth.png`, `lobby.png`, `room-whiteboard.png`, `room-chat.png`,
  `flashcards.png`, `profile-modal.png`.
