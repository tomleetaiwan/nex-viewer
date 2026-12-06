import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import os from 'node:os';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, Page } from 'playwright-core';

const appUrl = new URL('../../dist/nex-viewer.html', import.meta.url).href;
const sample = fileURLToPath(new URL('../../2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex', import.meta.url));
const results = new URL('../../test-results/', import.meta.url);
let browser: Browser;
beforeEach(async () => {
  await mkdir(results, { recursive: true });
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? 'msedge',
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {})
  });
});
afterEach(async () => { await browser?.close(); });

async function open(locale = 'en-US', theme: 'light' | 'dark' = 'light'): Promise<{ context: BrowserContext; page: Page; requests: string[] }> {
  const context = await browser.newContext({ locale, offline: true, acceptDownloads: true, colorScheme: theme, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const requests: string[] = [];
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  page.on('pageerror', error => assert.fail(error.message));
  await page.goto(appUrl);
  return { context, page, requests };
}
async function settled(page: Page): Promise<void> {
  await page.locator('#app[aria-busy="false"]').waitFor();
}
async function upload(page: Page, source: string, name = 'test.nex'): Promise<void> {
  await page.locator('#file').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) });
  await settled(page);
}
async function sampleLoad(page: Page): Promise<void> {
  await page.locator('#file').setInputFiles(sample);
  await settled(page);
  assert.equal(await page.locator('td').count(), 1160);
}

test('difference display preserves bilingual selections and exports in both orientations', async () => {
  const source = '#NEXUS BEGIN DATA; DIMENSIONS NTAX=3 NCHAR=4; MATRIX a 000? b 011- c 101?; END;';
  for (const locale of ['en-US', 'zh-TW']) {
    const { context, page, requests } = await open(locale);
    try {
      const toggle = page.locator('#differences-only');
      assert.equal(await toggle.isDisabled(), true);
      assert.equal(await toggle.innerText(), locale === 'en-US' ? 'Show differing characters only' : '僅顯示差異特徵');
      await upload(page, source);
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      const original = await page.locator('#table').innerHTML();
      await page.locator('#taxa-list input[data-id="2"]').uncheck();
      await page.locator('#characters-list input[data-id="1"]').uncheck();
      await toggle.click();
      await settled(page);
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('tbody tr').count(), 3);
      assert.equal(await page.locator('td').count(), 9);
      assert.equal(await page.locator('#pending').isVisible(), true);
      assert.equal(await page.locator('#taxa-list input:checked').count(), 2);
      assert.equal(await page.locator('#characters-list input:checked').count(), 3);
      assert.equal(await page.locator('#matrix-count').innerText(), locale === 'en-US' ? '3 taxa · 3 characters' : '3 個物種 · 3 個特徵');
      const html = await download(page, 'html', `differences-${locale}.html`);
      assert.equal((html.match(/<td /g) ?? []).length, 12);
      await toggle.click();
      await settled(page);
      assert.equal(await page.locator('#table').innerHTML(), original);
      await toggle.click();
      await settled(page);
      await page.locator('#apply').click();
      await settled(page);
      assert.equal(await page.locator('#pending').isVisible(), false);
      assert.equal(await page.locator('td').count(), 2);
      assert.match(await page.locator('tbody th').innerText(), /^3\./);
      const cells = await page.locator('td').allTextContents();
      await page.locator('#transpose').check();
      await settled(page);
      assert.equal(await page.locator('tbody tr').count(), 2);
      assert.equal(await page.locator('thead th').count(), 2);
      assert.deepEqual(await page.locator('td').allTextContents(), cells);
      const md = await download(page, 'md', `differences-${locale}.md`);
      assert.equal(md.split('\n').filter(line => line.startsWith('|'))[0].split('|').length, 6);
      assert.equal(md.split('\n').filter(line => line.startsWith('|')).length, 4);
      await page.locator('#taxa-list input[data-id="1"]').uncheck();
      await page.locator('#apply').click();
      await settled(page);
      assert.equal(await page.locator('table').count(), 0);
      assert.match(await page.locator('#table').innerText(), locale === 'en-US' ? /No differing characters/ : /沒有差異特徵/);
      assert.equal(await page.locator('#export-html').isEnabled(), true);
      await upload(page, '#NEXUS BEGIN DATA; DIMENSIONS NTAX=1 NCHAR=2; MATRIX a 0; END;', 'bad.nex');
      assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
      await toggle.click();
      await settled(page);
      assert.equal(await page.locator('td').count(), 3);
      await toggle.click();
      await settled(page);
      await upload(page, source);
      assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('td').count(), 12);
      assert.deepEqual(requests, []);
    } finally { await context.close(); }
  }
});

