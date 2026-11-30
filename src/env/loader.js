// World containers, loaded on demand: one resident at a time.
//
// Each lazy world (Antarctica, Jungle, Ocean) is its own module and its own
// build chunk. Requesting a world:
//   1. unloads the resident one (its group leaves the scene and every
//      geometry, material and texture in it is disposed);
//   2. shows the deep-space backdrop while the new one loads;
//   3. fetches the module (dynamic import), builds it and shows it.
// Requests can overlap (scrolling quickly through the level list): only the
// latest one is ever built and shown. A world that fails to load or build
// logs an error and leaves the deep-space backdrop in place; asking for it
// again later retries.
//
// Pure: no Three.js here. The caller supplies `dispose` and `onChange`, so
// the lifecycle is tested under node.

export class EnvLoader {
  /**
   * @param {{
   *   loaders: Record<string, () => Promise<{ palette: object, build: Function }>>,
   *   maxHalf: number,
   *   dispose: (group: any) => void,
   *   onChange: (env: { id: string, group: any, palette: object, update: Function } | null) => void,
   *   onError?: (msg: string, err: unknown) => void,
   * }} o
   */
  constructor({ loaders, maxHalf, dispose, onChange, onError = console.error }) {
    this.loaders = loaders;
    this.maxHalf = maxHalf;
    this.dispose = dispose;
    this.onChange = onChange;
    this.onError = onError;
    this.current = null; // { id, status: 'loading'|'ready'|'failed', env, promise }
    this.stats = { loads: 0, unloads: 0 };
  }

  /** Is this world one that loads on demand? */
  isLazy(id) {
    return Object.prototype.hasOwnProperty.call(this.loaders, id);
  }

  /** The world shown right now ('space' while loading or after a failure). */
  get shown() {
    return this.current?.status === 'ready' ? this.current.id : 'space';
  }

  /** True once `id` is built and showing (or failed and fell back): safe to reveal. */
  isReady(id) {
    if (!this.isLazy(id)) return true;
    return this.current?.id === id && this.current.status !== 'loading';
  }

  /** Make `id` the resident world. Resolves with its env (null for deep space). */
  request(id) {
    if (!this.isLazy(id)) {
      if (this.current) {
        this.unload();
        this.onChange(null);
      }
      return Promise.resolve(null);
    }
    if (this.current?.id === id) return this.current.promise;
    const hadWorld = this.current?.status === 'ready';
    this.unload();
    const req = { id, status: 'loading', env: null, promise: null };
    this.current = req;
    if (hadWorld) this.onChange(null); // deep space while the next one loads
    req.promise = Promise.resolve()
      // Skip the fetch entirely if the player already moved on.
      .then(() => (this.current === req ? this.loaders[id]() : null))
      .then((mod) => {
        if (this.current !== req) return null; // the player moved on before it arrived
        const built = mod.build({ maxHalf: this.maxHalf });
        req.env = { id, group: built.group, palette: mod.palette, update: built.update };
        req.status = 'ready';
        this.stats.loads++;
        this.onChange(req.env);
        return req.env;
      })
      .catch((err) => {
        if (this.current !== req) return null;
        this.onError(`[shhnake] environment "${id}" failed to load; using deep space`, err);
        if (req.env) this.dispose(req.env.group);
        req.env = null;
        req.status = 'failed';
        this.onChange(null);
        return null;
      });
    return req.promise;
  }

  /** Drop the resident world (if any) and free everything it holds. */
  unload() {
    const req = this.current;
    this.current = null;
    if (req?.env) {
      this.dispose(req.env.group);
      req.env = null;
      this.stats.unloads++;
    }
  }
}
