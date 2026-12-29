// Standalone mobile-first regression. See README-shared.md for the two loopback servers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium, webkit} = require('playwright-core');

const url = new URL(process.env.URL || 'http://127.0.0.1:8000/?backend=jsonfile&db=http://127.0.0.1:8899/api.php');
const api = new URL(url.searchParams.get('db'));
assert.equal(url.searchParams.get('backend'), 'jsonfile');
for (const target of [url, api]) {
  assert(target.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(target.hostname), 'Use local servers only');
}
const useWebKit = process.env.ENGINE === 'webkit';
const output = path.resolve(process.env.SCREENSHOTS || '.qa/screenshots', useWebKit ? 'webkit' : 'chrome');
fs.mkdirSync(output, {recursive:true});
async function state() {
  const endpoint = new URL(api);
  endpoint.searchParams.set('op', 'state');
  const response = await fetch(endpoint, {redirect:'error'});
  assert(response.ok);
  return response.json();
}

const errors = [];
const host = (page, id) => page.locator('#' + id);
const nav = (page, name) => page.getByRole('navigation', {name:'主要分頁'}).getByRole('button', {name, exact:true});
const noDialog = page => page.waitForFunction(() => !overlayStack.length && !overlayHistoryPending && overlayRestoreY === null);
const saved = page => page.waitForFunction(() => sync.ready && sync.rev > 0 && !sync.busy && !sync.stage && !sync.queue.length && !sync.offline);
const card = (page, id) => page.locator(`#cards [data-card="${id}"]`);
const stop = (page, id) => page.locator(`#days .it[data-id="${id}"]`);
const shot = (page, name) => page.screenshot({path:path.join(output, name + '.png'), animations:'disabled'});

