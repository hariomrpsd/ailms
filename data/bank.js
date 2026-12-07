// Course outline registry. data/outline.js calls addDay(day, unit, topic, count) once per topic day.
// The question text lives in the Google Sheet (Bank tab): the server sends a day's questions only when
// that day is started, so locked days can't be read from the website files.
// (A full question array [question, [A, B, C, D], correctIndex, explanation] also works, for offline copies.)
const QUESTION_BANK = [];
const stubs = (n) => Array.from({ length: n }, () => ["", [], -1, ""]);

function addDay(day, unit, topic, questions) {
  if (typeof questions === "number") questions = stubs(questions);
  QUESTION_BANK[day - 1] = {
    day,
    unit,
    topic,
    questions: questions.map((x, i) => ({
      id: "d" + day + "q" + (i + 1),
      day,
      q: x[0],
      o: x[1],
      a: x[2],
      e: x[3],
    })),
  };
}

// Standard Assertion–Reason options (CBSE format).
const AR = [
  "Both A and R are correct, and R is the correct explanation of A",
  "Both A and R are correct, but R is not the correct explanation of A",
  "A is correct, but R is incorrect",
  "A is incorrect, but R is correct",
];

// Advanced (optional) questions: addAdv(topicDay, questions) — same format, ids "a{topic}q{n}".
const ADV_BANK = [];
function addAdv(topicDay, questions) {
  if (typeof questions === "number") questions = stubs(questions);
  ADV_BANK[topicDay - 1] = questions.map((x, i) => ({ id: "a" + topicDay + "q" + (i + 1), day: topicDay, adv: true, q: x[0], o: x[1], a: x[2], e: x[3] }));
}

// Calendar plan: after every 6 topic days comes 1 revision day (5 random questions from each of
// those 6 days = 30). The last block (5 topics) gets a final revision day too (6 from each).
// Returns one object per calendar day: { day, kind: "topic"|"rev", unit, topic, questions, prev, from, adv }.
// Question ids stay tied to the topic ("d{topic}q{n}"); q.day is set to the calendar day.
function buildSchedule() {
  if (buildSchedule.cache) return buildSchedule.cache;
  const topics = QUESTION_BANK.filter(Boolean);
  const days = [];
  let block = [], lastTopic = null;
  const addRev = () => {
    const a = block[0].day, b = block[block.length - 1].day;
    days.push({ day: days.length + 1, kind: "rev", unit: block[block.length - 1].unit, topic: "Revision Day · Days " + a + "–" + b, questions: [], from: block, adv: [] });
    block = [];
  };
  topics.forEach((t) => {
    const d = { day: days.length + 1, kind: "topic", topicNo: t.day, unit: t.unit, topic: t.topic, questions: t.questions, prev: lastTopic, from: [], adv: ADV_BANK[t.day - 1] || [] };
    d.questions.forEach((q) => (q.day = d.day));
    d.adv.forEach((q) => (q.day = d.day));
    days.push(d);
    block.push(d);
    lastTopic = d;
    if (block.length === 6) addRev();
  });
  if (block.length) addRev();
  return (buildSchedule.cache = days);
}
