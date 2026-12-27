# EvilCharts source adaptations

These files originate in the pre-existing shadcn registry installations of [recharts-area-chart](https://evilcharts.com/r/recharts-area-chart.json) and [recharts-bar-chart](https://evilcharts.com/r/recharts-bar-chart.json). Registry configuration remains in components.json. Documentation: https://evilcharts.com/docs. Upstream: https://github.com/legions-developer/evilcharts. MIT license retained in `public/licenses/EvilCharts-MIT.txt`.

Trace Harbor changes (2026-12-27): narrowed to static, solid-fill area/bar series; retained compound chart structure, config/payload helpers, axes, tooltip and legend; removed Motion imports, reveal/glow/gradient variants, random loading plots, brush/dot/background embellishments, and runtime theme switching. Loading and empty states show text. Legend selection gains keyboard interaction. Colors use one validated hex value per series. Recharts animations are disabled, including tooltip motion. These are edited registry sources, not a separately invented chart library.

Do not reinstall with overwrite without reapplying the active DESIGN.md restrictions. Product screens must supply a text alternative and real engine data. The single palette now uses the dark canvas and violet series (design migration, 2026-12-27). The registry config key `light` remains a compatibility field; it does not select a light UI.
