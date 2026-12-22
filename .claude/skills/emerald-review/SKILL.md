---
name: emerald-review
description: Check Emerald's interface before a change is finished. Use after any edit in apps/web.
---

1. Run `pnpm typecheck`, `pnpm --filter @emerald/web test` and `pnpm build && pnpm e2e`. The browser tests cover 320, 390, 768 and 1440 px, a dark system preference, the keyboard and reduced motion.
2. Open the changed screen at 390 and 1440 px and look at it.
3. Check by hand what the tests do not: contrast of new colours, long amounts, screen reader order.
4. For each problem write the screen, the steps and the expected result.
5. List every check you did not run.
