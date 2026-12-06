// ============================================================
//  SETTINGS — edit these values, then re-upload the site.
// ============================================================
const CONFIG = {
  // Shown under the title (e.g. "Your School Name"). Leave "" to hide.
  SCHOOL_NAME: "RPS Dharuhera",

  // Fixed class.
  CLASS_NAME: "10",

  // Sections students can choose from.
  SECTIONS: ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8", "F1", "F2", "F3", "ALPHA-1", "ALPHA-2", "ALPHA-3"],

  // Day 1 opens on this date (YYYY-MM-DD). Day 2 opens the next calendar
  // day, and so on. Future days stay locked; past days stay open.
  START_DATE: "2026-11-30",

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
  API_URL: "https://script.google.com/macros/s/AKfycbzvIqsuent59_LeYAETyLSIpwVgoxYTg8rOrsPFC-jvV2hmpNNbxWuk6ZEnp_3x7nqV/exec",
  // ---- Reminders ----
  // Daily reminder times (24 h, India time) for the calendar alarms. Push
  // notifications are sent at the same times by the Apps Script triggers.
  REMINDER_TIMES: ["06:00", "16:00", "20:00"],
  // Firebase web config + Web Push (VAPID) public key, for push notifications.
  // These are public values (safe to publish). Leave FIREBASE null to hide the
  // "Turn on notifications" button.
  FIREBASE: {
    apiKey: "AIzaSyAWH8HNdtvxb9awplztfMLNGW_QtLxO9AA",
    authDomain: "ailms-reminders.firebaseapp.com",
    projectId: "ailms-reminders",
    storageBucket: "ailms-reminders.firebasestorage.app",
    messagingSenderId: "784721781726",
    appId: "1:784721781726:web:a8ba940ddb54768584f34f",
  },
  FIREBASE_VAPID_KEY: "BCBx2eUy5FXjY4sf0UJXW9mZlFIMqp4-HupqD_CaLZ3cMa-DsJrXp-SudEJNvo1-5sKKfERFEkE48FbRxGeZRtA",
};
