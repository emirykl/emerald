---
name: emerald-motion
description: Review or change animation in Emerald. Use for transitions, the evidence sheet, the chart reveal or the gem.
---

Import from `motion/react`. Motion explains a state change or a direction and nothing else.

| Element | Values |
| --- | --- |
| Report in | 0.32 s, y 12 to 0, `[0.22, 1, 0.36, 1]` |
| Report out | 0.14 s |
| Tab mark | `layoutId`, 0.18 s |
| Press | 0.12 s, scale 0.97 |
| Sheet | from the right 24 px, on phones from below 16 px. Spring 380 / 36 / 0.85 |
| Chart | reveal once, 0.42 s |

- Never let CSS and Motion both control `transform` on one element.
- Never count an amount up from zero, make the stone spin or animate again while polling.
- Leave a gap in the line where data is missing.
- With reduced motion, position changes, springs, drawing and the light sweep stop. Status text, focus and reading order stay the same.
