// Офлайн-режим: оболочка и картинки кэшируются; страница и скрипты обновляются из сети, когда она есть.
var V='back-v32';
var CORE=["./", "index.html", "anim.js", "coach.js", "tgbk.js", "ydsync.js", "reps.js?v=26", "feel.js?v=2", "train.js?v=1", "adapt.js?v=1", "report.js?v=4", "pdf-font.js?v=1", "report-pdf.js?v=3", "fonts/LiberationSans-Report.ttf", "fonts/LiberationSans-Bold-Report.ttf", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", "favicon-32.png", "icon.svg", "gif/ph-1-1.webp", "gif/ph-30-1.webp", "gif/ph-1-2.webp", "gif/ph-10-1.webp", "gif/ph-10-2.webp", "gif/ph-12-1.webp", "gif/ph-12-2.webp", "gif/ph-14-1.webp", "gif/ph-14-2.webp", "gif/ph-16-1.webp", "gif/ph-16-2.webp", "gif/ph-17-1.webp", "gif/ph-17-2.webp", "gif/ph-18-1.webp", "gif/ph-18-2.webp", "gif/ph-19-1.webp", "gif/ph-19-2.webp", "gif/ph-2-1.webp", "gif/ph-2-2.webp", "gif/ph-20-1.webp", "gif/ph-21-1.webp", "gif/ph-21-2.webp", "gif/ph-23-1.webp", "gif/ph-23-2.webp", "gif/ph-24-1.webp", "gif/ph-24-2.webp", "gif/ph-4-1.webp", "gif/ph-4-2.webp", "gif/ph-6-1.webp", "gif/ph-6-2.webp", "gif/ph-8-1.webp", "gif/ph-8-2.webp"];
var DEMOS=[1,2,4,6,8,10,12,14,16,17,18,19,20,21,23,24,25,30].flatMap(function(id){
  return ['gif/ex-'+id+'.gif','gif/ex-'+id+'-still.webp'];
});
self.addEventListener('install',function(e){
  e.waitUntil(caches.open(V).then(function(c){return c.addAll(CORE).then(function(){
    return Promise.allSettled(DEMOS.map(function(path){ return c.add(path); }));
  });}).then(function(){return self.skipWaiting();}));
});
self.addEventListener('activate',function(e){
  e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==V;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));
});
self.addEventListener('fetch',function(e){
  var r=e.request; if(r.method!=='GET') return;
  var u=new URL(r.url); if(u.origin!==location.origin) return;
  if(/\/gif\/ex-\d+(?:\.gif|-still\.webp)$/.test(u.pathname)){
    e.respondWith(caches.open(V).then(function(c){
      return c.match(r).then(function(hit){
        if(hit) return hit;
        return fetch(r).then(function(res){
          if(!res.ok) return res;
          return c.put(r,res.clone()).then(function(){ return res; },function(){ return res; });
        });
      });
    }));
    return;
  }
  if(/\.(webp|png|svg)$/.test(u.pathname)){ // картинки: сразу из кэша, фоном обновляем
    e.respondWith(caches.open(V).then(function(c){return c.match(r).then(function(hit){
      var net=fetch(r).then(function(res){ if(res&&res.ok) c.put(r,res.clone()); return res; }).catch(function(){return hit;});
      return hit||net;
    });}));
    return;
  }
  e.respondWith(fetch(r).then(function(res){ // страница и скрипты: сначала сеть, без сети из кэша
    if(res&&res.ok){ var cp=res.clone(); caches.open(V).then(function(c){c.put(r,cp);}); }
    return res;
  }).catch(function(){return caches.match(r).then(function(h){return h||caches.match('index.html');});}));
});
