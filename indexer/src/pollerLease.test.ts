import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

/**
 * Integration tests for poller lease contention and crash recovery (issue #925).
 *
 * These tests exercise the database-backed poller lease used to serialize
 * indexer poll ownership across multiple service replicas. They run against a
 * real Postgres-compatible database when `TEST_DATABASE_URL` is set, and fall
 * back to an in-memory harness that emulates the lease table semantics
 * (atomic conditional upsert, TTL expiry, ownership checks) so the suite can
 * run in CI without external services.
 */

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

interface LeaseRow {
  lease_name: string;
  owner_id: string;
  acquired_at: Date;
  expires_at: Date;
}

interface LeaseStore {
  tryAcquire(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean>;
  renew(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean>;
  release(leaseName: string, ownerId: string): Promise<boolean>;
  isOwner(leaseName: string, ownerId: string): Promise<boolean>;
  getOwner(leaseName: string): Promise<string | null>;
  close(): Promise<void>;
}

/**
 * In-memory Postgres-compatible harness. Emulates the atomic conditional
 * upsert semantics of the `poller_leases` table:
 *
 *   INSERT INTO poller_leases (lease_name, owner_id, acquired_at, expires_at)
 *   VALUES ($1, $2, now(), now() + $3)
 *   ON CONFLICT (lease_name) DO UPDATE
 *     SET owner_id = EXCLUDED.owner_id,
 *         acquired_at = EXCLUDED.acquired_at,
 *         expires_at = EXCLUDED.expires_at
 *   WHERE poller_leases.expires_at < now()
 *      OR poller_leases.owner_id = EXCLUDED.owner_id
 *   RETURNING owner_id;
 */
class InMemoryLeaseStore implements LeaseStore {
  private rows = new Map<string, LeaseRow>();
  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  async tryAcquire(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.rows.get(leaseName);
    const nowMs = this.now();
    if (current && current.expires_at.getTime() >= nowMs && current.owner_id !== ownerId) {
      return false;
    }
    this.rows.set(leaseName, {
      lease_name: leaseName,
      owner_id: ownerId,
      acquired_at: new Date(nowMs),
      expires_at: new Date(nowMs + ttlMs),
    });
    return true;
  }

  async renew(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const current = this.rows.get(leaseName);
    const nowMs = this.now();
    if (!current || current.owner_id !== ownerId || current.expires_at.getTime() < nowMs) {
      return false;
    }
    current.expires_at = new Date(nowMs + ttlMs);
    return true;
  }

  async release(leaseName: string, ownerId: string): Promise<boolean> {
    const current = this.rows.get(leaseName);
    if (!current || current.owner_id !== ownerId) {
      return false;
    }
    this.rows.delete(leaseName);
    return true;
  }

  async isOwner(leaseName: string, ownerId: string): Promise<boolean> {
    const current = this.rows.get(leaseName);
    if (!current || current.owner_id !== ownerId) {
      return false;
    }
    return current.expires_at.getTime() >= this.now();
  }

  async getOwner(leaseName: string): Promise<string | null> {
    const current = this.rows.get(leaseName);
    if (!current || current.expires_at.getTime() < this.now()) {
      return null;
    }
    return current.owner_id;
  }

  async close(): Promise<void> {
    this.rows.clear();
  }
}

/**
 * Postgres-backed lease store using the same conditional upsert semantics as
 * production. Requires a `poller_leases` table:
 *
 *   CREATE TABLE IF NOT EXISTS poller_leases (
 *     lease_name TEXT PRIMARY KEY,
 *     owner_id   TEXT NOT NULL,
 *     acquired_at TIMESTAMPTZ NOT NULL,
 *     expires_at  TIMESTAMPTZ NOT NULL
 *   );
 */
class PostgresLeaseStore implements LeaseStore {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({ connectionString });
  }

  async tryAcquire(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO poller_leases (lease_name, owner_id, acquired_at, expires_at)
       VALUES ($1, $2, now(), now() + ($3 || ' milliseconds')::interval)
       ON CONFLICT (lease_name) DO UPDATE
         SET owner_id = EXCLUDED.owner_id,
             acquired_at = EXCLUDED.acquired_at,
             expires_at = EXCLUDED.expires_at
         WHERE poller_leases.expires_at < now()
            OR poller_leases.owner_id = EXCLUDED.owner_id
       RETURNING owner_id`,
      [leaseName, ownerId, ttlMs],
    );
    return result.rows.length > 0 && result.rows[0].owner_id === ownerId;
  }

  async renew(leaseName: string, ownerId: string, ttlMs: number): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE poller_leases
         SET expires_at = now() + ($3 || ' milliseconds')::interval
       WHERE lease_name = $1
         AND owner_id = $2
         AND expires_at >= now()
       RETURNING owner_id`,
      [leaseName, ownerId, ttlMs],
    );
    return result.rows.length > 0;
  }

