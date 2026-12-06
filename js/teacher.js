(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} },
    del: (k) => { try { sessionStorage.removeItem(k); } catch (e) {} },
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmtTime = (s) => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  const fmtDT = (ms) => (ms ? new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");
  const pill = (p) => `<span class="pill ${p >= 75 ? "hi" : p >= 50 ? "mid" : "lo"}">${p}%</span>`;
  const LETTERS = ["A", "B", "C", "D"];

  const DAYS = buildSchedule();
  const BY_ID = {};
  DAYS.forEach((d) => d.questions.concat(d.adv).forEach((q) => (BY_ID[q.id] = q)));
  function currentDay() {
    const [y, m, d] = CONFIG.START_DATE.split("-").map(Number);
    const n = new Date();
    return Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(y, m - 1, d)) / 86400000) + 1;
  }
  const latestDay = () => Math.max(1, Math.min(currentDay(), DAYS.length));

  let rows = [], roster = [], questions = [], advRows = [], rejRows = [], push = { students: 0, bySection: {}, sections: {} };
  let view = "students";
  let sort = { key: null, dir: 1 };
  let current = { cols: [], data: [] };

  if (Api.demo) $("#demoPill").classList.remove("hidden");

  // ---------- sheet ----------
  function openSheet(html) {
    $("#sheetBody").innerHTML = html;
    $("#sheetBackdrop").classList.remove("hidden");
    $("#sheet").setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => $("#sheet").classList.add("open"));
  }
  function closeSheet() {
    $("#sheet").classList.remove("open");
    $("#sheet").setAttribute("aria-hidden", "true");
    $("#sheetBackdrop").classList.add("hidden");
  }
  $("#sheetBackdrop").onclick = closeSheet;

  // ---------- PIN ----------
  $("#pinForm").onsubmit = async (e) => { e.preventDefault(); await unlock($("#pin").value.trim()); };
  async function unlock(pin) {
    $("#pinErr").textContent = "";
    $("#pinBtn").disabled = true;
    $("#pinBtn").textContent = "Checking…";
    try {
      await load(pin);
      ss.set("ailms_pin", pin);
      $("#pinScreen").classList.add("hidden");
      $("#dash").classList.remove("hidden");
      $("#logoutBtn").classList.remove("hidden");
      initFilters();
      render();
    } catch (err) {
      ss.del("ailms_pin");
      $("#pinErr").textContent = err.message;
    } finally {
      $("#pinBtn").disabled = false;
      $("#pinBtn").textContent = "Unlock";
    }
  }
  async function load(pin) {
    const res = await Api.teacher(pin);
    rows = res.rows || [];
    advRows = res.advRows || [];
    rejRows = res.rejRows || [];
    push = res.push || push;
    roster = res.roster || [];
    questions = res.questions || [];
  }
  $("#logoutBtn").onclick = () => { ss.del("ailms_pin"); location.reload(); };
  $("#refreshBtn").onclick = async () => {
    const b = $("#refreshBtn");
    b.disabled = true; b.textContent = "Loading…";
    try { await load(ss.get("ailms_pin")); render(); } catch (e) { alert("Refresh failed: " + e.message); }
    b.disabled = false; b.textContent = "↻ Refresh";
  };

  // ---------- filters ----------
  function initFilters() {
    $("#fSection").innerHTML = '<option value="">All sections</option>' + CONFIG.SECTIONS.map((s) => `<option value="${s}">Section ${s}</option>`).join("");
    fillDays();
    $("#fSection").onchange = $("#fDay").onchange = render;
    $("#fSearch").oninput = render;
    $$("#tabs .chip").forEach((t) => {
      t.onclick = () => {
        view = t.dataset.view;
        sort = { key: null, dir: 1 };
        $$("#tabs .chip").forEach((x) => x.classList.toggle("active", x === t));
        fillDays();
        render();
      };
    });
    $("#csvBtn").onclick = downloadCsv;
  }
  // ---------- multi-select dropdowns (Not attempted view) ----------
  const ndSel = { sec: null, day: null };
  function multiSelect(el, label, options, key, onChange) {
    const sel = ndSel[key];
    const txt = () => {
      const n = sel.size;
      return label + ": " + (n === options.length ? "All" : n === 0 ? "None" : options.filter((o) => sel.has(o.v)).map((o) => o.short || o.t).slice(0, 3).join(", ") + (n > 3 ? " +" + (n - 3) : "")) + " ▾";
    };
    el.innerHTML = "";
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "btn sm"; btn.textContent = txt();
    const panel = document.createElement("div");
    panel.className = "ms-panel hidden";
    const all = document.createElement("label");
    all.className = "ms-all";
    all.innerHTML = '<input type="checkbox"> Select all';
    const allBox = all.querySelector("input");
    allBox.checked = sel.size === options.length;
    allBox.onchange = () => { sel.clear(); if (allBox.checked) options.forEach((o) => sel.add(o.v)); panel.querySelectorAll("input[data-v]").forEach((b) => (b.checked = allBox.checked)); btn.textContent = txt(); onChange(); };
    panel.append(all);
    options.forEach((o) => {
      const l = document.createElement("label");
      l.innerHTML = `<input type="checkbox" data-v="${esc(o.v)}"> ${esc(o.t)}`;
      const b = l.querySelector("input");
      b.checked = sel.has(o.v);
      b.onchange = () => { b.checked ? sel.add(o.v) : sel.delete(o.v); allBox.checked = sel.size === options.length; btn.textContent = txt(); onChange(); };
      panel.append(l);
    });
    btn.onclick = (e) => { e.stopPropagation(); document.querySelectorAll(".ms-panel").forEach((p) => p !== panel && p.classList.add("hidden")); panel.classList.toggle("hidden"); };
    panel.onclick = (e) => e.stopPropagation();
    el.append(btn, panel);
  }
  document.addEventListener("click", () => document.querySelectorAll(".ms-panel").forEach((p) => p.classList.add("hidden")));
  function initNdTools() {
    if (!ndSel.sec) ndSel.sec = new Set(CONFIG.SECTIONS.concat(["?"]));
    if (!ndSel.day) ndSel.day = new Set([latestDay()]);
    const secOpts = CONFIG.SECTIONS.map((s) => ({ v: s, t: "Section " + s, short: s })).concat([{ v: "?", t: "Section not known (never attempted)", short: "Unknown" }]);
    const dayOpts = DAYS.filter((d) => d.day <= Math.max(1, latestDay())).map((d) => ({ v: d.day, t: "Day " + d.day + " – " + d.topic, short: "D" + d.day }));
    multiSelect($("#msSec"), "Sections", secOpts, "sec", render);
    multiSelect($("#msDay"), "Days", dayOpts, "day", render);
    $("#ndMode").onchange = render;
    $("#copyBtn").onclick = async () => {
      const t = $("#shareText").value;
      try { await navigator.clipboard.writeText(t); } catch (e) { $("#shareText").select(); document.execCommand("copy"); }
      $("#copyBtn").textContent = "✓ Copied";
      setTimeout(() => ($("#copyBtn").textContent = "📋 Copy list"), 1800);
    };
    $("#waBtn").onclick = () => window.open("https://wa.me/?text=" + encodeURIComponent($("#shareText").value), "_blank");
  }
  function siteUrl() { return location.href.split(/[?#]/)[0].replace(/teacher\.html$/, "").replace(/[^/]*$/, ""); }
  function shareText(list, mode) {
    const days = [...ndSel.day].sort((a, b) => a - b);
    const bySec = {};
    list.forEach((r) => (bySec[r.section || "?"] = bySec[r.section || "?"] || []).push(r));
    const secs = Object.keys(bySec).sort((a, b) => (a === "?" ? 1 : b === "?" ? -1 : CONFIG.SECTIONS.indexOf(a) - CONFIG.SECTIONS.indexOf(b)));
    const who = (r) => (r.name || "Adm.") + " (" + r.admission + ")";
    const out = [];
    secs.forEach((s) => {
      const L = bySec[s];
      out.push("📢 *AI Daily Practice – " + (s === "?" ? "Section not known" : "Section " + s) + "*");
      if (mode === "bystudent") {
        out.push("Not attempted (" + L.length + "):");
        L.forEach((r, i) => out.push((i + 1) + ". " + who(r) + " – Day" + (r.missed.length > 1 ? "s " : " ") + r.missed.join(", ")));
      } else {
        days.forEach((d) => {
          const M = L.filter((r) => r.missed.includes(d));
          if (!M.length) return;
          out.push("", "*Day " + d + "* (" + ((DAYS[d - 1] || {}).topic || "") + ") — not attempted (" + M.length + "):");
          M.forEach((r, i) => out.push((i + 1) + ". " + who(r)));
        });
      }
      out.push("", "Please attempt 👉 " + siteUrl(), "", "");
    });
    return out.join("\n").trim();
  }

  function fillDays() {
    const sel = $("#fDay");
    const prev = sel.value;
    sel.innerHTML = '<option value="">All days</option>' +
      DAYS.map((d) => `<option value="${d.day}">Day ${d.day} – ${esc(d.topic)}</option>`).join("");
    sel.value = prev;
    sel.classList.toggle("hidden", view === "days" || view === "sections" || view === "notdone");
    $("#fSection").classList.toggle("hidden", view === "notdone");
    $("#ndTools").classList.toggle("hidden", view !== "notdone");
    if (view === "notdone") initNdTools();
  }

  function filtered(useDay) {
    const s = $("#fSection").value;
    const d = Number($("#fDay").value);
    const q = $("#fSearch").value.trim().toUpperCase();
    return rows.filter((r) => (!s || r.section === s) && (!useDay || !d || r.day === d) &&
      (!q || r.admission.includes(q) || (r.name || "").toUpperCase().includes(q)));
  }

  // ---------- aggregations ----------
  function studentTotals(list) {
    const m = {};
    list.forEach((r) => {
      const a = m[r.admission] || (m[r.admission] = { admission: r.admission, name: r.name || "", section: r.section, days: 0, score: 0, total: 0, timeSec: 0, attempts: 0, updated: 0 });
      a.days++; a.score += r.score; a.total += r.total; a.timeSec += r.timeSec; a.attempts += r.attempts || 1;
      if (r.updated >= a.updated) { a.updated = r.updated; a.section = r.section; }
    });
    const arr = Object.values(m).sort((a, b) => b.score - a.score || a.timeSec - b.timeSec);
    arr.forEach((a, i) => { a.rank = i + 1; a.pct = pct(a.score, a.total); });
    return arr;
  }
  const nameCell = (r) => r.name ? esc(r.name) : '<span class="muted">Guest</span>';

  function buildView() {
    const d = Number($("#fDay").value);
    if (view === "students") {
      return {
        note: "Total of each student's latest score for every day attempted. Tap a student to see all their days.",
        click: (r) => showStudent(r.admission),
        cols: [
          { k: "name", t: "Name", title: 1, html: nameCell }, { k: "rank", t: "Rank", n: 1 }, { k: "admission", t: "Adm. No." },
          { k: "section", t: "Section" }, { k: "days", t: "Days done", n: 1 }, { k: "score", t: "Score", n: 1, f: (v, r) => r.score + "/" + r.total },
          { k: "pct", t: "%", n: 1, html: (r) => pill(r.pct) }, { k: "timeSec", t: "Time", n: 1, f: fmtTime }, { k: "updated", t: "Last active", f: fmtDT },
        ],
        data: studentTotals(filtered(true)),
      };
    }
    if (view === "notdone") {
      const days = [...(ndSel.day || [])].sort((x, y) => x - y);
      const secSel = ndSel.sec || new Set();
      const done = {};
      rows.forEach((r) => (done[r.admission + "|" + r.day] = 1));
      const lastSec = Object.assign({}, push.sections || {});
      rows.slice().sort((a, b) => a.updated - b.updated).forEach((r) => (lastSec[r.admission] = r.section));
      const q = $("#fSearch").value.trim().toUpperCase();
      const mode = $("#ndMode").value;
      const data = roster.map((st) => {
          const missed = days.filter((d) => !done[st.admission + "|" + d]);
          return { admission: st.admission, name: st.name, section: lastSec[st.admission] || "", missed, missedTxt: missed.join(", "), count: missed.length };
        })
        .filter((r) => r.count && secSel.has(r.section || "?") && (!q || r.admission.includes(q) || r.name.toUpperCase().includes(q)))
        .sort((a, b) => (a.section || "ZZ").localeCompare(b.section || "ZZ") || a.name.localeCompare(b.name));
      $("#shareText").value = data.length ? shareText(data, mode) : "Everyone in the selected sections has attempted these days 🎉";
      $("#shareCount").textContent = data.length + " student" + (data.length === 1 ? "" : "s");
      const ps = push.bySection || {};
      $("#pushStrip").innerHTML = "🔔 " + (push.students || 0) + " students have notifications on" +
        (push.students ? " · " + Object.keys(ps).sort().map((s) => esc(s === "?" ? "unknown" : s) + ": " + ps[s]).join(", ") : "") +
        ' · <select id="slotSel" aria-label="Reminder"><option value="1">👋 Morning text</option><option value="2">⏳ Afternoon text</option><option value="3" selected>⏰ Evening text</option></select> <button class="btn sm" id="remindBtn" type="button">Send reminder now</button>';
      $("#remindBtn").onclick = async () => {
        const b = $("#remindBtn");
        if (!confirm("Send a push reminder now to every student with notifications on who hasn't attempted today?")) return;
        b.disabled = true; b.textContent = "Sending…";
        try { const r = await Api.remindNow(ss.get("ailms_pin"), Number($("#slotSel").value)); alert("Sent to " + (r.sent || 0) + " phone(s)." + (r.skipped ? " (" + r.skipped + ")" : "")); }
        catch (e) { alert("Could not send: " + e.message); }
        b.disabled = false; b.textContent = "Send reminder now";
      };
      return {
        note: data.length + " of " + roster.length + " students have not attempted " + (days.length === 1 ? "Day " + days[0] : "at least one of Days " + days.join(", ")) +
          ". Section = the section they last chose (or set when turning on notifications). Copy or share the list above; you pick the WhatsApp group.",
        click: (r) => showStudent(r.admission),
        cols: [
          { k: "name", t: "Name", title: 1, html: nameCell }, { k: "admission", t: "Adm. No." },
          { k: "section", t: "Section", f: (v) => v || "–" }, { k: "missedTxt", t: mode === "bystudent" || days.length > 1 ? "Missed days" : "Day", wrap: 1 },
          { k: "count", t: "Missed", n: 1 },
        ],
        data,
      };
    }
    if (view === "guests") {
      const s = $("#fSection").value, q = $("#fSearch").value.trim().toUpperCase();
      const all = rows.map((r) => Object.assign({ kind: "Main" }, r)).concat(advRows.map((r) => Object.assign({}, r, { kind: "Adv" })))
        .filter((r) => !r.name && (!s || r.section === s) && (!d || r.day === d) && (!q || r.admission.includes(q)));
      const m = {};
      all.forEach((r) => {
        const g = m[r.admission] || (m[r.admission] = { admission: r.admission, section: r.section, days: {}, score: 0, total: 0, attempts: 0, updated: 0, devices: {} });
        if (r.kind === "Main") { g.days[r.day] = 1; g.score += r.score; g.total += r.total; }
        g.attempts += r.attempts || 1;
        if (r.device) g.devices[r.device] = 1;
        if (r.updated >= g.updated) { g.updated = r.updated; g.section = r.section; }
      });
      const data = Object.values(m).map((g) => ({ admission: g.admission, section: g.section, dayList: Object.keys(g.days).map(Number).sort((a, b) => a - b).join(", "),
        days: Object.keys(g.days).length, score: g.score, total: g.total, pct: pct(g.score, g.total), attempts: g.attempts, device: Object.keys(g.devices).join(", "), updated: g.updated }));
      if (!sort.key) data.sort((a, b) => b.updated - a.updated);
      return {
        note: data.length + " admission number(s) that are not in the Class 10 roster attempted the quiz (typos, other classes or made-up numbers). Their scores still appear in leaderboards. Tap one to see their days.",
        click: (r) => showStudent(r.admission),
        cols: [
          { k: "admission", t: "Adm. No.", title: 1 }, { k: "section", t: "Section chosen" }, { k: "days", t: "Days done", n: 1 },
          { k: "dayList", t: "Days", wrap: 1 }, { k: "score", t: "Score", n: 1, f: (v, r) => r.score + "/" + r.total },
          { k: "pct", t: "%", n: 1, html: (r) => pill(r.pct) }, { k: "attempts", t: "Attempts", n: 1 },
          { k: "device", t: "Device" }, { k: "updated", t: "Last active", f: fmtDT },
        ],
        data,
      };
    }
    if (view === "attempts") {
      const data = filtered(true).map((r) => Object.assign({}, r, { pct: pct(r.score, r.total), topic: (DAYS[r.day - 1] || {}).topic || "" }));
      if (!sort.key) data.sort((a, b) => a.day - b.day || b.score - a.score || a.timeSec - b.timeSec);
      return {
        note: "Latest attempt per student per day.",
        click: (r) => showStudent(r.admission),
        cols: [
          { k: "name", t: "Name", title: 1, html: nameCell }, { k: "admission", t: "Adm. No." }, { k: "section", t: "Section" },
          { k: "day", t: "Day", n: 1 }, { k: "topic", t: "Topic", wrap: 1 }, { k: "score", t: "Score", n: 1, f: (v, r) => r.score + "/" + r.total },
          { k: "pct", t: "%", n: 1, html: (r) => pill(r.pct) }, { k: "timeSec", t: "Time", n: 1, f: fmtTime },
          { k: "attempts", t: "Attempts", n: 1 }, { k: "updated", t: "Last attempt", f: fmtDT },
        ],
        data,
      };
    }
    if (view === "sections") {
      const list = filtered(false);
      const sSel = $("#fSection").value;
      const data = CONFIG.SECTIONS.filter((s) => !sSel || s === sSel).map((s) => {
        const rs = list.filter((r) => r.section === s);
        const st = studentTotals(rs);
        const sc = rs.reduce((a, r) => a + r.score, 0), tt = rs.reduce((a, r) => a + r.total, 0);
        const today = rs.filter((r) => r.day === latestDay()).length;
        return { section: s, students: st.length, today, attempts: rs.length, avg: pct(sc, tt), topper: st[0] ? (st[0].name || st[0].admission) + " (" + st[0].score + ")" : "–" };
      });
      return {
        note: "Students are counted in the section they chose while attempting.",
        cols: [
          { k: "section", t: "Section", title: 1, f: (v) => "Section " + v }, { k: "students", t: "Students active", n: 1 },
          { k: "today", t: "Did Day " + latestDay(), n: 1 }, { k: "attempts", t: "Day attempts", n: 1 },
          { k: "avg", t: "Average", n: 1, html: (r) => pill(r.avg) }, { k: "topper", t: "Topper (total)" },
        ],
        data,
      };
    }
    if (view === "days") {
      const list = filtered(false);
      const data = DAYS.map((dd) => {
        const rs = list.filter((r) => r.day === dd.day).sort((a, b) => b.score - a.score || a.timeSec - b.timeSec);
        const sc = rs.reduce((a, r) => a + r.score, 0), tt = rs.reduce((a, r) => a + r.total, 0);
        return { day: dd.day, topic: dd.topic, attempts: rs.length, avg: pct(sc, tt), topper: rs[0] ? (rs[0].name || rs[0].admission) + " (" + rs[0].score + "/" + rs[0].total + ")" : "–" };
      }).filter((r) => r.day <= latestDay());
      return {
        note: "Days unlocked so far.",
        cols: [
          { k: "day", t: "Day", title: 1, n: 1, f: (v, r) => "Day " + r.day }, { k: "topic", t: "Topic", wrap: 1 },
          { k: "attempts", t: "Students", n: 1 }, { k: "avg", t: "Average", n: 1, html: (r) => (r.attempts ? pill(r.avg) : "–") }, { k: "topper", t: "Topper" },
        ],
        data,
      };
    }
    if (view === "advanced") {
      const s = $("#fSection").value, q = $("#fSearch").value.trim().toUpperCase();
      const data = advRows.filter((r) => (!s || r.section === s) && (!d || r.day === d) &&
        (!q || r.admission.includes(q) || (r.name || "").toUpperCase().includes(q)))
        .map((r) => Object.assign({}, r, { pct: pct(r.score, r.total), topic: (DAYS[r.day - 1] || {}).topic || "" }));
      if (!sort.key) data.sort((a, b) => a.day - b.day || b.score - a.score || a.timeSec - b.timeSec);
      return {
        note: "Optional advanced challenge (10 harder questions per topic day). Latest attempt per student per day. Not counted in leaderboards.",
        cols: [
          { k: "name", t: "Name", title: 1, html: nameCell }, { k: "admission", t: "Adm. No." }, { k: "section", t: "Section" },
          { k: "day", t: "Day", n: 1 }, { k: "topic", t: "Topic", wrap: 1 }, { k: "score", t: "Score", n: 1, f: (v, r) => r.score + "/" + r.total },
          { k: "pct", t: "%", n: 1, html: (r) => pill(r.pct) }, { k: "timeSec", t: "Time", n: 1, f: fmtTime },
          { k: "attempts", t: "Attempts", n: 1 }, { k: "updated", t: "Last attempt", f: fmtDT },
        ],
        data,
      };
    }
    if (view === "rejected") {
      const s = $("#fSection").value, q = $("#fSearch").value.trim().toUpperCase();
      const data = rejRows.filter((r) => (!s || r.section === s) && (!d || r.day === d) &&
        (!q || r.admission.includes(q) || (r.name || "").toUpperCase().includes(q) || r.device.toUpperCase().includes(q)))
        .map((r) => Object.assign({}, r, { claimed: r.score == null ? "" : r.score + "/" + r.total, kindTxt: r.kind === "adv" ? "🚀 Adv" : "Main" }));
      if (!sort.key) data.sort((a, b) => b.time - a.time);
      return {
        note: "Start/submit attempts the server blocked (no or expired token, too fast, too many starts, mismatched day). Max 20 logged per admission no. per hour. Newest first; the Rejected tab in the Sheet has them all.",
        cols: [
          { k: "time", t: "Time", f: fmtDT }, { k: "name", t: "Name", title: 1, html: nameCell }, { k: "admission", t: "Adm. No." },
          { k: "section", t: "Section" }, { k: "day", t: "Day", n: 1 }, { k: "kindTxt", t: "Kind" }, { k: "action", t: "Step" },
          { k: "reason", t: "Reason", wrap: 1 }, { k: "claimed", t: "Claimed score" },
          { k: "timeSec", t: "Claimed time", n: 1, f: (v) => (v == null ? "" : fmtTime(v)) },
          { k: "serverSec", t: "Real time", n: 1, f: (v) => (v == null ? "" : fmtTime(v)) }, { k: "device", t: "Device" },
        ],
        data,
      };
    }
    if (view === "devices") {
      const all = rows.concat(advRows);
      const m = {};
      const s0 = $("#fSection").value, d0 = Number($("#fDay").value);
      all.filter((r) => (!s0 || r.section === s0) && (!d0 || r.day === d0)).forEach((r) => {
        if (!r.device) return;
        const g = m[r.device] || (m[r.device] = { device: r.device, adms: {}, attempts: 0, updated: 0 });
        g.adms[r.admission] = r.name || "Adm. " + r.admission;
        g.attempts++;
        if (r.updated > g.updated) g.updated = r.updated;
      });
      const data = Object.values(m).map((g) => ({ device: g.device, count: Object.keys(g.adms).length, students: Object.keys(g.adms).map((a) => g.adms[a] + " (" + a + ")").join(", "), attempts: g.attempts, updated: g.updated }))
        .filter((g) => g.count > 1);
      if (!sort.key) data.sort((a, b) => b.count - a.count || b.updated - a.updated);
      return {
        note: "Phones/browsers that submitted scores for more than one admission number (latest attempt per day only; the Log tab in the Sheet has every attempt). Siblings or a shared family phone can also appear here.",
        cols: [
          { k: "device", t: "Device ID", title: 1 }, { k: "count", t: "Adm. numbers", n: 1 },
          { k: "students", t: "Students", wrap: 1 }, { k: "attempts", t: "Day scores", n: 1 }, { k: "updated", t: "Last used", f: fmtDT },
        ],
        data,
      };
    }
    // questions
    const q = $("#fSearch").value.trim().toLowerCase();
    const data = questions.filter((x) => BY_ID[x.id] && (!d || BY_ID[x.id].day === d) && (!q || BY_ID[x.id].q.toLowerCase().includes(q)))
      .map((x) => ({ id: x.id, day: BY_ID[x.id].day, text: BY_ID[x.id].q, asked: x.asked, correctPct: pct(x.correct, x.asked), timeout: x.timeout }));
    if (!sort.key) data.sort((a, b) => a.correctPct - b.correctPct || b.asked - a.asked);
    return {
      note: "Every answer ever given (all attempts, today's and revision questions). Hardest questions first. Tap one to see it.",
      click: (r) => showQuestion(r.id),
      cols: [
        { k: "id", t: "Question", title: 1, f: (v, r) => "Day " + r.day + " · " + (r.id[0] === "a" ? "Adv " : "") + "Q" + r.id.split("q")[1] },
        { k: "text", t: "Text", wrap: 1, f: (v) => (v.length > 110 ? v.slice(0, 110) + "…" : v).replace(/\n/g, " ") },
        { k: "asked", t: "Times asked", n: 1 }, { k: "correctPct", t: "Correct", n: 1, html: (r) => pill(r.correctPct) },
        { k: "timeout", t: "Timed out", n: 1 },
      ],
      data,
    };
  }

  // ---------- render ----------
  function renderStats() {
    const st = studentTotals(rows);
    const sc = rows.reduce((a, r) => a + r.score, 0), tt = rows.reduce((a, r) => a + r.total, 0);
    const ld = latestDay();
    const todayRows = rows.filter((r) => r.day === ld);
    const listed = new Set(roster.map((s) => s.admission));
    const items = [
      [st.length, "Students active"],
      roster.length
        ? [todayRows.filter((r) => listed.has(r.admission)).length + " / " + roster.length, "Listed students did Day " + ld]
        : [todayRows.length, "Did Day " + ld],
      [rows.length, "Day attempts"],
      [pct(sc, tt) + "%", "Average score"],
      [Math.max(0, Math.min(currentDay(), DAYS.length)) + " / " + DAYS.length, "Days unlocked"],
    ];
    $("#stats").innerHTML = items.map(([v, l]) => `<div class="stat-tile"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div></div>`).join("");
  }

  function render() {
    renderStats();
    current = buildView();
    if (sort.key) {
      const k = sort.key;
      current.data.sort((a, b) => (typeof a[k] === "number" ? a[k] - b[k] : String(a[k]).localeCompare(String(b[k]))) * sort.dir);
    }
    $("#viewNote").textContent = current.note || "";
    const wrap = $("#tableWrap");
    if (!current.data.length) { wrap.innerHTML = '<div class="card empty"><div class="e-icon">🗂️</div>Nothing here yet for these filters.</div>'; return; }
    const sortSel = `<select class="t-sort" id="sortSel" aria-label="Sort by"><option value="">Sort: default</option>${current.cols.map((c) =>
      `<option value="${c.k}:1"${sort.key === c.k && sort.dir === 1 ? " selected" : ""}>Sort: ${esc(c.t)} ↑</option><option value="${c.k}:-1"${sort.key === c.k && sort.dir === -1 ? " selected" : ""}>Sort: ${esc(c.t)} ↓</option>`).join("")}</select>`;
    const head = current.cols.map((c) => `<th class="${c.n ? "num" : ""}" data-k="${c.k}">${esc(c.t)}${sort.key === c.k ? (sort.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("");
    const cell = (c, r) => (c.html ? c.html(r) : esc(c.f ? c.f(r[c.k], r) : r[c.k]));
    const body = current.data.map((r, i) => `<tr data-i="${i}" class="${current.click ? "click" : ""}">` +
      current.cols.map((c) => `<td class="${[c.n ? "num" : "", c.title ? "title" : "", c.wrap ? "wrap" : ""].join(" ")}" data-label="${esc(c.t)}">${cell(c, r)}</td>`).join("") + "</tr>").join("");
    wrap.innerHTML = sortSel + `<table class="t-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
    wrap.querySelectorAll("th").forEach((th) => (th.onclick = () => {
      const k = th.dataset.k;
      sort = { key: k, dir: sort.key === k ? -sort.dir : 1 };
      render();
    }));
    $("#sortSel").onchange = (e) => {
      const [k, d] = e.target.value.split(":");
      sort = k ? { key: k, dir: Number(d) } : { key: null, dir: 1 };
      render();
    };
    if (current.click) wrap.querySelectorAll("tbody tr").forEach((tr) => (tr.onclick = () => current.click(current.data[Number(tr.dataset.i)])));
  }

  function showStudent(adm) {
    const rs = rows.filter((r) => r.admission === adm).sort((a, b) => a.day - b.day);
    const st = roster.find((s) => s.admission === adm);
    const name = (st && st.name) || (rs[0] && rs[0].name) || "Guest";
    const tot = studentTotals(rs)[0];
    const all = studentTotals(rows);
    const rank = tot ? all.findIndex((a) => a.admission === adm) + 1 : null;
    const done = new Set(rs.map((r) => r.day));
    const missed = [];
    for (let n = 1; n <= latestDay(); n++) if (!done.has(n)) missed.push(n);
    openSheet(`
      <h2>${esc(name)}</h2>
      <div class="small muted">Adm. ${esc(adm)}${tot ? " · Section " + esc(tot.section) : ""}</div>
      <div class="p-cards" style="margin:14px 0">
        <div class="stat-tile"><div class="v">${tot ? tot.score + "/" + tot.total : "–"}</div><div class="l">Total score</div></div>
        <div class="stat-tile"><div class="v">${tot ? tot.pct + "%" : "–"}</div><div class="l">Average</div></div>
        <div class="stat-tile"><div class="v">${rank ? "#" + rank : "–"}</div><div class="l">Overall rank</div></div>
      </div>
      ${rs.map((r) => `<div class="kv"><span>Day ${r.day} · <span class="muted">${esc((DAYS[r.day - 1] || {}).topic || "")}</span></span><strong>${r.score}/${r.total} ${pill(pct(r.score, r.total))}</strong></div>`).join("") || '<p class="muted">No attempts yet.</p>'}
      ${missed.length ? `<p class="small" style="margin-top:12px"><strong>Not attempted:</strong> Day ${missed.join(", ")}</p>` : ""}
      <button class="btn block" type="button" style="margin-top:14px" id="closeSheetBtn">Close</button>`);
    $("#closeSheetBtn").onclick = closeSheet;
  }

  function showQuestion(id) {
    const q = BY_ID[id];
    const s = questions.find((x) => x.id === id) || { asked: 0, correct: 0, timeout: 0 };
    openSheet(`
      <div class="small muted">Day ${q.day} · ${esc(DAYS[q.day - 1].topic)}${q.adv ? " · 🚀 Advanced" : ""}</div>
      <h2 style="white-space:pre-line;font-size:1.05rem;margin:8px 0 10px">${esc(q.q)}</h2>
      ${q.o.map((o, i) => `<div class="q-opt${i === q.a ? " ok" : ""}">${LETTERS[i]}) ${esc(o)}${i === q.a ? " ✓" : ""}</div>`).join("")}
      <p class="small muted" style="white-space:pre-line">${esc(q.e)}</p>
      <div class="kv"><span class="muted">Times asked</span><strong>${s.asked}</strong></div>
      <div class="kv"><span class="muted">Answered correctly</span><strong>${s.correct} (${pct(s.correct, s.asked)}%)</strong></div>
      <div class="kv"><span class="muted">Timed out</span><strong>${s.timeout}</strong></div>
      <button class="btn block" type="button" style="margin-top:14px" id="closeSheetBtn">Close</button>`);
    $("#closeSheetBtn").onclick = closeSheet;
  }

  function downloadCsv() {
    const cellv = (v) => { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    const plain = (c, r) => {
      if (c.k === "pct" || c.k === "avg" || c.k === "correctPct") return r[c.k];
      if (c.k === "name") return r.name || "Guest";
      return c.f ? c.f(r[c.k], r) : r[c.k];
    };
    const lines = [current.cols.map((c) => cellv(c.t)).join(",")];
    current.data.forEach((r) => lines.push(current.cols.map((c) => cellv(plain(c, r))).join(",")));
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "ai-practice-" + view + "-" + new Date().toISOString().slice(0, 10) + ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const saved = ss.get("ailms_pin");
  if (saved) unlock(saved);
})();
