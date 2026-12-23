// 에셋 시트(assets/sheet.webp, 2000x1125)에서 필요한 부분만 잘라 쓰는 스프라이트 정의
// [x, y, 너비, 높이] (원본 픽셀 기준)
const SHEET = { w: 2000, h: 1125, url: 'assets/sheet.webp' };

const SP = {
  // 역할 카드
  card_mafia:   [80, 258, 224, 352],
  card_police:  [329, 258, 224, 352],
  card_doctor:  [578, 258, 224, 352],
  card_citizen: [827, 258, 224, 352],
  card_reporter: [1076, 258, 224, 352],
  // 역할 배지
  badge_mafia:   [1418, 252, 140, 142],
  badge_police:  [1596, 262, 126, 124],
  badge_doctor:  [1764, 262, 126, 124],
  badge_citizen: [1426, 406, 126, 124],
  badge_ghost:   [1596, 406, 126, 124],
  badge_reporter: [1764, 406, 126, 124],
  // 단계 토큰
  tok_day:     [78, 714, 180, 184],
  tok_night:   [278, 726, 162, 160],
  // 네모난 토큰은 배경을 투명하게 떼어 낸 별도 파일을 쓴다 (아래 FRAMED)
  ico_timer:   [652, 984, 62, 62],
  // 버튼 아이콘
  ico_investigate: [1254, 736, 52, 52],
  ico_heal:        [1498, 734, 54, 54],
  ico_suspect:     [1722, 736, 58, 50],
  btn_vote:        [1358, 630, 256, 84],
  btn_night:       [1636, 630, 290, 84],
  // 아바타 프레임
  av_default:   [1270, 894, 122, 122],
  av_suspected: [1441, 894, 122, 122],
  av_protected: [1613, 894, 122, 122],
  av_dead:      [1784, 894, 122, 122],
};

// 플레이어 아바타 시트(assets/avatars.webp, 2000x1125): 위 5개, 아래 5개. 그림 부분만 자른다.
const AV_SHEET = { w: 2000, h: 1125, url: 'assets/avatars.webp' };
const AV_COLS = [108, 479, 851, 1223, 1594];
const AV_ROWS = [212, 624];
for (let i = 0; i < 10; i++) SP['pa' + (i + 1)] = [AV_COLS[i % 5], AV_ROWS[Math.floor(i / 5)], 296, 296, AV_SHEET];
// 성별별 아바타 (m: 남학생, f: 여학생)
const AVATARS = { m: ['pa1', 'pa3', 'pa5', 'pa6', 'pa9'], f: ['pa2', 'pa4', 'pa7', 'pa8', 'pa10'] };

// 같은 성별 안에서 지금까지 가장 적게 쓰인 아바타 중 하나를 무작위로 고른다 (골고루 배정)
function pickAvatar(gender, players) {
  const pool = AVATARS[gender] || [...AVATARS.m, ...AVATARS.f];
  const cnt = Object.fromEntries(pool.map((a) => [a, 0]));
  for (const p of Object.values(players || {})) if (p && p.av in cnt) cnt[p.av]++;
  const min = Math.min(...Object.values(cnt));
  const best = pool.filter((a) => cnt[a] === min);
  return best[Math.floor(Math.random() * best.length)];
}
const avOf = (p) => (p && SP[p.av] ? p.av : 'av_default');

// 스프라이트 div HTML을 돌려준다. 크기는 cls(CSS 클래스)나 style로 너비만 주면 비율이 유지된다.
// 배경을 투명하게 떼어 낸 토큰 그림 (assets/tok_*.webp). 동그랗게 흐리게 하지 않아 그림이 잘리지 않는다.
// 숫자: 그림 둘레에 여백이 있어서 그만큼 키워 보이게 하는 배율
const FRAMED = { tok_vote: [196, 164, 1.6], tok_defense: [192, 164, 1.7], tok_rip: [206, 164, 1.4], tok_alive: [176, 164, 1.55] };
for (const [n, [w, h]] of Object.entries(FRAMED)) SP[n] = [0, 0, w, h, { w, h, url: `assets/${n}.webp` }];
function sp(name, cls = '', style = '') {
  const [x, y, w, h, sheet = SHEET] = SP[name];
  if (FRAMED[name]) { cls = cls.replace(/\bsoft\b/, ''); style += `;zoom:${FRAMED[name][2]}`; }
  const bx = sheet.w > w ? (x / (sheet.w - w)) * 100 : 0;
  const by = sheet.h > h ? (y / (sheet.h - h)) * 100 : 0;
  const img = sheet === SHEET ? '' : `background-image:url(${sheet.url});`;
  return `<div class="sp ${cls}" data-sp="${name}" style="${img}aspect-ratio:${w}/${h};background-size:${(sheet.w / w) * 100}% auto;background-position:${bx}% ${by}%;${style}"></div>`;
}
