/** Whether the first-run welcome has been completed (or skipped). */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { appStorage } from '@/lib/storage';

type State = {
  done: boolean;
  hydrated: boolean;
  finish: () => void;
};

export const useOnboardingStore = create<State>()(
  persist(
    (set) => ({
      done: false,
      hydrated: false,
      finish: () => set({ done: true }),
    }),
    {
      name: 'ww-onboarding',
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ done: s.done }),
      // Deferred for the same reason as contacts-store (sync storage on web).
      onRehydrateStorage: () => () => {
        Promise.resolve().then(() => useOnboardingStore.setState({ hydrated: true }));
      },
    },
  ),
);