test('matrix focus expands the viewport and restores bilingual controls without changing data', async () => {
  for (const locale of ['en-US', 'zh-TW']) {
    const { context, page, requests } = await open(locale);
    try {
      assert.equal(await page.locator('#app-header').count(), 0);
      assert.equal(await page.locator('#viewer > :first-child').getAttribute('id'), 'file-controls');
      const toggle = page.locator('#matrix-focus');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await toggle.click();
      assert.equal(await page.locator('#file-controls').isVisible(), false);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#file-controls').isVisible(), true);
      await sampleLoad(page);
      for (const width of [1440, 640]) {
        await page.setViewportSize({ width, height: 900 });
        for (const transpose of [false, true]) {
          await page.locator('#transpose').setChecked(transpose);
          await settled(page);
          await page.locator('[data-filter="taxa"][data-action="clear"]').click();
          await page.locator('#taxa-list label').filter({ hasText: /calyptaulax/i }).locator('input').check();
          await page.locator('[data-filter="characters"][data-action="clear"]').click();
          for (const id of [0, 6, 31]) await page.locator(`#characters-list input[data-id="${id}"]`).check();
          assert.equal(await page.locator('#pending').isVisible(), true);
          const before = {
            warnings: await page.locator('#warnings').textContent(),
            table: await page.locator('#table').innerHTML(),
            message: await page.locator('#message').innerText()
          };
          const tableNode = await page.locator('#table table').elementHandle();
          assert.ok(tableNode);
          await toggle.focus();
          await page.keyboard.press('Enter');
          assert.equal(await toggle.innerText(), locale === 'en-US' ? 'Show controls' : '顯示控制項');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          for (const selector of ['#file-controls', '#message', '#summary', '#filters', '#matrix-actions', '#matrix-legend']) {
            assert.equal(await page.locator(selector).isVisible(), false, `${selector} is collapsed`);
          }
          const dimensions = await page.evaluate(() => {
            const table = document.getElementById('table')!.getBoundingClientRect();
            const card = document.querySelector('.matrix-card')!.getBoundingClientRect();
            return { width: card.width / innerWidth, height: table.height / innerHeight, bottom: card.bottom, viewport: innerHeight };
          });
          assert.ok(dimensions.width >= .95, `${width}: matrix occupies at least 95% of width`);
          assert.ok(dimensions.height >= .75, `${width}: table occupies at least 75% of height`);
          assert.ok(dimensions.bottom <= dimensions.viewport, 'restore button and table stay within viewport');
          assert.equal(await tableNode.evaluate(node => node === document.querySelector('#table table')), true);
          for (let i = 0; i < 4; i++) {
            await page.keyboard.press('Tab');
            assert.equal(await page.evaluate(() =>
              document.activeElement?.closest('.collapsible-ui') === null), true);
          }
          if (width === 1440 && !transpose) await page.screenshot({
            path: fileURLToPath(new URL(`matrix-focus-${locale}.png`, results))
          });
          if (transpose) {
            await page.keyboard.press('Escape');
          } else {
            await toggle.click();
          }
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await toggle.innerText(), locale === 'en-US' ? 'Maximize matrix' : '最大化矩陣');
          assert.equal(await page.locator('#filters').isVisible(), true);
          assert.equal(await page.locator('#file-controls').isVisible(), true);
          assert.equal(await page.locator('#matrix-actions').isVisible(), true);
          assert.equal(await page.locator('#message').innerText(), before.message);
          assert.equal(await page.locator('#warnings').textContent(), before.warnings);
          assert.equal(await page.locator('#table').innerHTML(), before.table);
          assert.equal(await page.locator('#taxa-list input:checked').count(), 1);
          assert.equal(await page.locator('#characters-list input:checked').count(), 3);
          assert.equal(await page.locator('#pending').isVisible(), true);
          assert.equal(await page.locator('#transpose').isChecked(), transpose);
          assert.equal(await page.locator('td').count(), 1160);
          await tableNode.dispose();
        }
      }
      const html = await download(page, 'html', `focus-restored-${locale}.html`);
      assert.equal((html.match(/<td /g) ?? []).length, 1160);
      assert.doesNotMatch(html, /id="matrix-focus"/);
      await toggle.click();
      await upload(page, '#NEXUS BEGIN DATA; DIMENSIONS NTAX=1 NCHAR=2; MATRIX a 0; END;', 'bad.nex');
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#message.error').isVisible(), true);
      assert.equal(await page.locator('td').count(), 1160);
      assert.deepEqual(requests, []);
    } finally { await context.close(); }
  }
});

