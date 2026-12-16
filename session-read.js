/**
 * Read one stored (live or cold) Session's header and raw events through
 * `ctx.sessionQuery.observeSession(id, { signal, projectionMode })`, which returns a disposable
 * observation lease with `header` and `events`.
 *
 * The reader receives `{ id, header, events }`, the view the bundle's readers (`capturesIn`,
 * `auditSession`) accept.
 * @module @alexturbo/dsh-roblox-development/session-read
 */

/** Whether the query service can read a stored Session. */
export const canReadStoredSession = query => typeof query?.observeSession === 'function';

/**
 * Read a stored Session synchronously through `read` and release it.
 * @param query - the `sessionQuery` service (may be undefined).
 * @param sessionId - logical Session id.
 * @param read - synchronous reader over the Session view.
 * @param signal - optional cancellation.
 * @returns the reader's result.
 * @throws when the Session cannot be read or the service is unavailable.
 */
export async function readStoredSession(query, sessionId, read, signal) {
  if (!canReadStoredSession(query)) throw new Error('session log unavailable');
  const observation = await query.observeSession(sessionId, signal === undefined
    ? { projectionMode: 'none' }
    : { signal, projectionMode: 'none' });
  try {
    if (!Array.isArray(observation?.events)) throw new Error('session log unavailable');
    return read({ id: observation.header?.id ?? sessionId, header: observation.header, events: observation.events });
  } finally {
    try {
      observation?.[Symbol.dispose]?.();
    } catch { /* releasing a lease never fails the read */ }
  }
}
