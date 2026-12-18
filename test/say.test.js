import { describe, expect, test } from 'vitest';
import { EXAMPLES, managerExample, findTask, readDate, readSaying, readSignature, signText, toTitle } from '../modules/say.js';

const TODAY = '2026-12-16'; // 수요일
const NAMES = ['홍길동', '김철수', '박영희', '이민지'];
const TASKS = [
  ['1', '제안서', '홍길동'], ['2', '재고 확인', '홍길동'], ['3', '의자 상세페이지 수정', '홍길동'], ['4', '포장재 발주', '홍길동'],
  ['5', '호텔 납품 견적서', '홍길동'], ['6', '카페 거래처 견적서', '홍길동'], ['7', '창고 위탁 계약 진행', '김철수'],
].map(([id, task, assignee]) => ({ id, task, assignee }));
const boss = (text, tasks = TASKS) => readSaying(text, { today: TODAY, me: '홍길동', manager: true, names: NAMES, tasks });
const member = (text) => readSaying(text, { today: TODAY, me: '이민지', names: NAMES, tasks: [{ id: '9', task: '후기 모으기', assignee: '이민지' }] });
// 지우는 일은 늘 사람이 고른다. 이때는 맨 앞에 내놓은 후보를 본다.
const offered = (item) => item.id ?? item.choices[0].id;
const brief = (items) => items.map(({ said, choices, ...item }) => item);

