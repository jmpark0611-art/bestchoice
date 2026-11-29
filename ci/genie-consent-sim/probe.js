(() => {
  const report = { status: 'running', checks: [] };
  window.__genieConsentProbe = report;
  const requests = [];
  const send = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : (input.url ?? input.href), location.href);
    requests.push({ host: url.hostname, path: url.pathname, body: init?.body });
    if (url.origin !== 'https://genie-test.invalid') throw new Error('Unexpected endpoint');
    if (url.pathname === '/auth/v1/signup') return send({
      access_token: 'synthetic-only', token_type: 'bearer', expires_in: 3600,
      refresh_token: 'synthetic-only', user: { id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', is_anonymous: true },
    });
    if (url.pathname === '/functions/v1/vs-decide') return send({ kind: 'crisis' });
    if (url.pathname === '/rest/v1/vs_polls') return send([]);
    return send({ message: 'Unexpected mock path' }, 404);
  };
  const waitUntil = async (label, fn) => {
    for (let i = 0; i < 80; i++) {
      const item = fn();
      if (item) return item;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error(label);
  };
  const check = (label, ok) => {
    if (!ok) throw new Error(label);
    report.checks.push(label);
  };
  const button = (name) => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === name);
  const dialog = () => document.querySelector('[aria-labelledby="openai-consent-title"]');
  const value = (selector, text) => {
    const el = document.querySelector(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  (async () => {
    const a = '산책하기', b = '책 읽기', note = '저녁에 한 시간 여유가 있어요';
    await waitUntil('home did not render', () => document.querySelector('#in-a'));
    value('#in-a', a); value('#in-b', b); value('#in-note', note);
    const criterion = document.querySelector('.criterion-option:has(input[value=cost])');
    criterion.querySelector('input').click();
    const label = criterion.querySelector('span').textContent.trim();
    await waitUntil('decision button inactive', () => !button('딱 정해줘')?.disabled && button('딱 정해줘'));
    button('딱 정해줘').click();
    const normal = await waitUntil('normal modal absent', dialog);
    check('normal: provider and exact fields displayed', [a, b, note, label, 'OpenAI'].every(v => normal.textContent.includes(v)));
    check('normal: cancel and consent fit horizontal viewport', [...normal.querySelectorAll('button')].every(el => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= document.documentElement.clientWidth + 1;
    }));
    check('normal: no auth or decision request before consent', requests.length === 0);
    button('취소').click();
    await waitUntil('cancel did not return to form', () => document.querySelector('#in-note'));
    check('cancel: inputs and selected criterion retained', document.querySelector('#in-a').value === a &&
      document.querySelector('#in-b').value === b && document.querySelector('#in-note').value === note &&
      document.querySelector('input[value=cost]').checked);
    check('cancel: no auth or decision request', requests.length === 0);
    button('빠른 결정').click();
    await waitUntil('quick decision button absent', () => button('빠르게 결정하기')).then(btn => btn.click());
    const quick = await waitUntil('quick modal absent', dialog);
    check('quick: criterion retained and situation omitted before consent', quick.textContent.includes(label) &&
      !quick.textContent.includes(note) && requests.length === 0);
    const agree = button('동의하고 보내기');
    agree.click();
    agree.click();
    await waitUntil('no mocked decision request', () => requests.some(r => r.path === '/functions/v1/vs-decide'));
    await new Promise(resolve => setTimeout(resolve, 400));
    const decisions = requests.filter(r => r.path === '/functions/v1/vs-decide');
    const body = JSON.parse(decisions[0].body);
    check('confirm: one simulated guest auth and one decision request', decisions.length === 1 && requests.filter(r => r.path === '/auth/v1/signup').length === 1);
    check('confirm: checked options and criterion only, no real endpoint', body.a === a && body.b === b &&
      body.note.includes(label) && !body.note.includes(note) && requests.every(r => r.host === 'genie-test.invalid'));
    report.status = 'pass';
  })().catch(error => { report.status = 'fail'; report.reason = String(error.message); });
})();
