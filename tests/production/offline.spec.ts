import { rm } from 'node:fs/promises';
import { chromium, expect, test } from '@playwright/test';

test('production shell restores an OPFS slot after closing and reopening offline', async ({
  browserName,
}, testInfo) => {
  expect(browserName).toBe('chromium');
  const profile = testInfo.outputPath('browser-profile');
  const options = { channel: process.env.PWA_BROWSER_CHANNEL || undefined, baseURL: 'http://127.0.0.1:4187' };
  let context = await chromium.launchPersistentContext(profile, options);
  try {
    const page = await context.newPage();
    await context.route(/^https?:\/\//, route =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.goto('/');
    await page.getByRole('button', { name: '点击开始' }).click();
    await page.getByRole('button', { name: '开始新游戏' }).click();
    await page.getByLabel('角色姓名').fill('离线验收角色');
    await page.getByRole('button', { name: '下一步' }).click();
    await page.getByRole('button', { name: '下一步' }).click();
    await page.getByRole('button', { name: '确认并开始游戏' }).click();
    await expect(page.getByRole('textbox', { name: '故事输入框' })).toBeVisible();
    await page.getByRole('button', { name: '存档', exact: true }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出完整备份' }).click();
    const backup = await (await downloading).path();
    if (!backup) throw new Error('Missing exported backup');
    await page.locator('#save-import-file').setInputFiles(backup);
    await page.locator('#save-import-full-backup').click();
    const slot = page.locator('.save-export-view__slot');
    await expect(slot).toHaveCount(1);
    await slot.getByRole('button', { name: '重命名' }).click();
    await slot.getByRole('textbox').fill('离线验收槽位');
    await slot.getByRole('button', { name: '确认' }).click();
    await expect(slot.getByRole('heading')).toContainText('离线验收槽位');
    expect(
      await page.evaluate(async () => {
        const root = await navigator.storage.getDirectory();
        return (await root.getFileHandle('magicalgirl-sh.sqlite3')).kind;
      }),
    ).toBe('file');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    const cached = await page.evaluate(async () => {
      const requests = await Promise.all((await caches.keys()).map(async key => (await caches.open(key)).keys()));
      return requests.flat().map(request => request.url);
    });
    expect(cached.some(url => url.endsWith('.wasm'))).toBe(true);
    expect(cached.filter(url => /\.(mp3|ogg|wav|m4a|aac|flac)(\?|$)/i.test(url))).toEqual([]);
    const cdp = await context.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    expect(manifest.url).toContain('manifest');
    expect(manifest.errors).toEqual([]);
    const installability = await cdp.send('Page.getInstallabilityErrors');
    expect(installability.installabilityErrors).toEqual([]);
    await context.close();
    context = await chromium.launchPersistentContext(profile, { ...options, offline: true });
    await context.route(/^https?:\/\//, route =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    const offline = await context.newPage();
    await offline.goto('/');
    await offline.getByRole('button', { name: '点击开始' }).click();
    expect(await offline.evaluate(() => window.crossOriginIsolated)).toBe(true);
    await expect(offline.getByRole('alert').filter({ hasText: '临时存储模式' })).toHaveCount(0);
    await expect(offline.getByRole("status")).toContainText("离线资源已就绪");
    await offline.screenshot({ path: testInfo.outputPath('offline-title.png') });
    await offline.getByRole('button', { name: '载入存档' }).click();
    const restored = offline.locator('.save-export-view__slot');
    await expect(restored.getByRole('heading')).toContainText('离线验收槽位');
    await restored.getByRole('button', { name: '恢复此槽位' }).click();
    await offline.getByRole('dialog', { name: '确认' }).getByRole('button', { name: '确定', exact: true }).click();
    await expect(offline.getByRole('textbox', { name: '故事输入框' })).toBeVisible();
    await expect(offline.getByText('离线验收角色', { exact: true }).first()).toBeVisible();
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});

