/* Emanuele Palma / Darkroom ASCII. No dependencies.
   Scene engine: a small light field (sun, two ridges, a figure, poles) evaluated per character cell.
   Pointer or tilt moves the viewpoint (parallax by depth); focus slider blurs layers by depth distance. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var COARSE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var lerp = function (a, b, t) { return a + (b - a) * t; };
  var smooth = function (a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  var cover = function (d, s) { return 1 - smooth(-s, s, d); };
  function h2(a, b, c) {
    var h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }

  /* ---------- palette ---------- */
  var STOPS = [[0x2A, 0x4A, 0x8A], [0x23, 0x73, 0xF4], [0x65, 0xD0, 0xF4], [0xF7, 0xF9, 0xEE], [0xF2, 0xF7, 0xA0]];
  function grad(t) {
    t = clamp(t, 0, 1) * (STOPS.length - 1);
    var i = Math.min(STOPS.length - 2, Math.floor(t)), f = t - i, a = STOPS[i], b = STOPS[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  var TN = 16, VN = 6, PAL = [];
  for (var ti = 0; ti < TN; ti++) for (var vi = 0; vi < VN; vi++) {
    var gc = grad(ti / (TN - 1)), kk = 0.30 + 0.70 * (vi / (VN - 1));
    PAL.push('rgb(' + (gc[0] * kk | 0) + ',' + (gc[1] * kk | 0) + ',' + (gc[2] * kk | 0) + ')');
  }

  /* ---------- looks ---------- */
  var LOOKS = ['ascii', 'dots', 'blocks', 'binary', 'words'];
  var RAMP = '.:-=+*#%@', WORD = 'PIXELSANDPEOPLE';
  function glyph(look, val, c, r, t) {
    if (val < 0.045) return '';
    switch (look) {
      case 'dots': return val < 0.18 ? '.' : val < 0.4 ? '·' : val < 0.7 ? '•' : '●';
      case 'blocks': return val < 0.2 ? '░' : val < 0.45 ? '▒' : val < 0.75 ? '▓' : '█';
      case 'binary': return val < 0.14 ? '.' : (h2(c, r, (t * 3) | 0) > 0.5 ? '1' : '0');
      case 'words': { if (val < 0.14) return '.'; var ch = WORD[(c + r * 5) % WORD.length]; return val > 0.5 ? ch : ch.toLowerCase(); }
      default: return RAMP[Math.min(8, Math.floor(val * 8.99))];
    }
  }
  var look = store('ep-look'); if (LOOKS.indexOf(look) < 0) look = 'ascii';
  var listeners = [];
  function setLook(l) {
    if (LOOKS.indexOf(l) < 0) return; look = l; store('ep-look', l);
    $$('[data-look]').forEach(function (b) { var on = b.getAttribute('data-look') === l; b.setAttribute('aria-checked', on); b.classList.toggle('is-on', on); });
    listeners.forEach(function (f) { f(l); });
  }

  /* ---------- layers (far to near). depth d in 0..1 ---------- */
  var FONT = '"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace';
  var LAYERS = [
    { d: 0.15, fn: function (X, Y, s, b, o) {
      var dx = X - 0.28, dy = Y - 0.27, d = Math.sqrt(dx * dx + dy * dy), r = 0.105 * (1 + 0.5 * b);
      var cov = cover(d - r, s), halo = Math.exp(-(d * d) / 0.12) * 0.28 * (1 - cov);
      o.cov = cov + (1 - cov) * halo; o.val = (cov * 0.98 + (1 - cov) * halo * 0.55) / Math.max(o.cov, 1e-4); o.t = 1 - 0.1 * (1 - cov);
    } },
    { d: 0.32, fn: function (X, Y, s, b, o) {
      var h = 0.60 + 0.045 * Math.sin(X * 3.1 + 0.8) + 0.03 * Math.sin(X * 7.3 + 1.7);
      o.cov = cover(h - Y, s); o.val = 0.17 + 0.10 * Math.min(1, (Y - h) * 5); o.t = 0.30;
    } },
    { d: 0.55, fn: function (X, Y, s, b, o) {
      var h = 0.74 - 0.10 * Math.exp(-((X + 0.02) * (X + 0.02)) / 0.12) + 0.025 * Math.sin(X * 5 + 2) + 0.012 * Math.sin(X * 13);
      var rim = Math.exp(-Math.pow((Y - h) / (0.010 + s), 2)) * (Y > h - 0.004 ? 1 : 0);
      o.cov = cover(h - Y, s); o.val = Math.min(1, 0.27 + 0.14 * Math.min(1, (Y - h) * 3) + 0.6 * rim); o.t = 0.42 + 0.48 * rim;
    } },
    { d: 0.78, fn: function (X, Y, s, b, o) {
      var X0 = -0.10, ex = (X - X0) / 0.22, ey = (Y - 0.665) / 0.03, q = Math.sqrt(ex * ex + ey * ey);
      var mound = cover((q - 1) * 0.03, s) * 0.8;
      var hd = Math.sqrt((X - X0) * (X - X0) + (Y - 0.44) * (Y - 0.44)) - 0.034;
      var py = clamp(Y, 0.535, 0.64), bd = Math.sqrt((X - X0) * (X - X0) + (Y - py) * (Y - py)) - lerp(0.046, 0.034, clamp((py - 0.535) / 0.105, 0, 1));
      var fig = cover(Math.min(hd, bd), s);
      o.cov = Math.max(fig, mound); o.val = fig > 0.02 ? lerp(0.45, 0.98, fig) : 0.4; o.t = fig > 0.02 ? lerp(0.4, 0.75, fig) : 0.38;
    } },
    { d: 1.0, fn: function (X, Y, s, b, o) {
      var fade = 1 - 0.55 * b, c1 = cover(Math.abs(X - 0.66) - 0.009, s) * (Y > 0.15 ? 1 : 0), c2 = cover(Math.abs(X + 0.78) - 0.007, s) * (Y > 0.15 ? 1 : 0);
      var u = (X + 0.06) / 0.72, cw = 0;
      if (u >= -1 && u <= 1) { var wy = 0.17 + 0.07 * (1 - u * u); cw = cover(Math.abs(Y - wy) - 0.0035, s) * (1 - 0.6 * b); }
      var gy = 0.95 + 0.02 * Math.sin(X * 4), cg = cover(gy - Y, s);
      var cp = Math.max(c1, c2, cw) * fade;
      o.cov = Math.max(cp, cg * 0.9); o.val = cp > cg * 0.9 ? 0.55 : 0.18; o.t = cp > cg * 0.9 ? 0.22 : 0.12;
    } }
  ];

  /* ---------- Scene ---------- */
  function Scene(canvas, opts) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.o = Object.assign({ anchorD: 0.70, anchorM: 0.5, lens: true, ripple: true, drift: 1, fps: 30, cols: 150, zone: canvas.parentElement, hud: null }, opts || {});
    this.focus = 0.55; this.focusT = 0.55; this.vx = 0; this.vy = 0; this.tx = 0; this.ty = 0;
    this.px = -999; this.py = -999; this.lensA = 0; this.lensT = 0; this.lastMove = -1e9; this.holdUntil = 0;
    this.ripples = []; this.dirty = true; this.vis = true; this.last = 0; this.frame = 7; this.lookOverride = null;
    this.buckets = []; for (var i = 0; i < TN * VN; i++) this.buckets.push([]);
    this.tmp = { cov: 0, val: 0, t: 0 };
    this.resize(); this.bind(); var self = this;
    listeners.push(function () { self.dirty = true; });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { self.resize(); });
    requestAnimationFrame(function (n) { self.tick(n); });
  }
  Scene.prototype.resize = function () {
    var r = this.c.getBoundingClientRect(); if (!r.width || !r.height) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = r.width; this.H = r.height;
    this.c.width = Math.round(this.W * dpr); this.c.height = Math.round(this.H * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fs = clamp(Math.round(this.W / (this.o.cols * 0.6)), 8, 15);
    this.cw = this.fs * 0.6; this.ch = this.fs * 1.15;
    this.cols = Math.ceil(this.W / this.cw); this.rows = Math.ceil(this.H / this.ch);
    this.ctx.font = this.fs + 'px ' + FONT; this.ctx.textAlign = 'center'; this.ctx.textBaseline = 'middle';
    this.dirty = true;
  };
  Scene.prototype.bind = function () {
    var self = this, z = this.o.zone;
    window.addEventListener('resize', function () { self.resize(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { self.vis = e[0].isIntersecting; self.dirty = true; }).observe(this.c);
    function pos(e) { var r = self.c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, r: r }; }
    z.addEventListener('pointermove', function (e) {
      var p = pos(e); self.tx = clamp(p.x / p.r.width * 2 - 1, -1, 1); self.ty = clamp(p.y / p.r.height * 2 - 1, -1, 1);
      self.px = p.x; self.py = p.y; self.lastMove = performance.now();
      if (self.o.lens && (e.pointerType === 'mouse' || e.buttons)) self.lensT = 1; self.dirty = true;
    });
    z.addEventListener('pointerleave', function () { self.lensT = 0; self.lastMove = -1e9; self.dirty = true; });
    z.addEventListener('pointerdown', function (e) {
      var p = pos(e); if (e.target.closest && e.target.closest('a,button,input,label,.w')) return;
      self.tx = clamp(p.x / p.r.width * 2 - 1, -1, 1); self.ty = clamp(p.y / p.r.height * 2 - 1, -1, 1);
      self.px = p.x; self.py = p.y; self.lastMove = performance.now(); if (self.o.lens) self.lensT = 1;
      if (self.o.ripple) self.shutter(p.x, p.y);
    });
    z.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') setTimeout(function () { self.lensT = 0; self.dirty = true; }, 450); });
    if (COARSE && window.DeviceOrientationEvent) {
      var lg = null, lb = null;
      window.addEventListener('deviceorientation', function (e) {
        if (e.gamma == null || !self.vis) return;
        if (lg !== null && Math.abs(e.gamma - lg) < 0.6 && Math.abs(e.beta - lb) < 0.6) return;
        lg = e.gamma; lb = e.beta; self.tx = clamp(e.gamma / 25, -1, 1); self.ty = clamp((e.beta - 50) / 30, -1, 1);
        self.lastMove = performance.now(); self.dirty = true;
      });
    }
  };
  Scene.prototype.shutter = function (x, y) {
    this.ripples.push({ x: x, y: y, t0: performance.now() / 1000 }); this.frame = (this.frame % 49) + 1; this.dirty = true;
    var f = this.o.flash; if (f) { f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
  };
  Scene.prototype.setFocus = function (v, instant) { this.focusT = clamp(v, 0, 1); if (instant || RM) this.focus = this.focusT; this.dirty = true; };
  Scene.prototype.setView = function (vx, vy, ms) { this.tx = vx; this.ty = vy; this.holdUntil = performance.now() + (ms || 1500); this.lastMove = this.holdUntil; this.dirty = true; };
  Scene.prototype.tick = function (now) {
    var self = this; requestAnimationFrame(function (n) { self.tick(n); });
    if (!this.vis || document.hidden || !this.W) return;
    if (now - this.last < 1000 / this.o.fps) return;
    var animating = !RM || this.dirty || this.ripples.length; if (!animating) return;
    this.last = now; var t = now / 1000;
    var active = now - this.lastMove < 2800;
    if (!active && !RM) { this.tx = Math.sin(t * 0.35) * 0.65 * this.o.drift; this.ty = Math.cos(t * 0.27) * 0.35 * this.o.drift; }
    var e = RM ? 1 : 0.09;
    this.vx += (this.tx - this.vx) * e; this.vy += (this.ty - this.vy) * e;
    this.focus += (this.focusT - this.focus) * (RM ? 1 : 0.12);
    this.lensA += (this.lensT - this.lensA) * (RM ? 1 : 0.18);
    var rp = this.ripples; for (var i = rp.length - 1; i >= 0; i--) if (t - rp[i].t0 > 1.5) rp.splice(i, 1);
    this.render(t); this.dirty = false;
    if (this.o.hud) this.o.hud.textContent = 'view ' + (this.vx >= 0 ? '+' : '') + this.vx.toFixed(2) + ' ' + (this.vy >= 0 ? '+' : '') + this.vy.toFixed(2) + '  focus ' + this.focus.toFixed(2) + '  frame ' + ('0' + this.frame).slice(-2) + '/49  ' + (this.lookOverride || look);
  };
  Scene.prototype.render = function (t) {
    var ctx = this.ctx, W = this.W, H = this.H, cw = this.cw, ch = this.ch, o = this.o, B = this.buckets, tmp = this.tmp;
    ctx.clearRect(0, 0, W, H);
    var ax = W * (W < 720 ? o.anchorM : o.anchorD), f = this.focus, vx = this.vx, vy = this.vy;
    var lensR = Math.max(54, Math.min(110, W * 0.075)), lensOn = this.lensA > 0.02 && o.lens;
    var L = LAYERS.map(function (l) { var b = Math.min(1, Math.abs(l.d - f) * 1.15); return { b: b, s: 0.003 + 0.085 * b * b, dx: vx * (l.d - f) * 0.30, dy: vy * (l.d - f) * 0.12, fn: l.fn }; });
    for (var q = 0; q < B.length; q++) B[q].length = 0;
    var curLook = this.lookOverride || look, tq = (t * 8) | 0, rp = this.ripples;
    for (var r = 0; r < this.rows; r++) {
      var py = (r + 0.5) * ch, Y0 = py / H;
      for (var c = 0; c < this.cols; c++) {
        var px = (c + 0.5) * cw, X0 = (px - ax) / H;
        var val = 0.03 + 0.17 * Math.pow(Y0, 1.4), tt = 0.10 + 0.16 * Y0;
        if (Y0 < 0.45 && h2(c, r, 7) > 0.986) { var tw = 0.5 + 0.5 * Math.sin(t * 2 + c * 1.7 + r); val = 0.22 + 0.25 * tw; tt = 0.75; }
        for (var i = 0; i < L.length; i++) {
          var ly = L[i]; ly.fn(X0 - ly.dx, Y0 - ly.dy, ly.s, ly.b, tmp);
          if (tmp.cov > 0.003) { val = lerp(val, tmp.val, tmp.cov); tt = lerp(tt, tmp.t, tmp.cov); }
        }
        for (var k = 0; k < rp.length; k++) {
          var age = t - rp[k].t0, dd = Math.sqrt((px - rp[k].x) * (px - rp[k].x) + (py - rp[k].y) * (py - rp[k].y)) - age * 520;
          var ring = Math.exp(-(dd * dd) / 480) * Math.max(0, 1 - age / 1.4); val += ring * 0.6; tt += ring * 0.4;
        }
        var gl = curLook;
        if (lensOn) {
          var dl = Math.sqrt((px - this.px) * (px - this.px) + (py - this.py) * (py - this.py));
          if (dl < lensR) { var kl = smooth(lensR, lensR * 0.55, dl) * this.lensA; val = Math.min(1, val + 0.45 * kl); tt += (0.9 - tt) * kl * 0.6; if (kl > 0.45) gl = 'binary'; }
        }
        val += (h2(c, r, tq) - 0.5) * 0.10;
        var ch2 = glyph(gl, val, c, r, t); if (!ch2) continue;
        var bi = Math.round(clamp(tt, 0, 1) * (TN - 1)) * VN + Math.round(clamp(val, 0, 1) * (VN - 1));
        B[bi].push(px, py, ch2);
      }
    }
    for (var b2 = 0; b2 < B.length; b2++) { var a = B[b2]; if (!a.length) continue; ctx.fillStyle = PAL[b2]; for (var j = 0; j < a.length; j += 3) ctx.fillText(a[j + 2], a[j], a[j + 1]); }
    /* birds */
    ctx.fillStyle = PAL[(TN - 3) * VN + VN - 1];
    for (var n = 0; n < 3; n++) {
      var bx = ((t * 0.035 + n * 0.31) % 1.2 - 0.1) * W, by = (0.14 + 0.05 * n + 0.025 * Math.sin(t * 1.3 + n * 2)) * H;
      ctx.fillText(Math.floor(t * 3 + n) % 2 ? 'v' : '^', Math.round(bx / cw) * cw, Math.round(by / ch) * ch);
    }
  };

  /* ---------- hero wiring ---------- */
  function initHero() {
    var cv = $('#scene'); if (!cv) return;
    var hud = $('#readout'), flash = $('.shutter');
    var sc = new Scene(cv, { zone: $('.hero') || cv.parentElement, hud: hud, flash: flash, cols: 150 });
    window.EP_SCENE = sc;
    var slider = $('#focus'), touched = false;
    if (slider) slider.addEventListener('input', function () { touched = true; sc.setFocus(slider.value / 100); });
    $$('[data-look]').forEach(function (b) { b.addEventListener('click', function () { touched = true; setLook(b.getAttribute('data-look')); }); });
    setLook(look);
    document.addEventListener('keydown', function (e) {
      if (e.target.matches && e.target.matches('input,textarea')) return;
      var n = parseInt(e.key, 10); if (n >= 1 && n <= LOOKS.length && !e.metaKey && !e.ctrlKey) setLook(LOOKS[n - 1]);
    });
    /* headline words steer the scene */
    function holdWord(el, on, off) {
      var timer = null;
      function start(ev) { on(); if (ev && ev.pointerType && ev.pointerType !== 'mouse') { clearTimeout(timer); timer = setTimeout(off, 2400); } }
      el.addEventListener('pointerenter', start); el.addEventListener('focus', start);
      el.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') off(); }); el.addEventListener('blur', off);
      el.addEventListener('click', function () { on(); clearTimeout(timer); timer = setTimeout(off, 2400); });
    }
    var w1 = $('.w-pixels'), w2 = $('.w-people'), w3 = $('.w-debug');
    if (w1) holdWord(w1, function () { sc.lookOverride = 'blocks'; sc.dirty = true; }, function () { sc.lookOverride = null; sc.dirty = true; });
    if (w2) holdWord(w2, function () { sc.setFocus(0.78); sc.setView(-0.3, 0, 2600); }, function () { sc.setFocus(slider ? slider.value / 100 : 0.55); });
    if (w3) holdWord(w3, function () { sc.lookOverride = 'binary'; sc.shutter(sc.W * 0.5, sc.H * 0.5); }, function () { sc.lookOverride = null; sc.dirty = true; });
    /* intro: show what focus does, once */
    if (!RM && slider) {
      var seq = [[400, 15], [1700, 95], [3000, 55]];
      var go = function () { seq.forEach(function (s) { setTimeout(function () { if (touched) return; slider.value = s[1]; sc.setFocus(s[1] / 100); }, s[0]); }); };
      if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); go(); } }); io.observe(cv); } else go();
    }
  }

  /* ---------- small scenes (publications / contact) ---------- */
  function initMini() {
    var cv = $('#mini'); if (!cv) return;
    var sc = new Scene(cv, { zone: cv.parentElement, cols: 70, anchorD: 0.5, anchorM: 0.5, drift: 0.7, lens: true, ripple: true, fps: 24 });
    window.EP_MINI = sc;
    $$('[data-view]').forEach(function (el) {
      var v = parseFloat(el.getAttribute('data-view')), fcs = parseFloat(el.getAttribute('data-focus') || '0.55');
      function on() { sc.setView(v, v * -0.3, 4000); sc.setFocus(fcs); sc.shutter(sc.W * 0.5, sc.H * 0.5); }
      el.addEventListener('pointerenter', on); el.addEventListener('focusin', on);
    });
  }

  /* ---------- portrait ---------- */
  function initPortrait() {
    var cv = $('#portrait-canvas'), img = $('#portrait-img'), P = window.EP_PORTRAIT; if (!cv || !P) return;
    var ctx = cv.getContext('2d'), slider = $('#res'), cap = $('#res-cap'), wrap = cv.parentElement;
    var sat = new Float32Array((P.w + 1) * (P.h + 1));
    for (var y = 0; y < P.h; y++) { var row = 0; for (var x = 0; x < P.w; x++) { row += parseInt(P.d.substr((y * P.w + x) * 2, 2), 16) / 255; sat[(y + 1) * (P.w + 1) + x + 1] = sat[y * (P.w + 1) + x + 1] + row; } }
    function avg(u0, v0, u1, v1) {
      var x0 = clamp(Math.floor(u0 * P.w), 0, P.w - 1), x1 = clamp(Math.max(x0 + 1, Math.ceil(u1 * P.w)), 1, P.w);
      var y0 = clamp(Math.floor(v0 * P.h), 0, P.h - 1), y1 = clamp(Math.max(y0 + 1, Math.ceil(v1 * P.h)), 1, P.h), S = P.w + 1;
      return (sat[y1 * S + x1] - sat[y0 * S + x1] - sat[y1 * S + x0] + sat[y0 * S + x0]) / ((x1 - x0) * (y1 - y0));
    }
    var s = 0.62, sT = 0.62, vis = true, last = 0, W = 0, H = 0, mx = -999, my = -999, lensOn = false, dirty = true;
    function size() { var r = wrap.getBoundingClientRect(); W = r.width; H = W * P.ar; var d = Math.min(2, window.devicePixelRatio || 1); cv.width = Math.round(W * d); cv.height = Math.round(H * d); cv.style.height = H + 'px'; ctx.setTransform(d, 0, 0, d, 0, 0); dirty = true; }
    function cols() { return Math.round(lerp(10, 150, Math.pow(s, 1.6))); }
    function draw(t) {
      ctx.clearRect(0, 0, W, H); var c = cols(), cwid = W / c, mosaic = c <= 36;
      var band = ((t * 0.12) % 1.5 - 0.25) * H;
      if (mosaic) {
        var rowsN = Math.ceil(H / cwid);
        for (var r = 0; r < rowsN; r++) for (var cc = 0; cc < c; cc++) {
          var l = avg(cc / c, r * cwid / H, (cc + 1) / c, (r + 1) * cwid / H);
          var g = grad(0.02 + l * 0.8); ctx.fillStyle = 'rgb(' + (g[0] | 0) + ',' + (g[1] | 0) + ',' + (g[2] | 0) + ')'; ctx.fillRect(cc * cwid, r * cwid, cwid - 1, cwid - 1);
        }
      } else {
        var chh = look === 'blocks' ? cwid / 0.6 : cwid * 1.9, rows = Math.floor(H / chh), fs = cwid / 0.6; ctx.font = fs + 'px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (var r2 = 0; r2 < rows; r2++) for (var c2 = 0; c2 < c; c2++) {
          var l2 = avg(c2 / c, r2 * chh / H, (c2 + 1) / c, (r2 + 1) * chh / H), px = (c2 + 0.5) * cwid, py = (r2 + 0.5) * chh;
          if (!RM) l2 += 0.2 * Math.exp(-Math.pow((py - band) / (0.05 * H), 2));
          if (lensOn) { var dl = Math.hypot(px - mx, py - my); l2 += 0.25 * smooth(110, 20, dl); }
          var gch = glyph(look, l2 * 1.05, c2, r2, t); if (!gch) continue;
          var g2 = grad(0.12 + 0.88 * clamp(l2, 0, 1) * 0.95), kk = 0.45 + 0.55 * clamp(l2, 0, 1);
          ctx.fillStyle = 'rgb(' + (g2[0] * kk | 0) + ',' + (g2[1] * kk | 0) + ',' + (g2[2] * kk | 0) + ')'; ctx.fillText(gch, px, py);
        }
      }
      var a = smooth(0.9, 1, s);
      if (a > 0.01) { img.style.webkitMaskImage = img.style.maskImage = 'none'; img.style.opacity = a; }
      else { img.style.opacity = lensOn ? 1 : 0; var m = 'radial-gradient(circle 84px at ' + mx + 'px ' + my + 'px,#000 62%,transparent 100%)'; img.style.webkitMaskImage = img.style.maskImage = m; }
      if (cap) cap.textContent = s > 0.9 ? 'a person' : mosaic ? 'pixels, ' + c + ' columns' : (look + ', ' + c + ' columns');
    }
    function loop(now) {
      requestAnimationFrame(loop); if (!vis || document.hidden || !W) return;
      var fpsGap = cols() > 110 ? 55 : 42; if (now - last < fpsGap) return;
      if (RM && !dirty) return; last = now;
      s += (sT - s) * (RM ? 1 : 0.12); draw(now / 1000); dirty = false;
    }
    size(); window.addEventListener('resize', size);
    listeners.push(function () { dirty = true; });
    if ('IntersectionObserver' in window) { var played = false; new IntersectionObserver(function (e) { vis = e[0].isIntersecting; if (vis && !played) { played = true; if (!RM) { s = 0; sT = 0.62; } } }).observe(wrap); }
    if (slider) slider.addEventListener('input', function () { sT = slider.value / 100; dirty = true; });
    wrap.addEventListener('pointermove', function (e) { var r = wrap.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; lensOn = true; dirty = true; });
    wrap.addEventListener('pointerleave', function () { lensOn = false; dirty = true; });
    wrap.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') setTimeout(function () { lensOn = false; dirty = true; }, 700); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { dirty = true; });
    requestAnimationFrame(loop); window.EP_PORTRAIT_SET = function (v) { sT = v; s = v; dirty = true; };
  }

  /* ---------- shared helpers: painter, grid, scene sampling ---------- */
  var RC = ' .:-=+*#%@';
  function rc(v) { return RC[Math.min(9, Math.max(0, Math.floor(v * 9.99)))]; }
  function Painter(ctx) { this.ctx = ctx; this.B = []; for (var i = 0; i < TN * VN; i++) this.B.push([]); }
  Painter.prototype.reset = function () { for (var i = 0; i < this.B.length; i++) this.B[i].length = 0; };
  Painter.prototype.put = function (x, y, ch, t, v) { this.B[Math.round(clamp(t, 0, 1) * (TN - 1)) * VN + Math.round(clamp(v, 0, 1) * (VN - 1))].push(x, y, ch); };
  Painter.prototype.flush = function () {
    var B = this.B, ctx = this.ctx;
    for (var b = 0; b < B.length; b++) { var a = B[b]; if (!a.length) continue; ctx.fillStyle = PAL[b]; for (var j = 0; j < a.length; j += 3) ctx.fillText(a[j + 2], a[j], a[j + 1]); }
  };
  function Grid(cv, tcols, minfs, maxfs) {
    this.cv = cv; this.ctx = cv.getContext('2d'); this.tc = tcols; this.min = minfs || 7; this.max = maxfs || 14; this.p = new Painter(this.ctx);
    this.W = 0; this.H = 0; this.cols = 0; this.rows = 0; this.resize();
  }
  Grid.prototype.resize = function () {
    var r = this.cv.getBoundingClientRect(); if (!r.width || !r.height) return false;
    var d = Math.min(2, window.devicePixelRatio || 1); this.W = r.width; this.H = r.height;
    this.cv.width = Math.round(this.W * d); this.cv.height = Math.round(this.H * d); this.ctx.setTransform(d, 0, 0, d, 0, 0);
    this.fs = clamp(this.W / (this.tc * 0.6), this.min, this.max); this.cw = this.fs * 0.6; this.ch = this.fs * 1.15;
    this.cols = Math.floor(this.W / this.cw); this.rows = Math.floor(this.H / this.ch);
    this.ox = (this.W - this.cols * this.cw) / 2; this.oy = (this.H - this.rows * this.ch) / 2;
    this.ctx.font = this.fs + 'px ' + FONT; this.ctx.textAlign = 'center'; this.ctx.textBaseline = 'middle';
    return true;
  };
  Grid.prototype.px = function (c) { return this.ox + (c + 0.5) * this.cw; };
  Grid.prototype.py = function (r) { return this.oy + (r + 0.5) * this.ch; };
  Grid.prototype.putc = function (c, r, ch, t, v) { if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return; this.p.put(this.px(c), this.py(r), ch, t, v); };
  Grid.prototype.str = function (c, r, s, t, v) { for (var i = 0; i < s.length; i++) if (s[i] !== ' ') this.putc(c + i, r, s[i], t, v); };
  function watch(el) {
    var w = { vis: true };
    if ('IntersectionObserver' in window) new IntersectionObserver(function (e) { w.vis = e[0].isIntersecting; }).observe(el);
    return w;
  }
  var TMP2 = { cov: 0, val: 0, t: 0 };
  function sampleScene(X, Y, vx, vy, f, out) {
    var val = 0.03 + 0.17 * Math.pow(clamp(Y, 0, 1), 1.4), tt = 0.10 + 0.16 * Y;
    for (var i = 0; i < LAYERS.length; i++) {
      var l = LAYERS[i], b = Math.min(1, Math.abs(l.d - f) * 1.15), s = 0.003 + 0.085 * b * b;
      l.fn(X - vx * (l.d - f) * 0.30, Y - vy * (l.d - f) * 0.12, s, b, TMP2);
      if (TMP2.cov > 0.003) { val = lerp(val, TMP2.val, TMP2.cov); tt = lerp(tt, TMP2.t, TMP2.cov); }
    }
    out.v = val; out.t = tt;
  }
  function scramble(el, text, dur) {
    if (RM) { el.textContent = text; return; }
    var SC = '▒░▓#%@*+=:;01', t0 = performance.now(); dur = dur || 420;
    if (el._sc) cancelAnimationFrame(el._sc);
    if (!el._locked) { el.style.display = 'inline-block'; el.style.minWidth = el.getBoundingClientRect().width + 'px'; el._locked = true; }
    (function f(n) {
      var p = clamp((n - t0) / dur, 0, 1), out = '';
      for (var i = 0; i < text.length; i++) out += (text[i] === ' ' || i < p * text.length * 1.15 - 0.15) ? text[i] : SC[(Math.random() * SC.length) | 0];
      el.textContent = out; if (p < 1) el._sc = requestAnimationFrame(f); else el.textContent = text;
    })(t0);
  }
  window.addEventListener('resize', function () { $$('[data-scr]').forEach(function (e) { e.style.minWidth = ''; e._locked = false; }); });

  /* ---------- stage (about): animated procedural scenes ---------- */
  var SCN = {};
  function ell(X, Y, cx, cy, rx, ry) { var a = (X - cx) / rx, b = (Y - cy) / ry; return a * a + b * b; }
  function skyV(ny) { return 0.04 + 0.14 * Math.pow(ny, 1.2); }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  /* Colosseum: three arcades and attic, collapsed right side with the inner wall behind, travelling sun, drifting clouds, birds, walkers */
  var TIER = [0.19, 0.26, 0.43, 0.63, 0.86];
  function wallCell(o, x, y, t, u, p, tier, N, dark, sunU, ph) {
    var th = Math.asin(clamp(u, -1, 1)), q = ((th + 1.5708) / 3.1416) * N + ph, k = Math.floor(q), f = q - k, d = Math.abs(f - 0.5) / 0.30;
    var L = clamp(1 - Math.abs(u - sunU) * 0.55, 0.25, 1) * (1 - dark);
    var open = tier === 0 ? (d < 0.6 && p > 0.28 && p < 0.78) : (d <= 1 && p < 0.93 && p > 0.20 + 0.32 * (1 - Math.sqrt(1 - Math.min(1, d * d))));
    if (open) {
      var lw = Math.sin(k * 1.3 - t * 0.9 + tier * 2.1);
      if (lw > 0.9) { o.ch = ':'; o.v = 0.7; o.t = 0.9; }
      else if (tier > 0 && p > 0.5 && h2(k, tier + 3, (t * 1.2) | 0) > 0.965) { o.ch = '.'; o.v = 0.5; o.t = 0.75; }
      else o.ch = '';
      return;
    }
    if (p < 0.06 && tier > 0) { o.ch = '='; o.v = 0.7 * L + 0.2; o.t = 0.88; return; }
    var v = 0.42 + 0.40 * L + (h2(x, y, 3) - 0.5) * 0.05;
    o.v = v; o.t = 0.58 + 0.25 * L - dark * 0.35; o.ch = (Math.abs(f - 0.5) > 0.40 && p > 0.1) ? '|' : (((x + y) & 1) ? '%' : '#');
  }
  SCN.colosseum = {
    cap: 'The Colosseum. Swapped for the cold, about 10 years ago.',
    pre: function (t, S) {
      var tg = S.ptr.on ? S.ptr.x : 0.1 + 0.8 * ((t / 30) % 1);
      S.sx = S.sx === undefined ? tg : S.sx + (tg - S.sx) * 0.05;
      S.sy = 0.52 - 0.42 * Math.sin(Math.PI * clamp((S.sx - 0.1) / 0.8, 0, 1));
      for (var i = S.flock.length - 1; i >= 0; i--) { var b = S.flock[i]; b.x += b.vx * S.dt; b.y += b.vy * S.dt; b.vy -= 2 * S.dt; if (b.y < -3 || b.x < -3 || b.x > 130) S.flock.splice(i, 1); }
    },
    cell: function (x, y, t, S, o, c, r) {
      var nx = x / c, ny = y / r, u = (nx - 0.5) / 0.47, au = Math.abs(u), sunU = (S.sx - 0.5) / 0.47;
      var v = skyV(ny), tt = 0.12 + 0.15 * ny, ch = '';
      var ds = Math.hypot((x - S.sx * c) * 0.6, (y - S.sy * r) * 1.15) / (r * 1.15);
      if (ds < 0.045) { o.ch = '@'; o.v = 1; o.t = 1; return; }
      var hl = Math.exp(-(ds * ds) / 0.03) * 0.5; v += hl; tt += hl * 0.5;
      for (var i = 0; i < 3; i++) {
        var cxm = (t * 0.012 * (1 + i * 0.3) + i * 0.37) % 1.5 - 0.25, dx = (nx - cxm) / 0.16, dy = (ny - (0.14 + i * 0.09)) / 0.035, q = dx * dx + dy * dy;
        if (q < 1) { v = Math.max(v, 0.15 + 0.3 * (1 - q)); tt = 0.45; }
      }
      ch = rc(v);
      if (ny > 0.865) { v = 0.16 + 0.1 * h2(x, y, 2); ch = ((x + y * 3) % 7 === 0) ? '_' : (h2(x, y, 4) > 0.7 ? '.' : '-'); tt = 0.28; }
      o.ch = ch; o.v = v; o.t = tt;
      if (au <= 1) {
        var yy = ny - 0.03 * (1 - u * u), topAt = u <= 0.26 ? 0.19 : 0.19 + 0.40 * Math.pow((u - 0.26) / 0.74, 0.9) + (h2(x >> 1, 7, 3) - 0.5) * 0.04 * (u - 0.26);
        if (yy >= topAt && yy < 0.86) {
          var ti = yy < TIER[1] ? 0 : yy < TIER[2] ? 1 : yy < TIER[3] ? 2 : 3;
          wallCell(o, x, y, t, u, (yy - TIER[ti]) / (TIER[ti + 1] - TIER[ti]), ti, 20, 0, sunU, 0);
        } else if (u > 0.26 && yy < topAt && yy < 0.86) {
          var it = 0.25 + 0.05 * (u - 0.26) / 0.74;
          if (yy > it && topAt - it > 0.03) {
            var pp = (yy - it) / (topAt - it) * 2, row = Math.floor(pp);
            wallCell(o, x, y, t, u, pp - row, 1 + row, 15, 0.35, sunU, 0.5);
          }
        }
      }
    },
    post: function (t, S, put, c, r) {
      var i, bx, by;
      for (i = 0; i < 4; i++) { bx = ((t * 0.02 * (1 + i * 0.2) + i * 0.29) % 1.3 - 0.15) * c; by = (0.08 + 0.07 * i + 0.03 * Math.sin(t * 1.5 + i * 2)) * r; put(bx | 0, by | 0, (((t * 3 + i) | 0) % 2) ? 'v' : '^', 0.9, 0.9); }
      S.flock.forEach(function (b) { put(b.x | 0, b.y | 0, (((t * 6 + b.ph) | 0) % 2) ? 'v' : '^', 0.95, 1); });
      for (i = 0; i < 3; i++) { var wx = ((t * 0.01 * (i % 2 ? 1 : -1) + i * 0.4) % 1.2 + 1.2) % 1.2 - 0.1; bx = (wx * c) | 0; by = Math.floor(r * 0.93); put(bx, by - 1, 'o', 0.9, 0.8); put(bx, by, ((t * 2 + i) | 0) % 2 ? 'A' : 'n', 0.9, 0.8); }
    },
    act: function (S, t, nx, ny, c, r) { for (var i = 0; i < 12; i++) S.flock.push({ x: nx * c + rnd(-3, 3), y: ny * r, vx: rnd(-14, 14), vy: -rnd(4, 12), ph: rnd(0, 4) }); }
  };
  SCN.colosseum.actHint = 'birds';

  /* Espresso: cup with swirling crema, three steam plumes that lean toward the pointer, moka pot, beans, light through blinds */
  SCN.espresso = {
    cap: 'Espresso. Still the default.', actHint: 'stir',
    pre: function (t, S) { S.stir = Math.max(0, S.stir - S.dt * 0.5); },
    cell: function (x, y, t, S, o, c, r) {
      var nx = x / c, ny = y / r, X = (nx - 0.5) * c * 0.6 / (r * 1.15), Y = ny, v = 0.05, tt = 0.2, ch = '', cup = false;
      var st = Math.sin(x * 0.35 - y * 0.55 + t * 0.35); if (st > 0.55) { ch = '/'; v = 0.11 + 0.05 * st; tt = 0.3; }
      var mx = X + 0.62, hw = 0;
      if (Y > 0.30 && Y < 0.34) hw = 0.05; else if (Y >= 0.34 && Y < 0.60) hw = lerp(0.06, 0.105, (Y - 0.34) / 0.26); else if (Y >= 0.60 && Y < 0.64) hw = 0.065; else if (Y >= 0.64 && Y < 0.865) hw = lerp(0.105, 0.125, (Y - 0.64) / 0.225);
      if (hw && Math.abs(mx) < hw) { var fc = Math.floor((mx / hw + 1) * 2.5); ch = fc % 2 ? '#' : '%'; v = 0.20 + 0.10 * (fc % 2) + 0.14 * (1 - mx / hw) / 2; tt = 0.28; }
      var qh = ell(X, Y, -0.77, 0.55, 0.05, 0.09); if (qh < 1 && qh > 0.35) { ch = '('; v = 0.3; tt = 0.28; }
      if (Y > 0.865) { ch = (y % 2) ? '-' : '='; v = 0.13 + 0.05 * h2(x, y, 6); tt = 0.8; }
      var sq = ell(X, Y, 0, 0.795, 0.34, 0.032); if (sq < 1) { ch = '='; v = 0.6 - 0.2 * sq; tt = 0.62; }
      var sh = ell(X, Y, 0.02, 0.84, 0.30, 0.03); if (sq >= 1 && sh < 1) { ch = '.'; v = 0.08; tt = 0.2; }
      if (Y > 0.52 && Y < 0.80) {
        var cw2 = Y < 0.70 ? lerp(0.20, 0.135, Math.pow((Y - 0.52) / 0.18, 0.8)) : 0.135 * Math.sqrt(Math.max(0, 1 - Math.pow((Y - 0.70) / 0.095, 2))) ;
        if (Y >= 0.70) cw2 = Math.max(cw2, 0);
        if (Math.abs(X) < cw2) { cup = true; ch = rc(0.55 + 0.35 * (-X / cw2)); v = 0.55 + 0.35 * (-X / cw2); tt = 0.72; if (Math.abs(X) > cw2 - 0.012) ch = '|'; }
      }
      var hq = ell(X, Y, 0.2, 0.62, 0.075, 0.085); if (X > 0.17 && hq < 1 && hq > 0.30) { cup = true; ch = ')'; v = 0.65; tt = 0.72; }
      var rq = ell(X, Y, 0, 0.52, 0.20, 0.036);
      if (rq < 1) {
        cup = true; var ang = Math.atan2((Y - 0.52) / 0.036, X / 0.20), rad = Math.sqrt(rq);
        v = 0.45 + 0.35 * Math.sin(ang * 3 + rad * 14 - t * (1.2 + S.stir * 5)); ch = rc(v); tt = 0.9;
      } else if (rq < 1.28 && Y < 0.56) { cup = true; ch = '='; v = 0.85; tt = 0.78; }
      if (!cup) {
        var hh = 0.50 - Y;
        if (hh > 0) {
          var I = 0;
          for (var i = 0; i < 3; i++) {
            var xc = (i - 1) * 0.07 + 0.045 * Math.sin(hh * 13 - t * 2.2 + i * 2.1) * (0.4 + hh * 1.8) + (S.ptr.on ? (S.ptr.x - 0.5) * hh * 0.9 : 0), w = 0.02 + 0.11 * hh, dxs = (X - xc) / w;
            I += Math.exp(-dxs * dxs) * Math.exp(-hh * 3.0) * (0.6 + 0.4 * Math.sin(t * 3.4 + Y * 28 + i * 1.9)) * (1 + S.stir * 0.6);
          }
          if (I > 0.14) { ch = I > 0.55 ? ((x & 1) ? '(' : ')') : I > 0.32 ? '~' : ':'; v = Math.min(1, I); tt = 0.62; }
        }
      }
      o.ch = ch; o.v = v; o.t = tt;
    },
    post: function (t, S, put, c, r) {
      var B = [[0.60, 0.89], [0.66, 0.855], [0.74, 0.895], [-0.40, 0.90]], hh = r * 1.15 / 0.6;
      B.forEach(function (b) { var cx = Math.round(c * 0.5 + b[0] * hh) - 1, cy = (b[1] * r) | 0; put(cx, cy, '(', 0.9, 0.7); put(cx + 1, cy, '/', 0.9, 0.7); put(cx + 2, cy, ')', 0.9, 0.7); });
    },
    act: function (S) { S.stir = 1; }
  };

  /* Sauna: plank wall, two benches, glowing stones, ladle that throws water on a timer, steam that rises and fills the ceiling, window with snow */
  SCN.sauna = {
    cap: 'Sauna. Learning to enjoy it.', actHint: 'throw water',
    pre: function (t, S) {
      S.haze = Math.max(0, S.haze - S.dt * 0.09);
      if (S.ladle0 < -50) S.ladle0 = t - 8;
      if (t - S.ladle0 > 12) S.ladle0 = t;
      var u = t - S.ladle0;
      if (u > 1.3 && S.burstFor !== S.ladle0) {
        S.burstFor = S.ladle0; S.haze = Math.min(1, S.haze + 0.85);
        for (var i = 0; i < 90; i++) S.parts.push({ x: S.cols * 0.17 + rnd(-4, 4), y: S.rows * 0.60, vx: rnd(-3, 3), vy: -rnd(5, 14), life: rnd(2.4, 4.6), l0: 4.6, ch: '()~:'[(Math.random() * 4) | 0] });
      }
      for (var j = S.parts.length - 1; j >= 0; j--) {
        var p = S.parts[j]; p.x += p.vx * S.dt + Math.sin(t * 2 + p.y * 0.4) * 0.06; p.y += p.vy * S.dt; p.vy *= 0.992; p.life -= S.dt;
        if (p.y < S.rows * 0.14) { p.vy = 0; p.vx += (p.x > S.cols * 0.17 ? 3 : -1) * S.dt; }
        if (p.life <= 0) S.parts.splice(j, 1);
      }
    },
    cell: function (x, y, t, S, o, c, r) {
      var nx = x / c, ny = y / r, v = 0.18 + 0.06 * h2(x / 3 | 0, 1, 1), tt = 0.86, ch = '|';
      if (x % 3 !== 0) { ch = (h2(x, y >> 1, 9) > 0.985) ? 'o' : ''; if (ch) { v = 0.12; } }
      if (ny < 0.10) { ch = (y % 2) ? '=' : '-'; v = 0.12; tt = 0.84; }
      var u1 = nx > 0.38 && ny >= 0.50 && ny < 0.545, f1 = nx > 0.38 && ny >= 0.545 && ny < 0.60;
      var u2 = nx > 0.30 && ny >= 0.72 && ny < 0.765, f2 = nx > 0.30 && ny >= 0.765 && ny < 0.82;
      if (u1 || u2) { ch = '='; v = 0.6; tt = 0.92; } else if (f1 || f2) { ch = (x & 1) ? '#' : '%'; v = 0.38; tt = 0.88; }
      else if ((nx > 0.38 && ny >= 0.60 && ny < 0.66) || (nx > 0.30 && ny >= 0.82 && ny < 0.90)) { if (h2(x, y, 5) > 0.55) { ch = '.'; v = 0.07; } }
      var wx = nx > 0.80 && nx < 0.94 && ny > 0.10 && ny < 0.32;
      if (wx) {
        var edge = nx < 0.81 || nx > 0.93 || ny < 0.115 || ny > 0.305;
        if (edge) { ch = '#'; v = 0.4; tt = 0.88; } else { ch = ''; v = 0.1; tt = 0.3; if (h2(x, Math.floor(y - t * (3 + x % 3)), 5) > 0.93) { ch = (x & 1) ? '*' : '.'; v = 0.7; tt = 0.6; } else if (h2(x, y, 8) > 0.5) { ch = '.'; v = 0.08; tt = 0.2; } }
      }
      var sx = nx > 0.06 && nx < 0.28 && ny > 0.64 && ny < 0.93;
      if (sx) { ch = (y & 1) ? '#' : '%'; v = 0.26; tt = 0.3; if (ny > 0.66 && ny < 0.72 && nx > 0.10 && nx < 0.24) { ch = ''; v = 0.1; } }
      var Xs = (nx - 0.17) * c * 0.6 / (r * 1.15), qs = ell(Xs, ny, 0, 0.66, 0.135, 0.11);
      if (qs < 1 && ny < 0.70) { var id = h2(x >> 1, y, 4); ch = id > 0.66 ? 'O' : id > 0.33 ? 'o' : '0'; v = 0.55 + 0.3 * Math.sin(t * 3 + id * 20) + S.haze * 0.1; tt = 0.9 + 0.1 * Math.sin(t * 2 + id * 9); }
      var Xp = (nx - 0.72) * c * 0.6 / (r * 1.15);
      var hd = ell(Xp, ny, 0, 0.30, 0.05, 0.062), tor = Math.abs(Xp) < 0.075 && ny > 0.37 && ny < 0.50, lg = Xp < 0.03 && Xp > -0.20 && ny > 0.455 && ny < 0.50;
      if (hd < 1 || tor || lg) { ch = rc(0.55); v = 0.55 + 0.08 * Math.sin(t * 2); tt = 0.7; if (hd < 1) { ch = '@'; v = 0.75; } }
      if (S.haze > 0.04) {
        var hz = S.haze * (0.5 + 0.5 * Math.sin(x * 0.15 + t * 0.6 + ny * 6)) * (1 - ny * 0.55);
        if (hz > 0.18) { if (!ch || ch === '|') ch = hz > 0.5 ? '~' : '.'; v += hz * 0.35; tt = lerp(tt, 0.66, hz); }
      }
      o.ch = ch; o.v = v; o.t = tt;
    },
    post: function (t, S, put, c, r) {
      S.cols = c; S.rows = r;
      S.parts.forEach(function (p) { put(p.x | 0, p.y | 0, p.ch, 0.66, clamp(p.life / 2.2, 0, 1) * 0.9); });
      var u = t - S.ladle0, hx, hy;
      if (u < 3) {
        var e = u < 1.2 ? smooth(0, 1.2, u) : u < 1.8 ? 1 : 1 - smooth(1.8, 3, u);
        hx = lerp(0.35, 0.19, e) * c; hy = lerp(0.82, 0.50, e) * r - Math.sin(e * 3.14) * 3;
        put(hx | 0, hy | 0, 'U', 0.95, 0.95);
        for (var k = 1; k < 11; k++) put(Math.round(hx + k), Math.round(hy - k * 0.5), '=', 0.9, 0.8);
        if (u > 1.2 && u < 1.8) for (var d = 0; d < 4; d++) put(Math.round(hx - 1 + (d % 2)), Math.round(hy + 1 + ((t * 9 + d * 2) % 6)), ':', 0.55, 0.9);
      }
      var tmp = '[' + Math.round(76 + 16 * S.haze) + 'C]'; for (var i = 0; i < tmp.length; i++) put((c * 0.06 + i) | 0, (r * 0.16) | 0, tmp[i], 0.9, 0.85);
    },
    act: function (S, t) { S.ladle0 = t; }
  };

  /* The cold: aurora, stars, moon, ridge, two rows of pines, a cabin with a lit window and smoke, parallax snow with wind from the pointer */
  var PINES = [[0.08, 0.80, 0.30, 0.09], [0.22, 0.81, 0.26, 0.08], [0.40, 0.80, 0.33, 0.10], [0.58, 0.80, 0.27, 0.08], [0.90, 0.80, 0.30, 0.09],
               [0.03, 0.95, 0.52, 0.15], [0.30, 0.96, 0.44, 0.13], [0.52, 0.95, 0.50, 0.14], [0.97, 0.95, 0.48, 0.14]];
  SCN.cold = {
    cap: 'The cold. Not complaining about the weather, ideally.', actHint: 'northern lights',
    pre: function (t, S) {
      S.flare = Math.max(0, S.flare - S.dt * 0.4);
      if (!S.snow.length && S.cols) for (var i = 0; i < Math.min(90, S.cols * 0.9); i++) S.snow.push({ x: Math.random() * S.cols, y: Math.random() * S.rows, vy: rnd(2, 6), d: Math.random() });
      var wind = S.ptr.on ? (S.ptr.x - 0.5) * 14 : 0.8 * Math.sin(t * 0.3);
      S.snow.forEach(function (p) { p.y += p.vy * (0.6 + p.d) * S.dt; p.x += (wind * (0.4 + p.d) + Math.sin(t + p.y * 0.3) * 0.8) * S.dt; if (p.y > S.rows) { p.y = -1; p.x = Math.random() * S.cols; } if (p.x < 0) p.x += S.cols; if (p.x > S.cols) p.x -= S.cols; });
      S.smokeT = (S.smokeT || 0) - S.dt; if (S.smokeT <= 0 && S.cols) { S.smokeT = 0.3; S.smoke.push({ x: S.cols * 0.745 + 3.1, y: S.rows * 0.66, life: 3.2 }); }
      for (var j = S.smoke.length - 1; j >= 0; j--) { var s = S.smoke[j]; s.y -= 3.5 * S.dt; s.x += (1.4 + wind * 0.2) * S.dt + Math.sin(t * 2 + s.y) * 0.05; s.life -= S.dt; if (s.life <= 0) S.smoke.splice(j, 1); }
    },
    cell: function (x, y, t, S, o, c, r) {
      var nx = x / c, ny = y / r, X = nx * c * 0.6 / (r * 1.15), v = 0.04 + 0.10 * ny, tt = 0.12, ch = '';
      S.cols = c; S.rows = r;
      if (ny < 0.55 && h2(x, y, 11) > 0.985) { var tw = 0.5 + 0.5 * Math.sin(t * 2 + x * 1.7 + y); v = 0.25 + 0.3 * tw; ch = tw > 0.7 ? '+' : '.'; tt = 0.7; }
      if (ny < 0.64) {
        var yc = 0.25 + 0.08 * Math.sin(x * 0.06 + t * 0.35) + 0.05 * Math.sin(x * 0.15 - t * 0.6), w = 0.10 + 0.04 * Math.sin(x * 0.09 + t * 0.2);
        var I = Math.exp(-Math.pow((ny - yc) / w, 2)) * (0.55 + 0.45 * Math.sin(x * 0.35 + t * 0.8)) * (0.55 + 0.45 * Math.sin(x * 0.045 - t * 0.3 + 1)) * (1 + S.flare * 1.3);
        if (I > 0.1) { ch = ['.', ':', '|', '!', '|'][Math.min(4, (I * 5) | 0)]; v = Math.min(1, I * 0.9); tt = 0.45 + 0.3 * Math.min(1, I); }
      }
      var md = Math.hypot((x - c * 0.84) * 0.6, (y - r * 0.16) * 1.15) / (r * 1.15);
      if (md < 0.05) { ch = '@'; v = 0.95; tt = 0.78; } else if (md < 0.09) { v += 0.2 * (1 - (md - 0.05) / 0.04); if (!ch) ch = '.'; }
      var hF = 0.60 + 0.06 * Math.sin(nx * 9 + 1) + 0.03 * Math.sin(nx * 23);
      if (ny > hF) { v = ny < hF + 0.03 ? 0.5 : 0.16 + 0.06 * (ny - hF); ch = ny < hF + 0.03 ? '^' : rc(v); tt = ny < hF + 0.03 ? 0.62 : 0.25; }
      var cx0 = 0.745;
      var Xc = X - cx0 * c * 0.6 / (r * 1.15);
      if (ny > 0.73 && ny < 0.845 && Math.abs(Xc) < 0.075) { ch = (y & 1) ? '#' : '%'; v = 0.38; tt = 0.32; if (Math.abs(Xc) < 0.017 && ny > 0.77 && ny < 0.815) { ch = '#'; v = 0.8 + 0.15 * Math.sin(t * 5 + 1) * h2(x, 0, (t * 4) | 0); tt = 0.95; } }
      else if (ny > 0.66 && ny <= 0.73 && Math.abs(Xc) < 0.095 * (ny - 0.66) / 0.07 + 0.01) { ch = Xc < 0 ? '/' : '\\'; v = 0.6; tt = 0.7; if (Math.abs(Xc) < 0.095 * (ny - 0.66) / 0.07 - 0.012) { ch = '*'; v = 0.75; tt = 0.8; } }
      for (var i = 0; i < PINES.length; i++) {
        var P = PINES[i], tx = (nx - P[0]) * c * 0.6 / (r * 1.15), top = P[1] - P[2], p = (ny - top) / P[2];
        if (p < 0 || p > 1) continue;
        var lp = (p * 5) % 1, hw = P[3] * Math.max(0.05, p) * (0.55 + 0.45 * lp), back = i < 5, atx = Math.abs(tx);
        if (atx < hw || (p > 0.93 && atx < 0.012)) {
          if (atx > hw - 0.011 && p < 0.93) { ch = tx < 0 ? '/' : '\\'; v = back ? 0.3 : 0.4; tt = 0.3; }
          else if (lp < 0.2 && p < 0.93) { ch = (x & 1) ? '*' : '.'; v = back ? 0.55 : 0.85; tt = 0.8; }
          else { ch = (y & 1) ? '#' : '%'; v = back ? 0.16 : 0.24; tt = 0.2; }
        }
      }
      var gy = 0.88 + 0.015 * Math.sin(nx * 13) + 0.01 * Math.sin(nx * 31 + 2);
      if (ny > gy) { v = 0.45 + 0.2 * h2(x, y, 3); ch = (ny - gy < 0.02) ? '_' : (h2(x, y, 4) > 0.7 ? '.' : ':'); tt = 0.72; }
      o.ch = ch; o.v = v; o.t = tt;
    },
    post: function (t, S, put, c, r) {
      S.snow.forEach(function (p) { put(p.x | 0, p.y | 0, p.d > 0.6 ? '*' : '.', 0.78, 0.5 + 0.5 * p.d); });
      S.smoke.forEach(function (s) { put(s.x | 0, s.y | 0, s.life > 1.8 ? '~' : '.', 0.6, clamp(s.life / 2, 0, 1) * 0.7); });
    },
    act: function (S) { S.flare = 1; if (S.snowBurst) S.snowBurst(); }
  };

  function initStage() {
    var cv = $('#stage'), cap = $('#stage-cap'); if (!cv) return;
    var g = new Grid(cv, 104, 6, 11), P = g.p, cur = 'colosseum', w = watch(cv), o = { ch: '', t: 0, v: 0 }, last = 0, t0 = performance.now();
    var S = { ptr: { x: 0.5, y: 0.5, on: false }, dt: 0.033, parts: [], flock: [], snow: [], smoke: [], haze: 0, flare: 0, stir: 0, ladle0: -99, cols: 0, rows: 0 };
    function put(c, r, ch, t, v) { g.putc(c, r, ch, t, v); }
    function draw(t) {
      var sc = SCN[cur]; g.ctx.clearRect(0, 0, g.W, g.H); P.reset(); S.cols = g.cols; S.rows = g.rows;
      if (sc.pre) sc.pre(t, S);
      for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) { o.ch = ''; sc.cell(c, r, t, S, o, g.cols, g.rows); if (o.ch && o.ch !== ' ') P.put(g.px(c), g.py(r), o.ch, o.t, o.v); }
      if (sc.post) sc.post(t, S, put, g.cols, g.rows);
      P.flush();
    }
    var cold = $('#snow');
    function snowBurst() {
      if (RM || !cold) return; var c = cold.getContext('2d'), w2 = cold.width = innerWidth, h = cold.height = innerHeight, fl = [], tb = performance.now();
      for (var i = 0; i < Math.min(140, w2 / 9); i++) fl.push({ x: Math.random() * w2, y: -Math.random() * h, v: 60 + Math.random() * 90, s: 10 + Math.random() * 8, ph: Math.random() * 6, ch: '*·.'[i % 3] });
      cold.style.display = 'block';
      (function f(n) {
        var e = (n - tb) / 4200; c.clearRect(0, 0, w2, h); if (e >= 1) { cold.style.display = 'none'; return; }
        c.globalAlpha = e < 0.15 ? e / 0.15 : e > 0.7 ? (1 - e) / 0.3 : 1; c.fillStyle = '#F7F9EE'; c.textAlign = 'center';
        fl.forEach(function (p) { p.y += p.v / 60; p.x += Math.sin(p.ph + n / 700) * 0.6; c.font = p.s + 'px ' + FONT; c.fillText(p.ch, p.x, p.y); }); requestAnimationFrame(f);
      })(tb);
    }
    S.snowBurst = snowBurst;
    function setCap(k) { if (cap) cap.textContent = SCN[k].cap + '  [' + (COARSE ? 'tap' : 'click') + ' the scene: ' + SCN[k].actHint + ']'; }
    function now() { return (performance.now() - t0) / 1000 + 2; }
    function loop(ts) {
      requestAnimationFrame(loop); if (!w.vis || document.hidden || RM) return; if (ts - last < 33) return;
      S.dt = Math.min(0.1, (ts - last) / 1000); last = ts; draw(now());
    }
    function pt(e) { var r = cv.getBoundingClientRect(); S.ptr.x = clamp((e.clientX - r.left) / r.width, 0, 1); S.ptr.y = clamp((e.clientY - r.top) / r.height, 0, 1); }
    cv.addEventListener('pointermove', function (e) { pt(e); S.ptr.on = true; });
    cv.addEventListener('pointerleave', function () { S.ptr.on = false; });
    cv.addEventListener('pointerdown', function (e) { pt(e); var a = SCN[cur].act; if (a) a(S, now(), S.ptr.x, S.ptr.y, g.cols, g.rows); if (RM) draw(now()); });
    $$('[data-stage]').forEach(function (b) {
      b.addEventListener('click', function () {
        var k = b.getAttribute('data-stage'); cur = k; S.parts = []; S.smoke = []; S.flock = []; S.ladle0 = -99; setCap(k);
        $$('[data-stage]').forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
        if (k === 'cold') snowBurst(); S.dt = 0.033; draw(now());
      });
    });
    window.addEventListener('resize', function () { if (g.resize()) draw(now()); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { g.resize(); draw(now()); });
    window.EP_STAGE_SET = function (k) { var b = $('[data-stage="' + k + '"]'); if (b) b.click(); };
    var first = $('[data-stage="colosseum"]'); if (first) { first.setAttribute('aria-pressed', 'true'); setCap('colosseum'); }
    draw(now()); requestAnimationFrame(loop);
  }

  /* ---------- publications: one live plate per paper, built on a synthetic plenoptic sensor image ---------- */
  function entropy(arr, n, off) {
    var h = new Float64Array(768), e = 0, i;
    for (i = 0; i < n; i++) h[arr[i] + off]++;
    for (i = 0; i < 768; i++) if (h[i]) { var p = h[i] / n; e -= p * Math.log2(p); }
    return e;
  }
  function med(a, b, c) { var mx = a > b ? a : b, mn = a > b ? b : a; return c >= mx ? mn : c <= mn ? mx : a + b - c; }
  function codec(P8, cols, rows, d) {
    var n = cols * rows, rec = new Int16Array(n), q = new Int16Array(n), step = 2 * d + 1;
    for (var i = 0; i < n; i++) {
      var c = i % cols, r = (i / cols) | 0;
      var pred = c > 0 && r > 0 ? med(rec[i - 1], rec[i - cols], rec[i - cols - 1]) : c > 0 ? rec[i - 1] : r > 0 ? rec[i - cols] : 128;
      var e = P8[i] - pred, qq = e >= 0 ? Math.floor((e + d) / step) : -Math.floor((d - e) / step), rv = clamp(pred + qq * step, 0, 255);
      rec[i] = rv; q[i] = qq;
    }
    return { rec: rec, bpp: entropy(q, n, 256) };
  }
  var DELTAS = [0, 1, 2, 3, 4, 6, 8, 12, 16, 24];

  function Plate(cv, fx) {
    var self = this; this.cv = cv; this.fx = fx; this.g = new Grid(cv, 84, 5.4, 10); this.w = watch(cv);
    this.p = 0.5; this.pT = 0.5; this.py = 0.5; this.hover = false; this.lastIn = -1e9; this.ro = cv.parentElement.querySelector('.plate__ro');
    this.dirty = true; this.lastRO = ''; this.cache = {}; this.view = { x: 0, y: 0 };
    this.build();
    function pos(e) { var r = cv.getBoundingClientRect(); self.pT = clamp((e.clientX - r.left) / r.width, 0, 1); self.py = clamp((e.clientY - r.top) / r.height, 0, 1); self.lastIn = performance.now(); self.hover = true; self.dirty = true; }
    cv.addEventListener('pointermove', pos); cv.addEventListener('pointerdown', pos);
    cv.addEventListener('pointerleave', function () { self.hover = false; self.dirty = true; });
    cv.addEventListener('pointerup', function (e) { if (e.pointerType !== 'mouse') setTimeout(function () { self.hover = false; }, 900); });
    window.addEventListener('resize', function () { if (self.g.resize()) self.build(); });
    listeners.push(function () { self.dirty = true; });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { self.g.resize(); self.build(); });
    requestAnimationFrame(function (n) { self.tick(n); });
  }
  Plate.prototype.build = function () {
    var g = this.g, cols = g.cols, rows = g.rows, n = cols * rows, o = { v: 0, t: 0 }, i, c, r;
    this.n = n; this.P = new Float32Array(n); this.Pt = new Float32Array(n); this.P8 = new Int16Array(n);
    this.V = new Float32Array(n); this.Vt = new Float32Array(n); this.cache = {};
    var ax = g.W * 0.58, H = g.H, px = 6, py = 3;
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
      i = r * cols + c;
      var j = Math.floor(r / py), off = (j & 1) * (px / 2), li = Math.floor((c + off) / px), ccx = (li + 0.5) * px - off, ccy = (j + 0.5) * py;
      var a = (c + 0.5 - ccx) / (px / 2), b = (r + 0.5 - ccy) / (py / 2), cxp = g.ox + ccx * g.cw, cyp = g.oy + ccy * g.ch;
      if (a * a + b * b > 1) { this.P[i] = 0.02; this.Pt[i] = 0.1; }
      else { sampleScene((cxp - ax) / H, cyp / H, a * 0.9, b * 0.9, 0.55, o); this.P[i] = o.v; this.Pt[i] = o.t; }
      this.P8[i] = clamp(Math.round(this.P[i] * 255 + (h2(c, r, 99) - 0.5) * 2), 0, 255);
      sampleScene((g.ox + (c + 0.5) * g.cw - ax) / H, (g.oy + (r + 0.5) * g.ch) / H, 0, 0, 0.55, o); this.V[i] = o.v; this.Vt[i] = o.t;
    }
    var R = new Int16Array(n);
    var P8 = this.P8; this.useL = new Uint8Array(n);
    function predAt(k, useL) { var cc = k % cols, rr = (k / cols) | 0; if (useL && cc >= 6) return P8[k - 6]; return cc > 0 && rr > 0 ? med(P8[k - 1], P8[k - cols], P8[k - cols - 1]) : cc > 0 ? P8[k - 1] : rr > 0 ? P8[k - cols] : 128; }
    for (i = 0; i < n; i++) { var uL = 0; if (i > 6) uL = Math.abs(P8[i - 1] - predAt(i - 1, 1)) < Math.abs(P8[i - 1] - predAt(i - 1, 0)) ? 1 : 0; this.useL[i] = uL; R[i] = P8[i] - predAt(i, uL); }
    this.R = R; this.Hres = entropy(R, n, 256); this.dirty = true;
    var cum = new Float64Array(n + 1); for (i = 0; i < n; i++) { var zz = (R[i] >= 0 ? 2 * R[i] : -2 * R[i] - 1) + 1; cum[i + 1] = cum[i] + 2 * Math.floor(Math.log2(zz)) + 1; } this.cum = cum;
    var axs = g.W * 0.30; this.Vs = new Float32Array(n); this.Vst = new Float32Array(n);
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) { sampleScene((g.ox + (c + 0.5) * g.cw - axs) / H, (g.oy + (r + 0.5) * g.ch) / H, 0, 0, 0.55, o); this.Vs[r * cols + c] = o.v; this.Vst[r * cols + c] = o.t; }
    this.tiles = []; for (var tj = 0; tj < 5; tj++) for (var ti = 0; ti < 5; ti++) { var T = { v: new Float32Array(28), t: new Float32Array(28) }; for (var ty = 0; ty < 4; ty++) for (var tx = 0; tx < 7; tx++) { sampleScene(((tx + 0.5) / 7 - 0.42) * 1.5, (ty + 0.5) / 4 * 0.95 + 0.03, (ti - 2) / 2 * 0.95, (tj - 2) / 2 * 0.8, 0.55, o); T.v[ty * 7 + tx] = o.v; T.t[ty * 7 + tx] = o.t; } this.tiles.push(T); }
  };
  Plate.prototype.tick = function (now) {
    var self = this; requestAnimationFrame(function (n) { self.tick(n); });
    if (!this.w.vis || document.hidden || !this.g.cols) return;
    if (now - (this.last || 0) < 42) return;
    var idle = !this.hover && performance.now() - this.lastIn > 1500;
    if (RM && !this.dirty) return;
    this.last = now; this.render(now / 1000, idle); this.dirty = false;
  };
  Plate.prototype.setRO = function (s) { if (this.ro && s !== this.lastRO) { this.ro.textContent = s; this.lastRO = s; } };
  function gamma(res) { var m = (res >= 0 ? 2 * res : -2 * res - 1) + 1, nb = Math.floor(Math.log2(m)), s = ''; for (var i = 0; i < nb; i++) s += '0'; return s + m.toString(2); }
  var RATE = ['Bad', 'Poor', 'Fair', 'Good', 'Exc.'];
  Plate.prototype.render = function (t, idle) {
    var g = this.g, P = g.p, cols = g.cols, rows = g.rows, fx = this.fx, i, c, r, ch, v, tt;
    g.ctx.clearRect(0, 0, g.W, g.H); P.reset();
    var p = this.pT, q = this.py;
    if (idle && !RM) { p = 0.5 + 0.5 * Math.sin(t * (fx === 'resid' ? 0.3 : 0.35) + 1); q = 0.5 + 0.5 * Math.sin(t * 0.23 + 2); }
    this.p += (p - this.p) * (RM ? 1 : 0.2); p = this.p;

    if (fx === 'near') {
      /* near-lossless: one sensor row, the original, the +/- delta tube around it, the decoded staircase, and the error held inside the rails */
      var di = Math.min(DELTAS.length - 1, Math.floor(p * DELTAS.length)), d = DELTAS[di], cd = this.cache[d] || (this.cache[d] = codec(this.P8, cols, rows, d));
      var row = this.hover ? Math.min(rows - 1, Math.floor(q * rows)) : Math.floor((t * 0.6) % rows), top = 2, ph = Math.max(8, rows - 11), eTop = top + ph + 2, eMid = eTop + 2;
      var lo = 255, hi = 0; for (c = 1; c < cols - 1; c++) { var ov = this.P8[row * cols + c]; if (ov < lo) lo = ov; if (ov > hi) hi = ov; }
      var span = Math.max(hi - lo, 60), base = lo - span * 0.12; span *= 1.24;
      function yv(val) { return top + Math.round((1 - clamp((val - base) / span, 0, 1)) * (ph - 1)); }
      g.str(1, 0, 'ROW ' + ('0' + row).slice(-2) + '  o original  : tube +/-' + d + '  # decoded  scale ' + Math.round(base) + '-' + Math.round(base + span), 0.9, 0.9);
      for (c = 1; c < cols - 1; c++) {
        var o8 = this.P8[row * cols + c], rv = cd.rec[row * cols + c], y0 = yv(o8 + d), y1 = yv(o8 - d), yy;
        if (d) for (yy = y0; yy <= y1; yy++) g.putc(c, yy, ':', 0.5, 0.55);
        g.putc(c, yv(o8), 'o', 0.78, 0.95);
        g.putc(c, yv(rv), '#', rv === o8 ? 0.62 : 0.93, 1);
      }
      for (c = 0; c < cols; c++) g.putc(c, top + ph, '-', 0.3, 0.5);
      g.str(1, top + ph + 1, 'ERROR, decoded minus original', 0.6, 0.8);
      var sc = d ? 2 / d : 0;
      for (c = 1; c < cols - 1; c++) { g.putc(c, eMid - 2, '=', 0.5, d ? 0.6 : 0.25); g.putc(c, eMid + 2, '=', 0.5, d ? 0.6 : 0.25); g.putc(c, eMid, '.', 0.3, 0.4); }
      for (c = 1; c < cols - 1; c++) { var e = cd.rec[row * cols + c] - this.P8[row * cols + c]; g.putc(c, eMid - Math.round(e * sc), '*', 0.93, 1); }
      g.str(cols - 6, eMid - 2, '+' + d, 0.9, 0.9); g.str(cols - 6, eMid + 2, '-' + d, 0.9, 0.9);
      this.setRO((d ? 'every pixel decoded within +/-' + d + ' of 255' : 'lossless, error 0') + ', ' + cd.bpp.toFixed(2) + ' bpp for this sensor image. Move across for delta, up and down for the row.');

    } else if (fx === 'mos') {
      /* subjective test: distorted stimulus on the left, a panel of simulated observers voting on the five point scale on the right */
      var qq = clamp(p, 0, 1), lev = Math.round(lerp(32, 4, Math.pow(qq, 0.8))), BW = 4, BH = 2, Lw = Math.floor(cols * 0.56);
      for (r = 1; r < rows - 1; r++) for (c = 1; c < Lw; c++) {
        i = r * cols + c; var bx = c - c % BW, by = r - r % BH, s = 0, k = 0, xx, yy2;
        for (yy2 = by; yy2 < Math.min(rows, by + BH); yy2++) for (xx = bx; xx < Math.min(cols, bx + BW); xx++) { s += this.Vs[yy2 * cols + xx]; k++; }
        var av = s / k, edge = Math.abs(this.Vs[i] - av); v = Math.round(av * lev) / lev + (h2(c, r, 5) - 0.5) * 0.3 * qq * Math.min(1, edge * 6); tt = this.Vst[i];
        ch = glyph(look, v, c, r, t); if (ch) P.put(g.px(c), g.py(r), ch, tt, clamp(v, 0, 1));
      }
      for (r = 0; r < rows; r++) { g.putc(0, r, '|', 0.3, 0.6); g.putc(Lw, r, '|', 0.3, 0.6); }
      for (c = 0; c <= Lw; c++) { g.putc(c, 0, '-', 0.3, 0.6); g.putc(c, rows - 1, '-', 0.3, 0.6); }
      g.str(2, 0, ' STIMULUS QP ' + Math.round(18 + qq * 33) + ' ', 0.9, 0.9);
      var mos = clamp(4.8 - 3.6 * Math.pow(qq, 0.7), 1, 5), N = 24, cnt = [0, 0, 0, 0, 0], sum = 0, sq = 0, rate = [];
      for (i = 0; i < N; i++) { var z = (h2(i, 3, 1) + h2(i, 5, 2) + h2(i, 7, 3) - 1.5) * 2, rt = clamp(Math.round(mos + z * 0.85), 1, 5); rate.push(rt); cnt[rt - 1]++; sum += rt; sq += rt * rt; }
      var mean = sum / N, sd = Math.sqrt(Math.max(0, sq / N - mean * mean)), ci = 1.96 * sd / Math.sqrt(N), bx0 = Lw + 3, bmax = cols - bx0 - 9;
      g.str(bx0, 1, 'ACR VOTES, ' + N + ' OBSERVERS', 0.9, 0.9);
      for (i = 4; i >= 0; i--) {
        var by0 = 3 + (4 - i) * 3, len = Math.round(cnt[i] / 12 * bmax); g.str(bx0, by0, (i + 1) + ' ' + RATE[i], 0.6, 0.85);
        for (c = 0; c < len; c++) g.putc(bx0 + 7 + c, by0, '#', 0.45 + i * 0.12, 0.9); g.str(bx0 + 7 + len + 1, by0, '' + cnt[i], 0.9, 0.9);
      }
      for (i = 0; i < N; i++) { g.putc(bx0 + i, rows - 4, 'o', 0.3 + rate[i] * 0.13, 0.95); g.putc(bx0 + i, rows - 3, '' + rate[i], 0.3 + rate[i] * 0.13, 0.8); }
      g.str(bx0, rows - 2, 'MOS ' + mean.toFixed(2) + ' +/- ' + ci.toFixed(2), 0.95, 1);
      this.setRO('Simulated observers rate the stimulus on the 5 point scale; votes are generated from an illustrative MOS curve, not measured data. Move across to raise the distortion.');

    } else if (fx === 'views') {
      /* view array: the 5x5 views on the right, and on the left the one pixel per micro-image that makes the selected view */
      var vi = Math.round(clamp(p, 0, 1) * 4), vj = Math.round(clamp(q, 0, 1) * 4);
      if (idle && !RM) { vi = Math.round(2 + 2 * Math.sin(t * 0.8)); vj = Math.round(2 + 2 * Math.cos(t * 0.55)); }
      var vx = (vi - 2) / 2 * 0.95, vy = (vj - 2) / 2 * 0.8, sw = 36, tw = 7, th = 4, tx0 = cols - 5 * tw - 2, ty0 = Math.max(1, Math.floor((rows - 5 * th) / 2));
      g.str(1, 0, 'SENSOR IMAGE', 0.6, 0.8); g.str(tx0, ty0 - 1 < 0 ? 0 : ty0 - 1, '5x5 VIEW ARRAY', 0.9, 0.9);
      for (r = 1; r < rows - 1; r++) for (c = 1; c < sw; c++) {
        var si = r * cols + c, jj = Math.floor(r / 3), oo = (jj & 1) * 3, lc = (c + oo) % 6, a2 = (lc + 0.5 - 3) / 3, b2 = ((r % 3) + 0.5 - 1.5) / 1.5;
        var hit = a2 * a2 + b2 * b2 <= 1 && Math.abs(a2 * 0.9 - vx) < 0.42 && Math.abs(b2 * 0.9 - vy) < 0.55;
        ch = hit ? '#' : (glyph(look, this.P[si] * 0.8 + 0.04, c, r, t) || '.'); P.put(g.px(c), g.py(r), ch, hit ? 0.97 : this.Pt[si], hit ? 1 : 0.35 + 0.35 * this.P[si]);
      }
      for (var a = 0; a < 5; a++) for (var b = 0; b < 5; b++) {
        var T = this.tiles[b * 5 + a], sel = a === vi && b === vj;
        for (var yy3 = 0; yy3 < th; yy3++) for (var xx3 = 0; xx3 < tw; xx3++) {
          var tv = Math.min(1, Math.pow(T.v[yy3 * tw + xx3], 0.6) * 1.25); ch = glyph(look, tv * (sel ? 1 : 0.8), xx3, yy3, t) || '.'; g.putc(tx0 + a * tw + xx3, ty0 + b * th + yy3, ch, T.t[yy3 * tw + xx3], clamp(tv * (sel ? 1 : 0.6), 0.2, 1));
        }
        if (sel) for (var yy4 = 0; yy4 < th; yy4++) { g.putc(tx0 + a * tw - 1, ty0 + b * th + yy4, '[', 0.97, 1); g.putc(tx0 + a * tw + tw, ty0 + b * th + yy4, ']', 0.97, 1); }
      }
      var x1 = sw + 1, x2 = tx0 - 3, yA = Math.floor(rows / 2), yB = ty0 + vj * th + 2, path = [], k2;
      for (c = x1; c <= x2; c++) path.push([c, yA]); var stp = yB > yA ? 1 : -1; for (r = yA + stp; r !== yB + stp && Math.abs(r - yA) < rows; r += stp) path.push([x2, r]); for (c = x2 + 1; c < tx0 - 1; c++) path.push([c, yB]);
      for (i = 0; i < path.length; i++) g.putc(path[i][0], path[i][1], '.', 0.55, 0.6);
      for (k2 = 0; k2 < 4; k2++) { var pp = path[Math.floor(((t * 22 + k2 * path.length / 4) % path.length + path.length) % path.length)]; if (pp) g.putc(pp[0], pp[1], '>', 0.95, 1); }
      g.str(tx0, rows - 1, Math.floor(t * 2) % 2 ? 'LOSSLESS  0 DIFF' : 'LOSSLESS  OK   ', 0.9, 0.95);
      this.setRO('View (' + vi + ',' + vj + ') of the 5x5 array is the same pixel taken from every micro-image (marked #). The archive reproduces the views exactly, so 0 pixels differ.');

    } else {
      /* lossless sensor coding: a scan head walks the image, the causal template predicts each pixel, the residual is written to a bitstream with a running rate */
      var n = this.n, kk = this.hover ? Math.floor(clamp(p, 0, 0.999) * n) : Math.floor((t * 230) % n), cur = kk;
      for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
        i = r * cols + c;
        if (i < cur) { var res = this.R[i]; if (!res) continue; v = Math.min(1, Math.pow(Math.abs(res) / 60, 0.6)); tt = res > 0 ? 0.9 : 0.5; }
        else { v = this.P[i] * 0.5; tt = this.Pt[i] * 0.75; }
        ch = glyph(look, v, c, r, t); if (ch) P.put(g.px(c), g.py(r), ch, tt, v);
      }
      var cc = cur % cols, cr = (cur / cols) | 0;
      for (c = 0; c < cols; c++) g.putc(c, cr, '-', 0.6, 0.25);
      if (cc >= 6) g.putc(cc - 6, cr, 'L', 0.95, 1); if (cc > 0) g.putc(cc - 1, cr, 'W', 0.95, 1); if (cr > 0) { g.putc(cc, cr - 1, 'N', 0.95, 1); if (cc > 0) g.putc(cc - 1, cr - 1, 'C', 0.95, 1); }
      g.putc(cc, cr, Math.floor(t * 6) % 2 ? '@' : '#', 0.97, 1);
      var bits = '', kb = cur; while (bits.length < cols - 3 && kb >= 0) { bits = gamma(this.R[kb]) + ' ' + bits; kb--; }
      bits = bits.slice(-(cols - 2));
      for (c = 0; c < cols; c++) { g.putc(c, rows - 2, ' ', 0, 0); }
      for (i = 0; i < cols; i++) g.putc(i, rows - 2, '=', 0.3, 0.3);
      g.str(1, rows - 1, bits, 0.62, 0.9);
      var bpp = cur > 0 ? this.cum[cur] / cur : 0;
      g.str(1, 0, 'ENCODER  W N C | L = lenslet', 0.9, 0.9); g.str(cols - 16, 0, 'RATE ' + bpp.toFixed(2) + ' bpp', 0.95, 1);
      this.setRO('Pixel ' + cur + ' of ' + n + ', prefix rate ' + bpp.toFixed(2) + ' bpp against 8 bpp raw (MED from W, N, C or the pixel one micro-image back, L, chosen from the previous pixel; Elias-gamma residual code; this synthetic image). Move across to scrub.');
    }
    P.flush();
  };
  function initPlates() { $$('canvas[data-fx]').forEach(function (cv) { new Plate(cv, cv.getAttribute('data-fx')); }); }

  /* ---------- home: fields, now, links ---------- */
  function spotlight(el) {
    el.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px'); });
  }
  var TERM = ['$ python code_views.py', 'ok  25 views, 3.12 bpp', '$ git commit -m "predictor"', '[main 9f3c2a1] predictor', '$ matlab -batch psnr_all', 'psnr = 41.7 dB', '$ ls results/', 'lossless/  nearlossless/'];
  var GLY = {
    tools: function (t, cols, rows, S) {
      var cps = 22 * S.speed, total = 0, i, lines = [];
      var chars = Math.floor(t * cps) % 330, shown = 0, out = [];
      for (i = 0; i < TERM.length; i++) { var l = TERM[i], cut = Math.min(l.length, Math.max(0, chars - shown)); if (cut <= 0) break; out.push(l.slice(0, cut)); shown += l.length + 6; if (chars < shown) break; }
      if (!out.length) out = ['$ '];
      out = out.slice(-rows); var s = out.join('\n'); if (Math.floor(t * 2.2) % 2) s += '_';
      return s;
    },
    coding: function (t, cols, rows) {
      var lev = 3 + 10 * (0.5 + 0.5 * Math.sin(t * 0.9)), s = '', c, r;
      for (r = 0; r < rows; r++) { for (c = 0; c < cols; c++) {
        var bx = c - c % 3, by = r - r % 2, f = 0.5 + 0.5 * Math.sin(bx * 0.33 + t) * Math.cos(by * 0.9 - t * 0.7);
        f = Math.round(f * lev) / lev; s += RAMP[Math.min(8, Math.floor(f * 8.99))];
      } s += r < rows - 1 ? '\n' : ''; }
      return s;
    },
    camera: function (t, cols, rows) {
      var sw = ((t * 0.28) % 1.3) * cols, s = '', c, r;
      for (r = 0; r < rows; r++) { for (c = 0; c < cols; c++) {
        if (c < sw) { var f = 0.5 + 0.5 * Math.sin(c * 0.3 + r * 0.8 - t); s += RAMP[Math.min(8, Math.floor(f * 8.99))]; }
        else s += (r % 2 === 0) ? (c % 2 === 0 ? 'R' : 'G') : (c % 2 === 0 ? 'G' : 'B');
      } s += r < rows - 1 ? '\n' : ''; }
      return s;
    },
    quality: function (t, cols, rows, S) {
      var names = ['PSNR', 'SSIM', 'VMAF'], BAR = '▁▂▃▄▅▆▇█', out = [], i, k;
      if (!S.h) { S.h = [[], [], []]; for (i = 0; i < 3; i++) for (k = 0; k < cols - 12; k++) S.h[i].push(0.5); S.nx = 0; }
      if (t > S.nx) { S.nx = t + 0.16 / S.speed; for (i = 0; i < 3; i++) { var a = S.h[i], last = a[a.length - 1]; a.push(clamp(last + (Math.random() - 0.5) * 0.35, 0.15, 0.97)); a.shift(); } }
      for (i = 0; i < 3; i++) { var bars = S.h[i].map(function (v) { return BAR[Math.min(7, Math.floor(v * 8))]; }).join(''), cur = S.h[i][S.h[i].length - 1]; out.push(names[i] + ' ' + bars + ' ' + (i === 0 ? (30 + cur * 15).toFixed(1) : cur.toFixed(2))); }
      return out.join('\n');
    }
  };
  function initFields() {
    var cards = $$('.fcard'); if (!cards.length) return;
    var items = [];
    cards.forEach(function (card, ci) {
      spotlight(card);
      var pre = $('.glyph', card), kind = pre && pre.getAttribute('data-g'), S = { speed: 1 }, vis = watch(card);
      if (pre && GLY[kind]) items.push({ pre: pre, kind: kind, S: S, vis: vis, cols: 30, rows: kind === 'tools' ? 6 : 5 });
      card.addEventListener('pointerenter', function () { S.speed = 2.4; }); card.addEventListener('pointerleave', function () { S.speed = 1; });
      card.addEventListener('focusin', function () { S.speed = 2.4; }); card.addEventListener('focusout', function () { S.speed = 1; });
      $$('.tok', card).forEach(function (tk) {
        var label = tk.getAttribute('data-t') || tk.textContent; tk.setAttribute('data-scr', '1');
        tk.addEventListener('pointerenter', function () { scramble(tk, label, 380); });
        tk.addEventListener('focus', function () { scramble(tk, label, 380); });
      });
    });
    var last = 0;
    function loop(ts) {
      requestAnimationFrame(loop); if (document.hidden || ts - last < 80) return; last = ts; var t = ts / 1000;
      items.forEach(function (it) { if (!it.vis.vis) return; if (RM) { if (it.done) return; it.done = true; } it.pre.textContent = GLY[it.kind](RM ? 6 : t, it.cols, it.rows, it.S); });
    }
    requestAnimationFrame(loop);
  }

  /* Now: a simulated observer fixating on the scene while heat builds up, as in an eye-tracking study. The pointer takes over as the observer. */
  function initGaze() {
    var cv = $('#gaze'), ro = $('#gaze-ro'); if (!cv) return;
    var g = new Grid(cv, 92, 5.6, 9), w = watch(cv), P = g.p, o = { v: 0, t: 0 };
    var heat, base, baseT, T = [[0.28, 0.27], [-0.10, 0.44], [-0.10, 0.58], [0.66, 0.20], [-0.78, 0.20], [0.0, 0.62], [0.45, 0.45], [-0.45, 0.35]];
    var gz = { x: 0, y: 0, until: 0, n: 0, dur: 0, trail: [], mode: 'sim', lastUser: -1e9 }, ptr = { x: 0, y: 0, on: false }, last = 0, tHeat = 0, dirty = true;
    function build() {
      var n = g.cols * g.rows, ax = g.W * 0.58; heat = new Float32Array(n); base = new Float32Array(n); baseT = new Float32Array(n);
      for (var r = 0; r < g.rows; r++) for (var c = 0; c < g.cols; c++) { sampleScene((g.ox + (c + 0.5) * g.cw - ax) / g.H, (g.oy + (r + 0.5) * g.ch) / g.H, 0, 0, 0.55, o); base[r * g.cols + c] = o.v; baseT[r * g.cols + c] = o.t; }
      dirty = true;
    }
    function tgt(i) { var ax = g.W * 0.58, p = T[i]; return { x: (ax + p[0] * g.H - g.ox) / g.cw, y: (p[1] * g.H - g.oy) / g.ch }; }
    function nextFix(now) {
      var i = Math.floor(Math.random() * T.length), p = tgt(i); gz.trail.push({ x: gz.x, y: gz.y, t: now });
      gz.x = clamp(p.x + rnd(-1.5, 1.5), 1, g.cols - 2); gz.y = clamp(p.y + rnd(-0.8, 0.8), 1, g.rows - 2); gz.dur = rnd(0.35, 1.1); gz.until = now + gz.dur; gz.n++;
      gz.trail.push({ x: gz.x, y: gz.y, t: now });
    }
    function toCell(e) { var r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - g.ox) / g.cw, y: (e.clientY - r.top - g.oy) / g.ch }; }
    cv.addEventListener('pointermove', function (e) { var p = toCell(e); ptr.x = p.x; ptr.y = p.y; ptr.on = true; gz.lastUser = performance.now() / 1000; dirty = true; });
    cv.addEventListener('pointerleave', function () { ptr.on = false; });
    function frame(now, dt) {
      var user = ptr.on || now - gz.lastUser < 1.6;
      if (user && ptr.on) { if (Math.hypot(ptr.x - gz.x, ptr.y - gz.y) > 5) { gz.trail.push({ x: gz.x, y: gz.y, t: now }); gz.n++; } gz.x += (ptr.x - gz.x) * 0.5; gz.y += (ptr.y - gz.y) * 0.5; gz.mode = 'you'; }
      else { gz.mode = 'simulated observer'; if (now > gz.until) nextFix(now); else { gz.x += rnd(-0.12, 0.12); gz.y += rnd(-0.06, 0.06); } }
      var gx = gz.x, gy = gz.y, i, c, r, cols = g.cols, rows = g.rows;
      for (i = 0; i < heat.length; i++) heat[i] *= Math.exp(-0.35 * dt);
      var c0 = Math.max(0, Math.floor(gx - 7)), c1 = Math.min(cols - 1, Math.ceil(gx + 7)), r0 = Math.max(0, Math.floor(gy - 4)), r1 = Math.min(rows - 1, Math.ceil(gy + 4));
      for (r = r0; r <= r1; r++) for (c = c0; c <= c1; c++) { var d2 = ((c - gx) * (c - gx)) / 9 + ((r - gy) * (r - gy)) * 1.6 / 9; heat[r * cols + c] = Math.min(1.6, heat[r * cols + c] + Math.exp(-d2) * 2.4 * dt); }
      g.ctx.clearRect(0, 0, g.W, g.H); P.reset();
      for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
        i = r * cols + c; var h = heat[i], v = base[i] * 0.4 + h * 1.0, tt = lerp(baseT[i] * 0.8, 0.95, clamp(h * 2.2, 0, 1));
        var ch = rc(v); if (ch !== ' ') P.put(g.px(c), g.py(r), ch, tt, clamp(v, 0, 1));
      }
      gz.trail = gz.trail.filter(function (p) { return now - p.t < 0.9; });
      for (i = 1; i < gz.trail.length; i++) { var a = gz.trail[i - 1], b = gz.trail[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)); for (var s = 0; s <= steps; s++) g.putc(Math.round(lerp(a.x, b.x, s / steps)), Math.round(lerp(a.y, b.y, s / steps)), '·', 0.95, clamp(1 - (now - b.t) / 0.9, 0.1, 1)); }
      g.putc(Math.round(gx) - 1, Math.round(gy), '[', 0.97, 1); g.putc(Math.round(gx) + 1, Math.round(gy), ']', 0.97, 1); g.putc(Math.round(gx), Math.round(gy), '+', 0.97, 1);
      P.flush();
      if (ro) ro.textContent = 'fixation ' + gz.n + (gz.mode === 'you' ? ', you are the observer' : ', ' + Math.round(gz.dur * 1000) + ' ms, simulated observer') + '. Move the pointer over the image to take over.';
    }
    function loop(ts) {
      requestAnimationFrame(loop); if (!w.vis || document.hidden) return; if (ts - last < 42) return;
      var dt = Math.min(0.1, (ts - last) / 1000); last = ts; if (RM && !dirty) return; frame(ts / 1000, RM ? 0.05 : dt); dirty = false;
    }
    window.addEventListener('resize', function () { if (g.resize()) build(); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { g.resize(); build(); });
    build(); gz.until = 0; requestAnimationFrame(loop);
  }

  /* Links: a live ASCII field behind each tile, awake on hover or focus */
  var TILEFX = {
    pubs: function (c, r, t, hot, px, py) { var col = h2(c, 0, 1), sp = 2 + col * 5, ph = (r * 0.18 - t * sp * 0.2 + col * 9) % 1; ph = ph < 0 ? ph + 1 : ph; return ph > 0.72 ? '0123456789[]'[Math.floor(h2(c, r, (t * 6) | 0) * 12)] : (ph > 0.55 ? '.' : ' '); },
    about: function (c, r, t, hot, px, py) { var d = Math.hypot((c - px) * 0.6, (r - py) * 1.15), f = 0.5 + 0.5 * Math.sin(c * 0.22 + t * 1.3 + Math.sin(r * 0.8 + t)) + (hot ? 0.5 * Math.exp(-d * d / 18) : 0); return RAMP[Math.min(8, Math.floor(clamp(f * 0.8, 0, 1) * 8.99))]; },
    cv: function (c, r, t, hot, px, py) { var a = 3 + Math.floor(h2(r, 1, 3) * 14), len = 6 + Math.floor(h2(r, 2, 4) * 16), w = Math.floor(c - a - (hot ? Math.sin(t * 1.5 + r) * 3 : 0)); return w === 0 ? '[' : w === len ? ']' : (w > 0 && w < len) ? '=' : ((c % 6 === 0) ? '.' : ' '); },
    contact: function (c, r, t, hot, px, py) { var d = Math.hypot((c - px) * 0.6, (r - py) * 1.15), ring = Math.sin(d * 1.4 - t * 5); return (hot && ring > 0.55 && d < 9) ? '@' : ((hot && ring > 0.1 && d < 11) ? 'o' : (((c + r * 2) % 9 === 0) ? '.' : ' ')); }
  };
  function initTiles() {
    $$('.tiles a').forEach(function (a) {
      spotlight(a);
      var pre = $('.bg', a), kind = a.getAttribute('data-fx'), fx = TILEFX[kind], lab = $('.lab', a), on = false, px = 12, py = 2, cols = 36, rows = 5;
      if (lab) { lab.setAttribute('data-scr', '1'); }
      function paint(t) { var s = '', r, c; for (r = 0; r < rows; r++) { for (c = 0; c < cols; c++) s += fx(c, r, t, on, px, py); s += r < rows - 1 ? '\n' : ''; } pre.textContent = s; }
      function loop(ts) { if (!on) { paint(ts / 1000); return; } paint(ts / 1000); requestAnimationFrame(loop); }
      function wake(e) { if (on) return; on = true; if (lab) scramble(lab, lab.getAttribute('data-t'), 360); if (!RM) requestAnimationFrame(loop); else paint(2); }
      function sleep() { on = false; }
      a.addEventListener('pointerenter', wake); a.addEventListener('focus', wake); a.addEventListener('pointerleave', sleep); a.addEventListener('blur', sleep);
      a.addEventListener('pointermove', function (e) { var r = pre.getBoundingClientRect(); px = (e.clientX - r.left) / (r.width / cols); py = (e.clientY - r.top) / (r.height / rows); });
      paint(1.5);
    });
  }

  /* ---------- contact: a tower sends rings and word packets up to an envelope ---------- */
  function initSignal() {
    var cv = $('#sig'); if (!cv) return;
    var g = new Grid(cv, 62, 6, 11), P = g.p, w = watch(cv), last = 0, t0 = performance.now(), hover = false;
    var WORDS = ['hello', 'idea?', 'paper', 'coffee', 'collab', 'hej!'], pk = [], sparks = [], nextSend = 1.2, wi = 0, openAt = -9, rings = [], nextRing = 0, sentCount = 0;
    function now() { return (performance.now() - t0) / 1000; }
    function send(t) { pk.push({ t0: t, w: WORDS[wi++ % WORDS.length], ph: Math.random() * 6 }); sentCount++; }
    function geom() { return { cx: g.cols * 0.5, gy: Math.floor(g.rows * 0.9), top: Math.floor(g.rows * 0.12) }; }
    function draw(t, dt) {
      var G = geom(), cols = g.cols, rows = g.rows, r, c, i;
      g.ctx.clearRect(0, 0, g.W, g.H); P.reset();
      var ty = G.gy - 9;
      if (t > nextRing) { rings.push(t); nextRing = t + (hover ? 0.9 : 1.7); }
      rings = rings.filter(function (s) { return t - s < 5; });
      if (t > nextSend && !RM) { send(t); nextSend = t + 3.6; }
      for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) {
        var ch = '', v = 0, tt = 0.2;
        if (r < G.gy - 2 && h2(c, r, 11) > 0.982) { var tw = 0.5 + 0.5 * Math.sin(t * 2 + c * 1.7 + r); ch = tw > 0.7 ? '+' : '.'; v = 0.2 + 0.3 * tw; tt = 0.7; }
        var dx = (c - G.cx) * 0.6, dy = (r - ty) * 1.15, d = Math.hypot(dx, dy);
        if (r < ty) for (i = 0; i < rings.length; i++) {
          var R = (t - rings[i]) * 5.2, dd = Math.abs(d - R);
          if (dd < 0.75) { var f = 1 - (t - rings[i]) / 5; ch = dx < -0.3 ? '(' : dx > 0.3 ? ')' : '~'; v = 0.25 + 0.7 * f; tt = 0.45 + 0.3 * f; }
        }
        if (r >= G.gy) { ch = (r === G.gy) ? '=' : (h2(c, r, 4) > 0.6 ? '.' : '-'); v = 0.3; tt = 0.28; }
        if (ch) P.put(g.px(c), g.py(r), ch, tt, v);
      }
      var tower = ['  /\\  ', ' /  \\ ', ' |==| ', ' |  | ', '/|  |\\', '|_||_|'], tx = Math.round(G.cx) - 3;
      for (i = 0; i < tower.length; i++) g.str(tx, G.gy - 8 + i + 1, tower[i], 0.8, 0.85);
      g.putc(Math.round(G.cx), ty - 1, Math.floor(t * 3) % 2 ? '*' : 'o', 0.95, 1);
      for (i = pk.length - 1; i >= 0; i--) {
        var p = pk[i], e = (t - p.t0) / 2.6;
        if (e >= 1) { pk.splice(i, 1); openAt = t; for (var k = 0; k < 16; k++) sparks.push({ x: G.cx + rnd(-1, 1), y: G.top + 1, vx: rnd(-14, 14), vy: rnd(-8, 8), life: rnd(0.5, 1.1) }); continue; }
        var py = lerp(ty - 2, G.top + 3, e), px = G.cx + Math.sin(e * 9 + p.ph) * 7 * Math.sin(Math.PI * e);
        for (var tr = 1; tr < 7; tr++) { var e2 = Math.max(0, e - tr * 0.018); g.putc(Math.round(G.cx + Math.sin(e2 * 9 + p.ph) * 7 * Math.sin(Math.PI * e2)), Math.round(lerp(ty - 2, G.top + 3, e2)), '.', 0.6, 0.9 - tr * 0.12); }
        g.str(Math.round(px - p.w.length / 2), Math.round(py), p.w, 0.95, 1);
      }
      var opened = t - openAt < 1.1, env = opened ? [' ________ ', '|/      \\|', '| \\____/ |', '|________|'] : [' ________ ', '|\\      /|', '| \\____/ |', '|________|'];
      for (i = 0; i < env.length; i++) g.str(Math.round(G.cx) - 5, G.top - 1 + i, env[i], opened ? 0.95 : 0.75, opened ? 1 : 0.8);
      for (i = sparks.length - 1; i >= 0; i--) { var s = sparks[i]; s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; if (s.life <= 0) { sparks.splice(i, 1); continue; } g.putc(Math.round(s.x), Math.round(s.y), '*', 0.95, clamp(s.life, 0, 1)); }
      g.str(1, rows - 1, 'sent ' + ('0' + sentCount).slice(-2), 0.6, 0.7);
      P.flush();
    }
    function loop(ts) { requestAnimationFrame(loop); if (!w.vis || document.hidden || ts - last < 40) return; var dt = Math.min(0.1, (ts - last) / 1000); last = ts; if (RM) return; draw(now(), dt); }
    cv.addEventListener('pointerenter', function () { hover = true; }); cv.addEventListener('pointerleave', function () { hover = false; });
    cv.addEventListener('pointerdown', function () { send(now()); });
    window.addEventListener('resize', function () { if (g.resize()) draw(now(), 0.03); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { g.resize(); });
    window.EP_SIGNAL = { send: function () { send(now()); } };
    if (RM) { pk.push({ t0: -1.3, w: 'hello', ph: 1 }); sentCount = 1; draw(0, 0.03); } else requestAnimationFrame(loop);
  }

  /* ---------- curriculum: ASCII timeline, search, lane filter, skill filter, accordion ---------- */
  function initCV() {
    var cv = $('#cvline'), cards = $$('.cvc'); if (!cv || !cards.length) return;
    var g = new Grid(cv, 100, 5.4, 10), P = g.p, w = watch(cv), RO = $('#cv-ro'), t0 = null, dirty = true, hover = null, hid = false, thr = null, last = 0, INTRO = 1.9, LN = ['education', 'research', 'industry', 'community'];
    var LANES = [['education', 'EDUCATION', 0.45], ['research', 'RESEARCH', 0.62], ['industry', 'INDUSTRY', 0.8], ['community', 'COMMUNITY', 0.92]];
    var Y0 = 2010, Y1 = 2027, NOW = 2026.93, LEFT = 11, items = [], N = cards.length;
    cards.forEach(function (el) { el._txt = el.textContent.replace(/\[[+-]\]/g, '').toLowerCase(); el._tags = $$('.tag', el).map(function (b) { return b.textContent.toLowerCase(); }); });
    cards.forEach(function (el) {
      if (!el.getAttribute('data-start')) return;
      var a = +el.getAttribute('data-start'), b = el.getAttribute('data-end') ? +el.getAttribute('data-end') : a;
      items.push({ el: el, li: LN.indexOf(el.getAttribute('data-lane')), lane: el.getAttribute('data-lane'), a: a, b: b, short: el.getAttribute('data-short') || '', row: 0, x0: 0, x1: 0, y: 0 });
    });
    var laneRows = {}, laneY = {}, total = 0;
    function X(year) { return LEFT + (year - Y0) / (Y1 - Y0) * (g.cols - 2 - LEFT); }
    function place() {
      var y = 1;
      items.forEach(function (it) {
        var n = it.short.length;
        it.x0 = Math.round(X(it.a)); it.x1 = Math.max(it.x0 + (it.a === it.b ? 0 : 2), Math.round(X(it.b)));
        if (it.a === it.b) { if (it.x0 + 3 + n < g.cols) { it.side = 'R'; it.lo = it.x0; it.hi = it.x0 + 2 + n; } else { it.side = 'L'; it.lo = it.x0 - 2 - n; it.hi = it.x0; } }
        else if (n <= it.x1 - it.x0 - 1) { it.side = 'I'; it.lo = it.x0; it.hi = it.x1; }
        else if (it.x1 + 3 + n < g.cols) { it.side = 'R'; it.lo = it.x0; it.hi = it.x1 + 2 + n; }
        else { it.side = 'L'; it.lo = it.x0 - 2 - n; it.hi = it.x1; }
      });
      LANES.forEach(function (L) {
        var ends = [], list = items.filter(function (i) { return i.lane === L[0]; }).sort(function (p, q) { return p.lo - q.lo; });
        list.forEach(function (it) { var k = 0; while (ends[k] !== undefined && ends[k] >= it.lo - 1) k++; ends[k] = it.hi; it.row = k; });
        laneRows[L[0]] = Math.max(1, ends.length); laneY[L[0]] = y; y += laneRows[L[0]] + 1;
      });
      total = y + 2;
      items.forEach(function (it) { it.y = laneY[it.lane] + it.row; });
    }
    function prep() { g.tc = window.innerWidth < 700 ? 60 : 100; if (!g.resize()) return; place(); cv.style.height = Math.ceil(total * g.ch + 6) + 'px'; g.resize(); dirty = true; }
    function state(it) { return it.el.classList.contains('is-hidden') || it.el.classList.contains('is-dim') ? 'dim' : it === hover ? 'hover' : it.el.classList.contains('open') ? 'open' : 'on'; }
    function draw(t) {
      g.ctx.clearRect(0, 0, g.W, g.H); P.reset();
      var el0 = RM ? 99 : t - t0, c, y, i, scanX = -99, s0 = el0 - INTRO;
      if (!RM && s0 > 0) { var ph = (s0 % 9) / 9 * 1.3; scanX = LEFT + ph * (g.cols - LEFT); }
      for (var yr = Y0; yr <= 2026; yr++) { var gx = Math.round(X(yr)); for (y = 1; y < total - 2; y++) if (!(yr % 2)) g.putc(gx, y, '.', 0.3, 0.3); g.putc(gx, total - 3, '|', 0.3, 0.6); if (!(yr % 2)) g.str(gx - 1, total - 2, '' + yr, 0.6, 0.75); }
      for (c = LEFT - 1; c < g.cols - 1; c++) g.putc(c, total - 3, '-', 0.3, 0.45);
      LANES.forEach(function (L) { g.str(0, laneY[L[0]], L[1], L[2], 0.8); });
      var nx = Math.round(X(NOW)); for (y = 1; y < total - 3; y++) g.putc(nx, y, ':', 0.95, 0.55 + (RM ? 0 : 0.3 * Math.sin(t * 3 + y * 0.5))); g.str(nx - 1, 0, 'NOW', 0.95, 0.9);
      if (scanX > LEFT) {
        for (var k = 0; k < 4; k++) { var sx = Math.round(scanX) - k; if (sx < LEFT || sx >= g.cols - 1) continue; for (y = 1; y < total - 3; y++) { var busy = false; for (i = 0; i < items.length; i++) { var q = items[i]; if (q.y === y && sx >= q.lo - 1 && sx <= q.hi + 1) { busy = true; break; } } if (!busy) g.putc(sx, y, k === 0 ? '|' : k === 1 ? ':' : '.', 0.97, k === 0 ? 0.7 : 0.4 / k); } }
      }
      items.forEach(function (it) {
        var st = state(it), L = LANES[it.li], tone = st === 'hover' ? 0.97 : st === 'open' ? 0.92 : L[2], v = st === 'dim' ? 0.22 : st === 'hover' ? 1 : 0.85;
        var lim = LEFT + clamp((el0 - it.li * 0.3) / 0.9, 0, 1) * (g.cols - LEFT);
        if (st !== 'dim' && scanX > 0 && scanX >= it.x0 - 1 && scanX <= it.x1 + 6) { tone = 0.97; v = 1; }
        var lx = it.side === 'L' ? it.x0 - 2 - it.short.length : it.side === 'I' ? it.x0 + 1 : it.x1 + 2, lt = it.side === 'I' ? 0.97 : tone, lv = it.side === 'I' ? (st === 'dim' ? 0.3 : 1) : v * 0.8;
        if (it.a === it.b) { if (it.x0 < lim) { g.putc(it.x0, it.y, '*', tone, v); g.str(lx, it.y, it.short, lt, lv); } return; }
        for (c = it.x0; c <= it.x1 && c < lim; c++) g.putc(c, it.y, c === it.x0 ? '[' : c === it.x1 ? ']' : '=', tone, v);
        if (it.x1 < lim) g.str(lx, it.y, it.short, lt, lv);
      });
      if (thr) {
        var tt = performance.now() / 1000 - thr.t, alive = false;
        thr.list.forEach(function (it, n) {
          var p = clamp((tt - n * 0.07) / 0.75, 0, 1), fade = clamp(1 - (tt - n * 0.07 - 0.75) / 0.6, 0, 1); if (fade <= 0) return; alive = true;
          var hx = LEFT + Math.floor(p * (it.x0 - LEFT));
          for (c = LEFT; c <= hx; c++) g.putc(c, it.y, c === hx && p < 1 ? '@' : '~', 0.97, (0.25 + 0.6 * (c - LEFT) / Math.max(1, hx - LEFT)) * fade);
          if (p >= 1) g.putc(it.x0 - 1, it.y, '>', 0.97, fade);
        });
        if (!alive) thr = null;
      }
      P.flush();
    }
    function dur(a, b) { var m = Math.max(1, Math.round((b - a) * 12)), y = Math.floor(m / 12), mo = m % 12; return (y ? y + ' yr ' : '') + (mo ? mo + ' mo' : '').trim(); }
    function hit(e) {
      var r = cv.getBoundingClientRect(), c = Math.floor((e.clientX - r.left - g.ox) / g.cw), y = Math.floor((e.clientY - r.top - g.oy) / g.ch), found = null;
      items.forEach(function (it) { if (it.y === y && c >= it.lo - 1 && c <= it.hi + 1 && !it.el.classList.contains('is-hidden')) found = it; });
      return found;
    }
    function setHover(it) {
      if (it === hover) return; if (hover) hover.el.classList.remove('is-linked'); hover = it; if (it) it.el.classList.add('is-linked'); dirty = true; cv.style.cursor = it ? 'pointer' : 'default';
      if (RO) RO.textContent = it ? (it.el.querySelector('.cvc__t b').textContent + ', ' + it.el.querySelector('.cvc__t i').textContent + ', ' + it.el.querySelector('.cvc__d').textContent + (it.a !== it.b ? ' (' + dur(it.a, it.b) + ')' : '')) : 'Hover or tap a bar. Click opens the entry below.';
    }
    cv.addEventListener('pointermove', function (e) { setHover(hit(e)); });
    cv.addEventListener('pointerleave', function () { setHover(null); });
    cv.addEventListener('click', function (e) { var it = hit(e); if (!it) return; setOpen(it.el, true, true); it.el.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' }); it.el.classList.add('flash'); setTimeout(function () { it.el.classList.remove('flash'); }, 1400); });
    function loop(ts) {
      requestAnimationFrame(loop); if (!w.vis || document.hidden) { hid = true; dirty = true; return; }
      var t = ts / 1000; if (t0 === null || (hid && t - t0 < INTRO)) t0 = t; hid = false;
      if (RM) { if (dirty || thr) { draw(t); dirty = false; } return; }
      if (!dirty && ts - last < 32) return; last = ts; draw(t); dirty = false;
    }
    /* accordion */
    function typeIn(el) {
      if (RM) return;
      $$('.cvc__b p', el).forEach(function (p, k) {
        var full = p._full || (p._full = p.textContent), n = full.length, per = Math.max(1, Math.ceil(n / 55)), st0 = performance.now() + k * 280;
        if (p._ty) cancelAnimationFrame(p._ty); p.style.minHeight = p.offsetHeight + 'px'; p.textContent = '';
        (function f(now) { var cnt = now < st0 ? 0 : Math.min(n, Math.floor((now - st0) / 16 + 1) * per); p.textContent = full.slice(0, cnt) + (cnt < n ? '\u258c' : ''); if (cnt < n) p._ty = requestAnimationFrame(f); else { p._ty = 0; p.style.minHeight = ''; } })(performance.now());
      });
    }
    function untype(el) { $$('.cvc__b p', el).forEach(function (p) { if (p._ty) { cancelAnimationFrame(p._ty); p._ty = 0; } if (p._full) p.textContent = p._full; p.style.minHeight = ''; }); }
    function setOpen(el, open, anim) {
      var btn = el.querySelector('.cvc__h'); if (!btn || btn.tagName !== 'BUTTON') return;
      var was = el.classList.contains('open');
      el.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); el.querySelector('.cvc__b').inert = !open; el.querySelector('.cvc__x').textContent = open ? '[-]' : '[+]'; dirty = true;
      if (open && !was && anim) typeIn(el); else if (!open) untype(el);
    }
    cards.forEach(function (el) { var b = el.querySelector('button.cvc__h'); if (!b) return; setOpen(el, el.classList.contains('open')); b.addEventListener('click', function () { setOpen(el, !el.classList.contains('open'), true); }); });
    var all = $('#cv-all'); if (all) all.addEventListener('click', function () { var open = all.getAttribute('data-open') !== '1'; cards.forEach(function (el) { if (!el.classList.contains('is-hidden')) setOpen(el, open); }); all.setAttribute('data-open', open ? '1' : '0'); all.textContent = open ? 'Collapse all' : 'Expand all'; });
    /* filters */
    var S = { lane: 'all', q: '', tag: '' }, st = $('#cv-status'), clearB = $('#cv-clear'), qIn = $('#cv-q');
    function apply() {
      var n = 0;
      cards.forEach(function (el) {
        var okL = S.lane === 'all' || el.getAttribute('data-lane') === S.lane, okQ = !S.q || el._txt.indexOf(S.q) >= 0, okT = !S.tag || el._tags.indexOf(S.tag) >= 0, vis = okL && okQ;
        el.classList.toggle('is-hidden', !vis); el.classList.toggle('is-dim', vis && !okT); if (vis && okT) { n++; if (S.tag) setOpen(el, true); }
      });
      $$('.cvsec[data-cards]').forEach(function (s) { s.hidden = !s.querySelector('.cvc:not(.is-hidden)'); });
      if (st) st.textContent = 'Showing ' + n + ' of ' + N + ' entries' + (S.tag ? ' for "' + S.tag + '"' : '') + (S.q ? ' matching "' + S.q + '"' : '') + '.';
      if (clearB) clearB.hidden = !(S.tag || S.q || S.lane !== 'all');
      $$('.tag').forEach(function (b) { b.setAttribute('aria-pressed', !!S.tag && b.textContent.toLowerCase() === S.tag); });
      dirty = true;
    }
    $$('.chip[data-lane]').forEach(function (b) { b.addEventListener('click', function () { S.lane = b.getAttribute('data-lane'); $$('.chip[data-lane]').forEach(function (x) { x.setAttribute('aria-checked', x === b); }); apply(); }); });
    if (qIn) qIn.addEventListener('input', function () { S.q = qIn.value.trim().toLowerCase(); apply(); });
    $$('.tag').forEach(function (b) { b.addEventListener('click', function () { var v = b.textContent.toLowerCase(); S.tag = S.tag === v ? '' : v; apply(); if (S.tag && !RM) { thr = { t: performance.now() / 1000, list: items.filter(function (it) { return !it.el.classList.contains('is-hidden') && !it.el.classList.contains('is-dim'); }).sort(function (p, q) { return p.y - q.y; }) }; dirty = true; } if (S.tag) { var first = $('.cvc:not(.is-hidden):not(.is-dim)'); if (first && window.scrollY > 600) first.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'center' }); } }); });
    if (clearB) clearB.addEventListener('click', function () { S.lane = 'all'; S.q = ''; S.tag = ''; if (qIn) qIn.value = ''; $$('.chip[data-lane]').forEach(function (x) { x.setAttribute('aria-checked', x.getAttribute('data-lane') === 'all'); }); apply(); });
    /* counters: digits roll, then settle left to right */
    $$('[data-count]').forEach(function (el) {
      var to = +el.getAttribute('data-count'), txt = '' + to; if (RM || !('IntersectionObserver' in window)) { el.textContent = txt; return; }
      el.style.display = 'block'; el.style.minWidth = el.getBoundingClientRect().width + 'px'; el.textContent = txt.replace(/\d/g, '0');
      new IntersectionObserver(function (e, o) { if (!e[0].isIntersecting) return; o.disconnect(); var t1 = performance.now(), n = txt.length; (function f(now) { var p = clamp((now - t1) / 1100, 0, 1), out = ''; for (var i = 0; i < n; i++) out += p >= (i + 1) / (n + 0.4) ? txt[i] : String((Math.random() * 10) | 0); el.textContent = out; if (p < 1) requestAnimationFrame(f); else el.textContent = txt; })(t1); }).observe(el);
    });
    /* language bars: cells fill in sequence */
    $$('.lv').forEach(function (el, idx) {
      var wv = +el.getAttribute('data-w'), cell = function (n, N) { return '[' + new Array(n + 1).join('#') + new Array(N - n + 1).join('.') + ']'; };
      function size() { return clamp(Math.floor(el.getBoundingClientRect().width / 7.4) - 2, 8, 30); }
      var N0 = size(), K0 = Math.round(wv * N0); el.textContent = cell(K0, N0); if (RM || !('IntersectionObserver' in window)) return;
      el.textContent = cell(0, N0);
      new IntersectionObserver(function (e, o) { if (!e[0].isIntersecting) return; o.disconnect(); var t1 = performance.now() + idx * 160; (function f(now) { var N = size(), K = Math.round(wv * N), k = clamp(Math.floor((now - t1) / 38), 0, K); el.textContent = cell(k, N); if (k < K) requestAnimationFrame(f); })(performance.now()); }).observe(el);
    });
    window.addEventListener('resize', prep);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(prep);
    prep(); apply(); requestAnimationFrame(loop);
  }

  /* ---------- contact: ASCII QR codes (matrices precomputed, payloads real) ---------- */
  var QRS = {"vcard":{"payload":"BEGIN:VCARD\nVERSION:3.0\nFN:Emanuele Palma\nN:Palma;Emanuele;;;\nEMAIL:palma.emanuele13@gmail.com\nURL:https://emanuelepalma.github.io\nEND:VCARD","rows":["1111111000101101101110011111111011010100101111111","1000001000101101110011111000101101010011101000001","1011101010000101101101001100110001000001101011101","1011101011110001110000010100000100111101001011101","1011101011011101101111111111001010000000001011101","1000001011001010001010100011010001010010001000001","1111111010101010101010101010101010101010101111111","0000000011100100010110100011000110100111000000000","1011111000101110000011111110010001111101101111100","0000100001000001101100000100001110011100001101000","1100001011011100001100010011010010101011000000011","1001000100000001111100000011010011011100000010001","1011011111111010010101111100001000111111100101110","1010100011000010011001010101101110000100011001001","0111111110110110010100010001110001101011011111011","1000100010011110010001000001001101100011000110000","0001101011010101001010011111010101111001100001101","1010000001000000011100001001011010011100011010010","1010101000111110010100001111001011000111011110011","1101000010100010000100010000101101100100111110011","0100001001110101010011111100001100001000011001011","1010100100101000000100100001001100001000001010100","1010111111101101000011111110001101010000111110011","1111100011010111011111100011000110000001100010011","1010101011001110001101101010010000011101101011110","0001100010001100110100100010001100011001100010100","1111111110110011000000111110101101110110111111111","0111110100010001010000010100100110111110110110011","1000001111001000001001111111000000111101110010101","0000110011011010011111101101111010011101000101001","0010011101101100101010111100100011111010011100011","1000000000011010011110001011001110000101100110001","0111111110100101111110100111011000011101111011110","0011110011000001100100001001011000000100000100000","0110011110010111001011110000011101010011011100111","0011100001011111110110010110100100100010101100001","0010001001101011101011110010000100111011101001010","0101000100111100011001011011011010011101001101000","0100011111111011010100100000001011000101011010011","0111000011000000111000000011000010000011100011011","1110001100100101101010111110000100011111111111011","0000000010101100001001100010011000011100100010000","1111111001000000110100101010001111111000101010011","1000001010111001111101100011000110101001100010001","1011101011011100000100111110001000011101111111101","1011101011001010100001100111111011000101101000101","1011101010000100010101011010010111011010011101000","1000001000100001001000011111001000100000101100001","1111111010001001000010001000000101101010010011111"]},"email":{"payload":"mailto:palma.emanuele13@gmail.com?subject=Let%27s%20keep%20talking&body=Hi%20Emanuele%2C%0A%0A","rows":["11111110011100011110001000110011001111111","10000010011000111010011110011110001000001","10111010000100110010000100110100101011101","10111010001011000111110001011000101011101","10111010011111110010101111111000001011101","10000010101000100001011001011001001000001","11111110101010101010101010101010101111111","00000000001100011100110110101111000000000","10010110100010000000010111101000010100000","01011100111111011101110011001100101100101","10111110010111111111001001000001110000110","11010100000011011000111011101011100000111","11101111101100111110011011111100101000010","00111000101101000110000110110001010000110","11010110101000011100101011001010111001011","10011001000010010111010011010110010100000","00110110011101110101011100000101110101010","10001000101000111000100101100000011100111","11011111000111011010110000100010010011111","11111000010011001111001100000100000011001","11100010000110111110000000001100111101101","00101000100100000110000010001000111000011","10011110110000100101001001001001000010110","01111101001000011010110011011000010110111","00000011011110001100010001001101011100010","00111100110100001101011011001101100100010","10001111110101010110111110100010011011011","10111100100100101101010011110100000000000","00001010111001000101110101001100100001000","01000000010010101101001000100101001100011","10100010010110100001101001000010110000111","00110000011101101111110100110111000010000","10000111110101001001111101101000111110100","00000000111101011000010010001101100011011","11111110011111100101000010000010101011110","10000010111100100101011010101010100011100","10111010001010011000001010011110111110010","10111010101100110001110010000000011111001","10111010000101111110100110001101010011011","10000010011000000110111111100110101000010","11111110110110110111010110010101110001010"]},"site":{"payload":"https://emanuelepalma.github.io","rows":["11111110111111010011001111111","10000010111101010101101000001","10111010100101011000001011101","10111010110100110011001011101","10111010100001001011001011101","10000010010000101001101000001","11111110101010101010101111111","00000000101001001101100000000","01101011011011011111001011111","01011100001001110000111001001","10011010001011100100100001111","00000101000111101101011010010","10111110011000000101101100000","01100000111011111010111100011","11110111001000100100011100111","00011001011101100101101100010","00000011001101001100111001001","00100001010001110100111100111","10011010000111001000110110111","01101100101110010111101100001","10101110011111101100111110010","00000000110010101001100010001","11111110110110001011101010111","10000010000110111110100010000","10111010110101111100111111011","10111010011100110100110010100","10111010110110100001000111101","10000010110010101110111100010","11111110010111111101111010011"]},"linkedin":{"payload":"https://www.linkedin.com/in/emanuelepalma13/","rows":["111111101010011010111101001111111","100000100101101010100100101000001","101110100101100000111100001011101","101110100110000010110011001011101","101110101101010110100001001011101","100000101110101111101100001000001","111111101010101010101010101111111","000000000011100100011110000000000","011111110000011111010010100110001","101010001100001101110101001101101","100010111001000111000100100010110","000001011110010111111111010011111","110110101110010000010011110111011","011111011011100011110001001000011","111111101010101110001010111001110","100000000111010100110100011011100","001111101011110111000011110110001","011010000010001110111001111101101","000001111001010000001110011110100","010010010101011010000101001111110","001111101100110001111010110111011","100010010000001000010001011001001","100100101010110011001000010000010","101100010000101101100110011000100","100101101111011101000010111110011","000000001001001110011001100010101","111111101101100101000111101010110","100000101101010110001111100011111","101110101110111110101010111111011","101110101011010100110101010011001","101110101101101101001111111101000","100000101100100100100110010011100","111111100010001010100011110100010"]}};
  function initQR() {
    var cv = $('#qr'); if (!cv) return;
    var ctx = cv.getContext('2d'), capEl = $('#qr-cap'), cmdEl = $('#qr-cmd'), openA = $('#qr-open'), stEl = $('#qr-status'), tabs = $$('.qrtab'), w = watch(cv);
    var INFO = {
      vcard: ['Scan to save me in your contacts. I promise not to ring.', 'contacts add "Emanuele Palma"', 'Save contact file'],
      email: ['Scan to open a drafted email. Subject line included, small talk optional.', 'echo "Let\'s keep talking" | mail -s "Hello" palma.emanuele13@gmail.com', 'Open email draft'],
      site: ['Scan to skip the typing. Thumbs get tired.', 'open https://emanuelepalma.github.io', 'Open the website'],
      linkedin: ['Scan to connect. No opinions about pineapple on pizza required.', 'open https://www.linkedin.com/in/emanuelepalma13/', 'Open LinkedIn']
    };
    var plain = false, GLC = '#65D0F4', GL = '#%@&$8*+=', LIGHT = '#0F1626', key = 'vcard', pend = null, mods = [], n = 0, W = 0, tIn0 = Infinity, tOut0 = null, dirty = true, ptr = { x: -99, y: -99 }, last = 0, cols = [];
    function size() { var r = cv.getBoundingClientRect(); if (!r.width) return false; var d = Math.min(2, window.devicePixelRatio || 1); W = r.width; cv.width = cv.height = Math.round(W * d); ctx.setTransform(d, 0, 0, d, 0, 0); dirty = true; return true; }
    function load(k) {
      key = k; var rows = QRS[k].rows; n = rows.length; mods = [];
      for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) mods.push({ i: i, j: j, on: rows[j][i] === '1', jit: Math.random() * 1.4, g: GL[(i * 7 + j * 13) % GL.length] });
      cols = []; for (var c = 0; c < n + 8; c++) cols.push({ sp: 5 + Math.random() * 9, off: Math.random() * 60 });
    }
    function set(k, first) {
      var now = performance.now() / 1000;
      if (first || RM) { load(k); } else { tOut0 = now; tIn0 = now + 0.45; pend = k; }
      dirty = true;
      var f = INFO[k]; if (capEl) capEl.textContent = f[0]; if (cmdEl) cmdEl.textContent = f[1];
      if (openA) { openA.textContent = f[2]; openA.removeAttribute('download'); if (k === 'vcard') { openA.href = 'data:text/vcard;charset=utf-8,' + encodeURIComponent(QRS.vcard.payload); openA.setAttribute('download', 'emanuele-palma.vcf'); } else openA.href = QRS[k].payload; }
      tabs.forEach(function (b) { var on = b.getAttribute('data-k') === k; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    }
    function draw(t) {
      if (pend && t >= tIn0) { load(pend); pend = null; }
      var cs = W / (n + 8), ox = cs * 4, N8 = n + 8, i, m, c, r, x, y, sweepY, build = false;
      if (RM) sweepY = W + 1;
      else if (tIn0 === Infinity) sweepY = 0;
      else if (t < tIn0) sweepY = tOut0 === null ? 0 : W * (1 - Math.pow(clamp((t - tOut0) / 0.4, 0, 1), 2));
      else { var p = clamp((t - tIn0) / 1.9, 0, 1); sweepY = W * (p < 1 ? (p * p * (3 - 2 * p) * 0.35 + p * 0.65) : 1); build = p < 1; }
      ctx.fillStyle = '#0A101D'; ctx.fillRect(0, 0, W, W);
      if (sweepY > 0) { ctx.fillStyle = LIGHT; ctx.fillRect(0, 0, W, Math.min(W, sweepY)); }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '600 ' + (cs * 0.8) + 'px "JetBrains Mono",monospace';
      /* glyph rain below the developing edge */
      if (!RM && sweepY < W) {
        for (c = 0; c < N8; c++) {
          var head = (t * cols[c].sp + cols[c].off) % (N8 + 12);
          for (r = Math.max(0, Math.ceil(head - 9)); r <= Math.min(N8 - 1, head); r++) {
            y = r * cs; if (y + cs / 2 < sweepY) continue;
            var dd = head - r, al = dd < 1 ? 1 : (1 - dd / 9) * 0.75;
            ctx.fillStyle = dd < 1 ? '#F2F7A0' : 'rgba(101,208,244,' + al.toFixed(2) + ')';
            ctx.fillText(GL[(Math.random() * GL.length) | 0], c * cs + cs / 2, y + cs / 2);
          }
        }
      }
      /* the code: modules develop as the edge passes */
      for (i = 0; i < mods.length; i++) {
        m = mods[i]; x = ox + m.i * cs; y = ox + m.j * cs;
        var rel = sweepY - (y + m.jit * cs);
        if (rel < 0) continue;
        if (rel < cs * 3.2) {
          if (m.on) { ctx.fillStyle = '#F2F7A0'; ctx.fillRect(x, y, cs + 0.4, cs + 0.4); ctx.fillStyle = rel < cs * 1.2 ? '#2373F4' : '#65D0F4'; ctx.fillText(GL[(Math.random() * GL.length) | 0], x + cs / 2, y + cs / 2 + 0.5); }
          else if (Math.random() < 0.5) { ctx.fillStyle = 'rgba(101,208,244,.7)'; ctx.fillText(GL[(Math.random() * GL.length) | 0], x + cs / 2, y + cs / 2); }
          continue;
        }
        if (m.on) {
          ctx.fillStyle = '#F2F7A0'; ctx.fillRect(x, y, cs + 0.4, cs + 0.4);
          var d = Math.hypot(x + cs / 2 - ptr.x, y + cs / 2 - ptr.y), near = d < cs * 4;
          if (!plain || near) { ctx.fillStyle = near ? '#2373F4' : GLC; ctx.fillText(near ? GL[((m.i + m.j + (t * 8 | 0)) % GL.length)] : m.g, x + cs / 2, y + cs / 2 + 0.5); }
        }
      }
      /* developing edge and idle sweep */
      if (!RM && sweepY > 1 && sweepY < W - 1) {
        var gr = ctx.createLinearGradient(0, sweepY - cs * 3.5, 0, sweepY); gr.addColorStop(0, 'rgba(101,208,244,0)'); gr.addColorStop(1, 'rgba(101,208,244,.5)');
        ctx.fillStyle = gr; ctx.fillRect(0, sweepY - cs * 3.5, W, cs * 3.5); ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, sweepY - 1, W, 2);
      } else if (!RM && !build && tIn0 !== Infinity && !pend) {
        var sl = ((t - tIn0 - 2) % 7) / 7; if (sl > 0) { var sy = ox + sl * n * cs; ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(ox, sy - 1, n * cs, 2); }
      }
    }
    function loop(ts) {
      requestAnimationFrame(loop); if (!w.vis || document.hidden) { dirty = true; return; }
      var t = performance.now() / 1000; if (tIn0 === Infinity && !RM) tIn0 = t + 0.6;
      if (RM) { if (dirty) { draw(t); dirty = false; } return; }
      if (ts - last < 28) return; last = ts; draw(t);
    }
    cv.addEventListener('pointermove', function (e) { var r = cv.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; });
    cv.addEventListener('click', function () { plain = !plain; var h = $('#qr-hint'); if (h) h.textContent = plain ? 'Plain mode on. Click the code to bring the glyphs back.' : 'Camera struggling? Click the code for plain mode.'; dirty = true; });
    cv.addEventListener('pointerleave', function () { ptr.x = ptr.y = -99; });
    tabs.forEach(function (b) { b.addEventListener('click', function () { set(b.getAttribute('data-k')); }); b.addEventListener('keydown', function (e) { var k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!k) return; var j = (tabs.indexOf(b) + k + tabs.length) % tabs.length; tabs[j].focus(); set(tabs[j].getAttribute('data-k')); e.preventDefault(); }); });
    var cp = $('#qr-copy'); if (cp) cp.addEventListener('click', function () {
      var txt = cmdEl.textContent, done = function () { cp.textContent = 'Copied'; if (stEl) stEl.textContent = 'Command copied'; setTimeout(function () { cp.textContent = 'Copy command'; if (stEl) stEl.textContent = ''; }, 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, done); else done();
    });
    window.addEventListener('resize', size);
    size(); set('vcard', true); requestAnimationFrame(loop);
  }

  /* ---------- misc ---------- */
  function initReveal() {
    var els = $$('.reveal'); if (!('IntersectionObserver' in window) || RM) { els.forEach(function (e) { e.classList.add('in'); }); return; }
    var io = new IntersectionObserver(function (en) { en.forEach(function (x) { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }); }, { threshold: 0.15 });
    els.forEach(function (e) { io.observe(e); });
  }
  function initLoader() {
    var el = $('.loader'); if (!el) return; var n = 0;
    function paint() { var s = ''; for (var i = 0; i < 10; i++) s += (i >= n % 14 - 4 && i <= n % 14) ? '▒' : '░'; el.textContent = '[' + s + '] loading'; }
    paint(); if (!RM) setInterval(function () { n++; paint(); }, 160);
  }
  function initCopy() {
    var b = $('#copy'); if (!b) return; var st = $('#copy-status');
    b.addEventListener('click', function () {
      var mail = b.getAttribute('data-mail');
      function done() { if (window.EP_SIGNAL) window.EP_SIGNAL.send(); b.textContent = 'Copied'; if (st) st.textContent = 'Email address copied'; setTimeout(function () { b.textContent = 'Copy email'; if (st) st.textContent = ''; }, 2200); plane(); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(mail).then(done, fallback); else fallback();
      function fallback() { var ta = document.createElement('textarea'); ta.value = mail; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta); done(); }
    });
    function plane() {
      if (RM) return; var p = document.createElement('pre'); p.className = 'plane'; p.setAttribute('aria-hidden', 'true');
      p.textContent = '    __\n __/ /\n<___ <\n    \\_\\'; document.body.appendChild(p);
      var a = p.animate([{ transform: 'translate(-10vw,70vh) rotate(-8deg)', opacity: 0 }, { transform: 'translate(30vw,30vh) rotate(-16deg)', opacity: 1, offset: 0.25 }, { transform: 'translate(110vw,-10vh) rotate(-22deg)', opacity: 1 }], { duration: 2200, easing: 'ease-in' });
      a.onfinish = function () { p.remove(); };
    }
  }

  function boot() { if (COARSE) document.documentElement.classList.add('is-coarse'); initHero(); initMini(); initPortrait(); initStage(); initPlates(); initFields(); initGaze(); initTiles(); initSignal(); initCV(); initQR(); initReveal(); initLoader(); initCopy(); setLook(look); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
