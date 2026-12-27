# Your workplace has the answer. Just ask Dala for it. — Style Reference

> constellation floating on black velvet

**Theme: dark.** Adopted for Trace Harbor on 2026-12-27, replacing the previous Slush visual system. This is a style reference, not the app's name or product claim. Preserve Trace Harbor's approved copy, engine attribution, confidence taxonomy and honest states.

Source measurements are normalized; roles and recommendations are interpreted. Font summary lists are independent, not paired by position. Examples below are reconstructions, not source components.

Dala operates as a dark-stage environment where black voids meet a single vivid violet accent, punctuated by amber sparks. Typography is monolithic and weightless: PPNeueMontreal at weight 400 dominates headings at outsized scales, with aggressive negative tracking. A constellation of tiny multicolored triangular particles forms an organic brain shape. Layout follows a spacious two-column rhythm: oversized left-aligned headlines paired with generous body copy, floating on pure black. Components reduce to one violet pill action, ghost text links, and large-format text blocks.

## Tokens — Colors

| Name | Value | Token | Role |
|---|---|---|---|
| Void | `#000000` | `--color-void` | Canvas, section backgrounds and negative space. Pure black, never dark gray panels. |
| Bone White | `#ffffff` | `--color-bone-white` | Headlines, body text, icons and active navigation. |
| Ash Gray | `#9a9a9a` | `--color-ash-gray` | Muted navigation, ghost links and secondary labels. |
| Silver Mist | `#bdbdbd` | `--color-silver-mist` | Supporting copy and captions. |
| Electric Iris | `#8052ff` | `--color-electric-iris` | Primary actions, logo and small brand accents. Never large background blocks. |
| Saffron Spark | `#ffb829` | `--color-saffron-spark` | Emphasis, accent links and attention punctuation. |
| Deep Verdant | `#15846e` | `--color-deep-verdant` | Decorative particle tint and permitted logo gradient stop. |

The source's five-digit `#15846` is invalid CSS; use the complete `#15846e` color provided in its palette. No default browser-blue links.

## Tokens — Typography

### PPNeueMontreal — `--font-ppneuemontreal`

A single geometric sans family throughout the interface. Display headlines use weight **400**, 78–113px, with **−0.04em** tracking. Hierarchy comes from scale, not boldness. Body copy uses **18px, weight 200**, line-height 1.5. Navigation and small labels use **14px, weight 600**, uppercase, with **0.025em** tracking. UI values and compact data can use 12–15px at 400; weight 700 is available for exceptional emphasis, never display headlines.

- Substitute: **Inter**, locally bundled. PPNeueMontreal is not bundled or implied to be licensed. Do not substitute a runtime font CDN or rely on system font geometry.
- Weights: 200, 400, 600, 700.
- Sizes: 12, 14, 15, 18, 24, 27, 36, 42, 48, 78, 113px.
- Line heights: 0.81, 0.90, 1.00, 1.10, 1.20, 1.25, 1.30, 1.50. Prefer 1.1 for display and readable 1.3–1.5 for data; never crush graph labels, stats or tables.
- Tracking: −4.52px at 113px; −3.12px at 78px; −1.68px at 42px; −0.48px at 24px; normal body tracking; 0.35px at 14px uppercase nav.
- OpenType: `"ss01" on`.
- Code, paths and symbols may retain the existing monospace data treatment; brand/UI typography uses Inter.

| Role | Weight | Size | Line height | Tracking | Token |
|---|---|---|---|---|---|
| caption | 400 | 12px | 1.5 | normal | `--text-caption` |
| nav-label | 600 | 14px | 1.2 | 0.35px | `--text-nav-label` |
| body | 200 | 18px | 1.5 | normal | `--text-body` |
| heading-2xs | 400 | 24px | 1.25 | −0.48px | `--text-heading-2xs` |
| heading-xs | 400 | 27px | 1 | normal | `--text-heading-xs` |
| subheading | 400 | 36px | 1.2 | normal | `--text-subheading` |
| heading-sm | 400 | 42px | 1.2 | −1.68px | `--text-heading-sm` |
| heading | 400 | 48px | 1.1 | −1.68px | `--text-heading` |
| heading-lg | 400 | 78px | 1.1 | −3.12px | `--text-heading-lg` |
| display | 400 | 113px | 1.1 | −4.52px | `--text-display` |

## Tokens — Spacing & Shapes

Base unit: **6px**. Comfortable density. Max content width **1280px**. Section gaps **60–120px**; grouping padding **24–38px**; element gaps **6–18px**. Use fluid CSS values, not invalid range strings such as `60-120px`.

| Name | Value | Token |
|---|---|---|
| 6 | 6px | `--spacing-6` |
| 12 | 12px | `--spacing-12` |
| 18 | 18px | `--spacing-18` |
| 24 | 24px | `--spacing-24` |
| 30 | 30px | `--spacing-30` |
| 36 | 36px | `--spacing-36` |
| 60 | 60px | `--spacing-60` |
| 96 | 96px | `--spacing-96` |
| 120 | 120px | `--spacing-120` |

