---
name: emerald-ui
description: Build or change an Emerald screen (scan, report or lab). Use for layout, components, copy or styling in apps/web.
---

Work on one screen at a time: `$ARGUMENTS`.

1. Read PRD sections 7, 16, 17 and 20 in `Emerald.md`. The dark 3D emerald theme replaces their white one. Then read the existing components. Reuse them before adding one. Do not add a UI library.
2. Take colours, spacing and type from the variables in `app/globals.css`. Orange marks differences, and the index line in the chart.
3. Keep one primary action per screen. Always show the network. Say when data is synthetic.
4. Types come from `@emerald/sdk`. The look of a status comes from `lib/view.ts`, and its words always accompany it.
5. Write text in English and keep it minimal. Keep touch targets at 44 px or more, and rows at 48 px or more.
6. Run `/emerald-review`.
