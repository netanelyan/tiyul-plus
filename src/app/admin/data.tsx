'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '@/lib/plans';

/**
 * What every admin screen shares: the authorised fetch, and one copy of each answer.
 *
 * The home screen and the screen behind it show the same purchases and the same spend. One store
 * means one request, and two screens that cannot disagree. A failed read is kept apart from an
 * empty one: "nothing is waiting" is only true if the question was answered.
 */

export type Api = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: unknown }>;

export const TABS = ['home', 'data', 'people', 'money', 'settings'] as const;
export type Tab = (typeof TABS)[number];

interface Answer {
  data: unknown;
  failed: boolean;
}

interface Admin {
  api: Api;
  role: Role;
  answers: Record<string, Answer>;
  need: (name: string) => Promise<void>;
  reload: (name: string) => Promise<void>;
  reloadAll: () => Promise<void>;
  /** Opens the travellers screen on this address */
  openPerson: (email: string) => void;
  person: string;
}

const Ctx = createContext<Admin | null>(null);

export function AdminData({ api, role, children }: { api: Api; role: Role; children: React.ReactNode }) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [person, setPerson] = useState('');
  const asked = useRef(new Set<string>());

  const reload = useCallback(
    async (name: string) => {
      asked.current.add(name);
      const { ok, data } = await api(`/api/admin/${name}`);
      setAnswers((a) => ({ ...a, [name]: ok ? { data, failed: false } : { data: a[name]?.data ?? null, failed: true } }));
    },
    [api],
  );
  const need = useCallback(async (name: string) => {
    if (!asked.current.has(name)) await reload(name);
  }, [reload]);
  const reloadAll = useCallback(async () => {
    await Promise.all([...asked.current].map(reload));
  }, [reload]);
  const openPerson = useCallback((email: string) => {
    setPerson(email);
    window.location.hash = 'people';
  }, []);

  const value = useMemo(
    () => ({ api, role, answers, need, reload, reloadAll, openPerson, person }),
    [api, role, answers, need, reload, reloadAll, openPerson, person],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): Admin {
  const admin = useContext(Ctx);
  if (!admin) throw new Error('useAdmin outside AdminData');
  return admin;
}

/** One answer. `data` is null until it arrives; `failed` can be true with an older `data` still there. */
export function useAnswer<T>(name: string): { data: T | null; failed: boolean; reload: () => Promise<void> } {
  const { answers, need, reload } = useAdmin();
  useEffect(() => {
    void (async () => {
      await need(name);
    })();
  }, [need, name]);
  const again = useCallback(() => reload(name), [reload, name]);
  return { data: (answers[name]?.data ?? null) as T | null, failed: answers[name]?.failed ?? false, reload: again };
}
