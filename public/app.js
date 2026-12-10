async function setupLessons() {
  const cards = document.querySelector('#lesson-cards');
  const progress = document.querySelector('#progress');
  const dialog = document.querySelector('#modal');
  const content = document.querySelector('#dialog-content');
  const recommendation = document.querySelector('#recommendation');
  const skills = document.querySelector('#skill-list');
  const account = document.body.dataset.dashboard === 'true' || Boolean(await request('/api/session')
    .then(({ user }) => user).catch(() => null));
  let lessons;
  let saved = [];
  let best = {};
  const storageKey = 'jepangdarinol-completed';
  const scoreKey = 'jepangdarinol-n5-scores';
  try {
    lessons = await request('/api/lessons');
    if (account) {
      const dashboard = window.learningDashboard || await request('/api/dashboard');
      saved = dashboard.progress;
      best = dashboard.best || {};
      if (dashboard.subscription) {
        const premium = await request('/api/lessons/premium');
        const unlocked = new Map(premium.lessons.map(lesson => [lesson.id, lesson]));
        lessons = lessons.map(lesson => unlocked.get(lesson.id) || lesson);
      }
    } else {
      saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      best = JSON.parse(localStorage.getItem(scoreKey) ?? '{}') || {};
    }
  } catch (error) {
    if (!lessons) {
      cards.textContent = error.message;
      return;
    }
    if (account) cards.textContent = error.message;
  }
  const completed = new Set(lessons.filter(lesson => Array.isArray(saved) && saved.includes(lesson.id)).map(lesson => lesson.id));
  if (typeof best !== 'object' || Array.isArray(best)) best = {};
  function groupLessons(key) {
    const groups = new Map();
    for (const lesson of lessons) {
      if (!groups.has(lesson[key])) groups.set(lesson[key], []);
      groups.get(lesson[key]).push(lesson);
    }
    return groups;
  }

  function renderProgress() {
    const available = lessons.filter(lesson => Array.isArray(lesson.questions));
    const count = available.filter(lesson => completed.has(lesson.id)).length;
    progress.textContent = count + ' dari ' + available.length + ' selesai';
    for (const card of cards.querySelectorAll('[data-lesson]')) {
      const id = card.dataset.lesson;
      const score = Number.isFinite(best[id]) ? ' · Terbaik ' + best[id] + '%' : '';
      if (card.dataset.locked !== 'true') card.querySelector('.card-action').textContent = (completed.has(id) ? '✓ Selesai' : 'Buka materi →') + score;
    }
    const next = available.find(lesson => !completed.has(lesson.id));
    recommendation.replaceChildren();
    const label = document.createElement('strong');
    label.textContent = next ? 'Rekomendasi berikutnya' : 'Jalur latihan selesai';
    const summary = document.createElement('p');
    summary.textContent = next
      ? next.title + (Number.isFinite(best[next.id]) ? ' · Ulangi materi dan periksa pembahasan kuis.' : ' · Pelajaran berikutnya dalam jalur N5.')
      : 'Ulangi simulasi mini untuk menyegarkan ingatan.';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button primary compact';
    button.textContent = next ? 'Buka rekomendasi →' : 'Ulangi simulasi →';
    button.addEventListener('click', () => openLesson(next || available.at(-1)));
    recommendation.append(label, summary, button);
    if (skills) {
      skills.replaceChildren();
      for (const [skill, units] of groupLessons('skill')) {
        const tile = document.createElement('li');
        const count = units.filter(lesson => completed.has(lesson.id)).length;
        tile.textContent = skill + ' · ' + count + '/' + units.length;
        skills.append(tile);
      }
    }
  }

  function openLesson(lesson) {
    content.innerHTML = `
      <p class="eyebrow">${lesson.stage}</p>
      <h2 id="dialog-title">${lesson.title}</h2>
      <p class="sub">${lesson.explanation}</p>
      ${lesson.passage ? `<blockquote class="reading-passage" lang="ja">${lesson.passage}</blockquote>` : ''}
      ${lesson.examples.length ? `<div class="examples">
        ${lesson.examples.map(([symbol, reading]) => `<div class="example"><span lang="ja">${symbol}</span>${reading}</div>`).join('')}
      </div>` : ''}
      <form id="quiz">
        ${lesson.questions.map((question, index) => `<fieldset><legend>${index + 1}. ${question.prompt}</legend>
          ${question.audio ? `<audio controls preload="none" aria-label="Audio soal ${index + 1}"><source src="${question.audio}" type="audio/mpeg"></audio><p class="audio-status" role="status"></p>` : ''}
          ${question.options.map(option => `<label class="option"><input type="radio" name="answer-${index}" required> ${option}</label>`).join('')}
        </fieldset>`).join('')}
        <button class="button primary" type="submit">Cek jawaban</button>
        <p class="feedback" role="status"></p><ol class="quiz-results"></ol>
      </form>`;
    const quiz = content.querySelector('#quiz');
    const fields = Array.from(quiz.querySelectorAll('fieldset'));
    fields.forEach((field, index) => {
      Array.from(field.querySelectorAll('input')).forEach((input, option) => {
        input.value = lesson.questions[index].options[option];
      });
    });
    const players = quiz.querySelectorAll('audio');
    for (const audio of players) {
      audio.addEventListener('play', () => {
        for (const other of players) if (other !== audio) other.pause();
      });
      audio.querySelector('source').addEventListener('error', () => {
        audio.nextElementSibling.textContent = 'Audio belum dapat dimuat. Periksa koneksi lalu buka ulang materi.';
      });
    }
    let attempt;
    let lastSelection;
    quiz.addEventListener('submit', async event => {
      event.preventDefault();
      const feedback = quiz.querySelector('.feedback');
      const answers = fields.map(field => field.querySelector('input:checked').value);
      const selection = JSON.stringify(answers);
      if (selection !== lastSelection) attempt = crypto.randomUUID();
      lastSelection = selection;
      const submit = quiz.querySelector('[type=submit]');
      submit.disabled = true;
      try {
        const result = await request('/api/quiz', { lesson: lesson.id, answers, attempt, account });
        lastSelection = null;
        const percent = Math.floor(result.score * 100 / result.total);
        best[lesson.id] = Math.max(best[lesson.id] || 0, percent);
        if (result.passed) completed.add(lesson.id);
        if (!account) {
          try {
            localStorage.setItem(storageKey, JSON.stringify([...completed]));
            localStorage.setItem(scoreKey, JSON.stringify(best));
          } catch {}
        }
        feedback.textContent = result.score + '/' + result.total + ' benar. ' +
          (result.passed ? 'Pelajaran selesai.' : 'Target latihan 70%. Tinjau pembahasan dan coba lagi.');
        const results = quiz.querySelector('.quiz-results');
        results.replaceChildren();
        for (const item of result.results) {
          const line = document.createElement('li');
          line.textContent = (item.correct ? 'Benar · ' : 'Perlu diulang · ') + item.explanation;
          results.append(line);
        }
        renderProgress();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    dialog.showModal();
  }

  dialog.addEventListener('close', () => {
    for (const audio of content.querySelectorAll('audio')) audio.pause();
  });
  let stageNumber = 0;
  for (const [stage, units] of groupLessons('stage')) {
    const block = document.createElement('section');
    block.className = 'path-stage';
    const title = document.createElement('h3');
    title.textContent = ++stageNumber + '. ' + stage;
    const grid = document.createElement('div');
    grid.className = 'cards';
    for (const lesson of units) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'card';
      card.dataset.lesson = lesson.id;
      card.innerHTML = `<span class="kana" lang="ja" aria-hidden="true">${lesson.icon}</span><span class="card-title">${lesson.title}</span><span class="card-description">${lesson.description}</span><span class="card-action"></span>`;
      if (lesson.premium && !Array.isArray(lesson.questions)) {
        card.dataset.locked = 'true';
        card.querySelector('.card-action').textContent = 'Premium · Lihat paket →';
        card.addEventListener('click', () => { location.href = '/bayar'; });
      } else {
        card.addEventListener('click', () => openLesson(lesson));
      }
      grid.append(card);
    }
    block.append(title, grid);
    cards.append(block);
  }
  renderProgress();
}

const plans = [
  { name: 'JepangDariNol Gratis', price: 0 },
  { name: 'JepangDariNol Plus', price: 17900, id: 'plus' },
  { name: 'JepangDariNol Pro', price: 27900, id: 'pro' },
  { name: 'JepangDariNol Premium', price: 47900, id: 'premium' },
  { name: 'JepangDariNol Intensif', price: 199000, id: 'intensif' }
];
const priceFormatter = new Intl.NumberFormat('id-ID');
const planList = document.querySelector('#plan-list');

for (const plan of planList ? plans : []) {
  const card = document.createElement('article');
  card.className = 'plan-card';
  const price = 'Rp' + priceFormatter.format(plan.price);
  if (plan.price === 0) {
    card.classList.add('free-plan');
    card.innerHTML = `
      <h3>${plan.name}</h3>
      <p class="price">${price}</p>
      <p class="plan-description">Jalur N5 dan kuis interaktif.</p>
      <a class="button primary" href="#belajar">Mulai gratis <span aria-hidden="true">→</span></a>`;
    planList.append(card);
    continue;
  }
  card.innerHTML = `
    <h3>${plan.name}</h3>
    <p class="price">${price} <small>/ bulan</small></p>
    <button type="button" class="button secondary" aria-label="Lihat detail ${plan.name}">Lihat detail paket <span aria-hidden="true">→</span></button>`;
  card.querySelector('button').addEventListener('click', () => {
    const dialog = document.querySelector('#modal');
    const content = document.querySelector('#dialog-content');
    content.innerHTML = `
      <p class="eyebrow">PAKET BULANAN</p>
      <h2 id="dialog-title">${plan.name}</h2>
      <p class="price">${price} <small>/ bulan</small></p>
      <p class="sub">Akses materi premium selama 30 hari setelah pembayaran diverifikasi. Nominal di halaman bayar mencakup kode unik.</p>
      <a class="button primary" href="/bayar?paket=${plan.id}">Bayar lewat QRIS →</a>`;
    dialog.showModal();
  });
  planList.append(card);
}

if (document.body.dataset.dashboard !== 'true') {
  setupLessons();
  request('/api/session').then(({ user }) => {
    if (user) {
      const link = document.querySelector('.account-link');
      link.href = '/dashboard';
      link.textContent = 'Dasbor';
    }
  }).catch(() => {});
}
