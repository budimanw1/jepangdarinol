const paymentStatus = document.querySelector('#payment-status');
const createPayment = document.querySelector('#payment-create');
const submitPayment = document.querySelector('#payment-submit');
const instructions = document.querySelector('#payment-instructions');
const history = document.querySelector('#payment-history');
const paymentDate = new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'});
const money = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
const states = {created:'Belum dibayar',pending:'Menunggu verifikasi',approved:'Aktif / terverifikasi',expired:'Kedaluwarsa',rejected:'Ditolak'};
let currentOrder;
let qrisReady = false;

function showOrder(order) {
  currentOrder = order;
  instructions.hidden = order?.status!=='created' || !qrisReady;
  if (instructions.hidden) return;
  instructions.querySelector('img').src = '/qris.png';
  document.querySelector('#order-id').textContent = 'Pesanan ' + order.order_id;
  document.querySelector('#order-amount').textContent = money.format(order.amount);
  document.querySelector('#order-expiry').textContent = 'Bayar dan konfirmasi sebelum ' + paymentDate.format(order.expires_at*1000) + ' WIB.';
}

async function refreshOrders() {
  const { orders, subscription, qris } = await request('/api/payments');
  qrisReady = qris;
  createPayment.hidden = !qrisReady;
  const subStatus = document.querySelector('#subscription-info');
  subStatus.textContent = subscription ? 'Paket ' + subscription.plan + ' berlaku hingga ' +
    paymentDate.format(subscription.expires_at*1000) + ' WIB.' : 'Paket aktif Gratis.';
  history.replaceChildren();
  if (!orders.length) history.textContent = 'Belum ada pesanan.';
  for (const order of orders) {
    const card = document.createElement('article');
    card.className = 'order-row';
    const title = document.createElement('strong');
    title.textContent = order.plan + ' · ' + money.format(order.amount);
    const details = document.createElement('p');
    details.textContent = order.order_id + ' · ' + states[order.status];
    card.append(title,details);
    if (order.status === 'created' && qrisReady) {
      const button = document.createElement('button');
      button.className = 'button secondary compact';
      button.textContent = 'Lihat cara bayar';
      button.addEventListener('click',()=>{showOrder(order);instructions.scrollIntoView();});
      card.append(button);
    }
    history.append(card);
  }
  if (currentOrder) showOrder(orders.find(order=>order.order_id===currentOrder.order_id));
  return qrisReady;
}

function handleForm(form, fn) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    paymentStatus.textContent = '';
    try { paymentStatus.textContent = await fn(); }
    catch(error) { paymentStatus.textContent = error.message; }
    finally { button.disabled = false; }
  });
}

handleForm(createPayment,async()=>{
  const {order} = await request('/api/payments/create',{plan:createPayment.elements.plan.value});
  await refreshOrders();
  showOrder(order);
  if (!instructions.hidden) instructions.scrollIntoView();
  return 'Pesanan siap.';
});

function readProof(file) {
  if (file.size>512*1024) throw new Error('Ukuran bukti melebihi 512 KB.');
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Bukti tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

handleForm(submitPayment,async()=>{
  const file = submitPayment.elements.proof.files[0];
  const evidence = file ? await readProof(file) : null;
  await request('/api/payments/submit',{order:currentOrder.order_id,sender:submitPayment.elements.sender.value.trim(),evidence});
  submitPayment.reset();
  await refreshOrders();
  return 'Konfirmasi diterima. Pembayaran menunggu verifikasi.';
});

async function startCheckout() {
  const selected = new URLSearchParams(location.search).get('paket');
  const {user} = await request('/api/session');
  if (!user) {
    const access = new URL('/auth/login',location.origin);
    access.searchParams.set('tujuan','bayar');
    if (selected) access.searchParams.set('paket',selected);
    document.querySelector('#pay-signin').href = access.href;
    access.hash = 'daftar';
    document.querySelector('#pay-register').href = access.href;
    document.querySelector('#payment-login').hidden = false;
    return 'Masuk atau daftar agar pesanan tersimpan di akunmu.';
  }
  const ready = await refreshOrders();
  if (Array.from(createPayment.elements.plan.options).some(option=>option.value===selected)) {
    createPayment.elements.plan.value = selected;
  }
  return ready ? '' : 'QRIS belum tersedia. Pembuatan pesanan sementara ditutup.';
}
startCheckout().then(status=>{paymentStatus.textContent=status;}).catch(error=>{paymentStatus.textContent=error.message;});
