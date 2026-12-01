/*
 * Twenty Floors service worker: keeps /assets/ files (portraits, models, music) after the first download so a slow or
 * flaky connection only pays for them once. Cache-first for those assets only; the page, scripts and styles are left to
 * the browser (network, as always), so a new build arrives on the next load. The cache name carries the build id (the page
 * registers "sw.js?b=<id>"); on activate every cache of another build is deleted. Every step is wrapped: if anything
 * fails the request simply goes to the network, so the game loads whether or not this worker works.
 */
'use strict';

var PREFIX = 'tf-assets-';

function buildIdOf(url) {
  try {
    var b = new URL(url).searchParams.get('b');
    return b && /^[A-Za-z0-9._-]{1,40}$/.test(b) ? b : 'dev';
  } catch (e) {
    return 'dev';
  }
}

function cacheNameFor(buildId) {
  return PREFIX + buildId;
}

/** Cache names that belong to this worker but not to the current build. */
function staleCaches(names, current) {
  return names.filter(function (n) {
    return n.indexOf(PREFIX) === 0 && n !== current;
  });
}

/** Only same-origin GETs of data files under an /assets/ folder, without a Range header (audio seeks), are ours. Code stays network-first. */
function shouldCache(method, url, origin, hasRange) {
  if (method !== 'GET' || hasRange) return false;
  try {
    var u = new URL(url);
    return u.origin === origin && /\/assets\//.test(u.pathname) && !/\.(?:js|mjs|css|html|map)$/.test(u.pathname);
  } catch (e) {
    return false;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { PREFIX: PREFIX, buildIdOf: buildIdOf, cacheNameFor: cacheNameFor, staleCaches: staleCaches, shouldCache: shouldCache };
}

if (typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope) {
  var CACHE = cacheNameFor(buildIdOf(self.location.href));

  self.addEventListener('install', function () {
    self.skipWaiting();
  });

  self.addEventListener('activate', function (event) {
    event.waitUntil(
      caches
        .keys()
        .then(function (names) {
          return Promise.all(
            staleCaches(names, CACHE).map(function (n) {
              return caches.delete(n);
            }),
          );
        })
        .then(function () {
          return self.clients.claim();
        })
        .catch(function () {}),
    );
  });

  self.addEventListener('fetch', function (event) {
    var req = event.request;
    if (!shouldCache(req.method, req.url, self.location.origin, req.headers.has('range'))) return;
    event.respondWith(
      caches
        .open(CACHE)
        .then(function (cache) {
          return cache.match(req).then(function (hit) {
            if (hit) return hit;
            return fetch(req).then(function (res) {
              // Only whole, successful, same-origin answers are kept.
              if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone()).catch(function () {});
              return res;
            });
          });
        })
        .catch(function () {
          return fetch(req);
        }),
    );
  });
}
