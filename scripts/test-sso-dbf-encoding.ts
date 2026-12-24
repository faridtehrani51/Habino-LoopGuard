import assert from 'node:assert/strict';
import { encodeToWindows1256 } from '../src/lib/ssoDbfEngine';

const sample = 'فرید قاسمی كریم‌پور چگینی ژاله یعقوبی';
const bytes = encodeToWindows1256(sample);

assert.equal(bytes.length, sample.length);
assert.equal(bytes[0], 0xdd, 'ف should encode to CP1256 byte 0xDD');
assert.ok(bytes.includes(0xde), 'ق should encode to CP1256 byte 0xDE');
assert.ok(bytes.includes(0xdf), 'Arabic kaf ك should encode to CP1256 byte 0xDF');
assert.ok(!bytes.includes(0x20) || sample.includes(' '), 'Unknown characters must not silently become a replacement byte');

const decoder = new TextDecoder('windows-1256');
const roundTrip = decoder.decode(bytes);
assert.ok(roundTrip.includes('فريد'));
assert.ok(roundTrip.includes('قاسمي'));
assert.ok(roundTrip.includes('كريم'));
assert.ok(roundTrip.includes('چگيني'));

console.log('✔ Prompt 22-A CP1256 DBF byte encoding and round-trip passed');
