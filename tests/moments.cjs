const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.DASHBOARD_TEST_PLAYWRIGHT || 'playwright');
const { startTestServer } = require('./browser-server.cjs');
const { unlockVault, seal } = require('../static/moments.js');

(async () => {
  const fixture = await startTestServer();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] }).catch(async error => {
    await fixture.close();
    throw error;
  });
  try {
    const desktop = await browser.newPage({ timezoneId: 'Asia/Shanghai' });
    const phone = await browser.newPage({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Shanghai' });
    const password = 'fixture-unlock-2026';
    const title = '模拟纪念日';
    const body = '一起经历的一段测试记录';
    const detail = '想记住的测试细节';
    const recent = '本月的模拟记录';
    const earlierDay = '2026-10-17';
    const recentDay = '2026-11-02';
    const today = '2026-11-20';
    const errors = [];
    for (const page of [desktop, phone]) {
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-11-20T12:00:00+08:00'));
    }
    const idle = page => page.waitForFunction(() => syncClient?.ready && !syncClient.localWrites && !syncClient.localRunning);
    const day = (page, date) => page.locator(`[data-moment-day="${date}"]`);
    const marks = page => page.locator('.moment-day.has-records');
    const waitCount = (page, date, count) => page.locator(`[data-moment-day="${date}"][data-moment-count="${count}"]`).waitFor();
    const edit = page => page.locator('#momentEditor');
    const close = page => page.locator('#modalClose').click();

    await desktop.goto(fixture.url);
    await idle(desktop);
    await desktop.locator('#nav [data-view=moments]').click();
    await desktop.locator('#momentUnlock input[name=password]').fill(password);
    await desktop.locator('#momentUnlock input[name=confirmation]').fill(password);
    await desktop.locator('#momentUnlock button').click();
    await day(desktop, today).waitFor();
    assert.equal(await day(desktop, today).getAttribute('aria-current'), 'date');
    assert.equal(await desktop.locator('.moment-calendar-grid > :first-child').getAttribute('aria-hidden'), 'true');
    await desktop.locator('#momentPrevMonth').click();
    await day(desktop, earlierDay).click();
    const editor = edit(desktop);
    assert.equal(await editor.locator('[name=date]').inputValue(), earlierDay);
    assert.equal(await editor.locator('[name=kind]').count(), 0);
    await editor.locator('[name=title]').fill(title);
    await editor.locator('[name=body]').fill(body);
    await editor.locator('[name=tags]').fill('纪念，旅行');
    await editor.locator('[name=tags]').press('Enter');
    assert.equal(await editor.locator('[data-remove-tag]').count(), 2);
    await editor.locator('[name=favorite]').check();
    const photo = await desktop.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 24;
      const context = canvas.getContext('2d');
      context.fillStyle = '#eaacb2';
      context.fillRect(0, 0, 32, 24);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const fileInput = editor.locator('[name=files]');
    assert(await fileInput.evaluate(el => el.multiple));
    const documentName = '示例附件.pdf';
    const documentBytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]);
    await fileInput.setInputFiles([
      { name: '一.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') },
      { name: '二.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') },
      { name: documentName, mimeType: 'application/pdf', buffer: documentBytes }
    ]);
    await editor.getByRole('button', { name: '移除 ' + documentName }).waitFor();
    assert.equal(await editor.locator('.moment-file-thumbnail').count(), 2);
    const legacyPhoto = await editor.locator('.moment-file-thumbnail').first().getAttribute('src');
    const textFile = { name: '后续添加.txt', mimeType: 'text/plain', buffer: Buffer.from('临时附件内容') };
    await fileInput.setInputFiles(textFile);
    await editor.getByRole('button', { name: '移除 ' + textFile.name }).click();
    assert.equal(await editor.locator('#momentFileList li').count(), 3);
    await fileInput.setInputFiles(Array.from({ length: 6 }, (_, i) => ({ ...textFile, name: `附件${i}.txt` })));
    await editor.locator('#momentFileError').waitFor();
    assert.match(await editor.locator('#momentFileError').textContent(), /最多 8 个/);
    await fileInput.setInputFiles({ ...textFile, name: '单个太大.txt', buffer: Buffer.alloc(1024 * 1024 + 1) });
    await editor.locator('#momentFileError').waitFor();
    assert.match(await editor.locator('#momentFileError').textContent(), /单个文件不能超过/);
    await fileInput.setInputFiles([
      { ...textFile, name: '大文件一.txt', buffer: Buffer.alloc(600 * 1024) },
      { ...textFile, name: '大文件二.txt', buffer: Buffer.alloc(500 * 1024) }
    ]);
    await editor.locator('#momentFileError').waitFor();
    assert.match(await editor.locator('#momentFileError').textContent(), /附件合计不能超过/);
    assert.equal(await editor.locator('#momentFileList li').count(), 3);
    await editor.locator('button[type=submit]').click();
    await waitCount(desktop, earlierDay, 1);
    assert.equal(await day(desktop, earlierDay).locator('.moment-day-star').count(), 1);
    assert.equal(await desktop.locator('#view-moments').getByText(title, { exact: true }).count(), 0);

    await day(desktop, earlierDay).click();
    assert.equal(await desktop.locator('.moment-detail-photo').count(), 2);
    const [download] = await Promise.all([
      desktop.waitForEvent('download'),
      desktop.getByRole('button', { name: '下载 ' + documentName }).click()
    ]);
    assert.equal(download.suggestedFilename(), documentName);
    assert.deepEqual(fs.readFileSync(await download.path()), documentBytes);
    assert.equal(await desktop.locator('#modalTitle').textContent(), title);
    assert.match(await desktop.locator('#modalBody').textContent(), /纪念/);
    await desktop.clock.setFixedTime(new Date('2026-11-20T13:00:00+08:00'));
    await desktop.locator('#momentAddOnDay').click();
    assert.equal(await editor.locator('[name=date]').inputValue(), earlierDay);
    await editor.locator('[name=body]').fill(detail);
    await editor.locator('[name=tags]').fill('纪');
    assert.equal(await editor.locator('[data-add-tag]').count(), 1);
    await editor.locator('[data-add-tag="纪念"]').click();
    await editor.locator('[data-add-tag="旅行"]').click();
    await editor.locator('[data-remove-tag="旅行"]').click();
    assert.equal(await editor.locator('[data-remove-tag]').count(), 1);
    await editor.locator('[name=tags]').fill('喜好');
    await editor.locator('button[type=submit]').click();
    await waitCount(desktop, earlierDay, 2);
    await day(desktop, earlierDay).click();
    assert.match(await desktop.locator('.moment-body').textContent(), new RegExp(detail));
    await desktop.locator('#momentNextNote').click();
    assert.equal(await desktop.locator('#modalTitle').textContent(), title);
    assert(await desktop.locator('#momentNextNote').isDisabled());
    await desktop.locator('#momentPrevNote').click();
    assert.match(await desktop.locator('.moment-body').textContent(), new RegExp(detail));
    await close(desktop);

    await desktop.locator('#momentToday').click();
    assert.equal(await desktop.locator('#momentMonthLabel').textContent(), '2026 年 11 月');
    await day(desktop, recentDay).click();
    await editor.locator('[name=body]').fill(recent);
    await editor.locator('button[type=submit]').click();
    await waitCount(desktop, recentDay, 1);
    await desktop.locator('#momentTagFilter').selectOption('喜好');
    await waitCount(desktop, earlierDay, 1);
    assert.equal(await marks(desktop).count(), 1);
    await day(desktop, earlierDay).click();
    assert.match(await desktop.locator('.moment-body').textContent(), new RegExp(detail));
    assert.equal(await desktop.locator('#momentNextNote').count(), 0);
    await close(desktop);
    await desktop.locator('#momentClearFilters').click();
    await waitCount(desktop, earlierDay, 2);
    await desktop.locator('[data-moment-filter=favorite]').click();
    await waitCount(desktop, earlierDay, 1);
    await desktop.locator('#momentSearch').fill('旅行');
    assert.equal(await marks(desktop).count(), 1);
    await desktop.locator('#momentSearch').fill('no matches');
    assert.equal(await marks(desktop).count(), 0);
    await desktop.locator('#momentClearFilters').click();
    await desktop.locator('#momentMonthJump').selectOption('2026-11');
    await waitCount(desktop, recentDay, 1);
    await desktop.locator('#momentSearch').fill(title);
    await waitCount(desktop, earlierDay, 1);
    await desktop.locator('#momentClearFilters').click();
    await desktop.locator('#momentRandom').click();
    assert(await desktop.locator('.moment-body').isVisible());
    await close(desktop);

    // A version-1 note stored its single photo without an attachments field.
    const legacyDay = '2026-11-10';
    const [vaultName, vaultPacket] = await desktop.evaluate(() => Object.entries(state.db.settings).find(([key]) => key.startsWith('moments-vault-')));
    const key = await unlockVault(password, vaultName, vaultPacket);
    const noteName = 'moments-note-fixture-legacy-photo';
    const legacyPacket = await seal(key, noteName, vaultPacket.vault, {
      kind: 'together', date: legacyDay, title: '旧照片测试', body: '历史文字', tags: [], favorite: false,
      created: '2026-11-10T04:00:00Z', photo: legacyPhoto
    });
    await desktop.evaluate(async ({ noteName, legacyPacket }) => {
      state.db.settings[noteName] = legacyPacket;
      await syncClient.commit(state.db);
      await Moments.render();
    }, { noteName, legacyPacket });
    await desktop.locator('#momentMonthJump').selectOption('2026-11');
    await waitCount(desktop, legacyDay, 1);
    await day(desktop, legacyDay).click();
    assert.equal(await desktop.locator('.moment-detail-photo').getAttribute('src'), legacyPhoto);
    await desktop.locator('#momentEdit').click();
    await editor.locator('[name=body]').fill('编辑历史文字');
    await editor.locator('button[type=submit]').click();
    await desktop.locator('#modalOverlay').waitFor({ state: 'hidden' });
    await waitCount(desktop, legacyDay, 1);
    await day(desktop, legacyDay).click();
    assert.equal(await desktop.locator('.moment-detail-photo').getAttribute('src'), legacyPhoto);
    await close(desktop);
    const snapshot = await desktop.evaluate(() => JSON.stringify(syncClient.exportData()));
    for (const secret of [password, title, body, detail, recent, '纪念', '旅行', '喜好', 'data:image/jpeg', documentName, documentBytes.toString('base64'), '旧照片测试']) assert(!snapshot.includes(secret));
    assert(await desktop.evaluate(() => Object.values(state.db.settings).some(packet => packet?.version === 2)));
    await idle(desktop);

    await phone.goto(fixture.url);
    await idle(phone);
    await phone.locator('#bottomNav [data-view=moments]').click();
    assert.equal(await phone.locator('#momentUnlock').getAttribute('data-setup'), 'false');
    await phone.locator('#momentUnlock input[name=password]').fill('wrong');
    await phone.locator('#momentUnlock button').click();
    await phone.locator('#momentUnlock .moment-error').waitFor();
    assert.equal(await phone.locator('#momentCalendarGrid').count(), 0);
    await phone.locator('#momentUnlock input[name=password]').fill(password);
    await phone.locator('#momentUnlock button').click();
    await waitCount(phone, recentDay, 1);
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await phone.locator('#momentMonthJump').selectOption('2026-10');
    await waitCount(phone, earlierDay, 2);
    await day(phone, earlierDay).tap();
    await phone.locator('#momentNextNote').tap();
    await phone.locator('#momentEdit').tap();
    assert.equal(await edit(phone).locator('.moment-file-thumbnail').count(), 2);
    assert(await phone.locator('#modalBody').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await edit(phone).getByRole('button', { name: '移除 一.jpg' }).click();
    assert.equal(await edit(phone).locator('#momentFileList li').count(), 2);
    await edit(phone).locator('[data-add-tag="喜好"]').click();
    await edit(phone).locator('[name=body]').fill('修改后的测试内容');
    await phone.locator('#modalOverlay').tap({ position: { x: 4, y: 4 } });
    assert(await edit(phone).isVisible());
    assert.equal(await edit(phone).locator('[name=body]').inputValue(), '修改后的测试内容');
    await edit(phone).locator('button[type=submit]').click();
    await phone.locator('#modalOverlay').waitFor({ state: 'hidden' });
    await phone.locator('#bottomNav [data-view=finance]').click();
    await phone.locator('#bottomNav [data-view=moments]').click();
    assert.equal(await phone.locator('#momentCalendarGrid').count(), 0);
    assert.equal(await phone.locator('#momentUnlock').count(), 1);
    await phone.reload();
    await idle(phone);
    await phone.locator('#bottomNav [data-view=moments]').click();
    await phone.locator('#momentUnlock input[name=password]').fill(password);
    await phone.locator('#momentUnlock button').click();
    await waitCount(phone, recentDay, 1);
    await phone.locator('#momentTagFilter').selectOption('喜好');
    await waitCount(phone, earlierDay, 2);
    await day(phone, earlierDay).tap();
    await phone.locator('#momentNextNote').tap();
    assert.equal(await phone.locator('.moment-body').textContent(), '修改后的测试内容');
    assert.equal(await phone.locator('.moment-detail-photo').count(), 1);
    assert(await phone.getByRole('button', { name: '下载 ' + documentName }).isVisible());
    await close(phone);
    assert.equal(await phone.locator('#modalBody').textContent(), '');
    assert.deepEqual(errors, []);
    console.log('PASS Moments calendar, multi-file uploads and downloads, limits, legacy photos, encrypted backup, and mobile editing');
  } finally {
    await browser.close();
    await fixture.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
