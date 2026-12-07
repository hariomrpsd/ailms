// Student report card: a printable, shareable progress report built on the phone from data the page already has.
// Report.open({ name, admission, section, history: [{day, score, total, timeSec}], days: DAYS, upTo, rank, rankOf, secAvg: {day: %}, forTeacher })
const Report = (function () {
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const fmtTime = (s) => { s = Math.round(s || 0); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + "h " + (m % 60) + "m" : m + "m " + (s % 60) + "s"; };
  const level = (p) => (p == null ? ["–", ""] : p >= 80 ? ["Strong", "hi"] : p >= 60 ? ["Good", "mid"] : ["Needs practice", "lo"]);
  const unitName = (u) => String(u || "").replace(/^Unit \d+:\s*/, "");

  function build(o) {
    const upTo = Math.max(0, Math.min(o.upTo || 0, o.days.length));
    const H = {};
    (o.history || []).forEach((r) => { if (r && r.day <= upTo) H[r.day] = r; });
    const open = o.days.slice(0, upTo);
    const done = open.filter((d) => H[d.day]);
    const score = done.reduce((a, d) => a + H[d.day].score, 0), total = done.reduce((a, d) => a + H[d.day].total, 0);
    const time = done.reduce((a, d) => a + (H[d.day].timeSec || 0), 0);
    const avg = total ? pct(score, total) : null;
    // Units (topic days only) + one row for revision days, in course order.
    const groups = [];
    open.forEach((d) => {
      const key = d.kind === "rev" ? "Revision days" : unitName(d.unit);
      let g = groups.find((x) => x.key === key);
      if (!g) groups.push((g = { key, days: [], s: 0, t: 0, n: 0 }));
      g.days.push(d.day);
      if (H[d.day]) { g.s += H[d.day].score; g.t += H[d.day].total; g.n++; }
    });
    groups.sort((a, b) => (a.key === "Revision days") - (b.key === "Revision days"));
    const topicDone = done.filter((d) => d.kind !== "rev").map((d) => ({ d, p: pct(H[d.day].score, H[d.day].total) }));
    const best = topicDone.slice().sort((a, b) => b.p - a.p || a.d.day - b.d.day).filter((x) => x.p >= 70).slice(0, 3);
    const weak = topicDone.slice().sort((a, b) => a.p - b.p || a.d.day - b.d.day).filter((x) => x.p < 70).slice(0, 3);
    const missed = open.filter((d) => !H[d.day]).map((d) => d.day);
    const unitRows = groups.filter((g) => g.key !== "Revision days" && g.n);
    const strongU = unitRows.slice().sort((a, b) => pct(b.s, b.t) - pct(a.s, a.t))[0];
    const weakU = unitRows.slice().sort((a, b) => pct(a.s, a.t) - pct(b.s, b.t))[0];

    // Plain-language remarks.
    const R = [];
    if (!upTo) R.push("The course has not started yet.");
    else if (!done.length) R.push("No days attempted yet. Starting today's quiz is the best first step.");
    else {
      const att = pct(done.length, upTo);
      R.push(`Practised ${done.length} of ${upTo} days (${att}%)` + (att >= 90 ? ": excellent regularity." : att >= 70 ? ": good, try not to miss days." : ": try to practise every day."));
      R.push(`Average score ${avg}%` + (avg >= 80 ? ", a strong result." : avg >= 60 ? ", a good base to build on." : ", revise the topics below before moving on."));
      if (strongU && weakU && strongU !== weakU && pct(weakU.s, weakU.t) < pct(strongU.s, strongU.t)) R.push(`Strongest unit: ${strongU.key}. Needs most practice: ${weakU.key}.`);
      if (missed.length) R.push(`Missed ${missed.length} day${missed.length > 1 ? "s" : ""}: they can still be done from the home screen.`);
    }

    const tiles = [
      [done.length + "/" + upTo, "Days done"],
      [avg == null ? "–" : avg + "%", "Average"],
      [score + "/" + total, "Total score"],
      [o.rank ? "#" + o.rank + (o.rankOf ? " of " + o.rankOf : "") : "–", "Overall rank"],
    ];
    const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const html = `
      <div class="rc-head">
        <img src="icons/logo-128.png" alt="" class="rc-logo">
        <div><div class="rc-school">${esc((typeof CONFIG !== "undefined" && CONFIG.SCHOOL_NAME) || "")}</div>
          <h2 class="rc-title">Progress Report · AI (417) Class X</h2>
          <div class="small muted">${esc(today)} · Days 1–${upTo} of ${o.days.length}</div></div>
      </div>
      <div class="rc-who"><div><span class="muted small">Student</span><b>${esc(o.name || "Student")}</b></div>
        <div><span class="muted small">Adm. no.</span><b>${esc(o.admission)}</b></div>
        <div><span class="muted small">Section</span><b>${esc(o.section || "–")}</b></div></div>
      <div class="p-cards p-cards4 rc-tiles">${tiles.map(([v, l]) => `<div class="stat-tile"><div class="v">${esc(v)}</div><div class="l">${l}</div></div>`).join("")}</div>
      <div class="rc-sec"><h3>📝 Summary</h3><ul class="rc-remarks">${R.map((x) => "<li>" + esc(x) + "</li>").join("")}</ul></div>
      ${done.length > 1 ? `<div class="rc-sec"><h3>📈 Score % by day</h3><div class="small muted">${o.secAvg ? "Compared with the section average" : ""}</div><div id="rcChart"></div></div>` : ""}
      ${groups.length ? `<div class="rc-sec"><h3>📚 By unit</h3><div class="table-wrap"><table class="t-table rc-table">
        <thead><tr><th>Unit</th><th>Days done</th><th>Average</th><th>Level</th></tr></thead>
        <tbody>${groups.map((g) => { const p = g.t ? pct(g.s, g.t) : null, [lv, c] = level(p);
          return `<tr><td class="title">${esc(g.key)}</td><td data-label="Days done">${g.n}/${g.days.length}</td><td data-label="Average">${p == null ? "–" : p + "%"}</td><td data-label="Level">${c ? `<span class="pill ${c}">${lv}</span>` : "–"}</td></tr>`; }).join("")}</tbody></table></div></div>` : ""}
      ${topicDone.length ? `<div class="rc-sec rc-two">
        <div><h3>⭐ Best topics</h3>${best.length ? "" : '<p class="small muted">No topic at 70% or more yet.</p>'}${best.map((x) => `<div class="rc-item"><span>Day ${x.d.day} · ${esc(x.d.topic)}</span><b>${x.p}%</b></div>`).join("")}</div>
        <div><h3>🎯 Practise again</h3>${weak.length ? weak.map((x) => `<div class="rc-item"><span>Day ${x.d.day} · ${esc(x.d.topic)}</span><b>${x.p}%</b></div>`).join("") : '<p class="small muted">Every topic is 70% or more. Well done!</p>'}</div></div>` : ""}
      ${missed.length ? `<div class="rc-sec"><h3>⏳ Not attempted</h3><p class="small">Day ${missed.join(", ")}</p></div>` : ""}
      <div class="rc-sec small muted">Total practice time: ${fmtTime(time)}. Scores are the latest attempt of each day. Generated by the AI Daily Practice app.</div>
      ${o.forTeacher ? '<div class="rc-sign"><span>Class teacher</span><span>Parent</span></div>' : ""}`;
    const share = [`${o.name || "Student"} (Adm. ${o.admission}) · AI (417) progress, ${today}`,
      `Days done: ${done.length}/${upTo} · Average: ${avg == null ? "–" : avg + "%"} · Score: ${score}/${total}` + (o.rank ? ` · Rank #${o.rank}` : "")]
      .concat(R).join("\n");
    return { html, share, chart: done.length > 1 ? { labels: done.map((d) => "D" + d.day), days: done.map((d) => d.day), mine: done.map((d) => pct(H[d.day].score, H[d.day].total)) } : null };
  }

  function close() {
    const el = document.getElementById("rcOverlay");
    if (el) el.remove();
    document.body.classList.remove("rc-open");
  }

  function open(o) {
    close();
    const r = build(o);
    const el = document.createElement("div");
    el.id = "rcOverlay";
    el.className = "rc-overlay";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Progress report");
    el.innerHTML = `<div class="rc-bar no-print">
        <button class="btn sm" type="button" data-rc="close">← Back</button>
        <span class="rc-bar-actions"><button class="btn sm" type="button" data-rc="share">📤 Share</button>
        <button class="btn sm primary" type="button" data-rc="print">🖨 Print / PDF</button></span></div>
      <div class="rc-page card">${r.html}</div>`;
    document.body.append(el);
    document.body.classList.add("rc-open");
    el.scrollTop = 0;
    if (r.chart && typeof Charts !== "undefined") {
      const series = [{ name: (o.name || "Student").split(" ")[0], values: r.chart.mine }];
      if (o.secAvg) series.push({ name: "Section " + o.section + " avg", values: r.chart.days.map((d) => (o.secAvg[d] == null ? null : o.secAvg[d])) });
      Charts.line(el.querySelector("#rcChart"), { labels: r.chart.labels, series, max: 100, unit: "%", tipLabel: (i) => "Day " + r.chart.days[i] + " – " + (o.days[r.chart.days[i] - 1] || {}).topic });
    }
    el.querySelector('[data-rc="close"]').onclick = close;
    el.querySelector('[data-rc="print"]').onclick = () => window.print();
    el.querySelector('[data-rc="share"]').onclick = async (e) => {
      const b = e.currentTarget;
      try {
        if (navigator.share) { await navigator.share({ title: "Progress report", text: r.share }); return; }
        await navigator.clipboard.writeText(r.share);
        b.textContent = "✓ Copied";
      } catch (err) { if (err && err.name !== "AbortError") b.textContent = "Couldn't share"; }
      setTimeout(() => (b.textContent = "📤 Share"), 2000);
    };
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  return { open, close, build };
})();
