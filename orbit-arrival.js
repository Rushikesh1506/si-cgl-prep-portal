/* orbit-arrival.js - one-shot light fade after the ORBIT sign-in cinematic.
   login.html sets sessionStorage "orbit_arrival" just before navigating; this
   covers the page in the same pearl/gold light and fades it out once the page
   has parsed. Does nothing on normal visits, never blocks input. */
(function () {
  "use strict";
  try {
    if (sessionStorage.getItem("orbit_arrival") !== "1") return;
    sessionStorage.removeItem("orbit_arrival");
  } catch (e) { return; }
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ms = reduce ? 280 : 700;
  var veil = document.createElement("div");
  veil.setAttribute("aria-hidden", "true");
  veil.style.cssText = "position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:1;" +
    "background:radial-gradient(circle at 50% 50%,#fffef9 0%,#fff7e2 28%,#ffe6b0 55%,#f5ead2 100%);" +
    "transition:opacity " + ms + "ms ease-out";
  document.documentElement.appendChild(veil);
  function fade() {
    requestAnimationFrame(function () { requestAnimationFrame(function () { veil.style.opacity = "0"; }); });
    setTimeout(function () { veil.remove(); }, ms + 150);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fade);
  else fade();
})();
