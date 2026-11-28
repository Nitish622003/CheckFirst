(() => {
  const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'cutt.ly', 'is.gd', 'ow.ly']);
  const RISKY_TLDS = new Set(['xyz', 'top', 'click', 'loan', 'buzz', 'support', 'tk', 'ml', 'ga', 'cf', 'gq']);
  const BRAND_OFFICIAL = {
    hdfc: ['hdfcbank.com', 'hdfc.com'],
    sbi: ['sbi.co.in', 'onlinesbi.sbi', 'onlinesbi.com'],
    icici: ['icicibank.com'],
    paypal: ['paypal.com'],
    amazon: ['amazon.in', 'amazon.com'],
    netflix: ['netflix.com'],
    apple: ['apple.com', 'icloud.com'],
    uidai: ['uidai.gov.in'],
  };

  function inspectHref(href) {
    try {
      const u = new URL(href);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      const host = u.hostname.toLowerCase();
      const parts = host.split('.');
      const root = parts.length >= 2 ? parts.slice(-2).join('.') : host;
      const tld = parts[parts.length - 1] || '';

      const reasons = [];
      let severity = 'low';

      if (host.includes('xn--') || /[^\x20-\x7E]/.test(host)) {
        reasons.push('Lookalike Punycode domain');
        severity = 'high';
      }
      if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
        reasons.push('Raw IP address URL');
        severity = 'high';
      }
      if (SHORTENERS.has(root)) {
        reasons.push('Shortened hidden destination');
        if (severity === 'low') severity = 'warn';
      }
      if (RISKY_TLDS.has(tld)) {
        reasons.push(`High-abuse .${tld} domain`);
        if (severity === 'low') severity = 'warn';
      }
      for (const [brand, official] of Object.entries(BRAND_OFFICIAL)) {
        if (host.includes(brand) && !official.some((d) => host === d || host.endsWith('.' + d))) {
          reasons.push(`Mimics ${brand.toUpperCase()} on unofficial domain`);
          severity = 'high';
        }
      }
      if (/\.apk(\?|$)/i.test(u.pathname)) {
        reasons.push('Direct Android APK download link');
        severity = 'high';
      }

      return reasons.length ? { severity, reasons, host } : null;
    } catch {
      return null;
    }
  }

  function scanLinks() {
    const anchors = document.querySelectorAll('a[href]:not([data-cf-checked])');
    anchors.forEach((a) => {
      a.setAttribute('data-cf-checked', '1');
      const res = inspectHref(a.href);
      if (!res) return;

      const badge = document.createElement('span');
      badge.textContent = res.severity === 'high' ? ` [CheckFirst BLOCK: ${res.reasons[0]}]` : ` [CheckFirst Caution: ${res.reasons[0]}]`;
      badge.style.cssText =
        res.severity === 'high'
          ? 'display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:700;background:#FDECEC;color:#A61B1B;border:1px solid #F5BABA;'
          : 'display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;font-size:11px;font-weight:700;background:#FEF4E2;color:#9A4A06;border:1px solid #F5D29A;';
      a.insertAdjacentElement('afterend', badge);

      if (res.severity === 'high') {
        a.addEventListener('click', (ev) => {
          const proceed = window.confirm(
            `CheckFirst Passive Shield Warning:\n\nHost: ${res.host}\nReason: ${res.reasons.join(', ')}\n\nAre you sure you want to open this link?`
          );
          if (!proceed) ev.preventDefault();
        });
      }
    });
  }

  scanLinks();
  const observer = new MutationObserver(() => scanLinks());
  observer.observe(document.body, { childList: true, subtree: true });
})();
