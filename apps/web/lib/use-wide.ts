"use client";

import { useSyncExternalStore } from "react";

const query = "(min-width: 760px)";

export const useWide = () =>
  useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    () => window.matchMedia(query).matches,
    () => true,
  );
