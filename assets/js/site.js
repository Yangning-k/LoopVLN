// Copy the BibTeX entry.
(() => {
  const button = document.getElementById('copy-bib');
  const entry = document.getElementById('bibtex');
  const status = document.getElementById('copy-status');
  if (!button || !entry) return;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(entry.textContent);
      status.textContent = 'BibTeX copied to the clipboard.';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(entry);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = 'Entry selected. Press Ctrl+C or ⌘C to copy.';
    }
  });
})();

// Fold the method figure's B1/B2 details on phones; wide screens always show them.
(() => {
  const more = document.querySelector('details.mf-more');
  if (!more) return;
  const phone = matchMedia('(max-width: 760px)');
  const apply = () => { more.open = !phone.matches; };
  apply();
  phone.addEventListener('change', apply);
})();