async function open(browser, width, height, first = false) {
  const context = await browser.newContext({
    viewport:{width, height}, isMobile:width < 700, hasTouch:width < 700,
    serviceWorkers:'block', locale:'zh-TW', reducedMotion:'reduce',
  });
  await context.route('**/*', route => {
    const request = route.request(), u = new URL(request.url());
    if ([url.origin, api.origin].includes(u.origin)) return route.continue();
    // Local copies of the existing CDN libraries can be used on a disconnected test machine.
    if (request.method() === 'GET' && ['unpkg.com','cdn.jsdelivr.net'].includes(u.hostname)) {
      const file = u.pathname.split('/').pop();
      if (['leaflet.js','leaflet.css','Sortable.min.js'].includes(file)) {
        const pkg = file.startsWith('leaflet') ? 'leaflet/dist' : 'sortablejs';
        const local = path.join(__dirname, '../.qa/node_modules', pkg, file);
        if (fs.existsSync(local)) return route.fulfill({path:local, headers:{'Access-Control-Allow-Origin':'*'}});
        return route.continue();
      }
    }
    if (request.method() !== 'GET' || u.hostname === 'trip.yi-jia-zi.com') errors.push(`External request to ${u.hostname}`);
    return route.abort();
  });
  if (!first) await context.addInitScript(() => localStorage.setItem('kyushuPlanner.me',
    JSON.stringify({id:'mobileuser01', nick:'這是一個很長的測試暱稱'})));
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url.href, {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => sync.ready);
  if (first) {
    await host(page, 'browseOnly').tap();
    await noDialog(page);
    await nav(page, '行程').tap();
    const snapshot = await page.evaluate(()=>JSON.stringify(planner.state));
    await host(page, 'addDay').tap();
    await host(page, 'browseOnly').tap();
    await noDialog(page);
    await stop(page,'dazaifu').locator('select').selectOption('down');
    await host(page, 'browseOnly').tap();
    await noDialog(page);
    assert.equal(await page.evaluate(()=>JSON.stringify(planner.state)),snapshot);
    assert.equal(await state(),null);
    await stop(page,'fukair').locator('[data-visit-time=arrival]').tap();
    await page.getByRole('textbox',{name:'請輸入你的暱稱'}).fill('小楊');
    await page.getByRole('button',{name:'確定',exact:true}).tap();
    await host(page, 'planArrival').waitFor();
    await host(page, 'scheduleCancel').tap();
    await noDialog(page);
    await nav(page, '清單').tap();
  }
  await saved(page);
  return page;
}
async function geometry(page, label, width) {
  const data = await page.evaluate(() => {
    const root = document.documentElement, header = document.querySelector('header');
    const visible = [...document.querySelectorAll('.pane.on,.modal.on .box,.detail-panel.on,header,.topbar,.card-actions,.day-head,.plan-meta,.search-row,.sheet-actions')].filter(n => n.clientWidth);
    return {width:innerWidth, content:root.scrollWidth, header:header.offsetHeight,
      overflow:visible.filter(n => n.scrollWidth > n.clientWidth + 2).map(n => n.id || n.className).slice(0,5)};
  });
  assert.equal(data.width, width, label);
  assert(data.header <= 80 && data.content <= width && !data.overflow.length, `${label} ${JSON.stringify(data)}`);
}
async function exercise(page) {
  const q = host(page, 'q');
  const input = (id, spotId) => card(page, spotId).locator(id);
  const original = await state();
  // Trip info and all filters are view state, with no shared writes.
  await host(page,'tripBtn').tap();
  await host(page,'flightDocsBtn').tap();
  await page.locator('#documents-flights[open] a').first().waitFor();
  await host(page,'documentsBack').tap();
  await host(page,'hotelDocsBtn').tap();
  await page.locator('#documents-lodging[open] a').first().waitFor();
  await host(page,'documentsBack').tap();
  await host(page,'tripClose').tap();
  await noDialog(page);
  await host(page, 'filterBtn').tap();
  await page.getByLabel('類型', {exact:true}).selectOption('餐廳');
  await page.locator('#tagChips [data-tag="拉麵"]').tap();
  await host(page,'filterApply').tap();
  await noDialog(page);
  assert.equal(await page.locator('#cards .card').count(),12);
  await q.fill('不存在的景點000000');
  await page.locator('#cards [data-reset]').tap();
  assert.equal(await page.locator('#cards .card').count(),123);
  assert.equal(await host(page,'onlySel').getAttribute('aria-pressed'),'false');
  await host(page,'onlySel').tap();
  assert.equal(await page.locator('#cards .card').count(),20);
  await host(page,'filterBtn').tap();
  await host(page,'clearF').tap();
  await host(page,'filterApply').tap();
  await noDialog(page);
  assert.equal(await host(page,'onlySel').getAttribute('aria-pressed'),'false');
  assert.deepEqual(await state(),original);
  // Search, vote, assign a specific day, remove and undo without losing the vote.
  await q.fill('福岡市動植物園');
  await input('[data-vote]', 'zoo').tap();
  await input('[data-wish="want"]', 'zoo').tap();
  await saved(page);
  assert.deepEqual((await state()).plan, original.plan);
  await input('[data-assign]', 'zoo').selectOption('1');
  await saved(page);
  assert((await state()).plan.days[1].items.includes('zoo'));
  await nav(page,'許願池').tap();
  const row = page.locator('.wish-row').filter({hasText:'福岡市動植物園'});
  assert.equal(await row.locator('select').inputValue(),'1');
  await row.locator('input[type="checkbox"]').uncheck();
  await saved(page);
  assert(!(await state()).plan.days[1].items.includes('zoo'));
  await page.locator('#toast [data-undo]').tap();
  await saved(page);
  assert((await state()).plan.days[1].items.includes('zoo'));
  assert.equal(await row.locator('select').inputValue(),'1');
  await row.locator('.wish-name').tap();
  await page.locator('#detailBody [data-wish="want"][aria-pressed=true]').tap();
  await host(page, 'detailClose').tap();
  await noDialog(page);
  await saved(page);
  await host(page,'browseWishes').tap();
  assert.equal(await q.inputValue(),'福岡市動植物園');
  await host(page,'clearQ').tap();
  await q.blur();
  await host(page,'poolSummary').tap();
  await page.locator('#dayNav [data-jump="-1"].on').waitFor();
  // Test the day-specific mobile picker, alternative to dragging, and undo for lost legs.
  await page.locator('#dayNav [data-jump="1"]').tap();
  await page.locator('#dayNav [data-jump="1"].on').waitFor();
  await page.locator('#days [data-pick="1"]').tap();
  await host(page,'pickerSearch').fill('福岡塔');
  await page.locator('#pickerRows [data-pick-id=tower]').tap();
  await noDialog(page);
  await saved(page);
  await stop(page,'tower').locator('select').selectOption('up');
  await saved(page);
  const before = (await state()).plan;
  assert.deepEqual(before.days[1].items.slice(-2),['tower','zoo']);
  const leg = page.locator('#days [data-leg-from=tower][data-leg-to=zoo]');
  await leg.tap();
  await host(page,'planMode').selectOption('bus');
  await host(page,'scheduleForm').getByRole('button',{name:'儲存'}).tap();
  await noDialog(page);
  await saved(page);
  const withBus = (await state()).plan;
  await stop(page,'tower').locator('select').selectOption('2');
  await saved(page);
  assert.match(await host(page,'toast').innerText(),/移除 1 段交通/);
  await page.locator('#toast [data-undo]').tap();
  await saved(page);
  assert.deepEqual((await state()).plan,withBus);
  assert.match(await leg.textContent(),/巴士/);
  // A route view must show just this day, plus the fixed hotel.
  await nav(page,'地圖').tap();
  await host(page, 'mapDay').selectOption(withBus.days[1].id);
  assert.deepEqual(await page.evaluate(()=>Object.keys(markers).sort()),['hotel',...withBus.days[1].items].sort());
  const stops = page.locator('#mapStops [data-map-stop]');
  assert.deepEqual(await stops.evaluateAll(rows=>rows.map(n=>n.dataset.mapStop)),withBus.days[1].items);
  // Some pins overlap at this zoom. Tapping their names must open each distinct popup.
  for (const id of ['dazaifu','yuenchi']) {
    await page.locator(`[data-map-stop="${id}"]`).tap();
    await page.locator(`#map .leaflet-popup [data-detail="${id}"]`).waitFor();
    assert.equal(await page.locator('#mapStops [aria-current]').getAttribute('data-map-stop'),id);
  }
  await host(page,'showAll').check();
  assert.equal(await host(page,'mapDay').inputValue(),'');
  assert(await host(page,'mapStops').isHidden());
  assert(await page.evaluate(()=>!!markers.lalaport));
  await host(page,'showAll').uncheck();
  await nav(page,'清單').tap();
  // Off-screen cards get their measured heights on first paint. Sample the reading
  // position at the actual tap, after any browser scrolling to reveal the control.
  await card(page,'marine').evaluate(n=>{
    n.scrollIntoView({block:'center'});
    n.addEventListener('click',()=>{
      window.readingPosition = [scrollY, n.getBoundingClientRect().top];
    },{capture:true,once:true});
  });
  await input('[data-show]','marine').tap();
  await page.locator('#map .leaflet-popup [data-detail="marine"]').waitFor();
  const [y,top] = await page.evaluate(()=>window.readingPosition);
  assert(y > 844);
  await nav(page,'清單').tap();
  await page.waitForFunction(y=>Math.abs(scrollY-y)<4,y);
  const after = await card(page,'marine').evaluate(n=>n.getBoundingClientRect().top);
  assert(Math.abs(after-top)<4,`Reading position changed from ${top} to ${after}`);
  await page.reload({waitUntil:'domcontentloaded'});
  await saved(page);
  assert.deepEqual((await state()).plan,withBus);
  await nav(page,'行程').tap();
  assert.match(await leg.textContent(),/巴士/);
  await exerciseDayAndCustom(page, withBus);
}

