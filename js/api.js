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
    const nm = (a) => shortName(names[a]);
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
    return { name: names[admission] || "", history, daily, cumulative };
  }
  return { summary };
})();

// ---- Demo backend (browser only) ----
const DemoBackend = (() => {
  const KEY = "ailms_demo_rows", QKEY = "ailms_demo_q", AKEY = "ailms_demo_adv";
  // A few made-up names so demo mode shows the welcome/name features.
  const NAMES = { "12345": "Demo Student", "555": "Aarav Sharma", "777": "Diya Verma", "888": "Kabir Singh", "999": "Ishita Rao" };
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) || (k === QKEY ? {} : []); } catch (e) { return k === QKEY ? {} : []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  async function handle(p) {
    await new Promise((r) => setTimeout(r, 300));
    const rows = load(KEY);
    if (p.action === "lookup") {
      const a = String(p.admission).trim().toUpperCase();
      return { admission: a, found: !!NAMES[a], name: NAMES[a] || "", short: shortName(NAMES[a]) };
    }
    if (p.action === "start") return { token: "demo-" + Date.now() };
    if (p.action === "submit") {
      const adm = String(p.admission).trim().toUpperCase();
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
      const adm = String(p.admission).trim().toUpperCase();
      return Object.assign(Ranking.summary(rows, p.admission, p.day, CONFIG.SECTIONS, p.top || 10, NAMES),
        { advHistory: load(AKEY).filter((r) => r.admission === adm) });
    }
    if (p.action === "teacher") {
      if (String(p.pin) !== "1234") throw new Error("Wrong PIN (demo PIN is 1234)");
      return {
        rows: rows.map((r) => Object.assign({}, r, { name: NAMES[r.admission] || "" })),
        advRows: load(AKEY).map((r) => Object.assign({}, r, { name: NAMES[r.admission] || "" })),
        rejRows: [],
        roster: Object.keys(NAMES).map((a) => ({ admission: a, name: NAMES[a] })),
        questions: Object.values(load(QKEY)),
      };
    }
    if (p.action === "subscribe") return { ok: true };
    if (p.action === "remindNow") return { sent: 0, skipped: "demo mode" };
    throw new Error("Unknown action");
  }
  return { handle };
})();

const Api = (() => {
  const demo = !CONFIG.API_URL;
  async function post(payload) {
    if (demo) return DemoBackend.handle(payload);
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new Error("You are offline");
    // No custom headers => "simple" request, avoids CORS preflight with Apps Script.
    const res = await fetch(CONFIG.API_URL, { method: "POST", body: JSON.stringify(payload) });
    if (!res.ok) throw new Error("Server error " + res.status);
    const data = await res.json();
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  return {
    demo,
    lookup: (admission) => post({ action: "lookup", admission }),
    start: (admission, day, kind, device) => post({ action: "start", admission, day, kind: kind || "main", device: device || "" }),
    submit: (r) => post(Object.assign({ action: "submit" }, r)),
    summary: (admission, day) => post({ action: "summary", admission, day, top: CONFIG.LEADERBOARD_SIZE }),
    teacher: (pin) => post({ action: "teacher", pin }),
    subscribe: (r) => post(Object.assign({ action: "subscribe" }, r)),
    remindNow: (pin, slot) => post({ action: "remindNow", pin, slot }),
  };
})();
