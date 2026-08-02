import { hexMd5 } from '../extension/md5.js';

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

function getMixinKey(orig) {
  return MIXIN_KEY_ENC_TAB.map((n) => orig[n]).join('').slice(0, 32);
}

function sign(params, imgKey, subKey, wts) {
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
  const wRid = hexMd5(query + mixinKey);
  return `${query}&w_rid=${wRid}`;
}

async function main() {
  const bvid = process.argv[2] || 'BV1Ye411N7Zf';

  // 1. view info for cid
  const viewRes = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${bvid}`, {
    headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0' },
  }).then((r) => r.json());
  const cid = viewRes.data?.cid;
  console.log('title', viewRes.data?.title, 'cid', cid);
  console.log('view subtitle list', viewRes.data?.subtitle?.list?.map((s) => ({ lan: s.lan, url: s.subtitle_url })));

  // 2. get wbi keys
  const navRes = await fetch('https://api.bilibili.com/x/web-interface/nav', {
    headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0' },
  }).then((r) => r.json());
  const imgUrl = navRes.data?.wbi_img?.img_url || '';
  const subUrl = navRes.data?.wbi_img?.sub_url || '';
  const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1, imgUrl.lastIndexOf('.'));
  const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1, subUrl.lastIndexOf('.'));
  console.log('keys', imgKey, subKey);

  // 3. signed player request
  const signed = sign({ cid, bvid }, imgKey, subKey, Math.round(Date.now() / 1000));
  const playerUrl = `https://api.bilibili.com/x/player/wbi/v2?${signed}`;
  const playerRes = await fetch(playerUrl, {
    headers: { Referer: 'https://www.bilibili.com/', 'User-Agent': 'Mozilla/5.0' },
  }).then((r) => r.json());
  console.log('player code', playerRes.code, 'message', playerRes.message);
  console.log('player subtitles', playerRes.data?.subtitle?.subtitles?.map((s) => ({ lan: s.lan, lan_doc: s.lan_doc, url: s.subtitle_url })));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
