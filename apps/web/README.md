# Trace Harbor web foundation

Run `npm ci` and `npm run dev` from the workspace root. `npm run check` runs lint, strict typecheck, offline component tests and the production build.

The app currently renders a boot-only message. Product screens begin at M3. Shared primitives are under src/components/ui; confidence displays under src/components/confidence; adapted registry charts under src/components/evilcharts. See the root README, DESIGN.md and docs/M0_REPORT.md.

Fonts bundle locally. Keep Slush spacing tokens in mind: `--spacing-8` is 8px, not Tailwind's conventional 32px. The retained registry components use explicit lengths to avoid this collision. Never introduce dark mode, gradients, shadows, alternate animation libraries or raw charts outside the EvilCharts adaptations.
