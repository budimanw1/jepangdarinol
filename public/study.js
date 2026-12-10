const timer = document.querySelector('#study-timer');
const timerOutput = document.querySelector('#study-clock');
const timerStatus = document.querySelector('#study-status');
const timerToggle = document.querySelector('#study-toggle');
const goalInput = document.querySelector('#study-goal');
const dayCount = document.querySelector('#study-count');
const studyKey = 'jdn-study-clock-v1';
const focusMs = 25 * 60_000;
const breakMs = 5 * 60_000;
let studyState = { phase: 'focus', remaining: focusMs, ends: null, goal: 2, day: '', count: 0 };
try {
  const saved = JSON.parse(localStorage.getItem(studyKey));
  if (saved && ['focus', 'break'].includes(saved.phase) && [2, 3].includes(saved.goal)
      && Number.isFinite(saved.remaining) && (saved.ends === null || Number.isFinite(saved.ends))) {
    studyState = saved;
  }
} catch {}

function localDay(time) {
  const date = new Date(time);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
}
function saveStudy() {
  try { localStorage.setItem(studyKey, JSON.stringify(studyState)); } catch {}
}
function tickStudy() {
  const now = Date.now();
  if (studyState.ends !== null && studyState.ends <= now) {
    if (studyState.phase === 'focus') {
      const completion = localDay(studyState.ends);
      studyState.count = studyState.day === completion ? studyState.count + 1 : 1;
      studyState.day = completion;
      studyState.phase = 'break';
      studyState.remaining = breakMs;
      studyState.ends += breakMs;
      timerStatus.textContent = 'Sesi belajar selesai. Istirahat lima menit.';
    }
    if (studyState.phase === 'break' && studyState.ends <= now) {
      studyState.phase = 'focus';
      studyState.remaining = focusMs;
      studyState.ends = null;
      timerStatus.textContent = 'Istirahat selesai. Mulai lagi saat siap.';
    }
    saveStudy();
  }
  const seconds = Math.ceil((studyState.ends === null ? studyState.remaining : studyState.ends - now) / 1000);
  timerOutput.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  timer.querySelector('#study-phase').textContent = studyState.phase === 'focus' ? 'Fokus' : 'Istirahat';
  timerToggle.textContent = studyState.ends === null ? 'Mulai / lanjutkan' : 'Jeda';
  const today = studyState.day === localDay(now) ? studyState.count : 0;
  dayCount.textContent = 'Hari ini ' + today + ' dari ' + studyState.goal + ' sesi';
}
timerToggle.addEventListener('click', () => {
  tickStudy();
  if (studyState.ends === null) {
    studyState.ends = Date.now() + studyState.remaining;
  } else {
    studyState.remaining = Math.max(0, studyState.ends - Date.now());
    studyState.ends = null;
  }
  saveStudy();
  tickStudy();
});
timer.querySelector('#study-reset').addEventListener('click', () => {
  studyState.phase = 'focus';
  studyState.remaining = focusMs;
  studyState.ends = null;
  timerStatus.textContent = 'Pengatur waktu diatur ulang.';
  saveStudy();
  tickStudy();
});
goalInput.value = studyState.goal;
goalInput.addEventListener('change', () => {
  studyState.goal = Number(goalInput.value);
  saveStudy();
  tickStudy();
});
tickStudy();
setInterval(tickStudy, 1000);
