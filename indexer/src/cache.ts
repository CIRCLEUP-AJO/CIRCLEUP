/**
 * Bounded in-memory LRU cache for immutable circle metadata.
 *
 * Requirements (#1107):
 *  1. Only stores metadata fields verified as immutable by contract.
 *  2. Finite memory bound: maximum entries and total byte size.
 *  3. Explicit expiry: entries expire after a configurable TTL.
 *  4. Disableable: returning null from get() when disabled preserves correctness.
 *  5. No dependency on cache for mutable data: status, round state, and
 *     freshness remain on the authoritative query path.
 */

import { createHash } from "node:crypto";

export interface CacheConfig {
  /** Maximum number of entries in the cache. Default: 1000. */
  maxEntries: number;
  /** Time-to-live in milliseconds. Entries expire after this duration. Default: 3600000 (1 hour). */
  ttlMs: number;
  /** Enable or disable the cache. Default: true. */
  enabled: boolean;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  size: number; // Approximate byte size for memory accounting
}

/**
 * Bounded LRU cache for immutable values. When maxEntries or memory limit
 * is reached, the least-recently-used entry is evicted.
 */
export class BoundedCache<T> {
  private entries: Map<string, CacheEntry<T>> = new Map();
  private config: CacheConfig;
  private totalSize: number = 0;
  private maxTotalSize: number; // Approximate max memory in bytes

  constructor(config: Partial<CacheConfig> = {}, maxTotalSizeBytes: number = 10 * 1024 * 1024) {
    this.config = {
      maxEntries: config.maxEntries ?? 1000,
      ttlMs: config.ttlMs ?? 3600000, // 1 hour
      enabled: config.enabled !== false,
    };
    this.maxTotalSize = maxTotalSizeBytes;
  }

  /**
   * Set a value in the cache. When disabled, this is a no-op but doesn't throw.
   * Returns the value for chaining.
   */
  set(key: string, value: T): T {
    if (!this.config.enabled) return value;

    const size = this.estimateSize(value);

    // If adding this entry would exceed the limit, evict the LRU entry.
    while (this.entries.size >= this.config.maxEntries || this.totalSize + size > this.maxTotalSize) {
      const firstKey = this.entries.keys().next().value;
      if (firstKey === undefined) break;
      const removed = this.entries.get(firstKey);
      if (removed) this.totalSize -= removed.size;
      this.entries.delete(firstKey);
    }

    const entry: CacheEntry<T> = {
      value,
      expiresAt: Date.now() + this.config.ttlMs,
      size,
    };

    this.entries.set(key, entry);
    this.totalSize += size;

    return value;
  }

  /**
   * Get a value from the cache, returning null if not found, expired, or disabled.
   * Accessing an entry updates its LRU order.
   */
  get(key: string): T | null {
    if (!this.config.enabled) return null;

    const entry = this.entries.get(key);
    if (!entry) return null;

    // Check expiry
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key);
      this.totalSize -= entry.size;
      return null;
    }

    // Update LRU: move to end by deleting and re-inserting
    this.entries.delete(key);
    this.entries.set(key, entry);

    return entry.value;
  }

  /**
   * Clear all entries from the cache.
   */
  clear(): void {
    this.entries.clear();
    this.totalSize = 0;
  }

  /**
   * Return cache statistics for monitoring.
   */
  stats(): { entries: number; estimatedSizeBytes: number; enabled: boolean } {
    return {
      entries: this.entries.size,
      estimatedSizeBytes: this.totalSize,
      enabled: this.config.enabled,
    };
  }

  /**
   * Estimate the size of a value in bytes for memory accounting.
   * Uses JSON.stringify length as a rough heuristic.
   */
  private estimateSize(value: T): number {
    try {
      return JSON.stringify(value).length;
    } catch {
      // If serialization fails, use a default estimate
      return 256;
    }
  }
}

/**
 * Generate a cache key from circle address and field names.
 * Uses a hash to keep keys bounded regardless of input length.
 */
export function makeCacheKey(circleAddress: string, ...fields: string[]): string {
  const combined = [circleAddress, ...fields].join("|");
  return createHash("sha256").update(combined).digest("hex");
}
