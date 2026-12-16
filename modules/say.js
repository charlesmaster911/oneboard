// 말로 적은 글을 업무 줄로 나눈다. 화면도 서버도 모르는 순수 함수만 둔다.
// ponytail: 정해 둔 말투만 읽는다. 자주 못 읽는 말투가 쌓이면 서버에서 AI로 읽는 길을 붙인다.

export const EXAMPLES = [
  '오늘 재고 확인하고 견적서 쓰고 상세페이지 볼 거야',
  '견적서 메일로 보냈어. 재고 확인 끝났어',
  '상세페이지는 금요일로 미뤄 줘',
  '포장재 발주는 샘플이 안 와서 막혔어',
];
export const managerExample = (name) => `${name.length === 3 ? name.slice(1) : name}한테 금요일까지 거래처 견적서 맡겨 줘`;

const ACTION = '확인|정리|발주|작성|수정|발송|촬영|미팅|회의|통화|전화|검토|등록|업로드|예약|주문|결제|정산|보고|준비|교육|조사|기획|세팅|설정|견적|입금|신청|답장|회신|연락|방문|출고|입고|포장|편집|디자인|점검|체크|마무리|공유|전달|결정|계약|문의|협의|논의|분석|테스트|배송|섭외|게시|제작|설치|인수인계|면담|상담|이관|교체|취소|환불|요청|제출|청소|구매|판매|집계|업데이트';
// [이어 말하는 꼴, 앞으로 할 꼴, 제목에 적을 꼴]
const VERBS = [
  ['알아보고', '알아볼|알아봐야', '알아보기'], ['살펴보고', '살펴볼|살펴봐야', '살펴보기'], ['물어보고', '물어볼|물어봐야', '물어보기'],
  ['보내고', '보낼|보내야', '보내기'], ['끝내고', '끝낼|끝내야', '끝내기'], ['만들고', '만들|만들어야', '만들기'],
  ['만나고', '만날|만나야', '만나기'], ['올리고', '올릴|올려야', '올리기'], ['고치고', '고칠|고쳐야', '고치기'],
  ['바꾸고', '바꿀|바꿔야', '바꾸기'], ['챙기고', '챙길|챙겨야', '챙기기'], ['맡기고', '맡길|맡겨야', '맡기기'],
  ['돌리고', '돌릴|돌려야', '돌리기'], ['붙이고', '붙일|붙여야', '붙이기'], ['정하고', '정할|정해야', '정하기'],
  ['뽑고', '뽑을|뽑아야', '뽑기'], ['받고', '받을|받아야', '받기'], ['찍고', '찍을|찍어야', '찍기'],
  ['넣고', '넣을|넣어야', '넣기'], ['잡고', '잡을|잡아야', '잡기'], ['적고', '적을|적어야', '적기'],
  ['읽고', '읽을|읽어야', '읽기'], ['쓰고', '쓸|써야', '쓰기'], ['가고', '갈|가야', '가기'], ['내고', '낼|내야', '내기'],
  ['', '볼|봐야', '보기'],
];
const TAIL = '(?:\\s*(?:거예요|이에요|예요|입니다|주세요|려고|예정|거|것|게|돼|되|될|해|할|하|같|고|야|이|요|다|지|줘|어|아|겠|함|임))*\\s*$';

