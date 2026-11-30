// Main CRM flow in a real browser. One Playwright function: (page) => results. Run it with the Playwright MCP
// "run code" tool, or from a script: const flow = eval(readFileSync('crm-flow.js', 'utf8')); await flow(page).
// Needs: backend + `npm run dev` running, a fresh database with docs/crm-dev-seed.sql, and the local development
// administrator below (BOOTSTRAP_ADMIN_*). Never point it at a shared or production server.
async (page) => {
  const base = 'http://localhost:5173';
  const account = { username: 'devadmin', password: 'river-lamp-copper-71' };
  const results = [];
  const problems = [];
  const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' · ' + detail : ''}`);
  const attempt = async (name, work) => {
    try { await work(); } catch (error) { check(name, false, String(error.message).split('\n')[0]); }
  };
  const open = async (hash) => { await page.goto(`${base}/#${hash}`); await page.waitForTimeout(700); };
  const text = (selector) => page.locator(selector).first().innerText();

  // Refused saves (4xx) are logged by the browser itself, and a dropped live-reload connection by the dev server.
  // Everything else in the console is a problem.
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/status of 4\d\d/.test(m.text()) && !m.location().url.includes('/@vite/client')) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push('pageerror ' + e.message));

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto(base);
  await page.waitForTimeout(1000);
  if (await page.locator('#login').isVisible()) {
    await page.fill('#lu', account.username);
    await page.fill('#lp', account.password);
    await page.click('#loginBtn');
    await page.locator('#app').waitFor({ state: 'visible', timeout: 10000 });
  }

  await attempt('1 GSTIN of another state', async () => {
    await open('client-dashboard/new');
    await page.fill('[name=name]', 'Flow Test Hospital');
    await page.fill('[name=gstin]', '32AABCK1234F1Z6');
    check('GSTIN picks the state', await page.inputValue('[name=state]') === 'Kerala');
    await page.selectOption('[name=state]', 'Tamil Nadu');
    await page.fill('[name=city]', 'Coimbatore');
    await page.click('.form-actions .btn.pri');
    await page.waitForTimeout(600);
    const message = await text('[data-field=gstin] .err');
    check('1 GSTIN 32 with Tamil Nadu names Kerala', message.includes('Kerala'), message);
  });

  await attempt('2 similar name', async () => {
    await page.fill('[name=name]', 'KG Hosptal');
    await page.waitForTimeout(1000);
    const hint = await text('[data-similar]');
    check('2 "KG Hosptal" suggests KG Hospital', hint.includes('KG Hospital'), hint);
    await page.fill('[name=name]', 'Flow Test Hospital');
    await page.fill('[name=gstin]', '');
    await page.fill('[name=city]', '');
    await page.fill('[name=pin]', '641004');
    await page.waitForTimeout(600);
    check('PIN fills the city', await page.inputValue('[name=city]') === 'Coimbatore');
    await page.click('.form-actions .btn.pri');
    await page.waitForURL(/client-dashboard\/\d+$/);
    await page.waitForTimeout(700);
    check('Client saved', (await text('.crm-ph h2')).includes('Flow Test Hospital'));
  });
  const clientId = (page.url().match(/client-dashboard\/(\d+)/) || [])[1];

  await attempt('3 next due', async () => {
    await open(`equipment-register/new?client=${clientId}`);
    await page.selectOption('[name=modality]', 'C_ARM');
    await page.fill('[name=serialNo]', 'FLOW-1');
    await page.fill('[name=lastQaDate]', '2026-11-22');
    check('3 form shows 21 Nov 2028', (await text('[data-next]')) === '21 Nov 2028', await text('[data-next]'));
    await page.click('.form-actions .btn.pri');
    await page.waitForURL(/equipment-register\/\d+$/);
    await page.waitForTimeout(700);
    check('3 saved machine shows 21 Nov 2028', (await text('#view')).includes('21 Nov 2028'));
    check('Machine page shows its QR code', await page.locator('.qr-box svg.qr path').count() === 1);
  });

  await attempt('4 duplicate serial', async () => {
    await open(`equipment-register/new?client=${clientId}`);
    await page.selectOption('[name=modality]', 'C_ARM');
    await page.fill('[name=serialNo]', 'cf 20391');
    await page.click('.form-actions .btn.pri');
    await page.waitForTimeout(600);
    const message = await text('[data-field=serialNo] .err');
    check('4 "cf 20391" refused for C-Arm', message.includes('already registered'), message);
  });

  await attempt('5 due list', async () => {
    await open('equipment-register/due');
    const first = await text('.tbl tbody tr');
    check('5 overdue first (oldest)', first.includes('MX-40012'), first.replace(/\s+/g, ' '));
    const bar = page.locator('.hz-col').filter({ hasText: 'Jan 2027' });
    const expected = Number(await bar.locator('b').innerText());
    // The top of a month column: its middle may hold a machine's own point.
    await bar.click({ position: { x: 20, y: 20 } });
    await page.waitForTimeout(900);
    check('5 month of the horizon filters the list', await page.locator('.tbl tbody tr').count() === expected && page.url().includes('month=2027-01'), `${expected} machines`);
  });

  await attempt('6 bundle', async () => {
    await open('equipment-register/due');
    const bundle = page.locator('.bundle').first();
    const machines = await bundle.locator('.bundle-list > span').count();
    await bundle.locator('[data-bundle]').click();
    await page.waitForURL(/#service\/\d+$/);
    await page.waitForTimeout(800);
    check('6 bundle makes one request', await page.locator('.tbl tbody tr').count() === machines && machines >= 2, `${machines} machines`);
  });

  await attempt('7 new request', async () => {
    await open('client-dashboard');
    await page.locator('.tbl a', { hasText: 'Palakkad Medical Centre' }).click();
    await page.waitForTimeout(800);
    await open('service/new?client=' + page.url().match(/(\d+)$/)[1]);
    check('Machines in an open request are disabled', (await text('[data-machines]')).includes('Already in BRS/'));
    await open(`service/new?client=${clientId}`);
    check('Valid machine is not ticked', await page.locator('[data-machine]:checked').count() === 0);
    await page.locator('[data-machine]').first().check();
    await page.click('.form-actions .btn.pri');
    await page.waitForURL(/#service\/\d+$/);
    await page.waitForTimeout(800);
    const title = await text('.crm-ph h2');
    check('7 request number', /BRS\/26\/RN\/00\d\d/.test(title), title.replace(/\s+/g, ' '));
  });

  await attempt('7b ticked machines', async () => {
    await open('client-dashboard');
    await page.locator('.tbl a', { hasText: 'Erode Ortho Hospital' }).click();
    await page.waitForTimeout(800);
    await open('service/new?client=' + page.url().match(/(\d+)$/)[1]);
    check('7 due machines are ticked', await page.locator('[data-machine]:checked').count() === 1 && (await text('[data-machines]')).includes('ticked for you'));
  });

  await attempt('request page', async () => {
    await open('service/2');
    await page.fill('[name=body]', 'Gate pass <b>needed</b>');
    await page.click('.note-form button');
    await page.waitForTimeout(900);
    check('Note is escaped', (await text('.notes')).includes('<b>needed</b>'));
    await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('#print').innerText; }; });
    await page.click('[data-job]');
    const card = await page.evaluate(() => window.printed);
    check('Job card has client, machine and signatures', ['Sri Murugan Scans', 'MX-40012', 'signature'].every((s) => card.includes(s)));
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.click('[data-cancel]');
    await page.fill('#modal [name=reason]', 'short');
    await page.click('#modal .btn.pri');
    check('Short cancel reason refused', (await text('#modal .err')).includes('10 characters'));
    await page.keyboard.press('Escape');
    check('Esc closes the dialog', await page.locator('#modal').count() === 0);
  });

  await attempt('undo', async () => {
    const off = async () => {
      await page.click('[data-off]');
      await page.fill('#modal [name=reason]', 'Closed for testing');
      await page.click('#modal .btn.pri');
      await page.locator('.toast.undo').waitFor();
    };
    await open(`client-dashboard/${clientId}`);
    await off();
    await page.click('.toast.undo button');
    await page.waitForTimeout(5500);
    await page.reload();
    await page.waitForTimeout(1200);
    check('Undo keeps the client active', await page.locator('[data-off]').count() === 1);
    await off();
    await page.waitForTimeout(6500);
    check('Without undo it becomes inactive', await page.locator('[data-on]').count() === 1);
    await page.click('[data-on]');
    await page.waitForTimeout(900);
    check('Reactivate works', await page.locator('[data-off]').count() === 1);
  });

  await attempt('import', async () => {
    await open('equipment-register/import');
    await page.click('[data-sample]');
    await page.click('[data-check]');
    await page.locator('[data-import]').waitFor();
    const table = await text('[data-result]');
    check('Import shows good and bad rows', table.includes('2 rows ready') && table.includes('"Ultrasound" is not one of the 9 modalities'));
    await page.click('[data-import]');
    await page.waitForTimeout(1200);
    check('Import saves the ready rows', (await text('[data-result]')).includes('2 machines imported'));
  });

  await attempt('search', async () => {
    await page.keyboard.press('Control+k');
    await page.fill('#palette input', 'cf 203');
    await page.waitForTimeout(800);
    check('Ctrl+K finds the machine', (await text('.palette-list')).includes('CF-20391'));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    check('Enter opens it', (await text('.crm-ph h2')).includes('CF-20391'));
  });

  await attempt('hover', async () => {
    const card = async (selector) => {
      await page.mouse.move(2, 2);
      await page.waitForTimeout(500);
      await page.locator(selector).first().hover({ position: { x: 20, y: 20 } });
      await page.locator('#hover dl, #hover ul, #hover .hv-foot').first().waitFor({ timeout: 6000 });
      return page.locator('#hover').innerText();
    };
    await open('client-dashboard');
    const client = await card('.tbl tr:has-text("KG Hospital")');
    check('Hospital hover shows its key details', ['KG Hospital', 'CL-0001', '33AABCK1234F1Z6', 'Sample Contact A', 'Overdue', 'CF-20391'].every((s) => client.includes(s)));
    check('Hover does not navigate', page.url().endsWith('#client-dashboard'));
    await page.keyboard.press('Escape');
    check('Esc closes the hover card', await page.locator('#hover').count() === 0);
    await open('equipment-register/due');
    await page.waitForTimeout(1200);
    const rows = await page.evaluate(async () => (await (await fetch('/api/equipment/due-horizon')).json()).items);
    const months = await page.evaluate(async () => (await (await fetch('/api/equipment/due-months')).json()));
    for (const m of months.months.filter((x) => x.count)) {
      const shown = await card(`[data-month="${m.month}"]`);
      const own = rows.filter((r) => r.dueStatus !== 'OVERDUE' && r.nextDueDate.startsWith(m.month));
      const day = (r) => String(Number(r.nextDueDate.slice(8)));
      check(`Horizon ${m.month} lists its exact machines and days`, own.length === m.count && own.slice(0, 7).every((r) => shown.includes(r.serialNo) && shown.includes(day(r))), `${m.count}`);
    }
    const singles = page.locator('.hz-dot:not(.many)');
    const total = await singles.count();
    let exact = 0;
    for (let i = 0; i < total; i++) {
      await page.mouse.move(2, 2);
      await page.waitForTimeout(450);
      const label = await singles.nth(i).getAttribute('aria-label');
      await singles.nth(i).hover();
      await page.locator('#hover .hv-facts').waitFor({ timeout: 6000 });
      const shown = await page.locator('#hover').innerText();
      if (shown.includes(label.split(' due ')[1]) && shown.includes(label.split(' at ')[0])) exact += 1;
    }
    check('Every point shows its own machine and exact date', exact === total && total > 0, `${exact}/${total}`);
    const dots = await page.locator('.hz-dot').evaluateAll((all) => all.reduce((n, d) => n + (Number(d.textContent) || 1), 0));
    check('Points add up to the totals', dots === months.overdue + months.months.reduce((n, m) => n + m.count, 0), String(dots));
  });

  await attempt('scan', async () => {
    await open('equipment-register');
    await page.locator('.tbl a', { hasText: 'CF-20391' }).click();
    await page.waitForTimeout(900);
    const id = page.url().match(/(\d+)$/)[1];
    await open(`equipment-register/${id}/scan`);
    await page.waitForTimeout(600);
    check('Machine scan view', await page.evaluate(() => ['QA overdue', 'CF-20391', 'KG Hospital', 'TN/LIC/1001'].every((s) => document.querySelector('.scan').innerText.includes(s))));
    await open(`equipment-register/${id}/edit`);
    await page.fill('[name=room]', 'OT 9 changed');
    await page.click('.form-actions .btn.pri');
    await page.waitForURL(/equipment-register\/\d+$/);
    await open(`equipment-register/${id}/scan`);
    await page.waitForTimeout(600);
    check('Scan view shows a change as soon as it is saved', (await text('.scan')).includes('OT 9 changed'));
    await open('client-dashboard/1/scan');
    await page.waitForTimeout(600);
    check('Hospital scan view', /Machines/.test(await text('.scan')));
  });

  await attempt('studio', async () => {
    await open('client-dashboard/new');
    const size = await page.evaluate(() => { const r = document.querySelector('.studio-page').getBoundingClientRect(); return Math.round(r.width) === innerWidth && Math.round(r.height) === innerHeight; });
    check('New client fills the page', size);
    await page.fill('[name=name]', 'Preview Hospital');
    check('Preview follows typing', (await text('.st-card')).includes('Preview Hospital'));
    await page.fill('[name=city]', 'Salem');
    check('Section is ticked when its required fields are filled', (await page.getAttribute('[data-go="0"]', 'class')).includes('done'));
    await page.click('.st-top > a');
    await page.waitForTimeout(700);
    check('Close leaves the form', page.url().endsWith('#client-dashboard'));
    await open('equipment-register/new');
    check('New machine fills the page', await page.evaluate(() => document.querySelector('.studio-page').getBoundingClientRect().width.toFixed() === String(innerWidth)));
  });

  await attempt('filters stay', async () => {
    await open('client-dashboard');
    await page.selectOption('[data-f=type]', 'DENTAL_CLINIC');
    await page.waitForTimeout(700);
    check('Dropdown filters the list', await page.locator('.tbl tbody tr').count() === 1);
    await page.locator('.tbl tbody a').first().click();
    await page.waitForTimeout(800);
    await page.goBack();
    await page.waitForTimeout(1200);
    check('Back keeps the filter', await page.inputValue('[data-f=type]') === 'DENTAL_CLINIC' && await page.locator('.tbl tbody tr').count() === 1);
  });

  await attempt('dropdown keyboard', async () => {
    await open('service');
    await page.locator('[data-f=status]').focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(900);
    check('Dropdown works from the keyboard', await page.inputValue('[data-f=status]') !== '');
  });

  await attempt('shortcuts', async () => {
    await open('client-dashboard');
    await page.keyboard.press('/');
    check('/ focuses search', await page.evaluate(() => document.activeElement.hasAttribute('data-search')));
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.press('n');
    await page.waitForTimeout(700);
    check('N opens the form', page.url().endsWith('client-dashboard/new'));
  });

  await attempt('whole numbers and dates', async () => {
    await open(`equipment-register/new?client=${clientId}`);
    check('Frequency comes from settings', await page.inputValue('[name=qaFrequencyMonths]') === '24');
    await page.selectOption('[name=modality]', 'OPG');
    await page.fill('[name=serialNo]', 'FLOW-2');
    await page.fill('[name=qaFrequencyMonths]', '1.5');
    await page.fill('[name=lastQaDate]', '2026-05-11');
    check('Date is shown in words', await page.getAttribute('[data-field=lastQaDate] label', 'data-read') === '11 May 2026');
    await page.click('.form-actions .btn.pri');
    await page.waitForTimeout(500);
    check('Half months are refused', (await text('[data-field=qaFrequencyMonths] .err')).includes('whole number'));
  });

  await attempt('decommission warning', async () => {
    await open('service/4');
    await page.locator('.tbl tbody a b').first().click();
    await page.waitForTimeout(900);
    await page.click('[data-out]');
    check('Decommission warns about the open request', (await text('#modal')).includes('BRS/26/RN/0004'));
    await page.keyboard.press('Escape');
  });

  await attempt('export', async () => {
    await open('client-dashboard');
    const csv = await page.evaluate(async () => (await fetch(document.querySelector('[data-export]').href)).text());
    check('Export has the clients', csv.includes('KG Hospital') && csv.includes('"Client code"'));
  });

  await attempt('roles', async () => {
    for (const [role, client, machine, request] of [['ENGINEER', 0, 1, 0], ['ACCOUNTS', 1, 0, 1], ['VIEWER', 0, 0, 0]]) {
      await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user: { username: 'x', name: 'Test User', role } } }));
      await page.goto(`${base}/#client-dashboard`);
      await page.reload();
      await page.waitForTimeout(1200);
      const clientButton = await page.locator('[data-new]').count();
      await open('equipment-register');
      const machineButton = await page.locator('[data-new]').count();
      await open('service');
      const requestButton = await page.locator('[data-new]').count();
      check(`${role} sees only its own buttons`, clientButton === client && machineButton === machine && requestButton === request);
      await open('client-dashboard/new');
      check(`${role} ${client ? 'may open' : 'is kept out of'} the client form`, (await page.locator('form.crm-form').count()) === client);
      await page.unroute('**/api/auth/me');
    }
    await page.goto(`${base}/#client-dashboard`);
    await page.reload();
    await page.waitForTimeout(1200);
  });

  const routes = ['dashboard', 'client-dashboard', 'client-dashboard/new', 'client-dashboard/1', 'client-dashboard/1/edit', 'equipment-register',
    'equipment-register/due?tab=NO_QA', 'equipment-register/due?month=2027-01', 'equipment-register/import', 'equipment-register/new', 'equipment-register/1',
    'equipment-register/1/edit', 'service', 'service?view=board', 'service?status=NEW', 'service/new', 'service/1', 'service/5', 'equipment-register/1/scan', 'client-dashboard/1/scan', 'qa-reports/new?equipment=1&modality=C_ARM', 'scheduler'];
  await attempt('tabs', async () => {
    await open('client-dashboard/1');
    for (const tab of ['Requests', 'Timeline', 'Contacts', 'Reports', 'Invoices', 'Feedback']) {
      await page.click(`[data-tab=${tab}]`);
      await page.waitForTimeout(400);
      const body = await text('[data-tab-body]');
      check(`Tab ${tab}`, body.length > 5 && !body.includes('went wrong'));
    }
    check('NABH countdown', /NABH assessment in \d+ days/.test(await text('#view')));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of routes) {
    await open(route);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth + [document.querySelector('#view'), document.querySelector('#view > div')].reduce((n, el) => n + Math.max(0, el.scrollWidth - el.clientWidth), 0));
    check(`10 phone ${route}`, wide <= 0 && await page.locator('#view h2, #view .empty').count() > 0, wide > 0 ? `${wide}px too wide` : '');
  }
  await open('client-dashboard');
  check('10 table cells are labelled cards', await page.evaluate(() => getComputedStyle(document.querySelector('.tbl thead')).display === 'none' && !!document.querySelector('.tbl td').dataset.l));
  await page.setViewportSize({ width: 1280, height: 850 });
  check('Console is clean', problems.length === 0, problems.slice(0, 5).join(' | '));
  return { passed: results.filter((r) => r.startsWith('PASS')).length, failed: results.filter((r) => r.startsWith('FAIL')) };
}