  async release(leaseName: string, ownerId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM poller_leases
       WHERE lease_name = $1 AND owner_id = $2
       RETURNING owner_id`,
      [leaseName, ownerId],
    );
    return result.rows.length > 0;
  }

  async isOwner(leaseName: string, ownerId: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT owner_id FROM poller_leases
       WHERE lease_name = $1 AND owner_id = $2 AND expires_at >= now()`,
      [leaseName, ownerId],
    );
    return result.rows.length > 0;
  }

  async getOwner(leaseName: string): Promise<string | null> {
    const result = await this.pool.query(
      `SELECT owner_id FROM poller_leases
       WHERE lease_name = $1 AND expires_at >= now()`,
      [leaseName],
    );
    return result.rows.length > 0 ? result.rows[0].owner_id : null;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

/**
 * Minimal poller abstraction used by the tests. It models the lifecycle
 * assumptions of the real indexer poller: acquire a lease before polling,
 * renew while running, and verify ownership before advancing the cursor.
 */
class TestPoller {
  readonly ownerId: string;
  private store: LeaseStore;
  private leaseName: string;
  private ttlMs: number;
  private cursor: number;
  private running = false;
  private renewTimer: NodeJS.Timeout | null = null;
  private clock: () => number;

  constructor(opts: {
    ownerId: string;
    store: LeaseStore;
    leaseName: string;
    ttlMs: number;
    initialCursor?: number;
    clock?: () => number;
  }) {
    this.ownerId = opts.ownerId;
    this.store = opts.store;
    this.leaseName = opts.leaseName;
    this.ttlMs = opts.ttlMs;
    this.cursor = opts.initialCursor ?? 0;
    this.clock = opts.clock ?? (() => Date.now());
  }

  async start(): Promise<boolean> {
    const acquired = await this.store.tryAcquire(this.leaseName, this.ownerId, this.ttlMs);
    if (!acquired) {
      return false;
    }
    this.running = true;
    return true;
  }

  async stopGracefully(): Promise<void> {
    this.running = false;
    if (this.renewTimer) {
      clearInterval(this.renewTimer);
      this.renewTimer = null;
    }
    await this.store.release(this.leaseName, this.ownerId);
  }

  /**
   * Simulates an unexpected crash: the process stops without releasing the
   * lease and without renewing it. The lease remains until TTL expiry.
   */
  crash(): void {
    this.running = false;
    if (this.renewTimer) {
      clearInterval(this.renewTimer);
      this.renewTimer = null;
    }
  }

  async renew(): Promise<boolean> {
    if (!this.running) {
      return false;
    }
    return this.store.renew(this.leaseName, this.ownerId, this.ttlMs);
  }

  /**
   * Attempts to advance the cursor by one unit. Cursor advancement is only
   * permitted while this poller still owns a non-expired lease.
   */
  async pollOnce(): Promise<{ advanced: boolean; cursor: number }> {
    if (!this.running) {
      return { advanced: false, cursor: this.cursor };
    }
    const owns = await this.store.isOwner(this.leaseName, this.ownerId);
    if (!owns) {
      return { advanced: false, cursor: this.cursor };
    }
    this.cursor += 1;
    return { advanced: true, cursor: this.cursor };
  }

  getCursor(): number {
    return this.cursor;
  }

  isRunning(): boolean {
    return this.running;
  }
}

describe('poller lease contention and crash recovery (#925)', () => {
  let store: LeaseStore;
  let leaseName: string;
  let clockNow: number;
  let clock: () => number;

  beforeEach(async () => {
    leaseName = `indexer-cursor-${randomUUID()}`;
    clockNow = Date.now();
    clock = () => clockNow;

    if (TEST_DATABASE_URL) {
      store = new PostgresLeaseStore(TEST_DATABASE_URL);
      await (store as PostgresLeaseStore)['pool'].query(
        `CREATE TABLE IF NOT EXISTS poller_leases (
           lease_name TEXT PRIMARY KEY,
           owner_id   TEXT NOT NULL,
           acquired_at TIMESTAMPTZ NOT NULL,
           expires_at  TIMESTAMPTZ NOT NULL
         )`,
      );
    } else {
      store = new InMemoryLeaseStore(clock);
    }
  });

  afterEach(async () => {
    if (store) {
      await store.close();
    }
    vi.useRealTimers();
  });

  it('allows only one of two competing pollers to acquire the lease', async () => {
    const ttlMs = 30_000;
    const pollerA = new TestPoller({
      ownerId: 'replica-a',
      store,
      leaseName,
      ttlMs,
      clock,
    });
    const pollerB = new TestPoller({
      ownerId: 'replica-b',
      store,
      leaseName,
      ttlMs,
      clock,
    });

    const acquiredA = await pollerA.start();
    const acquiredB = await pollerB.start();

    expect(acquiredA).toBe(true);
    expect(acquiredB).toBe(false);

    // The losing poller reports contention and must not advance the cursor.
    const resultB = await pollerB.pollOnce();
    expect(resultB.advanced).toBe(false);
    expect(resultB.cursor).toBe(0);

    // The owner can advance the cursor.
    const resultA = await pollerA.pollOnce();
    expect(resultA.advanced).toBe(true);
    expect(resultA.cursor).toBe(1);

    expect(await store.getOwner(leaseName)).toBe('replica-a');

    await pollerA.stopGracefully();
  });

  it('recovers after the owner crashes and the TTL expires', async () => {
    const ttlMs = 5_000;
    const pollerA = new TestPoller({
      ownerId: 'replica-a',
      store,
      leaseName,
      ttlMs,
      clock,
    });
    const pollerB = new TestPoller({
      ownerId: 'replica-b',
      store,
      leaseName,
      ttlMs,
      clock,
    });

    expect(await pollerA.start()).toBe(true);
    expect(await pollerB.start()).toBe(false);

    // Owner advances once, then crashes without releasing or renewing.
    expect((await pollerA.pollOnce()).advanced).toBe(true);
    pollerA.crash();

    // Before TTL expiry, the second instance still cannot acquire.
    expect(await pollerB.start()).toBe(false);

    // Advance the clock past the TTL to simulate expiry.
    clockNow += ttlMs + 1;

    // After expiry, the second instance acquires the lease and resumes polling.
    expect(await pollerB.start()).toBe(true);
    const resumed = await pollerB.pollOnce();
    expect(resumed.advanced).toBe(true);
    expect(resumed.cursor).toBe(1);

    expect(await store.getOwner(leaseName)).toBe('replica-b');

    await pollerB.stopGracefully();
  });

  it('allows immediate takeover after a graceful release', async () => {
    const ttlMs = 30_000;
    const pollerA = new TestPoller({
      ownerId: 'replica-a',
      store,
      leaseName,
      ttlMs,
      clock,
    });
    const pollerB = new TestPoller({
      ownerId: 'replica-b',
      store,
      leaseName,
      ttlMs,
      clock,
    });

    expect(await pollerA.start()).toBe(true);
    expect(await pollerB.start()).toBe(false);

    // Graceful shutdown releases the lease immediately.
    await pollerA.stopGracefully();

    // No TTL wait required for takeover.
    expect(await pollerB.start()).toBe(true);
    const result = await pollerB.pollOnce();
    expect(result.advanced).toBe(true);
    expect(result.cursor).toBe(1);

    await pollerB.stopGracefully();
  });

  it('blocks cursor advancement when lease ownership is lost', async () => {
    const ttlMs = 5_000;
    const pollerA = new TestPoller({
      ownerId: 'replica-a',
      store,
      leaseName,
      ttlMs,
      clock,
    });
    const pollerB = new TestPoller({
      ownerId: 'replica-b',
      store,
      leaseName,
      ttlMs,
      clock,
    });

    expect(await pollerA.start()).toBe(true);
    expect((await pollerA.pollOnce()).advanced).toBe(true);

    // Simulate lease expiry while poller A is still "running" (e.g. a long GC
    // pause prevented renewal). Poller B takes over.
    clockNow += ttlMs + 1;
    expect(await pollerB.start()).toBe(true);

    // Poller A still believes it is running, but it no longer owns the lease.
    expect(pollerA.isRunning()).toBe(true);
    const staleResult = await pollerA.pollOnce();
    expect(staleResult.advanced).toBe(false);
    expect(staleResult.cursor).toBe(1);

    // Poller B, the current owner, can advance the cursor.
    const ownerResult = await pollerB.pollOnce();
    expect(ownerResult.advanced).toBe(true);
    expect(ownerResult.cursor).toBe(1);

    await pollerB.stopGracefully();
  });
});