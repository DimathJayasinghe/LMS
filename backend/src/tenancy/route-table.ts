import express, { type Express, type RequestHandler } from 'express';

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  handle: RequestHandler & { stack?: Layer[] };
}
type Mounted = { stack: Layer[]; mounts?: Array<{ path: string; child: Mounted }> };

/**
 * Express 5 does not keep the path a router was mounted at, so it is recorded as routers are mounted. Call this
 * before the app (and its route files) are imported.
 */
export const recordMounts = (): void => {
  const proto = (express.Router as unknown as { prototype: { use: (...args: unknown[]) => unknown } }).prototype;
  const use = proto.use;
  proto.use = function (this: Mounted, ...args: unknown[]) {
    const path = typeof args[0] === 'string' ? args[0] : '/';
    for (const handler of args.flat()) {
      const child = handler as Mounted | undefined;
      if (typeof handler === 'function' && child?.stack) (this.mounts ??= []).push({ path, child });
    }
    return use.apply(this, args);
  };
};

const join = (base: string, path: string) => `${base}${path === '/' ? '' : path}` || '/';

/** Every `METHOD /path` the app answers, nested routers included. Throws on a router whose path was not recorded. */
export const routeTable = (app: Express): string[] => {
  const routes: string[] = [];
  const walk = (router: Mounted, base: string): void => {
    const mounts = router.mounts ?? [];
    for (const layer of router.stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) routes.push(`${method.toUpperCase()} ${join(base, layer.route.path)}`);
      } else if (layer.handle.stack && !mounts.some((m) => (m.child as unknown) === layer.handle)) {
        throw new Error(`A router under "${base}" was mounted in a way the route table does not record`);
      }
    }
    for (const { path, child } of mounts) walk(child, join(base, path));
  };
  walk((app as unknown as { router: Mounted }).router, '');
  return routes.sort();
};
