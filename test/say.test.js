import { describe, expect, test } from 'vitest';
import { EXAMPLES, managerExample, findTask, readDate, readSaying, toTitle } from '../modules/say.js';

const TODAY = '2026-12-16'; // 수요일
const NAMES = ['홍길동', '김철수', '박영희', '이민지'];
const TASKS = [
  ['1', '제안서', '홍길동'], ['2', '재고 확인', '홍길동'], ['3', '의자 상세페이지 수정', '홍길동'], ['4', '포장재 발주', '홍길동'],
  ['5', '호텔 납품 견적서', '홍길동'], ['6', '카페 거래처 견적서', '홍길동'], ['7', '창고 위탁 계약 진행', '김철수'],
].map(([id, task, assignee]) => ({ id, task, assignee }));
const boss = (text, tasks = TASKS) => readSaying(text, { today: TODAY, me: '홍길동', manager: true, names: NAMES, tasks });
const member = (text) => readSaying(text, { today: TODAY, me: '이민지', names: NAMES, tasks: [{ id: '9', task: '후기 모으기', assignee: '이민지' }] });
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
    expect(brief(boss('은행 서류 제출했어'))).toEqual([{ op: 'create', task: '은행 서류', assignee: '홍길동', done: true, note: '은행 서류 제출했어' }]);
  });

  test('아직 안 한 일을 끝난 일로 바꾸지 않는다', () => {
    for (const text of ['제안서 아직 안 보냈어', '제안서 보낼 예정이야', '재고 확인 못 했어', '제안서 답 왔어']) {
      expect(boss(text).every(({ op }) => op === 'none'), text).toBe(true);
    }
  });

  test('미룸, 막힘, 기다림, 지움을 읽는다', () => {
    expect(boss('상세페이지 내일로 미뤄 줘')[0]).toMatchObject({ op: 'move', id: '3', date: '2026-12-17' });
    expect(boss('상세페이지는 금요일로 미뤄 줘')[0]).toMatchObject({ op: 'move', id: '3', date: '2026-12-18' });
    expect(boss('포장재 발주는 샘플이 안 와서 막혔어')[0]).toMatchObject({ op: 'block', id: '4', note: '샘플이 안 와서' });
    expect(boss('상세페이지는 영희 답 기다리고 있어')[0]).toMatchObject({ op: 'wait', id: '3', note: '박영희' });
    expect(boss('제안서 거래처 답이 아직 안 왔어')[0]).toMatchObject({ op: 'wait', id: '1', note: '거래처' });
    expect(boss('포장재 발주 지워 줘')[0]).toMatchObject({ op: 'remove', id: '4' });
    expect(member('후기 모으기 지워 줘')[0].op).toBe('none');
  });

  test('비슷한 일이 여럿이면 고르게 하고, 없으면 목록을 보여 준다', () => {
    const [item] = boss('견적서 보냈어');
    expect([item.op, item.id, item.choices.map(({ id }) => id).sort()]).toEqual(['sent', null, ['5', '6']]);
    expect(boss('호텔 견적서 보냈어')[0].id).toBe('5');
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

  test('화면에 띄우는 예시는 모두 읽을 수 있고, 이미 있는 일은 다시 만들지 않는다', () => {
    for (const text of [...EXAMPLES, managerExample('김철수')]) expect(boss(text).every(({ op }) => op !== 'none' || text === EXAMPLES[0]), text).toBe(true);
    expect(brief(boss(managerExample('김철수')))).toEqual([{ op: 'create', task: '거래처 견적서', assignee: '김철수', due_date: '2026-12-18' }]);
    expect(boss('오늘 재고 확인')[0].op).toBe('none');
    expect(boss('   ')).toEqual([]);
  });
});
