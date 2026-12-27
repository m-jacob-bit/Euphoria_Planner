const CACHE = 'queen-valley-v10-live-tracker-privacy';
const ASSETS = ['./','./index.html','./styles.css','./app.js','./expenses.js','./live-tracker.js','./privacy.html','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
const ASSET_URLS = new Set(ASSETS.map(asset => new URL(asset,self.registration.scope).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('queen-valley-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||!ASSET_URLS.has(event.request.url))return;
  if(event.request.mode==='navigate'){
    event.respondWith(fetch(event.request).catch(()=>caches.open(CACHE).then(cache=>cache.match('./index.html'))));
  }else{
    event.respondWith(caches.open(CACHE).then(cache=>cache.match(event.request)).then(hit=>hit||fetch(event.request)));
  }
});
