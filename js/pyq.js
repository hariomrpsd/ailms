// Past CBSE questions: loads the PYQ tab from the server (kept on the phone for offline use),
// with multi-select filters, search, show/hide answers, CSV export and print.
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const KEY = "ailms_pyq";
  const L = "ABCD";
  let rows = [];
  const sel = { part: null, paper: null, unit: null, type: null, marks: null };
  const open = new Set(); // ids whose answer is shown

  if (/from=teacher/.test(location.search)) $("#backBtn").href = "teacher.html";

  function multiSelect(el, label, options, key) {
    const s = sel[key];
    const txt = () => label + ": " + (s.size === options.length ? "All" : s.size === 0 ? "None" : options.filter((o) => s.has(o.v)).map((o) => o.short || o.t).slice(0, 2).join(", ") + (s.size > 2 ? " +" + (s.size - 2) : "")) + " ▾";
    el.innerHTML = "";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "btn sm"; btn.textContent = txt();
    const panel = document.createElement("div");
    panel.className = "ms-panel hidden";
    const all = document.createElement("label");
    all.innerHTML = '<input type="checkbox"> Select all';
    const allBox = all.querySelector("input");
    allBox.checked = s.size === options.length;
    allBox.onchange = () => { s.clear(); if (allBox.checked) options.forEach((o) => s.add(o.v)); panel.querySelectorAll("input[data-v]").forEach((b) => (b.checked = allBox.checked)); btn.textContent = txt(); render(); };
    panel.append(all);
    options.forEach((o) => {
      const l = document.createElement("label");
      l.innerHTML = `<input type="checkbox" data-v="${esc(o.v)}"> ${esc(o.t)}`;
      const b = l.querySelector("input");
      b.checked = s.has(o.v);
      b.onchange = () => { b.checked ? s.add(o.v) : s.delete(o.v); allBox.checked = s.size === options.length; btn.textContent = txt(); render(); };
      panel.append(l);
    });
    btn.onclick = (e) => { e.stopPropagation(); document.querySelectorAll(".ms-panel").forEach((p) => p !== panel && p.classList.add("hidden")); panel.classList.toggle("hidden"); };
    panel.onclick = (e) => e.stopPropagation();
    el.append(btn, panel);
  }
  document.addEventListener("click", () => document.querySelectorAll(".ms-panel").forEach((p) => p.classList.add("hidden")));

  const uniq = (f) => [...new Set(rows.map(f))];
  const partOf = (r) => (/^ES:/.test(r.unit) ? "A" : "B"); // Part A = Employability Skills units ("ES: …")
  function initFilters() {
    const papers = uniq((r) => r.paper).sort((a, b) => b.localeCompare(a));
    const units = uniq((r) => r.unit).sort();
    const types = uniq((r) => r.type).sort();
    const marks = uniq((r) => r.marks).sort((a, b) => a - b);
    const parts = uniq(partOf).sort();
    sel.part = new Set(parts);
    sel.paper = new Set(papers); sel.unit = new Set(units); sel.type = new Set(types); sel.marks = new Set(marks);
    multiSelect($("#fPart"), "Part", parts.map((p) => ({ v: p, t: p === "A" ? "Part A · Employability Skills" : "Part B · AI", short: p === "A" ? "A" : "B" })), "part");
    multiSelect($("#fPaper"), "Paper", papers.map((p) => ({ v: p, t: p, short: p.replace(/^CBSE /, "").replace(/Sample Paper/, "SQP").replace(/Board Exam/, "Board") })), "paper");
    multiSelect($("#fUnit"), "Unit", units.map((u) => ({ v: u, t: u })), "unit");
    multiSelect($("#fType"), "Type", types.map((t) => ({ v: t, t })), "type");
    multiSelect($("#fMarks"), "Marks", marks.map((m) => ({ v: m, t: m + " mark" + (m > 1 ? "s" : "") })), "marks");
  }

  function filtered() {
    const q = $("#fSearch").value.trim().toLowerCase();
    return rows.filter((r) => sel.part.has(partOf(r)) && sel.paper.has(r.paper) && sel.unit.has(r.unit) && sel.type.has(r.type) && sel.marks.has(r.marks) &&
      (!q || (r.q + " " + r.o.join(" ") + " " + r.a).toLowerCase().includes(q)));
  }
  const official = (r) => /marking scheme/i.test(r.src);
  function answerHtml(r) {
    const mcq = r.o.length && /^[A-D]$/i.test(r.a);
    const body = mcq ? `<b>${r.a.toUpperCase()})</b> ${esc(r.o[L.indexOf(r.a.toUpperCase())])}` : esc(r.a).replace(/\n/g, "<br>");
    return `<div class="pyq-ans"><div class="pyq-ans-h">✅ Answer <span class="small muted">· ${official(r) ? "CBSE marking scheme" : "written by the app, not an official key"}</span></div>${body}</div>`;
  }
  function render() {
    const list = filtered();
    const marks = list.reduce((a, r) => a + r.marks, 0);
    $("#count").textContent = list.length + " question" + (list.length === 1 ? "" : "s") + " · " + marks + " mark" + (marks === 1 ? "" : "s");
    const all = $("#showAns").checked;
    $("#list").innerHTML = list.length ? list.map((r) => {
      const shown = all || open.has(r.id);
      const mcq = r.o.length && /^[A-D]$/i.test(r.a);
      return `<article class="card pyq-card${shown ? " shown" : ""}" data-id="${esc(r.id)}">
        <div class="pyq-meta"><span class="pill ${r.kind === "Board exam" ? "hi" : "mid"}">${esc(r.paper.replace(/^CBSE /, ""))}</span>
          <span class="small muted">Q ${esc(r.n)} · ${esc(r.unit)} · ${esc(r.type)} · ${r.marks} mark${r.marks > 1 ? "s" : ""}</span></div>
        <div class="pyq-q">${esc(r.q).replace(/\n/g, "<br>")}</div>
        ${r.o.length ? `<ol class="pyq-opts" type="a">${r.o.map((o, i) => `<li class="${shown && mcq && L[i] === r.a.toUpperCase() ? "ok" : ""}">${esc(o)}</li>`).join("")}</ol>` : ""}
        ${shown ? answerHtml(r) : `<button class="btn sm ghost no-print" type="button" data-show="${esc(r.id)}">👁 Show answer</button>`}
        ${r.pdf ? `<a class="small pyq-src no-print" href="${esc(r.pdf)}" target="_blank" rel="noopener">Source: cbse${/cbseacademic/.test(r.pdf) ? "academic.nic.in" : ".gov.in"} ↗</a>` : ""}
      </article>`;
    }).join("") : '<p class="muted center">No questions match these filters.</p>';
    $("#list").querySelectorAll("[data-show]").forEach((b) => (b.onclick = () => { open.add(b.dataset.show); render(); }));
  }

  function csv() {
    const cell = (v) => { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const head = ["Paper", "Q No", "Unit", "Type", "Marks", "Question", "Option A", "Option B", "Option C", "Option D", "Answer", "Answer source", "Source"];
    const lines = [head].concat(filtered().map((r) => [r.paper, r.n, r.unit, r.type, r.marks, r.q].concat([0, 1, 2, 3].map((i) => r.o[i] || ""), [r.a, r.src, r.pdf])));
    const blob = new Blob(["﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "ai417-past-questions.csv";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function show(data, fromCache) {
    rows = (data || []).map((r) => Object.assign({}, r, { marks: Number(r.marks) || 1, o: r.o || [] }));
    if (!rows.length) { $("#list").innerHTML = '<p class="muted center">No questions yet. ' + (fromCache ? "Connect to the internet to load them." : "") + "</p>"; return; }
    initFilters();
    render();
  }
  $("#fSearch").oninput = render;
  $("#showAns").onchange = render;
  $("#csvBtn").onclick = csv;
  $("#printBtn").onclick = () => window.print();

  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (cached && cached.rows) show(cached.rows, true);
  else $("#list").innerHTML = '<p class="muted center">Loading questions…</p>';
  Api.pyq().then((r) => {
    try { localStorage.setItem(KEY, JSON.stringify({ rows: r.rows, at: Date.now() })); } catch (e) {}
    if (!cached || JSON.stringify(cached.rows) !== JSON.stringify(r.rows)) show(r.rows, false);
  }).catch(() => { if (!cached) $("#list").innerHTML = '<p class="muted center">📶 Connect to the internet once to load the questions.</p>'; });
})();
