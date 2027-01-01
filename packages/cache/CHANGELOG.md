# @cutils/cache

## 0.11.0

## 0.10.0

## 0.9.0

## 0.8.1

## 0.8.0

## 0.7.0

### Minor Changes

- elf consumer entry: ./elf export for npm-static builds

## 0.6.0

## 0.5.0

## 0.4.0

## 0.3.0

### Minor Changes

- Rename @chttp/cache to @cutils/cache (scope correction; same code, same API).

## 0.2.0

## 0.1.0

### Minor Changes

- Initial release: Map-based LRU+TTL memory cache with lru-cache parity semantics — `get` bumps recency, `peek`/`has` do not, lazy TTL purge on access, LRU eviction past `max`. `Cache<V>` is a phantom-generic alias over `CacheCore` for scriptc compatibility; misses return `null`, `has()` disambiguates stored nulls.
