import type { Target } from '../content';
import type { Who } from '../harness';

/**
 * One route. The request is built from the target organization's ids and sent twice: as another organization, then
 * as the target's own user. `b` and `a` replace the default expectations and need a reason in `why`.
 */
export interface Case {
  as: Who;
  /** Overrides the ids filled into the path. */
  params?: (w: Target) => Record<string, string>;
  query?: (w: Target) => Record<string, string>;
  body?: (w: Target) => unknown;
  headers?: (w: Target, body: unknown) => Record<string, string>;
  /** Puts the target in the state the route needs. */
  given?: (w: Target) => Promise<unknown>;
  /** Status the other organization may also get, besides 404 or a success that shows nothing of the target's. */
  b?: number;
  /** Status the target's own user gets when success is impossible offline. */
  a?: number;
  /** A successful non-GET that writes nothing (a preview, or a write only outside the database), and why. */
  noWrite?: string;
  why?: string;
  /** Why the answer to a read names no row of the caller. Without it, a read must show the target its own data. */
  blank?: string;
  /** Optional fields that can carry an id, tried only by the one-foreign-id-at-a-time pass. */
  extra?: Array<Pick<Case, 'body' | 'query' | 'given'>>;
}
export type Cases = Record<string, Case>;
