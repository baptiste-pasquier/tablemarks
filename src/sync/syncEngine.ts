import { onLocalChange } from '../data/events'
import { isOnline, onOnlineChange } from './onlineStatus'
import { nextRetryDelayMs, classifyFailure, serverAnswered } from './backoff'
import { recomputePending, setSyncState, getSyncStatus } from './syncStatus'
import { setBackendReachability } from './backendStatus'
import { pb } from './pocketbase'

import { fullSync, type RemoteStore, type SyncOutcome } from './fullSync'

export { PocketBaseRemote } from './pocketBaseRemote'
export { fullSync } from './fullSync'
export type { RemoteStore, SyncOutcome } from './fullSync'

/** Consecutive non-offline failures at which sync status escalates to 'problem' (KTD2). */
const ESCALATION_THRESHOLD = 3

/**
 * Drives sync while signed in: an initial reconcile, then re-syncs on local writes (debounced),
 * on reconnect, and on remote realtime changes. Stopping leaves the local store untouched.
 *
 * Publishes status through `src/sync/syncStatus.ts` as it goes: offline short-circuits with no
 * failure counted and no backoff scheduled; a success resets the failure count and clears any
 * scheduled retry; a non-offline failure schedules an exponential-backoff retry (`backoff.ts`)
 * and, once `ESCALATION_THRESHOLD` consecutive failures are reached, escalates to 'problem' with
 * a classified cause.
 *
 * Multiple independent triggers (the debounced local-write listener, the 'online' event, and two
 * PocketBase realtime subscriptions) can each ask for a sync. Two invariants keep them from
 * fighting the backoff schedule or each other (Fix 2):
 *   1. Only one `fullSync` runs at a time. A trigger that arrives mid-flight requests exactly one
 *      rerun once the in-flight attempt finishes — never a second overlapping call, never an
 *      unbounded queue.
 *   2. While a backoff retry is already scheduled, a local write does not start an earlier timer
 *      that would fire before the backoff delay elapses — the scheduled retry itself will pick up
 *      the new write once it runs, since `fullSync` always operates on current state.
 */
export class SyncController {
  private remote: RemoteStore | null = null
  private unsubscribers: Array<() => void> = []
  /** The 400ms local-write debounce timer — distinct from `backoffTimer` (Fix 2). */
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  /** The scheduled backoff retry after a failure, if any. */
  private backoffTimer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private consecutiveFailures = 0
  /** True while a `fullSync` attempt is in flight — guards against overlapping calls (Fix 2). */
  private syncing = false
  /** Set when a trigger arrives while `syncing` — consumed as exactly one rerun on completion. */
  private rerunRequested = false
  /** The run `syncNow` started and has not finished, so `flush` can wait for it. */
  private inFlight: Promise<SyncOutcome | undefined> | null = null

  async start(remote: RemoteStore): Promise<void> {
    this.remote = remote
    this.stopped = false
    this.unsubscribers.push(onLocalChange(() => this.scheduleSync()))
    this.unsubscribers.push(onOnlineChange(() => this.runSync()))
    // subscribe() is async — if stop() already ran by the time it resolves, unsubscribe
    // immediately rather than registering a listener that stop() will never clean up.
    const track = (unsub: () => void) => {
      if (this.stopped) void unsub()
      else this.unsubscribers.push(unsub)
    }
    this.subscribeRealtime('restaurants', track)
    this.subscribeRealtime('visits', track)
    // Best-effort initial reconcile — a failure here (e.g. PocketBase down on sign-in) must not
    // prevent the controller from starting; subscriptions are registered so a later trigger recovers.
    this.runSync()
  }

  /**
   * Opens one realtime subscription. The rejection path is not exceptional: a configured backend
   * that is unreachable fails the realtime connect on every `start()`, and an unhandled rejection
   * there would be a process-level error, not a degraded feature. Failing to subscribe only costs
   * remote-change triggers — the local-write and reconnect triggers still drive sync.
   */
  private subscribeRealtime(collection: string, track: (unsub: () => void) => void): void {
    void pb
      .collection(collection)
      .subscribe('*', () => this.scheduleSync())
      .then(track)
      .catch((err) => console.error(`[sync] realtime subscribe to ${collection} failed`, err))
  }

  /**
   * Fire-and-forget sync with rejection handling, so scheduled/event-driven syncs never leak
   * unhandled rejections. Skips while a backoff retry is already scheduled (Fix 2, invariant 2) —
   * this is what stops a reconnect, or a debounce timer that fired late (see `scheduleBackoff`),
   * from launching an attempt early and bypassing the backoff delay. The backoff timer's own
   * callback nulls `backoffTimer` before calling this, so the scheduled retry itself always runs.
   */
  private runSync(): void {
    if (this.backoffTimer) return
    this.syncNow().catch((err) => console.error('[sync] sync failed', err))
  }

