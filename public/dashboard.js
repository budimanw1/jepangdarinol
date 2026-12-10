const statusMessage = document.querySelector('#system-status');
const auth = document.querySelector('#auth');
const workspace = document.querySelector('#dashboard');
const authForm = document.querySelector('#auth-form');
const logout = document.querySelector('#logout');
const mailList = document.querySelector('#mail-list');

function updateAuthForm() {
  const register = location.hash === '#daftar';
  const label = register ? 'Daftar gratis' : 'Masuk';
  document.querySelector('#auth-title').textContent = label;
  document.querySelector('#name-label').hidden = !register;
  document.querySelector('#password-hint').hidden = !register;
  document.querySelector('#recovery-options').hidden = register;
  authForm.elements.name.required = register;
  authForm.elements.password.minLength = register ? 12 : 0;
  authForm.elements.password.autocomplete = register ? 'new-password' : 'current-password';
  authForm.querySelector('button').textContent = label;
}

function renderMail(mail) {
  const unread = mail.filter(message => message.direction === 'in' && !message.read_at).length;
  document.querySelector('#unread').textContent = unread ? '(' + unread + ')' : '';
  mailList.replaceChildren();
  if (!mail.length) mailList.textContent = 'Belum ada pesan.';
  for (const message of mail) {
    const item = document.createElement('details');
    const heading = document.createElement('summary');
    const body = document.createElement('p');
    const date = document.createElement('p');
    const type = message.direction === 'out' ? 'Terkirim' : message.read_at ? 'Masuk' : 'Baru';
    heading.textContent = type + ' · ' + message.subject;
    body.textContent = message.body;
    body.className = 'mail-body';
    date.textContent = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
      .format(new Date(message.created_at));
    item.append(heading, date, body);
    mailList.append(item);
    item.addEventListener('toggle', async () => {
      if (!item.open || message.direction !== 'in' || message.read_at) return;
      try {
        await request('/api/mail/read', { id: message.id });
        message.read_at = new Date().toISOString();
        heading.textContent = 'Masuk · ' + message.subject;
        const remaining = mail.filter(entry => entry.direction === 'in' && !entry.read_at).length;
        document.querySelector('#unread').textContent = remaining ? '(' + remaining + ')' : '';
      } catch (error) {
        statusMessage.textContent = error.message;
      }
    });
  }
}

async function refreshMail() {
  const { mail } = await request('/api/dashboard');
  renderMail(mail);
}

async function openWorkspace() {
  const { user } = await request('/api/session');
  if (!user) {
    updateAuthForm();
    auth.hidden = false;
    statusMessage.textContent = '';
    return;
  }
  window.learningDashboard = await request('/api/dashboard');
  const { mail, subscription } = window.learningDashboard;
  if (subscription) {
    const expires = new Intl.DateTimeFormat('id-ID', {dateStyle:'long',timeZone:'Asia/Jakarta'})
      .format(new Date(subscription.expires_at*1000));
    document.querySelector('#subscription-state').textContent = 'Paket aktif ' + subscription.plan + ' hingga ' + expires + '.';
  }
  document.querySelector('#greeting').textContent = 'Halo, ' + user.name + '!';
  auth.hidden = true;
  workspace.hidden = false;
  logout.hidden = false;
  statusMessage.textContent = '';
  renderMail(mail);
  setupLessons();
  const selection = new URLSearchParams(location.search).get('paket');
  if (selection) document.querySelector('#checkout-link').href = '/bayar?paket=' + encodeURIComponent(selection);
  if (location.hash === '#surat') document.querySelector('#surat').scrollIntoView();
}

function submitForm(form, action) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    const feedback = form.querySelector('.feedback');
    button.disabled = true;
    feedback.textContent = '';
    try {
      feedback.textContent = await action(Object.fromEntries(new FormData(form)));
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

submitForm(authForm, async data => {
  await request(location.hash === '#daftar' ? '/api/register' : '/api/login', data);
  const params = new URLSearchParams(location.search);
  const selection = params.get('paket');
  if (params.get('tujuan') === 'bayar') {
    location.replace('/bayar' + (selection ? '?paket=' + encodeURIComponent(selection) : ''));
  } else if (params.get('tujuan') === 'surat') {
    location.replace('/dashboard#surat');
  } else {
    location.replace(selection ? '/dashboard?paket=' + encodeURIComponent(selection) + '#paket' : '/dashboard');
  }
  return 'Akun siap.';
});
const compose = document.querySelector('#compose-form');
submitForm(compose, async data => {
  await request('/api/mail/send', data);
  compose.reset();
  await refreshMail();
  return 'Pesan terkirim ke tim.';
});
submitForm(document.querySelector('#password-form'), async data => {
  await request('/api/password', data);
  location.replace('/auth/login');
  return 'Kata sandi diperbarui. Silakan masuk kembali.';
});
const recoveryCodeForm = document.querySelector('#recovery-code-form');
submitForm(recoveryCodeForm, async data => {
  const { code } = await request('/api/recovery/rotate', data);
  recoveryCodeForm.reset();
  return 'Simpan kode ini: ' + code;
});
const recoveryForm = document.querySelector('#recovery-form');
submitForm(recoveryForm, async data => {
  await request('/api/recovery/reset', data);
  recoveryForm.reset();
  return 'Kata sandi diganti. Masuk dengan kata sandi baru dan buat kode pemulihan baru.';
});
logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    await request('/api/logout', {});
    location.replace('/auth/login');
  } catch (error) {
    statusMessage.textContent = error.message;
    logout.disabled = false;
  }
});
addEventListener('hashchange', updateAuthForm);
openWorkspace().catch(error => {
  statusMessage.textContent = error.message + ' Materi publik dapat dibuka dari Beranda.';
});
