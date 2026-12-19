import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  ensureDeploymentIdentity,
  resetDeploymentIdentity,
  getDeploymentIdentity,
  DeploymentIdentityMismatchError,
} from './deploymentIdentity';
import {
  computeSafeCursor,
  buildHealthStatus,
  FinalityMode,
} from './finality';

describe('deployment identity enforcement', () => {
  let db: Database.Database;

  beforeEach(() => {
    db = new Database(':memory:');
  });

  afterEach(() => {
    db.close();
  });

  it('records the configured identity on first startup when no row exists', () => {
    const identity = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      factoryAddress: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    };

    expect(getDeploymentIdentity(db)).toBeNull();

    ensureDeploymentIdentity(db, identity);

    const stored = getDeploymentIdentity(db);
    expect(stored).not.toBeNull();
    expect(stored?.networkPassphrase).toBe(identity.networkPassphrase);
    expect(stored?.factoryAddress).toBe(identity.factoryAddress);
  });

  it('succeeds on restart with a matching identity', () => {
    const identity = {
      networkPassphrase: 'Public Global Stellar Network ; September 2015',
      factoryAddress: 'CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    };

    ensureDeploymentIdentity(db, identity);
    expect(() => ensureDeploymentIdentity(db, identity)).not.toThrow();

    const stored = getDeploymentIdentity(db);
    expect(stored?.networkPassphrase).toBe(identity.networkPassphrase);
    expect(stored?.factoryAddress).toBe(identity.factoryAddress);
  });

  it('throws an actionable error naming both values when the network passphrase mismatches', () => {
    const original = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      factoryAddress: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    };
    const conflicting = {
      networkPassphrase: 'Public Global Stellar Network ; September 2015',
      factoryAddress: original.factoryAddress,
    };

    ensureDeploymentIdentity(db, original);

    let caught: unknown;
    try {
      ensureDeploymentIdentity(db, conflicting);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(DeploymentIdentityMismatchError);
    const message = (caught as Error).message;
    expect(message).toContain(original.networkPassphrase);
    expect(message).toContain(conflicting.networkPassphrase);
    expect(message.toLowerCase()).toContain('reset');
  });

  it('throws an actionable error naming both values when the factory address mismatches', () => {
    const original = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      factoryAddress: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    };
    const conflicting = {
      networkPassphrase: original.networkPassphrase,
      factoryAddress: 'CDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
    };

    ensureDeploymentIdentity(db, original);

    let caught: unknown;
    try {
      ensureDeploymentIdentity(db, conflicting);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(DeploymentIdentityMismatchError);
    const message = (caught as Error).message;
    expect(message).toContain(original.factoryAddress);
    expect(message).toContain(conflicting.factoryAddress);
    expect(message.toLowerCase()).toContain('reset');
  });

  it('clears the identity on explicit reset and allows a new deployment to be recorded', () => {
    const first = {
      networkPassphrase: 'Test SDF Network ; September 2015',
      factoryAddress: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4',
    };
    const second = {
      networkPassphrase: 'Public Global Stellar Network ; September 2015',
      factoryAddress: 'CBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    };

    ensureDeploymentIdentity(db, first);
    expect(getDeploymentIdentity(db)?.factoryAddress).toBe(first.factoryAddress);

    resetDeploymentIdentity(db);
    expect(getDeploymentIdentity(db)).toBeNull();

    expect(() => ensureDeploymentIdentity(db, second)).not.toThrow();
    const stored = getDeploymentIdentity(db);
    expect(stored?.networkPassphrase).toBe(second.networkPassphrase);
    expect(stored?.factoryAddress).toBe(second.factoryAddress);
  });
});

describe('finality semantics', () => {
  it('caps cursor advancement at rpcLatestLedger - confirmationLedgers in finalized mode', () => {
    const rpcLatestLedger = 1000;
    const confirmationLedgers = 5;
    const currentCursor = 990;

    const nextCursor = computeSafeCursor({
      mode: FinalityMode.Finalized,
      rpcLatestLedger,
      confirmationLedgers,
      currentCursor,
    });

    expect(nextCursor).toBe(rpcLatestLedger - confirmationLedgers);
    expect(nextCursor).toBe(995);
  });

  it('does not advance the cursor when the finalized height is below the current cursor', () => {
    const nextCursor = computeSafeCursor({
      mode: FinalityMode.Finalized,
      rpcLatestLedger: 1000,
      confirmationLedgers: 10,
      currentCursor: 995,
    });

    expect(nextCursor).toBe(995);
  });

  it('allows the cursor to reach the latest observed ledger in latest mode', () => {
    const nextCursor = computeSafeCursor({
      mode: FinalityMode.Latest,
      rpcLatestLedger: 1000,
      confirmationLedgers: 5,
      currentCursor: 990,
    });

    expect(nextCursor).toBe(1000);
  });

  it('reports the finalized height with correct labels in health output', () => {
    const health = buildHealthStatus({
      mode: FinalityMode.Finalized,
      rpcLatestLedger: 1000,
      confirmationLedgers: 5,
      indexedLedger: 995,
    });

    expect(health.indexedLedger).toBe(995);
    expect(health.finalityMode).toBe('finalized');
    expect(health.confirmationLedgers).toBe(5);
    expect(health.rpcLatestLedger).toBe(1000);
    expect(health.ledgerLabel).toBe('finalized');
    expect(health.ledgerLabel).not.toBe('latest');
  });

  it('reports the latest observed height with correct labels in latest mode', () => {
    const health = buildHealthStatus({
      mode: FinalityMode.Latest,
      rpcLatestLedger: 1000,
      confirmationLedgers: 0,
      indexedLedger: 1000,
    });

    expect(health.indexedLedger).toBe(1000);
    expect(health.finalityMode).toBe('latest');
    expect(health.confirmationLedgers).toBe(0);
    expect(health.rpcLatestLedger).toBe(1000);
    expect(health.ledgerLabel).toBe('latest');
    expect(health.ledgerLabel).not.toBe('finalized');
  });
});