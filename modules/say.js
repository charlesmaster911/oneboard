// 말로 적은 글을 업무 줄로 나눈다. 화면도 서버도 모르는 순수 함수만 둔다.
// ponytail: 정해 둔 말투만 읽는다. 자주 못 읽는 말투가 쌓이면 서버에서 AI로 읽는 길을 붙인다.

export const EXAMPLES = [
  '오늘 재고 확인하고 견적서 쓰고 상세페이지 볼 거야',
  '견적서 메일로 보냈어. 재고 확인 끝났어',
  '상세페이지는 금요일로 미뤄 줘',
  '포장재 발주는 샘플이 안 와서 막혔어',
];
// 남의 답이 있어야 나가는 일. 그 사람의 「내 답을 기다리는 일」에 올라간다.
export const waitExample = (name) => `견적서는 답 기다림: ${name}`;
export const managerExample = (name) => `${name.length === 3 ? name.slice(1) : name}한테 금요일까지 거래처 견적서 맡겨 줘`;

const ACTION = '확인|정리|발주|작성|수정|발송|촬영|미팅|회의|통화|전화|검토|등록|업로드|예약|주문|결제|정산|보고|준비|교육|조사|기획|세팅|설정|견적|입금|신청|답장|회신|연락|방문|출고|입고|포장|편집|디자인|점검|체크|마무리|공유|전달|결정|계약|문의|협의|논의|분석|테스트|배송|섭외|게시|제작|설치|인수인계|면담|상담|이관|교체|취소|환불|요청|제출|청소|구매|판매|집계|업데이트|기록|측정|세척|소독|분류|답변|접수|안내';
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

const SPLIT_AFTER_ACTION = new RegExp(`((?:${ACTION})(?:도|을|를)?\\s?하고)(?:요)?[\\s,]+(?!있|계[시세셔십]|싶)`, 'g');
// 「고르고」「옮기고」처럼 이어 말한 동사 뒤에서 나눈다. 「재고」「광고」처럼 「고」로 끝나는 이름말은 나누지 않는다.
const SPLIT_AFTER_VERB = /(\S*[가-힣]고)(?:요)?[\s,]+(?!있|계[시세셔십]|싶)/g;
const NOT_VERB = /(?:하고|말고|라고|다고|냐고|자고|려고|빼고|있고|없고|않고|싶고|같고|(?:재|광|창|신|참|경|사|최|중|입|출|권|해|원|로|회|잔|금|예|공|부|비|문|서|충|냉장|냉동)고)$|^그리고$|(?<![아어여펴해])보고$/;
const SPLIT_AFTER_COMMA = new RegExp(`((?:${ACTION})|[가-힣]기)\\s*,\\s*`, 'g');
const SENTENCE_END = /((?:[했났냈렸쳤왔갔됐혔웠았었봤썼]|있)(?:어|습니다|고|음)(?:요)?|(?:거|계획|예정)(?:야|이야|예요|이에요|고)|[가-힣]야\s?(?:돼|해|지)(?:요)?|같(?:아|고)(?:요)?|(?:미뤄|해|겨|려|워)\s?(?:줘|주세요)|할게(?:요)?)[\s,]+/g;
const FILLER = /^(?:오늘\s*할\s*(?:일|것|거|세\s?가지|3\s?가지)(?:은|는)?|그러니까|그다음에?|그\s다음에?|다음으로|그리고|아\s참|이제|일단|우선|먼저|저기|나는|내가|저는|제가|어+|음+|아|그|뭐|또|나|저)(?:[\s,:]+|$)/;
const BULLET = /^\s*(?:-(?!\d)|[*•·]|\d{1,2}[.)](?!\d)|(?:첫|두|세|네)\s?번째(?:는|로)?|첫째|둘째|셋째)[\s,:]*/;

