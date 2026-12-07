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
    if (mode === "quiz") return renderQuiz();
    if (mode === "mock") return renderMock();
    renderBrowse();
  }
  function renderBrowse() {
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
  // ---------- modes: Browse / Practice quiz / Mock paper ----------
  let mode = "browse";
  const isTF = (r) => r.type === "True/False" && /^(true|false)\b/i.test(r.a);
  const isAuto = (r) => (r.o.length >= 2 && /^[A-D]$/i.test(r.a)) || isTF(r);
  const optsOf = (r) => (isTF(r) && r.o.length < 2 ? ["True", "False"] : r.o);
  const keyOf = (r) => (isTF(r) && r.o.length < 2 ? (/^true/i.test(r.a) ? 0 : 1) : L.indexOf(r.a.toUpperCase()));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const byId = (id) => rows.find((r) => r.id === id);
  const qText = (r) => esc(r.q).replace(/\n/g, "<br>");
  const keyText = (r) => (isAuto(r) && !isTF(r) ? r.a.toUpperCase() + ") " + (r.o[L.indexOf(r.a.toUpperCase())] || "") : r.a);
  const fmtT = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");

  function setMode(m) {
    mode = m;
    document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
    $("#browseBox").classList.toggle("hidden", m !== "browse");
    $("#quizBox").classList.toggle("hidden", m !== "quiz");
    $("#mockBox").classList.toggle("hidden", m !== "mock");
    document.body.classList.toggle("pyq-mock", m === "mock");
    $(".pyq-tools").classList.toggle("hidden", m === "quiz" && !!quiz);
    try { history.replaceState(null, "", location.pathname + location.search + (m === "browse" ? "" : "#" + m)); } catch (e) {}
    if (rows.length) render();
  }
  document.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));

  // ----- Practice quiz -----
  const QKEY = "ailms_pyq_quiz";
  let quiz = null, qTimer = null, qCfg = { n: 10, written: false };
  const results = () => { try { return JSON.parse(localStorage.getItem(QKEY)) || []; } catch (e) { return []; } };

  function startQuiz(ids) {
    quiz = { ids, i: 0, picks: {}, t0: Date.now() };
    $(".pyq-tools").classList.add("hidden");
    clearInterval(qTimer);
    qTimer = setInterval(() => { const t = $("#qzTime"); if (t && quiz && !quiz.end) t.textContent = fmtT(Math.round((Date.now() - quiz.t0) / 1000)); }, 1000);
    renderQuiz();
    window.scrollTo(0, 0);
  }
  function endQuiz() {
    quiz.end = Date.now();
    clearInterval(qTimer);
    const ok = quiz.ids.filter((id) => quiz.picks[id] && quiz.picks[id].ok).length;
    const list = results();
    list.unshift({ at: Date.now(), ok, n: quiz.ids.length, sec: Math.round((quiz.end - quiz.t0) / 1000) });
    try { localStorage.setItem(QKEY, JSON.stringify(list.slice(0, 10))); } catch (e) {}
    renderQuiz();
    window.scrollTo(0, 0);
  }
  function quitQuiz() {
    clearInterval(qTimer);
    quiz = null;
    $(".pyq-tools").classList.remove("hidden");
    renderQuiz();
  }

  function renderQuiz() {
    const box = $("#quizBox");
    if (!quiz) {
      const pool = filtered(), auto = pool.filter(isAuto);
      const use = qCfg.written ? pool : auto;
      const R = results();
      box.innerHTML = `<div class="card qz-setup">
          <h2 class="qz-h">📝 Practice quiz</h2>
          <p class="small muted">Questions are picked at random from the filters above. Use them to practise one unit, one paper or one part.</p>
          <p><b>${pool.length}</b> question${pool.length === 1 ? "" : "s"} match · <b>${auto.length}</b> can be marked automatically (MCQ, assertion-reason, true/false).</p>
          <div class="qz-row"><span class="qz-lbl">How many</span>${[5, 10, 20, 30].map((n) => `<button class="chip${qCfg.n === n ? " active" : ""}" type="button" data-n="${n}">${n}</button>`).join("")}</div>
          <label class="pyq-toggle qz-row"><input type="checkbox" id="qzWritten"${qCfg.written ? " checked" : ""}> Also include written questions (you check your own answer)</label>
          <button class="btn primary qz-start" type="button" id="qzStart"${use.length ? "" : " disabled"}>▶ Start ${Math.min(qCfg.n, use.length)} questions</button>
          ${use.length ? "" : '<p class="small form-err">No questions for these filters. Change the filters above.</p>'}
        </div>
        ${R.length ? `<div class="card qz-setup"><h3 class="qz-h">Recent results</h3>${R.map((x) => `<div class="qz-hist"><span>${new Date(x.at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · ${new Date(x.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span><span class="small muted">${fmtT(x.sec)}</span><b>${x.ok}/${x.n} · ${Math.round((x.ok / x.n) * 100)}%</b></div>`).join("")}
          <p class="small muted">Saved on this phone only. Practice quizzes do not change your daily scores or rank.</p></div>` : '<p class="small muted center">Practice quizzes are saved on this phone only and do not change your daily scores or rank.</p>'}`;
      box.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { qCfg.n = +b.dataset.n; renderQuiz(); }));
      $("#qzWritten").onchange = (e) => { qCfg.written = e.target.checked; renderQuiz(); };
      $("#qzStart").onclick = () => startQuiz(shuffle(use).slice(0, qCfg.n).map((r) => r.id));
      return;
    }
    if (quiz.end) {
      const ok = quiz.ids.filter((id) => quiz.picks[id] && quiz.picks[id].ok).length, n = quiz.ids.length, p = Math.round((ok / n) * 100);
      const wrong = quiz.ids.filter((id) => !(quiz.picks[id] && quiz.picks[id].ok)).map(byId).filter(Boolean);
      box.innerHTML = `<div class="card qz-done">
          <div class="qz-big">${p >= 80 ? "🏆" : p >= 50 ? "👍" : "💪"}</div>
          <h2 class="qz-h">${ok} / ${n} correct · ${p}%</h2>
          <p class="small muted">Time ${fmtT(Math.round((quiz.end - quiz.t0) / 1000))}. ${p >= 80 ? "Excellent!" : p >= 50 ? "Good, now fix the ones you missed." : "Keep going: try the missed ones again."}</p>
          <div class="qz-actions">${wrong.length ? '<button class="btn primary" type="button" id="qzRetry">🔁 Practise the ' + wrong.length + " missed again</button>" : ""}
            <button class="btn" type="button" id="qzNew">New quiz</button></div>
        </div>
        ${wrong.length ? `<h3 class="sd-h3">Review the missed questions</h3><div class="pyq-list">${wrong.map((r) => `<article class="card pyq-card"><div class="pyq-meta"><span class="small muted">${esc(r.paper.replace(/^CBSE /, ""))} · ${esc(r.unit)}</span></div>
          <div class="pyq-q">${qText(r)}</div>${answerHtml(r)}</article>`).join("")}</div>` : ""}`;
      if (wrong.length) $("#qzRetry").onclick = () => startQuiz(shuffle(wrong.map((r) => r.id)));
      $("#qzNew").onclick = quitQuiz;
      return;
    }
    const r = byId(quiz.ids[quiz.i]), pk = quiz.picks[r.id], last = quiz.i === quiz.ids.length - 1;
    const score = Object.values(quiz.picks).filter((x) => x.ok).length;
    const opts = optsOf(r), k = keyOf(r);
    let body;
    if (isAuto(r)) {
      body = `<div class="qz-opts">${opts.map((o, i) => {
        const c = pk ? (i === k ? " ok" : i === pk.choice ? " bad" : "") : "";
        return `<button class="qz-opt${c}" type="button" data-i="${i}"${pk ? " disabled" : ""}><span class="qz-l">${isTF(r) && r.o.length < 2 ? (i ? "F" : "T") : L[i]}</span><span>${esc(o)}</span></button>`;
      }).join("")}</div>`;
    } else {
      body = `<textarea class="qz-write" id="qzWrite" rows="3" placeholder="Write or think through your answer, then check it">${esc((pk && pk.text) || quiz.draft || "")}</textarea>
        ${pk && pk.shown ? "" : '<button class="btn" type="button" id="qzShow">👁 Check answer</button>'}`;
    }
    const after = pk && (pk.choice != null || pk.self != null)
      ? `${pk.ok ? '<p class="qz-fb good">✅ Correct</p>' : '<p class="qz-fb bad">❌ Not quite</p>'}${answerHtml(r)}<button class="btn primary qz-next" type="button" id="qzNext">${last ? "See result" : "Next →"}</button>`
      : pk && pk.shown ? `${answerHtml(r)}<p class="small muted">Was your answer right? Be honest: it is just for you.</p>
        <div class="qz-actions"><button class="btn" type="button" data-self="1">✅ I got it</button><button class="btn" type="button" data-self="0">❌ Not yet</button></div>` : "";
    box.innerHTML = `<div class="qz-top"><span><b>Q ${quiz.i + 1}</b> of ${quiz.ids.length}</span><span class="small muted">⏱ <span id="qzTime">${fmtT(Math.round((Date.now() - quiz.t0) / 1000))}</span></span><span class="small">✅ ${score}</span>
        <button class="btn sm ghost" type="button" id="qzQuit">✕ Stop</button></div>
      <div class="qz-prog"><i style="width:${(quiz.i / quiz.ids.length) * 100}%"></i></div>
      <article class="card pyq-card qz-card"><div class="pyq-meta"><span class="pill ${r.kind === "Board exam" ? "hi" : "mid"}">${esc(r.paper.replace(/^CBSE /, ""))}</span>
        <span class="small muted">${esc(r.unit)} · ${esc(r.type)} · ${r.marks} mark${r.marks > 1 ? "s" : ""}</span></div>
        <div class="pyq-q">${qText(r)}</div>${body}${after}</article>`;
    box.querySelectorAll(".qz-opt").forEach((b) => (b.onclick = () => { const i = +b.dataset.i; quiz.picks[r.id] = { choice: i, ok: i === k }; renderQuiz(); }));
    const w = $("#qzWrite");
    if (w) w.oninput = () => (quiz.draft = w.value);
    if ($("#qzShow")) $("#qzShow").onclick = () => { quiz.picks[r.id] = { shown: true, text: w.value }; quiz.draft = ""; renderQuiz(); };
    box.querySelectorAll("[data-self]").forEach((b) => (b.onclick = () => { Object.assign(quiz.picks[r.id], { self: +b.dataset.self, ok: b.dataset.self === "1" }); renderQuiz(); }));
    if ($("#qzNext")) { $("#qzNext").onclick = () => { if (last) endQuiz(); else { quiz.i++; renderQuiz(); } }; $("#qzNext").focus({ preventScroll: true }); }
    $("#qzQuit").onclick = () => { if (confirm("Stop this quiz? Your answers so far will be lost.")) quitQuiz(); };
  }

  // ----- Mock paper -----
  // Groups are Part (A/B) × marks. Defaults follow the CBSE 50-mark theory paper (Part A 10, Part B 40).
  const GROUPS = [["A", 1, 6], ["A", 2, 2], ["B", 1, 12], ["B", 2, 6], ["B", 4, 4]];
  const SEC_NAME = { 1: "Objective type questions (1 mark each)", 2: "Short answer questions (2 marks each)", 4: "Long answer / case-based questions (4 marks each)" };
  const mk = { title: "Mock Test · Class X · Artificial Intelligence (417)", time: "2 hours", key: true, n: {}, paper: null };
  GROUPS.forEach(([p, m, d]) => (mk.n[p + m] = d));

  function makePaper() {
    const pool = filtered(), paper = {};
    GROUPS.forEach(([p, m]) => { paper[p + m] = shuffle(pool.filter((r) => partOf(r) === p && r.marks === m)).slice(0, mk.n[p + m] || 0).map((r) => r.id); });
    mk.paper = paper;
  }
  function swapQ(g, idx) {
    const used = new Set(Object.values(mk.paper).flat()), [p, m] = [g[0], +g.slice(1)];
    const alt = shuffle(filtered().filter((r) => partOf(r) === p && r.marks === m && !used.has(r.id)))[0];
    if (alt) { mk.paper[g][idx] = alt.id; renderMock(); }
    else alert("No other question left for this section with the current filters.");
  }

  function renderMock() {
    const box = $("#mockBox"), pool = filtered();
    const avail = (p, m) => pool.filter((r) => partOf(r) === p && r.marks === m).length;
    const groups = GROUPS.filter(([p, m]) => rows.some((r) => partOf(r) === p && r.marks === m));
    const total = groups.reduce((a, [p, m]) => a + Math.min(mk.n[p + m] || 0, avail(p, m)) * m, 0);
    const setup = `<div class="card qz-setup no-print">
        <h2 class="qz-h">📄 Mock paper maker</h2>
        <p class="small muted">Builds a question paper at random from the past questions, using the filters above (for example, only Units 1–3). Change the numbers, press 🎲 for a new paper, or ↻ to swap one question. Print it, or save as PDF.</p>
        <div class="mk-grid">
          <label class="mk-wide">Title <input id="mkTitle" value="${esc(mk.title)}"></label>
          <label>Time <input id="mkTime" value="${esc(mk.time)}"></label>
          ${groups.map(([p, m]) => `<label>Part ${p} · ${m} mark <span class="small muted">(${avail(p, m)} available)</span><input type="number" min="0" max="${avail(p, m)}" data-g="${p + m}" value="${mk.n[p + m] || 0}"></label>`).join("")}
        </div>
        <label class="pyq-toggle"><input type="checkbox" id="mkKey"${mk.key ? " checked" : ""}> Print the answer key on a separate page</label>
        <div class="qz-actions"><button class="btn primary" type="button" id="mkMake">🎲 ${mk.paper ? "New paper" : "Make paper"}</button>
          ${mk.paper ? '<button class="btn" type="button" id="mkPrint">🖨 Print / PDF</button>' : ""}<span class="small muted mk-total">Total: <b>${total}</b> marks</span></div>
      </div>`;
    if (!mk.paper) { box.innerHTML = setup; bindMock(); return; }
    let qn = 0, keyRows = [];
    const school = (typeof CONFIG !== "undefined" && CONFIG.SCHOOL_NAME) || "";
    const parts = ["A", "B"].map((p) => {
      const gs = groups.filter(([gp]) => gp === p).filter(([gp, m]) => mk.paper[gp + m] && mk.paper[gp + m].length);
      if (!gs.length) return "";
      const pm = gs.reduce((a, [gp, m]) => a + mk.paper[gp + m].length * m, 0);
      return `<h2 class="mk-part">PART ${p} – ${p === "A" ? "EMPLOYABILITY SKILLS" : "SUBJECT SPECIFIC SKILLS"} <span>(${pm} mark${pm === 1 ? "" : "s"})</span></h2>` + gs.map(([gp, m]) => {
        const g = gp + m;
        return `<h3 class="mk-sec">${SEC_NAME[m] || m + " marks each"}</h3>` + mk.paper[g].map((id, idx) => {
          const r = byId(id); qn++;
          keyRows.push(`<tr><td>${qn}</td><td>${esc(keyText(r)).replace(/\n/g, "<br>")}</td></tr>`);
          return `<div class="mk-q"><span class="mk-n">${qn}.</span><div class="mk-body"><div>${qText(r)}</div>
            ${r.o.length ? `<ol class="pyq-opts" type="a">${r.o.map((o) => `<li>${esc(o)}</li>`).join("")}</ol>` : ""}</div>
            <span class="mk-m">${m}</span><button class="btn sm ghost no-print mk-swap" type="button" data-swap="${g}:${idx}" title="Swap this question" aria-label="Swap question ${qn}">↻</button></div>`;
        }).join("");
      }).join("");
    }).join("");
    box.innerHTML = setup + `<div class="card mk-paper">
        <div class="mk-head">${school ? `<div class="mk-school">${esc(school)}</div>` : ""}<div class="mk-title">${esc(mk.title)}</div>
          <div class="mk-meta"><span>Time: ${esc(mk.time)}</span><span>Maximum marks: ${total}</span></div></div>
        <div class="mk-ins"><b>General instructions</b><ol><li>This paper has ${qn} questions${parts.includes("PART A") && parts.includes("PART B") ? " in two parts: Part A (Employability Skills) and Part B (Subject Specific Skills)" : ""}.</li>
          <li>All questions are compulsory. Marks are shown on the right of each question.</li><li>For multiple-choice questions, write the letter of the correct option.</li></ol></div>
        ${parts}
        <div class="mk-end">*** End of paper ***</div>
      </div>
      ${mk.key ? `<div class="card mk-paper mk-key"><div class="mk-title">Answer key · ${esc(mk.title)}</div>
        <p class="small muted">Sample-paper answers are from CBSE marking schemes; board-exam answers are written by the app. Accept other correct answers.</p>
        <table class="mk-ktable"><thead><tr><th>Q</th><th>Answer</th></tr></thead><tbody>${keyRows.join("")}</tbody></table></div>` : ""}`;
    bindMock();
  }
  function bindMock() {
    $("#mkTitle").oninput = (e) => (mk.title = e.target.value);
    $("#mkTitle").onchange = $("#mkTime").onchange = () => mk.paper && renderMock();
    $("#mkTime").oninput = (e) => (mk.time = e.target.value);
    document.querySelectorAll("[data-g]").forEach((i) => (i.onchange = () => { mk.n[i.dataset.g] = Math.max(0, Math.min(+i.max, Math.floor(+i.value) || 0)); if (mk.paper) makePaper(); renderMock(); }));
    $("#mkKey").onchange = (e) => { mk.key = e.target.checked; renderMock(); };
    $("#mkMake").onclick = () => { makePaper(); renderMock(); };
    if ($("#mkPrint")) $("#mkPrint").onclick = () => window.print();
    document.querySelectorAll("[data-swap]").forEach((b) => (b.onclick = () => { const [g, i] = b.dataset.swap.split(":"); swapQ(g, +i); }));
  }

  $("#fSearch").oninput = render;
  $("#showAns").onchange = render;
  $("#csvBtn").onclick = csv;
  $("#printBtn").onclick = () => window.print();

  if (/^#(quiz|mock)$/.test(location.hash)) setMode(location.hash.slice(1));

  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  if (cached && cached.rows) show(cached.rows, true);
  else $("#list").innerHTML = '<p class="muted center">Loading questions…</p>';
  Api.pyq().then((r) => {
    try { localStorage.setItem(KEY, JSON.stringify({ rows: r.rows, at: Date.now() })); } catch (e) {}
    if (!cached || JSON.stringify(cached.rows) !== JSON.stringify(r.rows)) show(r.rows, false);
  }).catch(() => { if (!cached) $("#list").innerHTML = '<p class="muted center">📶 Connect to the internet once to load the questions.</p>'; });
})();
