/**
 * Armazenamento transacional mínimo.
 * `update` aplica a mutação a uma cópia: se o callback lançar, nada é gravado.
 */
export interface Store<T> {
  read(): T;
  update<R>(mutator: (draft: T) => R): R;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export class MemoryStore<T> implements Store<T> {
  private state: T;

  constructor(initial: T) {
    this.state = clone(initial);
  }

  read(): T {
    return this.state;
  }

  update<R>(mutator: (draft: T) => R): R {
    const draft = clone(this.state);
    const result = mutator(draft);
    this.state = draft;
    return result;
  }
}
