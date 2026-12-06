/* Sim-town map: every industry is a building, edges are money flowing between them,
 * and the two towns trade across the border. */
(function (global) {
  // grid layout (u: 0 = outer edge, 1 = border side; v: top → bottom)
  const GRID = [
    ['agri', 'health', 'H', 're', 'edu'],
    ['util', 'prof', 'gov', 'fin', 'hosp'],
    ['oil', 'manu', 'media', 'tech', 'retail'],
    ['port', 'mining', 'constr', 'auto', 'trans'],
  ];
  const COLS = [0.08, 0.29, 0.5, 0.71, 0.92];
  const ROWS = [0.13, 0.38, 0.63, 0.88];
  const ZONE_COL = { ind: '#5a4630', com: '#27466e', civ: '#4b3a6e', res: '#2f5a3a', port: '#1f4f63' };
  const TOWN_COL = { US: [79, 140, 255], CA: [255, 90, 95] };

  function rand(seed) { let a = seed; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

  class TownMap {
    constructor(canvas) {
      this.cv = canvas; this.ctx = canvas.getContext('2d');
      this.data = null; this.phase = 0; this.last = performance.now();
      this.hover = null; this.selected = null; this.mouse = null; this.running = false;
      canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top }; this.hover = this.hit(this.mouse); canvas.style.cursor = this.hover ? 'pointer' : 'default'; });
      canvas.addEventListener('mouseleave', () => { this.hover = null; this.mouse = null; });
      canvas.addEventListener('click', () => { this.selected = this.hover && this.hover !== this.selected ? this.hover : null; });
      this.resize();
      const loop = (now) => { const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now; this.phase += dt * (this.running ? 0.3 : 0.07); this.draw(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }

    resize() {
      const dpr = window.devicePixelRatio || 1, r = this.cv.getBoundingClientRect();
      this.w = r.width; this.h = r.height;
      this.cv.width = Math.round(r.width * dpr); this.cv.height = Math.round(r.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.layout();
    }

    layout() {
      const { w, h } = this;
      const riverL = w * 0.575, riverR = w * 0.615, pad = 8;
      this.river = { l: riverL, r: riverR };
      this.rect = {
        US: { x: pad, y: pad, w: riverL - pad * 2, h: h - pad * 2, side: 1 },
        CA: { x: riverR + pad, y: pad, w: w - riverR - pad * 2, h: h - pad * 2, side: -1 },
      };
      this.pos = {};
      for (const t of ['US', 'CA']) {
        const R = this.rect[t];
        R.compact = R.w < 640;
        const hud = R.compact ? 72 : 50;
        const gy = R.y + hud, gh = R.h - hud;
        R.gy = gy; R.gh = gh;
        const U = (u) => R.x + (t === 'US' ? u : 1 - u) * R.w;
        const V = (v) => gy + v * gh;
        R.U = U; R.V = V;
        // scenario-added buildings get their own row through the middle of town
        const extra = (this.extra && this.extra[t]) || [];
        const grid = extra.length ? [GRID[0], GRID[1], extra.slice(0, 5), GRID[2], GRID[3]] : GRID;
        const rows = extra.length ? [0.1, 0.305, 0.5, 0.695, 0.9] : ROWS;
        R.roadV = rows.slice(0, -1).map((v, i) => (v + rows[i + 1]) / 2 + 0.005);
        grid.forEach((row, ri) => row.forEach((k, ci) => {
          const cols = row.length === 5 ? COLS : row.map((_, j) => 0.08 + (0.84 * (j + 0.5)) / row.length);
          this.pos[t + ':' + k] = { x: U(cols[ci]), y: V(rows[ri]) };
        }));
        // house spots in the residential block around Households
        const rnd = rand(t === 'US' ? 7 : 11);
        const spots = [];
        const hx = this.pos[t + ':H'];
        const bw = R.w * 0.19, bh = gh * 0.23;
        for (let i = 0; i < 400 && spots.length < 90; i++) {
          const x = hx.x + (rnd() - 0.5) * bw * 2.0, y = hx.y + (rnd() - 0.5) * bh * 1.7;
          if (Math.hypot(x - hx.x, y - hx.y) < 36) continue;
          if (y < gy + 6 || y > V(R.roadV[0] - 0.015)) continue;
          if (Math.abs(x - hx.x) < 30 && y > hx.y) continue; // keep the label area clear
          if (spots.some((s) => Math.hypot(s.x - x, s.y - y) < 13)) continue;
          spots.push({ x, y });
        }
        spots.sort((a, b) => Math.hypot(a.x - hx.x, a.y - hx.y) - Math.hypot(b.x - hx.x, b.y - hx.y));
        R.spots = spots;
      }
    }

    update(d) {
      this.data = d;
      const extra = {};
      for (const t of ['US', 'CA']) extra[t] = Object.keys(d.towns[t].nodes).filter((k) => !GRID.some((row) => row.includes(k)));
      const sig = JSON.stringify(extra);
      if (sig !== this.extraSig) {
        this.extraSig = sig; this.extra = extra;
        for (const id of Object.keys(this.pos)) delete this.pos[id];
        this.layout();
      }
    }

    size(id) {
      const d = this.data; if (!d) return 20;
      const [t, k] = id.split(':');
      const n = d.towns[t].nodes[k];
      if (k === 'port') return 19;
      if (k === 'H') return 15 + 15 * Math.sqrt(d.towns[t].pop / 332000);
      return 11 + 21 * Math.sqrt(n.gdpUsd / d.maxGdpUsd);
    }

    hit(m) {
      if (!this.data) return null;
      let best = null, bd = 1e9;
      for (const id in this.pos) {
        const p = this.pos[id], dd = Math.hypot(p.x - m.x, p.y - m.y);
        if (dd < this.size(id) + 8 && dd < bd) { bd = dd; best = id; }
      }
      return best;
    }

    curve(a, b, bend) {
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
      return { a, b, c: { x: mx - dy / L * bend, y: my + dx / L * bend } };
    }
    pt(q, t) { const u = 1 - t; return { x: u * u * q.a.x + 2 * u * t * q.c.x + t * t * q.b.x, y: u * u * q.a.y + 2 * u * t * q.c.y + t * t * q.b.y }; }

    edgeList() {
      const d = this.data;
      const focus = this.selected || this.hover;
      const list = [];
      for (const t of ['US', 'CA']) {
        const fx = d.towns[t].fx;
        const es = d.graph[t].map((e) => ({ ...e, t, a: t + ':' + e.from, b: t + ':' + e.to, usd: e.val * fx, cross: false }))
          .sort((x, y) => y.usd - x.usd);
        es.forEach((e, i) => { e.rank = i; });
        list.push(...es);
      }
      const cr = d.graph.cross.map((e) => ({ ...e, a: e.fromTown + ':' + e.from, b: e.toTown + ':' + e.to, usd: e.val, cross: true }))
        .sort((x, y) => y.usd - x.usd);
      cr.forEach((e, i) => { e.rank = i; });
      list.push(...cr);
      for (const e of list) {
        if (focus) { e.show = e.a === focus || e.b === focus; e.label = e.show; }
        else if (e.cross) { e.show = e.rank < 12; e.label = e.rank < 5; }
        else { e.show = e.rank < 26; e.label = e.rank < 9; }
      }
      return { list, focus };
    }

    draw() {
      const { ctx, w, h } = this;
      ctx.clearRect(0, 0, w, h);
      this.drawGround();
      const d = this.data;
      if (!d) return;
      const { list, focus } = this.edgeList();
      const shown = list.filter((e) => e.show);
      const maxUsd = Math.max(1, ...list.filter((e) => !e.cross).map((e) => e.usd));
      // houses (population)
      for (const t of ['US', 'CA']) {
        const R = this.rect[t], n = Math.min(R.spots.length, Math.round(d.towns[t].pop / 8000));
        ctx.font = '12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.globalAlpha = focus ? 0.35 : 0.9;
        for (let i = 0; i < n; i++) ctx.fillText(i % 7 === 3 ? '🏢' : '🏠', R.spots[i].x, R.spots[i].y);
        ctx.globalAlpha = 1;
      }
      // edges
      for (const e of shown) this.drawEdge(e, maxUsd, !!focus);
      // buildings
      for (const id in this.pos) this.drawNode(id, focus);
      // edge labels on top
      this.placed = [];
      for (const e of shown.filter((x) => x.label).sort((a, b) => b.usd - a.usd)) this.drawEdgeLabel(e);
      this.drawHud();
      if (this.hover && this.mouse) this.drawTooltip(this.hover, list);
      else if (this.selected) this.drawTooltip(this.selected, list);
    }

    drawGround() {
      const { ctx, w, h } = this;
      // river / border
      const rv = this.river;
      const g = ctx.createLinearGradient(rv.l, 0, rv.r, 0);
      g.addColorStop(0, '#0d2a44'); g.addColorStop(0.5, '#1b4f7a'); g.addColorStop(1, '#0d2a44');
      ctx.fillStyle = g; ctx.fillRect(rv.l, 0, rv.r - rv.l, h);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo((rv.l + rv.r) / 2, 0); ctx.lineTo((rv.l + rv.r) / 2, h); ctx.stroke(); ctx.setLineDash([]);
      for (const t of ['US', 'CA']) {
        const R = this.rect[t];
        ctx.fillStyle = '#122318';
        ctx.beginPath(); ctx.roundRect(R.x, R.y, R.w, R.h, 14); ctx.fill();
        // roads
        ctx.strokeStyle = '#1e2c33'; ctx.lineWidth = 7; ctx.lineCap = 'butt';
        for (const v of R.roadV) { ctx.beginPath(); ctx.moveTo(R.x + 6, R.V(v)); ctx.lineTo(R.x + R.w - 6, R.V(v)); ctx.stroke(); }
        for (const u of [0.185, 0.395, 0.605, 0.815]) { ctx.beginPath(); ctx.moveTo(R.U(u), R.gy - 4); ctx.lineTo(R.U(u), R.y + R.h - 6); ctx.stroke(); }
        ctx.strokeStyle = 'rgba(245,192,74,0.18)'; ctx.lineWidth = 1; ctx.setLineDash([5, 7]);
        for (const v of R.roadV) { ctx.beginPath(); ctx.moveTo(R.x + 6, R.V(v)); ctx.lineTo(R.x + R.w - 6, R.V(v)); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      // bridges (border crossings)
      for (const v of this.rect.US.roadV.slice(-2)) {
        const y = this.rect.US.V(v);
        ctx.fillStyle = '#2a3640'; ctx.fillRect(this.rect.US.x + this.rect.US.w - 6, y - 6, this.rect.CA.x - this.rect.US.x - this.rect.US.w + 12, 12);
        ctx.strokeStyle = '#4a5866'; ctx.lineWidth = 1; ctx.strokeRect(this.river.l, y - 6, this.river.r - this.river.l, 12);
      }
      ctx.font = '700 10px sans-serif'; ctx.fillStyle = 'rgba(200,220,255,0.7)'; ctx.textAlign = 'center';
      ctx.save(); ctx.translate((rv.l + rv.r) / 2 + 9, h / 2 - 120); ctx.rotate(-Math.PI / 2); ctx.fillText('INTERNATIONAL BORDER · 🛃', 0, 0); ctx.restore();
    }

    drawEdge(e, maxUsd, focusMode) {
      const ctx = this.ctx;
      const A = this.pos[e.a], B = this.pos[e.b];
      if (!A || !B) return;
      const q = e.cross ? this.curve(A, B, (e.exporter === 'US' ? 1 : -1) * 38 + (e.rank % 4) * 9) : this.curve(A, B, 26);
      const f = Math.sqrt(Math.min(1, e.usd / maxUsd));
      const lw = e.cross ? 1.2 + 5 * Math.sqrt(Math.min(1, e.usd / (maxUsd * 0.15))) : 0.8 + 7 * f;
      const col = e.cross ? (e.exporter === 'US' ? [156, 192, 255] : [255, 163, 166]) : TOWN_COL[e.t];
      const ra = this.size(e.a) + 4, rb = this.size(e.b) + 6;
      const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
      const t0 = Math.min(0.4, ra / L), t1 = Math.max(0.6, 1 - rb / L);
      ctx.strokeStyle = `rgba(${col},${focusMode ? 0.35 : 0.16})`; ctx.lineWidth = lw; ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i <= 20; i++) { const p = this.pt(q, t0 + (t1 - t0) * i / 20); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
      ctx.stroke();
      const n = Math.max(2, Math.round(2 + 10 * f + (e.cross ? 3 : 0)));
      ctx.fillStyle = `rgba(${col},0.95)`;
      for (let i = 0; i < n; i++) {
        const p = this.pt(q, t0 + (t1 - t0) * ((i / n + this.phase * (0.5 + 0.5 * f)) % 1));
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.3 + 2 * f + (e.cross ? 0.6 : 0), 0, 7); ctx.fill();
      }
      const pA = this.pt(q, t1 - 0.02), pB = this.pt(q, t1), ang = Math.atan2(pB.y - pA.y, pB.x - pA.x), s = 5 + lw * 0.4;
      ctx.beginPath(); ctx.moveTo(pB.x + Math.cos(ang) * s * 0.5, pB.y + Math.sin(ang) * s * 0.5);
      ctx.lineTo(pB.x + Math.cos(ang + 2.6) * s, pB.y + Math.sin(ang + 2.6) * s); ctx.lineTo(pB.x + Math.cos(ang - 2.6) * s, pB.y + Math.sin(ang - 2.6) * s);
      ctx.closePath(); ctx.fill();
      e.q = q;
    }

    drawEdgeLabel(e) {
      if (!e.q) return;
      const ctx = this.ctx, d = this.data;
      const m = this.pt(e.q, e.cross ? 0.5 : 0.5);
      const cur = e.cross ? 'US' : e.t;
      const val = e.cross ? d.fmtUsd(e.usd) : d.fmt(e.val, cur);
      const kind = e.kinds[0];
      ctx.font = '700 10px sans-serif';
      const w1 = ctx.measureText(val + '/mo').width; ctx.font = '9px sans-serif';
      const w2 = ctx.measureText(kind).width;
      const bw = Math.max(w1, w2) + 8;
      const box = { x: m.x - bw / 2, y: m.y - 12, w: bw, h: 24 };
      if (this.placed.some((b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y)) return;
      this.placed.push(box);
      ctx.fillStyle = 'rgba(8,12,20,0.85)'; ctx.beginPath(); ctx.roundRect(m.x - bw / 2, m.y - 12, bw, 24, 4); ctx.fill();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 10px sans-serif'; ctx.fillStyle = e.cross ? '#ffe7a8' : '#e6ebf5'; ctx.fillText(val + '/mo', m.x, m.y - 5);
      ctx.font = '9px sans-serif'; ctx.fillStyle = '#9aa6bb'; ctx.fillText(kind, m.x, m.y + 6);
    }

    drawNode(id, focus) {
      const ctx = this.ctx, d = this.data, p = this.pos[id];
      const [t, k] = id.split(':');
      const n = d.towns[t].nodes[k];
      const s = this.size(id);
      const dim = focus && focus !== id && !this.linked(id, focus);
      ctx.globalAlpha = dim ? 0.35 : 1;
      // shadow + base tile
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.roundRect(p.x - s + 3, p.y - s + 4, s * 2, s * 2, 7); ctx.fill();
      ctx.fillStyle = ZONE_COL[n.zone] || '#333';
      ctx.strokeStyle = id === focus ? '#f5c04a' : `rgba(${TOWN_COL[t]},0.9)`; ctx.lineWidth = id === focus ? 3 : 1.5;
      ctx.beginPath(); ctx.roundRect(p.x - s, p.y - s, s * 2, s * 2, 7); ctx.fill(); ctx.stroke();
      ctx.font = `${Math.round(s * 1.15)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(n.icon, p.x, p.y + 1);
      // growth badge
      if (n.yoy !== null && n.yoy !== undefined && k !== 'H' && k !== 'port') {
        const up = n.yoy >= 0;
        ctx.font = '700 9px sans-serif';
        const txt = (up ? '▲' : '▼') + Math.abs(n.yoy).toFixed(1) + '%';
        const tw = ctx.measureText(txt).width + 6;
        ctx.fillStyle = up ? 'rgba(20,90,50,0.95)' : 'rgba(120,30,30,0.95)';
        ctx.beginPath(); ctx.roundRect(p.x + s - tw + 6, p.y - s - 7, tw, 13, 4); ctx.fill();
        ctx.fillStyle = up ? '#7dffb4' : '#ffb0b0'; ctx.fillText(txt, p.x + s - tw / 2 + 6, p.y - s);
      }
      if (n.isNew) {
        ctx.font = '800 8.5px sans-serif'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f5c04a'; ctx.beginPath(); ctx.roundRect(p.x - s - 6, p.y - s - 7, 26, 12, 4); ctx.fill();
        ctx.fillStyle = '#1a1400'; ctx.fillText('NEW', p.x - s + 7, p.y - s - 1);
        ctx.strokeStyle = 'rgba(245,192,74,0.9)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect(p.x - s - 4, p.y - s - 4, s * 2 + 8, s * 2 + 8, 9); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.font = '700 10.5px sans-serif'; ctx.fillStyle = '#e6ebf5'; ctx.textBaseline = 'top';
      ctx.fillText(n.label, p.x, p.y + s + 4);
      ctx.font = '9.5px sans-serif'; ctx.fillStyle = '#9aa6bb';
      ctx.fillText(this.rect[t].w / 5 < 125 ? n.subShort || n.sub : n.sub, p.x, p.y + s + 16);
      ctx.globalAlpha = 1;
    }

    linked(id, focus) {
      const d = this.data;
      const [ft, fk] = focus.split(':');
      const [t, k] = id.split(':');
      if (t === ft && d.graph[t].some((e) => (e.from === fk && e.to === k) || (e.to === fk && e.from === k))) return true;
      return d.graph.cross.some((e) => (e.fromTown + ':' + e.from === focus && e.toTown + ':' + e.to === id) || (e.toTown + ':' + e.to === focus && e.fromTown + ':' + e.from === id));
    }

    drawHud() {
      const ctx = this.ctx, d = this.data;
      for (const t of ['US', 'CA']) {
        const R = this.rect[t], H = d.towns[t].hud;
        const hh = R.compact ? 62 : 40;
        ctx.fillStyle = 'rgba(8,12,20,0.75)';
        ctx.beginPath(); ctx.roundRect(R.x + 6, R.y + 6, R.w - 12, hh, 9); ctx.fill();
        ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
        ctx.font = '800 14px sans-serif'; ctx.fillStyle = t === 'US' ? '#9cc0ff' : '#ffa3a6';
        ctx.fillText(H.title, R.x + 16, R.y + 19);
        if (R.compact) {
          ctx.textAlign = 'right'; ctx.font = '800 13px sans-serif'; ctx.fillStyle = '#fff';
          ctx.fillText(H.gdp, R.x + R.w - 16, R.y + 19);
          ctx.textAlign = 'left'; ctx.font = '11px sans-serif'; ctx.fillStyle = '#c9d2e3';
          ctx.fillText(H.line1a, R.x + 16, R.y + 37);
          ctx.fillText(H.line1b, R.x + 16, R.y + 53);
          ctx.textAlign = 'right'; ctx.fillStyle = H.gColor;
          ctx.fillText(H.line2, R.x + R.w - 16, R.y + 37);
        } else {
          ctx.font = '11px sans-serif'; ctx.fillStyle = '#c9d2e3';
          ctx.fillText(H.line1, R.x + 16, R.y + 35);
          ctx.textAlign = 'right'; ctx.font = '800 15px sans-serif'; ctx.fillStyle = '#fff';
          ctx.fillText(H.gdp, R.x + R.w - 16, R.y + 19);
          ctx.font = '11px sans-serif'; ctx.fillStyle = H.gColor;
          ctx.fillText(H.line2, R.x + R.w - 16, R.y + 35);
        }
      }
      // legend
      ctx.textAlign = 'center'; ctx.font = '10px sans-serif'; ctx.fillStyle = '#8b97ad';
      const cx = (this.river.l + this.river.r) / 2;
      ctx.fillText('Arrows = money', cx, this.h - 26); ctx.fillText('(goods go the other way)', cx, this.h - 14);
    }

    drawTooltip(id, list) {
      const ctx = this.ctx, d = this.data, p = this.pos[id];
      const [t, k] = id.split(':');
      const n = d.towns[t].nodes[k];
      const ins = list.filter((e) => e.b === id).sort((a, b) => b.usd - a.usd).slice(0, 4);
      const outs = list.filter((e) => e.a === id).sort((a, b) => b.usd - a.usd).slice(0, 4);
      const name = (nid) => { const [tt, kk] = nid.split(':'); return (tt !== t ? (tt === 'US' ? '🇺🇸 ' : '🇨🇦 ') : '') + d.towns[tt].nodes[kk].label; };
      const val = (e) => (e.cross ? d.fmtUsd(e.usd) : d.fmt(e.val, e.t));
      const lines = [
        { f: '800 12.5px sans-serif', c: '#fff', s: `${n.icon} ${n.label} · ${d.towns[t].name}` },
        ...n.details.map((s) => ({ f: '11px sans-serif', c: '#c9d2e3', s })),
        { f: '700 11px sans-serif', c: '#7dffb4', s: 'Money in (per month)' },
        ...ins.map((e) => ({ f: '11px sans-serif', c: '#c9d2e3', s: `  ${val(e)} ← ${name(e.a)} · ${e.kinds[0]}` })),
        { f: '700 11px sans-serif', c: '#ffb0b0', s: 'Money out (per month)' },
        ...outs.map((e) => ({ f: '11px sans-serif', c: '#c9d2e3', s: `  ${val(e)} → ${name(e.b)} · ${e.kinds[0]}` })),
      ];
      let bw = 0;
      for (const l of lines) { ctx.font = l.f; bw = Math.max(bw, ctx.measureText(l.s).width); }
      bw += 20; const bh = lines.length * 16 + 12;
      let x = p.x + this.size(id) + 14, y = p.y - bh / 2;
      if (x + bw > this.w - 4) x = p.x - this.size(id) - 14 - bw;
      y = Math.max(4, Math.min(this.h - bh - 4, y));
      ctx.fillStyle = 'rgba(10,14,24,0.96)'; ctx.strokeStyle = '#3a4a6b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(x, y, bw, bh, 8); ctx.fill(); ctx.stroke();
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => { ctx.font = l.f; ctx.fillStyle = l.c; ctx.fillText(l.s, x + 10, y + 8 + i * 16); });
    }
  }
  global.TownMap = TownMap;
})(window);
