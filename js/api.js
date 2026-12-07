// Talks to the Google Apps Script backend. If CONFIG.API_URL is empty,
// a local "demo" backend (browser storage) is used instead so the site
// can be tried without any setup.

function shortName(full) {
  if (!full) return "";
  const w = String(full).trim().split(/\s+/);
  return w.length === 1 ? w[0] : w[0] + " " + w[w.length - 1].charAt(0).toUpperCase() + ".";
}

// ---- Shared ranking logic (mirrors apps-script/Code.gs) ----
const Ranking = (() => {
  function byRank(a, b) {
    return b.score - a.score || a.timeSec - b.timeSec || String(a.admission).localeCompare(String(b.admission));
  }
  function board(list, sections, top, me) {
    list = list.slice().sort(byRank);
    const res = { overall: list.slice(0, top), bySection: {}, me: null };
    const secRank = {};
    sections.forEach((s) => (res.bySection[s] = []));
    list.forEach((r, i) => {
      const s = r.section;
      secRank[s] = (secRank[s] || 0) + 1;
      if (res.bySection[s] && res.bySection[s].length < top) res.bySection[s].push(r);
      if (me && r.admission === me) res.me = Object.assign({}, r, { rank: i + 1, of: list.length, sectionRank: secRank[s] });
    });
    return res;
  }
  // rows: {admission, section, day, score, total, timeSec, updated(ms)}; names: {ADM: full name}
  function summary(rows, admission, day, sections, top, names) {
    admission = String(admission || "").trim().toUpperCase();
    const nm = (a) => (/\(Guest\)$/.test(names[a] || "") ? names[a] : shortName(names[a]));
    const history = rows.filter((r) => r.admission === admission)
      .map((r) => ({ day: r.day, score: r.score, total: r.total, timeSec: r.timeSec, updated: r.updated }));
    const daily = board(
      rows.filter((r) => r.day === day).map((r) => ({
        admission: r.admission, name: nm(r.admission), section: r.section, score: r.score, total: r.total, timeSec: r.timeSec,
      })), sections, top, admission);
    const agg = {};
    rows.forEach((r) => {
      let a = agg[r.admission];
      if (!a) a = agg[r.admission] = { admission: r.admission, section: r.section, score: 0, total: 0, timeSec: 0, days: 0, _u: 0 };
      a.score += r.score; a.total += r.total; a.timeSec += r.timeSec; a.days += 1;
      if (r.updated >= a._u) { a._u = r.updated; a.section = r.section; }
    });
    const cumulative = board(Object.values(agg).map((a) => ({
      admission: a.admission, name: nm(a.admission), section: a.section, score: a.score, total: a.total, timeSec: a.timeSec, days: a.days,
    })), sections, top, admission);
    const mySec = (cumulative.me && cumulative.me.section) || "";
    return { name: names[admission] || "", history, daily: pub(daily, (daily.me && daily.me.section) || mySec), cumulative: pub(cumulative, mySec) };
  }
  // What a student may see: names (or "Guest") and scores only, never admission numbers; overall + own section only.
  function pub(b, sec) {
    const meAdm = b.me ? b.me.admission : "";
    const f = (r) => ({ name: r.name || "Guest", section: r.section, score: r.score, total: r.total, timeSec: r.timeSec, days: r.days, me: r.admission === meAdm });
    const bySection = {};
    if (sec && b.bySection[sec]) bySection[sec] = b.bySection[sec].map(f);
    const me = b.me ? Object.assign({}, b.me) : null;
    if (me) delete me.admission;
    return { overall: b.overall.map(f), bySection, me };
  }
  return { summary };
})();

