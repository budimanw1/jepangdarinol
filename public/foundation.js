const kanaPatterns = kanaGroups.flatMap(([, rows]) => rows);

function openKanaSheet() {
  const dialog = document.querySelector('#modal');
  const content = document.querySelector('#dialog-content');
  content.innerHTML = `
    <p class="eyebrow">Fondasi Kana</p><h2 id="dialog-title">Tulis dari goresan pertama</h2>
    <p class="sub">Pilih huruf. Ikuti angka dari titik awal, lalu salin di kertas atau ikuti garis dengan sentuhan.</p>
    <label>Pilih kana <select id="kana-pick"></select></label>
    <p id="kana-word"></p>
    <small>Data goresan dari <a href="https://kanjivg.tagaini.net/" target="_blank" rel="noopener noreferrer">KanjiVG</a> · <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a></small>
    <canvas id="kana-pad" width="300" height="300" aria-label="Bidang latihan menulis kana"></canvas>
    <p id="kana-strokes" class="sub" aria-live="polite"></p>
    <div class="actions"><button type="button" id="kana-next" class="button primary compact">Goresan berikutnya</button><button type="button" id="kana-reset" class="button secondary compact">Ulangi latihan</button></div>`;
  const pick = content.querySelector('#kana-pick');
  const canvas = content.querySelector('#kana-pad');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    content.querySelector('#kana-strokes').textContent = 'Bidang tulis tidak tersedia pada perangkat ini.';
    dialog.showModal();
    return;
  }
  for (const [label, rows] of kanaGroups) {
    const group = document.createElement('optgroup');
    group.label = label;
    for (const [symbol, reading] of rows) {
      const option = document.createElement('option');
      option.textContent = symbol + ' · ' + reading;
      group.append(option);
    }
    pick.append(group);
  }
  let count = 1;
  let drawing = false;

  function paint() {
    const [symbol, reading, word, romaji, meaning, strokes] = kanaPatterns[pick.selectedIndex];
    const scale = canvas.width / 109;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 109, 109);
    ctx.strokeStyle = '#e0e6f4';
    ctx.lineWidth = 1;
    ctx.strokeRect(9, 9, 91, 91);
    ctx.beginPath();
    ctx.moveTo(54.5, 9); ctx.lineTo(54.5, 100);
    ctx.moveTo(9, 54.5); ctx.lineTo(100, 54.5);
    ctx.stroke();
    ctx.lineCap = 'round';
    strokes.slice(0, count).forEach((stroke, idx) => {
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = idx === count - 1 ? '#df0e30' : '#aebbd8';
      ctx.stroke(new Path2D(stroke));
      const [, startX, startY] = stroke.match(/^M(-?[\d.]+),(-?[\d.]+)/);
      const x = Number(startX);
      const y = Number(startY);
      ctx.fillStyle = '#15294c';
      ctx.font = '6px system-ui';
      ctx.fillText(String(idx + 1), x - 6, y - 2);
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    });
    content.querySelector('#kana-word').textContent = symbol + ' (' + reading + ') · ' + word + ' (' + romaji + ') · ' + meaning;
    content.querySelector('#kana-strokes').textContent = 'Goresan ' + count + ' dari ' + strokes.length + '. Mulai dari titik bernomor.';
    content.querySelector('#kana-next').disabled = count === strokes.length;
  }

  pick.addEventListener('change', () => { count = 1; paint(); });
  content.querySelector('#kana-next').addEventListener('click', () => { count++; paint(); });
  content.querySelector('#kana-reset').addEventListener('click', () => { count = 1; paint(); });
  function point(event) {
    const box = canvas.getBoundingClientRect();
    return [(event.clientX - box.left) * 109 / box.width, (event.clientY - box.top) * 109 / box.height];
  }
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    drawing = true;
    ctx.beginPath();
    ctx.moveTo(...point(event));
    ctx.strokeStyle = '#1e4ea8';
    ctx.lineWidth = 2;
  });
  canvas.addEventListener('pointermove', event => {
    if (drawing) {
      ctx.lineTo(...point(event));
      ctx.stroke();
    }
  });
  canvas.addEventListener('lostpointercapture', () => { drawing = false; });
  paint();
  dialog.showModal();
}
for (const open of document.querySelectorAll('.kana-practice')) {
  open.addEventListener('click', openKanaSheet);
}
