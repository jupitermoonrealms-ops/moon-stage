'use strict';

// The text ships with the page, including when opened without an HTTP server.
for (const anchor of document.querySelectorAll('a[aria-haspopup="dialog"]')) {
  const dialog = document.getElementById(anchor.getAttribute('aria-controls'));
  if (!dialog?.showModal) continue;
  dialog.querySelector('button').onclick = () => dialog.close();
  anchor.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.showModal();
    dialog.querySelector('.legalText').scrollTop = 0;
  };
}
