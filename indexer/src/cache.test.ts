import { test } from "node:test";
import assert from "node:assert/strict";
import { BoundedCache, makeCacheKey } from "./cache";

test("BoundedCache stores and retrieves values", async () => {
  const cache = new BoundedCache<{ id: string; name: string }>({ maxEntries: 10, ttlMs: 5000, enabled: true });
  const value = { id: "circle1", name: "Test Circle" };
  
  cache.set("key1", value);
  const retrieved = cache.get("key1");
  
  assert.deepEqual(retrieved, value);
});

test("BoundedCache returns null for missing keys", async () => {
  const cache = new BoundedCache<string>({ enabled: true });
  const result = cache.get("nonexistent");
  assert.equal(result, null);
});

test("BoundedCache respects enabled flag", async () => {
  const cache = new BoundedCache<string>({ enabled: false });
  cache.set("key1", "value1");
  const result = cache.get("key1");
  assert.equal(result, null);
});

test("BoundedCache evicts LRU entry when maxEntries is reached", async () => {
  const cache = new BoundedCache<number>({ maxEntries: 2, ttlMs: 60000, enabled: true });
  
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.get("a"), 1); // Access 'a' to update LRU order
  cache.set("c", 3); // This should evict 'b', not 'a'
  
  assert.equal(cache.get("a"), 1);
  assert.equal(cache.get("b"), null);
  assert.equal(cache.get("c"), 3);
});

test("BoundedCache expires entries after TTL", async () => {
  const cache = new BoundedCache<string>({ maxEntries: 10, ttlMs: 100, enabled: true });
  
  cache.set("key1", "value1");
  assert.equal(cache.get("key1"), "value1");
  
  // Wait for expiry
  await new Promise(resolve => setTimeout(resolve, 150));
  
  assert.equal(cache.get("key1"), null);
});

test("BoundedCache clears all entries", async () => {
  const cache = new BoundedCache<number>({ enabled: true });
  
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  
  cache.clear();
  
  assert.equal(cache.get("a"), null);
  assert.equal(cache.get("b"), null);
  assert.equal(cache.get("c"), null);
  assert.equal(cache.stats().entries, 0);
});

test("BoundedCache returns correct statistics", async () => {
  const cache = new BoundedCache<string>({ maxEntries: 100, enabled: true });
  
  cache.set("key1", "value1");
  cache.set("key2", "value2");
  
  const stats = cache.stats();
  assert.equal(stats.entries, 2);
  assert.equal(stats.enabled, true);
  assert.ok(stats.estimatedSizeBytes > 0);
});

test("makeCacheKey generates consistent hashes", async () => {
  const key1 = makeCacheKey("address1", "field1", "field2");
  const key2 = makeCacheKey("address1", "field1", "field2");
  const key3 = makeCacheKey("address1", "field1", "field3");
  
  assert.equal(key1, key2);
  assert.notEqual(key1, key3);
  assert.match(key1, /^[a-f0-9]{64}$/); // SHA256 hex
});
