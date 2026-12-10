const adminStatus = document.querySelector('#admin-status');
const adminLogin = document.querySelector('#admin-login');
const adminPanel = document.querySelector('#admin-panel');
const adminLogout = document.querySelector('#admin-logout');
const adminReload = document.querySelector('#admin-reload');
const orderList = document.querySelector('#admin-orders');
const messageList = document.querySelector('#admin-messages');
const interestList = document.querySelector('#admin-interests');
const idr = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
const labels = {pending:'Menunggu verifikasi',approved:'Terverifikasi',rejected:'Ditolak'};

function node(tag,content) {
  const element = document.createElement(tag);
  element.textContent = content;
  return element;
}

function action(button, doAction) {
  button.addEventListener('click',async()=>{
    if (button.disabled) return;
    button.disabled = true;
    adminStatus.textContent = '';
    try { adminStatus.textContent = await doAction(); }
    catch (error) { adminStatus.textContent = error.message; }
    finally { button.disabled = false; }
  });
}

function showOrders(orders) {
  orderList.replaceChildren();
  if (!orders.length) orderList.textContent = 'Tidak ada pesanan untuk ditampilkan.';
  for (const order of orders) {
    const row = node('article','');
    row.className = 'order-row';
    row.append(node('strong',order.order_id+' · '+order.plan+' · '+idr.format(order.amount)),
      node('p',order.email+' · '+labels[order.status]+(order.sender?' · Pengirim '+order.sender:'')));
    if (order.has_evidence) {
      const proof=node('a','Unduh bukti');
      proof.href='/api/admin/evidence/'+encodeURIComponent(order.order_id);
      proof.className='button secondary compact';
      row.append(proof);
    }
    if (order.status==='pending' && order.provider==='qris') {
      const check = document.createElement('input');
      check.type='checkbox';
      const label = node('label',' Nominal sudah cocok dengan mutasi.');
      label.prepend(check);
      const activate=node('button','Aktifkan 30 hari');
      activate.className='button primary compact';
      const reject=node('button','Tolak');
      reject.className='button secondary compact';
      action(activate,async()=>{
        if (!check.checked) return 'Cocokkan mutasi dan centang konfirmasi terlebih dahulu.';
        await request('/api/admin/activate',{order:order.order_id,confirmed:true});
        await refreshAdmin();
        return 'Paket telah diaktifkan.';
      });
      action(reject,async()=>{
        if (!confirm('Tolak pesanan ini? Gunakan setelah memeriksa mutasi.')) return '';
        await request('/api/admin/reject',{order:order.order_id});
        await refreshAdmin();
        return 'Pesanan ditolak.';
      });
      const buttons=node('div','');
      buttons.className='actions';
      buttons.append(activate,reject);
      row.append(label,buttons);
    }
    orderList.append(row);
  }
}

function showMessages(messages) {
  messageList.replaceChildren();
  if (!messages.length) messageList.textContent='Belum ada pesan.';
  for (const message of messages) {
    const row=node('details','');
    row.append(node('summary',message.subject+' · '+message.email),node('p',message.body));
    const form=node('form','');
    const label=node('label','Balasan');
    const textarea=node('textarea','');
    textarea.name='body';
    textarea.required=true;
    textarea.minLength=3;
    textarea.maxLength=2000;
    label.append(textarea);
    const button=node('button','Kirim balasan');
    button.className='button primary compact';
    form.append(label,button);
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      button.disabled=true;
      try {
        await request('/api/admin/reply',{id:message.id,body:textarea.value});
        form.reset();
        adminStatus.textContent='Balasan terkirim.';
      } catch (error) { adminStatus.textContent=error.message; }
      finally { button.disabled=false; }
    });
    row.append(form);
    messageList.append(row);
  }
}

async function refreshAdmin() {
  const [payments, inbox, catalog]=await Promise.all([request('/api/admin/payments'),request('/api/admin/messages'),request('/api/admin/interests')]);
  showOrders(payments.orders);
  showMessages(inbox.messages);
  interestList.replaceChildren();
  if (!catalog.interests.length) interestList.textContent='Belum ada minat paket.';
  for (const entry of catalog.interests) interestList.append(node('p',entry.email+' · '+entry.plan));
}

async function startAdmin() {
  const {configured,authenticated}=await request('/api/admin/session');
  adminLogin.hidden=!configured||authenticated;
  adminPanel.hidden=!authenticated;
  adminLogout.hidden=!authenticated;
  adminReload.hidden=!authenticated;
  if (authenticated) await refreshAdmin();
  return configured?'':'Admin belum dikonfigurasi.';
}
adminLogin.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=adminLogin.querySelector('button');
  button.disabled=true;
  try {
    await request('/api/admin/login',{password:adminLogin.elements.password.value});
    adminLogin.reset();
    adminStatus.textContent=await startAdmin();
  } catch(error) { adminStatus.textContent=error.message; }
  finally { button.disabled=false; }
});
action(adminLogout,async()=>{
  await request('/api/admin/logout',{});
  orderList.replaceChildren();
  messageList.replaceChildren();
  interestList.replaceChildren();
  return startAdmin();
});
action(adminReload,async()=>{await refreshAdmin();return 'Daftar diperbarui.';});
startAdmin().then(status=>{adminStatus.textContent=status;}).catch(error=>{adminStatus.textContent=error.message;});