test('green controls remain legible on hover and focus in both themes', async () => {
  for (const theme of ['light', 'dark'] as const) {
    const { context, page } = await open('en-US', theme);
    try {
      await sampleLoad(page);
      const button = page.locator('#apply');
      const checkbox = page.locator('#transpose');
      for (const hover of [false, true]) {
        if (hover) await button.hover();
        await button.focus();
        const colors = await button.evaluate(node => {
          const style = getComputedStyle(node);
          const channels = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
          const bg = channels(style.backgroundColor), fg = channels(style.color);
          const luminance = (rgb: number[]) => rgb.map(c => c / 255).map(c =>
            c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
            .reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
          const a = luminance(bg), b = luminance(fg);
          return { bg, outline: channels(style.outlineColor), contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
        });
        for (const rgb of [colors.bg, colors.outline]) assert.ok(rgb[1] > rgb[0] && rgb[1] > rgb[2], `${theme}: green control`);
        assert.ok(colors.contrast >= 4.5, `${theme}: button contrast ${colors.contrast}`);
      }
      const accent = await checkbox.evaluate(node => getComputedStyle(node).accentColor);
      const rgb = accent.match(/\d+/g)!.map(Number);
      assert.ok(rgb[1] > rgb[0] && rgb[1] > rgb[2], `${theme}: green checkbox`);
    } finally { await context.close(); }
  }
});

async function download(page: Page, extension: 'html' | 'md', name: string): Promise<string> {
  const event = page.waitForEvent('download');
  await page.locator(`#export-${extension}`).click();
  const file = await event;
  assert.ok(file.suggestedFilename().endsWith(`.${extension}`));
  const path = fileURLToPath(new URL(name, results));
  await file.saveAs(path);
  await settled(page);
  return readFile(path, 'utf8');
}

for (const locale of ['en-US', 'zh-TW']) {
  test(`offline workflow, selection, transposition and exports (${locale})`, async () => {
    const { context, page, requests } = await open(locale);
    try {
      assert.equal(await page.locator('#file').getAttribute('accept'), '.nex,.nexus');
      await sampleLoad(page);
      assert.equal(await page.locator('html').getAttribute('lang'), locale === 'en-US' ? 'en' : 'zh-Hant');
      assert.equal(await page.locator('#taxa-list input:checked').count(), 29);
      assert.equal(await page.locator('#characters-list input:checked').count(), 40);
      assert.equal(await page.locator('#pending').isVisible(), false);
      assert.equal(await page.locator('#filters input:not([type="checkbox"])').count(), 0);
      assert.equal(await page.locator('#use-range, #range-error, #taxa-results, #characters-results').count(), 0);
      for (const [kind, total] of [['taxa', 29], ['characters', 40]] as const) {
        assert.equal(await page.locator(`[data-filter="${kind}"]`).count(), 2);
        const all = page.locator(`[data-filter="${kind}"][data-action="select-all"]`);
        assert.equal(await all.innerText(), locale === 'en-US' ? 'Select all' : '全選');
        await page.locator(`[data-filter="${kind}"][data-action="clear"]`).click();
        assert.equal(await page.locator(`#${kind}-list input:checked`).count(), 0);
        assert.equal(await page.locator(`#${kind}-list input`).count(), total);
        const first = page.locator(`#${kind}-list input`).first();
        await first.check();
        assert.equal(await page.locator(`#${kind}-list input:checked`).count(), 1);
        await first.uncheck();
        assert.equal(await page.locator(`#${kind}-list input:checked`).count(), 0);
        await all.click();
        assert.equal(await page.locator(`#${kind}-list input:checked`).count(), total);
      }
      assert.equal(await page.locator('#pending').isVisible(), false);
      assert.equal(await page.locator('td').first().innerText(), '1： 56.0-60.9%');
      await page.locator('[data-filter="taxa"][data-action="clear"]').click();
      for (const name of [/calyptaulax/i, /Acernaspis/]) {
        await page.locator('#taxa-list label').filter({ hasText: name }).locator('input').check();
      }
      assert.equal(await page.locator('#taxa-list input:checked').count(), 2);
      await page.locator('[data-filter="characters"][data-action="clear"]').click();
      for (const id of [0, 6, 31]) await page.locator(`#characters-list input[data-id="${id}"]`).check();
      assert.equal(await page.locator('#pending').isVisible(), true);
      assert.equal(await page.locator('td').count(), 1160);
      // Exports use the last applied selection even with pending changes.
      const beforeApply = await download(page, 'md', `pending-${locale}.md`);
      assert.equal(beforeApply.split('\n').filter(line => line.startsWith('|')).length, 42);
      await page.locator('#apply').click();
      await settled(page);
      assert.equal(await page.locator('td').count(), 6);
      const original = await page.locator('tbody tr').evaluateAll(rows => rows.map(row =>
        [...row.querySelectorAll('td')].map(cell => ({ text: cell.textContent, bg: getComputedStyle(cell).backgroundColor }))));
      await page.locator('#transpose').check();
      await settled(page);
      assert.equal(await page.locator('thead th').first().innerText(), locale === 'en-US' ? 'Taxon' : '物種');
      assert.equal(await page.locator('tbody tr').count(), 2);
      const transpose = await page.locator('tbody tr').evaluateAll(rows => rows.map(row =>
        [...row.querySelectorAll('td')].map(cell => ({ text: cell.textContent, bg: getComputedStyle(cell).backgroundColor }))));
      original.forEach((row, i) => row.forEach((cell, j) => assert.deepEqual(cell, transpose[j][i])));
      const html = await download(page, 'html', `result-${locale}.html`);
      const md = await download(page, 'md', `result-${locale}.md`);
      assert.equal((html.match(/<td /g) ?? []).length, 6);
      assert.equal(md.split('\n').filter(line => line.startsWith('|')).length, 4);
      assert.match(html, locale === 'en-US' ? /lang="en"/ : /lang="zh-Hant"/);
      const exported = await context.newPage();
      await exported.goto(new URL(`result-${locale}.html`, results).href);
      assert.equal(await exported.locator('td').count(), 6);
      assert.equal(await exported.locator('td').first().innerText(), transpose[0][0].text);
      await exported.close();
      await page.screenshot({ path: fileURLToPath(new URL(`viewer-${locale}.png`, results)), fullPage: true });
      const summary = await page.locator('#summary').innerText();
      await upload(page, '#NEXUS BEGIN DATA; DIMENSIONS NTAX=1 NCHAR=2; MATRIX a 0; END;', 'bad.nex');
      assert.equal(await page.locator('#message.error').count(), 1);
      assert.match(await page.locator('#message').innerText(), /bad.nex/);
      assert.equal(await page.locator('#summary').innerText(), summary);
      assert.equal(await page.locator('td').count(), 6);
      await page.locator('#file').setInputFiles({ name: 'invalid-utf8.nex', mimeType: 'text/plain', buffer: Buffer.from([0xc3, 0x28]) });
      await settled(page);
      assert.match(await page.locator('#message').innerText(), /UTF-8/);
      assert.equal(await page.locator('td').count(), 6);
      await page.locator('[data-filter="taxa"][data-action="clear"]').click();
      await page.locator('#apply').click();
      await settled(page);
      assert.equal(await page.locator('td').count(), 0);
      assert.equal(await page.locator('#export-html').isDisabled(), true);
      assert.deepEqual(requests, []);
    } finally { await context.close(); }
  });
}

test('hostile source text stays literal and compound colors survive filtering in both themes', async () => {
  const source = `#NEXUS BEGIN DATA; DIMENSIONS NTAX=6 NCHAR=2; FORMAT SYMBOLS="01";
    CHARLABELS '<img src=x onerror=alert(1)>|_*' second;
    STATELABELS 1 '<script>alert(1)</script>&' 'one', 2 'line
two <br>' 'other';
    MATRIX
    'a|<b>' (01)0
    b (10)1
    c {01}0
    d ?1
    e -0
    f 10
    ; END;`;
  for (const theme of ['light', 'dark'] as const) {
    const { context, page, requests } = await open('en-US', theme);
    try {
      await upload(page, source, '<test>.nex');
      assert.equal(await page.locator('td').count(), 12);
      assert.equal(await page.locator('#table img, #table script, #table b').count(), 0);
      const cells = page.locator('tbody tr').first().locator('td');
      const backgrounds = await cells.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor));
      assert.equal(backgrounds[0], backgrounds[1]);
      assert.equal(new Set(backgrounds).size, 5);
      const minContrast = await page.locator('td').evaluateAll(nodes => {
        function luminance(channels: number[]): number {
          const [r, g, b] = channels.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
          return .2126 * r + .7152 * g + .0722 * b;
        }
        const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
        canvas.width = canvas.height = 1;
        function color(value: string): number[] {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = value; ctx.fillRect(0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(c => c / 255);
        }
        return Math.min(...nodes.map(node => {
          const style = getComputedStyle(node);
          const first = luminance(color(style.color)), second = luminance(color(style.backgroundColor));
          return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
        }));
      });
      assert.ok(minContrast >= 4.5, `${theme}: contrast ${minContrast}`);
      const before = backgrounds[0];
      await page.locator('[data-filter="taxa"][data-action="clear"]').click();
      await page.locator('#taxa-list input').first().check();
      await page.locator('#apply').click();
      await settled(page);
      assert.equal(await page.locator('td').first().evaluate(node => getComputedStyle(node).backgroundColor), before);
      const html = await download(page, 'html', `literal-${theme}.html`);
      const md = await download(page, 'md', `literal-${theme}.md`);
      assert.match(html, /&lt;img/);
      assert.match(html, /line<br>two &lt;br&gt;/);
      assert.match(md, /&#124;/);
      assert.doesNotMatch(md, /<img|<script>alert/);
      assert.deepEqual(requests, []);
    } finally { await context.close(); }
  }
});

test('keyboard checkbox selection workflow', async () => {
  const { context, page } = await open();
  async function tabTo(selector: string): Promise<void> {
    for (let i = 0; i < 250; i++) {
      if (await page.locator(selector).first().evaluate(node => node === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    assert.fail(`Tab navigation did not reach ${selector}`);
  }
  try {
    await sampleLoad(page);
    await tabTo('[data-filter="taxa"][data-action="clear"]');
    await page.keyboard.press('Enter');
    await tabTo('#taxa-list input');
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await tabTo('[data-filter="characters"][data-action="clear"]');
    await page.keyboard.press('Enter');
    for (const id of [0, 6, 31]) {
      await tabTo(`#characters-list input[data-id="${id}"]`);
      await page.keyboard.press('Space');
    }
    assert.equal(await page.locator('#characters-list input:checked').count(), 3);
    await tabTo('#apply');
    await page.keyboard.press('Enter');
    await settled(page);
    assert.equal(await page.locator('td').count(), 6);
    await tabTo('#transpose');
    await page.keyboard.press('Space');
    await settled(page);
    assert.equal(await page.locator('tbody tr').count(), 2);
    await tabTo('#export-html');
    const event = page.waitForEvent('download');
    await page.keyboard.press('Enter');
    const file = await event;
    assert.match(file.suggestedFilename(), /-transposed.html$/);
    await file.path();
  } finally { await context.close(); }
});

test('measured sample and 200 × 200 matrix thresholds over five runs', { timeout: 180000 }, async () => {
  const { context, page, requests } = await open();
  const description = 'A'.repeat(100);
  const source = `#NEXUS BEGIN DATA; DIMENSIONS NTAX=200 NCHAR=200; FORMAT SYMBOLS="01";
    CHARLABELS ${Array.from({ length: 200 }, (_, c) => `'Character ${c + 1}'`).join(' ')};
    STATELABELS ${Array.from({ length: 200 }, (_, c) => `${c + 1} '${description}' '${description}'`).join(',')};
    MATRIX\n${Array.from({ length: 200 }, (_, taxon) => `'Taxon ${taxon + 1}' ${Array.from({ length: 200 }, (_, c) => (c + taxon) % 2).join('')}`).join('\n')}
    ; END;`;
  const timings: Record<string, number[]> = { sample: [], load: [], apply: [], transpose: [], html: [], markdown: [] };
  const time = async (name: string, action: () => Promise<unknown>) => {
    const start = performance.now(); await action(); timings[name].push(Math.round(performance.now() - start));
  };
  try {
    for (let run = 0; run < 5; run++) {
      await time('sample', () => sampleLoad(page));
      await time('load', () => upload(page, source, 'benchmark.nex'));
      assert.equal(await page.locator('td').count(), 40000);
      await page.locator('#taxa-list input').last().uncheck();
      await time('apply', async () => { await page.locator('#apply').click(); await settled(page); });
      assert.equal(await page.locator('td').count(), 39800);
      await page.locator('#taxa-list input').last().check();
      await page.locator('#apply').click();
      await settled(page);
      await time('transpose', async () => { await page.locator('#transpose').check(); await settled(page); });
      const last = page.locator('tbody tr').last().locator('td').last();
      await last.scrollIntoViewIfNeeded();
      await page.waitForFunction(() => {
        const node = document.querySelector('tbody tr:last-child td:last-child');
        return node instanceof HTMLElement && node.innerText.length > 0;
      }, undefined, { timeout: 5000 });
      assert.equal(await last.innerText(), `0： ${description}`);
      const positions = await page.evaluate(() => {
        const area = document.getElementById('table')!.getBoundingClientRect();
        const header = document.querySelector('thead')!.getBoundingClientRect();
        const title = document.querySelector('tbody tr:last-child th')!.getBoundingClientRect();
        return { area: { x: area.x, y: area.y }, headerY: header.y, titleX: title.x };
      });
      assert.ok(Math.abs(positions.titleX - positions.area.x) <= 2, 'row header remains pinned horizontally');
      assert.ok(Math.abs(positions.headerY - positions.area.y) <= 2, 'column header remains pinned vertically');
      await time('html', async () => {
        const result = await download(page, 'html', 'benchmark.html');
        assert.equal((result.match(/<td /g) ?? []).length, 40000);
      });
      await time('markdown', async () => {
        const result = await download(page, 'md', 'benchmark.md');
        assert.equal(result.split('\n').filter(line => line.startsWith('|')).length, 202);
      });
    }
    const report = { platform: os.platform(), release: os.release(), cpus: os.cpus().length, memoryGB: Math.round(os.totalmem() / 1024 ** 3), browser: browser.version(), timings };
    await writeFile(new URL('performance.json', results), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    const limits = { sample: 2000, load: 5000, apply: 2000, transpose: 2000, html: 5000, markdown: 5000 };
    for (const [name, limit] of Object.entries(limits)) {
      assert.ok(timings[name].filter(ms => ms <= limit).length >= 4, `${name}: expected 4/5 under ${limit}ms, got ${timings[name]}`);
    }
    assert.deepEqual(requests, []);
  } finally { await context.close(); }
});
