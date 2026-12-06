/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 * Real-browser proof that a sealed PDF's signature is not offered as a field to sign (2.4.1).
 *
 * The fixtures (src/forms/fixtures) were sealed the way teamsync-signing-service seals: PDFBox 3 `addSignature`
 * (an invisible "Signature1" field), saved incrementally, with a throwaway self-signed test certificate.
 *   - sealed.pdf: the seal is the only field → no form bar, nothing "due".
 *   - sealed-one-of-two.pdf: sealed once, the visible field "Approver2" still empty → the form shows Approver2 only.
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
try {
  for (const [name, expectForm] of [['sealed.pdf', false], ['sealed-one-of-two.pdf', true]]) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.route('**/__fixtures/*.pdf', (route) =>
      route.fulfill({ status: 200, contentType: 'application/pdf', body: fixture(route.request().url().split('/').pop()) }));

    await page.goto(`${BASE_URL}/?file=/__fixtures/${name}&e2e=1`);
    await page.waitForSelector('#pdf-page-1 canvas', { timeout: 30000 });
    // Fields are ingested after the first paint, in idle slices: let it settle.
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${SHOT_DIR}/${name.replace('.pdf', '')}.png` });

    const formBar = await page.getByText('Form Mode').count();
    const due = await page.getByText(/\d+ due/).count();
    const sealField = await page.getByText('Signature1').count();
    if (expectForm) {
      assert.equal(formBar, 1, `${name}: the form bar shows for the empty field`);
      assert.ok((await page.getByText('Approver2').count()) > 0, `${name}: the empty field is offered`);
      assert.equal(sealField, 0, `${name}: the sealed field is not offered`);
    } else {
      assert.equal(formBar, 0, `${name}: no form bar when the only field is the seal`);
      assert.equal(due, 0, `${name}: nothing due`);
      assert.equal(sealField, 0, `${name}: the sealed field is not offered`);
    }
    assert.deepEqual(errors, [], `${name}: no page errors`);
    console.log(`${name}: form bar ${formBar}, due ${due}, Signature1 ${sealField} — ok`);
    await page.close();
  }
} finally {
  await browser.close();
}
