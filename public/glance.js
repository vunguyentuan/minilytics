/* Glance snippet. Options on the script tag: data-site (required), data-api,
   data-cookieless (no cookie: day-scoped server-side hash instead),
   data-attribution (remember first touch in localStorage), data-no-outbound. */
(function(){
var d=document,w=window,s=d.currentScript,site=s&&s.getAttribute("data-site");
if(!site||navigator.webdriver)return;
var api=(s.getAttribute("data-api")||s.src.replace(/\/glance\.js.*$/,""))+"/api/v1/collect",
C="_glance_vid",A="glance_attr",last,vid=null,act=Date.now(),
has=function(a){return s.hasAttribute(a)};
function readCookie(){var m=d.cookie.match(new RegExp("(?:^|; )"+C+"=([^;]+)"));return m?m[1]:null}
function writeCookie(v){
  var h=location.hostname.split("."),tail=";path=/;max-age=34560000;samesite=lax"+(location.protocol=="https:"?";secure":""),i;
  // Widest domain that will take it, so subdomains share one visitor.
  for(i=h.length-2;i>0;i--){d.cookie=C+"="+v+tail+";domain=."+h.slice(i).join(".");if(readCookie()==v)return}
  d.cookie=C+"="+v+tail;
}
if(!has("data-cookieless")){
  try{vid=readCookie()||localStorage.getItem(C)}catch(e){vid=readCookie()}
  if(!vid||!/^[\w.-]{12,64}$/.test(vid))vid=(w.crypto&&crypto.randomUUID?crypto.randomUUID().replace(/-/g,""):(Date.now().toString(36)+Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2)));
  writeCookie(vid);
  try{localStorage.setItem(C,vid)}catch(e){}
}
function send(n,x){
  var u=location.href;
  if(n=="pageview"){if(u===last)return;last=u}
  var b=JSON.stringify({s:site,n:n,u:u,r:d.referrer,w:screen.width,tz:Intl.DateTimeFormat().resolvedOptions().timeZone,x:x||null,v:vid,t:d.title});
  if(!(navigator.sendBeacon&&navigator.sendBeacon(api,b)))fetch(api,{method:"POST",body:b,keepalive:true,headers:{"Content-Type":"text/plain"}}).catch(function(){});
}
var h=history,ps=h.pushState;
h.pushState=function(){ps.apply(h,arguments);setTimeout(function(){send("pageview")},100)};
addEventListener("popstate",function(){setTimeout(function(){send("pageview")},100)});
// Engagement: a heartbeat while the page is visible and someone has been
// active in the last ten minutes, and one more as the page is hidden, so
// visit duration and the live view reflect people reading.
["mousedown","keydown","scroll","touchstart","mousemove"].forEach(function(e){addEventListener(e,function(){act=Date.now()},{passive:true})});
setInterval(function(){if(d.visibilityState=="visible"&&Date.now()-act<6e5)send("$ping")},3e4);
d.addEventListener("visibilitychange",function(){if(d.visibilityState=="hidden")send("$ping")});
var g=w.glance=function(n,x){n=n&&String(n);if(n&&n!="pageview"&&n.charAt(0)!="$")send(n.slice(0,60),x)};
g.identify=function(id,traits){var x={};if(id&&typeof id=="object")traits=id;else if(id!=null)x.id=String(id);for(var k in traits||{})x[k]=traits[k];send("$identify",x)};
g.visitor=function(){return vid};
g.attribution=function(){try{return JSON.parse(localStorage.getItem(A))}catch(z){return null}};
// Spread into a checkout's metadata so the sale joins this visitor's journey.
g.metadata=function(){var a=g.attribution()||{},m={};if(vid)m.glance_vid=vid;if(a.r)m.attr_ref=a.r;if(a.l)m.attr_landing=a.l;return m};
if(has("data-attribution")){try{var a=g.attribution();if(!a||a.t<Date.now()-7776e6)localStorage.setItem(A,JSON.stringify({r:d.referrer,l:location.href,t:Date.now()}))}catch(z){}}
if(!has("data-no-outbound"))d.addEventListener("click",function(e){
  var a=e.target&&e.target.closest&&e.target.closest("a[href]");
  if(a&&a.host&&a.host!=location.host&&/^https?:/.test(a.protocol))send("Outbound link",{url:a.href.split("?")[0].slice(0,200)});
},true);
send("pageview");
})();
