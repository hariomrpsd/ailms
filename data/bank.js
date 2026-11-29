// Question bank registry. Each unit file calls addDay(...) once per day.
// Question format: [question, [optA, optB, optC, optD], correctIndex(0-3), explanation]
const QUESTION_BANK = [];

function addDay(day, unit, topic, questions) {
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
