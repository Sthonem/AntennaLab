/* AntennaLab — theme + accent switcher.
   Load EARLY in <head> (before paint) to avoid a flash:
     <script src="../../theme-toggle.js"></script>
   Sets data-theme ("light") and data-accent ("amber") on <html>, persisted to
   localStorage. Exposes window.ALTheme and fires an "al-theme" event on change. */
(function () {
  var KT = 'al-theme', KA = 'al-accent';
  var html = document.documentElement;

  function apply() {
    var t = localStorage.getItem(KT) || 'dark';
    var a = localStorage.getItem(KA) || 'mint';
    if (t === 'light') html.setAttribute('data-theme', 'light'); else html.removeAttribute('data-theme');
    if (a === 'amber') html.setAttribute('data-accent', 'amber'); else html.removeAttribute('data-accent');
    return { theme: t, accent: a };
  }
  apply();

  window.ALTheme = {
    get: function () { return { theme: localStorage.getItem(KT) || 'dark', accent: localStorage.getItem(KA) || 'mint' }; },
    setTheme: function (t) { localStorage.setItem(KT, t); apply(); window.dispatchEvent(new Event('al-theme')); },
    setAccent: function (a) { localStorage.setItem(KA, a); apply(); window.dispatchEvent(new Event('al-theme')); },
    toggleTheme: function () { this.setTheme((localStorage.getItem(KT) || 'dark') === 'dark' ? 'light' : 'dark'); },
    toggleAccent: function () { this.setAccent((localStorage.getItem(KA) || 'mint') === 'mint' ? 'amber' : 'mint'); },
  };
})();