const SPLIT_AFTER_ACTION = new RegExp(`((?:${ACTION})(?:도|을|를)?\\s?하고)(?:요)?[\\s,]+`, 'g');
// 「고르고」「옮기고」처럼 이어 말한 동사 뒤에서 나눈다. 「재고」「광고」처럼 「고」로 끝나는 이름말은 나누지 않는다.
const SPLIT_AFTER_VERB = /(\S*[가-힣]고)(?:요)?[\s,]+/g;
const NOT_VERB = /(?:하고|말고|라고|다고|냐고|자고|려고|빼고|있고|없고|않고|싶고|같고|(?:재|광|창|신|참|경|사|최|중|입|출|권|해|원|로|회|잔|금|예|공|부|비|냉장)고)$|^그리고$|(?<![아어여펴해])보고$/;
const SPLIT_AFTER_COMMA = new RegExp(`((?:${ACTION})|[가-힣]기)\\s*,\\s*`, 'g');
const SENTENCE_END = /((?:[했났냈렸쳤왔갔됐혔웠았었봤썼]|있)(?:어|습니다|고|음)(?:요)?|(?:거|계획|예정)(?:야|이야|예요|이에요|고)|[가-힣]야\s?(?:돼|해|지)(?:요)?|같(?:아|고)(?:요)?|(?:미뤄|해|겨|려|워)\s?(?:줘|주세요)|할게(?:요)?)[\s,]+/g;
const FILLER = /^(?:오늘\s*할\s*(?:일|것|거|세\s?가지|3\s?가지)(?:은|는)?|그러니까|그다음에?|그\s다음에?|다음으로|그리고|아\s참|이제|일단|우선|먼저|저기|나는|내가|저는|제가|어+|음+|아|그|뭐|또|나|저)(?:[\s,:]+|$)/;
const BULLET = /^\s*(?:[-*•·]|\d{1,2}[.)](?!\d)|(?:첫|두|세|네)\s?번째(?:는|로)?|첫째|둘째|셋째)[\s,:]*/;

const END = '(?:어|아|음|습니다|고|다|네|지|는데)?(?:요)?\\s*$';
const REMOVE = /(?:지워|삭제해|빼)\s*(?:줘|주세요|줄래|버려)|(?:지워|삭제|삭제해)\s*$/;
const KEEP = /(?:지우|삭제하|빼|끝내|보내|미루)지\s*(?:마|말)|지워지면/;
const MOVE = /미뤄|미루|미룰|미뤘|연기(?:해|하)|(?:로|으로)\s*(?:옮겨|넘겨)/;
const BLOCK = /막혔|막혀|막힘|멈췄|멈춰\s?있/;
const WAIT = /(?:답장|답변|답|회신|연락)(?:을|를|이|도)?\s*(?:아직\s*)?(?:기다|안\s*왔|안\s*와|못\s*받|없)/;
const ANSWERED = /(?:답장|답변|답|회신|연락)(?:이|도)?\s*왔/;
// 안 했거나 덜 했거나 묻는 말. 이런 말이 하나라도 있으면 끝낸 일로 보지 않는다.
const NOT_DONE = /(?:^|\s)(?:안|못|덜|아직|거의|반만|절반)(?=\s)|(?:^|\s)(?:안|못|덜)\s?(?:보냈|끝|했|됐|올렸|만들)|거의\s|못\s?[했하]|지\s*(?:않|못)|깜빡|까먹|잊[었어]|시작|하다|[?？]/;
const ENDED = new RegExp(`(?:끝났|끝냈|마쳤|다\\s?했|다\\s?됐|완료(?:했|됐)?|끝남)${END}`);
const READY = new RegExp(`(?:다\\s*만들었|완성(?:했|됐))${END}`);
const SENT = new RegExp(`(?:보냈|발송했|전달했|올렸|게시했|제출했|넘겼|전송했)${END}`);
const DID = new RegExp(`(?:(?:${ACTION})(?:을|를|도|은|는)?\\s?(?:다\\s?)?했|(?:썼|봤|만들었|고쳤|받았|찍었|골랐|바꿨|정했|넣었|잡았|만났|챙겼|맡겼|적었|읽었|뽑았|샀|팔았|돌렸|붙였|옮겼))${END}`);
// 「생겼어」「도착했어」처럼 끝났다는 말인지 알 수 없는 지난 일
const PAST = new RegExp(`[했났냈렸쳤왔갔됐혔웠았었겼]${END}`);
// 「오늘 세 가지 진행합니다」처럼 목록을 여는 말, 「오늘은 딱히 없어」처럼 할 일이 없다는 말
const OPENING = /^(?:오늘(?:은)?\s*)?(?:다음|아래)?\s*(?:할\s*(?:일|것|거)\s*)?(?:(?:두|세|네|다섯|몇|\d+)\s?가지)?(?:은|는|를|을)?\s*(?:다음과\s같\S*|(?:진행|처리)\S*|(?:이야|예요|입니다)|(?:딱히|별로|특별히)?\s*없\S*)?$/;
const ASK_OTHER = /\s*(?:좀\s*)?(?:맡겨|시켜|부탁(?:해|하)?|하라고\s*(?:해|전해)|해\s?달라고\s*(?:해|전해)?)(?:\s*(?:줘|주세요|요|드려|놔))*\s*$/;

