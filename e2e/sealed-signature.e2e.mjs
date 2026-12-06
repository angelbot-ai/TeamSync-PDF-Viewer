/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Real-browser proof that a sealed PDF's signature is not offered as a field to sign (2.4.1).
 *
 * The fixtures (src/forms/fixtures) were sealed the way teamsync-signing-service seals: PDFBox 3 `addSignature`
 * (an invisible "Signature1" field), saved incrementally, with a throwaway self-signed test certificate.
 *   - sealed.pdf: the seal is the only field → no form bar, nothing "due".
 *   - sealed-one-of-two.pdf: sealed once, the visible field "Approver2" still empty → the form shows Approver2 only.
 *   - sealed-separate-widget.pdf: the signed field "Approval" has a separate widget object → Approver2 only.
 *
 * Standalone Playwright script, like signature-placement.e2e.mjs (the repo has no e2e runner):
 *   npm run build:app && npx serve dist -l 4173         # or any static server over dist/
 *   npm i --no-save playwright && npx playwright install chromium
 *   BASE_URL=http://localhost:4173 SHOT_DIR=/tmp node e2e/sealed-signature.e2e.mjs
 */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOT_DIR = process.env.SHOT_DIR ?? '.';
const fixture = (name) => readFileSync(new URL(`../src/forms/fixtures/${name}`, import.meta.url));

const browser = await chromium.launch();

async function open(name) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/__fixtures/*.pdf', (route) =>
    route.fulfill({ status: 200, contentType: 'application/pdf', body: fixture(route.request().url().split('/').pop()) }));
  await page.goto(`${BASE_URL}/?file=/__fixtures/${name}&e2e=1`);
  await page.waitForSelector('#pdf-page-1 canvas', { timeout: 30000 });
  return { page, errors, loadedAt: Date.now() };
}

try {
  // Positive controls first: an empty field beside a signed one appears once ingestion has run. Its time sets how
  // long the sealed-only PDF is watched before "no form" is believed.
  let ingestionMs = 0;
  for (const name of ['sealed-one-of-two.pdf', 'sealed-separate-widget.pdf']) {
    const { page, errors, loadedAt } = await open(name);
    // "Form Mode" exists only once ingestion has produced a field (the page's own text also says "Approver2").
    await page.getByText('Form Mode').waitFor({ timeout: 20000 });
    ingestionMs = Math.max(ingestionMs, Date.now() - loadedAt);
    await page.screenshot({ path: `${SHOT_DIR}/${name.replace('.pdf', '')}.png` });
    assert.ok((await page.getByText('Approver2', { exact: true }).count()) > 0, `${name}: the empty field is offered`);
    for (const signed of ['Signature1', 'Approval']) {
      assert.equal(await page.getByText(signed, { exact: true }).count(), 0, `${name}: the signed field ${signed} is not offered`);
    }
    assert.deepEqual(errors, [], `${name}: no page errors`);
    console.log(`${name}: Approver2 offered after ${Date.now() - loadedAt} ms, the signed field not offered — ok`);
    await page.close();
  }

  const { page, errors } = await open('sealed.pdf');
  const watch = Math.max(3000, 3 * ingestionMs);
  await page.waitForTimeout(watch);
  await page.screenshot({ path: `${SHOT_DIR}/sealed.png` });
  assert.equal(await page.getByText('Form Mode').count(), 0, 'sealed.pdf: no form bar when the only field is the seal');
  assert.equal(await page.getByText(/\d+ due/).count(), 0, 'sealed.pdf: nothing due');
  assert.equal(await page.getByText('Signature1', { exact: true }).count(), 0, 'sealed.pdf: the seal is not offered');
  assert.deepEqual(errors, [], 'sealed.pdf: no page errors');
  console.log(`sealed.pdf: no form bar, nothing due after ${watch} ms — ok`);
  await page.close();
} finally {
  await browser.close();
}
