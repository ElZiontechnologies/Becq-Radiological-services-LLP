// Main CRM flow in a real browser. One Playwright function: crmFlow(page) => results. Run it with the Playwright MCP
// "run code" tool, or from a script: eval(readFileSync('crm-flow.js', 'utf8')); await globalThis.crmFlow(page).
// Needs: backend + `npm run dev` running, a fresh database with docs/crm-dev-seed.sql, and the local development
// administrator below (BOOTSTRAP_ADMIN_*). Never point it at a shared or production server.
globalThis.crmFlow = async (page) => {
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

  // Refused saves (4xx) are logged by the browser itself, a dropped live-reload connection by the dev server, and the
  // headless browser's GPU driver notes about the sign-in page's WebGL glow ("GL Driver Message", the software-WebGL fallback notice) by the browser too.
  // Everything else in the console is a problem.
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !/status of 4\d\d|GL Driver Message|GroupMarkerNotSet|fallback to software WebGL/.test(m.text()) && !m.location().url.includes('/@vite/client')) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
  // Leaving a typed form asks with confirm(); the flow says yes unless a check wants to stay. The Playwright MCP tool stops
  // at native dialogs, so confirm() is answered inside the page.
  await page.addInitScript(() => {
    window.confirmAnswer = true;
    window.confirmed = 0;
    window.confirm = () => { window.confirmed++; return window.confirmAnswer; };
  });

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
    const expected = await page.evaluate(async () => (await (await fetch('/api/equipment/due-months')).json()).months.find((m) => m.month === '2027-01').count);
    await open('equipment-register/due?month=2027-01');
    await page.waitForTimeout(900);
    check('5 a month link filters the list', await page.locator('.tbl tbody tr').count() === expected, `${expected} machines`);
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
    // Each step waits for what it expects instead of a fixed time: a busy machine or a background browser runs the
    // five-second undo timer late, and a toast of the step before must not be the one clicked.
    const off = async (name) => {
      await page.click('[data-off]');
      await page.fill('#modal [name=reason]', 'Closed for testing');
      await page.click('#modal .btn.pri');
      const toast = page.locator('.toast.undo', { hasText: name });
      await toast.waitFor();
      return toast;
    };
    const gone = (toast) => toast.waitFor({ state: 'detached', timeout: 15000 });
    await open(`client-dashboard/${clientId}`);
    await gone(await off('Flow Test Hospital'));
    await page.locator('#toasts', { hasText: 'BRS/' }).waitFor({ timeout: 10000 });
    check('A client with an open request stays active', await page.locator('[data-off]').count() === 1);
    // Nilgiri has no requests in the seed.
    await open('client-dashboard');
    await page.locator('.tbl a', { hasText: 'Nilgiri Diagnostics Lab' }).click();
    await page.locator('[data-off]').waitFor();
    const undo = await off('Nilgiri Diagnostics Lab');
    await undo.locator('button').click();
    await gone(undo);
    await page.waitForTimeout(1000);
    await page.reload();
    await page.locator('[data-off], [data-on]').first().waitFor();
    check('Undo keeps the client active', await page.locator('[data-off]').count() === 1);
    await gone(await off('Nilgiri Diagnostics Lab'));
    await page.locator('[data-on]').waitFor({ timeout: 10000 });
    check('Without undo it becomes inactive', await page.locator('[data-on]').count() === 1);
    await page.click('[data-on]');
    await page.waitForTimeout(900);
    check('Reactivate works', await page.locator('[data-off]').count() === 1);
  });

  await attempt('import', async () => {
    await open('equipment-register/import');
    await page.click('[data-sample]');
    // Every column matches by itself, so the wizard checks the rows without asking.
    await page.locator('[data-import]').waitFor();
    check('Import matches the columns by itself', await page.locator('.imp-auto').count() === 1 && await page.locator('.imp-map').count() === 0);
    const table = await text('[data-result]');
    check('Import shows good and bad rows', table.includes('2 new machines') && table.includes('"Ultrasound" is not one of the 9 modalities'));
    await page.click('[data-import]');
    await page.waitForTimeout(1200);
    check('Import saves the ready rows', (await text('[data-result]')).includes('2 machines added'));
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

  await attempt('no hover card', async () => {
    await open('client-dashboard');
    await page.locator('.tbl tr:has-text("KG Hospital")').first().hover({ position: { x: 20, y: 20 } });
    await page.waitForTimeout(900);
    check('Hovering a hospital shows no details card', await page.locator('#hover').count() === 0);
    await page.mouse.move(2, 2);
  });

  await attempt('skyline', async () => {
    await page.mouse.move(2, 2);
    await open('equipment-register/due');
    await page.locator('.sky.is3d').waitFor({ timeout: 15000 });
    await page.waitForTimeout(3500);
    const days = await page.evaluate(async () => (await (await fetch('/api/equipment/due-days')).json()));
    const total = days.days.reduce((n, d) => n + d.count, 0);
    check('Skyline title counts the machines', (await text('.sky-title')).startsWith(String(total)));
    // They fade in after the fold; a background browser draws few frames, so allow it a few seconds.
    const cornersShown = () => page.evaluate(() => getComputedStyle(document.querySelector('.sky-tr')).opacity === '1' && getComputedStyle(document.querySelector('.sky-bl')).opacity === '1');
    for (let i = 0; i < 20 && !await cornersShown(); i++) await page.waitForTimeout(500);
    check('Corner stats are shown in 3D', await cornersShown());
    const picture = () => page.evaluate(() => document.querySelector('.sky canvas').toDataURL());
    // The keyboard puts the tooltip on a known day, which also says where that building is.
    const busy = days.days.find((d) => d.date !== days.today);
    const gap = Math.round((Date.parse(busy.date) - Date.parse(days.today)) / 86400000);
    const toDay = async () => {
      await page.focus('.sky canvas');
      await page.keyboard.press('Home');
      for (let i = 0; i < Math.floor(gap / 7); i++) await page.keyboard.press('ArrowRight');
      for (let i = 0; i < gap % 7; i++) await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(1500);
    };
    await toDay();
    const tip = await text('.sky-tip');
    check('Tooltip shows count, date and client', tip.includes(`${busy.count} machine`) && tip.includes(busy.date.slice(0, 4)) && tip.includes(busy.clients.split('|')[0]), tip.replace(/\n/g, ' / '));
    const spoken = await page.locator('.sky-live').textContent();
    check('The day is announced', /^\d+ machines? due on [A-Z][a-z]+day, \d{1,2} [A-Z][a-z]+ \d{4}$/.test(spoken), spoken);
    await page.keyboard.press('Home');
    await page.waitForTimeout(1200);
    check('Home goes to today', (await text('.sky-tip')).includes('(today)'));
    await page.keyboard.press('End');
    await page.waitForTimeout(1200);
    const end = new Date(Date.parse(days.today) + 364 * 86400000).toISOString().slice(0, 4);
    check('End goes to the last day', (await text('.sky-tip')).includes(end));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    check('Esc clears the day', !(await page.getAttribute('.sky-tip', 'class')).includes('on'));
    const legend = page.locator('.sky-legend button');
    const plain = await picture();
    await legend.nth(0).hover();
    await page.waitForTimeout(2500);
    check('Legend dims the other levels', await picture() !== plain);
    await legend.nth(0).click();
    check('Legend can be pinned', await legend.nth(0).getAttribute('aria-pressed') === 'true');
    await legend.nth(0).click();
    await page.mouse.move(2, 2);
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(9000);
    const box = await page.locator('.sky canvas').boundingBox();
    const before = await picture();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 - 140, box.y + box.height * 0.1 + 20, { steps: 5 });
    await page.mouse.up();
    await page.mouse.move(2, 2);
    await page.waitForTimeout(1500);
    check('Drag orbits and does not open a day', await picture() !== before && !page.url().includes('day='));
    await page.mouse.dblclick(box.x + box.width * 0.5, box.y + 6);
    await page.mouse.move(2, 2);
    // A background browser draws one frame a second, so the reset may take a while.
    for (let i = 0; i < 40 && await picture() !== before; i++) await page.waitForTimeout(500);
    check('Double-click resets the view', await picture() === before && !page.url().includes('day='));
    await toDay();
    const at = await page.evaluate(() => { const t = document.querySelector('.sky-tip'); const r = t.getBoundingClientRect(); return { x: r.left + parseFloat(t.style.getPropertyValue('--arrow')), y: t.classList.contains('below') ? r.top - 22 : r.bottom + 12 }; });
    await page.mouse.click(at.x, at.y + 4);
    await page.waitForURL(/day=/, { timeout: 8000 });
    await page.waitForTimeout(2500);
    const rows = await page.locator('.tbl tbody tr').count();
    check('Clicking a building lists exactly that day', page.url().includes(`day=${busy.date}`) && rows === busy.count, `${rows} machines`);
    check('The day has its own pill and no tab is active', await page.locator('.tabs .on').count() === 1 && (await text('.tabs .on')).startsWith('Due '));
    await page.locator('.tabs .on').click();
    await page.waitForTimeout(1200);
    check('The pill leads back to the tab', page.url().endsWith('due?tab=OVERDUE'));
    await page.locator('.sky.is3d').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const bmd = await page.evaluate(async () => (await (await fetch('/api/equipment/due-days?modality=BMD')).json()).days.reduce((n, d) => n + d.count, 0));
    await page.evaluate(() => { document.querySelector('.sky').dataset.mark = 'same'; });
    await page.selectOption('[data-f=modality]', 'BMD');
    await page.waitForTimeout(2500);
    check('Modality updates the same skyline', (await text('.sky-title')).startsWith(String(bmd)) && bmd < total && await page.getAttribute('.sky', 'data-mark') === 'same' && await page.locator('.sky.is3d').count() === 1);
    await page.click('[data-view="2d"]');
    await page.waitForTimeout(3500);
    check('2D shows the row of stats', await page.evaluate(() => document.querySelector('.sky-row').getBoundingClientRect().height > 40 && !document.querySelector('.sky').classList.contains('is3d')));
    check('No inline styles in the HTML the app writes', await page.evaluate(() => fetch('/js/widgets/skyline.js').then((r) => r.text()).then((t) => !t.includes('style="'))));
    await open('client-dashboard');
    check('Leaving the page removes the skyline', await page.locator('.sky').count() === 0);
  });

  await attempt('scan', async () => {
    await open('equipment-register?view=table');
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
    // The form fills the page beside the sidebar, which stays visible and usable.
    const beside = () => page.evaluate(() => {
      const r = document.querySelector('.studio-page').getBoundingClientRect();
      const nav = document.querySelector('.nav').getBoundingClientRect();
      return Math.round(r.left) === Math.round(nav.right) && Math.round(r.right) === innerWidth && Math.round(r.height) === innerHeight
        && document.elementFromPoint(nav.left + 40, nav.top + 200)?.closest('.nav') !== null;
    });
    check('New client fills the page beside the sidebar, which stays visible', await beside());
    await page.fill('[name=name]', 'Preview Hospital');
    check('Preview follows typing', (await text('.st-card')).includes('Preview Hospital'));
    await page.fill('[name=city]', 'Salem');
    check('Section is ticked when its required fields are filled', (await page.getAttribute('[data-go="0"]', 'class')).includes('done'));
    await page.click('.st-top > a');
    await page.waitForTimeout(700);
    check('Close leaves the form', page.url().endsWith('#client-dashboard'));
    await open('equipment-register/new');
    check('New machine form also keeps the sidebar visible', await beside());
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
    const csv = await page.evaluate(async () => (await fetch('/api/clients/export.csv')).text());
    check('Client CSV has the clients', csv.includes('KG Hospital') && csv.includes('"Client code"'));
    await open('equipment-register');
    await page.click('.dt-menu:has([data-export]) [data-menu]');
    check('Export offers Excel (CSV) only, no JSON', await page.locator('[data-export=json]').count() === 0);
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-export=csv]')]);
    let csvFile = '';
    for await (const chunk of await file.createReadStream()) csvFile += chunk;
    const lines = csvFile.split('\r\n').filter(Boolean).length - 1;
    const total = await page.evaluate(async () => (await (await fetch('/api/equipment?page=1')).json()).total);
    check('Export holds every machine, not just one page', lines === total && file.suggestedFilename().startsWith('becq-equipment-register-') && file.suggestedFilename().endsWith('.csv'), `${lines} of ${total}`);
  });

  await attempt('roles', async () => {
    for (const [role, client, machine, request] of [['ENGINEER', 0, 1, 0], ['ACCOUNTS', 1, 0, 1], ['VIEWER', 0, 0, 0]]) {
      await page.route('**/api/auth/me', (route) => route.fulfill({ json: { user: { username: 'x', name: 'Test User', role } } }));
      await page.goto(`${base}/#client-dashboard`);
      await page.reload();
      await page.waitForTimeout(1200);
      const clientButton = await page.locator('[data-new]').count();
      const exportButton = await page.locator('.dt-menu:has([data-export]) > [data-menu]').count();
      await open('equipment-register');
      const machineButton = await page.locator('[data-new]').count();
      await open('service');
      const requestButton = await page.locator('[data-new]').count();
      check(`${role} sees only its own buttons`, clientButton === client && exportButton === client && machineButton === machine && requestButton === request);
      await open('client-dashboard/new');
      check(`${role} ${client ? 'may open' : 'is kept out of'} the client form`, (await page.locator('form.crm-form').count()) === client);
      await page.unroute('**/api/auth/me');
    }
    await page.goto(`${base}/#client-dashboard`);
    await page.reload();
    await page.waitForTimeout(1200);
  });

  await attempt('inline edit', async () => {
    const kgApi = () => page.evaluate(async () => (await fetch('/api/clients/1')).json());
    const before = await kgApi();
    await open('equipment-register?view=table');
    const contact = () => page.locator('.tbl tbody tr', { hasText: 'CF-20391' }).first().locator('td[data-edit=contact]');
    await contact().hover();
    await page.waitForTimeout(300);
    check('A pen shows on an editable cell', await contact().locator('.dt-pen').isVisible());
    await contact().locator('.dt-pen').click();
    await page.fill('.dt-form [name=phone]', '0422 2345678');
    await page.press('.dt-form [name=phone]', 'Enter');
    await page.waitForTimeout(1500);
    const rows = await page.locator('.tbl tbody tr', { hasText: 'KG Hospital' }).allInnerTexts();
    check('Every machine of the hospital shows the new phone', rows.length > 1 && rows.every((r) => r.includes('0422 2345678')), `${rows.length} rows`);
    const saved = await kgApi();
    check('Only the phone changed', saved.phone === '0422 2345678' && saved.email === before.email && saved.rsoName === before.rsoName
      && saved.gstin === before.gstin && JSON.stringify(saved.contacts) === JSON.stringify(before.contacts));
    await contact().hover();
    await contact().locator('.dt-pen').click();
    await page.fill('.dt-form [name=email]', 'not-a-mail');
    await page.press('.dt-form [name=email]', 'Enter');
    await page.waitForTimeout(900);
    check('A refused edit stays open and says why', (await page.locator('.dt-form .dt-err').innerText()).length > 3);
    await page.keyboard.press('Escape');
    check('Nothing is saved from a refused edit', (await kgApi()).email === before.email);

    // Client list: an Actions "⋯" per row springs out edit, logins and delete.
    await open('client-dashboard');
    const kgRow = page.locator('.tbl tbody tr', { hasText: 'KG Hospital' }).first();
    check('Each row has one "⋯" in an Actions column, no pen on single cells', await page.locator('.tbl tbody td[data-edit]').count() === 0
      && await page.locator('.tbl tbody .act-cell .ra-more').count() === await page.locator('.tbl tbody tr').count()
      && (await page.$$eval('.tbl thead th', (all) => all.map((h) => h.innerText.trim()))).at(-1) === 'Actions');
    check('Actions is an ordinary column: not pinned, no shadow, lines up with its header', await kgRow.locator('.act-cell').evaluate((td) => {
      const th = [...td.closest('table').querySelectorAll('thead th')].at(-1).getBoundingClientRect();
      const box = td.getBoundingClientRect();
      return getComputedStyle(td).position === 'static' && getComputedStyle(td).boxShadow === 'none'
        && Math.abs(box.left - th.left) <= 1 && Math.abs(box.right - th.right) <= 1;
    }));
    check('The three icons are hidden until "⋯" is pressed', await kgRow.locator('.ra-icons').evaluate((x) => getComputedStyle(x).visibility === 'hidden'));
    await kgRow.locator('.ra-more').click();
    await page.waitForTimeout(1500);
    check('The icons open inside the Actions cell, in place of "⋯", covering nothing next to it', await kgRow.evaluate((tr) => {
      const td = tr.querySelector('.act-cell').getBoundingClientRect();
      return getComputedStyle(tr.querySelector('.ra-more')).visibility === 'hidden' && [...tr.querySelectorAll('.ra-btn')]
        .every((b) => { const r = b.getBoundingClientRect(); return r.left >= td.left && r.right <= td.right && r.top >= td.top && r.bottom <= td.bottom; });
    }));
    const icons = await kgRow.locator('.ra-btn').evaluateAll((all) => all.map((b) => ({ label: b.getAttribute('aria-label'), href: b.getAttribute('href'), shown: getComputedStyle(b).opacity === '1' })));
    check('"⋯" springs out Edit, Username and password, Delete', icons.length === 3 && icons.every((i) => i.shown)
      && icons[0].href === '#client-dashboard/1/edit' && icons[1].href === '#credential-manager?client=1' && /^Delete/.test(icons[2].label), JSON.stringify(icons));
    check('Opening is animated (bounce)', await kgRow.locator('.ra-btn').first().evaluate((b) => getComputedStyle(b).animationName === 'ra-pop'));
    await page.keyboard.press('Escape');
    check('Esc folds the icons back and focus returns to "⋯"', !(await kgRow.locator('.row-act').getAttribute('class')).includes('open')
      && await kgRow.locator('.ra-more').evaluate((b) => document.activeElement === b));
    await kgRow.locator('.ra-more').click();
    await page.waitForTimeout(500);
    await kgRow.locator('.ra-btn').first().click();
    await page.waitForURL(/client-dashboard\/1\/edit$/);
    await page.waitForTimeout(700);
    await page.fill('[name=rsoName]', 'Dr Licensee Test');
    await page.click('.form-actions .btn.pri');
    await page.waitForURL(/client-dashboard\/1$/);
    await page.waitForTimeout(700);
    const kgNow = await kgApi();
    check('Saving the row\'s form changes only what was typed', kgNow.rsoName === 'Dr Licensee Test' && kgNow.gstin === before.gstin
      && kgNow.city === before.city && JSON.stringify(kgNow.contacts) === JSON.stringify(before.contacts));
    await open('client-dashboard');
    check('The list shows the change', (await page.locator('.tbl tbody tr', { hasText: 'KG Hospital' }).first().innerText()).includes('Dr Licensee Test'));
  });

  await attempt('client import and delete', async () => {
    await open('client-dashboard');
    check('Client Dashboard: no top tiles, no QA health or Active filter, an Import item', await page.locator('#view .strip, #view .stat').count() === 0
      && await page.locator('[data-f=health], [data-f=active]').count() === 0 && await page.locator('[data-import]').count() === 1);
    const total = (await page.evaluate(async () => (await (await fetch('/api/clients?active=&page=1')).json()).total));
    check('The list shows active and inactive clients together', await page.locator('.tbl tbody tr').count() === total, `${total}`);
    await page.click('.io-menu [data-menu]');
    check('Import / Export menu: Import and Excel (CSV) together', await page.locator('.io-pop:not([hidden]) [role=menuitem]').count() === 2);
    await page.click('.io-pop [data-import]');
    await page.waitForURL(/client-dashboard\/import$/);
    await page.click('[data-sample]');
    await page.locator('[data-import]').waitFor();
    const checked = await text('[data-result]');
    check('Import check: 1 new client, the bad PIN row refused with its reason', checked.includes('1 new client') && /PIN/.test(checked), checked.replace(/\s+/g, ' ').slice(0, 160));
    check('Check saves nothing', (await page.evaluate(async () => (await (await fetch('/api/clients?active=&page=1')).json()).total)) === total);
    await page.click('[data-import]');
    await page.waitForTimeout(1200);
    check('Import saves the ready row', (await text('[data-result]')).includes('1 client added'));
    const imported = await page.evaluate(async () => (await (await fetch('/api/clients?q=Sample%20Ortho&active=&page=1')).json()).items[0]);
    check('Imported client has every column as in the sheet', imported && imported.city === 'Salem' && imported.pin === '636007' && imported.rsoName === 'Dr. A. Kumar'
      && imported.eloraInstituteId === 'TN-99001' && imported.contactName === 'Ravi S' && imported.contactPhone === '9876500001' && imported.contactEmail === 'ravi@sample.example', JSON.stringify(imported));

    const openDelete = async (name) => {
      await open('client-dashboard');
      const row = page.locator('.tbl tbody tr', { hasText: name }).first();
      await row.locator('.ra-more').click();
      await page.waitForTimeout(500);
      await row.locator('[data-delete]').click();
      await page.locator('#modal [name=confirm]').waitFor();
    };
    await openDelete('KG Hospital');
    const go = page.locator('#modal .btn.pri');
    check('Delete button stays off until the exact name is typed', await go.isDisabled());
    await page.fill('#modal [name=confirm]', 'KG hospital');
    check('A near miss keeps it off', await go.isDisabled());
    await page.fill('#modal [name=confirm]', 'KG Hospital');
    await go.click();
    await page.waitForTimeout(900);
    check('A client with machines is not deleted; the dialog says why', (await text('#modal')).includes("can't be deleted")
      && (await page.evaluate(async () => (await fetch('/api/clients/1')).status)) === 200);
    await page.keyboard.press('Escape');
    await openDelete('Sample Ortho Clinic');
    await page.fill('#modal [name=confirm]', 'Sample Ortho Clinic');
    await page.locator('#modal .btn.pri').click();
    await page.waitForTimeout(1200);
    check('An empty client is deleted and leaves the list', (await page.evaluate(async (id) => (await fetch('/api/clients/' + id)).status, imported.id)) === 404
      && await page.locator('.tbl tbody tr', { hasText: 'Sample Ortho Clinic' }).count() === 0);
  });

  await attempt('resize and lines', async () => {
    await open('service');
    check('There is no Sort menu', await page.locator('[data-sort]').count() === 0);
    await open('equipment-register?view=table');
    await page.locator('.tbl tbody tr').nth(2).hover();
    const lines = await page.evaluate(() => {
      const t = document.querySelector('.tbl');
      const head = [...t.querySelectorAll('thead th')].map((c) => Math.round(c.getBoundingClientRect().right));
      const rows = [...t.querySelectorAll('tbody tr')].slice(0, 4).map((r) => [...r.cells].map((c) => Math.round(c.getBoundingClientRect().right)));
      const pick = t.querySelector('td.pick input').getBoundingClientRect();
      const cell = t.querySelector('td.pick').getBoundingClientRect();
      return { same: rows.every((r) => JSON.stringify(r) === JSON.stringify(head)), gap: Math.round(cell.right - pick.right), separate: getComputedStyle(t).borderCollapse === 'separate' };
    });
    check('Column lines run straight from the header through every row', lines.same && lines.separate, JSON.stringify(lines));
    check('The tick box keeps clear of the column line', lines.gap >= 12, `${lines.gap}px`);
    await open('service');
    const th = () => page.locator('.tbl thead th').nth(2);
    const w0 = (await th().boundingBox()).width;
    const g = await th().locator('.dt-grip').boundingBox();
    await page.mouse.move(g.x + 4, g.y + 10);
    await page.mouse.down();
    await page.mouse.move(g.x + 84, g.y + 10, { steps: 6 });
    await page.mouse.up();
    const w1 = (await th().boundingBox()).width;
    await page.reload();
    await page.waitForTimeout(1600);
    const w2 = (await th().boundingBox()).width;
    check('Dragging a header edge widens the column and the width is kept', w1 > w0 + 60 && Math.abs(w2 - w1) < 3, `${Math.round(w0)} → ${Math.round(w1)} → ${Math.round(w2)}`);
    await th().locator('.dt-grip').dblclick();
  });

  await attempt('due tabs follow the modality', async () => {
    await open('equipment-register/due');
    const bmd = await page.evaluate(async () => (await (await fetch('/api/equipment/due-months?modality=BMD')).json()).noQa);
    const all = await page.evaluate(async () => (await (await fetch('/api/equipment/due-months')).json()).noQa);
    await page.selectOption('[data-f=modality]', 'BMD');
    await page.waitForTimeout(1500);
    check('Due tabs count the chosen modality', bmd !== all && (await text('.tabs a:nth-child(3) .count')) === String(bmd), `${bmd} of ${all}`);
  });

  await attempt('no Start QA yet', async () => {
    for (const route of ['equipment-register/1', 'equipment-register/due?tab=OVERDUE', 'service/2', 'equipment-register/1/scan']) {
      await open(route);
      await page.waitForTimeout(500);
      check(`No Start QA on ${route} while QA & Reports is not built`, await page.locator('#view a[href*="qa-reports/new"]').count() === 0);
    }
  });

  await attempt('dialog keeps typed text', async () => {
    await open('service/2');
    await page.click('[data-cancel]');
    await page.fill('#modal [name=reason]', 'A reason typed with care');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(300);
    check('A click beside the dialog keeps typed text', await page.locator('#modal').count() === 1);
    await page.focus('#modal .btn.pri');
    await page.keyboard.press('Tab');
    check('Tab stays inside the dialog', await page.evaluate(() => document.activeElement.name === 'reason'));
    await page.keyboard.press('Escape');
  });

  await attempt('manual ticks stay', async () => {
    await open(`service/new?client=${clientId}`);
    await page.selectOption('[name=serviceType]', 'RADIATION_SURVEY');
    await page.locator('[data-machine]').first().check();
    await page.selectOption('[name=serviceType]', 'OTHER');
    await page.waitForTimeout(300);
    check('A tick by hand stays when the service changes', await page.locator('[data-machine]').first().isChecked());
  });

  await attempt('unsaved changes', async () => {
    await open('client-dashboard/new');
    await page.fill('[name=name]', 'Half Typed Hospital');
    await page.evaluate(() => { window.confirmed = 0; window.confirmAnswer = false; });
    await page.click('.form-actions a.btn');
    await page.waitForTimeout(700);
    const asked = await page.evaluate(() => { window.confirmAnswer = true; return window.confirmed; });
    check('Leaving a typed form asks first and can stay', asked === 1 && page.url().endsWith('client-dashboard/new') && await page.inputValue('[name=name]') === 'Half Typed Hospital');
    await page.fill('[name=name]', 'KG Hosptal');
    await page.waitForTimeout(1200);
    check('"Did you mean" opens in a new tab', await page.getAttribute('[data-similar] a', 'target') === '_blank');
  });

  await attempt('hospital timeline', async () => {
    await open('client-dashboard/1');
    await page.locator('.hl .hl-stack').first().waitFor({ timeout: 6000 });
    check('Timeline strip shows icons and today', await page.locator('.hl .hl-stack').count() > 3 && await page.locator('.hl-today').count() === 1);
    const missed = page.locator('.hl-missed .hl-ev', { hasText: 'CF-20391' });
    check('An overdue machine says it was not done and asks for a reason', (await missed.innerText()).includes('No reason recorded yet'));
    await missed.locator('[data-reason]').click();
    await page.locator('#modal [name=body]').waitFor();
    await page.fill('#modal [name=body]', 'Machine room locked; RSO on leave until Monday');
    await page.click('#modal .btn.pri');
    await page.waitForTimeout(1500);
    check('The reason shows at once on the strip', (await page.locator('.hl-missed').innerText()).includes('RSO on leave until Monday'));
    const tips = await page.evaluate(async () => (await (await fetch('/api/clients/1/timeline')).json()).items.map((e) => e.type));
    check('The timeline has no "Client added" event', !tips.includes('CLIENT_ADDED') && !(await text('.hl')).includes('Client added'));
    // Scheduling: "Schedule for later" in + Log activity, or a later date while "Already done" is chosen, plans a call or visit.
    check('The timeline has no separate + Schedule button', await page.locator('.hl [data-schedule]').count() === 0);
    await page.click('.hl [data-log]');
    await page.locator('#modal [name=body]').waitFor();
    const later = await page.evaluate(() => { const d = new Date(Date.now() + 3 * 86400000); return d.toISOString().slice(0, 10); });
    await page.fill('#modal [name=date]', later);
    await page.locator('#modal [name=date]').dispatchEvent('change');
    check('A later date switches the dialog to scheduling', await page.getAttribute('#modal [data-when=PLANNED]', 'aria-checked') === 'true' && (await text('#modal .btn.pri')) === 'Schedule');
    await page.keyboard.press('Escape');
    await page.click('.hl [data-log]');
    await page.locator('#modal [name=body]').waitFor();
    await page.click('#modal [data-when=PLANNED]');
    check('The schedule dialog has focus, so Esc reaches it', await page.evaluate(() => document.querySelector('#modal').contains(document.activeElement)));
    const dateBox = await page.evaluate(() => { const d = document.querySelector('#modal [name=date]'); return { value: d.value, min: d.min }; });
    check('Schedule can be for today, not before, and offers no Note', dateBox.value === dateBox.min && dateBox.min.length === 10
      && await page.locator('#modal [name=kind] option[value=NOTE]').isDisabled(), JSON.stringify(dateBox));
    await page.selectOption('#modal [name=kind]', 'MEETING');
    await page.fill('#modal [name=body]', 'Visit to fix the C-Arm QA date');
    await page.click('#modal .btn.pri');
    await page.waitForTimeout(1500);
    const coming = page.locator('.hl-coming .hl-ev', { hasText: 'Visit to fix the C-Arm QA date' });
    check('A scheduled visit shows under Scheduled', await coming.count() === 1);
    await coming.locator('[data-done]').click();
    await page.waitForTimeout(1500);
    check('Mark done takes it off the Scheduled list', await page.locator('.hl-coming .hl-ev', { hasText: 'Visit to fix the C-Arm QA date' }).count() === 0);
    await page.locator('.hl .hl-stack').last().hover();
    await page.waitForTimeout(500);
    check('Hovering an icon shows its details', await page.locator('.hl-tip').isVisible() && (await page.locator('.hl-tip').innerText()).length > 10);
    await page.mouse.move(2, 2);
    // Zooming spreads the icons and keeps each on its own date.
    const range = await text('.hl-range');
    const stacked = await page.locator('.hl .hl-stack').count();
    const at = await page.locator('.hl-today').boundingBox();
    for (let i = 0; i < 16; i++) { await page.mouse.move(at.x - 20, at.y + 40); await page.mouse.wheel(0, -120); await page.waitForTimeout(120); }
    await page.waitForTimeout(500);
    check('Scrolling on the strip zooms in', (await text('.hl-range')) !== range && await page.locator('.hl-month.minor').count() > 0, `${stacked} stacks · ${await text('.hl-range')}`);
    const spread = await page.evaluate(() => {
      const strip = document.querySelector('.hl-body').getBoundingClientRect();
      const ticks = Object.fromEntries([...document.querySelectorAll('.hl-month')].map((t) => [t.textContent.trim(), t.getBoundingClientRect().left]));
      return [...document.querySelectorAll('.hl-stack')].map((b) => {
        const r = b.getBoundingClientRect();
        const day = Number(b.dataset.first.slice(8));
        const tick = ticks[String(day)] ?? Object.entries(ticks).find(([label]) => label.startsWith(day + ' '))?.[1];
        return { single: b.dataset.first === b.dataset.last, inside: r.left + r.width / 2 >= strip.left - 1 && r.left + r.width / 2 <= strip.right + 1, onTick: tick === undefined || Math.abs(r.left + r.width / 2 - tick) < 4 };
      });
    });
    check('Zoomed in, every icon stack holds one day only', spread.length > 0 && spread.every((s) => s.single), JSON.stringify(spread));
    check('Every icon sits on its own date\'s mark', spread.every((s) => s.inside && s.onTick), JSON.stringify(spread));
    await page.mouse.dblclick(at.x - 60, at.y + 6);
    // The strip redraws on the next frame, which a background browser may hold back for a while.
    for (let i = 0; i < 30 && (await text('.hl-range')) !== range; i++) await page.waitForTimeout(100);
    check('Double-click goes back to six months', (await text('.hl-range')) === range, await text('.hl-range'));
    await page.mouse.move(2, 2);
  });

  await attempt('pages of 10 rows', async () => {
    await open('equipment-register?view=table');
    check('No Rows per page switch under the list', await page.locator('.pager-size, [data-size]').count() === 0);
    const total = await page.evaluate(async () => (await (await fetch('/api/equipment?page=1')).json()).total);
    const seen = new Set();
    // The serial number tells the machines apart; its column is found by its heading.
    const serialCol = await page.$$eval('.tbl thead th', (all) => all.findIndex((h) => h.innerText.trim() === 'Serial no.'));
    const pages = Math.ceil(total / 10);
    for (let n = 1; n <= pages; n++) {
      if (n > 1) { await page.click(`.pager-num[data-go="${n}"]`); await page.waitForTimeout(900); }
      if (pages > 1) {
        const nums = await page.$$eval('.pager-num', (all) => all.map((b) => Number(b.textContent)));
        check(`Page ${n} shows just two page numbers`, JSON.stringify(nums) === JSON.stringify(n < pages ? [n, n + 1] : [n - 1, n]), JSON.stringify(nums));
      }
      const rows = await page.$$eval('.tbl tbody tr', (all, col) => all.map((r) => r.cells[col].innerText.trim().split('\n')[0]), serialCol);
      check(`Page ${n} shows at most 10 rows`, rows.length <= 10 && rows.length > 0, rows.length);
      rows.forEach((s) => seen.add(s));
    }
    check('Paging through shows every machine once', seen.size === total, `${seen.size} of ${total}`);
  });

  await attempt('ULR register', async () => {
    await open('service');
    const heads = await page.$$eval('.tbl thead th', (all) => all.map((h) => h.innerText.trim()).filter(Boolean));
    const rowCount = await page.locator('.tbl tbody tr').count();
    check('Every ULR row has WhatsApp and mail reminders', await page.locator('.tbl tbody .ulr-remind').count() === rowCount
      && await page.locator('.tbl tbody .ulr-rm.wa').count() === rowCount && await page.locator('.tbl tbody .ulr-rm.mail').count() === rowCount);
    const wa = await page.locator('.tbl tbody tr:has-text("KG Hospital") a.ulr-rm.wa').first().getAttribute('href');
    check('WhatsApp reminder goes to the client contact with the message written', /^https:\/\/wa\.me\/919000000001\?text=Dear%20/.test(wa || ''), wa);
    check('ULR rows can be ticked for export', await page.locator('.tbl thead [data-all]').count() === 1 && await page.locator('.tbl tbody td.pick input').count() > 0);
    const want = ['SRF no.', 'Request date', 'Institute name', 'Address', 'ULR no.', 'QA report', 'Equipment', 'QA test done', 'Recalibration date', 'Days left', 'Reminder'];
    check('ULR list follows BECQ\'s sheet, one row per machine', want.length === heads.length && want.every((h, i) => heads[i] === h), heads.join(' | '));
    const { rows, machines } = await page.evaluate(async () => ({
      rows: await (await fetch('/api/requests/items')).json(),
      machines: (await (await fetch('/api/requests')).json()).items.reduce((n, r) => n + r.machines, 0)
    }));
    check('Every machine on every request is one row, none missing or doubled', rows.total === machines, `${rows.total} rows, ${machines} machines`);
    const issued = rows.items.find((x) => x.ulrNo && x.reminder !== 'RETESTED');
    const machine = await page.evaluate(async (id) => (await fetch('/api/equipment/' + id)).json(), issued.equipmentId);
    check('Recalibration date is the machine\'s next QA date', issued.recalibrationDate === machine.nextDueDate, `${issued.recalibrationDate} / ${machine.nextDueDate}`);
    const row = page.locator('.tbl tbody tr', { hasText: issued.ulrNo });
    const fmt = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
    check('The row shows the ULR, Done with the report date under it, and the recalibration date', await row.count() === 1
      && (await row.locator('td:not(.pick)').nth(5).innerText()).startsWith('Done') && (await row.innerText()).includes(fmt(issued.recalibrationDate)), await row.innerText());
    await page.fill('[data-search]', issued.ulrNo.toLowerCase());
    await page.waitForTimeout(1200);
    check('Searching a ULR finds its row', await page.locator('.tbl tbody tr').count() === 1 && (await text('.tbl tbody tr')).includes(issued.requestNo));
  });

  await attempt('ULR import', async () => {
    await open('service');
    await page.click('.io-menu [data-menu]');
    await page.click('.io-pop [data-import]');
    await page.waitForURL(/service\/import$/);
    await page.click('[data-sample]');
    await page.locator('.imp-check').waitFor();
    check('ULR import check: both sample rows ready', (await text('[data-result]')).includes('2 new ULR rows'), (await text('[data-result]')).replace(/\s+/g, ' ').slice(0, 160));
    await page.click('[data-import]');
    await page.waitForTimeout(1500);
    check('ULR import saves both rows', (await text('[data-result]')).includes('2 ULR rows added'));
    const rows = await page.evaluate(async () => (await (await fetch('/api/requests/items?q=SRF-SAMPLE-01')).json()).items);
    const issued = rows.find((x) => x.serialNo === 'SN-SAMPLE-01');
    const pending = rows.find((x) => x.serialNo === 'SN-SAMPLE-02');
    check('Imported ULR rows land in the register: one SRF, a report issued with its dates, a machine waiting',
      rows.length === 2 && issued?.ulrNo === 'TC0000-25-SAMPLE1' && issued.testDate === '2025-10-05' && issued.recalibrationDate === '2027-10-04'
      && issued.clientName === 'Sample ULR Hospital' && pending?.itemStatus === 'PENDING', JSON.stringify(rows.map((x) => [x.serialNo, x.ulrNo, x.itemStatus, x.testDate, x.recalibrationDate])));
  });

  await attempt('register cards', async () => {
    await open('equipment-register');
    await page.locator('.hcard').first().waitFor();
    const api = await page.evaluate(async () => (await fetch('/api/equipment/cards?page=1&size=100')).json());
    check('Cards come 16 to a page, with the pager and "shown / all" under them', await page.locator('.pager').count() === 1
      && await page.locator('.hcard').count() === Math.min(16, api.total)
      && (await text('.pager-count')) === `${Math.min(16, api.total)}/${api.total}`, await text('.pager-count'));
    const shown = await page.$$eval('.hcard', (cards) => cards.map((c) => {
      const box = c.getBoundingClientRect();
      const chips = c.querySelector('.hchips').getBoundingClientRect();
      const visible = [...c.querySelectorAll('.hchip')].filter((x) => !x.hidden);
      const more = c.querySelector('.hchip.more');
      return {
        name: c.querySelector('.hcard-name').textContent.trim(), count: Number(c.querySelector('[data-count]').textContent),
        chips: visible.filter((x) => x !== more).length, more: more.hidden ? 0 : Number(more.textContent.slice(1)),
        top: Math.round(box.top), height: Math.round(box.height), inside: visible.every((x) => x.getBoundingClientRect().bottom <= chips.bottom + 1)
      };
    }));
    check('Cards: one per hospital, in client ID order, with the number of machines', shown.length === api.items.length
      && shown.every((s, i) => s.name === api.items[i].name && s.count === api.items[i].machines.length), JSON.stringify(shown.map((s) => s.count)));
    check('Every machine has a chip; those that do not fit are counted on +N', shown.every((s, i) => s.chips + s.more === api.items[i].machines.length && s.chips > 0),
      JSON.stringify(shown.map((s) => [s.chips, s.more])));
    check('Every card has the same size and its chips stay inside it', new Set(shown.map((s) => s.height)).size === 1 && shown.every((s) => s.inside), JSON.stringify(shown.map((s) => s.height)));
    check('Cards fill the row (four on a laptop) and wrap, no sideways scroll', shown.filter((s) => s.top === shown[0].top).length === 4
      && await page.evaluate(() => document.querySelector('.hcards').scrollWidth <= document.querySelector('.hcards').clientWidth));
    const kg = page.locator('.hcard', { hasText: 'KG Hospital' });
    const kgApi = api.items.find((h) => h.name === 'KG Hospital');
    const firstChip = kg.locator('.hchip').first();
    check('A hospital card shows its city and state, and a chip names its machine and serial', (await kg.locator('.hcard-place').first().innerText()).startsWith(`${kgApi.city}, ${kgApi.state}`)
      && (await firstChip.getAttribute('title')).includes(kgApi.machines[0].serialNo) && (await firstChip.getAttribute('href')) === `#equipment-register/${kgApi.machines[0].id}`);
    // A card opens the hospital inside the register: details and machines, never the Client Dashboard.
    await kg.locator('.hcard-foot').click();
    await page.waitForURL(/#equipment-register\/hospital\/\d+$/);
    await page.waitForTimeout(900);
    const hid = page.url().match(/hospital\/(\d+)$/)[1];
    const mine = await page.evaluate(async (id) => (await (await fetch('/api/equipment?clientId=' + id)).json()).items.map((m) => m.serialNo), hid);
    const listed = await page.$$eval('.tbl tbody tr', (trs) => trs.map((tr) => tr.querySelectorAll('td:not(.pick)')[1].innerText.trim()));
    check('Card opens the hospital in the register with all its machines (icons, serials)', JSON.stringify(listed.sort()) === JSON.stringify([...mine].sort())
      && await page.locator('.tbl tbody .modality svg').count() === mine.length && (await text('#view h2')).includes(kgApi.name), listed.join(', '));
    check('Nothing on the hospital view leads to the Client Dashboard', await page.locator('#view a[href^="#client-dashboard"]').count() === 0);
    // The tick column (select all) has a box, not a word.
    const machineHeads = await page.$$eval('.tbl thead th:not(:has([data-all]))', (all) => all.map((h) => h.innerText.trim()));
    check('A hospital\'s machines can be ticked for export', await page.locator('.tbl tbody td.pick input').count() === mine.length
      && await page.locator('[data-export-picked]').count() === 1);
    check('Machines list ends in an Actions column (no empty column), one "⋯" per machine', machineHeads.at(-1) === 'Actions' && machineHeads.every(Boolean)
      && await page.locator('.tbl tbody .act-cell .ra-more').count() === mine.length, machineHeads.join(' | '));
    // A machine that has been in a request is refused; one added by mistake (imported, never used) is deleted.
    const used = await page.evaluate(async (id) => {
      const reqs = (await (await fetch('/api/requests?clientId=' + id)).json()).items;
      for (const r of reqs) { const d = await (await fetch('/api/requests/' + r.id)).json(); if (d.items.length) return d.items[0].serialNo; }
      return null;
    }, hid);
    const machineDelete = async (serial) => {
      const row = page.locator('.tbl tbody tr', { hasText: serial }).first();
      await row.locator('.ra-more').click();
      await page.waitForTimeout(500);
      await row.locator('[data-delete]').click();
      await page.locator('#modal [name=confirm]').waitFor();
      await page.fill('#modal [name=confirm]', serial);
      await page.locator('#modal .btn.pri').click();
      await page.waitForTimeout(1200);
    };
    if (used) {
      await machineDelete(used);
      check(`Delete refuses ${used} (it has been in a request) and says to decommission`, (await text('#modal')).includes('Decommission')
        && (await page.evaluate(async (s) => (await (await fetch('/api/equipment?q=' + s)).json()).total, used)) === 1);
      await page.keyboard.press('Escape');
    }
    const editHref = await page.locator('.tbl tbody tr', { hasText: 'SAMPLE-001' }).first().locator('.ra-btn').first().getAttribute('href');
    await machineDelete('SAMPLE-001');
    check('Edit opens the machine form; Delete with the serial typed removes a machine added by mistake', /^#equipment-register\/\d+\/edit$/.test(editHref || '')
      && await page.locator('.tbl tbody tr', { hasText: 'SAMPLE-001' }).count() === 0
      && (await page.evaluate(async () => (await (await fetch('/api/equipment?q=SAMPLE-001')).json()).total)) === 0);
    const kept = mine.find((s) => s !== 'SAMPLE-001');
    await page.locator('.tbl tbody a', { hasText: kept }).click();
    await page.waitForURL(/#equipment-register\/\d+$/);
    await page.waitForTimeout(700);
    check('A machine opens its details; its hospital link goes back to the hospital view', (await text('#view h2')).includes(kept)
      && await page.locator(`#view a[href="#equipment-register/hospital/${hid}"]`).count() === 1);
    await open('equipment-register');
    await page.click('[data-view=table]');
    await page.waitForTimeout(900);
    check('Table switch keeps the table view', page.url().includes('view=table') && await page.locator('.tbl tbody tr').count() > 0);
    await page.click('[data-view=cards]');
    await page.waitForTimeout(900);
    check('Cards switch goes back', !page.url().includes('view=') && await page.locator('.hcard').count() > 0);

    check('Cards have no photo', await page.locator('.hcard img').count() === 0);
    await open('client-dashboard/1/edit');
    check('The client form has no photo field', await page.locator('input[type=file]').count() === 0);
  });

  await attempt('register columns', async () => {
    await open('equipment-register?view=table');
    const heads = await page.$$eval('.tbl thead th', (all) => all.map((h) => h.innerText.trim()).filter(Boolean));
    check('Equipment rows show no request numbers (those are in ULR)', await page.locator('.tbl tbody a[href^="#service/"]').count() === 0);
    await open('equipment-register/due');
    check('Due list rows show no request numbers either', await page.locator('.tbl tbody a[href^="#service/"]').count() === 0);
    await open('equipment-register?view=table');
    const want = ['Client name', 'Address', 'Licensee', 'Contact', 'Ins. eLORA no.', 'Machine', 'Serial no.', 'Next QA'];
    check('Register shows the eLORA sheet columns, without the client ID', want.length === heads.length && want.every((h, i) => heads[i] === h), heads.join(' | '));
    const shownCodes = await page.$$eval('.tbl tbody td', (cells) => cells.filter((c) => /^CL-\d+$/.test(c.innerText.trim())).length);
    check('Register rows show no client ID', shownCodes === 0, String(shownCodes));
    const row = page.locator('.tbl tbody tr:has-text("CF-20391")').first();
    const cells = await row.innerText();
    check('A machine row has its hospital details', ['KG Hospital', 'Arts College Road, Coimbatore, Tamil Nadu, 641018', '0422 2345678', 'office@kg.example'].every((s) => cells.includes(s)), cells.replace(/\s+/g, ' '));
    check('Hospital (opens it in the register), serial, phone and mail are links', await row.locator('a[href^="#equipment-register/hospital/"]').count() === 1
      && await row.locator('a[href^="#client-dashboard/"]').count() === 0 && await row.locator('a[href^="#equipment-register/"]').count() === 2
      && await row.locator('a[href^="tel:"]').count() === 1 && await row.locator('a[href^="mailto:"]').count() === 1);
    await open('client-dashboard');
    const clientHeads = await page.$$eval('.tbl thead th', (all) => all.map((h) => h.innerText.trim()).filter(Boolean));
    const clientWant = ['Client name', 'Address', 'Licensee', 'Contact', 'Email', 'Ins. eLORA ID', 'Units', 'Valid upto', 'Actions'];
    check('Client list has the agreed columns (Units, Actions)', clientWant.every((h, i) => clientHeads[i] === h) && clientHeads.length === clientWant.length, clientHeads.join(' | '));
    const kg = page.locator('.tbl tbody tr:has-text("KG Hospital")').first();
    const api = (await page.evaluate(async () => (await (await fetch('/api/clients?q=KG%20Hospital')).json()).items)).find((c) => c.name === 'KG Hospital');
    const kgCells = (await kg.locator('td:not(.pick)').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    check('A client row matches the API', kgCells[0].includes('Hospital') && !kgCells[0].includes(api.clientCode) && kgCells[1] === `${api.city}, ${api.state}`
      && kgCells[2] === (api.rsoName || '–') && kgCells[3].includes(api.contactName) && kgCells[5] === (api.eloraInstituteId || '–')
      && kgCells[6] === String(api.machines) && kgCells.length === 9, kgCells.join(' | '));
    check('Contact mobile and email are linked', await kg.locator('a[href="tel:9000000001"]').count() === 1 && await kg.locator('a[href="mailto:bme@kg.example"]').count() === 1);
    check('The client list has no colour dots or coloured badges', await page.locator('.tbl .dot, .tbl tbody .badge').count() === 0);
    // Ticked rows: the export says how many and downloads just those; a tick does not open the client.
    await kg.locator('td.pick input').check();
    await page.locator('.filters [data-menu]').click();
    const label = (await page.locator('[data-export] .io-txt b').innerText()).trim();
    check('Ticking a client offers "Export selected (1)"', label === 'Export selected (1)', label);
    check('A tick keeps the client list open', /#client-dashboard(\?|$)/.test(page.url()), page.url());
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('[data-export]').click()]);
    let csv = '';
    for await (const chunk of await file.createReadStream()) csv += chunk;
    const lines = csv.split('\r\n').filter(Boolean);
    check('Export selected writes the header and the one ticked client', lines.length === 2 && lines[0].includes('"Client code"') && lines[1].includes('"KG Hospital"'), lines.join(' / '));
  });

  const routes = ['dashboard', 'client-dashboard', 'client-dashboard/new', 'client-dashboard/1', 'client-dashboard/1/edit', 'equipment-register',
    'equipment-register/due?tab=NO_QA', 'equipment-register/due?month=2027-01', 'equipment-register/import', 'equipment-register/new', 'equipment-register/1',
    'equipment-register/1/edit', 'service', 'service?view=board', 'service?status=NEW', 'service/new', 'service/1', 'service/5', 'equipment-register/1/scan', 'client-dashboard/1/scan', 'qa-reports/new?equipment=1&modality=C_ARM', 'scheduler'];
  await attempt('client page', async () => {
    await open('client-dashboard/1');
    check('The client page has no tabs (Equipment, Requests, Timeline, …)', await page.locator('#view [data-tab], #view .tabs').count() === 0);
    check('NABH countdown', /NABH assessment in \d+ days/.test(await text('#view')));
    await page.click('#view a:has-text("+ Add machine")');
    await page.waitForURL(/#equipment-register\/new\?client=1$/);
    await page.waitForTimeout(900);
    check('+ Add machine opens the Equipment Register form with this hospital chosen', (await text('.st-top')).includes('Equipment Register')
      && (await text('#view')).includes('KG Hospital'), (await text('.st-top')).replace(/\s+/g, ' '));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of routes) {
    await open(route);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth + [document.querySelector('#view'), document.querySelector('#view > div')].reduce((n, el) => n + Math.max(0, el.scrollWidth - el.clientWidth), 0));
    check(`10 phone ${route}`, wide <= 0 && await page.locator('#view h2, #view .empty').count() > 0, wide > 0 ? `${wide}px too wide` : '');
  }
  await open('equipment-register/due');
  await page.locator('.sky.is3d').waitFor({ timeout: 15000 });
  await page.waitForTimeout(3000);
  check('Skyline on a phone shows the row of stats', await page.evaluate(() => document.querySelector('.sky-row').getBoundingClientRect().height > 80 && getComputedStyle(document.querySelector('.sky-tr')).display === 'none' && getComputedStyle(document.querySelector('.sky canvas')).touchAction === 'pan-y'));
  await page.focus('.sky canvas');
  await page.keyboard.press('Home');
  await page.waitForTimeout(1200);
  const spot = await page.evaluate(() => { const t = document.querySelector('.sky-tip'); const r = t.getBoundingClientRect(); return { x: r.left + parseFloat(t.style.getPropertyValue('--arrow')), y: t.classList.contains('below') ? r.top - 22 : r.bottom + 12 }; });
  await page.evaluate(() => document.activeElement.blur());
  const tap = () => page.evaluate(({ x, y }) => { const c = document.querySelector('.sky canvas'); for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: y + 2, bubbles: true })); }, spot);
  await tap();
  await page.waitForTimeout(1200);
  check('First tap shows the tooltip', (await page.getAttribute('.sky-tip', 'class')).includes('on') && !page.url().includes('day='));
  await tap();
  await page.waitForTimeout(1200);
  check('Second tap opens the day', page.url().includes('day='));
  await open('client-dashboard');
  check('10 table cells are labelled cards', await page.evaluate(() => getComputedStyle(document.querySelector('.tbl thead')).display === 'none' && !!document.querySelector('.tbl td:not(.pick)').dataset.l));
  await page.setViewportSize({ width: 1280, height: 850 });
  check('Console is clean', problems.length === 0, problems.slice(0, 5).join(' | '));
  return { passed: results.filter((r) => r.startsWith('PASS')).length, failed: results.filter((r) => r.startsWith('FAIL')) };
}
