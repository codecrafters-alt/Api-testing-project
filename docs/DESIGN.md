---
name: Reliability Sentinel
colors:
  surface: '#10131a'
  surface-dim: '#10131a'
  surface-bright: '#363941'
  surface-container-lowest: '#0b0e15'
  surface-container-low: '#191b23'
  surface-container: '#1d2027'
  surface-container-high: '#272a31'
  surface-container-highest: '#32353c'
  on-surface: '#e1e2ec'
  on-surface-variant: '#c2c6d6'
  inverse-surface: '#e1e2ec'
  inverse-on-surface: '#2e3038'
  outline: '#8c909f'
  outline-variant: '#424754'
  surface-tint: '#adc6ff'
  primary: '#adc6ff'
  on-primary: '#002e6a'
  primary-container: '#4d8eff'
  on-primary-container: '#00285d'
  inverse-primary: '#005ac2'
  secondary: '#bcc7de'
  on-secondary: '#263143'
  secondary-container: '#3e495d'
  on-secondary-container: '#aeb9d0'
  tertiary: '#ffb786'
  on-tertiary: '#502400'
  tertiary-container: '#df7412'
  on-tertiary-container: '#461f00'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#d8e2ff'
  primary-fixed-dim: '#adc6ff'
  on-primary-fixed: '#001a42'
  on-primary-fixed-variant: '#004395'
  secondary-fixed: '#d8e3fb'
  secondary-fixed-dim: '#bcc7de'
  on-secondary-fixed: '#111c2d'
  on-secondary-fixed-variant: '#3c475a'
  tertiary-fixed: '#ffdcc6'
  tertiary-fixed-dim: '#ffb786'
  on-tertiary-fixed: '#311400'
  on-tertiary-fixed-variant: '#723600'
  background: '#10131a'
  on-background: '#e1e2ec'
  surface-variant: '#32353c'
  status-healthy: '#10b981'
  status-degraded: '#f59e0b'
  status-down: '#f43f5e'
  status-recovering: '#3b82f6'
  status-neutral: '#94a3b8'
  surface-background: '#020617'
  surface-card: '#0f172a'
  border-subtle: '#1e293b'
typography:
  headline-lg:
    fontFamily: Inter
    fontSize: 24px
    fontWeight: '600'
    lineHeight: 32px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Inter
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  headline-sm:
    fontFamily: Inter
    fontSize: 16px
    fontWeight: '600'
    lineHeight: 24px
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 20px
  body-sm:
    fontFamily: Inter
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 18px
  code-md:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '400'
    lineHeight: 20px
  label-caps:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: '700'
    lineHeight: 16px
    letterSpacing: 0.05em
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  sidebar-width: 240px
  container-max: 1440px
  gutter: 16px
  margin-page: 24px
  stack-compact: 8px
  stack-comfortable: 16px
---

## Brand & Style

The design system is engineered for **High-Density Observability**, prioritizing technical precision, rapid information retrieval, and developer trust. The brand personality is clinical, reliable, and authoritative—acting as a quiet but vigilant partner in system stability.

The aesthetic follows a **Modern Corporate / Minimalist** approach with a "Utility-First" philosophy:
- **High Information Density:** Maximizing screen real estate to show complex metrics without overwhelming the user.
- **Visual Hierarchy through Semantics:** Color is used sparingly and exclusively for status signaling.
- **Precision Engineering:** Sharp lines, subtle borders, and monospaced accents evoke the feeling of a high-performance terminal.
- **Glassmorphism Lite:** Subtle use of backdrop blurs on sticky headers and overlays to maintain context without sacrificing legibility.

## Colors

The palette is anchored in a deep **True Dark** environment to reduce eye strain during long incident response sessions. 