const END = '(?:어|아|음|습니다|고|다|네|지|는데)?(?:요)?\\s*$';
const REMOVE = /(?:지워|삭제해|빼)\s*(?:줘|주세요|버려)(?:요)?\s*$|(?:지워|삭제|삭제해)\s*$/;
// 「지워 줘도 되는지」「미룰지 검토」는 해 달라는 말이 아니다.
const COMMAND = /(?:지워|삭제해|빼)\s*(?:줘|주)|미뤄|미룰|연기할|막혔|기다/;
const INDIRECT = /(?:는|은|을|할|울|룰|릴|될|낼)지(?:\s|$)|여부|줘도|줘야|줘서|주셔서|고마/;
// 앞말을 거두거나 옮겨 말하는 조각. 앞의 일까지 함께 멈춘다.
const TOOK_BACK = /^(?:아니(?:야|요|다)?|아냐|잠깐(?:만)?|(?:이)?라고|라는)(?:[\s,]|$)/;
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
const OPENING = /^(?:오늘(?:은)?\s*)?(?:다음|아래)?\s*(?:할\s*(?:일|것|거)\s*)?(?:(?:두|세|네|다섯|몇|\d+)\s?가지)?(?:은|는|를|을)?\s*(?:다음과\s같\S*|(?:진행|처리)\s?(?:합니다|합시다|해요?|할게요?|할께요?|할래요?|할까요?|하자|한다|하면\s?(?:됨|돼요?|됩니다)|할\s?(?:거|것|예정)(?:예요|야|입니다|임)?|하겠습니다|하려고요?|하기|할|함|(?:중|예정)(?:입니다|이에요|임)?)?|(?:이야|예요|입니다)|(?:딱히|별로|특별히)?\s*없(?:어요?|습니다|음|네요?|다|을\s?것\s?같아요?)?)?[^0-9A-Za-z가-힣]*$/;
const ASK_OTHER = /\s*(?:좀\s*)?(?:맡겨|시켜|부탁(?:해|하)?|하라고\s*(?:해|전해)|해\s?달라고\s*(?:해|전해)?)(?:\s*(?:줘|주세요|요|드려|놔))*\s*$/;
// 「길동에게 전화하기」「길동에게 샘플 보내기」「길동에게 줄 선물 준비」는 말한 사람이 할 일이다.
const CONTACT = '전화|연락|통화|문자|카톡|톡|메일|이메일|잔디|쪽지';
const GIVING = '보내기|주기|드리기|넘기기|알리기|알려\\s?주기|말하기|얘기하기|이야기하기|물어보기|묻기|받기|맡기기|가기|발송|전달|답장|회신|답변|공유|안내|통보|보고|설명|인계|인수인계|이관|이체|입금|송금|지급|배송|제안|요청|부탁|문의|질문|교육|면담|상담|미팅|회의|인사|사과';
const FOR_THEM = '줄|드릴|보낼|전할|넘길|맡길|받을|받은|물어볼|알려줄|필요한|맞는|어울리는|온|있는|없는';
const OWN_ERRAND = new RegExp(`^(?:(?:${CONTACT})(?:을|를|로|으로|도)?(?=\\s|$)|(?:${CONTACT})(?:해|하|드)|(?:${FOR_THEM})\\s)|(?:^|\\s)(?:${CONTACT}|${GIVING})$`);
const TOLD = /[가-힣]라고\s*(?:좀\s*)?(?:해|전해|말해)(?:\s?(?:줘|주세요))?\s*$/;

// 「거래처에 보냈어」의 거래처처럼, 어디로 갔는지를 말하는 낱말은 일 이름이 아니다.
const PLACE = /(?:^|\s)\S+(?:에게|한테|께|에)(?=\s|$)/g;
const PARTICLE = /(?:에서|한테|에게|까지|부터|으로|이랑|은|는|이|가|을|를|도|의|에|로|와|과|만)$/;
const IGNORED = new Set(['어제', '그제', '아까', '방금', '오늘', '이제', '일단', '드디어', '아직']);

const DAYS = '일월화수목금토';
const UNITS = '인치|[kK][gG]|[kKcCmM]?[mMlLgG]|리터|밀리리터|밀리|그램|킬로그램|킬로|파운드|온스|미터|인분|티스푼|작은술|큰술|스푼|컵|개|박스|병|판|배|잔|그릇|팩|봉지|봉|통|장|톤';

