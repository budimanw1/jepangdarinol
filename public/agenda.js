const examClock = document.querySelector('#exam-countdown');
const examEvent = document.querySelector('#exam-event');
const examRemaining = document.querySelector('#exam-remaining');
const examDate = document.querySelector('#exam-date');
const dayMs = 24 * 60 * 60 * 1000;
// Prometric lists a date for the closing day and an approximate time for the next opening.
const closingDay = Date.parse('2027-01-12T00:00:00+07:00');
const nextOpening = Date.parse('2027-01-26T08:00:00+07:00');
const nextClosingDay = Date.parse('2027-03-05T00:00:00+07:00');

function calendarCountdown(now, day) {
  const days = Math.ceil((day - now) / dayMs);
  return days > 0 ? days + ' hari lagi' : 'Hari batas reservasi';
}

function refreshExamCountdown() {
  const now = Date.now();
  examClock.hidden = false;

  if (now < closingDay + dayMs) {
    examEvent.textContent = 'Batas reservasi JFT-Basic';
    examRemaining.textContent = calendarCountdown(now, closingDay);
    examDate.textContent = '12 Januari 2027 · Cek jam penutupan di Prometric.';
  } else if (now < nextOpening) {
    examEvent.textContent = 'Reservasi JFT-Basic berikutnya dibuka';
    const hours = Math.ceil((nextOpening - now) / (60 * 60 * 1000));
    const days = Math.floor(hours / 24);
    examRemaining.textContent = (days ? days + ' hari ' : '') + hours % 24 + ' jam lagi';
    examDate.textContent = '26 Januari 2027 · Sekitar 08.00 WIB.';
  } else if (now < nextClosingDay + dayMs) {
    examEvent.textContent = 'Batas reservasi gelombang berikutnya';
    examRemaining.textContent = calendarCountdown(now, nextClosingDay);
    examDate.textContent = '5 Maret 2027 · Cek jam penutupan di Prometric.';
  } else {
    examClock.hidden = true;
    return false;
  }
  return true;
}

if (refreshExamCountdown()) {
  const timer = setInterval(() => {
    if (!refreshExamCountdown()) clearInterval(timer);
  }, 1000);
}
