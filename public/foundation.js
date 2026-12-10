const kanaPatterns = [
  ['あ','a','あめ','ame','hujan',['M25 34 Q50 33 77 27','M51 18 Q39 66 50 83','M63 43 C65 62 42 86 27 78 C12 66 47 40 68 48 C95 52 83 79 65 87']],
  ['い','i','いぬ','inu','anjing',['M26 31 C19 50 26 74 34 77 Q39 78 47 65','M66 34 Q78 45 81 63']],
  ['う','u','うみ','umi','laut',['M42 21 Q52 25 62 28','M25 49 C71 29 87 53 62 75 Q54 84 43 89']],
  ['え','e','えき','eki','stasiun',['M42 21 Q53 25 62 27','M24 45 Q45 44 68 38 L42 65 Q58 56 59 74 C59 85 77 83 84 81']],
  ['お','o','おちゃ','ocha','teh',['M24 39 Q43 38 62 31','M46 20 L44 72 C41 89 19 77 27 67 C38 52 76 47 78 66 Q79 78 64 83','M73 30 Q81 34 85 41']],
  ['ア','a','アイス','aisu','es krim',['M20 29 L79 28 Q72 47 60 53','M50 43 Q48 74 27 86']],
  ['イ','i','インク','inku','tinta',['M76 21 Q63 41 25 62','M55 44 L54 86']],
  ['ウ','u','ウール','ūru','wol',['M51 18 L51 34','M26 35 L28 55','M28 36 L76 35 Q71 69 41 86']],
  ['エ','e','エプロン','epuron','celemek',['M27 33 L73 33','M50 34 L50 72','M17 73 L83 73']],
  ['オ','o','オレンジ','orenji','jeruk',['M21 40 L81 40','M60 19 L60 82 L52 77','M57 43 Q42 67 20 77']]
];

function openKanaSheet() {
  const dialog = document.querySelector('#modal');
  const content = document.querySelector('#dialog-content');
  content.innerHTML = `
    <p class="eyebrow">Fondasi Kana</p><h2 id="dialog-title">Tulis dari goresan pertama</h2>
    <p class="sub">Pilih huruf. Ikuti angka dari titik awal, lalu salin di kertas atau ikuti garis dengan sentuhan.</p>
    <label>Pilih kana <select id="kana-pick"></select></label>
    <p id="kana-word"></p>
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
  for (const [symbol, reading] of kanaPatterns) {
    const option = document.createElement('option');
    option.textContent = symbol + ' · ' + reading;
    pick.append(option);
  }
  let count = 1;
  let drawing = false;

  function paint() {
    const [symbol, reading, word, romaji, meaning, strokes] = kanaPatterns[pick.selectedIndex];
    ctx.setTransform(3, 0, 0, 3, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 100, 100);
    ctx.strokeStyle = '#e0e6f4';
    ctx.lineWidth = 1;
    ctx.strokeRect(10, 10, 80, 80);
    ctx.beginPath();
    ctx.moveTo(50, 10); ctx.lineTo(50, 90);
    ctx.moveTo(10, 50); ctx.lineTo(90, 50);
    ctx.stroke();
    ctx.lineCap = 'round';
    strokes.slice(0, count).forEach((stroke, idx) => {
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = idx === count - 1 ? '#df0e30' : '#aebbd8';
      ctx.stroke(new Path2D(stroke));
      const [x, y] = stroke.slice(1).split(' ').map(Number);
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
    return [(event.clientX - box.left) * 100 / box.width, (event.clientY - box.top) * 100 / box.height];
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