function shift(date, days) {
  const day = new Date(`${date}T00:00:00Z`);
  // 「2026-00-10」처럼 없는 날은 읽지 않는다.
  if (Number.isNaN(day.getTime())) return null;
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
  const endOfMonth = (month) => shift(calendarDay(today, (month % 12) + 1, 1) || today, -1);
  const rules = [
    [/(20\d\d)(?:-|\.\s?|년\s*)(\d{1,2})(?:-|\.\s?|월\s*)(\d{1,2})일?/, ([, year, month, day]) => {
      const date = `${year}-${pad(month)}-${pad(day)}`;
      return Number(month) <= 12 && Number(day) <= 31 && shift(date, 0) === date ? date : null;
    }],
    [/(오늘|내일\s?모레|내일|모레|글피)/, ([, word]) => shift(today, { 오늘: 0, 내일: 1, 모레: 2, 글피: 3 }[word] ?? 2)],
    [/(\d{1,2})(일|주)\s?(?:뒤|후)/, ([, count, unit]) => shift(today, count * (unit === '주' ? 7 : 1))],
    [/일주일\s?(?:뒤|후)/, () => shift(today, 7)],
    [/다음\s?달\s*(\d{1,2})일/, ([, day]) => calendarDay(today, (Number(today.slice(5, 7)) % 12) + 1, Number(day))],
    [/(?:(이번|다음|다다음)\s?주\s*)?([월화수목금토일])요일/, ([, week, day]) => {
      const offset = (DAYS.indexOf(day) + 6) % 7;
      if (week) return shift(monday, offset + { 이번: 0, 다음: 7, 다다음: 14 }[week]);
      const date = shift(monday, offset);
      return date < today ? shift(date, 7) : date;
    }],
    [/(이번|다음)\s?주(?:\s?(?:안|중|내))?/, ([, week], until) => shift(monday, (week === '다음' ? 7 : 0) + (until || week === '이번' ? 4 : 0))],
    [/(?:(\d{1,2})월|이번\s?달|이달|월)\s?말/, ([, month]) => endOfMonth(Number(month || today.slice(5, 7)))],
    [/(?:이번\s?달\s*|(\d{1,2})월\s*)?(\d{1,2})일(?!\s?(?:차|간|동안|치|\d))/, ([, month, day]) => calendarDay(today, Number(month) || null, Number(day))],
    [new RegExp(`(\\d{1,2})\\/(\\d{1,2})(?!\\d|\\s*(?:${UNITS})(?:[을를은는이가도의]?(?:\\s|$)))`), ([, month, day]) => calendarDay(today, Number(month), Number(day))],
    [/(?<=^\s*)(\d{1,2})\.(\d{2})/, ([, month, day]) => calendarDay(today, Number(month), Number(day))],
  ];
  for (const [pattern, toDate] of rules) {
    const found = new RegExp(`(?:^|\\s)${pattern.source}(?:\\s?\\([월화수목금토일]\\))?(까지는?|부터는?|에는?|은|는|엔|으로|로)?(?=[\\s,]|$)`).exec(text);
    if (!found) continue;
    const after = text.slice(found.index + found[0].length);
    // 「금요일 오후 3시까지」도 금요일까지다.
    const until = /^까지/.test(found.at(-1) || '') || /^\s*(?:오전|오후|아침|저녁|밤)?\s*\d{1,2}시(?:\s?반|\s?\d{1,2}분)?까지/.test(after);
    const date = toDate(found, until);
    if (!date) continue;
    return { date, until, first: !text.slice(0, found.index).trim(), rest: `${text.slice(0, found.index)} ${after}`.replace(/\s+/g, ' ').trim() };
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
    const noun = going && !NOT_VERB.test(rest) && nounForm(going[2]);
    if (noun) return `${going[1]}${noun}`;
  }
  const short = did && did.index > 1 ? rest.slice(0, did.index).replace(/(?:을|를|부터|도)?(?:\s*(?:좀|먼저))?$/, '') : rest;
  return (short || rest).trim();
}

const CODE = '[CJNSAPT?][HOMSP123?][XCGAPB?]';
const SIGN = new RegExp(`^\\s*\\[\\s*(?:(${CODE})\\s*(?:→|->)\\s*)?(${CODE})(\\*)?\\s*\\]\\s*`);
const SIGN_FACTS = { 작성: 'author', 요청: 'requested', 지시: 'directed', 승인: 'approved' };

/** 세 글자 서명. *는 정기 실행, 화살표는 앞사람에게서 넘겨받은 것이다. */
export const signText = ({ code, from, auto }) => `[${from ? `${from}→` : ''}${code}${auto ? '*' : ''}]`;

