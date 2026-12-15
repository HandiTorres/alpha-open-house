/* Alpha Sports site tracking. One line on any page:
   <script src="https://<this app>/t.js" data-site="alpha-site" async></script>
   Sends pageviews, link and button clicks, and "identify" when a form with an email is sent.
   Data goes to the Alpha Live database (one home for everything); nothing goes to third parties. */
(function () {
  if (window.alphaTrack) return;
  var s = document.currentScript;
  var site = (s && s.getAttribute("data-site")) || location.hostname;
  var api = (s && s.src ? new URL(s.src).origin : "") + "/api/t";
  var rid = function () { return Math.random().toString(36).slice(2) + Date.now().toString(36); };
  var ck = function (n) { var m = document.cookie.match("(?:^|; )" + n + "=([^;]*)"); return m ? decodeURIComponent(m[1]) : null; };
  var setCk = function (n, v, sec) {
    document.cookie = n + "=" + encodeURIComponent(v) + "; path=/; max-age=" + sec + "; samesite=lax" + (location.protocol === "https:" ? "; secure" : "");
  };
  var ls = function (k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
  var vid = ls("al_vid") || ck("al_vid") || rid();
  ls("al_vid", vid); setCk("al_vid", vid, 31536000);
  var sid = ck("al_sid") || rid();
  var q = new URLSearchParams(location.search), utm = {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_content"].forEach(function (k) { if (q.get(k)) utm[k] = q.get(k).slice(0, 120); });
  try {
    if (Object.keys(utm).length) sessionStorage.setItem("al_utm", JSON.stringify(utm));
    else utm = JSON.parse(sessionStorage.getItem("al_utm") || "{}");
  } catch (e) {}
  var ref = "";
  try { ref = document.referrer && new URL(document.referrer).host !== location.host ? document.referrer : ""; } catch (e) {}

  function send(type, extra) {
    setCk("al_sid", sid, 1800); // a visit ends after 30 minutes idle
    var p = { site: site, vid: vid, sid: sid, type: type, host: location.host, path: location.pathname, title: (document.title || "").slice(0, 200), ref: ref, utm: utm };
    for (var k in extra || {}) p[k] = extra[k];
    var b = JSON.stringify(p);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(api, new Blob([b], { type: "text/plain" }))) return;
    } catch (e) {}
    try { fetch(api, { method: "POST", body: b, keepalive: true, mode: "no-cors", headers: { "content-type": "text/plain" } }); } catch (e) {}
  }

  var last = "";
  function pageview() { if (location.pathname + location.search === last) return; last = location.pathname + location.search; send("pageview"); }
  ["pushState", "replaceState"].forEach(function (m) {
    var o = history[m];
    history[m] = function () { var r = o.apply(this, arguments); setTimeout(pageview, 0); return r; };
  });
  addEventListener("popstate", pageview);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pageview); else pageview();

  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest && e.target.closest("[data-track],a,button");
    if (!el) return;
    var label = el.getAttribute("data-track") || (el.innerText || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!label) return;
    send("click", { label: label, href: el.getAttribute && el.getAttribute("href") ? String(el.getAttribute("href")).slice(0, 300) : "" });
  }, true);

  document.addEventListener("submit", function (e) {
    var f = e.target, i = f && f.querySelector && f.querySelector('input[type=email],input[name*=email i]');
    if (i && /@/.test(i.value)) send("identify", { email: i.value.trim().slice(0, 200) });
  }, true);

  window.alphaTrack = {
    track: function (label) { send("click", { label: String(label).slice(0, 80) }); },
    identify: function (email) { if (/@/.test(email || "")) send("identify", { email: String(email).slice(0, 200) }); },
    visitor: vid,
  };
})();
