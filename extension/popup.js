document.getElementById('btnFullInvoices')?.addEventListener('click', () => {
  const st = document.getElementById('status');
  st.textContent = 'Tam qaimələr yüklənir...';
  chrome.runtime.sendMessage({ type: 'PM_FETCH_FULL_INVOICES' }, (res) => {
    st.textContent = res?.ok && res.dbStats
      ? `✓ ${res.dbStats.read_count} tam qaimə bazaya yazıldı`
      : (res?.error || 'Xəta');
  });
});

document.getElementById('btnInspect').addEventListener('click', () => {
  const st = document.getElementById('status');
  st.textContent = 'Analiz edilir...';
  chrome.runtime.sendMessage({ type: 'PM_RUN_INSPECT' }, (res) => {
    st.textContent = res?.ok ? `✓ ${res.tableCount ?? 0} cədvəl PortalMonitor-a göndərildi` : (res?.error || 'Xəta');
  });
});

document.getElementById('btnPick').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'PM_START_PICK', mode: 'table' }, () => {
    window.close();
  });
});

document.getElementById('btnOpenPanel').addEventListener('click', () => {
  chrome.tabs.create({ url: 'http://127.0.0.1:8780' });
});