| Element | Radius |
|---|---|
| nav | 24px |
| tags | 9999px |
| cards/media | 24px |
| buttons | 24px |

## Components

### Primary Action Button

Filled `#8052ff`, white text, about 45–48px high, 22.5–24px radius. Padding approximately 14.4px vertically and 16px horizontally. Inter 14px, weight 400 or 600, uppercase, tracking 0.025em. One filled primary action per view. Other saturated colors never become action backgrounds. Do not place a second filled header action beside the hero CTA.

### Ghost Text Button

No fill or border. White or Ash Gray, 14px weight 400; underlined or bare text. Navigation, inline links and secondary actions use this treatment. Hover/focus must remain clear without adding a panel.

### Logo Lockup

Small violet triangular fragment and white wordmark. A teal-to-violet logo gradient is permitted, not required. Trace Harbor uses its own wordmark and original/simple licensed geometric mark; never copy the Dala logo or rename the product.

### Team Member Card

Reference-only component: no background, border or shadow; a large portrait with 24px corners, a 12px uppercase violet role label, a 27px white name and small gray social icons. No team/customer content is invented for Trace Harbor.

### Carousel Navigation Dot

Reference-only component: ~8px circle, violet when active; quiet inactive dots. No container. Approximately 30px spacing. Do not add an unneeded carousel to the app.

### Hero Constellation Visualization

The only hero imagery: thousands of tiny outlined triangles, around 1–2px strokes, in vivid violet, amber, teal, magenta and blue, forming an organic brain/cloud volume. A few ambient fragments surround it. No photography, screenshots or additional hero illustrations. The user explicitly requested a 3D brain animation on 2026-12-27; its particle geometry and rotation supersede the source reference’s exclusion of 3D imagery. The composition must be original, not traced or copied from Dala.

Trace Harbor implements this explicitly requested procedural visual as original 3D geometry perspective-projected onto a bounded Canvas 2D surface, separate from actual repository data. It is decorative and hidden from assistive technology. Two folded hemispheres, a cerebellum and stem form a recognizable brain; depth-dependent size, opacity and continuous slow rotation reveal its volume. GSAP drives the rendering clock; no Three.js/WebGL or new animation dependency. Cap resolution and work per frame, stop offscreen/hidden/unfocused, clean up listeners and ticks. Under reduced motion render a static frame, with a local static image fallback if canvas is unavailable. Never animate the React Flow viewport/layout. This narrow particle exception supersedes the old ban on animating many decorative elements; it does not authorize large DOM staggers or scroll-triggered animation.

### Section Headline Block

Asymmetric two columns: headline 78–113px at 400 on the left; generous 18px/200 white or silver copy on the right. A small uppercase amber label may introduce the copy. No boxes, borders or cards. Supporting sections can use 42–48px headlines.

### Navigation Bar

Transparent on black. Mark left, 14px uppercase gray links center/right; active/hover white. Violet CTA at the right only when it is the view's singular primary action. No divider, blur, sidebar or mega-menu.

### Ambient Particle Field

Small outlined chromatic triangles, lower density and opacity around the main constellation. Atmospheric rather than informational. Keep it confined to the marketing hero so analysis views remain calm and legible.

## Do's and Don'ts

### Do

- Reserve Electric Iris for primary actions and small interactive/brand accents.
- Keep every headline at weight 400; use size and tracking for hierarchy.
- Use 18px/200 body copy and pure black section backgrounds.
- Use −0.04em tracking on display sizes 42px and above.
- Keep 24px rounded controls/media and fully rounded small tags.
- Let the original constellation be the only hero imagery.
- Preserve visible keyboard focus, clear form labels, readable data and text alternatives.

### Don't

- No large violet blocks, gray panels, bordered cards, shadows or elevation.
- No bold display headlines or weight-400 marketing body paragraphs.
- No browser-blue links, runtime font CDNs or substitute system-font presentation.
- No gradients in UI components; only the logo/particle illustration may use them.
- No multiple filled actions in proximity, feature-card grids, pricing blocks or invented team/customer proof.
- No copied reference branding, smooth-scroll engine, scroll-triggered motion or new 3D/icon/chart library.

## Surfaces & Elevation

| Level | Name | Value | Purpose |
|---|---|---|---|
| 0 | Void Canvas | `#000000` | Every page and section background |
| 1 | Deep Verdant Tint | `#15846e` | Decorative logo/particle depth only |
| 2 | Electric Iris | `#8052ff` | Filled actions and small interactive accents |

No shadows or raised panels. Typography, contrast and whitespace establish hierarchy. Dialogs may use an opaque black canvas and black scrim to isolate their content; they do not gain gray fills or card borders.

## Imagery & Layout

Full-bleed black sections with a centered ~1280px content width. Hero: headline/copy/action on the left, large particle constellation on the right. Later marketing sections alternate spacious text arrangements. No multi-column feature-card grid. On phones stack content and scale the headline to fit without clipping; maintain tap targets and readable labels.

