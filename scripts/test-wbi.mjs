// Quick test for the WBI signing logic copied from extension/background.js

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

function md5(input) {
  const hc = '0123456789abcdef';
  const rh = (n) => hc[(n >>> 4) & 0x0f] + hc[n & 0x0f];
  const ad = (x, y) => ((x + y) & 0xffffffff) >>> 0;
  const rl = (n, s) => (n << s) | (n >>> (32 - s));

  let str = decodeURIComponent(encodeURIComponent(input));
  const l = str.length;
  const bl = [];
  for (let i = 0; i < l; i++) {
    bl[i >> 2] |= str.charCodeAt(i) << ((i % 4) * 8);
  }
  bl[l >> 2] |= 0x80 << ((l % 4) * 8);
  const k = (((l + 64) >>> 9) << 4) + 14;
  bl[k] = l * 8;

  const a = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const r = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const ktab = [];
  for (let i = 0; i < 64; i++) ktab[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);

  function cycle(x, k) {
    let [aa, bb, cc, dd] = a;
    for (let i = 0; i < 64; i++) {
      let f, g;
      if (i < 16) {
        f = (bb & cc) | (~bb & dd);
        g = i;
      } else if (i < 32) {
        f = (dd & bb) | (~dd & cc);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = bb ^ cc ^ dd;
        g = (3 * i + 5) % 16;
      } else {
        f = cc ^ (bb | ~dd);
        g = (7 * i) % 16;
      }
      const tmp = dd;
      dd = cc;
      cc = bb;
      bb = ad(bb, rl(ad(ad(aa, f), ad(ktab[i], x[k + g])), r[i]));
      aa = tmp;
    }
    a[0] = ad(a[0], aa);
    a[1] = ad(a[1], bb);
    a[2] = ad(a[2], cc);
    a[3] = ad(a[3], dd);
  }

  for (let i = 0; i < bl.length; i += 16) {
    cycle(bl, i);
  }

  return a.map((n) => rh(n & 0xff) + rh((n >>> 8) & 0xff) + rh((n >>> 16) & 0xff) + rh((n >>> 24) & 0xff)).join('');
}

function getMixinKey(orig) {
  return MIXIN_KEY_ENC_TAB.map((n) => orig[n]).join('').slice(0, 32);
}

function encWbi(params, imgKey, subKey, wts) {
  const mixinKey = getMixinKey(imgKey + subKey);
  const chrFilter = /[!'()*]/g;
  const queryParams = { ...params, wts };
  const query = Object.keys(queryParams)
    .sort()
    .map((key) => {
      const value = String(queryParams[key]).replace(chrFilter, '');
      return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    })
    .join('&');
  const wRid = md5(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

// Test vector from bilibili-API-collect
const params = { foo: '114', bar: '514', zab: '1919810' };
const imgKey = '7cd084941338484aae1ad9425b84077c';
const subKey = '4932caff0ff746eab6f01bf08b70ac45';
const expectedMixin = 'ea1db124af3c7062474693fa704f4ff8';
const expectedQuery = 'bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4';

console.log('MD5 test:', md5('test') === '098f6bcd4621d373cade4e832627b4f6' ? 'ok' : 'fail');
console.log('Mixin key:', getMixinKey(imgKey + subKey) === expectedMixin ? 'ok' : 'fail');
console.log('WBI query:', encWbi(params, imgKey, subKey, 1702204169) === expectedQuery ? 'ok' : 'fail');
