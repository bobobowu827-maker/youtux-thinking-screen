import { hexMd5 } from '../extension/md5.js';

const tests = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72'],
  ['message digest', 'f96b697d7cb7938d525a2f31aaf161d0'],
  ['test', '098f6bcd4621d373cade4e832627b4f6'],
];

let ok = true;
for (const [input, expected] of tests) {
  const actual = hexMd5(input);
  if (actual !== expected) {
    console.log(`FAIL md5(${JSON.stringify(input)}): expected ${expected}, got ${actual}`);
    ok = false;
  }
}
if (ok) console.log('MD5 tests passed');
