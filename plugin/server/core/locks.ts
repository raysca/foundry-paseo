// In-process named locks, held in order, never re-entered (BUGS S8).
//
//   feature:<id>   merges into the feature or a slice, approvals, planning turns, spec changes
//   attempt:<key>  the loop's reactions to one attempt's events (turn ends, verdicts, checks)
//   loops:<proj>   writes to a project's .foundry/loops (publish, archive, delete)
//   base:<proj>    every local merge into the project's base branch (feature ships, quick accepts)
//
// Order: feature before base before attempt (accept takes feature:<id>, then attempt:<key>; a ship
// takes feature:<id>, then base:<proj>; a quick accept takes base:<proj>, then attempt:<key>); never
// the other way.
// A lock is not re-entrant: code running under feature:<id> that needs the same work calls the
// unlocked variant instead of the public method that takes the lock again, which would wait on itself
// forever.
export class Locks {
  private tails = new Map<string, Promise<void>>();

  async with<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(name) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const tail = prev.then(() => next);
    this.tails.set(name, tail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(name) === tail) this.tails.delete(name);
    }
  }

}
