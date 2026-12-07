/* Minimal canvas line chart: x-axis set by the simulated period, projection shading, dual axes, an optional
 * 'actual data' overlay (thick faded lines) and hover tooltips. */
(function (global) {
  function niceTicks(min, max, n) {
    if (!isFinite(min) || !isFinite(max)) return { lo: 0, hi: 1, step: 0.25 };
    if (max - min < 1e-9) { const pad = Math.abs(max) * 0.1 || 1; min -= pad; max += pad; }
    const raw = (max - min) / n;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
  }

  class LineChart {
    constructor(parent, opts) {
      this.o = Object.assign({ x0: 2021, x1: 2031, projFrom: 2026, fmt: (v) => v.toFixed(1), rfmt: null, zero: false }, opts);
      const el = document.createElement('div');
      el.className = 'chart';
      el.innerHTML = `<h3>${opts.title}</h3><div class="legend">${opts.series.map((s) =>
        `<span><i style="background:${s.color};${s.dash ? 'background:repeating-linear-gradient(90deg,' + s.color + ' 0 4px,transparent 4px 7px)' : ''}"></i>${s.name}</span>`).join('')}</div><canvas></canvas>`;
      parent.appendChild(el);
      this.el = el;
      this.cv = el.querySelector('canvas');
      this.ctx = this.cv.getContext('2d');
      this.data = null;
      this.hover = null;
      this.cv.addEventListener('mousemove', (e) => { const r = this.cv.getBoundingClientRect(); this.hover = e.clientX - r.left; this.draw(); });
      this.cv.addEventListener('mouseleave', () => { this.hover = null; this.draw(); });
      this.resize();
    }
    resize() {
      const dpr = window.devicePixelRatio || 1;
      const r = this.cv.getBoundingClientRect();
      this.w = r.width; this.h = r.height;
      this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }
    // change the x-range and the start of the projection shading
    setRange(x0, x1, projFrom) { Object.assign(this.o, { x0, x1, projFrom }); this.draw(); }
    // actual: { xs, ys: [array|null per series] } published data to compare with (or null)
    set(xs, ys, baseYs, actual) {
      this.data = { xs, ys, baseYs: baseYs || null, actual: actual || null };
      const lgA = this.el.querySelector('.legend');
      const hasA = !!(actual && actual.ys.some(Boolean));
      if (lgA.dataset.actual !== String(hasA)) {
        lgA.dataset.actual = String(hasA);
        const t = lgA.querySelector('.acttag');
        if (hasA && !t) lgA.insertAdjacentHTML('beforeend', '<span class="acttag" style="color:#cfd6e4">· thick faded = actual data</span>');
        if (!hasA && t) t.remove();
      }
      const lg = this.el.querySelector('.legend');
      const has = !!baseYs;
      if (lg.dataset.base !== String(has)) {
        lg.dataset.base = String(has);
        const tag = lg.querySelector('.basetag');
        if (has && !tag) lg.insertAdjacentHTML('beforeend', '<span class="basetag" style="color:#f5c04a">· dotted = no-scenario baseline</span>');
        if (!has && tag) tag.remove();
      }
      this.draw();
    }
    clear() { this.data = null; this.draw(); }

    draw() {
      const { ctx, w, h, o } = this;
      if (!w) return;
      ctx.clearRect(0, 0, w, h);
      const padL = 46, padR = o.rfmt ? 44 : 10, padT = 6, padB = 18;
      const pw = w - padL - padR, ph = h - padT - padB;
      const X = (t) => padL + (t - o.x0) / (o.x1 - o.x0) * pw;
      // projection shading
      ctx.fillStyle = 'rgba(245,192,74,0.06)';
      ctx.fillRect(X(o.projFrom), padT, X(o.x1) - X(o.projFrom), ph);
      ctx.fillStyle = 'rgba(245,192,74,0.5)'; ctx.font = '9px sans-serif'; ctx.textAlign = 'left';
      ctx.fillText('PROJECTION', X(o.projFrom) + 4, padT + 10);
      // y ranges
      const L = [], R = [];
      if (this.data) {
        [this.data.ys, this.data.baseYs || [], this.data.actual ? this.data.actual.ys : []].forEach((set) => set.forEach((arr, i) => {
          if (!arr) return;
          const tgt = o.series[i].axis === 'right' ? R : L;
          for (const v of arr) if (isFinite(v)) tgt.push(v);
        }));
      }
      if (o.zero) L.push(0);
      if (o.minL !== undefined) L.push(o.minL);
      const lt = L.length ? niceTicks(Math.min(...L), Math.max(...L), 4) : { lo: 0, hi: 1, step: 0.25 };
      const rt = R.length ? niceTicks(Math.min(...R), Math.max(...R), 4) : null;
      const YL = (v) => padT + ph - (v - lt.lo) / (lt.hi - lt.lo) * ph;
      const YR = rt ? (v) => padT + ph - (v - rt.lo) / (rt.hi - rt.lo) * ph : YL;
      // grid
      ctx.strokeStyle = '#1f2a40'; ctx.lineWidth = 1; ctx.fillStyle = '#7b879d'; ctx.font = '10px sans-serif';
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      for (let v = lt.lo; v <= lt.hi + lt.step * 0.01; v += lt.step) {
        const y = Math.round(YL(v)) + 0.5;
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
        ctx.fillText(o.fmt(v), padL - 5, y);
      }
      if (rt) {
        ctx.textAlign = 'left';
        for (let v = rt.lo; v <= rt.hi + rt.step * 0.01; v += rt.step) ctx.fillText(o.rfmt(v), padL + pw + 5, YR(v));
      }
      if (o.zero && lt.lo < 0) {
        ctx.strokeStyle = '#3b4a68'; ctx.beginPath(); ctx.moveTo(padL, YL(0)); ctx.lineTo(padL + pw, YL(0)); ctx.stroke();
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#7b879d';
      for (let y = o.x0; y <= o.x1; y++) {
        if ((y - o.x0) % 2 === 0 || pw > 380) ctx.fillText("'" + String(y).slice(2), X(y), padT + ph + 4);
      }
      if (!this.data) return;
      // series
      const { xs, ys, baseYs, actual } = this.data;
      if (actual) actual.ys.forEach((arr, i) => {
        if (!arr) return;
        const s = o.series[i], Y = s.axis === 'right' ? YR : YL;
        ctx.strokeStyle = s.color; ctx.globalAlpha = 0.3; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.setLineDash([]);
        ctx.beginPath(); let st = false;
        for (let k = 0; k < arr.length; k++) { if (!isFinite(arr[k])) continue; const px = X(actual.xs[k]), py = Y(arr[k]); if (!st) { ctx.moveTo(px, py); st = true; } else ctx.lineTo(px, py); }
        ctx.stroke(); ctx.globalAlpha = 1; ctx.lineCap = 'butt';
      });
      if (baseYs) baseYs.forEach((arr, i) => {
        const s = o.series[i];
        const Y = s.axis === 'right' ? YR : YL;
        ctx.strokeStyle = s.color; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.3; ctx.setLineDash([2, 3]);
        ctx.beginPath();
        let st = false;
        for (let k = 0; k < arr.length; k++) { if (!isFinite(arr[k])) continue; const px = X(xs[k]), py = Y(arr[k]); if (!st) { ctx.moveTo(px, py); st = true; } else ctx.lineTo(px, py); }
        ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      });
      ys.forEach((arr, i) => {
        const s = o.series[i];
        const Y = s.axis === 'right' ? YR : YL;
        ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash ? [5, 4] : []);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < arr.length; k++) {
          if (!isFinite(arr[k])) continue;
          const px = X(xs[k]), py = Y(arr[k]);
          if (!started) { ctx.moveTo(px, py); started = true; } else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
        // end dot
        const k = arr.length - 1;
        if (k >= 0 && isFinite(arr[k])) { ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(X(xs[k]), Y(arr[k]), 2.5, 0, 7); ctx.fill(); }
      });
      // hover
      if (this.hover !== null && xs.length) {
        const t = o.x0 + (this.hover - padL) / pw * (o.x1 - o.x0);
        let k = Math.round((t - xs[0]) * 12);
        k = Math.max(0, Math.min(xs.length - 1, k));
        const px = X(xs[k]);
        ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(px, padT); ctx.lineTo(px, padT + ph); ctx.stroke();
        const lines = [o.label ? o.label(k) : ''];
        ys.forEach((arr, i) => {
          const s = o.series[i];
          const f = s.axis === 'right' ? o.rfmt : o.fmt;
          const bv = baseYs && baseYs[i] ? baseYs[i][k] : undefined;
          let av; if (actual && actual.ys[i]) { const j = Math.round((xs[k] - actual.xs[0]) * 12); av = actual.ys[i][j]; }
          if (isFinite(arr[k])) lines.push({ c: s.color, t: `${s.name}: ${f(arr[k], true)}${isFinite(bv) && Math.abs(bv - arr[k]) > 1e-9 ? `  (baseline ${f(bv, true)})` : ''}${isFinite(av) ? `  (actual ${f(av, true)})` : ''}` });
        });
        ctx.font = '11px sans-serif';
        const bw = Math.max(...lines.map((l) => ctx.measureText(typeof l === 'string' ? l : l.t).width)) + 16;
        const bh = lines.length * 15 + 8;
        let bx = px + 10; if (bx + bw > w) bx = px - bw - 10;
        const by = padT + 4;
        ctx.fillStyle = 'rgba(14,19,32,0.95)'; ctx.strokeStyle = '#33415e';
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 6) : ctx.rect(bx, by, bw, bh); ctx.fill(); ctx.stroke();
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        lines.forEach((l, i) => {
          if (typeof l === 'string') { ctx.fillStyle = '#cfd6e4'; ctx.fillText(l, bx + 8, by + 5); }
          else { ctx.fillStyle = l.c; ctx.fillText(l.t, bx + 8, by + 5 + i * 15); }
        });
      }
    }
  }

  // Tiny sparkline
  function sparkline(cv, arr, color) {
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 64, h = cv.clientHeight || 20;
    if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (arr.length < 2) return;
    const mn = Math.min(...arr), mx = Math.max(...arr), r = mx - mn || 1;
    ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.beginPath();
    arr.forEach((v, i) => { const x = i / (arr.length - 1) * (w - 2) + 1, y = h - 2 - (v - mn) / r * (h - 4); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();
  }

  global.LineChart = LineChart;
  global.sparkline = sparkline;
})(window);
