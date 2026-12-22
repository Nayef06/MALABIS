const DEFAULT_CACHE_TTL_SECONDS = 300;

let client;
let connectPromise;

function cacheTtlSeconds() {
  const configuredTtl = Number.parseInt(process.env.CACHE_TTL_SECONDS ?? "", 10);
  return Number.isInteger(configuredTtl) && configuredTtl > 0
    ? configuredTtl
    : DEFAULT_CACHE_TTL_SECONDS;
}

export async function initializeRedis() {
  const url = process.env.REDIS_URL;
  if (!url) {
    console.log("Redis caching disabled (REDIS_URL is not set)");
    return null;
  }

  if (client?.isReady) return client;
  if (connectPromise) return connectPromise;

  connectPromise = Promise.resolve()
    .then(async () => {
      const { createClient } = await import("redis");
      client = createClient({
        url,
        // Let cache helpers fall back immediately if Redis disconnects.
        disableOfflineQueue: true,
        socket: {
          connectTimeout: 5000,
          reconnectStrategy: (retries) => (
            retries > 3 ? false : Math.min(retries * 100, 1000)
          ),
        },
      });

      client.on("error", (error) => {
        console.error("Redis error:", error.message);
      });

      await client.connect();
      console.log("Connected to Redis");
      return client;
    })
    .catch((error) => {
      // Redis is an optimization. Keep the API available if it is down.
      console.error("Redis unavailable; continuing without cache:", error.message);
      client = undefined;
      return null;
    })
    .finally(() => {
      connectPromise = undefined;
    });

  return connectPromise;
}

export function redisStatus() {
  if (!process.env.REDIS_URL) return "disabled";
  return client?.isReady ? "connected" : "disconnected";
}

export async function getCachedJsonEntry(key) {
  if (!client?.isReady) return null;

  try {
    const json = await client.get(key);
    return json === null ? null : { data: JSON.parse(json), json };
  } catch (error) {
    console.error(`Redis GET failed for ${key}:`, error.message);
    return null;
  }
}

export async function getCachedJson(key) {
  return (await getCachedJsonEntry(key))?.data ?? null;
}

export async function setCachedJson(key, value) {
  if (!client?.isReady) return;

  try {
    const json = JSON.stringify(value);
    await client.set(key, json, { EX: cacheTtlSeconds() });
    return json;
  } catch (error) {
    console.error(`Redis SET failed for ${key}:`, error.message);
  }
}

export async function deleteCachedKeys(...keys) {
  // A mutation during startup must invalidate any previous instance's cache.
  if (connectPromise) await connectPromise;
  if (!client?.isReady || keys.length === 0) return;

  try {
    await client.del(keys);
  } catch (error) {
    console.error("Redis cache invalidation failed:", error.message);
  }
}