Data views are tools, not marketing posters: preserve their usable tables, bounded graph, confidence chart and navigation. Remove decorative panel chrome, use whitespace to group information and keep confidence in the first laptop viewport. Do not delete real information to force one or two elements per screen.

## Trace Harbor semantic rules

These remain functional requirements alongside the new visual reference:

- `EXTRACTED` → `#55db9c`, circle + thick solid pattern; `INFERRED` → `#ffd731`, diamond + thin solid pattern; `AMBIGUOUS` → `#fb4903`, triangle + dotted pattern. These colors are reserved for evidence/data, not brand buttons. Include tag text and zero counts; never rely on color alone.
- Confidence glyph outlines and data-series patterns are informational geometry, not card borders. Use white patterns on black badges, black patterns inside bright bar segments. Focus outlines and graph selection/connection strokes are functional exceptions to the no-divider rule.
- Approved headline remains **“Understand any codebase in minutes.”** Feature names remain **Architecture Map**, **Verified History**, **Confidence Tiers**. Footer remains **“Built on forensic-deepdive (Apache-2.0)”** with its link.
- Shared schemas, job stages, engine attribution, ownership, honest states and all security requirements are unchanged. This migration precedes M4; it does not sign off M4–M8.

## Example Component Prompts

1. **Hero:** black two-column canvas; original Trace Harbor copy at 78–113px/400 with −0.04em tracking. 18px/200 supporting copy; amber label; one violet uppercase pill action. Original triangular constellation on the right.
2. **Section:** 42px/400 white headline, −1.68px tracking, 18px/200 silver copy up to 520px wide. No cards or separators.
3. **Navigation:** own violet geometric mark and white wordmark; 14px/600 uppercase gray links with white active state. One primary action only when appropriate to the view.
4. **Team portrait (if real content is supplied):** no container; 24px portrait radius, 12px violet role, 27px/400 white name, gray social icons.
5. **Carousel indicator (only if needed):** 8px violet active dot, no container, 30px gap.

## Similar-brand reference traits

The supplied reference cites Linear, Vercel, Anthropic and Runway for aspects of restrained typography, dark space or abstract generative imagery. These are visual inspiration, not claims of affiliation, copied assets or factual requirements about their current websites.

## Quick Start — CSS Custom Properties / Tailwind v4

The same variables are valid in `:root`; define tokens in Tailwind's `@theme` once and map primitives to semantic aliases in `apps/web/src/index.css`.

```css
@theme {
  --color-void: #000000;
  --color-bone-white: #ffffff;
  --color-ash-gray: #9a9a9a;
  --color-silver-mist: #bdbdbd;
  --color-electric-iris: #8052ff;
  --color-saffron-spark: #ffb829;
  --color-deep-verdant: #15846e;
  --font-ppneuemontreal: 'Inter Variable', sans-serif;
  --text-caption: 12px;
  --leading-caption: 1.5;
  --text-nav-label: 14px;
  --leading-nav-label: 1.2;
  --tracking-nav-label: 0.35px;
  --text-body: 18px;
  --leading-body: 1.5;
  --text-heading-2xs: 24px;
  --leading-heading-2xs: 1.25;
  --tracking-heading-2xs: -0.48px;
  --text-heading-xs: 27px;
  --leading-heading-xs: 1;
  --text-subheading: 36px;
  --leading-subheading: 1.2;
  --text-heading-sm: 42px;
  --leading-heading-sm: 1.2;
  --tracking-heading-sm: -1.68px;
  --text-heading: 48px;
  --leading-heading: 1.1;
  --tracking-heading: -1.68px;
  --text-heading-lg: 78px;
  --leading-heading-lg: 1.1;
  --tracking-heading-lg: -3.12px;
  --text-display: 113px;
  --leading-display: 1.1;
  --tracking-display: -4.52px;
  --font-weight-extralight: 200;
  --font-weight-regular: 400;
  --font-weight-semibold: 600;
  --font-weight-bold: 700;
  --spacing-6: 6px;
  --spacing-12: 12px;
  --spacing-18: 18px;
  --spacing-24: 24px;
  --spacing-30: 30px;
  --spacing-36: 36px;
  --spacing-60: 60px;
  --spacing-96: 96px;
  --spacing-120: 120px;
  --radius-3xl: 24px;
  --radius-full: 9999px;
  --radius-nav: 24px;
  --radius-tags: 9999px;
  --radius-cards: 24px;
  --radius-buttons: 24px;
}
:root {
  color-scheme: dark;
  --spacing-unit: 6px;
  --page-max-width: 1280px;
  --section-gap: clamp(60px, 8vw, 120px);
  --card-padding: clamp(24px, 3vw, 38px);
  --element-gap: clamp(6px, 1vw, 18px);
  --surface-void-canvas: #000000;
  --surface-deep-verdant-tint: #15846e;
  --surface-electric-iris: #8052ff;
}
```