  /**
   * Debounced local-write trigger. Does nothing while a backoff retry is already pending (Fix 2,
   * invariant 2) — the retry itself will observe the new write once it eventually runs.
   */
  private scheduleSync(): void {
    if (this.backoffTimer) return
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => this.runSync(), 400)
  }

  /**
   * Runs one sync attempt, serialized against overlapping calls (Fix 2, invariant 1): a call that
   * arrives while another is in flight does not start a second `fullSync` — it marks a rerun and
   * returns `undefined` immediately; the in-flight call performs exactly one more attempt after
   * finishing, unless that attempt itself just scheduled a backoff retry (in which case the
   * pending rerun is dropped in favor of letting the retry run on its own schedule).
   */
  syncNow(): Promise<SyncOutcome | undefined> {
    if (this.syncing) {
      this.rerunRequested = true
      return Promise.resolve(undefined)
    }
    this.syncing = true
    const run = this.runSerialized().finally(() => {
      this.syncing = false
      this.inFlight = null
    })
    this.inFlight = run
    return run
  }

  /** The attempt-and-rerun loop behind `syncNow`; the caller owns the `syncing` flag. */
  private async runSerialized(): Promise<SyncOutcome | undefined> {
    let outcome: SyncOutcome | undefined
    for (;;) {
      this.rerunRequested = false
      outcome = await this.attemptSync()
      if (!this.rerunRequested || this.backoffTimer) break
    }
    return outcome
  }

  /**
   * Sends pending local changes now and reports whether nothing is left unsent — `true` iff the
   * pending count is `0` after one attempt. Built for sign-out, which erases the local store, so
   * a wrong `true` loses data: it never trusts an attempt's silence, it re-reads the pending count.
   * Waits for an in-flight sync first (a call mid-flight would only return `undefined`), makes one
   * attempt of its own, and gives up with `false` once `timeoutMs` elapses. It schedules no backoff
   * beyond what the attempt itself does; a failed or timed-out attempt leaves the retry to the engine.
   */
  async flush(timeoutMs = 10_000): Promise<boolean> {
    const settle = async (): Promise<void> => {
      await this.inFlight?.catch(() => undefined)
    }
    const attempt = async (): Promise<boolean> => {
      await settle()
      await this.syncNow()
      await settle()
      return (await recomputePending()) === 0
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const bound = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
    })
    try {
      return await Promise.race([attempt().catch(() => false), bound])
    } finally {
      clearTimeout(timer)
    }
  }

  /** One sync attempt: offline short-circuit, then success/failure handling per the class doc. */
  private async attemptSync(): Promise<SyncOutcome | undefined> {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
    if (!this.remote) return undefined
    if (!isOnline()) {
      await recomputePending()
      setSyncState('offline')
      return undefined
    }

    try {
      const outcome = await fullSync(this.remote)
      this.consecutiveFailures = 0
      if (this.backoffTimer) {
        clearTimeout(this.backoffTimer)
        this.backoffTimer = null
      }
      setBackendReachability('reachable')
      await recomputePending()
      this.reportPendingOrSynced()
      return outcome
    } catch (err) {
      this.consecutiveFailures += 1
      const cause = classifyFailure(err)
      // The second writer `backendStatus.ts` documents. Without it reachability is only ever
      // written at startup and on a browser online/offline transition, so a backend that dies or
      // recovers mid-session is never reported -- in either direction.
      //
      // Classified, not blanket: any HTTP answer below 500 is proof the server *answered* — a
      // rejected credential, a rate limit, a rejected payload alike — so only a transport failure
      // or a 5xx reports unreachable. The offline branch above writes nothing at all: it
      // short-circuits before any request, so it has learned nothing about the server. Reporting
      // from the first failure rather than from the escalation threshold is deliberate:
      // reachability is an observation, while ESCALATION_THRESHOLD exists to keep the *sync
      // status* from flapping on one blip.
      setBackendReachability(serverAnswered(err) ? 'reachable' : 'unreachable')
      await recomputePending()
      if (this.consecutiveFailures >= ESCALATION_THRESHOLD) {
        setSyncState('problem', cause)
      } else {
        this.reportPendingOrSynced()
      }
      this.scheduleBackoff()
      return undefined
    }
  }

  /** Reports 'pending' or 'synced' from the current pending count — shared by the success and below-threshold-failure branches. */
  private reportPendingOrSynced(): void {
    setSyncState(getSyncStatus().pendingCount > 0 ? 'pending' : 'synced')
  }

  private scheduleBackoff(): void {
    if (this.backoffTimer) clearTimeout(this.backoffTimer)
    // A debounce timer armed before this failure must not survive to fire independently later —
    // it would call runSync() and (absent the guard there too) launch an attempt before the
    // backoff delay elapses (Fix 2, invariant 2).
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = null
    const delay = nextRetryDelayMs(this.consecutiveFailures)
    this.backoffTimer = setTimeout(() => {
      this.backoffTimer = null
      this.runSync()
    }, delay)
  }

  /**
   * Resolves once no sync run is in flight; never rejects. `stop()` clears timers but cannot cancel
   * a `fullSync` already holding its remote, which would write pulled data after the caller's
   * erase. A caller about to erase the local store must `stop()` and then `await settled()`.
   */
  async settled(): Promise<void> {
    while (this.inFlight) await this.inFlight.catch(() => undefined)
  }

  /** Stops triggers and drops the remote; a run already in flight finishes — see `settled()`. */
  stop(): void {
    this.stopped = true
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = null
    if (this.backoffTimer) clearTimeout(this.backoffTimer)
    this.backoffTimer = null
    this.consecutiveFailures = 0
    for (const off of this.unsubscribers) off()
    this.unsubscribers = []
    this.remote = null
  }
}