// 「거래처에 보냈어」의 거래처처럼, 어디로 갔는지를 말하는 낱말은 일 이름이 아니다.
const PLACE = /(?:^|\s)\S+(?:에게|한테|께|에)(?=\s|$)/g;
const PARTICLE = /(?:에서|한테|에게|까지|부터|으로|이랑|은|는|이|가|을|를|도|의|에|로|와|과|만)$/;
const IGNORED = new Set(['어제', '그제', '아까', '방금', '오늘', '오전', '오후', '이제', '일단', '메일', '카톡', '메일로', '카톡으로', '잔디로', '문자로', '드디어', '아직', '보낸']);

const DAYS = '일월화수목금토';

function shift(date, days) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
const pad = (number) => String(number).padStart(2, '0');

function calendarDay(today, month, day) {
  let [year, nowMonth] = today.split('-').map(Number);
  let wanted = month || nowMonth;
  const build = () => `${year}-${pad(wanted)}-${pad(day)}`;
  if (wanted < 1 || wanted > 12 || day < 1 || day > 31) return null;
  if (build() < today) {
    if (!month) wanted += 1;
    if (month || wanted > 12) { year += 1; wanted = month || 1; }
  }
  const date = build();
  return shift(date, 0) === date ? date : null;
}

// 글 속의 날짜 하나를 읽고, 그 말을 뺀 나머지를 돌려준다.
export function readDate(text, today) {
  const monday = shift(today, -((weekday(today) + 6) % 7));
  const rules = [
    [/(오늘|내일\s?모레|내일|모레|글피)/, ([, word]) => shift(today, { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 }[word] ?? 2)],
    [/(?:(이번|다음|다다음)\s?주\s*)?([월화수목금토일])요일/, ([, week, day]) => {
      const offset = (DAYS.indexOf(day) + 6) % 7;
      if (week) return shift(monday, offset + { 이번: 0, 다음: 7, 다다음: 14 }[week]);
      const date = shift(monday, offset);
      return date < today ? shift(date, 7) : date;
    }],
    [/(이번|다음)\s?주(?:\s?(?:안|중|내))?/, ([, week], until) => shift(monday, (week === '다음' ? 7 : 0) + (until || week === '이번' ? 4 : 0))],
    [/(?:이번\s?달|이달|월)\s?말/, () => shift(calendarDay(today, (Number(today.slice(5, 7)) % 12) + 1, 1) || today, -1)],
    [/(?:(\d{1,2})월\s*)?(\d{1,2})일(?!\s?(?:차|간|동안|치|\d))/, ([, month, day]) => calendarDay(today, Number(month) || null, Number(day))],
    [/(\d{1,2})\/(\d{1,2})(?!\d)/, ([, month, day]) => calendarDay(today, Number(month), Number(day))],
  ];
  for (const [pattern, toDate] of rules) {
    const found = new RegExp(`(?:^|\\s)${pattern.source}(까지는?|부터는?|에는?|은|는|엔|으로|로)?(?=[\\s,]|$)`).exec(text);
    if (!found) continue;
    const until = /^까지/.test(found.at(-1) || '');
    const date = toDate(found, until);
    if (!date) continue;
    return { date, until, rest: `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.replace(/\s+/g, ' ').trim() };
  }
  return { date: null, until: false, rest: text.trim() };
}

function trimFiller(text) {
  let rest = text.trim();
  for (let next = rest.replace(FILLER, '').trim(); next !== rest; next = rest.replace(FILLER, '').trim()) rest = next;
  return rest;
}

// 「ㄹ」이 원래 있는 동사. 나머지는 「고를」「지울」처럼 「ㄹ」을 떼면 된다.
const RIEUL = /(?:만들|들|팔|열|걸|풀|돌|놀|물|달|밀)$/;
// 「고를 거야」→「고르기」, 「찍을게」→「찍기」
function nounForm(word) {
  if (RIEUL.test(word)) return `${word}기`;
  if (word.length > 1 && word.endsWith('을')) return `${word.slice(0, -1)}기`;
  const code = word.charCodeAt(word.length - 1) - 0xAC00;
  return code >= 0 && code <= 11171 && code % 28 === 8
    ? `${word.slice(0, -1)}${String.fromCharCode(0xAC00 + code - 8)}기` : null;
}

// 「포장재 발주부터 해야 될 것 같고요」를 「포장재 발주」로 줄인다.
export function toTitle(text) {
  const rest = trimFiller(text).replace(/[\s,.]+$/, '').replace(/(?:을|를|도|부터)?\s(?:좀|먼저)(?=\s)/, '').replace(/\s하고$/, '');
  for (const [join, plan, noun] of VERBS) {
    const forms = [join, plan].filter(Boolean).join('|');
    const found = new RegExp(`(^|\\s)(?:${forms})${TAIL}`).exec(rest);
    if (found && found.index > 0) return `${rest.slice(0, found.index)} ${noun}`.replace(/(?:을|를)\s/, (mark) => mark).trim();
  }
  const did = new RegExp(`\\s*(?:하고|하기|하려고|하자|할|해야|해|합니다|한다)${TAIL}`).exec(rest);
  if (!did) {
    const going = /^(.*\s)(\S*[가-힣])\s?(?:고|게|거|계획|예정)(?:요|야|예요|이야|이에요|입니다)?$/.exec(rest);
    if (going && rest.endsWith('고') && !NOT_VERB.test(`${going[2]}고`)) return `${going[1]}${going[2]}기`;
    const noun = going && nounForm(going[2]);
    if (noun) return `${going[1]}${noun}`;
  }
  const short = did && did.index > 1 ? rest.slice(0, did.index).replace(/(?:을|를|부터|도)?(?:\s*(?:좀|먼저))?$/, '') : rest;
  return (short || rest).trim();
}

function clauses(text, who) {
  const lines = text.replace(/\r/g, '').split('\n')
    .flatMap((line) => line.split(/\s(?=\d{1,2}[.)]\s)/))
    .map((line) => line.replace(BULLET, ''))
    .flatMap((line) => line.split(/(?<=[?？])\s+|[.!]+(?=\s|$)/));
  const parts = [];
  for (const line of lines) {
    // 사람 이름으로 시작한 줄은 이어지는 일도 그 사람 일이다. 그래서 줄 번호를 함께 남긴다.
    const group = {};
    const marked = who.before(line)
      // 「제안서랑 재고 확인 둘 다 끝났어」
      .replace(/(\S+?)(?:이랑|랑|하고|와|과)\s+([^.,]+?)\s+(?:둘\s?다|모두|전부|다)\s+((?:끝났|끝냈|보냈|했)\S*)/g, '$1 $3\u0001$2 $3')
      .replace(SENTENCE_END, '$1\u0001').replace(SPLIT_AFTER_ACTION, '$1\u0002')
      .replace(SPLIT_AFTER_VERB, (all, word) => (NOT_VERB.test(word) ? all : `${word}\u0002`)).replace(SPLIT_AFTER_COMMA, '$1\u0002');
    for (const piece of marked.split(/[\u0001\u0002]/)) {
      // 「예산 조정하는 거고」→「예산 조정하기」
      const clean = piece.replace(BULLET, '').trim()
        .replace(/드는\s?거\S*$/, '들기').replace(/는\s?(?:거|것|일)(?:고|야|예요|이고|입니다|이에요)?(?:요)?$/, '기');
      if (OPENING.test(clean) || !trimFiller(clean)) continue;
      // 「답 왔어 끝났어」처럼 뒤에 남은 말만 있으면 앞말에 붙인다.
      if (parts.length && /^(?:다\s*)?(?:끝났|끝냈|완료)\S*$/.test(clean)) parts.at(-1).text += ` ${clean}`;
      else parts.push({ text: clean, group });
    }
  }
  return parts;
}

// 글자와 숫자만 남긴다. 「1/2인치」와 「12인치」가 같아지지 않게 숫자와 숫자 사이는 적힌 그대로 둔다.
const letters = (text) => String(text || '').toLowerCase().replace(/\s+/g, ' ')
  .replace(/(?<!\d[^0-9a-z가-힣]*)[^0-9a-z가-힣]|[^0-9a-z가-힣](?![^0-9a-z가-힣]*\d)/g, '');

function keywords(text) {
  return text.split(/\s+|(?<!\d)[,·/()]+|[,·/()]+(?!\d)/).map((word) => {
    const bare = word.replace(PARTICLE, '');
    return letters(bare.length >= 2 ? bare : word);
  // 「A 계약서」와 「B 계약서」를 가르는 한 글자도 본다.
  }).filter((word) => (word.length >= 2 ? !IGNORED.has(word) : word && !'좀다더그이저둘안못왜또꼭잘건것거'.includes(word)));
}

// 「1차」가 「11차」에, 「A」가 「AS」에 걸리지 않게, 숫자는 이어진 숫자까지, 한 글자는 낱말째로 견준다.
function mentions(task, word) {
  if (word.length === 1) return keywords(task).includes(word);
  const title = letters(task);
  return /^\d|\d$/.test(word)
    ? new RegExp(`${/^\d/.test(word) ? '(?<!\\d[^0-9a-z가-힣]*)' : ''}${word.replace(/[^0-9a-z가-힣]/g, '\\$&')}${/\d$/.test(word) ? '(?![^0-9a-z가-힣]*\\d)' : ''}`).test(title)
    : title.includes(word);
}

// 말한 일과 같은 일을 찾는다. 하나로 좁혀지지 않으면 고르게 한다.
export function findTask(text, tasks) {
  const words = keywords(text);
  const total = words.reduce((sum, word) => sum + word.length, 0);
  if (!total) return { task: null, choices: [] };
  const scored = tasks.map((task) => {
    const title = letters(task.task);
    const hit = words.filter((word) => title.includes(word)).reduce((sum, word) => sum + word.length, 0);
    return {
      task, score: hit / total, cover: hit / (title.length || 1),
      sure: title === letters(words.join(' ')) || words.every((word) => mentions(task.task, word)),
    };
  }).filter(({ score }) => score >= 0.5).sort((left, right) => right.score - left.score || right.cover - left.cover);
  const [best, next] = scored;
  if (!best) return { task: null, choices: [] };
  // 「부산 견적서」로 「호텔 견적서」를 끝내지 않도록, 말한 낱말이 모두 들어 있을 때만 바로 고른다.
  // 한 글자만 말했거나 글자가 우연히 걸린 것이면 고르게 한다.
  const clear = total > 1 && best.sure && (!next || next.score < 1 || (best.cover > 0.95 && next.cover < 0.95));
  return clear ? { task: best.task, choices: [] } : { task: null, choices: scored.slice(0, 5).map(({ task }) => task) };
}

function nameFinder(names) {
  const forms = names.flatMap((name) => (name.length === 3 ? [[name, name], [name.slice(1), name]] : [[name, name]]));
  const any = forms.map(([form]) => form).join('|') || '(?!)';
  const full = (form) => forms.find(([short]) => short === form)?.[1] || null;
  const title = '(?:이|씨|님)?(?:\\s*(?:팀장|과장|대리|대표)님?)?';
  return {
    // 「… 하고 길동이는 …」은 이름 앞에서 나눈다.
    before: (text) => text.replace(new RegExp(`(고|[,，])\\s+(?=(?:${any})${title}\\s*(?:은|는|한테|에게|께)\\s)`, 'g'), '$1\u0001'),
    // 「길동은 …」, 「길동: …」
    topic(text) {
      const found = new RegExp(`^(${any})${title}\\s*(?:은|는|:)\\s+`).exec(text);
      return found ? { name: full(found[1]), rest: text.slice(found[0].length) } : null;
    },
    // 「길동한테 … 맡겨 줘」
    asked(text) {
      const found = new RegExp(`(^|\\s)(${any})${title}\\s*(?:한테|에게|께)\\s+`).exec(text);
      if (!found || !ASK_OTHER.test(text)) return null;
      const rest = `${text.slice(0, found.index)} ${text.slice(found.index + found[0].length)}`.replace(ASK_OTHER, '').trim();
      return { name: full(found[2]), rest };
    },
    word: (word) => full(new RegExp(`^(${any})(?:이|씨|님)?$`).exec(word)?.[1]),
  };
}

/**
 * @param text 말로 적은 글
 * @param context today 서울 날짜, me 내 자리 이름, manager 관리자인지, names 사람 이름들, tasks 바꿀 수 있는 일들({id, task, assignee})
 * @returns 저장할 줄들. id가 없고 choices가 있으면 어느 일인지 골라야 한다. op가 none이면 안내만 한다.
 */
export function readSaying(text, { today, me, manager = false, names = [], tasks = [] }) {
  const who = nameFinder(names);
  const items = clauses(String(text || ''), who).map(({ text: said, group }, index) => {
    let rest = trimFiller(said);
    const asked = who.asked(rest);
    const topic = asked || who.topic(rest);
    if (topic) { rest = topic.rest; group.name = topic.name; }
    // 「금요일까지 보내라고 해 줘」→「금요일까지 보내기」
    rest = rest.replace(/([가-힣])라고\s*(?:좀\s*)?(?:해|전해|말해)(?:\s?(?:줘|주세요))?\s*$/, '$1기');
    const assignee = topic?.name || group.name || me;
    const others = assignee !== me;
    if (others && !manager) return { op: 'none', said, message: '다른 사람의 일은 대표만 맡길 수 있습니다' };

    const mine = /^(?:내가|제가|나는|저는)\s/.test(said);
    const pool = topic || group.name || mine ? tasks.filter((task) => task.assignee === assignee) : tasks;
    const change = (op, subject, extra = {}) => {
      const { task, choices } = findTask(subject, pool);
      if (task) return { op, said, id: task.id, task: task.task, assignee: task.assignee, ...extra };
      if (choices.length) return { op, said, id: null, choices, ...extra };
      return null;
    };
    const lost = (op, extra) => (pool.length
      ? { op, said, id: null, choices: pool.slice(0, 30), ...extra }
      : { op: 'none', said, message: '목록에서 맞는 일을 찾지 못했습니다' });

    // 「미뤄 줄래?」는 부탁이고 「지워야 해?」는 묻는 말이다.
    if (/[?？]\s*$/.test(rest)) {
      if (!/(?:줄래|주실래|줘|주세요|줄\s수\s있어|주시겠어)(?:요)?\s*[?？]\s*$/.test(rest)) return { op: 'none', said, message: '묻는 말이라 넣지 않습니다' };
      rest = rest.replace(/[?？]\s*$/, '').replace(/(?:줄래|주실래|줄\s수\s있어|주시겠어)(?:요)?$/, '줘');
    }
    if (KEEP.test(rest)) return { op: 'none', said, message: '그대로 둡니다' };
    if (REMOVE.test(rest)) {
      if (!manager) return { op: 'none', said, message: '지우는 것은 대표만 할 수 있습니다' };
      return change('remove', rest.replace(new RegExp(`(?:${REMOVE.source}).*$`), '')) || lost('remove');
    }
    if (MOVE.test(rest)) {
      const when = readDate(rest, today);
      const date = when.date && when.date > today ? when.date : shift(today, 1);
      const subject = when.rest.replace(new RegExp(`(?:${MOVE.source}).*$`), '');
      return change('move', subject, { date }) || lost('move', { date });
    }
    if (BLOCK.test(rest)) {
      const body = rest.replace(new RegExp(`\\s*(?:${BLOCK.source}).*$`), '').trim();
      const [, subject = body, reason = body] = /^(.+?)(?:은|는)\s+(.+)$/.exec(body) || [];
      return change('block', subject, { note: reason }) || lost('block', { note: reason });
    }
    if (WAIT.test(rest)) {
      const words = rest.slice(0, WAIT.exec(rest).index).trim().split(/\s+/).filter(Boolean);
      const last = (words.pop() || '').replace(/(?:한테서?|에게서?|에서|의)$/, '');
      const note = who.word(last) || last.replace(/(?:이|가|은|는)$/, '') || '상대';
      // 「보냈고 답 기다리는 중」처럼 일 이름 없이 이어진 말은 앞의 일에 붙은 말이다.
      if (index && !keywords(words.join(' ')).length) return { op: 'none', said, message: '앞에 적은 일과 이어진 말로 봤습니다' };
      return change('wait', words.join(' '), { note }) || lost('wait', { note });
    }
    const ended = ENDED.test(rest);
    const did = ended || READY.test(rest) || SENT.test(rest) || DID.test(rest);
    if ((did || PAST.test(rest)) && NOT_DONE.test(rest)) return { op: 'none', said, message: '아직 안 끝난 일로 읽혀 그대로 둡니다' };
    if (!did && PAST.test(rest)) return { op: 'none', said, message: '다 된 일이면 「끝났어」까지 적어 주세요' };
    if (did) {
      const op = READY.test(rest) ? 'ready' : SENT.test(rest) && !ended ? 'sent' : 'done';
      const subject = (ANSWERED.test(rest) ? rest.replace(/\s\S+(?:에서|한테서?|에게서?)\s.*$/, '') : rest)
        .replace(/(?:메일|카톡|문자|잔디)(?:로|으로)/g, ' ')
        .replace(new RegExp(`\\s*(?:${[ENDED, READY, SENT].map(({ source }) => source).join('|')})`), '')
        .replace(/\s+(?:다\s)?\S*[했았었썼봤렸쳤꿨겼샀]\S*\s*$/, '').replace(/^\s*(?:어제|그제|아까|방금)\s+/, '').trim();
      const title = readDate(trimFiller(subject), today).rest.replace(/(?:은|는|이|가|을|를)$/, '');
      const found = change(op, subject.replace(PLACE, ' '), { note: said });
      // 비슷한 일이 있어도 그 일이 아닐 수 있다. 그때는 끝낸 일로 새로 남길 수 있게 제목을 함께 준다.
      if (found) return found.choices && title && op !== 'ready' ? { ...found, title, owner: assignee } : found;
      // 목록에 없던 일은 끝낸 일로 새로 적는다.
      if (title) return { op: 'create', said, task: title, assignee, done: true, note: said };
      return lost('done', { note: said });
    }

    const when = readDate(rest, today);
    const task = toTitle(when.rest);
    if (!task || new RegExp(`^(?:${ACTION})$`).test(task)) return { op: 'none', said, message: '무엇을 하는지 함께 적어 주세요' };
    const later = when.date && !when.until && when.date > today;
    const same = !later && tasks.find((item) => item.assignee === assignee && letters(item.task) === letters(task));
    if (same) return { op: 'none', said, task, message: '이미 목록에 있는 일입니다' };
    return {
      op: 'create', said, task, assignee,
      ...(later ? { date: when.date } : {}),
      ...(when.until ? { due_date: when.date } : {}),
    };
  });
  return withoutRepeats(items);
}

// 같은 일을 두 번 말하면 한 번만 넣는다. 보냈고 끝났다고 하면 끝난 것으로 본다.
// 지우라면서 끝났다고 하는 것처럼 말이 엇갈리면, 몇 번을 말했든 어느 쪽도 넣지 않는다.
function withoutRepeats(items) {
  const progress = ['ready', 'sent', 'done'];
  const kind = (item) => (progress.includes(item.op) ? 'progress' : item.op);
  const skip = (item, message) => Object.assign(item, { op: 'none', message });
  const groups = new Map();
  for (const item of items) {
    if (item.op === 'none' || (item.op !== 'create' && !item.id)) continue;
    const key = item.op === 'create' ? [item.assignee, item.date, letters(item.task)].join('|') : item.id;
    groups.set(key, [...(groups.get(key) || []), item]);
  }
  for (const group of groups.values()) {
    const kinds = new Set(group.map(kind));
    const days = new Set(group.filter(({ op }) => op === 'move').map(({ date }) => date));
    if (days.size > 1 || (kinds.size > 1 && (kinds.has('remove') || kinds.has('progress')))) {
      for (const item of group) skip(item, '같은 일에 말이 엇갈립니다. 하나만 적어 주세요');
      continue;
    }
    for (const one of kinds) {
      const [first, ...again] = group.filter((item) => kind(item) === one);
      for (const item of again) {
        if (item.done) Object.assign(first, { done: true, note: item.note });
        if (progress.indexOf(item.op) > progress.indexOf(first.op)) first.op = item.op;
        skip(item, '위에 같은 일이 있습니다');
      }
    }
  }
  return items;
}