describe('말로 적은 글 읽기', () => {
  test('이어서 말한 세 가지를 세 줄로 나눈다', () => {
    const three = ['재고 파악', '견적서 쓰기', '상세페이지 보기'];
    for (const text of ['오늘 재고 정리하고 견적서 쓰고 상세페이지 볼 거야', '1. 재고 정리 2. 견적서 쓰기 3. 상세페이지 보기',
      '재고 정리\n견적서 쓰기\n상세페이지 보기', '오늘 할 일은 재고 정리, 견적서 쓰기, 상세페이지 보기',
      '어 일단 재고 정리해야 돼 그리고 견적서 써야 돼 그다음에 상세페이지 봐야 될 것 같아요']) {
      expect(boss(text).map(({ op, task }) => [op, task]), text)
        .toEqual(['재고 정리', three[1], three[2]].map((task) => ['create', task]));
    }
  });

  test('군더더기와 늘어진 말끝을 뺀다', () => {
    expect(brief(boss('어 그 오늘은 일단 박스 주문부터 해야 될 것 같고요'))).toEqual([{ op: 'create', task: '박스 주문', assignee: '홍길동' }]);
    expect(['광고 세팅', '창고 정리', '매출 보고 자료 만들기', '거래처하고 통화', '인스타 올릴 사진 고르기'].map(toTitle))
      .toEqual(['광고 세팅', '창고 정리', '매출 보고 자료 만들기', '거래처하고 통화', '인스타 올릴 사진 고르기']);
    expect(boss('거래처하고 통화')).toHaveLength(1);
    expect(boss('창고 정리')).toHaveLength(1);
  });

  test('미리 정해 두지 않은 동사도 나누고, 이름말은 나누지 않는다', () => {
    const titles = (text) => boss(text).map(({ task }) => task);
    expect(titles('오늘 샘플 사진 고르고 배너 문구 정리하고 거래처 통화할 거야')).toEqual(['샘플 사진 고르기', '배너 문구 정리', '거래처 통화']);
    expect(titles('상자 옮기고 화면 띄우고 글자 지울 거야')).toEqual(['상자 옮기기', '화면 띄우기', '글자 지우기']);
    expect(titles('샘플 사진 고를 거야')).toEqual(['샘플 사진 고르기']);
    for (const text of ['냉장고 청소', '로고 수정', '중고 매입 알아보기', '할인 빼고 계산', '주간 보고 쓰기']) expect(boss(text), text).toHaveLength(1);
  });

  test('평소 말투로 길게 말해도 읽는다', () => {
    const lines = (text) => boss(text).map((item) => [item.op, item.task, item.assignee, item.date || item.due_date].filter(Boolean).join(' '));
    expect(lines('오늘 할 3가지. 첫 번째는 광고 예산 조정하는 거고, 두 번째는 사무실 이전 결정하는 거고, 세 번째는 샘플 만드는 거야.'))
      .toEqual(['create 광고 예산 조정 홍길동', 'create 사무실 이전 결정 홍길동', 'create 샘플 만들기 홍길동']);
    expect(lines('오늘은 다음 세 가지를 진행합니다.\n- 쿠폰 결정\n- 업체 연락\n- 강의 초안 작성')).toHaveLength(3);
    expect(lines('쿠폰 결정해야 되고 업체한테 전화해야 되고 강의 초안도 좀 써야 될 것 같아'))
      .toEqual(['create 쿠폰 결정 홍길동', 'create 업체한테 전화 홍길동', 'create 강의 초안 쓰기 홍길동']);
    expect(lines('민지는 광고 점검 내일까지 하고 영희는 설명서 금요일까지 보내라고 해 줘'))
      .toEqual(['create 광고 점검 이민지 2026-12-17', 'create 설명서 보내기 박영희 2026-12-18']);
    expect(lines('재고 확인은 다 됐고 포장재 발주는 다음 주로 미루자')).toEqual(['done 재고 확인 홍길동', 'move 포장재 발주 홍길동 2026-12-21']);
    expect(lines('제안서랑 재고 확인 둘 다 끝났어')).toEqual(['done 제안서 홍길동', 'done 재고 확인 홍길동']);
    expect(boss('호텔 견적서 어제 보냈고 답 기다리는 중이야').map(({ op }) => op)).toEqual(['sent', 'none']);
    expect(boss('오늘은 딱히 없어')).toEqual([]);
  });

  test('같은 일을 두 번 말하면 한 번만 넣고, 보냈고 끝났다고 하면 끝난 것으로 본다', () => {
    expect(boss('박스 주문\n박스 주문').map(({ op }) => op)).toEqual(['create', 'none']);
    expect(boss('제안서 보냈어. 제안서 끝났어').map(({ op }) => op)).toEqual(['done', 'none']);
    expect(boss('제안서 끝났어. 제안서 보냈어').map(({ op }) => op)).toEqual(['done', 'none']);
    expect(boss('제안서 다 만들었어. 제안서 보냈어').map(({ op }) => op)).toEqual(['sent', 'none']);
    for (const text of ['제안서 지워 줘. 제안서 끝났어', '제안서 끝났어. 제안서 지워 줘', '제안서 끝났어. 제안서 내일로 미뤄 줘']) {
      expect(boss(text).map(({ op }) => op), text).toEqual(['none', 'none']);
    }
    expect(boss('오늘 박스 주문\n내일 박스 주문').map(({ op }) => op)).toEqual(['create', 'create']);
    expect(boss('박스 주문. 박스 주문 끝났어')).toMatchObject([{ op: 'create', done: true }, { op: 'none' }]);
    expect(boss('상세페이지는 영희 답 기다려. 상세페이지는 금요일로 미뤄 줘').map(({ op }) => op)).toEqual(['wait', 'move']);
  });

  test('엇갈린 말은 몇 번을 되풀이해도 넣지 않는다', () => {
    const [end, drop, put] = ['제안서 끝났어', '제안서 지워 줘', '제안서 내일로 미뤄 줘'];
    for (const said of [[end, drop, drop], [drop, end, drop], [drop, drop, end], [drop, put, drop], [end, end, drop, drop]]) {
      expect(boss(said.join('. ')).every(({ op }) => op === 'none'), said.join()).toBe(true);
    }
    expect(boss(`${drop}. ${drop}. ${drop}`).map(({ op }) => op)).toEqual(['remove', 'none', 'none']);
    expect(boss('제안서 내일로 미뤄 줘. 제안서 금요일로 미뤄 줘. 제안서 내일로 미뤄 줘').every(({ op }) => op === 'none')).toBe(true);
  });

  test('한 글자나 숫자가 우연히 들어간 일은 바로 고르지 않는다', () => {
    const only = (title) => [{ id: '1', task: title, assignee: '홍길동' }];
    for (const [text, title] of [['1 지워 줘', '10월 정산'], ['1차 정산 지워 줘', '11차 정산'], ['A 지워 줘', 'A 계약서'], ['정산 1 지워 줘', '정산 12'],
      ['1/2인치 호스 발주 지워 줘', '12인치 호스 발주'], ['12인치 호스 발주 끝났어', '1/2인치 호스 발주'], ['1 2인치 호스 발주 끝났어', '12인치 호스 발주'],
      ['2인치 호스 발주 지워 줘', '1/2인치 호스 발주'], ['1.5kg 포장 끝났어', '125kg 포장'], ['15kg 포장 지워 줘', '1.5kg 포장']]) {
      expect(boss(text, only(title))[0].id ?? null, text).toBeNull();
    }
    expect(offered(boss('10월 정산 지워 줘', only('10월 정산'))[0])).toBe('1');
    expect(boss('A 계약서 끝났어', only('A 계약서'))[0]).toMatchObject({ op: 'done', id: '1' });
    for (const title of ['1/2인치 호스 발주', '12인치 호스 발주', '1.5kg 포장', '12/24 납품 확인']) {
      expect(boss(`${title} 끝났어`, only(title))[0], title).toMatchObject({ op: 'done', id: '1' });
    }
  });

  test('띄어쓰기가 다른 제목이 섞여 있어도 남의 일을 고르지 않는다', () => {
    const pair = (first, second) => [{ id: '1', task: first, assignee: '홍길동' }, { id: '2', task: second, assignee: '김철수' }];
    for (const said of ['지워 줘', '끝났어']) {
      expect(offered(boss(`A 계약서 ${said}`, pair('A계약서', 'A 계약서 검토'))[0]), said).toBe('1');
      for (const [first, second] of [['A계약서 초안', 'A 계약서 검토'], ['AS 계약서', 'A 계약서 검토본'], ['새계약서 초안', '새 계약서 검토']]) {
        const [item] = boss(`${first.startsWith('새') ? '새' : 'A'} 계약서 ${said}`, pair(first, second));
        expect([item.id, item.choices.length], first + said).toEqual([null, 2]);
      }
    }
  });

  test('서로 다른 제목끼리는 어떤 짝으로 놓아도 바로 고르지 않고, 제 이름으로는 바로 고른다', () => {
    const titles = ['1/2인치 호스', '1.2인치 호스', '1 2인치 호스', '12인치 호스', '1-2인치 호스', '2인치 호스', '1인치 호스', '1,200개 발주', '1.200개 발주', '200개 발주',
      '12/24 납품', '1/24 납품', '24 납품', 'A 계약서', 'B 계약서', 'AS 계약서', 'A1 계약서', 'A12 계약서', '1차 정산', '11차 정산', '1월 정산', '10월 정산'];
    const only = (title) => [{ id: '1', task: title, assignee: '김철수' }];
    for (const said of titles) {
      for (const title of titles) {
        for (const end of ['지워 줘', '끝났어']) {
          expect(Boolean(boss(`${said} ${end}`, only(title))[0].id), `${said} ${end} → ${title}`).toBe(said === title && end === '끝났어');
        }
      }
    }
  });

  const listed = (...pairs) => pairs.map(([task, assignee = '홍길동'], index) => ({ id: String(index + 1), task, assignee }));

  test('뜻이 다른 제목은 바로 고르지 않는다', () => {
    for (const [said, title] of [['1 / 2인치 호스 발주', '1 2인치 호스 발주'], ['배합비 1 : 2 테스트', '배합비 2 : 1 테스트'], ['3 + 1 행사 등록', '3 - 1 행사 등록'],
      ['택배 1 + 1 행사 등록', '택배 1 행사 등록'], ['냉동실 -18도 점검', '냉동실 18도 점검'], ['A-1 박스 발주', 'A1 박스 발주'], ['오전 출고 확인', '오후 출고 확인'],
      ['견적서 메일 발송', '견적서 카톡 발송'], ['포장재 입고 확인', '포장재 미입고 확인'], ['1차 샘플 발주', '1차 샘플 발주 취소'], ['매장에서 본사로 배송', '본사에서 매장으로 배송'],
      ['냉동고 온도 점검', '냉장고 온도 점검'], ['상품 재고 확인', '상품 재고 정리'], ['거래처에 견적서 발송', '견적서 발송']]) {
      for (const end of ['지워 줘', '끝났어']) {
        const items = boss(`${said} ${end}`, listed([title, '김철수']));
        expect(items.map(({ id }) => id ?? null), `${said} ${end} → ${title}`).toEqual([null]);
      }
      expect(boss(`${title} 끝났어`, listed([title]))[0].id, title).toBe('1');
    }
    expect(boss('상품 재고 확인했어', listed(['상품 재고 정리']))[0].id ?? null).toBeNull();
    expect(boss('포장재 발주 취소했어')[0].id ?? null).toBeNull();
  });

  test('말한 낱말이 빠진 일이나 반대되는 일은 바로 끝내지 않는다', () => {
    for (const [said, title] of [['상품 주문', '상품 반품'], ['상품 결제', '상품 해지'], ['거래처 입금', '거래처 출금'], ['박스 구매', '박스 반품'], ['박스 발주', '박스 폐기'],
      ['사업자 등록', '사업자 폐업'], ['상품 입고', '상품 반송'], ['얼음 10개 포장', '얼음 10개 폐기'], ['견적서 메일 발송', '견적서 팩스 발송'], ['출고 확인', '출고 확인서 폐기'],
      ['발주 보류', '발주 보류 해제'], ['상품 출고', '상품 출고 중지'], ['견적서 발송', '견적서 발송하지 않기'], ['상품 발주', '상품 발주 안 하기'], ['10만 원 입금', '10원 입금'],
      ['1 2차 납품 확인', '1, 2차 납품 확인'], ['-18도 점검', '18도 점검']]) {
      for (const end of ['지워 줘', '끝났어', '내일로 미뤄 줘']) expect(boss(`${said} ${end}`, listed([title]))[0].id ?? null, `${said} ${end} → ${title}`).toBeNull();
    }
    expect(boss('견적서 거래처에 메일로 보냈어', listed(['견적서']))[0].id).toBe('1');
    for (const [said, title] of [['상품 발주 끝났어', '상품 발주 철회'], ['상품 발주 끝났어', '상품 발주 안 함'], ['상품 발주 끝났어', '상품 발주 하지 마세요'], ['발주 보류 끝났어', '발주 보류 풀기'],
      ['출고 확인 끝났어', '출고 확인 안 됨'], ['재고 확인 끝났어', '재고 확인 제외'], ['상품 발주 안 하기 내일로 미뤄 줘', '상품 발주 하기'], ['안 보낸 견적서 내일로 미뤄 줘', '견적서'],
      ['보낸 견적서 확인 끝났어', '견적서 확인'], ['제주도 배송 확인 끝났어', '제주 배송 확인'], ['매장에 견적서 보냈어', '본사 견적서'], ['서울 본사에 견적서 보냈어', '서울 지점 견적서'],
      ['견적서 메일로 보냈어', '견적서 카카오톡 발송'], ['견적서 메일로 보냈어', '견적서 SMS 발송']]) {
      expect(boss(said, listed([title]))[0].id ?? null, `${said} → ${title}`).toBeNull();
    }
    expect(boss('견적서 메일로 보냈어', listed(['견적서 팩스 발송']))[0].id ?? null).toBeNull();
    for (const [said, title] of [['10만 개 발주', '10개 발주'], ['100만 원 송금', '100원 송금'], ['제주도 배송 확인', '제주 배송 확인'], ['보낸 견적서 확인', '견적서 확인']]) {
      expect(boss(`${said} 지워 줘`, listed([title]))[0].id ?? null, said).toBeNull();
    }
    expect(boss('-18도 점검 지워 줘', listed(['18도 점검', '김철수'], ['-18도 점검', '박영희']))[0].choices.map(({ id }) => id)).toEqual(['2']);
  });

  test('똑같은 제목이 있으면 짧은 제목이나 남의 일보다 먼저 고른다', () => {
    for (const [first, second] of [['오전 출고 확인', '출고 확인'], ['제주도 배송 확인', '제주 배송 확인'], ['1 2인치 호스', '1/2인치 호스'], ['10 ~ 20개 포장', '10개 포장'], ['1, 2차 납품 확인', '2차 납품 확인']]) {
      for (const end of ['지워 줘', '끝났어']) expect(offered(boss(`${first} ${end}`, listed([second, '김철수'], [first, '박영희']))[0]), first + end).toBe('2');
    }
    const many = listed(...['1/2', '1.2', '12', '1-2', '2', '1', '1 2'].map((size) => [`${size}인치 호스`]));
    expect(boss('1 2인치 호스 끝났어', many)[0].id).toBe('7');
  });

  test('지우는 일은 늘 고르게 한다', () => {
    expect(boss('제안서 지워 줘')[0]).toMatchObject({ op: 'remove', id: null, choices: [{ id: '1' }] });
    expect(boss('상세페이지 지워 줘')[0]).toMatchObject({ op: 'remove', id: null });
    expect(boss('상세페이지 끝났어')[0]).toMatchObject({ op: 'done', id: '3' });
  });

  test('돌려 말하거나 고쳐 말하면 넣지 않는다', () => {
    for (const text of ['재고 확인 지워 줘도 되는지 확인해 줘', '재고 확인 지워 줘야 할지 검토', '재고 확인 지워 줘서 고마워', '재고 확인 끝났어 아니 아직이야', '재고 확인 미룰지 검토',
      '재고 확인 지워 줘, 잠깐 지우지 마', '재고 확인 지워 줘 아니, 지우지 마', '재고 확인 지워 줘 라고 했어', '재고 확인 끝났어 아니, 아직이야', '재고 확인 끝났어? 아니 아직이야']) {
      expect(boss(text).map(({ op }) => op), text).toEqual(['none']);
    }
  });

  test('제목을 말한 그대로 남긴다', () => {
    for (const title of ['1/2 인치 호스 발주', '포장재 1/5 kg 계량', '냉동실 -18도 점검', '상품 출고', '냉동고 온도 점검', 'A-1 박스 발주', '-18도 점검',
      '우유 1/2 리터 계량', '원액 1/2 mL 계량', '소금 1/2 티스푼 계량']) {
      expect(brief(boss(title)), title).toEqual([{ op: 'create', task: title, assignee: '홍길동' }]);
    }
    for (const title of ['배송 확인', '배너 수정', '병원 예약', '개인 면담', '거래처 정산']) {
      expect(boss(`12/24 ${title}`)[0], title).toMatchObject({ op: 'create', task: title, date: '2026-12-24' });
    }
    expect(boss('목요일까지 거래처 정산\n금요일까지 거래처 정산').map(({ due_date }) => due_date)).toEqual(['2026-12-17', '2026-12-18']);
    expect(boss('1 2차 납품 확인\n1, 2차 납품 확인\n-18도 점검\n18도 점검').every(({ op }) => op === 'create')).toBe(true);
    expect(boss('냉동실 -18도 점검\n냉동실 18도 점검\nA-1 박스 발주\nA1 박스 발주').every(({ op }) => op === 'create')).toBe(true);
  });

  test('흔히 말하는 날짜를 읽고, 이어 말한 일에도 같은 날짜를 넣는다', () => {
    for (const [said, task, date] of [['상품 12/24 배송 확인', '상품 배송 확인', '2026-12-24'], ['12/24(목) 배너 수정', '배너 수정', '2026-12-24'], ['2026-12-24 병원 예약', '병원 예약', '2026-12-24'],
      ['12.24 개인 면담', '개인 면담', '2026-12-24'], ['다음 달 25일 거래처 정산', '거래처 정산', '2027-01-25'], ['2027년 12월 24일 거래처 방문', '거래처 방문', '2027-12-24'], ['3일 뒤 거래처 방문', '거래처 방문', '2026-12-19'],
      ['2주 뒤 거래처 방문', '거래처 방문', '2026-12-30'], ['12/24 배송', '배송', '2026-12-24'], ['내일 회의', '회의', '2026-12-17'], ['다음 주 월요일 미팅', '미팅', '2026-12-21'], ['내일 발주', '발주', '2026-12-17']]) {
      expect(brief(boss(said)), said).toEqual([{ op: 'create', task, assignee: '홍길동', date }]);
    }
    for (const [said, due] of [['12월 말까지 창고 정리', '2026-12-31'], ['1월 말까지 창고 정리', '2027-01-31'], ['금요일까지 정산', '2026-12-18'], ['금요일 오후 3시까지 거래처 정산', '2026-12-18']]) {
      expect(boss(said)[0], said).toMatchObject({ op: 'create', due_date: due });
    }
    expect(boss('내일 매장 청소하고 발주 정리하고 금요일에 샘플 포장').map(({ date }) => date)).toEqual(['2026-12-17', '2026-12-17', '2026-12-18']);
    expect(boss('내일 매장 청소. 샘플 포장').map(({ date }) => date)).toEqual(['2026-12-17', undefined]);
    for (const title of ['1/2 봉지 계량', '1/2 킬로그램 포장', '1/2 인분 준비']) expect(brief(boss(title)), title).toEqual([{ op: 'create', task: title, assignee: '홍길동' }]);
    expect(boss('내일 마무리할게')[0].op).toBe('none');
  });

  test('오늘 목록에 있는 일도 다른 날 것은 새로 넣는다', () => {
    expect(boss('재고 확인')[0].op).toBe('none');
    expect(boss('내일 재고 확인')[0]).toMatchObject({ op: 'create', date: '2026-12-17' });
  });

  test('날짜는 말한 대로만 넣고, 까지라고 할 때만 기한으로 본다', () => {
    expect(brief(boss('내일 거래처에 샘플 메일 보내기'))).toEqual([{ op: 'create', task: '거래처에 샘플 메일 보내기', assignee: '홍길동', date: '2026-12-17' }]);
    expect(brief(boss('금요일까지 배너 수정'))).toEqual([{ op: 'create', task: '배너 수정', assignee: '홍길동', due_date: '2026-12-18' }]);
    for (const [text, date] of [['오늘', TODAY], ['모레', '2026-12-18'], ['월요일에', '2026-12-21'], ['다음 주 화요일', '2026-12-22'],
      ['다음 주에', '2026-12-21'], ['20일', '2026-12-20'], ['3일', '2027-01-03'], ['1월 5일까지', '2027-01-05'], ['12/24', '2026-12-24'], ['이달 말까지', '2026-12-31']]) {
      expect(readDate(`${text} 회의`, TODAY), text).toMatchObject({ date, rest: '회의' });
    }
    expect(readDate('교육 2일차', TODAY).date).toBeNull();
    expect(readDate('13월 45일 회의', TODAY).date).toBeNull();
  });

  test('끝남, 보냄, 다 만듦을 있던 일에 잇는다', () => {
    expect(boss('재고 확인 끝났어')[0]).toMatchObject({ op: 'done', id: '2', note: '재고 확인 끝났어' });
    expect(boss('제안서 거래처에 메일로 보냈어')[0]).toMatchObject({ op: 'sent', id: '1' });
    expect(boss('제안서 다 만들었어')[0]).toMatchObject({ op: 'ready', id: '1' });
    expect(boss('어제 보낸 제안서 거래처에서 좋다고 답 왔어 끝났어')).toHaveLength(1);
    expect(boss('어제 보낸 제안서 거래처에서 좋다고 답 왔어 끝났어')[0]).toMatchObject({ op: 'done' });
    expect(boss('재고 확인 끝났어 제안서 보냈어').map(({ op, id }) => [op, id])).toEqual([['done', '2'], ['sent', '1']]);
    expect(brief(boss('은행 서류 제출했어'))).toEqual([{ op: 'create', task: '은행 서류 제출', assignee: '홍길동', done: true, note: '은행 서류 제출했어' }]);
  });

  test('아직 안 한 일을 끝난 일로 바꾸지 않는다', () => {
    for (const text of ['제안서 아직 안 보냈어', '재고 확인 못 했어', '제안서 답 왔어', '재고 확인 하지 않았어', '재고 확인 완료 못했어',
      '재고 확인 아직 덜 했어', '재고 확인 깜빡했어', '재고 확인 시작했어', '재고 확인 끝났어?', '제안서 보내지 않았어', '샘플 도착했어', '문제가 생겼어',
      '제안서 삭제하지 마', '제안서 지워지면 안 돼', '재고 확인 거의 다 했어']) {
      expect(boss(text).map(({ op }) => op), text).toEqual(['none']);
    }
    for (const [text, title] of [['제안서 보낼 예정이야', '제안서 보내기'], ['제안서 보냈는지 확인해 줘', '제안서 보냈는지 확인'], ['지난주 보냈던 샘플 정리하기', '지난주 보냈던 샘플 정리']]) {
      expect(boss(text).map(({ op, task }) => [op, task]), text).toEqual([['create', title]]);
    }
    expect(boss('제안서 삭제할 필요 없어')[0].op).not.toBe('remove');
  });

  test('미룸, 막힘, 기다림, 지움을 읽는다', () => {
    expect(boss('상세페이지 내일로 미뤄 줘')[0]).toMatchObject({ op: 'move', id: '3', date: '2026-12-17' });
    expect(boss('상세페이지는 금요일로 미뤄 줘')[0]).toMatchObject({ op: 'move', id: '3', date: '2026-12-18' });
    expect(boss('포장재 발주는 샘플이 안 와서 막혔어')[0]).toMatchObject({ op: 'block', id: '4', note: '샘플이 안 와서' });
    expect(boss('상세페이지는 영희 답 기다리고 있어')[0]).toMatchObject({ op: 'wait', id: '3', note: '박영희' });
    expect(boss('제안서 거래처 답이 아직 안 왔어')[0]).toMatchObject({ op: 'wait', id: '1', note: '거래처' });
    // 상대를 뒤에 적으면 앞말은 모두 일 이름으로 읽는다.
    expect(boss('상세페이지 답 기다림: 영희')[0]).toMatchObject({ op: 'wait', id: '3', note: '박영희' });
    expect(boss('상세페이지는 답 기다림 : 인쇄소 김 대리.')[0]).toMatchObject({ op: 'wait', id: '3', note: '인쇄소 김 대리' });
    expect(boss('답 기다림: 영희')[0]).toMatchObject({ op: 'wait', id: null, note: '박영희' });
    // 띄어 쓴 자리 이름은 앞 낱말로 자르지 않는다.
    const seats = { today: TODAY, me: '이민지', names: ['대표', '대표 폰(비서)', '이민지'], tasks: [{ id: '9', task: '후기 모으기', assignee: '이민지' }] };
    expect(['후기 모으기 답 기다림: 대표 폰(비서)', '후기 모으기 답 기다림: 대표'].map((said) => readSaying(said, seats)[0].note)).toEqual(['대표 폰(비서)', '대표']);
    // 없는 날짜를 적어도 멈추지 않는다.
    expect(() => boss('2026-00-10 상세페이지 끝났어')).not.toThrow();
    expect(boss('포장재 발주 지워 줘')[0]).toMatchObject({ op: 'remove', id: null, choices: [{ id: '4' }] });
    expect(member('후기 모으기 지워 줘')[0].op).toBe('none');
  });

  test('비슷한 일이 여럿이면 고르게 하고, 없으면 목록을 보여 준다', () => {
    const [item] = boss('견적서 보냈어');
    expect([item.op, item.id, item.choices.map(({ id }) => id).sort()]).toEqual(['sent', null, ['5', '6']]);
    expect(boss('호텔 견적서 보냈어')[0].id).toBe('5');
    for (const [text, op] of [['부산 견적서 지워 줘', 'remove'], ['부산 견적서 끝났어', 'done']]) {
      expect(boss(text)[0], text).toMatchObject({ op, id: null });
    }
    expect(boss('A 계약서 지워 줘', [{ id: 'b', task: 'B 계약서', assignee: '홍길동' }])[0]).toMatchObject({ op: 'remove', id: null });
    expect(boss('제안서 삭제해 줘야 해?')[0].op).toBe('none');
    expect(boss('상세페이지 내일로 미뤄 줄래?')[0]).toMatchObject({ op: 'move', id: '3' });
    expect(boss('내가 창고 계약 끝냈어')[0]).toMatchObject({ op: 'create', done: true, assignee: '홍길동' });
    expect(boss('없는 일은 막혔어')[0]).toMatchObject({ op: 'block', id: null });
    expect(findTask('어제 그', TASKS)).toEqual({ task: null, choices: [] });
  });

  test('대표는 남에게 맡기고, 이어 말한 일도 같은 사람에게 간다. 팀원은 막는다', () => {
    expect(brief(boss('철수한테 거래처 견적서 맡겨 줘'))).toEqual([{ op: 'create', task: '거래처 견적서', assignee: '김철수' }]);
    expect(boss('영희는 배너 수정하고 후기 정리하고 사진 찍기').map(({ assignee, task }) => [assignee, task]))
      .toEqual([['박영희', '배너 수정'], ['박영희', '후기 정리'], ['박영희', '사진 찍기']]);
    expect(boss('철수는 창고 계약 끝났어')[0]).toMatchObject({ op: 'done', id: '7' });
    expect(boss('김철수 팀장 근로계약서 확인')[0]).toMatchObject({ op: 'create', assignee: '홍길동', task: '김철수 팀장 근로계약서 확인' });
    expect(member('철수한테 거래처 견적서 맡겨 줘')[0].op).toBe('none');
    expect(member('오늘 사진 고르기')[0]).toMatchObject({ op: 'create', assignee: '이민지' });
  });

  test('「누구에게 …」로 시작한 대표의 말은 맡겨 줘가 없어도 그 사람 일로 읽는다', () => {
    for (const [text, assignee, task] of [
      ['김철수팀장에게 바닥과 벽 견적 언제 되는지 확인', '김철수', '바닥과 벽 견적 언제 되는지 확인'],
      ['영희 과장님께 배너 수정', '박영희', '배너 수정'],
      ['철수한테 고객 문의 답변 확인', '김철수', '고객 문의 답변 확인'],
      ['철수에게 견적서 작성해서 보내라고 해 줘', '김철수', '견적서 작성해서 보내기'],
    ]) expect(boss(text), text).toMatchObject([{ op: 'create', assignee, task, hint: `${assignee}에게 맡깁니다` }]);
    expect(boss('내일 철수에게 창고 사진 정리')[0]).toMatchObject({ assignee: '김철수', task: '창고 사진 정리', date: '2026-12-17' });
    expect(boss('철수에게 금요일까지 창고 사진 정리')[0]).toMatchObject({ assignee: '김철수', due_date: '2026-12-18' });
    expect(boss('철수에게 사진 정리하고 선반 청소').map(({ assignee }) => assignee)).toEqual(['김철수', '김철수']);
    expect(boss('철수에게 사진 정리하고 영희에게 선반 청소').map(({ assignee }) => assignee)).toEqual(['김철수', '박영희']);
  });

  test('누구에게 전화하거나 보내는 일은 말한 사람의 일로 두고, 맡기는 법을 알려 준다', () => {
    for (const text of ['철수한테 전화하기', '철수에게 전화해서 견적 확인', '김철수 팀장에게 샘플 보내기', '영희에게 메일로 사진 보내기',
      '철수에게 줄 선물 준비', '영희에게 일정 물어보기', '철수에게 자료 전달', '영희에게 필요한 의자 구매']) {
      const [item, ...more] = boss(text);
      expect(more, text).toEqual([]);
      expect(item, text).toMatchObject({ op: 'create', assignee: '홍길동' });
      expect(item.hint, text).toContain('맡겨 줘');
    }
    expect(boss('철수에게 사진 정리하고 영희한테 전화하기').map(({ assignee }) => assignee)).toEqual(['김철수', '홍길동']);
    expect(boss('영희는 배너 수정하고 철수한테 전화하기').map(({ assignee }) => assignee)).toEqual(['박영희', '박영희']);
    // 짐작한 사람은 새로 적는 일에만 쓴다. 이어서 「내가」라고 하거나 있던 일을 바꾸는 말은 그 사람 일을 건드리지 않는다.
    const both = [{ id: 'a', task: '재고 확인', assignee: '홍길동' }, { id: 'b', task: '재고 확인', assignee: '김철수' }];
    for (const rest of ['재고 확인 내일로 미뤄 줘', '재고 확인은 자재가 없어서 막혔어', '재고 확인은 영희 답 기다리고 있어', '재고 확인 끝났어']) {
      expect(boss(`철수에게 사진 정리하고 내가 ${rest}`, both)[1].id, rest).toBe('a');
      expect(boss(`철수에게 사진 정리하고 ${rest}`, both)[1].id, rest).toBeNull();
    }
    expect(boss('철수에게 사진 정리하고 내가 창고 청소').map(({ assignee }) => assignee)).toEqual(['김철수', '홍길동']);
    expect(boss('철수에게 사진 정리하고 영희는 제품 촬영하고 민지한테 전화하기').map(({ assignee }) => assignee)).toEqual(['김철수', '박영희', '박영희']);
    expect(boss('홍길동에게 온 우편 확인')[0]).toMatchObject({ assignee: '홍길동', task: '홍길동에게 온 우편 확인' });
    // 팀원의 말은 전과 같이 본인 일이다.
    expect(member('철수에게 창고 사진 확인')[0]).toMatchObject({ op: 'create', assignee: '이민지', task: '철수에게 창고 사진 확인' });
    expect(member('철수에게 창고 사진 확인')[0].hint).toBeUndefined();
  });

  test('며칠 미루자는 말은 오늘부터 세고, 기다리고 있다는 말은 나누지 않는다', () => {
    for (const [text, date] of [['이틀만 미뤄 줘', '2026-12-18'], ['3일 더 미뤄 줘', '2026-12-19'], ['일주일 미뤄 줘', '2026-12-23'], ['2주 연기해 줘', '2026-12-30'], ['1월 3일로 미뤄 줘', '2027-01-03'], ['1월  3일 미뤄 줘', '2027-01-03']]) {
      expect(boss(`상세페이지 ${text}`), text).toMatchObject([{ op: 'move', id: '3', date }]);
    }
    expect(boss('상세페이지는 인쇄소 답 기다리고 있어')).toMatchObject([{ op: 'wait', id: '3', note: '인쇄소' }]);
    expect(boss('오늘 냉동고 온도 기록하고 포장지 발주').map(({ task }) => task)).toEqual(['냉동고 온도 기록', '포장지 발주']);
    expect(boss('오늘 선반 청소하고 계약서 검토')).toHaveLength(2);
    expect(boss('선반 치우고 계좌 확인')).toHaveLength(2);
  });

  test('맨 앞 세 글자 서명과 작성·지시·승인 줄을 떼고 나머지만 일로 읽는다', () => {
    const { by, rest } = readSignature('[CHC→SOX*]\n작성자: [CHX]\n지시: 홍길동 12번\n상세페이지 끝났어');
    expect(by).toEqual({ code: 'SOX', from: 'CHC', auto: true, author: '[CHX]', directed: '홍길동 12번' });
    expect(boss(rest)).toMatchObject([{ op: 'done', id: '3' }]);
    expect(readSignature('[C?X] 샘플 발송 끝났어')).toEqual({ by: { code: 'C?X' }, rest: '샘플 발송 끝났어' });
    for (const text of ['[긴급] 재고 확인', '[B2B] 견적서', '[SNS] 게시', '[NEW] 상품', '[SLA] 견적서 끝났어', 'CHC 재고 확인', '승인: 홍길동', '재고 확인 [CHC]', '']) {
      expect(readSignature(text)).toEqual({ by: null, rest: text });
    }
    expect(readSignature('[SOX]\n작성: 홍길동\n요청:\n상세페이지 끝났어')).toEqual({ by: { code: 'SOX', author: '홍길동' }, rest: '상세페이지 끝났어' });
    expect(readSignature('[SOX] 요청: 재고 확인').rest).toBe('요청: 재고 확인');
    expect([signText({ code: 'CHX' }), signText(by)]).toEqual(['[CHX]', '[CHC→SOX*]']);
  });

  test('화면에 띄우는 예시는 모두 읽을 수 있고, 이미 있는 일은 다시 만들지 않는다', () => {
    for (const text of [...EXAMPLES, managerExample('김철수')]) expect(boss(text).every(({ op }) => op !== 'none' || text === EXAMPLES[0]), text).toBe(true);
    expect(brief(boss(managerExample('김철수')))).toEqual([{ op: 'create', task: '거래처 견적서', assignee: '김철수', due_date: '2026-12-18' }]);
    expect(boss('오늘 재고 확인')[0].op).toBe('none');
    expect(boss('   ')).toEqual([]);
  });
});