// ---- Demo backend (browser only) ----
const DemoBackend = (() => {
  const KEY = "ailms_demo_rows", QKEY = "ailms_demo_q", AKEY = "ailms_demo_adv", GKEY = "ailms_demo_guests";
  const loadG = () => { try { return JSON.parse(localStorage.getItem(GKEY)) || {}; } catch (e) { return {}; } };
  // A few made-up names so demo mode shows the welcome/name features.
  const NAMES = { "12345": "Demo Student", "555": "Aarav Sharma", "777": "Diya Verma", "888": "Kabir Singh", "999": "Ishita Rao" };
  // Demo passwords: student 777 has password "pass"; teachers use IDs like the Teachers sheet seed, password "demo".
  const SPW = { "777": "pass" };
  // Demo staff: Emp ID: [name, sections, username (mobile), role]. Password "demo" for all.
  const TEACHERS = { T001: ["Teacher One", "A1,A2,A3", "9000000001", "Teacher"], T002: ["Teacher Two", "A4,A5,A6", "9000000002", "Teacher"],
    T003: ["Teacher Three", "A7,A8", "9000000003", "Teacher"], T004: ["Teacher Four", "ALPHA-1,ALPHA-2,ALPHA-3", "9000000004", "Teacher"],
    T005: ["Teacher Five", "F1,F2,F3", "9000000005", "Teacher"], H001: ["HOD", "ALL", "9000000006", "HOD"],
    W001: ["Wing Head", "ALL", "9000000007", "Wing Head"], A001: ["Admin", "ALL", "9000000008", "Admin"] };
  const LKEY = "ailms_demo_log", TKEY = "ailms_demo_tokens";
  const loadT = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || {}; } catch (e) { return {}; } };
  function tMe(p) {
    const id = String(p.auth || "").replace(/^demo\./, "");
    if (id === "ADMIN" || String(p.pin) === "1234") return { id: "ADMIN", name: "Admin", role: "Admin", all: true, sections: CONFIG.SECTIONS, subjects: ["AI-417"] };
    const t = TEACHERS[id];
    if (!t) throw new Error("LOGIN_REQUIRED");
    const all = t[1] === "ALL";
    return { id, name: t[0], role: t[3], all, sections: all ? CONFIG.SECTIONS : t[1].split(","), subjects: ["AI-417"], pairs: all ? [] : t[1].split(",").map((s) => s + ":AI-417") };
  }
  function sCheck(p) { const a = String(p.admission).trim().toUpperCase(); if (SPW[a] && p.skey !== "demo." + a) throw new Error("PASSWORD_REQUIRED"); }
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) || (k === QKEY ? {} : []); } catch (e) { return k === QKEY ? {} : []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  async function handle(p) {
    await new Promise((r) => setTimeout(r, 300));
    const rows = load(KEY);
    if (p.action === "lookup") {
      const a = String(p.admission).trim().toUpperCase();
      const g = loadG()[a];
      return { admission: a, found: !!NAMES[a], guest: !NAMES[a], name: NAMES[a] || (g ? g.name : ""), short: shortName(NAMES[a] || (g ? g.name : "")), needPassword: !!SPW[a] };
    }
    if (p.action === "slogin") {
      const a = String(p.admission).trim().toUpperCase();
      if (!SPW[a] || p.password !== SPW[a]) throw new Error("Wrong password");
      return { ok: true, skey: "demo." + a };
    }
    if (p.action === "tlogin") {
      let u = String(p.user || p.emp || "").replace(/[\s\-().]/g, "").toUpperCase();
      if (/^(\+?91|0)\d{10}$/.test(u)) u = u.slice(-10);
      const id = u === "ADMIN" ? u : Object.keys(TEACHERS).find((k) => TEACHERS[k][2] === u);
      if (!id || (id === "ADMIN" ? p.password !== "1234" : p.password !== "demo")) throw new Error("Wrong username or password");
      return Object.assign(tMe({ auth: "demo." + id }), { auth: "demo." + id });
    }
    if (p.action === "studentHistory") {
      const me = tMe(p), a = String(p.admission).trim().toUpperCase();
      let log = load(LKEY).filter((r) => r.admission === a).map((r) => Object.assign({ kind: "main" }, r));
      if (!log.length) log = load(KEY).filter((r) => r.admission === a).map((r) => Object.assign({ kind: "main", time: r.updated }, r));
      if (!me.all && !log.some((r) => me.sections.includes(r.section))) throw new Error("This student is not in your sections");
      return { log, rej: a === "555" ? [{ time: Date.now() - 864e5, section: "A1", day: 1, kind: "main", action: "submit", reason: "Too fast: 10 questions in 12 s (demo example)", score: 10, total: 10, timeSec: 12, serverSec: 12, device: "Android" }] : [] };
    }
    if (p.action === "setGuestName") {
      const a = String(p.admission).trim().toUpperCase(), G = loadG();
      const name = String(p.name || "").replace(/[^A-Za-z .'\-]/g, "").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());
      if (name.length < 2 || name.length > 40) throw new Error("Please enter your real name (letters only).");
      if (!NAMES[a]) { G[a] = { name, approved: G[a] && G[a].name === name ? G[a].approved : false }; save(GKEY, G); }
      return { ok: true, name };
    }
    if (p.action === "approveGuest") {
      tMe(p);
      const G = loadG(), a = String(p.admission).toUpperCase();
      if (!G[a]) throw new Error("No guest name for " + a);
      if (p.remove) delete G[a]; else if (p.verify !== undefined) G[a].verified = !!p.verify; else G[a].approved = !!p.approve;
      save(GKEY, G);
      return { ok: true };
    }
    if (p.action === "live") {
      const day = Math.round((new Date(new Date().toDateString()) - new Date(CONFIG.START_DATE + "T00:00:00")) / 864e5) + 1;
      const done = {}, bySection = {};
      rows.filter((r) => r.day === day).forEach((r) => { if (!done[r.admission]) { done[r.admission] = 1; (bySection[r.section] = bySection[r.section] || { now: 0, done: 0 }).done++; } });
      const nowN = 2 + (Math.floor(Date.now() / 60000) % 5);
      const s = p.section || "";
      return s ? { day, now: nowN, done: Object.keys(done).length, section: s, secNow: 1, secDone: (bySection[s] || {}).done || 0 }
        : { day, now: nowN, done: Object.keys(done).length, bySection };
    }
    if (p.action === "start") {
      sCheck(p);
      const T = loadT(), adm = String(p.admission).trim().toUpperCase(), kind = p.kind || "main";
      Object.values(T).forEach((x) => { if (x.adm === adm && x.day === p.day && x.kind === kind && x.status === "Open") x.status = "Cancelled"; });
      const token = "t" + Math.random().toString(16).slice(2).padEnd(31, "0").slice(0, 31);
      // Demo questions: the real ones are only in the Google Sheet (Bank tab), never in the website files.
      const d = buildSchedule()[p.day - 1];
      if (!d) throw new Error("No questions for day " + p.day + ".");
      const ans = (id) => id.split("").reduce((s, c) => s + c.charCodeAt(0), 0) % 4;
      const mk = (q, rev) => ({ id: q.id, rev: rev ? 1 : 0, q: "Demo question " + q.id + " (" + d.topic + ")", o: ["Option A", "Option B", "Option C", "Option D"], a: ans(q.id),
        e: "Demo explanation. The real question and explanation come from the Bank tab of the Google Sheet." });
      const sh = (a) => a.slice().sort(() => Math.random() - 0.5);
      let qs;
      if (kind === "adv") qs = sh(d.adv).slice(0, 10).map((q) => mk(q));
      else if (d.kind === "rev") { let pool = []; d.from.forEach((t) => (pool = pool.concat(sh(t.questions).slice(0, Math.ceil(30 / d.from.length))))); qs = sh(pool).slice(0, 30).map((q) => mk(q, 1)); }
      else qs = sh(d.questions).slice(0, 10).map((q) => mk(q)).concat(d.prev ? sh(d.prev.questions).slice(0, 10).map((q) => mk(q, 1)) : []);
      T[token] = { adm, day: p.day, kind, t: Date.now(), status: "Open", ids: qs.map((q) => q.id) };
      save(TKEY, T);
      return { token, validSec: 1200, questions: qs };
    }
    if (p.action === "submit") {
      sCheck(p);
      // Same one-time token rules as the real server (Code.gs submit_).
      const T = loadT(), tk = T[p.token], kind = p.kind || "main";
      if (!tk) throw new Error("Quiz session not found. Please attempt the day again.");
      if (tk.adm !== String(p.admission).trim().toUpperCase() || tk.day !== p.day || tk.kind !== kind) throw new Error("Quiz session mismatch. Please attempt the day again.");
      // Server marking, as in Code.gs: score from the chosen options.
      const ans = (id) => id.split("").reduce((s, c) => s + c.charCodeAt(0), 0) % 4;
      const picks = {};
      (p.answers || []).forEach((a) => { if (tk.ids.includes(a.id) && Number.isInteger(a.pick)) picks[a.id] = a.pick; });
      if (Object.keys(picks).length !== tk.ids.length) throw new Error("Please update the app: close it completely and open it again.");
      p.total = tk.ids.length;
      p.score = tk.ids.filter((id) => picks[id] === ans(id)).length;
      if (tk.status === "Used") { if (tk.score === p.score + "/" + p.total) return { ok: true, already: true }; throw new Error("This quiz session was already submitted. Please attempt the day again."); }
      if (tk.status !== "Open") throw new Error("Quiz session closed because a newer attempt was started. Please attempt the day again.");
      const el = (Date.now() - tk.t) / 1000;
      if (el > 1200) { tk.status = "Expired"; save(TKEY, T); throw new Error("Quiz session expired (more than 20 minutes). Please attempt the day again."); }
      if (el < p.total * 3) throw new Error("Submitted too fast. Please attempt the quiz properly.");
      tk.status = "Used"; tk.score = p.score + "/" + p.total; save(TKEY, T);
      const adm = String(p.admission).trim().toUpperCase();
      const lg = load(LKEY); lg.push({ time: Date.now(), admission: adm, section: p.section, day: p.day, score: p.score, total: p.total, timeSec: p.timeSec, device: p.device || "", kind: p.kind || "main" }); save(LKEY, lg);
      if (p.kind === "adv") {
        const ar = load(AKEY), j = ar.findIndex((r) => r.admission === adm && r.day === p.day);
        const arow = { admission: adm, section: p.section, day: p.day, score: p.score, total: p.total, timeSec: p.timeSec, attempts: j >= 0 ? (ar[j].attempts || 1) + 1 : 1, updated: Date.now(), device: p.device || "" };
        if (j >= 0) ar[j] = arow; else ar.push(arow);
        save(AKEY, ar);
        return { ok: true };
      }
      const i = rows.findIndex((r) => r.admission === adm && r.day === p.day);
      const row = { admission: adm, section: p.section, day: p.day, score: p.score, total: p.total, timeSec: p.timeSec, attempts: 1, updated: Date.now(), device: p.device || "" };
      if (i >= 0) { row.attempts = (rows[i].attempts || 1) + 1; rows[i] = row; } else rows.push(row);
      save(KEY, rows);
      const qs = load(QKEY);
      (p.answers || []).forEach((a) => {
        const q = qs[a.id] || (qs[a.id] = { id: a.id, day: Number(a.id.slice(1, a.id.indexOf("q"))), asked: 0, correct: 0, timeout: 0 });
        q.asked++; if (a.ok) q.correct++; if (a.timeout) q.timeout++;
      });
      save(QKEY, qs);
      return { ok: true };
    }
    if (p.action === "summary") {
      sCheck(p);
      const adm = String(p.admission).trim().toUpperCase(), G = loadG();
      const pub = Object.assign({}, NAMES);
      Object.keys(G).forEach((a) => { if (G[a].approved) pub[a] = shortName(G[a].name) + " (Guest)"; });
      const res = Ranking.summary(rows, p.admission, p.day, CONFIG.SECTIONS, p.top || 10, pub);
      const dayAvg = {}, sum = (l) => { const s = l.reduce((a, r) => a + r.score, 0), t = l.reduce((a, r) => a + r.total, 0); return t ? Math.round((s / t) * 1000) / 10 : 0; };
      [...new Set(rows.map((r) => r.day))].forEach((d) => {
        const l = rows.filter((r) => r.day === d), sec = {};
        [...new Set(l.map((r) => r.section))].forEach((s) => { const ls = l.filter((r) => r.section === s); sec[s] = { pct: sum(ls), n: ls.length }; });
        dayAvg[d] = { pct: sum(l), n: l.length, sec };
      });
      return Object.assign(res, { dayAvg, name: NAMES[adm] || (G[adm] ? G[adm].name : ""), guest: !NAMES[adm], guestApproved: !!(G[adm] && G[adm].approved), guestVerified: !!(G[adm] && G[adm].verified),
        advHistory: load(AKEY).filter((r) => r.admission === adm) });
    }
    if (p.action === "teacher") {
      const me = Object.assign(tMe(p), { school: "Main" }), admin = me.role === "Admin";
      const sch = (a) => (/9$/.test(a) ? "Branch" : "Main"); // demo: admission nos. ending in 9 belong to a 2nd school
      const ok = (r) => (me.all || me.sections.includes(r.section)) && (admin || sch(r.admission) === "Main");
      const known = {}; rows.forEach((r) => (known[r.admission] = r.section));
      const staff = Object.keys(TEACHERS).filter((k) => TEACHERS[k][3] === "Teacher" && (me.role !== "Teacher" || k === me.id))
        .map((k) => ({ id: k, name: TEACHERS[k][0], sections: TEACHERS[k][1].split(","), school: "Main" }));
      return {
        me, staff, subject: "AI-417",
        waLinks: { A1: "https://chat.whatsapp.com/DemoGroupLinkA1" }, // demo only: real links come from the Sections sheet
        rows: rows.filter(ok).map((r) => Object.assign({}, r, { name: NAMES[r.admission] || "", school: sch(r.admission) })),
        advRows: load(AKEY).filter(ok).map((r) => Object.assign({}, r, { name: NAMES[r.admission] || "" })),
        rejRows: [],
        roster: Object.keys(NAMES).filter((a) => me.all || me.sections.includes(known[a])).map((a) => ({ admission: a, name: NAMES[a], school: sch(a) })),
        questions: Object.values(load(QKEY)),
        guests: Object.entries(loadG()).map(([a, g]) => ({ admission: a, name: g.name, approved: g.approved, verified: !!g.verified })),
      };
    }
    if (p.action === "pyq") return { rows: [ // demo: four questions; the real list is in the PYQ tab of the sheet
      { id: "S2025-2i", year: "2025-26", kind: "Sample paper", paper: "CBSE Sample Paper 2025-26", n: "2(i)", unit: "Project Cycle & Ethics", type: "Fill in the blank", marks: 1, q: "With respect to the type of data fed into the AI model, AI models can be broadly classified into ____ domains.", o: [], a: "Three", src: "CBSE marking scheme", pdf: "https://cbseacademic.nic.in/web_material/Curriculum26/SQP_MS_X/417_AI_SQP.pdf" },
      { id: "B2024-3v", year: "2024", kind: "Board exam", paper: "CBSE Board Exam 2024", n: "3(v)", unit: "Evaluating Models", type: "MCQ", marks: 1, q: "In spam email detection, which of the following will be considered a \"False Negative\"?", o: ["When a legitimate email is accurately identified as not spam.", "When a spam email is mistakenly identified as legitimate.", "When an email is accurately recognised as spam.", "When an email is inaccurately labelled as important."], a: "B", src: "Written by the app (no official key)", pdf: "https://www.cbse.gov.in/cbsenew/question-paper/2024/X/Artificial_Intelligence.zip" },
      { id: "B2022-12", year: "2022", kind: "Board exam", paper: "CBSE Board Exam 2022 (Term 2)", n: "12", unit: "Evaluating Models", type: "Short answer", marks: 1, q: "What is F1 score?", o: [], a: "F1 score is the balance between Precision and Recall: F1 = 2 × Precision × Recall / (Precision + Recall).", src: "Written by the app (no official key)", pdf: "https://www.cbse.gov.in/cbsenew/question-paper/2022/X/Artificial_Intelligence.zip" },
      { id: "S2025-1i", year: "2025-26", kind: "Sample paper", paper: "CBSE Sample Paper 2025-26", n: "1(i)", unit: "ES: Communication Skills", type: "MCQ", marks: 1, q: "Which type of non-verbal communication is shown by actions like raising a hand to greet or pointing a finger at someone?", o: ["Facial Expression", "Posture", "Gesture", "Eye Contact"], a: "c", src: "CBSE marking scheme", pdf: "https://cbseacademic.nic.in/web_material/Curriculum26/SQP_MS_X/417_AI_SQP.pdf" },
    ] };
    if (p.action === "usage") { // demo: made-up numbers so the Usage panel can be tried
      if (tMe(p).role !== "Admin") throw new Error("Only an Admin can see usage");
      const rows = [], acts = ["start", "submit", "summary", "lookup", "live", "teacher", "pyq"], now = new Date();
      const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
      for (let k = 13; k >= 0; k--) {
        const d = new Date(now - k * 864e5), last = k ? 23 : now.getHours();
        for (let h = 6; h <= last; h++) {
          const busy = h === 7 || h === 16 || h === 20 ? 4 : 1;
          let n = 0, ms = 0, mx = 0, e = 0;
          acts.forEach((a, i) => { const c = Math.round((12 - i) * busy * (0.6 + ((k * 7 + h * 3 + i) % 5) / 5)), av = 600 + i * 150 + ((h + i) % 4) * 90, x = av * 3, er = (h + i + k) % 11 === 0 ? 1 : 0;
            rows.push({ date: iso(d), hour: h, action: a, n: c, avg: av, mx: x, e: er, pm: 0, cf: 0, push: 0 }); n += c; ms += c * av; mx = Math.max(mx, x); e += er; });
          rows.push({ date: iso(d), hour: h, action: "(hour total)", n, avg: Math.round(ms / Math.max(1, n)), mx, e, pm: Math.round(n / 9), cf: busy > 1 && k % 3 === 0 ? 2 : 0, push: h === 6 || h === 16 || h === 20 ? 180 : 0 });
        }
      }
      const tabs = [["Scores", 2400, 12], ["Log", 3100, 9], ["Bank", 701, 12], ["Students", 566, 4], ["PYQ", 241, 16], ["Push", 320, 4], ["Usage", 2100, 10], ["Teachers", 9, 8]]
        .map(([name, r, c]) => ({ name, rows: r, cols: c, cells: Math.max(1000, r + 200) * Math.max(26, c) }));
      return { rows, tabs, triggers: ["remindMorning", "remindAfternoon", "remindEvening", "flushUsage"], today: iso(now), hour: now.getHours() };
    }
    if (p.action === "subscribe") return { ok: true };
    if (p.action === "remindNow") { if (!tMe(p).all) throw new Error("Only the HOD can send reminders"); return { sent: 0, skipped: "demo mode" }; }
    throw new Error("Unknown action");
  }
  return { handle };
})();

const Api = (() => {
  const demo = !CONFIG.API_URL;
  let skey = "";
  const CF_KEY = "ailms_failed_requests";
  async function post(payload) {
    if (skey && payload.admission && !payload.skey) payload.skey = skey;
    if (demo) return DemoBackend.handle(payload);
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("You are offline");
    // Requests that never got a reply (server busy / network drop) are counted on the phone and reported
    // with the next request that works, for Admin → 📊 Usage.
    let cf = 0;
    try { cf = Number(localStorage.getItem(CF_KEY)) || 0; } catch (e) {}
    if (cf) payload.cf = cf;
    let data;
    try {
      // No custom headers => "simple" request, avoids CORS preflight with Apps Script.
      const res = await fetch(CONFIG.API_URL, { method: "POST", body: JSON.stringify(payload) });
      if (!res.ok) throw new Error("Server error " + res.status);
      data = await res.json();
    } catch (e) {
      if (navigator.onLine !== false) try { localStorage.setItem(CF_KEY, String(Math.min(50, cf + 1))); } catch (x) {}
      throw e;
    }
    if (cf) try { localStorage.removeItem(CF_KEY); } catch (e) {}
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  return {
    demo,
    setSkey: (k) => (skey = k || ""),
    slogin: (admission, password) => post({ action: "slogin", admission, password }),
    tlogin: (user, password) => post({ action: "tlogin", user, password }),
    studentHistory: (auth, admission) => post({ action: "studentHistory", auth, admission }),
    usage: (auth) => post({ action: "usage", auth }),
    lookup: (admission) => post({ action: "lookup", admission }),
    pyq: () => post({ action: "pyq" }),
    start: (admission, day, kind, device, section) => post({ action: "start", admission, day, kind: kind || "main", device: device || "", section: section || "" }),
    live: (section) => post({ action: "live", section: section || "" }),
    setGuestName: (admission, name, device) => post({ action: "setGuestName", admission, name, device: device || "" }),
    approveGuest: (auth, admission, approve, remove) => post({ action: "approveGuest", auth, admission, approve: !!approve, remove: !!remove }),
    verifyGuest: (auth, admission, verify) => post({ action: "approveGuest", auth, admission, verify: !!verify }),
    submit: (r) => post(Object.assign({ action: "submit" }, r)),
    summary: (admission, day, section) => post({ action: "summary", admission, day, section: section || "", top: CONFIG.LEADERBOARD_SIZE }),
    teacher: (auth) => post({ action: "teacher", auth }),
    subscribe: (r) => post(Object.assign({ action: "subscribe" }, r)),
    remindNow: (auth, slot) => post({ action: "remindNow", auth, slot }),
  };
})();
