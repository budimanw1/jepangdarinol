async function setupLessons() {
  const cards = document.querySelector('#lesson-cards');
  const progress = document.querySelector('#progress');
  const dialog = document.querySelector('#modal');
  const content = document.querySelector('#dialog-content');
  let lessons;
  try {
    lessons = await request('/api/lessons');
  } catch (error) {
    cards.textContent = error.message;
    return;
  }
  const storageKey = 'jepangdarinol-completed';
  let saved = [];
  try {
    saved = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  } catch {}
  if (document.body.dataset.dashboard === 'true') saved = window.accountProgress;
  const completed = new Set(lessons.filter(lesson => Array.isArray(saved) && saved.includes(lesson.id)).map(lesson => lesson.id));

  function renderProgress() {
    progress.textContent = completed.size + ' dari ' + lessons.length + ' selesai';
    for (const card of cards.querySelectorAll('button')) {
      card.querySelector('.card-action').textContent = completed.has(card.dataset.lesson) ? '✓ Selesai · Ulangi materi' : 'Buka materi →';
    }
  }

  function openLesson(lesson) {
    content.innerHTML = `
      <p class="eyebrow">MATERI PEMULA</p>
      <h2 id="dialog-title">${lesson.title}</h2>
      <p class="sub">${lesson.explanation}</p>
      <div class="examples ${lesson.id === 'ungkapan' ? 'examples-wide' : ''}">
        ${lesson.examples.map(([symbol, reading]) => `<div class="example"><span lang="ja">${symbol}</span>${reading}</div>`).join('')}
      </div>
      <form id="quiz">
        <fieldset><legend>${lesson.question}</legend>
          ${lesson.options.map(option => `<label class="option"><input type="radio" name="answer" value="${option}" required> ${option}</label>`).join('')}
        </fieldset>
        <button class="button primary" type="submit">Cek jawaban</button>
        <p class="feedback" role="status"></p>
      </form>`;
    const quiz = content.querySelector('#quiz');
    quiz.addEventListener('submit', async event => {
      event.preventDefault();
      const feedback = quiz.querySelector('.feedback');
      const answer = new FormData(quiz).get('answer');
      const submit = quiz.querySelector('button');
      submit.disabled = true;
      try {
        const result = await request('/api/quiz', { lesson: lesson.id, answer, account: document.body.dataset.dashboard === 'true' });
        if (!result.correct) {
          feedback.textContent = 'Coba lagi. Lihat contoh di atas dan pilih jawaban lain.';
          return;
        }
        completed.add(lesson.id);
        if (document.body.dataset.dashboard !== 'true') {
          try { localStorage.setItem(storageKey, JSON.stringify([...completed])); } catch {}
        }
        feedback.textContent = 'Benar! Pelajaran ini sudah selesai.';
        renderProgress();
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    dialog.showModal();
  }

  for (const lesson of lessons) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.dataset.lesson = lesson.id;
    card.innerHTML = `<span class="kana" lang="ja" aria-hidden="true">${lesson.icon}</span><span class="card-title">${lesson.title}</span><span class="card-description">${lesson.description}</span><span class="card-action"></span>`;
    card.addEventListener('click', () => openLesson(lesson));
    cards.append(card);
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
      <p class="plan-description">Tiga materi pemula dan kuis.</p>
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
      <p class="sub">Kamu bisa mencatat minat paket ini. Belum ada tagihan.</p>
      <a class="button primary" href="/akun?paket=${plan.id}#paket">Catat minat →</a>`;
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
