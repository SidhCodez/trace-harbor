# Trace Harbor constellation

`constellation.webp` is an original static rendering of the original 3D brain geometry, perspective-projected in Canvas 2D in `src/components/hero/constellation.ts`, captured from `Constellation.tsx` in Chromium with reduced motion enabled. It is served locally when Canvas 2D is unavailable. It contains no repository data and is not an upstream engine visualization or a copied Dala asset.

The animated version draws the same deterministic triangular particles, capped at 4,200 on desktop and 1,400 on narrow canvases. Two folded hemispheres, a smaller cerebellum and a tapered stem rotate around a vertical axis; perspective, depth ordering, size and opacity reveal their three-dimensional form. This is an abstract decorative model, not an anatomical or analytical claim. Rendering is capped at 30 frames per second and device pixel ratio 2. Hidden, offscreen and unfocused pages pause rendering; reduced motion draws a static frame. No external asset service, WebGL, Three.js or font CDN is used.

The user supplied the visual direction (dark canvas, colored triangular constellation). Trace Harbor retains its own name, product copy and engine attribution.
