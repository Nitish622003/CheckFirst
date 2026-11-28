const DEFAULT_APP_URL = 'http://localhost:5173/';

const appUrlInput = document.getElementById('appUrlInput');

chrome.storage?.local?.get(['checkfirstAppUrl'], (res) => {
  appUrlInput.value = res?.checkfirstAppUrl || DEFAULT_APP_URL;
});

appUrlInput.addEventListener('change', () => {
  const val = appUrlInput.value.trim() || DEFAULT_APP_URL;
  chrome.storage?.local?.set({ checkfirstAppUrl: val });
});

document.getElementById('captureBtn').addEventListener('click', () => {
  const target = (appUrlInput.value.trim() || DEFAULT_APP_URL).replace(/\/?$/, '/');
  chrome.storage?.local?.set({ checkfirstAppUrl: target });
  chrome.tabs.create({ url: target });
});

document.getElementById('checkBtn').addEventListener('click', () => {
  const raw = document.getElementById('urlInput').value.trim();
  const out = document.getElementById('out');
  if (!raw) return;

  out.replaceChildren();
  out.style.display = 'block';

  try {
    const u = new URL(raw.startsWith('http') ? raw : 'https://' + raw);
    const host = u.hostname.toLowerCase();
    const alerts = [];
    if (host.includes('xn--') || /[^\x20-\x7E]/.test(host)) alerts.push('Lookalike Punycode chars');
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) alerts.push('Raw IP address link');
    if (/\.(xyz|top|click|loan|buzz|support|tk|ml|ga|cf|gq)$/i.test(host)) alerts.push('High-risk domain extension');
    if (/(hdfc|sbi|icici|paypal|amazon|netflix|apple|uidai)/i.test(host) && !/(hdfcbank\.com|sbi\.co\.in|onlinesbi\.|icicibank\.com|paypal\.com|amazon\.|netflix\.com|apple\.com|uidai\.gov\.in)/i.test(host)) {
      alerts.push('Brand impersonation mismatch');
    }
    if (/\.apk(\?|$)/i.test(u.pathname)) alerts.push('Direct Android APK download');

    ['utm_source', 'utm_medium', 'utm_campaign', 'fbclid', 'gclid'].forEach((k) => u.searchParams.delete(k));

    const statusEl = document.createElement('strong');
    statusEl.style.color = alerts.length ? '#A61B1B' : '#0F5132';
    statusEl.textContent = alerts.length ? `Warning: ${alerts.join(', ')}` : `Looks Normal: ${host}`;

    const br = document.createElement('br');
    const cleanEl = document.createElement('small');
    cleanEl.textContent = `Clean URL: ${u.toString()}`;

    out.append(statusEl, br, cleanEl);
  } catch {
    out.textContent = 'Invalid URL syntax.';
  }
});
