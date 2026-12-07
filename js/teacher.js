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

  let guests = [], live = null, liveTimer = null, me = null, waLinks = {}, staff = [], subject = "AI-417";
  const mySecs = () => (me && !me.all && me.sections && me.sections.length ? me.sections : CONFIG.SECTIONS);
  const auth = () => (me ? me.auth : "");
  const canRemind = () => !!(me && me.all && me.role !== "Teacher"); // HOD, Wing Head, Admin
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

  // ---------- login (Username / mobile number + password) ----------
  $("#pinForm").onsubmit = async (e) => {
    e.preventDefault();
    $("#pinErr").textContent = "";
    $("#pinBtn").disabled = true;
    $("#pinBtn").textContent = "Checking…";
    try {
      const r = await Api.tlogin($("#emp").value.trim(), $("#pin").value);
      me = r;
      ss.set("ailms_auth", JSON.stringify(r));
      await open_();
    } catch (err) {
      me = null;
      $("#pinErr").textContent = err.message;
    } finally {
      $("#pinBtn").disabled = false;
      $("#pinBtn").textContent = "Log in";
    }
  };
  async function open_() {
    await load();
    $("#pinScreen").classList.add("hidden");
    $("#dash").classList.remove("hidden");
    $("#logoutBtn").classList.remove("hidden");
    const scope = { Admin: "Admin · everything", "Wing Head": "Wing Head · whole school", HOD: "HOD · " + ((me.subjects || []).join(", ") || "AI-417") + " · all sections" }[me.role]
      || (me.all ? "Teacher · all sections" : "Teacher");
    $("#meBar").innerHTML = `👤 <b>${esc(me.name || me.id || "")}</b> <span class="pill ${me.all ? "hi" : "mid"}">${esc(scope)}</span>` +
      (me.all ? "" : ` <span class="small muted">Sections: ${esc(mySecs().join(", "))}</span>`);
    $("#usageChip").classList.toggle("hidden", me.role !== "Admin");
    initFilters();
    render();
  }
  async function load() {
    let res;
    try { res = await Api.teacher(auth()); } catch (e) {
      if (/LOGIN_REQUIRED/.test(e.message)) { ss.del("ailms_auth"); me = null; throw new Error("Please log in again (your password may have changed)."); }
      throw e;
    }
    if (res.me) me = Object.assign({}, me, res.me, { auth: me.auth });
    rows = res.rows || [];
    advRows = res.advRows || [];
    rejRows = res.rejRows || [];
    push = res.push || push;
    roster = res.roster || [];
    questions = res.questions || [];
    // Question text comes from the server (Bank sheet); the website files only have the outline.
    questions.forEach((x) => { if (BY_ID[x.id] && x.q) Object.assign(BY_ID[x.id], { q: x.q, o: x.o, a: x.a, e: x.e }); });
    guests = res.guests || [];
    waLinks = res.waLinks || {};
    staff = res.staff || [];
    subject = res.subject || "AI-417";
    if (res.me) me = Object.assign(me || {}, res.me);
    if (res.live) { live = res.live; renderLive(); } else refreshLive();
    if (!liveTimer) liveTimer = setInterval(refreshLive, 60000);
  }
  async function refreshLive() {
    if (document.hidden) return;
    try { live = await Api.live(""); renderLive(); } catch (e) {}
  }
  function renderLive() {
    const el = $("#tLive");
    if (!live || !live.day || !live.now) { el.classList.add("hidden"); return; }
    const bs = live.bySection || {};
    const secs = Object.keys(bs).filter((s) => bs[s].now).sort((a, b) => (bs[b].now - bs[a].now) || (bs[b].done - bs[a].done));
    el.innerHTML = `<span class="live-dot"></span><span class="live-tag">LIVE</span><span class="small muted">Day ${live.day}</span>` +
      `<span><b class="live-num" style="color:#e5484d">${live.now}</b> <span class="small">attempting now</span></span>` +
      `<span><b class="live-num" style="color:var(--ok)">${live.done}</b> <span class="small">done today</span></span>` +
      secs.map((s) => `<span class="ls">${esc(s === "?" ? "?" : s)}: <b>${bs[s].now}</b> now · ${bs[s].done} done</span>`).join("");
    el.classList.remove("hidden");
  }
  const guestOf = (a) => guests.find((g) => g.admission === a);
  async function guestAction(adm, approve, remove) {
    if (remove && !confirm("Delete the name typed by " + adm + "? They will be asked for their name again.")) return;
    try {
      await Api.approveGuest(auth(), adm, approve, remove);
      const g = guestOf(adm);
      if (remove) guests = guests.filter((x) => x.admission !== adm); else if (g) g.approved = approve;
      render();
    } catch (e) { alert("Failed: " + e.message); }
  }
  async function guestVerify(adm, on) {
    try { await Api.verifyGuest(auth(), adm, on); const g = guestOf(adm); if (g) g.verified = on; render(); }
    catch (e) { alert("Failed: " + e.message); }
  }
  $("#logoutBtn").onclick = () => { ss.del("ailms_auth"); location.reload(); };
  $("#refreshBtn").onclick = async () => {
    const b = $("#refreshBtn");
    b.disabled = true; b.textContent = "Loading…";
    try { await load(); render(); } catch (e) { alert("Refresh failed: " + e.message); }
    b.disabled = false; b.textContent = "↻ Refresh";
  };

  // ---------- filters ----------
  function initFilters() {
    $("#fSection").innerHTML = '<option value="">All sections</option>' + mySecs().map((s) => `<option value="${s}">Section ${s}</option>`).join("");
    fillDays();
    $("#fSection").onchange = $("#fDay").onchange = render;
    $("#fSearch").oninput = render;
    $$("#tabs .chip").forEach((t) => (t.onclick = () => goView(t.dataset.view)));
    $("#csvBtn").onclick = downloadCsv;
  }
  /** Switch tab; optional {day, clear, scroll} also sets the filters. Used by the tabs and the stat tiles. */
  function goView(v, opt) {
    opt = opt || {};
    view = v;
    sort = { key: null, dir: 1 };
    $$("#tabs .chip").forEach((x) => {
      const on = x.dataset.view === v;
      x.classList.toggle("active", on);
      if (on && opt.scroll) x.scrollIntoView({ block: "nearest", inline: "center" });
    });
    if (opt.clear) { $("#fSection").value = ""; $("#fSearch").value = ""; $("#fDay").value = ""; }
    fillDays();
    if (opt.day != null) $("#fDay").value = String(opt.day);
    render();
    if (opt.scroll) $("#tabs").scrollIntoView({ block: "start", behavior: "smooth" });
  }
  // ---------- multi-select dropdowns (Not attempted view) ----------
  const ndSel = { sec: null, day: null, cmp: null };
  function multiSelect(el, label, options, key, onChange) {
    const sel = ndSel[key];
    const txt = () => {
      const n = sel.size;
      return label + " " + (n === options.length ? "All" : n === 0 ? "None" : options.filter((o) => sel.has(o.v)).map((o) => o.short || o.t).slice(0, 3).join(", ") + (n > 3 ? " +" + (n - 3) : "")) + " ▾";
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
    if (!ndSel.sec) ndSel.sec = new Set(mySecs().concat(["?"]));
    if (!ndSel.day) ndSel.day = new Set([latestDay()]);
    const secOpts = mySecs().map((s) => ({ v: s, t: "Section " + s, short: s })).concat([{ v: "?", t: "Section not known (never attempted)", short: "Unknown" }]);
    const dayOpts = DAYS.filter((d) => d.day <= Math.max(1, latestDay())).map((d) => ({ v: d.day, t: "Day " + d.day + " – " + d.topic, short: "D" + d.day }));
    multiSelect($("#msSec"), "🏫", secOpts, "sec", render);
    multiSelect($("#msDay"), "📅", dayOpts, "day", render);
    $("#ndMode").onchange = render;
    $("#copyBtn").onclick = async () => {
      const t = $("#shareText").value;
      try { await navigator.clipboard.writeText(t); } catch (e) { $("#shareText").select(); document.execCommand("copy"); }
      $("#copyBtn").textContent = "✓ Copied";
      setTimeout(() => ($("#copyBtn").textContent = "📋 Copy list"), 1800);
    };
    $("#waBtn").onclick = shareWa;
    $("#waAppBtn").onclick = () => chooseWaApp(() => updateWaBtn());
  }
  // ---------- WhatsApp: section group link + WhatsApp / WhatsApp Business choice ----------
  const isAndroid = /Android/i.test(navigator.userAgent);
  const WA_APPS = { wa: ["WhatsApp", "com.whatsapp"], w4b: ["WhatsApp Business", "com.whatsapp.w4b"] };
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  /** On Android, ask once which app to use (remembered on this phone). Other devices just open the link. */
  function chooseWaApp(cb) {
    openSheet(`<h2>Send with which app?</h2>
      <p class="small muted">Choose the WhatsApp app you use for school. This phone will remember it; change it any time with "⚙ app" next to the WhatsApp button.</p>
      <div class="sd-btns"><button class="btn wa" type="button" data-app="wa">🟢 WhatsApp</button><button class="btn wa" type="button" data-app="w4b">💼 WhatsApp Business</button></div>
      <button class="btn block" type="button" style="margin-top:14px" id="closeSheetBtn">Cancel</button>`);
    $("#closeSheetBtn").onclick = closeSheet;
    $$("#sheetBody [data-app]").forEach((b) => (b.onclick = () => { lsSet("ailms_wa_app", b.dataset.app); closeSheet(); cb(b.dataset.app); }));
  }
  function waOpen(kind, value, app) {
    let url = kind === "group" ? value : "https://wa.me/?text=" + encodeURIComponent(value);
    if (isAndroid && WA_APPS[app]) {
      const fb = ";S.browser_fallback_url=" + encodeURIComponent(url);
      url = kind === "group"
        ? "intent://" + value.replace(/^https:\/\//, "") + "#Intent;scheme=https;package=" + WA_APPS[app][1] + fb + ";end"
        : "intent://send?text=" + encodeURIComponent(value) + "#Intent;scheme=whatsapp;package=" + WA_APPS[app][1] + fb + ";end";
      location.href = url;
    } else window.open(url, "_blank", "noopener");
  }
  /** The one section picked in "Not attempted" that has a WhatsApp group link, or "". */
  function waGroupSec() {
    const s = [...(ndSel.sec || [])].filter((x) => x !== "?");
    return s.length === 1 && waLinks[s[0]] ? s[0] : "";
  }
  function updateWaBtn() {
    const s = waGroupSec(), app = lsGet("ailms_wa_app");
    $("#waBtn").textContent = s ? "🟢 Open " + s + " group" : "🟢 Share to WhatsApp";
    $("#waBtn").title = s ? "Copies the list, then opens the " + s + " WhatsApp group: long-press and Paste" : "";
    $("#waAppBtn").classList.toggle("hidden", !isAndroid);
    $("#waAppBtn").textContent = "⚙ " + (app ? WA_APPS[app][0] : "app");
  }
  async function shareWa() {
    const text = $("#shareText").value, s = waGroupSec();
    const go = (app) => {
      if (!s) return waOpen("text", text, app);
      const done = () => { $("#waBtn").textContent = "✓ List copied: paste it in the group"; setTimeout(updateWaBtn, 4000); waOpen("group", waLinks[s], app); };
      navigator.clipboard ? navigator.clipboard.writeText(text).then(done, () => { $("#shareText").select(); document.execCommand("copy"); done(); })
        : ($("#shareText").select(), document.execCommand("copy"), done());
    };
    const app = lsGet("ailms_wa_app");
    if (isAndroid && !app) chooseWaApp(go); else go(app);
  }

  function siteUrl() { return location.href.split(/[?#]/)[0].replace(/teacher\.html$/, "").replace(/[^/]*$/, ""); }
  function shareText(list, mode) {
    const days = [...ndSel.day].sort((a, b) => a - b);
    const bySec = {};
    list.forEach((r) => (bySec[r.section || "?"] = bySec[r.section || "?"] || []).push(r));
    const secs = Object.keys(bySec).sort((a, b) => (a === "?" ? 1 : b === "?" ? -1 : mySecs().indexOf(a) - mySecs().indexOf(b)));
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
    sel.classList.toggle("hidden", view === "days" || view === "sections" || view === "notdone" || view === "charts" || view === "compare" || view === "usage");
    $("#fSection").classList.toggle("hidden", view === "notdone" || view === "compare" || view === "usage");
    $("#fSearch").classList.toggle("hidden", view === "compare" || view === "charts" || view === "usage");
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
      updateWaBtn();
      const ps = push.bySection || {};
      $("#pushStrip").innerHTML = "🔔 " + (push.students || 0) + " students have notifications on" +
        (push.students ? " · " + Object.keys(ps).sort().map((s) => esc(s === "?" ? "unknown" : s) + ": " + ps[s]).join(", ") : "") +
        (canRemind() ? '' : '<!--hod-->') + ' · <select id="slotSel" aria-label="Reminder"><option value="1">👋 Morning text</option><option value="2">⏳ Afternoon text</option><option value="3" selected>⏰ Evening text</option></select> <button class="btn sm" id="remindBtn" type="button">Send reminder now</button>';
      if (!canRemind()) $("#pushStrip").innerHTML = $("#pushStrip").innerHTML.split("<!--hod-->")[0];
      if ($("#remindBtn")) $("#remindBtn").onclick = async () => {
        const b = $("#remindBtn");
        if (!confirm("Send a push reminder now to every student with notifications on who hasn't attempted today?")) return;
        b.disabled = true; b.textContent = "Sending…";
        try { const r = await Api.remindNow(auth(), Number($("#slotSel").value)); alert("Sent to " + (r.sent || 0) + " phone(s)." + (r.skipped ? " (" + r.skipped + ")" : "")); }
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
      guests.forEach((gs) => { if (!m[gs.admission] && (!q || gs.admission.includes(q) || gs.name.toUpperCase().includes(q))) m[gs.admission] = { admission: gs.admission, section: "", days: {}, score: 0, total: 0, attempts: 0, updated: 0, devices: {} }; });
      const data = Object.values(m).map((g) => ({ gname: (guestOf(g.admission) || {}).name || "", approved: !!(guestOf(g.admission) || {}).approved, verified: !!(guestOf(g.admission) || {}).verified, admission: g.admission, section: g.section, dayList: Object.keys(g.days).map(Number).sort((a, b) => a - b).join(", "),
        days: Object.keys(g.days).length, score: g.score, total: g.total, pct: pct(g.score, g.total), attempts: g.attempts, device: Object.keys(g.devices).join(", "), updated: g.updated }));
      if (!sort.key) data.sort((a, b) => b.updated - a.updated);
      return {
        note: data.length + " admission number(s) not in the Class 10 roster. Guests type their own name; other students see it on leaderboards only after you tap ✓ Approve. Tap ☑ Mark verified once you have checked the admission number is real. Tap a row to see their days.",
        click: (r) => showStudent(r.admission),
        after: (wrap) => wrap.querySelectorAll("[data-g]").forEach((b) => (b.onclick = (e) => { e.stopPropagation(); const [act, a] = b.dataset.g.split("|"); if (act === "ver" || act === "unver") guestVerify(a, act === "ver"); else guestAction(a, act === "ok", act === "del"); })),
        cols: [
          { k: "admission", t: "Adm. No.", title: 1 },
          { k: "gname", t: "Name given", html: (r) => r.gname ? esc(r.gname) + " (Guest)" : '<span class="muted">not given yet</span>' },
          { k: "approved", t: "Shown to others?", html: (r) => !r.gname ? "–" : '<div class="g-act">' + (r.approved
            ? '<span class="pill hi">✓ Approved</span><button class="btn sm" data-g="no|' + esc(r.admission) + '">Hide</button>'
            : '<span class="pill mid">Pending</span><button class="btn sm primary" data-g="ok|' + esc(r.admission) + '">✓ Approve</button>') +
            '<button class="btn sm" data-g="del|' + esc(r.admission) + '">🗑 Ask again</button></div>' },
          { k: "verified", t: "Adm. no. checked?", html: (r) => !r.gname ? "–" : '<div class="g-act">' + (r.verified
            ? '<span class="pill hi">☑ Verified</span><button class="btn sm" data-g="unver|' + esc(r.admission) + '">Undo</button>'
            : '<button class="btn sm" data-g="ver|' + esc(r.admission) + '">☑ Mark verified</button>') + '</div>' }, { k: "section", t: "Section chosen" }, { k: "days", t: "Days done", n: 1 },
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
      const data = mySecs().filter((s) => !sSel || s === sSel).map((s) => {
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
      [st.length, "Students active", "students", { clear: 1 }, "All students"],
      roster.length
        ? [todayRows.filter((r) => listed.has(r.admission)).length + " / " + roster.length, "Listed students did Day " + ld, "attempts", { clear: 1, day: ld }, "Day " + ld + " scores"]
        : [todayRows.length, "Did Day " + ld, "attempts", { clear: 1, day: ld }, "Day " + ld + " scores"],
      [rows.length, "Day attempts", "attempts", { clear: 1 }, "All scores"],
      [pct(sc, tt) + "%", "Average score", "sections", { clear: 1 }, "By section"],
      [Math.max(0, Math.min(currentDay(), DAYS.length)) + " / " + DAYS.length, "Days unlocked", "days", { clear: 1 }, "Day summary"],
    ];
    $("#stats").innerHTML = items.map(([v, l, , , hint], i) =>
      `<button type="button" class="stat-tile t-go" data-i="${i}"><div class="v">${esc(v)}</div><div class="l">${esc(l)}</div><div class="go">${esc(hint)} →</div></button>`).join("");
    $$("#stats .t-go").forEach((b) => (b.onclick = () => { const it = items[Number(b.dataset.i)]; goView(it[2], Object.assign({ scroll: 1 }, it[3])); }));
  }

  function render() {
    renderStats();
    if (view === "charts") { renderCharts(); return; }
    if (view === "compare") { renderCompare(); return; }
    if (view === "usage") { renderUsage(); return; }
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
    if (current.after) current.after(wrap);
  }

  function showStudent(adm) {
    const rs = rows.filter((r) => r.admission === adm).sort((a, b) => a.day - b.day);
    const st = roster.find((s) => s.admission === adm);
    const g = guestOf(adm);
    const name = (st && st.name) || (rs[0] && rs[0].name) || (g ? g.name + " (Guest)" : "Guest");
    const tot = studentTotals(rs)[0];
    const all = studentTotals(rows);
    const rank = tot ? all.findIndex((a) => a.admission === adm) + 1 : null;
    const done = new Set(rs.map((r) => r.day));
    const missed = [];
    for (let n = 1; n <= latestDay(); n++) if (!done.has(n)) missed.push(n);
    const rej = rejRows.filter((r) => r.admission === adm).length;
    openSheet(`
      <h2>${esc(name)}</h2>
      <div class="small muted">Adm. ${esc(adm)}${tot ? " · Section " + esc(tot.section) : ""}</div>
      <div class="p-cards p-cards4" style="margin:14px 0">
        <div class="stat-tile"><div class="v">${tot ? tot.score + "/" + tot.total : "–"}</div><div class="l">Total score</div></div>
        <div class="stat-tile"><div class="v">${tot ? tot.pct + "%" : "–"}</div><div class="l">Average</div></div>
        <div class="stat-tile"><div class="v">${rank ? "#" + rank : "–"}</div><div class="l">Overall rank</div></div>
        <div class="stat-tile"><div class="v">${tot ? fmtTime(tot.timeSec) : "–"}</div><div class="l">Total time</div></div>
      </div>
      ${rs.length > 1 ? '<div class="ch-card" style="margin-top:0"><h3>Score % by day</h3><div class="ch-sub">This student vs the average of their section</div><div id="stuChart"></div></div>' : ""}
      <div class="sd-head"><span>Day</span><span>Score</span><span>Time</span><span>Tries</span></div>
      ${rs.map((r) => `<div class="sd-row"><span>Day ${r.day} <span class="muted">${esc((DAYS[r.day - 1] || {}).topic || "")}</span></span><span>${r.score}/${r.total} ${pill(pct(r.score, r.total))}</span><span>${fmtTime(r.timeSec)}</span><span>${r.attempts || 1}</span></div>`).join("") || '<p class="muted">No attempts yet.</p>'}
      ${missed.length ? `<p class="small" style="margin-top:12px"><strong>Not attempted:</strong> Day ${missed.join(", ")}</p>` : ""}
      <div class="sd-btns">
        <button class="btn primary" type="button" id="reportBtn">📄 Report card</button>
        <button class="btn" type="button" id="histBtn">📜 Attempt history</button>
        <button class="btn" type="button" id="blockBtn">🚫 Blocked history${rej ? " (" + rej + ")" : ""}</button>
      </div>
      <div id="histBox"></div>
      <button class="btn block" type="button" style="margin-top:14px" id="closeSheetBtn">Close</button>`);
    $("#closeSheetBtn").onclick = closeSheet;
    $("#reportBtn").onclick = () => {
      const sec = tot ? tot.section : "", secAvg = {};
      for (let d = 1; d <= latestDay(); d++) { const l = rows.filter((r) => r.day === d && r.section === sec); const s = l.reduce((a, r) => a + r.score, 0), t2 = l.reduce((a, r) => a + r.total, 0); if (t2) secAvg[d] = pct(s, t2); }
      closeSheet();
      Report.open({ name, admission: adm, section: sec, history: rs, days: DAYS, upTo: latestDay(), rank, rankOf: all.length, secAvg: sec ? secAvg : null, forTeacher: true });
    };
    if (rs.length > 1) {
      const sec = tot.section;
      const secAvg = (d) => { const l = rows.filter((r) => r.day === d && r.section === sec); const s = l.reduce((a, r) => a + r.score, 0), t2 = l.reduce((a, r) => a + r.total, 0); return t2 ? pct(s, t2) : null; };
      const days = rs.map((r) => r.day);
      Charts.line($("#stuChart"), { labels: days.map((d) => "D" + d), max: 100, unit: "%", tipLabel: (i) => "Day " + days[i],
        series: [{ name: name.split(" ")[0], values: rs.map((r) => pct(r.score, r.total)) }, { name: "Section " + sec + " avg", values: days.map(secAvg) }] });
    }
    let hist = null;
    async function getHist() {
      if (hist) return hist;
      $("#histBox").innerHTML = '<p class="muted small">Loading…</p>';
      try { hist = await Api.studentHistory(auth(), adm); } catch (e) { $("#histBox").innerHTML = '<p class="form-err">' + esc(e.message) + "</p>"; throw e; }
      return hist;
    }
    $("#histBtn").onclick = async () => {
      const h = await getHist();
      const l = h.log.slice().sort((a, b) => b.time - a.time);
      $("#histBox").innerHTML = `<h3 class="sd-h3">📜 Every attempt (${l.length})</h3>` + (l.map((r) =>
        `<div class="sd-row sd-hist"><span>${fmtDT(r.time)}<br><span class="muted small">Day ${r.day}${r.kind === "adv" ? " · 🚀 Advanced" : ""} · ${esc(r.section)}${r.device ? " · " + esc(r.device) : ""}</span></span><span>${r.score}/${r.total} ${pill(pct(r.score, r.total))}</span><span>${fmtTime(r.timeSec)}</span></div>`).join("") || '<p class="muted small">No attempts recorded.</p>');
      $("#histBox").scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    $("#blockBtn").onclick = async () => {
      const h = await getHist();
      const l = h.rej.slice().sort((a, b) => b.time - a.time);
      $("#histBox").innerHTML = `<h3 class="sd-h3">🚫 Blocked tries (${l.length})</h3>` + (l.map((r) =>
        `<div class="sd-blk"><div><b>${fmtDT(r.time)}</b> <span class="muted small">Day ${r.day || "–"} · ${esc(r.kind || "")} · ${esc(r.action || "")}</span></div>
          <div class="small">${esc(r.reason)}</div>
          ${r.score != null ? `<div class="small muted">Claimed ${r.score}/${r.total}${r.timeSec != null ? " in " + fmtTime(r.timeSec) : ""}${r.serverSec != null ? " (server saw " + fmtTime(r.serverSec) + ")" : ""}</div>` : ""}</div>`).join("") || '<p class="muted small">Never blocked. 👍</p>');
      $("#histBox").scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
  }

  // ---------- charts tab ----------
  function renderCharts() {
    $("#viewNote").textContent = "Charts follow the section filter. Tap or hover a bar/point for exact numbers.";
    const s = $("#fSection").value;
    const list = rows.filter((r) => !s || r.section === s);
    const ld = latestDay();
    const days = DAYS.filter((d) => d.day <= ld).map((d) => d.day);
    const byDay = (d) => list.filter((r) => r.day === d);
    const avg = (l) => { const a = l.reduce((x, r) => x + r.score, 0), b = l.reduce((x, r) => x + r.total, 0); return b ? pct(a, b) : null; };
    const secs = mySecs();
    const secStats = secs.map((x) => { const l = rows.filter((r) => r.section === x); return { label: x, value: avg(l) || 0, note: new Set(l.map((r) => r.admission)).size + " students" }; })
      .sort((a, b) => b.value - a.value);
    const st = studentTotals(list);
    const buckets = [0, 0, 0, 0, 0];
    st.forEach((a) => buckets[Math.min(4, Math.floor(a.pct / 20))]++);
    const hard = questions.filter((q) => q.asked >= 3).map((q) => ({ id: q.id, p: pct(q.correct, q.asked), n: q.asked })).sort((a, b) => a.p - b.p).slice(0, 10);
    const top = st.slice(0, 10);
    $("#tableWrap").innerHTML = `
      <div class="ch-grid2">
        <div class="ch-card"><h3>👥 Students who attempted, by day</h3><div class="ch-sub">${s ? "Section " + esc(s) : "All your sections"}${roster.length && !s ? " · roster " + roster.length : ""}</div><div id="chPart"></div></div>
        <div class="ch-card"><h3>📈 Average score % by day</h3><div class="ch-sub">${s ? "Section " + esc(s) + " vs all your sections" : "All your sections"}</div><div id="chAvg"></div></div>
        <div class="ch-card"><h3>🏫 Section comparison</h3><div class="ch-sub">Average score % over all days</div><div id="chSec"></div></div>
        <div class="ch-card"><h3>🎯 Students by average %</h3><div class="ch-sub">How many students fall in each score band</div><div id="chDist"></div></div>
        <div class="ch-card"><h3>❓ Hardest questions</h3><div class="ch-sub">Lowest % answered correctly (asked 3+ times, whole school). Tap a row to open it.</div><div id="chHard"></div></div>
        <div class="ch-card"><h3>🏆 Top 10 students</h3><div class="ch-sub">Average % over all days attempted</div><div id="chTop"></div></div>
      </div>`;
    Charts.bars($("#chPart"), { labels: days.map((d) => "D" + d), values: days.map((d) => new Set(byDay(d).map((r) => r.admission)).size), name: "Students", tipLabel: (i) => "Day " + days[i] + " – " + DAYS[days[i] - 1].topic });
    const series = [{ name: s ? "Section " + s : "All sections", values: days.map((d) => avg(byDay(d))) }];
    if (s) series.push({ name: "All your sections", values: days.map((d) => avg(rows.filter((r) => r.day === d && secs.includes(r.section)))) });
    Charts.line($("#chAvg"), { labels: days.map((d) => "D" + d), series, max: 100, unit: "%", tipLabel: (i) => "Day " + days[i] + " – " + DAYS[days[i] - 1].topic });
    Charts.hbars($("#chSec"), { items: secStats.map((x) => Object.assign(x, { color: x.label === s ? 2 : 1 })), max: 100, unit: "%" });
    Charts.bars($("#chDist"), { labels: ["0–19", "20–39", "40–59", "60–79", "80–100"], values: buckets, name: "Students", color: 3, tipLabel: (i) => ["0–19", "20–39", "40–59", "60–79", "80–100"][i] + "%" });
    if (hard.length) {
      Charts.hbars($("#chHard"), { items: hard.map((h) => ({ label: "D" + BY_ID[h.id].day + " · " + BY_ID[h.id].q.split("\n")[0].slice(0, 60), value: h.p, note: h.n + " asked", color: 2 })), max: 100, unit: "%" });
      $$("#chHard .ch-hrow").forEach((r, i) => { r.classList.add("click"); r.onclick = () => showQuestion(hard[i].id); });
    } else $("#chHard").innerHTML = '<p class="muted small">Not enough answers yet.</p>';
    if (top.length) {
      Charts.hbars($("#chTop"), { items: top.map((a) => ({ label: (a.name ? a.name : "Guest " + a.admission), value: a.pct, note: a.days + " days" })), max: 100, unit: "%" });
      $$("#chTop .ch-hrow").forEach((r, i) => { r.classList.add("click"); r.onclick = () => showStudent(top[i].admission); });
    } else $("#chTop").innerHTML = '<p class="muted small">No scores yet.</p>';
  }

  // ---------- compare tab ----------
  // Teacher: their sections. HOD: + teachers. Wing Head: + subjects. Admin: + schools.
  const CMP_MAX = 6;
  let cmpBy = null;
  function cmpGroups() {
    const role = (me && me.role) || "Teacher", g = [{ v: "sections", t: "Sections" }];
    if (role !== "Teacher" && staff.length) g.push({ v: "teachers", t: "Teachers" });
    if (role === "Wing Head" || role === "Admin") g.push({ v: "subjects", t: "Subjects" });
    if (role === "Admin") g.push({ v: "schools", t: "Schools" });
    return g;
  }
  function cmpItems(by) {
    if (by === "teachers") return staff.map((t) => ({ v: t.id, t: t.name + " (" + t.sections.join(", ") + ")", short: t.name,
      match: (r) => t.sections.includes(r.section) && (!r.school || r.school === t.school) }));
    if (by === "subjects") return [{ v: subject, t: subject, short: subject, match: () => true }];
    if (by === "schools") {
      const set = new Set(rows.map((r) => r.school).concat(roster.map((r) => r.school)).filter(Boolean));
      if (me && me.school) set.add(me.school);
      return [...set].sort().map((x) => ({ v: x, t: x, short: x, match: (r) => (r.school || me.school) === x }));
    }
    return mySecs().map((x) => ({ v: x, t: "Section " + x, short: x, match: (r) => r.section === x }));
  }
  function renderCompare() {
    const groups = cmpGroups();
    if (!cmpBy || !groups.some((g) => g.v === cmpBy)) { cmpBy = groups[0].v; ndSel.cmp = null; }
    const items = cmpItems(cmpBy);
    if (!ndSel.cmp) ndSel.cmp = new Set(items.slice(0, 4).map((i) => i.v));
    $("#viewNote").textContent = "Pick what to compare and tick up to " + CMP_MAX + " items. Tap or hover a point for exact numbers.";
    $("#tableWrap").innerHTML = `
      <div class="cmp-tools">
        <select id="cmpBy" aria-label="Compare by">${groups.map((g) => `<option value="${g.v}"${g.v === cmpBy ? " selected" : ""}>Compare ${g.t.toLowerCase()}</option>`).join("")}</select>
        <div class="ms" id="msCmp"></div>
      </div>
      <div id="cmpBody"></div>`;
    $("#cmpBy").onchange = () => { cmpBy = $("#cmpBy").value; ndSel.cmp = null; renderCompare(); };
    multiSelect($("#msCmp"), "✔", items, "cmp", drawCompare);
    drawCompare();
  }
  function drawCompare() {
    const items = cmpItems(cmpBy), picked = items.filter((i) => ndSel.cmp.has(i.v));
    const body = $("#cmpBody");
    if (!picked.length) { body.innerHTML = '<p class="muted small">Tick at least one item above.</p>'; return; }
    const show = picked.slice(0, CMP_MAX);
    const ld = latestDay(), days = DAYS.filter((d) => d.day <= ld).map((d) => d.day);
    const avg = (l) => { const a = l.reduce((x, r) => x + r.score, 0), b = l.reduce((x, r) => x + r.total, 0); return b ? pct(a, b) : null; };
    const stats = show.map((it, i) => {
      const l = rows.filter(it.match), studs = new Set(l.map((r) => r.admission));
      return { it, i, l, avg: avg(l), students: studs.size, attempts: l.length,
        time: l.length ? l.reduce((x, r) => x + (r.timeSec || 0), 0) / l.length : 0 };
    });
    body.innerHTML = `
      ${picked.length > CMP_MAX ? `<p class="small muted">Showing the first ${CMP_MAX} of ${picked.length} ticked. Untick some to see others.</p>` : ""}
      <div class="ch-grid2">
        <div class="ch-card"><h3>📈 Average score % by day</h3><div class="ch-sub">Each line is one ${esc(cmpBy.replace(/s$/, ""))}</div><div id="cmpLine"></div></div>
        <div class="ch-card"><h3>👥 Students who attempted, by day</h3><div class="ch-sub">How many different students practised each day</div><div id="cmpPart"></div></div>
        <div class="ch-card"><h3>🏁 Overall average %</h3><div class="ch-sub">All days so far</div><div id="cmpBar"></div></div>
      </div>
      <div class="table-wrap"><table class="t-table"><thead><tr><th>${esc(cmpBy.replace(/^./, (c) => c.toUpperCase()).replace(/s$/, ""))}</th><th>Students</th><th>Attempts</th><th>Avg %</th><th>Avg time</th></tr></thead>
        <tbody>${stats.map((x) => `<tr><td><i class="ch-key sw k${x.i + 1}"></i>${esc(x.it.t)}</td><td>${x.students}</td><td>${x.attempts}</td><td>${x.avg == null ? "–" : pill(x.avg)}</td><td>${fmtTime(x.time)}</td></tr>`).join("")}</tbody></table></div>`;
    const tip = (i) => "Day " + days[i] + " – " + DAYS[days[i] - 1].topic, labels = days.map((d) => "D" + d);
    Charts.line($("#cmpLine"), { labels, max: 100, unit: "%", tipLabel: tip,
      series: stats.map((x) => ({ name: x.it.short || x.it.t, values: days.map((d) => avg(x.l.filter((r) => r.day === d))) })) });
    Charts.line($("#cmpPart"), { labels, tipLabel: tip,
      series: stats.map((x) => ({ name: x.it.short || x.it.t, values: days.map((d) => new Set(x.l.filter((r) => r.day === d).map((r) => r.admission)).size) })) });
    Charts.hbars($("#cmpBar"), { items: stats.map((x) => ({ label: x.it.short || x.it.t, value: x.avg || 0, note: x.students + " students", color: x.i + 1 })), max: 100, unit: "%" });
  }

  // ---------- usage tab (Admin) ----------
  // Google's limits as published (they can change): see developers.google.com/apps-script/guides/services/quotas
  const LIMITS = { concurrent: 30, fetchDay: 20000, fetchDayWs: 100000, triggerMin: 90, cells: 10000000 };
  let usage = null, usageAt = 0, usageDay = null;
  async function renderUsage(force) {
    $("#viewNote").textContent = "Admin only. How hard the app is working, from the server's own counters. Numbers under very heavy load are approximate.";
    const wrap = $("#tableWrap");
    if (!usage || force || Date.now() - usageAt > 120000) {
      wrap.innerHTML = '<p class="muted">Loading usage…</p>';
      try { usage = await Api.usage(auth()); usageAt = Date.now(); }
      catch (e) { wrap.innerHTML = '<p class="form-err">' + esc(e.message) + "</p>"; return; }
      if (view !== "usage") return;
    }
    const U = usage, all = U.rows.filter((r) => r.action !== "(hour total)"), tot = U.rows.filter((r) => r.action === "(hour total)");
    const dates = [...new Set(U.rows.map((r) => r.date))].sort();
    if (!usageDay || !dates.includes(usageDay)) usageDay = dates.includes(U.today) ? U.today : dates[dates.length - 1] || U.today;
    const D = usageDay, isToday = D === U.today;
    const dayTot = tot.filter((r) => r.date === D), dayAll = all.filter((r) => r.date === D);
    const sum = (l, k) => l.reduce((a, r) => a + (r[k] || 0), 0);
    const req = sum(dayTot, "n"), errs = sum(dayTot, "e"), cf = sum(dayTot, "cf"), push = sum(dayTot, "push");
    const avgMs = req ? Math.round(dayTot.reduce((a, r) => a + r.avg * r.n, 0) / req) : 0;
    const peak = dayTot.reduce((b, r) => (r.pm > b.pm ? r : b), { pm: 0, hour: null });
    // Little's law: requests in the busiest minute × average seconds each ÷ 60 ≈ how many ran at the same moment.
    const conc = dayTot.reduce((m, r) => Math.max(m, (r.pm * r.avg) / 60000), 0);
    const concTxt = conc < 1 ? "< 1" : conc.toFixed(1);
    const rem = dayAll.filter((r) => r.action === "reminders"), remMin = rem.reduce((a, r) => a + r.avg * r.n, 0) / 60000;
    const cells = U.tabs.reduce((a, t) => a + t.cells, 0);
    const hb = (v, lim) => { const p = (v / lim) * 100, [c, t] = p >= 80 ? ["lo", "High"] : p >= 50 ? ["mid", "Watch"] : ["hi", "OK"]; return `<span class="pill ${c}">${t} · ${p < 1 && p > 0 ? "<1" : Math.round(p)}%</span>`; };
    const hours = []; for (let h = 0; h <= (isToday ? U.hour : 23); h++) hours.push(h);
    const byH = (h) => dayTot.find((r) => r.hour === h) || { n: 0, avg: 0, pm: 0 };
    const acts = {};
    dayAll.forEach((r) => { const a = acts[r.action] || (acts[r.action] = { n: 0, ms: 0, mx: 0, e: 0 }); a.n += r.n; a.ms += r.avg * r.n; a.mx = Math.max(a.mx, r.mx); a.e += r.e; });
    const actRows = Object.entries(acts).sort((a, b) => b[1].n - a[1].n);
    const slowest = Math.max(0, ...actRows.map(([, a]) => a.mx));
    const NAMES = { start: "Start quiz", submit: "Submit quiz", summary: "Leaderboard / my scores", lookup: "Login: admission no.", slogin: "Login: student password",
      tlogin: "Login: staff", teacher: "Teacher dashboard", live: "Live counter", pyq: "Past questions", setGuestName: "Guest name", approveGuest: "Guest approve / verify",
      subscribe: "Turn on reminders", remindNow: "Send reminders now", studentHistory: "Student history", usage: "This usage panel", reminders: "Reminder pushes (auto)", "?": "Unknown / bad request" };
    const fmtMs = (ms) => (ms >= 1000 ? (ms / 1000).toFixed(1) + " s" : Math.round(ms) + " ms");
    const n0 = (v) => Number(v || 0).toLocaleString("en-IN");
    const dayName = (d) => (d === U.today ? "Today" : new Date(d + "T00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }));
    wrap.innerHTML = `
      <div class="cmp-tools">
        <select id="usageDay" aria-label="Day">${(dates.length ? dates.slice().reverse() : [U.today]).map((d) => `<option value="${d}"${d === D ? " selected" : ""}>${dayName(d)}</option>`).join("")}</select>
        <button class="btn sm" type="button" id="usageRefresh">↻ Refresh</button>
      </div>
      <div class="p-cards p-cards4" style="margin:4px 0 10px">
        <div class="stat-tile"><div class="v">${n0(req)}</div><div class="l">Requests</div></div>
        <div class="stat-tile"><div class="v">${n0(peak.pm)}</div><div class="l">Busiest minute${peak.hour != null && peak.pm ? " (" + peak.hour + ":00 hr)" : ""}</div></div>
        <div class="stat-tile"><div class="v">${concTxt}</div><div class="l">At the same moment (limit ≈ ${LIMITS.concurrent})</div></div>
        <div class="stat-tile"><div class="v">${fmtMs(avgMs)}</div><div class="l">Average reply time</div></div>
        <div class="stat-tile"><div class="v">${n0(errs)}</div><div class="l">Error replies</div></div>
        <div class="stat-tile"><div class="v">${n0(cf)}</div><div class="l">Failed on phones</div></div>
        <div class="stat-tile"><div class="v">${n0(push)}</div><div class="l">Push messages</div></div>
        <div class="stat-tile"><div class="v">${(cells / 1e6).toFixed(2)}M</div><div class="l">Sheet cells (limit 10M)</div></div>
      </div>
      <div class="ch-grid2">
        <div class="ch-card"><h3>⏱ Requests by hour</h3><div class="ch-sub">${isToday ? "Today so far" : esc(dayName(D))}</div><div id="uHour"></div></div>
        <div class="ch-card"><h3>🔥 Busiest minute in each hour</h3><div class="ch-sub">Requests in that one minute</div><div id="uPeak"></div></div>
        <div class="ch-card"><h3>📅 Requests per day</h3><div class="ch-sub">Last ${dates.length || 1} day${dates.length === 1 ? "" : "s"}</div><div id="uDays"></div></div>
        <div class="ch-card"><h3>🐢 Average reply time per day</h3><div class="ch-sub">Seconds; slower days mean the sheet is busy or large</div><div id="uSpeed"></div></div>
      </div>
      <h3 class="sd-h3">🚦 Google limits</h3>
      <div class="table-wrap"><table class="t-table"><thead><tr><th>Limit</th><th>Google's limit</th><th>${isToday ? "Today" : "This day"}</th><th>Status</th></tr></thead><tbody>
        <tr><td class="title">Requests running at the same moment</td><td data-label="Google's limit">about ${LIMITS.concurrent}</td><td data-label="Used">≈ ${concTxt} at peak</td><td data-label="Status">${hb(conc, LIMITS.concurrent)}</td></tr>
        <tr><td class="title">Outgoing web calls per day (push)</td><td data-label="Google's limit">${n0(LIMITS.fetchDay)} (Gmail) · ${n0(LIMITS.fetchDayWs)} (Workspace)</td><td data-label="Used">${n0(push)}</td><td data-label="Status">${hb(push, LIMITS.fetchDay)}</td></tr>
        <tr><td class="title">Scheduled-run time per day</td><td data-label="Google's limit">${LIMITS.triggerMin} min (Gmail) · 6 h (Workspace)</td><td data-label="Used">${remMin.toFixed(1)} min</td><td data-label="Status">${hb(remMin, LIMITS.triggerMin)}</td></tr>
        <tr><td class="title">Spreadsheet cells</td><td data-label="Google's limit">10,000,000</td><td data-label="Used">${n0(cells)}</td><td data-label="Status">${hb(cells, LIMITS.cells)}</td></tr>
        <tr><td class="title">Time per request</td><td data-label="Google's limit">6 minutes</td><td data-label="Used">slowest ${fmtMs(slowest)}</td><td data-label="Status">${hb(slowest, 360000)}</td></tr>
      </tbody></table></div>
      <h3 class="sd-h3">📋 By request type</h3>
      <div class="table-wrap"><table class="t-table"><thead><tr><th>Request</th><th>Count</th><th>Average</th><th>Slowest</th><th>Errors</th></tr></thead><tbody>
        ${actRows.map(([a, x]) => `<tr><td class="title">${esc(NAMES[a] || a)}</td><td data-label="Count">${n0(x.n)}</td><td data-label="Average">${fmtMs(x.ms / Math.max(1, x.n))}</td><td data-label="Slowest">${fmtMs(x.mx)}</td><td data-label="Errors">${n0(x.e)}</td></tr>`).join("") || '<tr><td class="muted">No requests recorded yet.</td></tr>'}
      </tbody></table></div>
      <div class="ch-card"><h3>🗂 Sheet size by tab</h3><div class="ch-sub">Cells (rows × columns the tab has, including empty ones)</div><div id="uTabs"></div></div>
      <p class="small muted" style="margin-top:12px">"Error replies" include normal refusals such as a wrong password. "Failed on phones" are requests that never got an answer (server busy or network drop); phones report them with their next request. "At the same moment" is estimated from the busiest minute and the average reply time. Scheduled jobs: ${esc(U.triggers.join(", ") || "none")}. Details are saved hour by hour in the <b>Usage</b> tab of the Google Sheet.</p>`;
    $("#usageDay").onchange = () => { usageDay = $("#usageDay").value; renderUsage(); };
    $("#usageRefresh").onclick = () => renderUsage(true);
    const tip = (i) => hours[i] + ":00–" + hours[i] + ":59";
    Charts.bars($("#uHour"), { labels: hours.map(String), values: hours.map((h) => byH(h).n), name: "Requests", tipLabel: tip });
    Charts.bars($("#uPeak"), { labels: hours.map(String), values: hours.map((h) => byH(h).pm), name: "Busiest minute", color: 2, tipLabel: tip });
    const perDay = dates.map((d) => tot.filter((r) => r.date === d)), dl = dates.map((d) => d.slice(8) + "/" + d.slice(5, 7));
    Charts.line($("#uDays"), { labels: dl, series: [{ name: "Requests", values: perDay.map((l) => sum(l, "n")) }] });
    Charts.line($("#uSpeed"), { labels: dl, unit: "s", series: [{ name: "Average reply", values: perDay.map((l) => { const n = sum(l, "n"); return n ? Math.round(l.reduce((a, r) => a + r.avg * r.n, 0) / n / 100) / 10 : null; }) }] });
    Charts.hbars($("#uTabs"), { items: U.tabs.slice().sort((a, b) => b.cells - a.cells).map((t) => ({ label: t.name, value: t.cells, note: t.rows + " rows" })) });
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

  try { me = JSON.parse(ss.get("ailms_auth") || "null"); } catch (e) { me = null; }
  if (me && me.auth) open_().catch((e) => { me = null; $("#pinErr").textContent = e.message; });
})();