async function exerciseDayAndCustom(page, original) {
  // Add, rename and delete a day. Undo keeps its original ID for transport records.
  await host(page, 'addDay').tap();
  await saved(page);
  await page.locator('#dayNav [data-jump="6"][aria-current=location]').waitFor();
  const editLast = page.getByRole('button',{name:'編輯第 7 天'});
  await editLast.tap();
  await host(page,'dayName').fill('彈性備案');
  await page.getByRole('button',{name:'儲存名稱'}).tap();
  await noDialog(page);
  await saved(page);
  const renamed = (await state()).plan;
  assert.equal(renamed.days[6].label,'彈性備案');
  const deleteLast = async()=>{
    await editLast.tap();
    page.once('dialog',d=>d.accept());
    await host(page,'removeDay').tap();
    await noDialog(page);
    await saved(page);
    assert.deepEqual((await state()).plan,original);
  };
  await deleteLast();
  await page.locator('#toast [data-undo]').tap();
  await saved(page);
  assert.deepEqual((await state()).plan,renamed);
  await deleteLast();

  // A new place can be opened directly even when the current filter excludes it.
  await nav(page,'清單').tap();
  await host(page,'q').fill('太宰府');
  await host(page,'addCustomSpotBtn').tap();
  await host(page,'customZh').fill('測試休息站');
  await host(page,'customCat').selectOption('親子景點');
  await host(page,'customSubmit').tap();
  await noDialog(page);
  await page.locator('#toast [data-view-spot]').tap();
  await page.locator('#detailBody [data-custom-edit]').tap();
  await host(page,'customZh').fill('測試休息站二號');
  await host(page,'customSubmit').tap();
  await host(page,'detailClose').tap();
  await noDialog(page);
  await saved(page);
  const custom = Object.values((await state()).customs);
  assert.equal(custom.length,1);
  assert.equal(custom[0].zh,'測試休息站二號');
  assert.equal(await host(page,'q').inputValue(),'太宰府');
  await host(page,'clearQ').tap();
  await host(page,'onlyCustom').tap();
  assert.equal(await page.locator('#cards .card').count(),1);
  assert(await page.locator('#cards [data-show]').isDisabled());
  await page.locator('#cards .title-button').tap();
  page.once('dialog',d=>d.accept());
  await page.locator('#detailBody [data-custom-del]').tap();
  await noDialog(page);
  await saved(page);
  const end = await state();
  assert.equal(Object.keys(end.customs || {}).length,0);
  assert.deepEqual(end.plan,original);
}

