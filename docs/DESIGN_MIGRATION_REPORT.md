# Design migration before M4

Date: 2026-12-27. Scope: user-requested dark style migration and rotating 3D particle brain. One agent. M4 remains unaccepted; completed milestones remain **5/10 (M-1 through M3)**.

## Result

- Replaced root DESIGN.md with the supplied dark reference, adapted explicitly for Trace Harbor. Updated conflicting visual references in AGENTS.md and recorded decisions. The invalid reference color `#15846` is normalized to `#15846e`.
- Black canvas, white/silver text, violet primary action, amber labels, local Inter at 400 for headings and 200 for marketing body. Removed Antonio. Borderless editorial feature sections replace the colored card grid; navigation, sign-in, status, dashboard, dialogs, confidence components and existing data views share the new visual tokens.
- Original **3D particle brain** in the hero: folded hemispheres, a smaller lower lobe and stem, perspective, depth ordering, depth-dependent size/opacity and slow rotation. Canvas 2D renders XYZ geometry; GSAP drives the clock. It is decorative, not engine output, and uses no external model or WebGL library.
- Rendering caps: 4,200 particles on desktop, 1,400 on narrow canvases, DPR 2, 30fps. Pauses when hidden, offscreen or unfocused; cleans up on navigation. System/app reduced motion draws a static brain. A local WebP preserves the visual when Canvas 2D is unavailable.
- Confidence labels, shapes, line patterns, zero counts, engine values and attribution remain intact. No API, ETL, authentication, job lifecycle or upstream engine changes.

## Verification

- `npm run check` passed: generated-contract drift, frontend/browser lint and TypeScript, **43 unit tests**, production build (including both EvilCharts variants).
- `npm run test:browser` passed: **19 Chromium tests**. The existing 16 M3 acceptance checks remain green; three new tests cover actual particle drawing/pixel changes, offscreen/blur/hidden pause and resume, cleanup on navigation, system/app reduced motion and local image fallback.
- Landing, Status and Overview were checked at **320, 375, 768, 1366 and 1440px**. Axe WCAG 2/2.1 AA scans at 320 and 1366px reported **zero violations** in those views. No horizontal page overflow or clipped hero headline; local font requests only.
- The dashboard confidence region ends at approximately **743px** in the 1366×768 viewport. Real fixture counts and provenance remain unchanged.
- Visually inspected the 3D brain at different rotation angles and on mobile, plus the desktop composition. The saved WebP was regenerated from the final geometry.
- Local frontend and proxied API health return HTTP 200. CI-equivalent checks ran locally; no remote Actions run is claimed.

Browser exploration also inspected sign-in, delete confirmation and the existing map, hotpaths, history, explorer and brief using a real saved-fixture session. This is a visual check, not acceptance of later milestones. Temporary accounts were removed. Captures are under `.local/dark-design/`; automated responsive captures are under `.local/browser-results/`.

## Skill use and review

- **build-awwwards-quality-sites:** applied before visual implementation; used an explicit composition, type hierarchy, original hero imagery, responsive inspection and reduced-motion alternatives. The user-supplied design overrides generic skill recommendations. The user explicitly authorized the procedural brain; no unrelated imagery or libraries were introduced.
- **improve-codebase-architecture:** surveyed web-layer code only. Chose a single visual contract and an isolated hero rendering lifecycle. Removed the separate M3 override stylesheet. No automatic cross-cutting backend rewrite. Missing companion skills were not installed. Architecture report: `/tmp/architecture-review-dark-design-20261227-152516.html`.
- **code-review — Standards:** reviewed the changed visual sources, primitives, canvas lifecycle and tests against root AGENTS.md/DESIGN.md. Resolved stale light palette usage, the React Flow 13 prop mismatch, violet badge fills that competed with actions, and animation clock jumps after pausing. No remaining blocking findings for this scope.
- **code-review — Spec:** verified dark surfaces, type weights, one primary landing action, original rotating 3D brain, accessible confidence, responsive layout and preserved job/overview behavior. The permitted Inter fallback and functional graph/focus strokes are documented. No remaining blocking findings for this scope.

Reviews were performed by the single agent requested by the user. No plugin/skill reinstall, delegation, commit, push or deployment. Local browser automation supplied actual web evidence; no Android device testing or remote CI run is claimed.

## Limits and next milestone

Existing production-build warnings remain: the entry bundle is about 503KB before gzip and a dependency's `use no memo` directive produces a bundler warning. They are tracked for M7. Browser checks use Chromium; this task does not claim Firefox/WebKit or physical-phone coverage. Live engine extraction and backend checks were not rerun because their code and contracts did not change; M3's prior live journey remains the relevant engine evidence.

M4, when requested: verify Architecture Map bounds, confidence filtering, pan/zoom, selection and keyboard behavior; fix drawer focus restoration; compare detail data with fixtures. Later milestones remain separate.

Local preview: **http://127.0.0.1:5173**. For stored data choose **Sign in → Continue locally → Explore the saved example**. Motion follows system/app preferences; the footer indicates whether it is reduced.
