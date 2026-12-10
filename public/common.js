async function request(path, data) {
  let response;
  try {
    response = await fetch(path, data === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
  } catch {
    throw new Error('Koneksi terputus. Coba lagi saat online.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Permintaan gagal.');
  return result;
}

const preferredTheme = matchMedia('(prefers-color-scheme: dark)');
let theme;
try { theme = localStorage.getItem('jdn-theme'); } catch {}
function applyTheme() {
  const dark = theme ? theme === 'dark' : preferredTheme.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  for (const button of document.querySelectorAll('.theme-toggle')) {
    button.textContent = dark ? '☀' : '◐';
    button.setAttribute('aria-label', dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap');
  }
}
for (const button of document.querySelectorAll('.theme-toggle')) {
  button.addEventListener('click', () => {
    theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('jdn-theme', theme); } catch {}
    applyTheme();
  });
}
applyTheme();
preferredTheme.addEventListener('change', applyTheme);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