async function checkViews(page, width, first) {
  await geometry(page,'list',width);
  const layout = await page.evaluate(() => {
    const navBar = document.querySelector('nav.tabs').getBoundingClientRect();
    const firstCard = document.querySelector('#cards .card').getBoundingClientRect();
    const notes = document.querySelector('.card .note').getBoundingClientRect();
    return {nav:navBar.top, bottom:navBar.bottom, height:innerHeight, first:firstCard.top,
      last:firstCard.bottom, noteHeight:notes.height};
  });
  if (width < 700) {
    assert(Math.abs(layout.bottom - layout.height) < 1,JSON.stringify(layout));
    assert(layout.first < 320 && layout.last < layout.nav && layout.noteHeight <= 48,JSON.stringify(layout));
  }
  await shot(page, `list-${width}`);
  await host(page,'addCustomSpotBtn').click();
  await host(page,'customSubmit').waitFor();
  await geometry(page,'custom',width);
  assert(await host(page,'customSubmit').evaluate(n => n.getBoundingClientRect().bottom <= innerHeight));
  await host(page,'customClose').click();
  await noDialog(page);
  await nav(page, '行程').click();
  await geometry(page,'days',width);
  await shot(page, `plan-${width}`);
  await page.locator('#dayNav [data-jump="1"]').click();
  await page.locator('#dayNav [data-jump="1"].on').waitFor();
  await page.locator('[data-pick="1"]').click();
  await host(page, 'pickerSearch').waitFor();
  await geometry(page, 'picker',width);
  await host(page,'pickerClose').click();
  await noDialog(page);
  await nav(page,'地圖').click();
  await geometry(page,'map',width);
  const mapBottom = await host(page,'map').evaluate(n=>n.getBoundingClientRect().bottom);
  assert(Math.abs(mapBottom - (width<700 ? layout.nav : layout.height)) < 2, 'Map covered by navigation');
  await nav(page,'許願池').click();
  await geometry(page,'wishes',width);
  await nav(page,'清單').click();
  if (first) await exercise(page);
  assert.deepEqual(errors,[]);
  console.log(`PASS ${width}px ${useWebKit?'WebKit':'Chrome'}: layout, top and bottom safe controls`+(first?', browse first, trip documents, filters, wishes, dates, sorting, undo, route stops, position, reload, day edits and custom places':''));
}
(async()=>{
  assert.equal(await state(),null,'Use a fresh isolated API data directory');
  const browser = await (useWebKit ? webkit.launch({headless:true}) : chromium.launch({headless:true,executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'}));
  try {
    for (const [width,height] of [[390,844],[320,740],[430,932],[1366,900]]) {
      const page = await open(browser,width,height,width===390);
      try {
        await checkViews(page,width,width===390);
      } catch(error) {
        await shot(page,`failure-${width}`);
        throw error;
      } finally {await page.context().close();}
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
