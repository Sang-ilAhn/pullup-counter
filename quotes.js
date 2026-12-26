// 기록할 때마다 보여 주는 명언. 추가하는 법: QUOTES에 [고유 id, 문장, 출처] 한 줄을 더하고 index.html의 PU_BUILD를 올린다.
// 규칙: 원전(책·편·장)이나 속담으로 확인된 것만 넣는다. 「누가 말했다더라」는 넣지 않는다(예: 「우리는 반복해서 하는 일 그 자체다」는 아리스토텔레스가 아니라 윌 듀런트의 요약).
// 번역은 직접 짧게 옮긴다(남의 번역문을 베끼지 않는다). 노래 가사와 긴 인용은 넣지 않는다. 살아 있는 사람의 말은 인터뷰·방송·연설로 확인된 한 문장만. 통증을 참으라거나 남을 깎아내리는 말은 넣지 않는다. 근거 주소는 docs/quotes.md. id는 한 번 쓰면 바꾸지 않는다(본 기록이 id로 남는다).
(function (root) {
'use strict';
const MOTTO = '꾸준히 → 바른 자세 → 개수 → 무게';
const OWN = '철봉부대';
const QUOTES = [
  ['own-order', '꾸준히, 바른 자세로, 그다음이 개수, 무게는 맨 나중.', OWN],
  ['own-again', '오늘 한 세트가 내일 한 개를 만든다.', OWN],
  ['own-stretch', '끝까지 펴야 한 개다.', OWN],
  ['own-down', '올라갈 때보다 내려올 때 더 버텨라.', OWN],
  ['own-reserve', '두 개 남기고 내려와라. 내일도 매달려야 하니까.', OWN],
  ['own-swing', '반동으로 늘린 개수는 내 것이 아니다.', OWN],
  ['own-return', '쉬어도 된다. 철봉으로 돌아오기만 하면 된다.', OWN],
  ['own-yesterday', '이길 상대는 어제의 나 하나면 된다.', OWN],
  ['own-small', '세 개도 세트다. 안 한 날보다 세 개 많다.', OWN],
  ['own-pass', '철봉 앞을 지나칠 때마다 한 세트.', OWN],
  ['seal-easy-day', '편한 날은 어제뿐이었다.', '미 해군 네이비 실 표어'],
  ['seal-never-quit', '나는 절대 포기하지 않는다.', '미 해군 네이비 실 신조'],
  ['seal-adversity', '나는 견뎌내고, 역경 속에서 더 강해진다.', '미 해군 네이비 실 신조'],
  ['seal-get-back-up', '쓰러지면 몇 번이든 다시 일어선다.', '미 해군 네이비 실 신조'],
  ['seal-training-never-complete', '나의 훈련에는 끝이 없다.', '미 해군 네이비 실 신조'],
  ['ranger-alert-strong', '늘 정신은 깨어 있게, 몸은 강하게, 마음은 바르게.', '미 육군 레인저 신조'],
  ['ranger-more-than-share', '내 몫보다 더 많은 짐을 지겠다.', '미 육군 레인저 신조'],
  ['soldier-never-defeat', '나는 결코 패배를 받아들이지 않는다.', '미 육군 병사 신조'],
  ['soldier-disciplined', '나는 규율이 있고 몸과 마음이 강인하다.', '미 육군 병사 신조'],
  ['mcraven-first-task', '아침에 잠자리를 정돈하면 하루의 첫 임무를 해낸 것이다.', '맥레이븐 제독, 2014년 텍사스대 연설'],
  ['mcraven-little-things', '작은 일을 제대로 못 하면 큰일도 못 한다.', '맥레이븐 제독, 2014년 텍사스대 연설'],
  ['mcraven-bell', '포기의 종은 절대, 절대 치지 마라.', '맥레이븐 제독, 2014년 텍사스대 연설'],
  ['uscg-semper-paratus', '언제나 준비되어 있다.', '미 해안경비대 표어'],
  ['sas-who-dares-wins', '도전하는 자가 승리한다.', '영국 SAS 표어'],
  ['rm-commando-spirit', '용기, 결의, 헌신, 그리고 역경 속의 쾌활함.', '영국 해병대 코만도 정신'],
  ['legion-train-hard', '정예 병사답게 철저히 훈련하라.', '프랑스 외인부대 명예 규범'],
  ['legion-fitness', '체력 관리를 한시도 놓지 마라.', '프랑스 외인부대 명예 규범'],
  ['legion-mission', '임무는 신성하다. 끝까지 해내라.', '프랑스 외인부대 명예 규범'],
  ['churchill-never-give-in', '절대 굴복하지 마라. 절대, 절대로.', '처칠, 1941년 해로 스쿨 연설'],
  ['suvorov-training', '훈련에서 힘들면 전투에서 쉽다.', '수보로프 원수의 말로 전함'],
  ['roksf-make-it-work', '안 되면 되게 하라.', '대한민국 육군 특전사 구호'],
  ['olympic-motto', '더 빠르게, 더 높이, 더 힘차게.', '올림픽 표어'],
  ['coubertin-creed', '인생에서 중요한 것은 승리가 아니라 분투다.', '피에르 드 쿠베르탱 · 올림픽'],
  ['ali-suffer-now', '지금 견디고, 남은 생을 챔피언으로 살아라.', '무하마드 알리 · 복싱'],
  ['lee-plateaus', '한계는 없다. 정체기가 있을 뿐, 머물지 말고 넘어서라.', '브루스 리 · 무술'],
  ['lee-daily-move', '매일 목표를 향해 확실한 한 걸음을 내디뎌라.', '브루스 리 · 무술'],
  ['lee-impossible', '불가능하다고 생각하면 불가능해진다.', '브루스 리 · 무술'],
  ['berra-over', '끝날 때까지는 끝난 게 아니다.', '요기 베라 · 야구'],
  ['jordan-failed', '나는 수없이 실패했다. 그래서 성공한다.', '마이클 조던 · 농구 (나이키 광고)'],
  ['kipchoge-limited', '인간에게 한계는 없다.', '엘리우드 킵초게 · 마라톤'],
  ['wooden-activity', '바쁜 움직임을 성취로 착각하지 마라.', '존 우든 · 농구'],
  ['kim-yuna-just-do', '무슨 생각을 해요. 그냥 하는 거죠.', '김연아 · 피겨스케이팅'],
  ['kim-yeonkoung-try', '해보자, 해보자, 후회하지 말고!', '김연경 · 배구'],
  ['park-sangyoung-can', '할 수 있다.', '박상영 · 펜싱'],
  ['hwang-slowly', '천천히라도 포기하지 않고 계속 가는 것이 중요합니다.', '황영조 · 마라톤'],
  ['hwang-form', '빨리 뛰는 게 잘 뛰는 게 아닙니다. 예쁜 폼으로 뛰는 게 잘 뛰는 겁니다.', '황영조 · 마라톤'],
  ['hwang-talent', '운동에서 천재란 없습니다. 재능보다도 노력과 끈기가 중요합니다.', '황영조 · 마라톤'],
  ['gretzky-shots', '쏘지 않은 슛은 백 퍼센트 들어가지 않는다.', '웨인 그레츠키 · 아이스하키'],
  ['an-seyoung-believe', '정신력보다는 훈련한 자기 자신을 믿는 것이 중요하다.', '안세영 · 배드민턴'],
  ['lee-bongju-rule', '규칙의 힘을 믿어라.', '이봉주 · 마라톤'],
  ['ko-step', '천 리 길도 한 걸음부터.', '속담'],
  ['ko-drip', '낙숫물이 댓돌을 뚫는다.', '속담'],
  ['ko-tree', '열 번 찍어 안 넘어가는 나무 없다.', '속담'],
  ['ko-start', '시작이 반이다.', '속담'],
  ['taesan', '태산이 높다 하되 하늘 아래 뫼이로다. 오르고 또 오르면 못 오를 리 없건마는, 사람이 제 아니 오르고 뫼만 높다 하더라.', '양사언의 시조로 전함'],
  ['yi-twelve', '신에게는 아직 열두 척의 배가 있습니다.', '이순신 · 『이충무공전서』 행록'],
  ['yi-life', '죽고자 하면 살고, 살고자 하면 죽는다.', '이순신 · 『난중일기』, 병법을 인용하며'],
  ['laozi-64', '천 리 길도 발밑에서 시작된다.', '『노자』 64장'],
  ['laozi-33', '남을 이기면 힘이 있는 것이고, 나를 이기면 강한 것이다.', '『노자』 33장'],
  ['xunzi-half', '반걸음을 쌓지 않으면 천 리에 이르지 못한다.', '『순자』 「권학」'],
  ['zhongyong', '남이 한 번에 하면 나는 백 번을 한다.', '『중용』 20장'],
  ['mencius-well', '아홉 길을 파고도 샘물에 닿기 전에 그만두면 우물을 버린 것과 같다.', '『맹자』 「진심 상」'],
  ['yugong', '산은 더 높아지지 않으니, 옮기지 못할 까닭이 없다.', '『열자』 「탕문」 우공이산'],
  ['seneca-dare', '어려워서 못 하는 것이 아니라, 감히 하지 않으니 어려운 것이다.', '세네카 『도덕 서한』 104'],
  ['aurelius', '길을 막던 것이 곧 길이 된다.', '마르쿠스 아우렐리우스 『명상록』 5권'],
  ['durant', '우리는 반복해서 하는 일 그 자체다. 탁월함은 행동이 아니라 습관이다.', '윌 듀런트 『철학 이야기』']
].map(([id, text, by]) => Object.freeze({ id, text, by }));
// 아직 안 본 것 중에서 무작위로 하나. 다 봤으면 처음부터 다시 돌되 방금 본 것은 잇달아 내지 않는다.
// seen은 저장된 id 배열(마지막이 가장 최근). 지워진 id·깨진 값은 버린다. 새로 더한 명언은 seen에 없으니 저절로 먼저 나온다. 처음 한 번은 앱 격언(첫 줄)을 보여 준다
function nextQuote(seen, rnd = Math.random) {
  const ids = new Set(QUOTES.map(q => q.id)), old = Array.isArray(seen) ? [...new Set(seen.filter(x => ids.has(x)))] : [];
  if (!old.length) return { quote: QUOTES[0], seen: [QUOTES[0].id] };
  const last = old[old.length - 1], done = old.length >= QUOTES.length, used = new Set(done ? [last] : old);
  const pool = QUOTES.filter(q => !used.has(q.id)), quote = pool[Math.floor(rnd() * pool.length)];
  return { quote, seen: done ? [quote.id] : [...old, quote.id] };
}
// 오늘 카드의 재촉 한 줄: 채운 칸 수(sets/slots)로 고른다. 같은 날 같은 칸 수에서는 같은 문장(화면을 다시 그려도 바뀌지 않게). n = 권장 개수
// 원칙: 실제 진행만 말한다(가짜 마감·죄책감 없음). 다 채웠으면 재촉을 멈추고, 밤 11시~새벽 5시에는 쉬게 한다
const PUSH = {
  start: ['첫 칸이 비었다. 지금 {n}개.', '생각은 그만. {n}개만 당기고 와라.', '철봉까지 몇 걸음이다. 일어나라.', '지금 {n}개면 오늘이 시작된다.', '편한 날은 어제뿐이었다. 가자.'],
  mid: ['다음 칸이 기다린다. {n}개.', '시작은 끝났다. 이제 이어 가라.', '물 마시러 갈 때, 한 세트 더.', '몸은 풀렸다. {n}개만 더.'],
  last: ['한 칸 남았다. 지금 끝내라.', '마지막 한 칸. {n}개면 완수다.', '여기까지 왔다. 하나만 더 채워라.'],
  done: ['오늘 임무 완수. 쉬어도 좋다.', '세 칸 다 채웠다. 내일 또 보자.', '완수. 오늘의 너는 약속을 지켰다.'],
  night: ['오늘은 여기까지. 잘 자야 강해진다.']
};
function pushLine({ sets, slots, n, day, hour }) {
  const kind = sets >= slots ? 'done' : hour >= 23 || hour < 5 ? 'night' : sets === 0 ? 'start' : sets === slots - 1 ? 'last' : 'mid', list = PUSH[kind];
  const k = [...String(day)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, sets);
  return { kind, text: list[k % list.length].replace('{n}', Math.max(1, n | 0)) };
}
const api = { MOTTO, PUSH, pushLine, QUOTES: Object.freeze(QUOTES), nextQuote };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PUQuotes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
