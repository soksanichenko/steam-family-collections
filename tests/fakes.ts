import type { CollectionApi, StoredCollection } from "../frontend/collections.ts";

/** In-memory collections that, like Steam, delete same-named ones when a new one is saved. */
export class FakeCollections implements CollectionApi {
  reserved = new Set<string>();
  saves = 0;
  #items = new Map<string, StoredCollection>();
  #nextId = 1;

  list() {
    return [...this.#items.values()].map((c) => ({ ...c, appids: [...c.appids] }));
  }
  isReservedName(name: string) {
    return this.reserved.has(name);
  }
  async create(name: string, appids: number[], remember: (id: string) => void) {
    for (const c of this.list())
      if (c.name.toLocaleLowerCase() === name.toLocaleLowerCase()) this.remove(c.id);
    this.saves++;
    remember(this.addForeign(name, appids).id);
  }
  async update(id: string, name: string, appids: number[]) {
    if (!this.#items.has(id)) throw new Error(`No collection ${id}`);
    this.saves++;
    this.#items.set(id, { id, name, appids });
  }

  /** Add a collection that the plugin did not create. */
  addForeign(name: string, appids: number[]): StoredCollection {
    const c = { id: `uc-${this.#nextId++}`, name, appids };
    this.#items.set(c.id, c);
    return c;
  }
  remove(id: string) {
    this.#items.delete(id);
  }
}

export function fakeLocalStorage() {
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    },
  });
}
