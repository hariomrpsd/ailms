// Tiny SVG chart helpers (no libraries, work offline). Used by the student app and teacher dashboard.
//   Charts.line(el, { labels, series: [{ name, values }], max, unit })   – values may be null (gap)
//   Charts.bars(el, { labels, values, max, unit, name })                  – vertical bars
//   Charts.hbars(el, { items: [{ label, value, note }], max, unit })       – horizontal bars (good on phones)
// Colours come from CSS variables --c1 / --c2 / --c3 (set for light and dark theme in style.css).
// Every chart has a legend (2+ series), a hover/tap tooltip and redraws when the screen width changes.
const Charts = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (v, unit) => (v == null ? "–" : (Math.round(v * 10) / 10) + (unit || ""));
  const DASH = ["", "6 4", "2 4"]; // secondary encoding: series 2 dashed, series 3 dotted

  let tip = null;
  function showTip(html, x, y) {
    if (!tip) { tip = document.createElement("div"); tip.className = "ch-tip"; document.body.append(tip); }
    tip.innerHTML = html;
    tip.style.display = "block";
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + "px";
    tip.style.top = Math.max(8, y - h - 12) + "px";
  }
  function hideTip() { if (tip) tip.style.display = "none"; }
  document.addEventListener("scroll", hideTip, { passive: true, capture: true });
  document.addEventListener("pointerdown", (e) => { if (!e.target.closest || !e.target.closest(".ch-hit")) hideTip(); });

  const sv = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  function niceMax(m) { if (m <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(m))); for (const s of [1, 2, 2.5, 5, 10]) if (s * p >= m) return s * p; return 10 * p; }

  // redraw on width change
  const drawn = new Map();
  let rt = null;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => drawn.forEach((fn, el) => (el.isConnected ? fn() : drawn.delete(el))), 150); });
  function mount(el, fn) { drawn.set(el, fn); fn(); }

  function frame(el, h) {
    el.innerHTML = "";
    el.classList.add("chart");
    const W = Math.max(240, el.clientWidth || 320);
    const svg = sv("svg", { width: W, height: h, viewBox: `0 0 ${W} ${h}`, role: "img" });
    return { W, svg };
  }
  function yAxis(svg, x0, x1, top, bottom, max, unit) {
    for (let i = 0; i <= 4; i++) {
      const v = (max / 4) * i, y = bottom - ((bottom - top) * i) / 4;
      svg.append(sv("line", { x1: x0, x2: x1, y1: y, y2: y, class: "ch-grid" }));
      const t = sv("text", { x: x0 - 6, y: y + 4, class: "ch-ax", "text-anchor": "end" }); t.textContent = fmt(v, unit); svg.append(t);
    }
  }
  function xLabels(svg, labels, xAt, bottom, W) {
    const every = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(W / 34))));
    labels.forEach((l, i) => {
      if (i % every && i !== labels.length - 1) return;
      const t = sv("text", { x: xAt(i), y: bottom + 16, class: "ch-ax", "text-anchor": "middle" }); t.textContent = l; svg.append(t);
    });
  }
  function legend(el, names) {
    if (names.length < 2) return;
    const lg = document.createElement("div");
    lg.className = "ch-legend";
    lg.innerHTML = names.map((n, i) => `<span><i class="ch-key k${i + 1}${i ? " d" + i : ""}"></i>${esc(n)}</span>`).join("");
    el.append(lg);
  }

  function line(el, o) {
    mount(el, () => {
      const H = o.height || 200, { W, svg } = frame(el, H);
      const top = 12, bottom = H - 24, x0 = 40, x1 = W - 10, n = o.labels.length;
      const all = o.series.flatMap((s) => s.values).filter((v) => v != null);
      const max = o.max || niceMax(Math.max(1, ...all));
      const xAt = (i) => (n < 2 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * i) / (n - 1));
      const yAt = (v) => bottom - ((bottom - top) * Math.min(v, max)) / max;
      yAxis(svg, x0, x1, top, bottom, max, o.unit);
      xLabels(svg, o.labels, xAt, bottom, W);
      o.series.forEach((s, si) => {
        let d = "";
        s.values.forEach((v, i) => { if (v == null) { d += " "; return; } d += (d && !d.endsWith(" ") ? "L" : "M") + xAt(i).toFixed(1) + "," + yAt(v).toFixed(1); });
        svg.append(sv("path", { d: d.replace(/ M/g, "M").trim(), class: "ch-line s" + (si + 1), "stroke-dasharray": DASH[si] || "" }));
        s.values.forEach((v, i) => { if (v != null && (n <= 20 || si === 0)) svg.append(sv("circle", { cx: xAt(i), cy: yAt(v), r: si === 0 ? 4 : 3, class: "ch-dot s" + (si + 1) })); });
      });
      // hover / tap columns
      const cross = sv("line", { y1: top, y2: bottom, class: "ch-cross", style: "display:none" });
      svg.append(cross);
      const colW = n < 2 ? x1 - x0 : (x1 - x0) / (n - 1);
      o.labels.forEach((l, i) => {
        const r = sv("rect", { x: xAt(i) - colW / 2, y: top, width: colW, height: bottom - top, class: "ch-hit", fill: "transparent" });
        const on = (e) => {
          cross.setAttribute("x1", xAt(i)); cross.setAttribute("x2", xAt(i)); cross.style.display = "";
          const b = r.getBoundingClientRect();
          showTip(`<b>${esc(o.tipLabel ? o.tipLabel(i) : l)}</b>` + o.series.map((s, si) => `<div><i class="ch-key k${si + 1}"></i>${esc(s.name)}: <b>${fmt(s.values[i], o.unit)}</b></div>`).join(""), b.left + b.width / 2, b.top + 10);
        };
        r.addEventListener("pointerenter", on); r.addEventListener("pointerdown", on);
        r.addEventListener("pointerleave", () => { cross.style.display = "none"; hideTip(); });
        svg.append(r);
      });
      svg.setAttribute("aria-label", o.title || o.series.map((s) => s.name).join(", "));
      el.append(svg);
      legend(el, o.series.map((s) => s.name));
    });
  }

  function bars(el, o) {
    mount(el, () => {
      const H = o.height || 190, { W, svg } = frame(el, H);
      const top = 12, bottom = H - 24, x0 = 40, x1 = W - 6, n = o.values.length;
      const max = o.max || niceMax(Math.max(1, ...o.values.map((v) => v || 0)));
      const slot = (x1 - x0) / Math.max(1, n), bw = Math.max(3, Math.min(28, slot - 2));
      const xAt = (i) => x0 + slot * i + slot / 2;
      yAxis(svg, x0, x1, top, bottom, max, o.unit);
      xLabels(svg, o.labels, xAt, bottom, W);
      o.values.forEach((v, i) => {
        const h = ((bottom - top) * Math.min(v || 0, max)) / max, x = xAt(i) - bw / 2, y = bottom - h, r = Math.min(4, bw / 2, h);
        if (h > 0) svg.append(sv("path", { class: "ch-bar s" + (o.color || 1), d: `M${x},${bottom}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${bottom}Z` }));
        const hit = sv("rect", { x: xAt(i) - slot / 2, y: top, width: slot, height: bottom - top, class: "ch-hit", fill: "transparent" });
        const on = () => { const b = hit.getBoundingClientRect(); showTip(`<b>${esc(o.tipLabel ? o.tipLabel(i) : o.labels[i])}</b><div>${esc(o.name || "")}${o.name ? ": " : ""}<b>${fmt(v, o.unit)}</b></div>`, b.left + b.width / 2, b.top + (b.height - h) ); };
        hit.addEventListener("pointerenter", on); hit.addEventListener("pointerdown", on); hit.addEventListener("pointerleave", hideTip);
        svg.append(hit);
      });
      svg.setAttribute("aria-label", o.title || o.name || "bar chart");
      el.append(svg);
    });
  }

  function hbars(el, o) {
    el.innerHTML = "";
    el.classList.add("chart");
    drawn.delete(el);
    const max = o.max || niceMax(Math.max(1, ...o.items.map((i) => i.value || 0)));
    el.innerHTML = `<div class="ch-h">` + o.items.map((it) =>
      `<div class="ch-hrow" title="${esc(it.label)}: ${esc(fmt(it.value, o.unit))}${it.note ? " · " + esc(it.note) : ""}">
        <div class="ch-hl">${esc(it.label)}</div>
        <div class="ch-ht"><i class="ch-hb s${it.color || o.color || 1}" style="width:${Math.max(0, Math.min(100, ((it.value || 0) / max) * 100))}%"></i></div>
        <div class="ch-hv">${esc(fmt(it.value, o.unit))}${it.note ? `<small>${esc(it.note)}</small>` : ""}</div>
      </div>`).join("") + `</div>`;
  }

  return { line, bars, hbars };
})();
