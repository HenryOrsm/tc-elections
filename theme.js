/* Light / dark mode. Remembers the choice; defaults to the device setting. */
(function () {
  'use strict';
  var K = 'site-theme';
  function saved() { try { return localStorage.getItem(K); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(K, v); } catch (e) {} }
  var cur = saved() || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function apply() { document.documentElement.setAttribute('data-theme', cur); }
  apply();
  function mount() {
    var host = document.querySelector('.live') || document.querySelector('.topbar-in');
    if (!host) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'link-btn'; b.id = 'theme-toggle';
    function label() { b.textContent = cur === 'dark' ? 'Light mode' : 'Dark mode'; b.setAttribute('aria-pressed', cur === 'dark' ? 'true' : 'false'); }
    b.onclick = function () { cur = cur === 'dark' ? 'light' : 'dark'; save(cur); apply(); label(); };
    label(); host.appendChild(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
