// ============================================================
//  SETTINGS — edit these values, then re-upload the site.
// ============================================================
const CONFIG = {
  // Shown under the title (e.g. "Your School Name"). Leave "" to hide.
  SCHOOL_NAME: "RPS Public School, Dharuhera",                 // ✏️ STEP 6: optional, e.g. "My School Name"

  // Fixed class.
  CLASS_NAME: "10",

  // Sections students can choose from.
  SECTIONS: ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "ALPHA-1", "ALPHA-2", "ALPHA-3", "F1", "F2", "F3"],

  // Day 1 opens on this date (YYYY-MM-DD). Day 2 opens the next calendar
  // day, and so on. Future days stay locked; past days stay open.
  START_DATE: "2026-11-30",        // ✏️ STEP 6: CHANGE to the date Day 1 should open (YYYY-MM-DD)

  // Seconds allowed per question.
  SECONDS_PER_QUESTION: 60,

  // New questions from the day's topic + random revision questions
  // from all earlier days.
  NEW_PER_DAY: 10,
  REVISION_PER_DAY: 10,

  // How many names to show in each leaderboard.
  LEADERBOARD_SIZE: 10,

  // Paste your Google Apps Script Web App URL here (ends with /exec).
  // Leave "" to run in DEMO mode (scores saved only in this browser).
  API_URL: "",                     // ✏️ STEP 6: PASTE your Web app URL between the quotes
  // ---- Reminders ----
  REMINDER_TIMES: ["06:00", "16:00", "20:00"],
  // Optional push notifications (see HOW-TO-DEPLOY). Leave null to hide.
  FIREBASE: null,
  FIREBASE_VAPID_KEY: "",
};