/**
 * AI가 적은 글의 맨 앞 서명 [소유자+기기+앱]과 바로 아래의 「작성·요청·지시·승인」 줄을 떼어 낸다.
 * @returns by는 서명이 없으면 null, rest는 할 일이 적힌 나머지 글
 */
export function readSignature(text) {
  const found = SIGN.exec(text);
  if (!found) return { by: null, rest: text };
  const by = { code: found[2], ...(found[1] ? { from: found[1] } : {}), ...(found[3] ? { auto: true } : {}) };
  let rest = text.slice(found[0].length);
  // 서명과 같은 줄에 이어 적은 말은 모두 할 일이다.
  while (found[0].includes('\n')) {
    const fact = /^\s*(작성|요청|지시|승인)자?[^\S\n]*[::]([^\n]*)(?:\n|$)/.exec(rest);
    if (!fact) break;
    if (fact[2].trim()) by[SIGN_FACTS[fact[1]]] = fact[2].trim();
    rest = rest.slice(fact[0].length);
  }
  return { by, rest };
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
    let linked = false;
    for (const piece of marked.split(/([\u0001\u0002])/)) {
      if (/^[\u0001\u0002]$/.test(piece)) { linked = piece === '\u0002'; continue; }
      // 「예산 조정하는 거고」→「예산 조정하기」
      const clean = piece.replace(BULLET, '').trim()
        .replace(/드는\s?거\S*$/, '들기').replace(/는\s?(?:거|것|일)(?:고|야|예요|이고|입니다|이에요)?(?:요)?$/, '기');
      if (OPENING.test(clean) || !trimFiller(clean)) continue;
      // 「답 왔어 끝났어」처럼 뒤에 남은 말만 있으면 앞말에 붙인다.
      if (parts.length && /^(?:다\s*)?(?:끝났|끝냈|완료)\S*$/.test(clean)) parts.at(-1).text += ` ${clean}`;
      else if (parts.length && TOOK_BACK.test(clean)) Object.assign(parts.at(-1), { text: `${parts.at(-1).text} ${clean}`, back: true });
      else parts.push({ text: clean, group, linked });
    }
  }
  return parts;
}

