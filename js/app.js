(function () {
  "use strict";

  // ================= helpers =================
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  function h(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v === false || v == null) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k === "html") n.innerHTML = v;
      else if (k === "style") n.style.cssText = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    kids.flat(Infinity).forEach((c) => { if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c)); });
    return n;
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const fmtTime = (s) => { s = Math.round(s || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const LETTERS = ["A", "B", "C", "D", "E"];
  const initials = (name, adm) => {
    name = String(name || "").replace(/\(Guest\)/i, "").replace(/[^A-Za-z .]/g, "").trim();
    if (name) { const w = name.split(/\s+/); return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase(); }
    return adm ? "#" + String(adm).slice(-2) : "?";
  };
  const firstName = (name) => (name ? name.trim().split(/\s+/)[0] : "");
  const displayName = (r) => r.name || "Guest";

  // append that skips null/false children
  const add = (el, ...kids) => el.append(...kids.flat().filter((k) => k != null && k !== false));

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2400);
  }
  function vibrate(ms) {
    if (settings.vibrate && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {}
  }

  // ================= days / dates =================
  const DAYS = buildSchedule();
  const TOTAL_DAYS = DAYS.length;
  const BY_ID = {};
  DAYS.forEach((d) => d.questions.concat(d.adv).forEach((q) => (BY_ID[q.id] = q)));
  const REV_DAY_Q = 30, ADV_Q = 10;
  const advSeconds = () => CONFIG.ADV_SECONDS || 90;
  const isRev = (n) => DAYS[n - 1] && DAYS[n - 1].kind === "rev";
  const dayTotal = (d) => d.kind === "rev" ? REV_DAY_Q : Math.min(CONFIG.NEW_PER_DAY, d.questions.length) + (d.prev ? CONFIG.REVISION_PER_DAY : 0);
  const dayQText = (d) => d.kind === "rev" ? "30 revision questions (5 from each day)" : d.prev ? "10 new + 10 from Day " + d.prev.day : "10 new";
  const UNITS = [];
  DAYS.forEach((d) => { let u = UNITS.find((x) => x.name === d.unit); if (!u) UNITS.push((u = { name: d.unit, days: [] })); u.days.push(d.day); });
  function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
  function dateOfDay(n) { const d = parseDate(CONFIG.START_DATE); d.setDate(d.getDate() + n - 1); return d; }
  function currentDay() {
    const n = new Date();
    return Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - parseDate(CONFIG.START_DATE)) / 86400000) + 1;
  }
  const isUnlocked = (n) => n <= currentDay();
  const latestUnlocked = () => Math.min(currentDay(), TOTAL_DAYS);
  const fmtDate = (d) => d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  const unitShort = (u) => u.replace(/^Unit (\d+): /, "U$1 · ");
  const unitNum = (u) => (u.match(/^Unit (\d+)/) || [])[1] || "";

  // ================= state =================
  let user = store.get("ailms_user", null); // {admission, section, name, skey}
  if (user && user.skey) Api.setSkey(user.skey);
  /** Server says this student now has a password (or it changed): back to the login screen. */
  function needPassword(e) {
    if (!e || !/PASSWORD_REQUIRED/.test(e.message || "") || !user) return false;
    const adm = user.admission;
    user = null; store.del("ailms_user"); Api.setSkey("");
    updateBrand();
    showLogin(adm);
    $("#admErr").textContent = "🔑 Your teacher has set a password for you. Please log in again.";
    return true;
  }
  let settings = Object.assign({ vibrate: true }, store.get("ailms_settings", {}));
  let history = {};       // day -> {score,total,timeSec}
  let advHistory = {};    // day -> advanced challenge score
  let summaries = {};     // day -> summary from server
  let lbMode = "daily";
  let lbDay = null;
  let lbSection = null;
  let quiz = null;
  let currentView = null;
  let deferredInstall = null;

  const cacheKey = () => "ailms_cache_" + (user ? user.admission : "");
  function loadCache() {
    const c = store.get(cacheKey(), null);
    if (c) { history = c.history || {}; summaries = c.summaries || {}; advHistory = c.advHistory || {}; }
    else { history = {}; summaries = {}; advHistory = {}; }
  }
  function saveCache() { store.set(cacheKey(), { history, summaries, advHistory }); }

  // ================= views / routing =================
  const TAB_VIEWS = ["home", "board", "progress"];
  function show(view) {
    currentView = view;
    $$(".view").forEach((v) => v.classList.add("hidden"));
    $("#v-" + view).classList.remove("hidden");
    const tabbed = TAB_VIEWS.includes(view);
    $("#bottomnav").classList.toggle("hidden", !tabbed);
    document.body.classList.toggle("no-nav", !tabbed);
    document.body.classList.toggle("quiz-mode", view === "quiz");
    document.body.classList.toggle("has-myrank", view === "board" && !$("#myRank").classList.contains("hidden"));
    $("#avatarBtn").classList.toggle("hidden", !user || view === "login");
    $$(".nav-item").forEach((a) => a.classList.toggle("active", a.dataset.nav === view));
    window.scrollTo(0, 0);
  }

  function route() {
    if (!user) { showLogin(); return; }
    const hash = (location.hash || "#home").slice(1);
    const view = TAB_VIEWS.includes(hash) ? hash : "home";
    if (view === "home") renderHome();
    if (view === "board") renderBoard();
    if (view === "progress") renderProgress();
    show(view);
    refreshSummary(view === "board" && lbMode === "daily" ? lbDay || latestUnlocked() : latestUnlocked());
  }

  window.addEventListener("popstate", () => {
    if (quiz && !quiz.finished) {
      // Back button pressed during a quiz.
      if (confirm("Quit this quiz? Your progress in this attempt will be lost.")) { abandonQuiz(); route(); }
      else history_push("#quiz");
      return;
    }
    closeSheet(true);
    route();
  });
  function history_push(hash) { try { window.history.pushState({ v: hash }, "", hash); } catch (e) {} }

  // ================= bottom sheet =================
  let sheetOpen = false;
  function openSheet(content) {
    const body = $("#sheetBody");
    body.innerHTML = "";
    body.append(content);
    $("#sheetBackdrop").classList.remove("hidden");
    const s = $("#sheet");
    s.setAttribute("aria-hidden", "false");
    sheetOpen = true;
    requestAnimationFrame(() => { if (sheetOpen) s.classList.add("open"); });
  }
  function closeSheet(instant) {
    if (!sheetOpen) return;
    sheetOpen = false;
    const s = $("#sheet");
    s.classList.remove("open");
    s.setAttribute("aria-hidden", "true");
    $("#sheetBackdrop").classList.add("hidden");
    if (instant) $("#sheetBody").innerHTML = "";
  }
  $("#sheetBackdrop").onclick = () => closeSheet();

  // ================= login =================
  function showLogin(keepAdm) {
    show("login");
    $("#stepAdm").classList.remove("hidden");
    $("#stepWelcome").classList.add("hidden");
    $(".login-hero").classList.remove("hidden");
    $("#admErr").textContent = "";
    $("#admission").value = keepAdm || "";
    setTimeout(() => $("#admission").focus(), 50);
  }

  $("#stepAdm").onsubmit = async (e) => {
    e.preventDefault();
    const adm = $("#admission").value.trim().toUpperCase().replace(/\s+/g, "");
    if (!/^[A-Z0-9\-\/]{1,20}$/.test(adm)) { $("#admErr").textContent = "Please enter a valid admission number."; return; }
    const btn = $("#admBtn");
    btn.disabled = true;
    btn.textContent = "Checking…";
    let info = { found: false, name: "" };
    let offline = false;
    try { info = await Api.lookup(adm); } catch (err) { offline = true; }
    btn.disabled = false;
    btn.textContent = "Continue";
    showWelcome(adm, info, offline);
  };

  function showWelcome(adm, info, offline) {
    $("#stepAdm").classList.add("hidden");
    $("#stepWelcome").classList.remove("hidden");
    $(".login-hero").classList.add("hidden");
    const prev = user && user.admission === adm ? user : store.get("ailms_last_" + adm, null);
    const name = info.name || (prev && prev.name) || "";
    $("#welcomeAvatar").textContent = initials(name, adm);
    $("#welcomeTitle").textContent = name ? "Welcome, " + name + " 👋" : "Welcome! 👋";
    $("#welcomeSub").textContent = name
      ? "Admission no. " + adm
      : offline
        ? "Admission no. " + adm + " · couldn't check your name right now (no internet). You can continue."
        : "Admission no. " + adm + " isn't on the Class 10 list. You can still practise as a guest.";
    const isGuest = !info.found && !offline;
    const needPw = !!info.needPassword;
    $("#pwWrap").classList.toggle("hidden", !needPw);
    $("#spw").value = "";
    $("#spwErr").textContent = "";
    $("#guestNameWrap").classList.toggle("hidden", !isGuest);
    $("#guestErr").textContent = "";
    $("#guestName").value = isGuest ? name : "";
    if (isGuest && name) $("#welcomeSub").textContent = "Admission no. " + adm + " (Guest) · you can change your name below.";
    let chosen = prev ? prev.section : "";
    const grid = $("#secGrid");
    grid.innerHTML = "";
    CONFIG.SECTIONS.forEach((s) => {
      grid.append(h("button", {
        class: "sec-btn", type: "button", role: "radio", "aria-checked": String(s === chosen), text: s,
        onclick: (e) => {
          chosen = s;
          $$(".sec-btn").forEach((b) => b.setAttribute("aria-checked", String(b === e.currentTarget)));
          $("#startBtn").disabled = false;
        },
      }));
    });
    $("#startBtn").disabled = !chosen;
    $("#startBtn").onclick = async () => {
      if (!chosen) return;
      let nm = name, skey = "";
      if (needPw) {
        const pw = $("#spw").value;
        if (!pw) { $("#spwErr").textContent = "Please enter your password."; $("#spw").focus(); return; }
        const b = $("#startBtn");
        b.disabled = true; b.textContent = "Checking…";
        try { skey = (await Api.slogin(adm, pw)).skey || ""; }
        catch (err) { $("#spwErr").textContent = /wrong/i.test(err.message) ? "Wrong password. Ask your teacher if you forgot it." : err.message; return; }
        finally { b.disabled = false; b.textContent = "Start practising →"; }
      }
      Api.setSkey(skey);
      if (isGuest) {
        nm = cleanGuestName($("#guestName").value);
        if (!nm) { $("#guestErr").textContent = "Please type your real name (letters only)."; $("#guestName").focus(); return; }
        if (nm !== name) saveGuestName(adm, nm);
      }
      user = { admission: adm, section: chosen, name: nm, guest: isGuest || (prev && prev.guest) || false, skey };
      store.set("ailms_user", user);
      store.set("ailms_last_" + adm, Object.assign({}, user, { skey: "" }));
      loadCache();
      updateBrand();
      if (location.hash !== "#home") history_push("#home");
      route();
      checkUnfinishedQuiz();
    };
    $("#notYouBtn").onclick = () => showLogin("");
  }

  function updateBrand() {
    const av = $("#avatarBtn");
    if (!user) { av.classList.add("hidden"); return; }
    av.textContent = initials(user.name, user.admission);
    const cd = currentDay();
    $("#brandSub").textContent = (CONFIG.SCHOOL_NAME ? CONFIG.SCHOOL_NAME + " · " : "") +
      "10 " + user.section + (cd >= 1 ? " · Day " + Math.min(cd, TOTAL_DAYS) + "/" + TOTAL_DAYS : "");
  }

  // ================= profile / settings sheet =================
  $("#avatarBtn").onclick = () => {
    const theme = store.get("ailms_theme_pref", "auto");
    const themeSeg = h("div", { class: "segmented sm" },
      ["auto", "light", "dark"].map((t) => h("button", {
        class: "seg" + (t === theme ? " active" : ""), type: "button", text: t[0].toUpperCase() + t.slice(1),
        onclick: (e) => { setTheme(t); e.currentTarget.parentNode.querySelectorAll(".seg").forEach((b) => b.classList.toggle("active", b === e.currentTarget)); },
      })));
    const vib = h("label", { class: "switch" },
      h("input", { type: "checkbox", checked: settings.vibrate, onchange: (e) => { settings.vibrate = e.target.checked; store.set("ailms_settings", settings); if (settings.vibrate) vibrate(60); } }),
      h("span"));
    openSheet(h("div", null,
      h("div", { class: "center" },
        h("div", { class: "welcome-avatar", text: initials(user.name, user.admission) }),
        h("h2", { text: (user.name || "Guest student") + (user.guest && user.name ? " (Guest)" : "") }),
        h("div", { class: "muted small", text: "Admission no. " + user.admission + " · Class 10 " + user.section }),
        user.guest ? h("div", { class: "small muted", style: "margin-top:6px", text: (user.guestApproved ? "✓ Your name is approved and shows on leaderboards." : "Your name shows only to you until your teacher approves it.") + (user.guestVerified ? " ☑ Admission no. verified by your teacher." : "") }) : null,
        user.guest ? h("button", { class: "btn sm", type: "button", style: "margin-top:8px", text: "✏️ Change my name", onclick: () => { closeSheet(true); askGuestName(true); } }) : null),
      h("div", { class: "setting-row" }, h("div", null, h("strong", { text: "Theme" })), themeSeg),
      h("div", { class: "setting-row" }, h("div", null, h("strong", { text: "Vibration" }), h("div", { class: "small muted", text: "On wrong answers & last 5 seconds" })), vib),
      h("button", { class: "btn block primary", type: "button", style: "margin-top:14px", text: "📄 My report card", onclick: () => { closeSheet(true); openReport(); } }),
      deferredInstall ? h("button", { class: "btn block", type: "button", style: "margin-top:14px", text: "📲 Install app", onclick: () => { closeSheet(); promptInstall(); } }) : null,
      h("button", { class: "btn block", type: "button", style: "margin-top:14px", text: "Change section", onclick: () => { closeSheet(true); showLogin(user.admission); $("#stepAdm").requestSubmit(); } }),
      h("button", { class: "btn block", type: "button", style: "margin-top:10px", text: "Switch student", onclick: () => {
        closeSheet(true); user = null; store.del("ailms_user"); updateBrand(); showLogin("");
      } }),
      h("a", { class: "btn link block", href: "teacher.html", text: "Teacher login", style: "margin-top:6px" })
    ));
  };

  function setTheme(t) {
    store.set("ailms_theme_pref", t);
    try { if (t === "auto") localStorage.removeItem("ailms_theme"); else localStorage.setItem("ailms_theme", t); } catch (e) {}
    if (t === "auto") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", t);
  }

  // ================= reminders =================
  const REMIND_TXT = [
    ["👋 AI Daily Practice", "Today's test is open — you can attempt it now!"],
    ["⏳ AI Daily Practice", "Your friends are waiting for your attempt — finish today's test!"],
    ["⏰ AI Daily Practice", "Don't miss today's test — time is ticking!"],
  ];
  const pushSupported = () => !!(CONFIG.FIREBASE && CONFIG.FIREBASE_VAPID_KEY && CONFIG.API_URL &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  function icsFile() {
    const p2 = (n) => String(n).padStart(2, "0");
    const ymd = (d) => d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate());
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const first = dateOfDay(1) > today ? dateOfDay(1) : today;
    const last = dateOfDay(TOTAL_DAYS);
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const url = location.href.split(/[?#]/)[0].replace(/[^/]*$/, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//AI Daily Practice//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
      "BEGIN:VTIMEZONE", "TZID:Asia/Kolkata", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:+0530", "TZOFFSETTO:+0530", "TZNAME:IST", "END:STANDARD", "END:VTIMEZONE"];
    (CONFIG.REMINDER_TIMES || ["06:00", "16:00", "20:00"]).forEach((t, i) => {
      const [hh, mm] = t.split(":");
      const txt = REMIND_TXT[i % REMIND_TXT.length];
      lines.push("BEGIN:VEVENT", "UID:ailms-" + (i + 1) + "-" + user.admission + "@ailms", "DTSTAMP:" + stamp,
        "DTSTART;TZID=Asia/Kolkata:" + ymd(first) + "T" + hh + mm + "00", "DURATION:PT10M",
        "RRULE:FREQ=DAILY;UNTIL=" + ymd(last) + "T235959Z",
        "SUMMARY:" + txt[0], "DESCRIPTION:" + txt[1] + "\\n" + url, "URL:" + url,
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + txt[1], "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    });
    lines.push("END:VCALENDAR");
    return lines.join("\r\n");
  }
  function addCalendar() {
    const blob = new Blob([icsFile()], { type: "text/calendar" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "ai-practice-reminders.ics" });
    document.body.append(a); a.click(); a.remove();
    store.set("ailms_cal", Date.now());
    toast("Open the downloaded file and tap Save / Add to calendar");
    renderRemind();
  }

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Could not load " + src)); document.head.append(s); });
  }
  async function getPushToken() {
    if (!window.firebase || !firebase.messaging) {
      await loadScript("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js");
      await loadScript("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
    }
    if (!firebase.apps.length) firebase.initializeApp(CONFIG.FIREBASE);
    const reg = await navigator.serviceWorker.ready;
    return firebase.messaging().getToken({ vapidKey: CONFIG.FIREBASE_VAPID_KEY, serviceWorkerRegistration: reg });
  }
  async function syncPush(force) {
    const last = store.get("ailms_push", null);
    if (!force && last && last.adm === user.admission && Date.now() - last.t < 3 * 864e5) return true;
    const token = await getPushToken();
    if (!token) throw new Error("No token");
    await Api.subscribe({ admission: user.admission, section: user.section, token, device: deviceId });
    store.set("ailms_push", { adm: user.admission, t: Date.now() });
    return true;
  }
  async function enablePush(btn) {
    if (isIOS() && !isStandalone()) {
      toast("On iPhone: tap Share → Add to Home Screen, open the app from there, then turn on notifications.");
      return;
    }
    btn.disabled = true; btn.textContent = "Turning on…";
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { toast("Notifications are blocked. Allow them in your browser settings."); return; }
      await syncPush(true);
      toast("🔔 Reminders are on!");
    } catch (e) {
      toast("Couldn't turn on notifications. Check internet and try again.");
    } finally { renderRemind(); }
  }
  function renderRemind() {
    const c = $("#remindCard");
    if (!c) return;
    c.innerHTML = "";
    if (currentDay() > TOTAL_DAYS || store.get("ailms_remind_hide", 0)) { c.classList.add("hidden"); return; }
    const calDone = !!store.get("ailms_cal", 0);
    const canPush = pushSupported();
    const pushOn = canPush && Notification.permission === "granted" && store.get("ailms_push", null);
    if (calDone && (pushOn || !canPush)) { c.classList.add("hidden"); return; }
    c.classList.remove("hidden");
    const times = (CONFIG.REMINDER_TIMES || []).map((t) => { const [hh, mm] = t.split(":").map(Number); return (hh % 12 || 12) + (mm ? ":" + String(mm).padStart(2, "0") : "") + (hh < 12 ? " am" : " pm"); }).join(", ");
    add(c,
      h("div", { class: "r-title", text: "🔔 Never miss a day" }),
      h("div", { class: "small muted", text: "Get reminders at " + times + "." }),
      h("div", { class: "r-btns" },
        calDone ? null : h("button", { class: "btn sm", type: "button", text: "⏰ Add to calendar", onclick: addCalendar }),
        canPush && !pushOn ? h("button", { class: "btn sm primary", type: "button", text: "🔔 Turn on notifications", onclick: (e) => enablePush(e.currentTarget) }) : null,
        h("button", { class: "r-x", type: "button", "aria-label": "Hide", text: "✕", onclick: () => { store.set("ailms_remind_hide", Date.now()); c.classList.add("hidden"); } })));
  }
  function refreshPushQuietly() {
    if (pushSupported() && Notification.permission === "granted" && user && user.admission) {
      syncPush(false).catch(() => {});
    }
  }

  // ================= guest names =================
  function cleanGuestName(v) {
    const n = String(v || "").replace(/[^A-Za-z .'\-]/g, "").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());
    return n.length >= 2 && n.length <= 40 && /[A-Za-z]{2}/.test(n) ? n : "";
  }
  function saveGuestName(adm, name) {
    store.set("ailms_gname_pending", { adm, name });
    return Api.setGuestName(adm, name, deviceId).then(() => { store.del("ailms_gname_pending"); return true; }).catch(() => false);
  }
  function flushGuestName() {
    const p = store.get("ailms_gname_pending", null);
    if (p && user && p.adm === user.admission) saveGuestName(p.adm, p.name);
  }
  let askedGuest = false;
  function askGuestName(force) {
    if (!user || $("#ppOverlay") || (askedGuest && !force)) return;
    askedGuest = true;
    const inp = h("input", { class: "big-input", type: "text", maxlength: "40", autocomplete: "name", placeholder: "e.g. Rahul Sharma", value: user.name || "" });
    const err = h("p", { class: "form-err" });
    const save = async (e) => {
      const nm = cleanGuestName(inp.value);
      if (!nm) { err.textContent = "Please type your real name (letters only)."; inp.focus(); return; }
      e.currentTarget.disabled = true;
      user.name = nm; user.guestApproved = false;
      store.set("ailms_user", user);
      store.set("ailms_last_" + user.admission, user);
      closePushPopup();
      const ok = await saveGuestName(user.admission, nm);
      toast(ok ? "✓ Name saved" : "Name saved on this phone — will sync when online");
      if (currentView === "home") renderHome();
      updateBrand();
    };
    const box = h("div", { class: "pp-box", role: "dialog", "aria-modal": "true" },
      h("div", { class: "pp-bell", style: "animation:none", text: "🙋" }),
      h("h2", { text: "What's your name?" }),
      h("p", { text: "Admission no. " + user.admission + " isn't on the Class 10 list, so you're practising as a Guest. Tell us your name so your teacher knows who you are." }),
      inp, err,
      h("p", { class: "small muted", style: "margin:4px 0 14px", text: "Only you will see it until your teacher approves it." }),
      h("button", { class: "btn primary lg", type: "button", text: "Save my name", onclick: save }),
      h("button", { class: "pp-later", type: "button", text: "Later", onclick: closePushPopup }));
    const ov = h("div", { class: "pp-overlay", id: "ppOverlay" }, box);
    document.body.append(ov);
    setTimeout(() => inp.focus(), 100);
  }

  // ================= live counts =================
  let liveAt = 0, liveLast = null;
  async function refreshLive(force) {
    if (!user || !user.section || currentDay() < 1 || currentDay() > TOTAL_DAYS) return;
    if (document.hidden || currentView !== "home") return;
    if (!force && Date.now() - liveAt < 25000) { renderLive(); return; }
    liveAt = Date.now();
    try { liveLast = await Api.live(user.section); renderLive(); } catch (e) {}
  }
  function renderLive() {
    const c = $("#liveStrip"), L = liveLast;
    if (!c || !L || L.section !== user.section || !L.secNow) { if (c) { c.classList.add("hidden"); delete c.dataset.v; } return; }
    const prev = c.dataset.v, v = L.secNow + "|" + L.secDone;
    c.innerHTML = "";
    add(c,
      h("div", { class: "live-head" }, h("span", { class: "live-dot" }), h("span", { class: "live-tag", text: "LIVE" }), h("span", { class: "live-sec", text: "Class 10 " + L.section + " · Day " + L.day })),
      h("div", { class: "live-nums" },
        h("div", null, h("b", { class: "live-num", text: String(L.secNow) }), h("span", { text: "attempting now" })),
        h("div", null, h("b", { class: "live-num", text: String(L.secDone) }), h("span", { text: "done today" }))),
      !history[latestUnlocked()] && L.secDone ? h("div", { class: "live-nudge", text: "Your classmates are on it — don't be left behind! 🏃" }) : null);
    c.classList.remove("hidden");
    if (prev && prev !== v) { c.classList.remove("live-bump"); void c.offsetWidth; c.classList.add("live-bump"); }
    c.dataset.v = v;
  }

  // ================= notification popup =================
  const todayKey = () => new Date().toISOString().slice(0, 10);
  function closePushPopup() { const o = $("#ppOverlay"); if (o) o.remove(); }
  function pushPopup(where) {
    if (!user || !CONFIG.FIREBASE || !CONFIG.FIREBASE_VAPID_KEY || !CONFIG.API_URL || $("#ppOverlay")) return;
    if (currentDay() > TOTAL_DAYS) return;
    const iosNeedsInstall = isIOS() && !isStandalone();
    if (!iosNeedsInstall && !pushSupported()) return;
    const perm = "Notification" in window ? Notification.permission : "default";
    if (perm === "granted") { if (!store.get("ailms_push", null)) syncPush(true).catch(() => {}); return; }
    const k = "ailms_pp_" + where;
    if (store.get(k, "") === todayKey()) return;   // at most once a day per place
    store.set(k, todayKey());
    const fn = firstName(user.name);
    const times = (CONFIG.REMINDER_TIMES || []).map((t) => { const [hh, mm] = t.split(":").map(Number); return (hh % 12 || 12) + (mm ? ":" + String(mm).padStart(2, "0") : "") + (hh < 12 ? " am" : " pm"); });
    const box = h("div", { class: "pp-box", role: "dialog", "aria-modal": "true", "aria-labelledby": "ppTitle" },
      h("div", { class: "pp-bell", text: "🔔" }),
      h("h2", { id: "ppTitle", text: where === "result" ? "Nice work" + (fn ? ", " + fn : "") + "! Don't miss tomorrow" : "Never miss a day" + (fn ? ", " + fn : "") + "!" }),
      h("p", { text: where === "result" ? "Turn on reminders so we can tell you the moment the next test opens and protect your 🔥 streak." : "Get a quick reminder when your test opens, so your 🔥 streak keeps growing." }),
      h("div", { class: "pp-times" }, times.map((t) => h("span", { text: "⏰ " + t }))));
    if (iosNeedsInstall) {
      add(box, h("ol", { class: "pp-steps" },
        h("li", { text: "Tap the Share button (□↑) in Safari" }),
        h("li", { text: "Choose “Add to Home Screen”" }),
        h("li", { text: "Open AI Practice from your home screen and tap Allow" })));
    } else if (perm === "denied") {
      add(box, h("p", { style: "color:var(--text)", text: "Notifications are blocked for this site. To allow them:" }),
        h("ol", { class: "pp-steps" },
          h("li", { text: "Tap the 🔒 / ⓘ icon next to the web address (or long-press the app icon → App info)" }),
          h("li", { text: "Open Permissions → Notifications" }),
          h("li", { text: "Choose Allow, then come back here" })));
    } else {
      add(box, h("button", { class: "btn primary lg", type: "button", text: "🔔 Allow notifications", onclick: async (e) => {
        await enablePush(e.currentTarget);
        if (Notification.permission !== "default") closePushPopup();
      } }));
    }
    add(box, h("button", { class: "pp-later", type: "button", text: perm === "denied" || iosNeedsInstall ? "OK, got it" : "Maybe later", onclick: closePushPopup }));
    const ov = h("div", { class: "pp-overlay", id: "ppOverlay", onclick: (e) => { if (e.target === ov) closePushPopup(); } }, box);
    document.body.append(ov);
  }

  // ================= motivation: XP, levels, badges =================
  const LEVELS = [[0, "🌱 Beginner"], [80, "📘 Learner"], [200, "🧠 Thinker"], [380, "🔍 Explorer"], [600, "🚀 Achiever"], [850, "⭐ Star"], [1150, "🏆 AI Champion"], [1500, "👑 AI Master"]];
  function xpTotal() {
    let x = 0;
    Object.values(history).forEach((r) => (x += r.score + 10));
    Object.values(advHistory).forEach((r) => (x += r.score * 2 + 5));
    return x + bestStreak() * 5;
  }
  function levelOf(x) {
    let i = 0;
    while (i + 1 < LEVELS.length && x >= LEVELS[i + 1][0]) i++;
    const next = LEVELS[i + 1];
    return { i, name: LEVELS[i][1], from: LEVELS[i][0], next: next ? next[0] : null, nextName: next ? next[1] : null };
  }
  function bestStreak() {
    let best = 0, cur = 0;
    for (let n = 1; n <= latestUnlocked(); n++) { if (history[n]) { cur++; best = Math.max(best, cur); } else cur = 0; }
    return best;
  }
  const BADGES = [
    ["first", "🎯", "First step", "Finish your first day", () => Object.keys(history).length >= 1],
    ["s3", "🔥", "On fire", "3-day streak", () => bestStreak() >= 3],
    ["s7", "⚡", "Unstoppable", "7-day streak", () => bestStreak() >= 7],
    ["s14", "🌋", "Legend streak", "14-day streak", () => bestStreak() >= 14],
    ["perfect", "💯", "Perfect", "Full marks on any day", () => Object.values(history).some((r) => r.total && r.score === r.total)],
    ["adv", "🚀", "Challenger", "Try an advanced challenge", () => Object.keys(advHistory).length >= 1],
    ["unit", "📗", "Unit master", "Finish every day of a unit", () => UNITS.some((u) => u.days.every((n) => history[n]))],
    ["comeback", "🔁", "Comeback", "Catch up a missed day", () => !!store.get("ailms_comeback_" + user.admission, 0)],
    ["half", "🏅", "Halfway hero", "Finish " + Math.ceil(TOTAL_DAYS / 2) + " days", () => Object.keys(history).length >= Math.ceil(TOTAL_DAYS / 2)],
    ["all", "🎓", "Finisher", "Finish all " + TOTAL_DAYS + " days", () => Object.keys(history).length >= TOTAL_DAYS],
  ];
  const earnedBadges = () => BADGES.filter((b) => b[4]()).map((b) => b[0]);
  function newBadges() {   // badges earned since last check (and remember them)
    const key = "ailms_badges_" + user.admission, seen = store.get(key, []), now = earnedBadges();
    store.set(key, now);
    return BADGES.filter((b) => now.includes(b[0]) && !seen.includes(b[0]));
  }
  // Printable progress report built from this phone's history (Report in js/report.js).
  function openReport() {
    const cum = summaries[latestUnlocked()] && summaries[latestUnlocked()].cumulative.me;
    Report.open({ name: user.name || "Guest student", admission: user.admission, section: user.section, history: Object.values(history),
      days: DAYS, upTo: Math.max(0, Math.min(latestUnlocked(), TOTAL_DAYS)), rank: cum ? cum.rank : null });
  }
  function missedDays() {
    const m = [];
    for (let n = 1; n < latestUnlocked(); n++) if (!history[n]) m.push(n);
    return m;
  }
  function renderLevel() {
    const c = $("#levelCard");
    if (!c) return;
    c.innerHTML = "";
    if (currentDay() < 1) return;
    const x = xpTotal(), lv = levelOf(x), got = earnedBadges();
    if (store.get("ailms_badges_" + user.admission, null) === null) store.set("ailms_badges_" + user.admission, got);
    add(c,
      h("div", { class: "lv-top" }, h("span", { class: "lv-name", text: lv.name }), h("span", { class: "lv-xp", text: x + " XP" })),
      h("div", { class: "lv-bar" }, h("i", { style: "width:" + (lv.next ? pctOf(x - lv.from, lv.next - lv.from) : 100) + "%" })),
      h("div", { class: "lv-next", text: lv.next ? (lv.next - x) + " XP to " + lv.nextName : "Top level reached! 👑" }),
      h("div", { class: "badge-row" }, BADGES.map((b) => h("span", { class: "badge" + (got.includes(b[0]) ? "" : " off"), title: b[2], text: b[1] }))));
    c.onclick = openBadgeSheet;
  }
  function openBadgeSheet() {
    const got = earnedBadges(), x = xpTotal();
    openSheet(h("div", null,
      h("h2", { text: levelOf(x).name + " · " + x + " XP" }),
      h("p", { class: "small muted", text: "Earn XP: 1 per correct answer + 10 per day finished + 5 per day of your best streak + double points in advanced challenges." }),
      h("div", { class: "badge-list" }, BADGES.map((b) => h("div", { class: "badge-item" + (got.includes(b[0]) ? "" : " off") },
        h("span", { class: "badge" + (got.includes(b[0]) ? "" : " off"), text: b[1] }),
        h("div", null, h("b", { text: b[2] + (got.includes(b[0]) ? " ✓" : "") }), h("span", { class: "small muted", text: b[3] })))))));
  }
  let cdTimer = null;
  function countdownEl() {
    const nextDay = latestUnlocked() + 1;
    if (nextDay > TOTAL_DAYS) return null;
    const el = h("div", { class: "countdown" });
    let first = true;
    const tick = () => {
      if (!first && !el.isConnected) { clearInterval(cdTimer); return; }
      first = false;
      const ms = dateOfDay(nextDay) - new Date();
      if (ms <= 0) { clearInterval(cdTimer); if (currentView === "home") renderHome(); return; }
      const s = Math.floor(ms / 1000), p2 = (n) => String(n).padStart(2, "0");
      el.innerHTML = "";
      add(el, "⏳ Day " + nextDay + " opens in ", h("b", { text: p2(Math.floor(s / 3600)) + ":" + p2(Math.floor(s / 60) % 60) + ":" + p2(s % 60) }),
        h("div", { class: "small", style: "font-weight:500;margin-top:2px", text: "Next up: " + DAYS[nextDay - 1].topic }));
    };
    clearInterval(cdTimer);
    tick();
    cdTimer = setInterval(tick, 1000);
    return el;
  }

  // ================= home =================
  function streak() {
    let t = latestUnlocked();
    if (!history[t]) t--;
    let s = 0;
    while (t >= 1 && history[t]) { s++; t--; }
    return s;
  }

  function renderHome() {
    updateBrand();
    const fn = firstName(user.name);
    $("#greetTitle").textContent = (fn ? "Hi, " + fn : "Hi there") + " 👋";
    $("#greetSub").textContent = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

    // stats
    const done = Object.keys(history).length;
    const score = Object.values(history).reduce((a, r) => a + r.score, 0);
    const lu = Math.max(0, latestUnlocked());
    const cum = summaries[latestUnlocked()] && summaries[latestUnlocked()].cumulative.me;
    const st = streak();
    $("#statsStrip").innerHTML = "";
    [[done + "/" + lu, "Days done"], [score, "Total score"], [(st ? "🔥" : "") + st, "Streak"], [cum ? "#" + cum.rank : "–", "Overall rank"]]
      .forEach(([v, l]) => $("#statsStrip").append(h("div", { class: "stat-tile" }, h("div", { class: "v", text: String(v) }), h("div", { class: "l", text: l }))));

    // today card
    const card = $("#todayCard");
    card.innerHTML = "";
    const cd = currentDay();
    if (cd < 1) {
      add(card, 
        h("div", { class: "eyebrow", text: "Starting soon" }),
        h("h2", { text: "Day 1 opens on " + fmtDate(dateOfDay(1)) }),
        h("div", { class: "meta", text: "First topic: " + DAYS[0].topic }));
    } else {
      const n = latestUnlocked();
      const d = DAYS[n - 1];
      const r = history[n];
      const total = dayTotal(d);
      add(card, 
        h("div", { class: "eyebrow", text: cd > TOTAL_DAYS ? "All " + TOTAL_DAYS + " days open" : "Today · Day " + n + " of " + TOTAL_DAYS }),
        h("h2", { text: d.topic }),
        h("div", { class: "meta", text: (d.kind === "rev" ? "🔁 Revision day" : unitShort(d.unit)) + " · " + total + " questions · " + CONFIG.SECONDS_PER_QUESTION + "s each" }),
        r ? h("div", { class: "done-badge", text: "✓ Your score: " + r.score + "/" + r.total }) : null,
        !r && st ? h("div", { class: "streak-warn", text: "🔥 Keep your " + st + "-day streak alive — finish today's test!" }) : null,
        h("button", { class: "hero-btn", type: "button", text: r ? "Try again" : "Start Day " + n + " →", onclick: () => startQuiz(n) }),
        r ? countdownEl() : null);
    }

    // missed days
    const missed = missedDays();
    refreshLive(false);
    renderLevel();
    renderRemind();
    $("#missedWrap").classList.toggle("hidden", !missed.length);
    $("#missedCount").textContent = missed.length;
    const mr = $("#missedRow");
    mr.innerHTML = "";
    missed.forEach((n) => mr.append(h("button", { class: "chip missed", type: "button", onclick: () => openDaySheet(n) }, h("b", { text: "Day " + n }), " · " + DAYS[n - 1].topic)));

    // units & tiles
    const list = $("#unitList");
    list.innerHTML = "";
    UNITS.forEach((u) => {
      const doneU = u.days.filter((n) => history[n]).length;
      const hasToday = u.days.includes(Math.max(1, latestUnlocked()));
      const det = h("details", { class: "unit", open: hasToday || null },
        h("summary", null,
          h("span", { class: "u-num", text: "U" + unitNum(u.name) }),
          h("span", { class: "u-info" },
            h("div", { class: "u-name", text: u.name.replace(/^Unit \d+: /, "") }),
            h("div", { class: "u-meta", text: "Days " + u.days[0] + "–" + u.days[u.days.length - 1] + " · " + doneU + "/" + u.days.length + " done" }),
            h("div", { class: "u-bar" }, h("i", { style: "width:" + pctOf(doneU, u.days.length) + "%" }))),
          h("span", { class: "chev", text: "▾" })),
        h("div", { class: "tiles" }, u.days.map((n) => {
          const open = isUnlocked(n), r = history[n];
          const cls = "tile" + (open ? " open" : " locked") + (r ? " done" : "") + (n === currentDay() ? " today" : "") + (isRev(n) ? " rev" : "");
          return h("button", { class: cls, type: "button", "aria-label": "Day " + n + (open ? "" : " (locked)"), onclick: () => openDaySheet(n) },
            open ? String(n) : "🔒",
            h("small", { text: r ? r.score + "/" + r.total : isRev(n) ? "Revision" : open ? (n === currentDay() ? "Today" : "Open") : "Day " + n }));
        })));
      list.append(det);
    });
  }

  function openDaySheet(n) {
    const d = DAYS[n - 1];
    const open = isUnlocked(n);
    if (!open) { toast("🔒 Day " + n + " unlocks on " + fmtDate(dateOfDay(n))); return; }
    const r = history[n];
    openSheet(h("div", null,
      h("div", { class: "small muted", text: "Day " + n + " · " + fmtDate(dateOfDay(n)) }),
      h("h2", { text: d.topic }),
      h("div", { class: "small muted", text: d.unit, style: "margin-bottom:12px" }),
      h("div", { class: "kv" }, h("span", { class: "muted", text: "Questions" }), h("strong", { text: dayQText(d) })),
      h("div", { class: "kv" }, h("span", { class: "muted", text: "Time" }), h("strong", { text: CONFIG.SECONDS_PER_QUESTION + " sec per question" })),
      h("div", { class: "kv" }, h("span", { class: "muted", text: "Your latest score" }), h("strong", { text: r ? r.score + "/" + r.total + " · " + fmtTime(r.timeSec) : "Not attempted" })),
      h("button", { class: "btn primary block lg", type: "button", style: "margin-top:16px", text: r ? "Try again" : "Start Day " + n, onclick: () => { closeSheet(true); startQuiz(n); } }),
      r ? h("p", { class: "small muted center", text: "Your latest attempt replaces the earlier score." }) : null,
      d.adv.length ? h("button", { class: "btn block adv-btn", type: "button", style: "margin-top:10px",
        text: "🚀 Advanced challenge" + (advHistory[n] ? " · your score " + advHistory[n].score + "/" + advHistory[n].total : " (optional)"),
        onclick: () => { closeSheet(true); startQuiz(n, "adv"); } }) : null));
  }

  // ================= summary loading =================
  let loadingDay = null;
  async function refreshSummary(day) {
    if (!user || currentDay() < 1) return;
    day = Math.max(1, Math.min(day, latestUnlocked()));
    loadingDay = day;
    try {
      const s = await Api.summary(user.admission, day, user.section);
      summaries[day] = s;
      history = {};
      (s.history || []).forEach((r) => (history[r.day] = r));
      advHistory = {};
      (s.advHistory || []).forEach((r) => (advHistory[r.day] = r));
      if (s.name && s.name !== user.name && !store.get("ailms_gname_pending", null)) user.name = s.name;
      if (s.guest !== undefined) { user.guest = !!s.guest; user.guestApproved = !!s.guestApproved; user.guestVerified = !!s.guestVerified; }
      store.set("ailms_user", user);
      if (s.guest && !user.name) askGuestName(false);
      saveCache();
      loadingDay = null;
      if (currentView === "home") renderHome();
      if (currentView === "board") renderBoard();
      if (currentView === "progress") renderProgress();
      updateBrand();
    } catch (e) {
      loadingDay = null;
      if (needPassword(e)) return;
      if (currentView === "board" && !summaries[day]) {
        $("#lbBody").innerHTML = "";
        $("#lbBody").append(h("div", { class: "empty" }, h("div", { class: "e-icon", text: "📡" }), "Couldn't load the leaderboard. Check your internet and try again."));
      }
    }
  }

  // ================= leaderboard =================
  function renderBoard() {
    if (lbDay == null) lbDay = latestUnlocked();
    if (lbSection !== "ALL") lbSection = "MINE"; // students see only Overall and their own section
    $$("#v-board .seg").forEach((b) => b.classList.toggle("active", b.dataset.lb === lbMode));
    $("#lbDayWrap").classList.toggle("hidden", lbMode !== "daily");

    const sel = $("#lbDay");
    if (sel.options.length !== Math.max(0, latestUnlocked())) {
      sel.innerHTML = "";
      for (let n = latestUnlocked(); n >= 1; n--) sel.append(h("option", { value: n, text: "Day " + n + " · " + DAYS[n - 1].topic }));
    }
    sel.value = lbDay;

    const row = $("#lbSecRow");
    row.innerHTML = "";
    ["MINE", "ALL"].forEach((s) => row.append(h("button", {
      class: "chip" + (s === lbSection ? " active" : ""), type: "button", text: s === "ALL" ? "🏫 Overall" : "👥 My section (" + user.section + ")",
      onclick: () => { lbSection = s; renderBoard(); },
    })));

    const body = $("#lbBody");
    body.innerHTML = "";
    const myBar = $("#myRank");
    myBar.classList.add("hidden");
    if (currentDay() < 1) { body.append(h("div", { class: "empty" }, h("div", { class: "e-icon", text: "⏳" }), "The leaderboard opens on Day 1.")); return; }
    const need = lbMode === "daily" ? lbDay : latestUnlocked();
    const s = summaries[need];
    if (!s) {
      if (loadingDay !== need) refreshSummary(need);
      body.append(h("div", { class: "skel", style: "height:190px;margin:18px 0" }));
      for (let i = 0; i < 4; i++) body.append(h("div", { class: "skel", style: "height:58px;margin-bottom:8px" }));
      return;
    }
    const b = s[lbMode];
    const mySec = (b.me && b.me.section) || user.section;
    const rows = lbSection === "ALL" ? b.overall : b.bySection[mySec] || b.bySection[user.section] || [];
    if (!rows.length) {
      body.append(h("div", { class: "empty" }, h("div", { class: "e-icon", text: "🚀" }), "No attempts yet" + (lbSection !== "ALL" ? " in " + mySec : "") + ". Be the first!"));
    } else {
      const me = (r) => !!r.me;
      const sub = (r) => (lbMode === "cumulative" ? r.days + " day" + (r.days > 1 ? "s" : "") + " · " : "") + fmtTime(r.timeSec);
      const top = rows.slice(0, 3);
      const order = [1, 0, 2].filter((i) => top[i]);
      body.append(h("div", { class: "podium" }, order.map((i) => {
        const r = top[i];
        return h("div", { class: "pod " + ["first", "second", "third"][i] + (me(r) ? " me" : "") },
          h("div", { class: "p-av" }, initials(r.name, "G"), h("span", { class: "p-medal", text: ["🥇", "🥈", "🥉"][i] })),
          h("div", { class: "p-name", text: me(r) ? "You" : displayName(r) }),
          h("div", { class: "p-sub", text: r.section + " · " + sub(r) }),
          h("div", { class: "p-block", text: r.score + "/" + r.total }));
      })));
      body.append(h("div", { class: "rank-list" }, rows.slice(3).map((r, i) => h("div", { class: "rank-row" + (me(r) ? " me" : "") },
        h("span", { class: "r-n", text: String(i + 4) }),
        h("span", { class: "r-av", text: initials(r.name, "G") }),
        h("span", { class: "r-info" }, h("div", { class: "r-name", text: me(r) ? "You · " + displayName(r) : displayName(r) }), h("div", { class: "r-sub", text: r.section })),
        h("span", { class: "r-score" }, r.score + "/" + r.total, h("small", { text: sub(r) }))))));
    }
    if (b.me) {
      myBar.innerHTML = "";
      myBar.append(
        h("span", null, "You ", h("b", { text: "#" + (lbSection === "ALL" ? b.me.rank : b.me.sectionRank) })),
        h("span", { class: "mr-main", text: lbSection === "ALL" ? "of " + b.me.of + " · #" + b.me.sectionRank + " in " + b.me.section : "in " + b.me.section + " · #" + b.me.rank + " overall" }),
        h("strong", { text: b.me.score + "/" + b.me.total }));
      myBar.classList.remove("hidden");
    }
    document.body.classList.toggle("has-myrank", !myBar.classList.contains("hidden"));
  }
  $$("#v-board .seg").forEach((b) => (b.onclick = () => { lbMode = b.dataset.lb; renderBoard(); }));
  $("#lbDay").onchange = (e) => { lbDay = Number(e.target.value); renderBoard(); refreshSummary(lbDay); };

  // ================= progress =================
  function renderProgress() {
    const body = $("#progressBody");
    body.innerHTML = "";
    const lu = Math.max(0, latestUnlocked());
    const hs = Object.values(history);
    const done = hs.length;
    const sc = hs.reduce((a, r) => a + r.score, 0), tt = hs.reduce((a, r) => a + r.total, 0);
    let best = null;
    hs.forEach((r) => { if (!best || r.score / r.total > best.score / best.total) best = r; });
    body.append(h("div", { class: "p-cards" },
      h("div", { class: "stat-tile" }, h("div", { class: "v", text: done ? pctOf(sc, tt) + "%" : "–" }), h("div", { class: "l", text: "Average" })),
      h("div", { class: "stat-tile" }, h("div", { class: "v", text: best ? "Day " + best.day : "–" }), h("div", { class: "l", text: "Best day" })),
      h("div", { class: "stat-tile" }, h("div", { class: "v", text: done + "/" + lu }), h("div", { class: "l", text: "Days done" }))));

    if (!done) {
      body.append(h("div", { class: "card empty", style: "margin-top:14px" }, h("div", { class: "e-icon", text: "🌱" }), "Complete your first day to see your progress here."));
      return;
    }

    // me vs my section vs whole school (averages from the server's dayAvg)
    const sm = Object.keys(summaries).map(Number).sort((a, b) => b - a).map((k) => summaries[k]).find((s) => s && s.dayAvg) || {};
    const da = sm.dayAvg || {};
    const sec = user.section;
    const dl = [];
    for (let n = 1; n <= lu; n++) dl.push(n);
    const mine = dl.map((n) => (history[n] ? pctOf(history[n].score, history[n].total) : null));
    const secV = dl.map((n) => (da[n] && da[n].sec && da[n].sec[sec] ? da[n].sec[sec].pct : null));
    const allV = dl.map((n) => (da[n] ? da[n].pct : null));
    const chart = h("div");
    body.append(h("div", { class: "ch-card" },
      h("h3", { text: "📈 My score vs others" }),
      h("div", { class: "ch-sub", text: "Score % each day: you, section " + sec + " average and whole school average. Tap a point for numbers." }),
      chart));
    Charts.line(chart, { labels: dl.map((n) => "D" + n), max: 100, unit: "%", tipLabel: (i) => "Day " + dl[i] + (DAYS[dl[i] - 1] ? " – " + DAYS[dl[i] - 1].topic : ""),
      series: [{ name: "Me", values: mine }, { name: "Section " + sec, values: secV }, { name: "Whole school", values: allV }] });
    // overall comparison on the days I attempted
    const wavg = (get) => { let s = 0, n = 0; dl.forEach((d, i) => { const v = get(d); if (mine[i] != null && v) { s += v.pct * v.n; n += v.n; } }); return n ? Math.round((s / n) * 10) / 10 : null; };
    const secAvg = wavg((d) => da[d] && da[d].sec && da[d].sec[sec]), allAvg = wavg((d) => da[d]);
    const cm = summaries[Object.keys(summaries).map(Number).sort((a, b) => b - a)[0]] || {};
    const rk = cm.cumulative && cm.cumulative.me;
    const cmp = h("div");
    body.append(h("div", { class: "ch-card" },
      h("h3", { text: "⚖️ How do I compare?" }),
      h("div", { class: "ch-sub", text: "Average % on the days you attempted" + (rk ? " · rank #" + rk.sectionRank + " in " + rk.section + ", #" + rk.rank + " of " + rk.of + " in school" : "") }),
      cmp));
    Charts.hbars(cmp, { max: 100, unit: "%", items: [
      { label: "Me", value: pctOf(sc, tt), color: 1 },
      { label: "Section " + sec, value: secAvg, color: 2 },
      { label: "Whole school", value: allAvg, color: 3 }] });

    // unit accuracy from the latest score of each day in that unit
    const unitStats = UNITS.map((u) => {
      let a = 0, c = 0;
      u.days.forEach((n) => { if (history[n] && !isRev(n)) { a += history[n].total; c += history[n].score; } });
      return { u, a, c, p: a ? pctOf(c, a) : null };
    }).filter((x) => x.a);
    const weak = unitStats.filter((x) => x.p < 60);
    body.append(h("div", { class: "card chart-card" },
      h("h3", { text: "Accuracy by unit" }),
      h("div", { class: "hbars" }, unitStats.map((x) => h("div", { class: "hbar" },
        h("div", { class: "hb-top" }, h("span", { text: x.u.name.replace(/^Unit \d+: /, "U" + unitNum(x.u.name) + " · ") }), h("span", { text: x.p + "%" })),
        h("div", { class: "hb-track" }, h("i", { style: "width:" + x.p + "%;background:var(--" + (x.p >= 75 ? "ok" : x.p >= 50 ? "warn" : "bad") + ")" }))))),
      weak.length ? h("div", { class: "tip", text: "💡 Revise: " + weak.map((x) => x.u.name.replace(/^Unit \d+: /, "")).join(", ") + ". Re-attempt those days to improve." } ) : null));
  }

  // ================= quiz =================
  const FIXED_ORDER = /^(both|all of|none of|neither|only statement|a is |\()|statement/i;
  function makeItem(q, rev) {
    const order = q.o.some((o) => FIXED_ORDER.test(o)) ? q.o.map((_, i) => i) : shuffle(q.o.map((_, i) => i));
    return { id: q.id, order, rev, d: { q: q.q, o: q.o, a: q.a, e: q.e } }; // d = question from the server
  }
  function viewQ(item) {
    const q = Object.assign({ id: item.id, day: (BY_ID[item.id] || {}).day }, item.d);
    return { id: q.id, day: q.day, q: q.q, e: q.e, o: item.order.map((i) => q.o[i]), a: item.order.indexOf(q.a) };
  }
  const secPerQ = () => (quiz && quiz.kind === "adv" ? advSeconds() : CONFIG.SECONDS_PER_QUESTION);

  const QKEY = "ailms_quiz";
  // Random ID for this phone/browser, so the teacher can spot one device submitting for many students.
  const deviceId = (() => {
    let d = store.get("ailms_device", "");
    if (!/^[A-Za-z0-9]{12,16}$/.test(d)) {
      const b = new Uint8Array(12);
      if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
      else b.forEach((_, i) => (b[i] = Math.random() * 256));
      d = Array.from(b, (x) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[x % 32]).join("");
      store.set("ailms_device", d);
    }
    return d;
  })();
  const saveQuiz = () => { if (quiz && !quiz.finished) store.set(QKEY, Object.assign({}, quiz, { timer: null })); };

  // The server picks the questions and sends them with a one-time token. After that the quiz runs on the phone
  // (works offline); only Start and the final Submit need the internet.
  let starting = false;
  async function startQuiz(day, kind) {
    if (!isUnlocked(day) || starting) return;
    kind = kind === "adv" ? "adv" : "main";
    if (kind === "adv" && !DAYS[day - 1].adv.length) return;
    starting = true;
    toast("Loading Day " + day + " questions…");
    try {
      const r = await Api.start(user.admission, day, kind, deviceId, user.section);
      if (!r || !r.token || !Array.isArray(r.questions) || !r.questions.length) throw new Error("Couldn't load the questions. Please try again.");
      store.del(QKEY);
      quiz = { admission: user.admission, day, kind, items: r.questions.map((q) => makeItem(q, !!q.rev)), idx: 0, score: 0, time: 0, answers: [], answered: -1, qStart: Date.now(), timer: null, token: r.token, tokenAt: Date.now() };
      saveQuiz();
      enterQuiz();
    } catch (e) {
      if (needPassword(e)) return;
      toast(/fetch|network|load failed|timed? ?out/i.test(e.message) ? "📶 You need internet to start a quiz. Connect and try again." : e.message);
    } finally {
      starting = false;
    }
  }

  function enterQuiz() {
    $("#quizDayLabel").textContent = (quiz.kind === "adv" ? "🚀 Advanced · " : "") + "Day " + quiz.day + " · " + DAYS[quiz.day - 1].topic;
    $("#dots").innerHTML = "";
    quiz.items.forEach(() => $("#dots").append(h("i")));
    show("quiz");
    if (location.hash !== "#quiz") history_push("#quiz");
    showQuestion(true);
  }

  function checkUnfinishedQuiz() {
    const q = store.get(QKEY, null);
    if (!q || !user || q.admission !== user.admission || !isUnlocked(q.day)) return;
    if (!Array.isArray(q.items) || q.items.some((it) => !it.d || !it.d.o) || !q.token) { store.del(QKEY); return; }
    openSheet(h("div", null,
      h("h2", { text: "Continue your quiz?" }),
      h("p", { class: "muted", text: "You left Day " + q.day + " at question " + (q.idx + 1) + " of " + q.items.length + " (" + q.score + " correct so far). Time keeps counting while you're away." }),
      h("button", { class: "btn primary block lg", type: "button", text: "Resume Day " + q.day, onclick: () => { closeSheet(true); quiz = q; enterQuiz(); } }),
      h("button", { class: "btn block", type: "button", style: "margin-top:10px", text: "Discard", onclick: () => { store.del(QKEY); closeSheet(); } })));
  }

  function showQuestion(resumed) {
    if (quiz.answered === quiz.idx) { // resumed after this question was already answered
      if (quiz.idx < quiz.items.length - 1) quiz.idx++;
      else return finish();
    }
    if (!resumed) quiz.qStart = Date.now();
    const item = quiz.items[quiz.idx];
    const q = viewQ(item);
    $("#qCount").textContent = "Question " + (quiz.idx + 1) + " of " + quiz.items.length;
    $$("#dots i").forEach((d, i) => {
      d.className = i === quiz.idx ? "cur" : quiz.answers[i] ? (quiz.answers[i].ok ? "ok" : "bad") : "";
    });
    const tag = $("#qTag");
    tag.className = "tag" + (item.rev ? " rev" : "") + (quiz.kind === "adv" ? " adv" : "");
    tag.textContent = quiz.kind === "adv" ? "🚀 Advanced" : item.rev ? "↻ Revision · Day " + q.day : "★ Today's topic";
    $("#qText").textContent = q.q;
    const opts = $("#options");
    opts.innerHTML = "";
    q.o.forEach((o, i) => opts.append(h("button", { class: "opt", type: "button", onclick: () => answer(i) },
      h("span", { class: "letter", text: LETTERS[i] }), h("span", { text: o }))));
    $("#feedback").classList.add("hidden");
    const nb = $("#nextBtn");
    nb.disabled = true;
    nb.textContent = "Choose an answer";
    saveQuiz();
    startTimer();
    window.scrollTo(0, 0);
  }

  const ARC = 119.4;
  function startTimer() {
    clearInterval(quiz.timer);
    const limit = secPerQ();
    let lastBuzz = null;
    const tick = () => {
      if (!quiz) return;
      const left = Math.max(0, limit - (Date.now() - quiz.qStart) / 1000);
      const sec = Math.ceil(left);
      $("#timerText").textContent = sec;
      $("#timerArc").style.strokeDashoffset = String(ARC * (1 - left / limit));
      $("#timer").classList.toggle("low", left <= 10);
      if (sec <= 5 && sec > 0 && sec !== lastBuzz) { lastBuzz = sec; vibrate(35); }
      if (left <= 0) answer(-1);
    };
    tick();
    quiz.timer = setInterval(tick, 200);
  }

  function answer(choice) {
    if (!quiz || quiz.answered === quiz.idx) return;
    clearInterval(quiz.timer);
    quiz.answered = quiz.idx;
    const item = quiz.items[quiz.idx];
    const q = viewQ(item);
    quiz.time += Math.min(secPerQ(), (Date.now() - quiz.qStart) / 1000);
    const ok = choice === q.a;
    if (ok) quiz.score++;
    quiz.answers[quiz.idx] = { id: q.id, choice, ok, rev: item.rev };
    if (!ok) vibrate(choice === -1 ? [80, 60, 80] : 180);

    $$("#options .opt").forEach((b, i) => {
      b.disabled = true;
      if (i === q.a) b.classList.add("correct");
      else if (i === choice) b.classList.add("wrong");
      else b.classList.add("dim");
    });
    $$("#dots i")[quiz.idx].className = ok ? "ok" : "bad";
    const fb = $("#feedback");
    fb.className = "feedback " + (ok ? "ok" : choice === -1 ? "time" : "bad");
    fb.innerHTML = "";
    add(fb, 
      h("div", { class: "fb-title", text: ok ? "✅ Correct!" : choice === -1 ? "⏰ Time's up!" : "❌ Not quite" }),
      ok ? null : h("div", { class: "fb-ans" }, "Correct answer: ", h("strong", { text: LETTERS[q.a] + ") " + q.o[q.a] })),
      h("div", { class: "fb-exp", text: q.e }));
    const nb = $("#nextBtn");
    nb.disabled = false;
    nb.textContent = quiz.idx === quiz.items.length - 1 ? "See my result →" : "Next question →";
    saveQuiz();
    setTimeout(() => fb.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  }

  $("#nextBtn").onclick = () => {
    if (!quiz || quiz.answered !== quiz.idx) return;
    if (quiz.idx < quiz.items.length - 1) { quiz.idx++; showQuestion(false); }
    else finish();
  };

  function abandonQuiz() {
    if (quiz) clearInterval(quiz.timer);
    quiz = null;
    store.del(QKEY);
  }
  $("#quitBtn").onclick = () => {
    if (!confirm("Quit this quiz? Your progress in this attempt will be lost.")) return;
    abandonQuiz();
    window.history.back();
  };

  // ================= result =================
  let reviewFilter = "all";
  function finish() {
    clearInterval(quiz.timer);
    quiz.finished = true;
    store.del(QKEY);
    const total = quiz.items.length;
    const p = pctOf(quiz.score, total);
    try { window.history.replaceState({ v: "#result" }, "", "#result"); } catch (e) {}
    const isAdv = quiz.kind === "adv", dd = DAYS[quiz.day - 1];
    $("#resDay").textContent = (isAdv ? "🚀 Advanced challenge · " : "") + "Day " + quiz.day + " · " + dd.topic;
    $("#resScore").textContent = quiz.score + "/" + total;
    $("#resPct").textContent = p + "% · " + fmtTime(quiz.time);
    $("#resRing").style.background = "conic-gradient(var(--" + (p >= 75 ? "ok" : p >= 50 ? "warn" : "bad") + ") " + p * 3.6 + "deg, var(--surface-2) 0)";
    $("#resMsg").textContent = p >= 90 ? "Outstanding! 🌟" : p >= 75 ? "Great work! 👏" : p >= 50 ? "Good effort 👍" : "Keep practising 💪";
    const newA = quiz.answers.filter((a) => a && !a.rev), revA = quiz.answers.filter((a) => a && a.rev);
    const split = $("#resSplit");
    split.innerHTML = "";
    if (newA.length) split.append(h("div", null, h("b", { text: newA.filter((a) => a.ok).length + "/" + newA.length }), isAdv ? "Advanced" : "Today's topic"));
    if (revA.length) split.append(h("div", null, h("b", { text: revA.filter((a) => a.ok).length + "/" + revA.length }), "Revision"));
    split.append(h("div", null, h("b", { text: quiz.answers.filter((a) => a && a.choice === -1).length }), "Timed out"));
    reviewFilter = "all";
    $$("#v-result .seg").forEach((b) => b.classList.toggle("active", b.dataset.rv === "all"));
    renderReview();
    $("#resRank").classList.add("hidden");
    const ac = $("#advCard");
    ac.innerHTML = "";
    ac.classList.toggle("hidden", isAdv || !dd.adv.length);
    if (!isAdv && dd.adv.length) {
      const day = quiz.day;
      add(ac,
        h("div", { class: "adv-title", text: "🚀 Elevate your practice to advanced level" }),
        h("div", { class: "small", text: "10 tougher, CBSE-style questions on today's topic · " + advSeconds() + "s each · optional, not counted in the leaderboard" + (advHistory[day] ? " · last score " + advHistory[day].score + "/" + advHistory[day].total : "") }),
        h("button", { class: "btn primary block", type: "button", style: "margin-top:10px", text: "Take the challenge →", onclick: () => startQuiz(day, "adv") }));
    }
    const wasMissed = !isAdv && quiz.day < latestUnlocked() && !history[quiz.day];
    const xpBefore = xpTotal();
    (isAdv ? advHistory : history)[quiz.day] = { day: quiz.day, score: quiz.score, total, timeSec: Math.round(quiz.time) };
    if (wasMissed) store.set("ailms_comeback_" + user.admission, Date.now());
    renderMotive(xpBefore);
    renderCatchUp(isAdv);
    show("result");
    if (p >= 90) confetti();
    setTimeout(() => { if (currentView === "result") pushPopup("result"); }, 2500);

    const rec = {
      admission: user.admission, section: user.section, day: quiz.day, kind: quiz.kind || "main", score: quiz.score, total, timeSec: Math.round(quiz.time),
      token: quiz.token,
      device: deviceId,
      // pick = the option chosen, as its number in the question bank (the server marks it)
      answers: quiz.answers.map((a, i) => a && { id: a.id, pick: a.choice === -1 ? -1 : quiz.items[i].order[a.choice], ok: a.ok ? 1 : 0, timeout: a.choice === -1 ? 1 : 0 }).filter(Boolean),
    };
    saveCache();
    save(rec);
  }

  function renderMotive(xpBefore) {
    const c = $("#motiveCard");
    c.innerHTML = "";
    const x = xpTotal(), gain = x - xpBefore, lvB = levelOf(xpBefore), lv = levelOf(x), st = streak(), nb = newBadges();
    add(c,
      h("div", { class: "m-row" },
        gain > 0 ? h("span", { class: "m-pill", text: "✨ +" + gain + " XP" }) : null,
        st ? h("span", { class: "m-pill", text: "🔥 " + st + "-day streak" }) : null,
        h("span", { class: "m-pill", text: lv.name })),
      lv.i > lvB.i ? h("div", { class: "m-new", text: "🎉 Level up! You are now " + lv.name }) : null,
      nb.map((b) => h("div", { class: "m-new", text: b[1] + " New badge: " + b[2] + " — " + b[3] })),
      lv.next ? h("div", { class: "lv-next", style: "margin-top:8px", text: (lv.next - x) + " XP more to " + lv.nextName }) : null,
      history[latestUnlocked()] ? countdownEl() : null);
    c.classList.remove("hidden");
  }
  function renderCatchUp(isAdv) {
    const c = $("#catchCard");
    c.innerHTML = "";
    const m = isAdv ? [] : missedDays();
    c.classList.toggle("hidden", !m.length);
    if (!m.length) return;
    const n = m[0];
    add(c,
      h("div", { class: "c-title", text: "📌 You missed " + m.length + " day" + (m.length > 1 ? "s" : "") }),
      h("div", { class: "small", text: "Catch up one day at a time — it fills your progress and can repair your 🔥 streak." }),
      h("div", { class: "c-days" }, m.slice(0, 12).map((d, i) => h("span", { class: i === 0 ? "next" : "", text: "Day " + d })), m.length > 12 ? h("span", { text: "+" + (m.length - 12) }) : null),
      h("button", { class: "btn primary block", type: "button", text: "Catch up Day " + n + ": " + DAYS[n - 1].topic + " →", onclick: () => startQuiz(n) }));
  }

  function renderReview() {
    const rv = $("#review");
    rv.innerHTML = "";
    const list = quiz.answers.map((a, i) => ({ a, i })).filter((x) => x.a && (reviewFilter === "all" || !x.a.ok));
    if (!list.length) { rv.append(h("div", { class: "empty" }, h("div", { class: "e-icon", text: "🎯" }), "No wrong answers. Perfect!")); return; }
    list.forEach(({ a, i }) => {
      const q = viewQ(quiz.items[i]);
      rv.append(h("div", { class: "rv" + (a.ok ? "" : " bad") },
        h("div", { class: "rq", text: i + 1 + ". " + q.q }),
        h("div", { class: "ra" },
          a.ok ? "✅ " : a.choice === -1 ? "⏰ Not answered · " : "❌ You chose " + LETTERS[a.choice] + " · ",
          h("strong", { text: "Answer: " + LETTERS[q.a] + ") " + q.o[q.a] })),
        h("div", { class: "rexp", text: q.e })));
    });
  }
  $$("#v-result .seg").forEach((b) => (b.onclick = () => {
    reviewFilter = b.dataset.rv;
    $$("#v-result .seg").forEach((x) => x.classList.toggle("active", x === b));
    renderReview();
  }));

  async function save(rec) {
    const st = $("#saveStatus"), retry = $("#retrySave");
    st.className = "save-status";
    st.textContent = "Saving your score…";
    retry.classList.add("hidden");
    try {
      await Api.submit(rec);
      st.className = "save-status ok";
      st.textContent = "✓ Score saved" + (Api.demo ? " (demo)" : "");
      removePending(rec);
      if (rec.kind !== "adv") showRank(rec.day);
    } catch (e) {
      if (/PASSWORD_REQUIRED/.test(e.message)) {
        addPending(rec);
        st.className = "save-status bad";
        st.textContent = "Not saved yet: log in with your password and it will be sent automatically.";
        return;
      }
      if (/session|too fast|too many/i.test(e.message)) { // rejected by the anti-script check: retrying won't help
        st.className = "save-status bad";
        st.textContent = "Not saved: " + e.message;
        removePending(rec);
        return;
      }
      st.className = "save-status bad";
      st.textContent = "Not saved yet (" + e.message + "). We'll retry automatically when you're online.";
      addPending(rec);
      retry.classList.remove("hidden");
      retry.onclick = () => save(rec);
    }
  }
  async function showRank(day) {
    try {
      const s = await Api.summary(user.admission, day, user.section);
      summaries[day] = s;
      saveCache();
      const me = s.daily.me;
      if (me && currentView === "result") {
        const el = $("#resRank");
        el.textContent = "🏅 #" + me.sectionRank + " in " + me.section + " · #" + me.rank + " of " + me.of + " overall today";
        el.classList.remove("hidden");
      }
    } catch (e) {}
  }

  $("#homeBtn").onclick = () => { quiz = null; history_push("#home"); route(); };
  $("#shareBtn").onclick = async () => {
    const text = "I scored " + $("#resScore").textContent + " on Day " + (quiz ? quiz.day : "") + " of AI Daily Practice (Class 10)! 🤖 Try today's quiz:";
    const url = location.origin + location.pathname;
    if (navigator.share) { try { await navigator.share({ title: "AI Daily Practice", text, url }); } catch (e) {} }
    else window.open("https://wa.me/?text=" + encodeURIComponent(text + " " + url), "_blank", "noopener");
  };

  // ================= pending (offline) saves =================
  function addPending(rec) {
    const same = (r) => r.admission === rec.admission && r.day === rec.day && (r.kind || "main") === (rec.kind || "main");
    const p = store.get("ailms_pending", []).filter((r) => !same(r));
    p.push(rec);
    store.set("ailms_pending", p);
  }
  function removePending(rec) {
    store.set("ailms_pending", store.get("ailms_pending", []).filter((r) => !(r.admission === rec.admission && r.day === rec.day && (r.kind || "main") === (rec.kind || "main"))));
  }
  async function flushPending() {
    const list = store.get("ailms_pending", []);
    if (!list.length) return;
    let sent = 0;
    for (const rec of list) {
      try { await Api.submit(rec); removePending(rec); sent++; } catch (e) { if (needPassword(e)) break; if (/session|too fast|too many/i.test(e.message)) { removePending(rec); continue; } break; }
    }
    if (sent) { toast("✓ " + sent + " saved score" + (sent > 1 ? "s" : "") + " synced"); if (currentView === "home") refreshSummary(latestUnlocked()); }
  }
  function updateOnline() {
    $("#offlinePill").classList.toggle("hidden", navigator.onLine !== false || Api.demo);
    if (navigator.onLine) flushPending();
  }
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);

  // ================= confetti =================
  function confetti() {
    const c = $("#confetti");
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = c.getContext("2d");
    const W = (c.width = innerWidth * devicePixelRatio), H = (c.height = innerHeight * devicePixelRatio);
    const colors = ["#5b4ff5", "#8b5cf6", "#f2b01e", "#0f9d6b", "#e0453a", "#38bdf8"];
    const parts = Array.from({ length: 140 }, () => ({
      x: W / 2, y: H * 0.35, vx: (Math.random() - 0.5) * 18 * devicePixelRatio, vy: (Math.random() * -16 - 4) * devicePixelRatio,
      s: (Math.random() * 6 + 4) * devicePixelRatio, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: colors[(Math.random() * colors.length) | 0],
    }));
    let frame = 0;
    (function draw() {
      ctx.clearRect(0, 0, W, H);
      parts.forEach((p) => { p.vy += 0.45 * devicePixelRatio; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
      if (++frame < 160) requestAnimationFrame(draw); else ctx.clearRect(0, 0, W, H);
    })();
  }

  // ================= install (PWA) =================
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstall = e;
    const until = store.get("ailms_install_later", 0);
    if (Date.now() > until) $("#installCard").classList.remove("hidden");
  });
  async function promptInstall() {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    try { await deferredInstall.userChoice; } catch (e) {}
    deferredInstall = null;
    $("#installCard").classList.add("hidden");
  }
  $("#installNow").onclick = promptInstall;
  $("#installLater").onclick = () => { store.set("ailms_install_later", Date.now() + 7 * 86400000); $("#installCard").classList.add("hidden"); };
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }

  // ================= boot =================
  function boot() {
    if (Api.demo) $("#demoPill").classList.remove("hidden");
    updateOnline();
    if (!user) { showLogin(""); return; }
    loadCache();
    updateBrand();
    try { window.history.replaceState({ v: "base" }, "", TAB_VIEWS.includes(location.hash.slice(1)) ? location.hash : "#home"); } catch (e) {}
    route();
    checkUnfinishedQuiz();
    setTimeout(refreshPushQuietly, 4000);
    setTimeout(() => { if (currentView === "home" && !sheetOpen && !quiz) pushPopup("open"); }, 1800);
    flushGuestName();
    setInterval(() => refreshLive(true), 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshLive(false); });
  }
  boot();
})();
