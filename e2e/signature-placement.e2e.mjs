/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Real-browser proof of the click-to-place signature tool (`UI.setToolMode('signature')`).
 *
 * Standalone Playwright script (no test runner / no repo dependency): the repo has no e2e setup, so
 * `playwright` is installed on demand by whoever runs it. Needs the dev app served (the `?e2e=1`
 * query makes the demo expose the viewer instance as `window.__tsViewer`; the library has no hook).
 *
 *   npm run build:app && npx serve dist -l 4173         # or any static server over dist/
 *   npm i --no-save playwright && npx playwright install chromium
 *   BASE_URL=http://localhost:4173 SHOT=/tmp/pdfv-sig-shot.png node e2e/signature-placement.e2e.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOT = process.env.SHOT ?? 'signature-placement.png';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

try {
  await page.goto(`${BASE_URL}/?file=/TeamSync.pdf&e2e=1`);
  await page.waitForFunction(() => window.__tsViewer, null, { timeout: 30000 });
  await page.waitForSelector('#pdf-page-1 canvas', { timeout: 30000 });

  // The contract the TeamSync frontend relies on: arm the tool, listen for annotationChanged.
  await page.evaluate(() => {
    const v = window.__tsViewer;
    window.__events = [];
    v.on('annotationChanged', (evt) => {
      window.__events.push({
        action: evt.action,
        annotations: evt.annotations.map((a) => ({ ...a })),
      });
    });
    v.UI.setToolMode('signature');
  });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__tsViewer.UI.goToPage(2));
  await page.waitForSelector('#pdf-page-2 svg', { state: 'visible', timeout: 30000 });
  await page.waitForTimeout(800);

  const box = await page.locator('#pdf-page-2 svg').first().boundingBox();
  assert.ok(box && box.width > 100, 'page 2 overlay has a box');
  const click = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.5 };
  await page.mouse.click(click.x, click.y);

  // Dialog opens; draw a stroke on the pad.
  const pad = page.locator('div[style*="position: fixed"] canvas').last();
  await pad.waitFor({ state: 'visible', timeout: 10000 });
  const pb = await pad.boundingBox();
  await page.mouse.move(pb.x + 30, pb.y + pb.height * 0.6);
  await page.mouse.down();
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    await page.mouse.move(pb.x + 30 + t * (pb.width - 60), pb.y + pb.height * (0.5 + 0.3 * Math.sin(t * 9)), { steps: 2 });
  }
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.__events.length), 0, 'nothing committed before Save');
  await page.getByRole('button', { name: /Adopt & Sign/ }).first().click();

  await page.waitForFunction(() => window.__events.some((e) => e.action === 'add'), null, { timeout: 10000 });
  const events = await page.evaluate(() => window.__events);
  const adds = events.filter((e) => e.action === 'add');
  assert.equal(adds.length, 1, 'exactly one add event');
  assert.equal(adds[0].annotations.length, 1);
  const ann = adds[0].annotations[0];
  assert.equal(ann.type, 'signature');
  assert.ok(ann.imageUrl.startsWith('data:image/png;base64,'), 'imageUrl is a PNG data URL');
  assert.equal(ann.pageIndex, 2, 'pageIndex is 1-based');
  assert.ok(ann.width > 0 && ann.width <= 180.01 && ann.height > 0 && ann.height <= 60.01, `size ${ann.width}x${ann.height}`);

  // XFDF export as the frontend does it.
  const xfdf = await page.evaluate((id) => {
    const v = window.__tsViewer;
    const a = v.annotationManager.getAnnotationsList().find((x) => x.id === id);
    return v.annotationManager.exportAnnotations({ annotList: [a] });
  }, ann.id);
  const m = xfdf.match(/\brect="\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*"/);
  assert.ok(m, 'XFDF carries rect');
  const [llx, lly, urx, ury] = m.slice(1).map(Number);
  assert.ok(urx > llx && ury > lly, 'rect is well-formed');
  assert.match(xfdf, /\bpage="1"/, 'XFDF page = pageIndex - 1');
  assert.ok(Math.abs(urx - llx - ann.width) < 0.5 && Math.abs(ury - lly - ann.height) < 0.5, 'rect size matches annotation');
  console.log('XFDF rect', [llx, lly, urx, ury], 'ann', { x: ann.x, y: ann.y, w: ann.width, h: ann.height });

  // Visible on the page: the SVG <image> exists and is on screen at the clicked spot.
  const img = page.locator('#pdf-page-2 svg image').first();
  await img.waitFor({ state: 'attached', timeout: 5000 });
  const ib = await img.boundingBox();
  assert.ok(ib.width > 50 && ib.height > 10, 'signature image has a rendered box');
  assert.ok(Math.abs(ib.x + ib.width / 2 - click.x) < 4 && Math.abs(ib.y + ib.height / 2 - click.y) < 4, 'centred on the click');
  // Pixel proof: some non-white ink inside the signature box in the screenshot.
  await page.screenshot({ path: SHOT });
  const ink = await page.evaluate(async ({ b: _b, src }) => {
    const im = new Image(); im.src = src; await im.decode();
    const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return n;
  }, { b: ib, src: ann.imageUrl });
  assert.ok(ink > 20, `signature PNG has drawn pixels (${ink})`);

  // After placing, the tool is select and the placed signature can be moved.
  const before = { x: ib.x + ib.width / 2, y: ib.y + ib.height / 2 };
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const moved = await page.evaluate((id) => window.__tsViewer.annotationManager.getAnnotationsList().find((x) => x.id === id), ann.id);
  console.log('moved to', { x: moved.x, y: moved.y });
  const k = box.width / 612; // screen px per PDF point at the viewer's current zoom
  assert.ok(Math.abs(moved.x - (ann.x + 60 / k)) < 3 && Math.abs(moved.y - (ann.y + 40 / k)) < 3, 'select tool moved the signature by the drag delta');

  // The frontend's cleanup contract.
  await page.evaluate((id) => { window.__tsViewer.annotationManager.deleteAnnotations([id]); window.__tsViewer.UI.setToolMode('select'); }, ann.id);
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#pdf-page-2 svg image').count(), 0, 'deleted annotation is gone');
  // ---- Rotated view (90 deg), click near the bottom edge: the clamp must use the UNROTATED page. ----
  await page.evaluate(() => { window.__events.length = 0; });
  await page.locator('button[title="View Settings"]').click();
  await page.getByText('Rotate Clockwise').click();
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__tsViewer.UI.goToPage(2); window.__tsViewer.UI.setToolMode('signature'); });
  await page.waitForSelector('#pdf-page-2 svg', { state: 'visible', timeout: 30000 });
  await page.waitForTimeout(1000);
  const rbox = await page.locator('#pdf-page-2 svg').first().boundingBox();
  assert.ok(rbox.width > rbox.height, `rotated page is landscape on screen (${rbox.width}x${rbox.height})`);
  // 4 px above the bottom edge, near the right: a corner click in unrotated space.
  await page.mouse.click(rbox.x + rbox.width - 6, rbox.y + rbox.height - 4);
  const rpad = page.locator('div[style*="position: fixed"] canvas').last();
  await rpad.waitFor({ state: 'visible', timeout: 10000 });
  const rpb = await rpad.boundingBox();
  await page.mouse.move(rpb.x + 30, rpb.y + rpb.height * 0.6);
  await page.mouse.down();
  for (let i = 0; i <= 12; i++) await page.mouse.move(rpb.x + 30 + i * 20, rpb.y + rpb.height * (0.5 + 0.2 * Math.sin(i)), { steps: 2 });
  await page.mouse.up();
  await page.getByRole('button', { name: /Adopt & Sign/ }).first().click();
  await page.waitForFunction(() => window.__events.some((e) => e.action === 'add'), null, { timeout: 10000 });
  const rann = await page.evaluate(() => window.__events.find((e) => e.action === 'add').annotations[0]);
  const rx = await page.evaluate((id) => {
    const v = window.__tsViewer;
    return v.annotationManager.exportAnnotations({ annotList: [v.annotationManager.getAnnotationById(id)] });
  }, rann.id);
  const rm = rx.match(/\brect="\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*"/);
  const [rllx, rlly, rurx, rury] = rm.slice(1).map(Number);
  console.log('rotated: ann', { x: rann.x, y: rann.y, w: rann.width, h: rann.height }, 'rect', [rllx, rlly, rurx, rury]);
  assert.ok(rann.x >= -1e-6 && rann.y >= -1e-6 && rann.x + rann.width <= 612 + 1e-6 && rann.y + rann.height <= 792 + 1e-6, 'annotation inside the 612x792 base page');
  assert.ok(rllx >= -1e-6 && rlly >= -1e-6 && rurx <= 612 + 1e-6 && rury <= 792 + 1e-6, 'XFDF rect inside the page');
  await page.screenshot({ path: SHOT.replace(/\.png$/, '-rotated.png') });

  assert.deepEqual(errors.filter((e) => !/favicon|Failed to load resource/.test(e)), [], 'no page errors');
  console.log('SIGNATURE E2E PASS; screenshot', SHOT);
} catch (e) {
  await page.screenshot({ path: SHOT.replace(/\.png$/, '-fail.png') }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}
