document.getElementById('btnAnalyze')?.addEventListener('click', () => {
  const st = document.getElementById('status');
  st.textContent = 'Analiz edilir...';
  chrome.runtime.sendMessage({ type: 'PM_ANALYZE_INVOICES' }, (res) => {
    if (res?.ok && res.summary) {
      const s = res.summary;
      st.textContent = s.toFetchCount > 0
        ? `Bazada ${s.unchangedCount} var · Yeni: ${s.newCount}, Yenilənən: ${s.changedCount}`
        : `✓ Baza aktualdır (${s.unchangedCount} qaimə)`;
    } else {
      st.textContent = res?.error || 'Xəta';
    }
  });
});

document.getElementById('btnFullInvoices')?.addEventListener('click', () => {
  const st = document.getElementById('status');
  st.textContent = 'Yeni qaimələr yoxlanılır...';
  chrome.runtime.sendMessage({ type: 'PM_FETCH_FULL_INVOICES' }, (res) => {
    if (res?.upToDate) {
      st.textContent = `✓ Baza aktualdır (${res.summary?.unchangedCount || 0} qaimə)`;
    } else if (res?.ok && res.dbStats) {
      st.textContent = `✓ ${res.dbStats.new_count} yeni, ${res.dbStats.updated_count} yenilənən yazıldı`;
    } else {
      st.textContent = res?.error || 'Xəta';
    }
  });
});

document.getElementById('btnOpenPanel').addEventListener('click', () => {
  chrome.tabs.create({ url: 'http://127.0.0.1:8780' });
});
