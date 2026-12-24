// What an element is, in words a tester uses: its kind, its label, its value.
// Shared by cdp.rs (marks, recorded steps) and page.js.
window.__jarwoDescribe = function (e) {
  var t = (e.tagName || '').toLowerCase();
  var type = (e.getAttribute && e.getAttribute('type')) || '';
  var role = (e.getAttribute && e.getAttribute('role')) || '';
  var label = (e.getAttribute && (e.getAttribute('aria-label') || '')) || '';
  if (!label && e.labels && e.labels.length) label = e.labels[0].innerText;
  if (!label && e.id) { var l = document.querySelector('label[for="' + e.id + '"]'); if (l) label = l.innerText; }
  if (!label && e.closest) { var w = e.closest('label'); if (w && w !== e) label = w.innerText.replace(e.value || '', ''); }
  if (!label) label = (e.getAttribute && (e.getAttribute('placeholder') || e.getAttribute('name') || e.getAttribute('title'))) || '';
  var text = (t === 'input' || t === 'textarea' || t === 'select') ? '' : (e.innerText || '').trim();
  var value = t === 'select' ? ((e.selectedOptions && e.selectedOptions[0] && e.selectedOptions[0].text) || '')
    : (t === 'input' || t === 'textarea') ? (type === 'password' ? (e.value ? '****' : '') : (e.value || '')) : '';
  var clip = function (s) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > 80 ? s.slice(0, 79) + '…' : s; };
  return { tag: t, type: type, role: role, label: clip(label), text: clip(text), value: clip(value), id: e.id || '' };
};
