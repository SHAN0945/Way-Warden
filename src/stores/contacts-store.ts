/**
 * Emergency contacts (FR-3). Stored on-device only for now; later synced to the API
 * so the server can send SMS alerts even if the phone is offline.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { MAX_CONTACTS } from '@/constants/limits';
import { appStorage } from '@/lib/storage';

export { MAX_CONTACTS };

export type EmergencyContact = {
  id: string;
  name: string;
  phone: string; // E.164
  relation: string;
  isPrimary: boolean;
  createdAt: number;
};

export type ContactInput = Pick<EmergencyContact, 'name' | 'phone' | 'relation'>;

type ContactsState = {
  contacts: EmergencyContact[];
  hydrated: boolean;
  add: (input: ContactInput) => { ok: true } | { ok: false; error: string };
  update: (id: string, input: ContactInput) => { ok: true } | { ok: false; error: string };
  remove: (id: string) => void;
  setPrimary: (id: string) => void;
};

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const useContactsStore = create<ContactsState>()(
  persist(
    (set, get) => ({
      contacts: [],
      hydrated: false,

      add: (input) => {
        const { contacts } = get();
        if (contacts.length >= MAX_CONTACTS) {
          return { ok: false, error: `You can save up to ${MAX_CONTACTS} contacts.` };
        }
        if (contacts.some((c) => c.phone === input.phone)) {
          return { ok: false, error: 'This number is already saved.' };
        }
        const contact: EmergencyContact = {
          ...input,
          id: newId(),
          isPrimary: contacts.length === 0, // first contact becomes primary
          createdAt: Date.now(),
        };
        set({ contacts: [...contacts, contact] });
        return { ok: true };
      },

      update: (id, input) => {
        const { contacts } = get();
        if (contacts.some((c) => c.id !== id && c.phone === input.phone)) {
          return { ok: false, error: 'This number is already saved.' };
        }
        set({ contacts: contacts.map((c) => (c.id === id ? { ...c, ...input } : c)) });
        return { ok: true };
      },

      remove: (id) => {
        const remaining = get().contacts.filter((c) => c.id !== id);
        // Keep exactly one primary if any contacts remain.
        if (remaining.length > 0 && !remaining.some((c) => c.isPrimary)) {
          remaining[0] = { ...remaining[0], isPrimary: true };
        }
        set({ contacts: remaining });
      },

      setPrimary: (id) =>
        set({ contacts: get().contacts.map((c) => ({ ...c, isPrimary: c.id === id })) }),
    }),
    {
      name: 'ww-emergency-contacts', // SecureStore keys allow only [A-Za-z0-9._-]
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ contacts: s.contacts }),
      // Deferred: with sync storage (web) this runs inside create(), before
      // useContactsStore exists. Runs on load errors too (corrupt data → empty list).
      onRehydrateStorage: () => () => {
        Promise.resolve().then(() => useContactsStore.setState({ hydrated: true }));
      },
    },
  ),
);
