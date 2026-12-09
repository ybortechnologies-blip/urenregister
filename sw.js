// Offline: de app zelf altijd beschikbaar, nieuwe versie wordt op de achtergrond opgehaald.
var CACHE='uren-v4';
var FILES=['./','index.html','app.js','manifest.json','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',function(e){ e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(FILES); })); self.skipWaiting(); });
self.addEventListener('activate',function(e){ e.waitUntil(caches.keys().then(function(ks){ return Promise.all(ks.filter(function(k){ return k!==CACHE; }).map(function(k){ return caches.delete(k); })); })); self.clients.claim(); });
self.addEventListener('fetch',function(e){
  var u=new URL(e.request.url);
  if(e.request.method!=='GET') return;
  if(u.origin===location.origin){
    if(u.pathname.endsWith('seed.json')) return;
    // netwerk eerst (altijd de nieuwste versie), anders uit cache
    e.respondWith(fetch(e.request,{cache:'no-cache'}).then(function(r){ var c=r.clone(); caches.open(CACHE).then(function(ca){ ca.put(e.request,c); }); return r; }).catch(function(){ return caches.match(e.request).then(function(m){ return m||caches.match('index.html'); }); }));
  } else if(u.hostname==='cdnjs.cloudflare.com' || u.hostname.indexOf('fonts.g')===0){
    e.respondWith(caches.match(e.request).then(function(m){ return m||fetch(e.request).then(function(r){ var c=r.clone(); caches.open(CACHE).then(function(ca){ ca.put(e.request,c); }); return r; }); }));
  }
});
