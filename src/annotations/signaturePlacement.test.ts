/**
 * © 2026 AngelBot Ai Pvt Ltd. All rights reserved.
 */
import { describe, expect, it } from 'vitest';
import { fitSignatureSize, placeCentered, pngSizeFromDataUrl, readImageSize, toPngDataUrl } from './signaturePlacement';

const PNG_400x100 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAZAAAABkCAYAAACoy2Z3AAAAsklEQVR4nO3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAfgxxggABCcf4kAAAAABJRU5ErkJggg==';

describe('signaturePlacement', () => {
  it('reads PNG dimensions from the IHDR header', () => {
    expect(pngSizeFromDataUrl(PNG_400x100)).toEqual({ width: 400, height: 100 });
    expect(pngSizeFromDataUrl('data:image/jpeg;base64,AAAA')).toBeNull();
    expect(pngSizeFromDataUrl('data:image/png;base64,AAAA')).toBeNull();
  });

  it('fits into 180x60 keeping aspect ratio; falls back to 180x60 when unknown', () => {
    expect(fitSignatureSize({ width: 400, height: 100 })).toEqual({ width: 180, height: 45 });
    expect(fitSignatureSize({ width: 100, height: 100 })).toEqual({ width: 60, height: 60 });
    expect(fitSignatureSize(null)).toEqual({ width: 180, height: 60 });
  });

  it('centres on the click and clamps inside the page', () => {
    const size = { width: 180, height: 60 };
    const page = { width: 612, height: 792 };
    expect(placeCentered(300, 400, size, page)).toEqual({ x: 210, y: 370, width: 180, height: 60 });
    expect(placeCentered(0, 0, size, page)).toMatchObject({ x: 0, y: 0 });
    expect(placeCentered(612, 792, size, page)).toMatchObject({ x: 432, y: 732 });
    expect(placeCentered(10, 10, size, { width: 100, height: 40 })).toEqual({ x: 0, y: 0, width: 100, height: 40 });
  });

  it('readImageSize resolves PNG synchronously and null for an undecodable non-PNG', async () => {
    await expect(readImageSize(PNG_400x100)).resolves.toEqual({ width: 400, height: 100 });
    await expect(readImageSize('data:image/jpeg;base64,AAAA', 50)).resolves.toBeNull();
  });

  it('toPngDataUrl passes PNG through and returns null for an undecodable image', async () => {
    await expect(toPngDataUrl(PNG_400x100)).resolves.toBe(PNG_400x100);
    await expect(toPngDataUrl('data:image/webp;base64,AAAA', 50)).resolves.toBeNull();
  });
});