- **Reliability Blue (#3b82f6):** The primary action color, used for interactive elements and "Recovering" states to indicate active progress.
- **Semantic Logic:** Status colors follow the standard traffic light mental model but are tuned for high contrast against dark backgrounds.
- **Neutral/Surface:** We use a "Slate" and "Slate-Dark" scale for borders and secondary text to ensure the UI recedes, allowing the semantic status colors to "pop" only when attention is required.

## Typography

This design system utilizes a dual-font strategy to balance readability with technical context.

1.  **Inter:** Chosen for its exceptional legibility in data-heavy tables and dashboards. We use tighter tracking (letter-spacing) for headlines to maintain a compact, professional look.
2.  **JetBrains Mono:** Employed for all "System Data," including API paths, status codes, UUIDs, and raw metric values. This provides a clear visual distinction between UI labels and actual system output.

**Hierarchy Note:** Use `label-caps` for table headers and small category labels to create a structural "frame" for the data.

## Layout & Spacing

The layout uses a **Fixed-Fluid Hybrid** model. A persistent 240px sidebar anchors the navigation, while the main content area utilizes a 12-column fluid grid that caps at 1440px to prevent line-lengths from becoming unreadable on ultra-wide monitors.

- **Density:** We employ a tight spacing rhythm (8px base unit). Tables should use "compact" padding (8px-12px vertical) to maximize the number of visible rows.
- **Sidebars & Panels:** Use a sidebar-first navigation shell. For complex investigations (like AI Incident Analysis), use a right-aligned sliding drawer to maintain context of the main list.
- **Breakpoints:**
  - **Desktop (1024px+):** Full sidebar, multi-column KPI grids.
  - **Tablet (768px - 1023px):** Collapsed sidebar (icons only), 2-column KPI grids.
  - **Mobile (<767px):** Bottom navigation or hamburger drawer, single-column metrics, horizontally scrollable data tables.

## Elevation & Depth

In a dark, high-density UI, traditional shadows often create "muddiness." This design system uses **Tonal Layering** and **Subtle Borders** to define depth.

- **Level 0 (Background):** `#020617` (Deepest layer).
- **Level 1 (Cards/Sidebar):** `#0f172a` (Slightly lighter, used for containers).
- **Level 2 (Modals/Popovers):** `#1e293b` with a 1px border of `#334155`.
- **Accents:** Use 1px solid borders (`border-subtle`) instead of shadows to separate dashboard widgets. 
- **Active State:** Use a 2px left-border accent in Reliability Blue for active navigation items or selected table rows.

## Shapes

We use a **Soft (0.25rem)** roundedness level to maintain a professional, "tool-like" appearance. 

- **Components:** Buttons, Input fields, and Cards all use the base `rounded` (4px).
- **Status Pills:** Status badges use `rounded-full` to create a "pill" shape, making them instantly recognizable against the rectangular grid of the UI.
- **Icon Containers:** Small square containers for sidebar icons use the 4px radius to match the button language.

## Components

### Buttons
- **Primary:** Reliability Blue background, white text. No gradients.
- **Secondary:** Ghost style with `border-subtle` and a hover state that lightens the background slightly.
- **Destructive:** Rose-500 text with a transparent background; fills on hover.

### Status Badges
Every badge must include an icon + text.
- **Healthy:** Emerald-500 pulse dot + "Healthy" text.
- **Incident:** Rose-500 background (10% opacity) + Rose-500 text + "Down" text.

### Data Tables
- **Header:** Sticky, using `label-caps` typography with a subtle bottom border.
- **Rows:** Hover state changes background to `#1e293b`.
- **Cells:** Numeric data should be right-aligned and monospaced for easy vertical scanning.

### Input Fields
- Background matches the surface level below it, but with a 1px border.
- **Focus State:** 1px Reliability Blue border with a soft blue outer glow (2px blur).

### Charts (Recharts)
- Use a single stroke width (2px) for line charts.
- Fill area charts with a subtle gradient (10% opacity of the metric color to 0%).
- Tooltips should be themed to Level 2 elevation (dark background, light text).

### KPI Cards

- Large value in Inter (Medium), label in `label-caps`. 
- Include a mini-sparkline (simplified trend line) in the bottom right corner of the card to provide 24h context without needing to click through.

### Alerts

- Alert counts, active alerts, rule configuration, event history, and notification delivery status must come from the authenticated backend API, never mock production state.
- Preserve the existing dark, high-density panels and compact table layout. Use semantic severity and delivery-status colors, with explicit loading, retryable error, and empty states.
- Keep development-only simulation visibly labeled and tied to an owned active monitor; do not render simulation controls in production.

### Reports & Historical Analytics

- Reports use the existing dark, dense dashboard language: a report-generation panel, saved report preview, compact recent-report table, and bounded custom analytics.
- Show API performance metrics and charts from saved backend snapshots. Clearly distinguish no monitoring data from 0% availability; missing periods must not appear healthy.
- Incident Post-Mortems show the selected incident's persisted timeline, investigation, and monitoring evidence. SLO Compliance requires the user to enter an availability target; show `no_data`, `met`, or `missed` explicitly.
- Recent reports support search and type/status filtering. CSV/PDF export actions operate on the saved snapshot and the UI exposes export history.
- Preserve visible loading, retryable error, empty-period, and empty-report states. Do not use mock production metrics or client-generated report files.

### Settings & Account

- Keep the five existing Settings categories—General, Profile, Notifications, Monitoring, and Appearance—within the current dark observability shell.
- Display authenticated profile/account data and persisted user preferences; use explicit loading, save, retry, validation, and unsaved-change states rather than mock values.
- Notification controls must distinguish channel status from browser permission. Browser permission text reflects the browser API, and email status must distinguish server-disabled, unconfigured, and configured delivery.
- Theme and density controls apply document-level design tokens across the app. Compact density reduces dashboard/table spacing without hiding content; High Contrast raises surface, text, border, and status contrast.
- Manual-only refresh still loads initial data and keeps a visible manual refresh action; automatic modes poll at the selected cadence and clean up timers when changed or unmounted.