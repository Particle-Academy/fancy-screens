import { useMemo, useRef, useState, type ReactNode } from "react";
import { ScreenSystemContext, type ScreenSystemValue } from "./ScreenSystem.context";
import type { RegisteredStore, ScreenMeta } from "./Screen.types";

interface ScreenSystemProps {
  children?: ReactNode;
}

/** The names of the stores registered to one screen (`${screenId}.${name}`). */
function storeKeysOf(stores: Map<string, RegisteredStore>, id: string): string[] {
  const names: string[] = [];
  for (const key of stores.keys()) {
    const [screenId, name] = key.split(".");
    if (screenId === id && name) names.push(name);
  }
  return names;
}

/**
 * Root provider for fancy-screens. Wrap your app once. Owns the screen
 * registry and a Map of registered Zustand stores. Without this,
 * `<Screen>` and `useScreens()` will throw.
 */
export function ScreenSystem({ children }: ScreenSystemProps) {
  const registryRef = useRef<Map<string, ScreenMeta>>(new Map());
  const storesRef = useRef<Map<string, RegisteredStore>>(new Map());
  const [registryVersion, setRegistryVersion] = useState(0);

  // Every registration per key, oldest first. The last one is the live store, so
  // when two components register one name, either can leave without taking it.
  const registrationsRef = useRef<Map<string, RegisteredStore[]>>(new Map());

  // Built once: an effect may depend on these functions. If they changed with
  // the registry, an effect that registers something would undo and redo itself
  // forever, because registering is what changes the registry.
  const actions = useMemo(() => {
    const registry = registryRef.current;
    const stores = storesRef.current;
    const registrations = registrationsRef.current;
    const bump = () => setRegistryVersion((v) => v + 1);

    // Keep the owning screen's storeKeys equal to what is registered for it.
    const syncStoreKeys = (screenId: string | undefined) => {
      const screen = screenId ? registry.get(screenId) : undefined;
      if (screen) registry.set(screen.id, { ...screen, storeKeys: storeKeysOf(stores, screen.id) });
    };

    return {
      registerScreen: (meta: ScreenMeta) => {
        // A child's effect runs before its parent's, so the stores inside a
        // screen are registered before the screen is. Pick them up here.
        const storeKeys = [...new Set([...meta.storeKeys, ...storeKeysOf(stores, meta.id)])];
        registry.set(meta.id, { ...meta, storeKeys });
        bump();
      },
      updateScreen: (id: string, patch: Partial<ScreenMeta>) => {
        const existing = registry.get(id);
        if (!existing) return;
        registry.set(id, { ...existing, ...patch });
        bump();
      },
      unregisterScreen: (id: string) => {
        registry.delete(id);
        // Drop any stores registered to this screen so the maps don't drift.
        const prefix = `${id}.`;
        for (const key of stores.keys()) {
          if (!key.startsWith(prefix)) continue;
          stores.delete(key);
          registrations.delete(key);
        }
        bump();
      },
      registerStore: (key: string, store: RegisteredStore) => {
        const [screenId] = key.split(".");
        registrations.set(key, [...(registrations.get(key) ?? []), store]);
        stores.set(key, store);
        syncStoreKeys(screenId);
        bump();
        return () => {
          const left = [...(registrations.get(key) ?? [])];
          const index = left.lastIndexOf(store);
          if (index === -1) return;
          left.splice(index, 1);
          const live = left[left.length - 1];
          if (live) {
            registrations.set(key, left);
            stores.set(key, live);
          } else {
            registrations.delete(key);
            stores.delete(key);
          }
          syncStoreKeys(screenId);
          bump();
        };
      },
    };
  }, []);

  const value = useMemo<ScreenSystemValue>(
    () => ({ registry: registryRef.current, registryVersion, stores: storesRef.current, ...actions }),
    [registryVersion, actions],
  );

  return (
    <ScreenSystemContext.Provider value={value}>{children}</ScreenSystemContext.Provider>
  );
}

ScreenSystem.displayName = "ScreenSystem";