const letters = (text) => String(text || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
const ignored = (word) => IGNORED.has(word) || (word.length === 1 && '좀다더그이저둘왜또꼭잘건것거'.includes(word));
const bare = (word) => (word.length > 2 && !/\d/.test(word) ? word.replace(/(?:은|는|이|가|을|를|의|과|와|랑)$/, '') : word);

// 낱말로 나눈다. 「1/2」「-18도」「A-1」「1, 2차」의 기호는 뜻이 달라지므로 남긴다.
const split = (text) => String(text || '').toLowerCase().replace(/(?<!\d),|,(?!\s*\d)/g, ' ').split(/\s+/)
  .map((word) => word.replace(/^[「『"'“([]+|[」』"'”)\].!?]+$/g, '')).filter(Boolean);
// 띄어쓰기만 다른 제목은 같은 제목이다. 「1 2인치」와 「12인치」는 다르다.
const joined = (words) => words.join(' ').replace(/(?<!\d) | (?!\d)/g, '');
const sameTitle = (left, right) => joined(split(left)) === joined(split(right));

const all = (text, pattern) => (text.match(pattern) || []).join(' ');
const OPPOSITE = /취소|보류|중단|중지|정지|철회|제외|금지|반려|해제|해지|폐기|폐업|반품|반송|환불|않|안\s?[하되됨]|못\s?[하함]|말기/g;
// 말하지 않은 낱말이 제목 뒤에 더 있으면 뜻이 뒤집힐 수 있다. 일의 모양을 적은 이 낱말들만 괜찮다.
const HARMLESS = new RegExp(`^(?:${ACTION}|진행|작업)?(?:하기|보기|쓰기|만들기)?$`);

// 줄여 말한 낱말이 제목에 순서대로 모두 들어 있는지 본다. 숫자와 취소 같은 말은 양쪽이 같아야 한다.
function shortened(words, title) {
  const said = words.join(' ');
  if (all(said, OPPOSITE) !== all(title, OPPOSITE)) return false;
  if (/\d/.test(said) && all(said, /\d+/g) !== all(title, /\d+/g)) return false;
  const parts = split(title);
  let at = 0;
  return letters(said).length > 1 && words.every((word) => {
    at = parts.findIndex((part, index) => index >= at && [word, bare(word)].some((form) => form === part || form === bare(part))) + 1;
    return at > 0;
  }) && parts.slice(at).every((part) => HARMLESS.test(part));
}

// 말한 일과 같은 일을 찾는다. 하나로 좁혀지지 않으면 고르게 한다. exact면 제목이 같을 때만 바로 고른다.
export function findTask(text, tasks, { exact = false } = {}) {
  const said = split(text);
  const words = said.filter((word) => !ignored(word));
  const plain = words.map((word) => letters(word.replace(PARTICLE, '').length > 1 ? word.replace(PARTICLE, '') : word)).filter(Boolean);
  const total = plain.join('').length;
  if (!total) return { task: null, choices: [] };
  for (const form of [said, said.map(bare), words, words.map(bare)]) {
    const same = tasks.filter(({ task }) => joined(split(task)) === joined(form));
    if (same.length) return same.length === 1 ? { task: same[0], choices: [] } : { task: null, choices: same };
  }
  const found = tasks.map((task) => {
    const title = letters(task.task);
    const score = plain.filter((word) => title.includes(word)).join('').length / total;
    return { task, score, sure: shortened(words, task.task), cover: score / (title.length || 1) };
  }).filter(({ score, sure }) => sure || score >= 0.5)
    .sort((left, right) => right.sure - left.sure || right.score - left.score || right.cover - left.cover);
  const [best, ...others] = found;
  const clear = !exact && best?.sure && others.every(({ sure, score }) => !sure && score < best.score);
  return clear ? { task: best.task, choices: [] } : { task: null, choices: found.slice(0, 30).map(({ task }) => task) };
}

function nameFinder(names) {
  // 「김철수」는 「철수」로, 「대표 폰(비서)」는 「비서」로도 부른다.
  const forms = names.flatMap((name) => {
    const nick = /\((.+)\)$/.exec(name)?.[1] || (/^[가-힣]{3}$/.test(name) ? name.slice(1) : null);
    return nick ? [[name, name], [nick, name]] : [[name, name]];
  });
  const any = forms.map(([form]) => form.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)';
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
    // 「길동에게 …」로 시작하는 말. 맡기는 말인지는 부르는 쪽이 정한다.
    toward(text) {
      const found = new RegExp(`^(${any})${title}\\s*(?:한테|에게|께)\\s+`).exec(text);
      return found ? { name: full(found[1]), rest: text.slice(found[0].length) } : null;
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
  // 「내일 재고 확인하고 발주 정리」의 발주 정리도 내일 일이다.
  let front = null;
  const items = clauses(String(text || ''), who).map(({ text: said, group, back, linked }, index) => {
    if (!linked) front = null;
    let rest = trimFiller(said);
    const asked = who.asked(rest);
    const topic = asked || who.topic(rest);
    if (topic) { rest = topic.rest; group.name = topic.name; delete group.guess; }
    const told = TOLD.test(rest);
    // 「금요일까지 보내라고 해 줘」→「금요일까지 보내기」
    rest = rest.replace(/([가-힣])라고\s*(?:좀\s*)?(?:해|전해|말해)(?:\s?(?:줘|주세요))?\s*$/, '$1기');
    let assignee = topic?.name || group.name || me;
    const others = assignee !== me;
    if (others && !manager) return { op: 'none', said, message: '다른 사람의 일은 대표만 맡길 수 있습니다' };

    const mine = /^(?:내가|제가|나는|저는)\s/.test(said);
    if (mine) delete group.guess;
    const pool = topic || group.name || mine ? tasks.filter((task) => task.assignee === assignee) : tasks;
    const pick = (op, subject) => {
      const found = findTask(subject, pool);
      // 지우는 일은 어느 일인지 늘 사람이 고른다.
      if (op === 'remove') return found.task ? { task: null, choices: [found.task] } : found;
      if (op !== 'sent' || found.task) return found;
      // 「견적서 거래처에 메일로 보냈어」의 받는 곳과 보내는 길은 제목에 없어도 된다. 대신 나머지가 제목과 똑같아야 한다.
      const bareSubject = subject.replace(PLACE, ' ').replace(/(?:^|\s)(?:메일|이메일|카톡|문자|잔디|팩스|택배|퀵|우편)(?:로|으로)(?=\s|$)/g, ' ');
      const exact = findTask(bareSubject, pool, { exact: true });
      return exact.task || !found.choices.length ? exact : found;
    };
    const change = (op, subject, extra = {}) => {
      const { task, choices } = pick(op, subject);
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
    if (back) return { op: 'none', said, message: '고쳐 말한 곳이 있습니다. 맞는 말만 남겨 주세요' };
    if (COMMAND.test(rest) && INDIRECT.test(rest)) return { op: 'none', said, message: '해 달라는 말인지 알 수 없어 넣지 않습니다' };
    if (KEEP.test(rest)) return { op: 'none', said, message: '그대로 둡니다' };
    if (REMOVE.test(rest)) {
      if (!manager) return { op: 'none', said, message: '지우는 것은 대표만 할 수 있습니다' };
      return change('remove', rest.replace(new RegExp(`(?:${REMOVE.source}).*$`), '')) || lost('remove');
    }
    if (MOVE.test(rest)) {
      // 「이틀만 미뤄 줘」「3일 더 미뤄 줘」는 오늘부터 그만큼 뒤다. 「1월 3일 미뤄 줘」는 날짜다.
      const delay = /(?<![월달]\s*)(?:^|\s)(하루|이틀|사흘|나흘|일주일|(\d{1,2})(일|주))(?:만|정도|쯤)?(?:\s?더)?\s*(?=미|연기)/.exec(rest);
      const days = delay && ({ 하루: 1, 이틀: 2, 사흘: 3, 나흘: 4, 일주일: 7 }[delay[1]] || delay[2] * (delay[3] === '주' ? 7 : 1));
      const when = readDate(delay ? rest.replace(delay[0], ' ') : rest, today);
      const date = when.date && when.date > today ? when.date : shift(today, days || 1);
      const subject = when.rest.replace(new RegExp(`(?:${MOVE.source}).*$`), '');
      return change('move', subject, { date }) || lost('move', { date });
    }
    if (BLOCK.test(rest)) {
      const body = rest.replace(new RegExp(`\\s*(?:${BLOCK.source}).*$`), '').trim();
      const [, subject = body, reason = body] = /^(.+?)(?:은|는)\s+(.+)$/.exec(body) || [];
      return change('block', subject, { note: reason }) || lost('block', { note: reason });
    }
    if (WAIT.test(rest)) {
      const found = WAIT.exec(rest);
      const words = rest.slice(0, found.index).trim().split(/\s+/).filter(Boolean);
      // 「견적 승인 답 기다림: 대표」처럼 상대를 뒤에 적으면 앞말은 모두 일 이름이다.
      const named = /[:：]\s*(\S.*?)[.!。]*$/.exec(rest.slice(found.index + found[0].length))?.[1].trim();
      if (named) {
        // 「대표 폰(비서)」처럼 띄어 쓴 이름은 통째로 먼저 찾는다.
        const note = who.word(named) || who.word(named.split(/\s+/)[0]) || named;
        const subject = words.join(' ').replace(/(?:은|는)$/, '');
        return change('wait', subject, { note }) || lost('wait', { note });
      }
      const last = (words.pop() || '').replace(/(?:한테서?|에게서?|에서|의)$/, '');
      const note = who.word(last) || last.replace(/(?:이|가|은|는)$/, '') || '상대';
      // 「보냈고 답 기다리는 중」처럼 일 이름 없이 이어진 말은 앞의 일에 붙은 말이다.
      if (index && words.every(ignored)) return { op: 'none', said, message: '앞에 적은 일과 이어진 말로 봤습니다' };
      return change('wait', words.join(' '), { note }) || lost('wait', { note });
    }
    const ended = ENDED.test(rest);
    const did = ended || READY.test(rest) || SENT.test(rest) || DID.test(rest);
    if ((did || PAST.test(rest)) && NOT_DONE.test(rest)) return { op: 'none', said, message: '아직 안 끝난 일로 읽혀 그대로 둡니다' };
    if (!did && PAST.test(rest)) return { op: 'none', said, message: '다 된 일이면 「끝났어」까지 적어 주세요' };
    if (did) {
      const op = READY.test(rest) ? 'ready' : SENT.test(rest) && !ended ? 'sent' : 'done';
      // 「재고 확인했어」의 확인은 일 이름이다.
      const named = new RegExp(`(${ACTION})(?:을|를|도|은|는)?\\s?(?:다\\s?)?했${END}`);
      const subject = (ANSWERED.test(rest) ? rest.replace(/\s\S+(?:에서|한테서?|에게서?)\s.*$/, '') : rest)
        .replace(named, '$1')
        .replace(new RegExp(`\\s*(?:${[ENDED, READY, SENT].map(({ source }) => source).join('|')})`), '')
        .replace(/\s+(?:다\s)?\S*[했았었썼봤렸쳤꿨겼샀]\S*\s*$/, '').replace(/^\s*(?:어제|그제|아까|방금)\s+/, '').trim();
      const title = readDate(trimFiller(subject.replace(/(?:메일|카톡|문자|잔디)(?:로|으로)\s*/g, '')), today).rest
        .replace(/(?:은|는|이|가|을|를)$/, '').trim();
      const found = change(op, subject, { note: said });
      // 비슷한 일이 있어도 그 일이 아닐 수 있다. 그때는 끝낸 일로 새로 남길 수 있게 제목을 함께 준다.
      if (found) return found.choices && title && op !== 'ready' ? { ...found, title, owner: assignee } : found;
      // 목록에 없던 일은 끝낸 일로 새로 적는다.
      if (title) return { op: 'create', said, task: title, assignee, done: true, note: said };
      return lost('done', { note: said });
    }

    const own = readDate(rest, today);
    if (own.date) front = own.first ? own : null;
    const when = own.date || !front ? own : { ...front, rest: own.rest };
    let task = toTitle(when.rest);
    // 「길동에게 견적 확인」은 길동에게 맡기는 말이다. 끝에 「맡겨 줘」가 없어도 대표의 말이면 그렇게 읽고, 넣기 전에 누구 일인지 보여 준다.
    // 짐작한 사람(guess)은 새로 적는 일에만 쓴다. 있던 일을 미루거나 끝낼 때 남의 일을 고르면 안 된다.
    let hint = '';
    if (manager && !group.name) {
      const to = who.toward(when.rest);
      const theirs = to && toTitle(to.rest);
      const handed = theirs && to.name !== me && (told || !OWN_ERRAND.test(theirs));
      if (to) delete group.guess;
      if (handed) { group.guess = to.name; task = theirs; }
      if (group.guess) {
        assignee = group.guess;
        hint = `${assignee}에게 맡깁니다`;
      } else if (to && to.name !== me) hint = `내 할 일로 넣습니다. ${to.name}에게 맡기려면 끝에 「맡겨 줘」를 붙여 주세요`;
    }
    // 「내일 회의」는 일이지만 「내일 마무리할게」는 무엇을 마무리하는지 모른다.
    const vague = own.date ? /^(?:마무리|확인|정리|체크|점검|수정|검토|준비|공유|전달|업데이트)$/ : new RegExp(`^(?:${ACTION})$`);
    if (!task || vague.test(task)) return { op: 'none', said, message: '무엇을 하는지 함께 적어 주세요' };
    const later = when.date && !when.until && when.date > today;
    const due = when.until ? when.date : null;
    const same = !later && tasks.find((item) => item.assignee === assignee && !(due && item.due_date && due !== item.due_date) && sameTitle(item.task, task));
    if (same) return { op: 'none', said, task, message: '이미 목록에 있는 일입니다' };
    return {
      op: 'create', said, task, assignee, ...(hint ? { hint } : {}),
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
    // 지우는 일은 아직 고르지 않았어도 짐작한 일이 하나면 그 일로 보고 견준다.
    const id = item.id || (item.choices?.length === 1 ? item.choices[0].id : null);
    if (item.op === 'none' || (item.op !== 'create' && !id)) continue;
    const key = item.op === 'create' ? [item.assignee, item.date, item.due_date, joined(split(item.task))].join('|') : id;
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
        skip(item, '위에 같은 일이 있습니다. 다른 일이면 제목을 다르게 적어 주세요');
      }
    }
  }
  return items;
}
