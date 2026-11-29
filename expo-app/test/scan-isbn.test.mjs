import assert from 'node:assert/strict';
import test from 'node:test';
import { parseIsbn } from '../src/features/scan/isbn.ts';

test('accepts valid ISBN-13, including hyphenated and labeled scan data', () => {
  assert.equal(parseIsbn('9780593230251'), '9780593230251');
  assert.equal(parseIsbn(' ISBN-13: 978-0-593-23025-1 '), '9780593230251');
  assert.equal(parseIsbn('9791090636071'), '9791090636071');
});

test('accepts a lowercase ISBN-10 checksum X', () => {
  assert.equal(parseIsbn('0-8044-2957-x'), '080442957X');
});

test('rejects invalid checksums, generic QR URLs, and barcodes outside the ISBN range', () => {
  for (const value of ['9780593230252', '0804429570', 'https://example.com/9780593230251', '4006381333931', '9790000000001']) {
    assert.equal(parseIsbn(value), null, value);
  }
});
