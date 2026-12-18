import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dayLabel, dueLabel, installToday, isStale } from '../modules/today.js';

const DATE = '2026-12-15';
const task = (id, over = {}) => ({
  id, task: `일 ${id}`, assignee: '가', date: DATE, due_date: DATE, stage: 'planned', state: '정해짐', memo: '',
  destination: '메일', impact_area: null, waiting_for: null, waiting_task_id: null, blocked_reason: null,
  result_url: null, dispatch_record: null, reaction_note: null, original_ref: null, ready: false, ready_at: null,
  blocks_others: false, ...over,
});
const payload = (over = {}) => ({
  date: DATE, goals: [], weak_area: null, areas: ['알림', '유입', '전환', '매출', '지킴'], seat: '가', my_seat: '가',
  can_manage: false, top: [], waiting: [], waiting_on_me: [], unsent: [], ...over,
});
const manager = { can_manage: true, seats: ['가', '나', '온'] };
const rows = (count = 8) => Array.from({ length: count }, (_, index) => ({ seat: `자리${index}`, kind: 'person', current: null }));
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function mount(today, { write, flow = rows(), role = 'member' } = {}) {
  const page = new DOMParser().parseFromString(await readFile(`${process.cwd()}/index.html`, 'utf8'), 'text/html');
  document.body.replaceChildren(document.importNode(page.getElementById('section-today'), true));
  const fetcher = vi.fn(async (path, options) => {
    if (options) return write(path, options);
    const value = typeof today === 'function' ? today(path) : today;
    return value instanceof Error ? Promise.reject(value) : reply({ flow, ...value });
  });
  const board = installToday({ fetcher, tab: null });
  board.setUser({ id: 'u1', role });
  await settle();
  const root = document.getElementById('todayBoard');
  const press = async (label, scope = root) => {
    [...scope.querySelectorAll('button')].find((node) => node.textContent === label).click();
    await settle();
  };
  return { board, fetcher, root, press, status: () => root.querySelector('[role=status]').textContent };
}

describe('오늘 화면', () => {
  beforeEach(() => { document.body.replaceChildren(); });

  test('앞에는 세 건만 두고 나머지는 접힌 대기함에 둔다', async () => {
    const { root } = await mount(payload({ top: ['1', '2', '3'].map((id) => task(id)), waiting: [task('4'), task('5')] }));
    expect(root.querySelectorAll('.today-mine > .today-tasks > li')).toHaveLength(3);
    const waiting = root.querySelector('.today-waiting');
    expect(waiting.open).toBe(false);
    expect(waiting.querySelector('summary').textContent).toBe('대기함 2건');
    expect(root.querySelectorAll('[data-team-seat]')).toHaveLength(8);
  });

  test('비어 있을 때와 읽지 못했을 때를 다르게 보여 준다', async () => {
    const { root } = await mount(payload());
    expect(root.textContent).toContain('위에 말하듯 적으면 여기에 나옵니다');
    expect(root.textContent).toContain('적어 둔 일이 없습니다');
    expect(root.querySelector('.today-unsent')).toBeNull();
    const failed = await mount(new Error('down'));
    expect(failed.root.textContent).toContain('일을 불러오지 못했습니다. 다시 시도해 주세요.');
    expect(failed.root.querySelector('[data-say]').hidden).toBe(true);
  });

  const speak = (root, text) => {
    const box = root.querySelector('#todaySay');
    box.value = text;
    box.dispatchEvent(new Event('input'));
    return box;
  };
  const sent = (write) => JSON.parse(write.mock.calls[0][1].body);

  test('말한 글을 바로 나눠 보여 주고, 단추 한 번에 모두 보낸다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, press, fetcher, status } = await mount(payload({ top: [task('1', { task: '재고 확인' })] }), { write });
    expect(root.querySelector('.today-examples').textContent).toContain('견적서 쓰고');
    const box = speak(root, '오늘 배너 수정하고 견적서 쓰고 사진 고르기. 재고 확인 끝났어');
    expect(root.querySelectorAll('.today-draft li')).toHaveLength(4);
    expect(root.querySelector('.today-examples').hidden).toBe(true);
    root.querySelector('.today-draft input').value = '배너 글자 수정';
    root.querySelector('.today-draft input').dispatchEvent(new Event('input'));
    await press('이대로 넣기 (4건)');
    expect(write.mock.calls).toHaveLength(1);
    expect(write.mock.calls[0][0]).toBe('/team/today/say');
    expect(sent(write)).toEqual({ date: DATE, items: [
      { op: 'create', task: '배너 글자 수정' }, { op: 'create', task: '견적서 쓰기' }, { op: 'create', task: '사진 고르기' },
      { op: 'done', id: '1', note: '재고 확인 끝났어', task: '재고 확인', assignee: '가' },
    ] });
    expect([box.value, status()]).toEqual(['', '4건을 넣었습니다.']);
    expect(fetcher.mock.calls.filter(([, options]) => !options)).toHaveLength(2);
  });

  test('어느 일인지 모르면 고른 뒤에만 넣고, 저장하지 못하면 글과 정리한 줄이 남는다', async () => {
    const write = vi.fn(async () => reply({ error: { message: '방금 넣은 일입니다' } }, 409));
    const { root, press } = await mount(payload({ top: [task('1', { task: '호텔 견적서' }), task('2', { task: '카페 견적서' })] }), { write });
    const box = speak(root, '견적서 보냈어');
    const go = root.querySelector('[data-say] .btn-primary');
    expect(go.disabled).toBe(true);
    const pick = root.querySelector('.today-draft select');
    pick.value = '2';
    pick.dispatchEvent(new Event('change'));
    expect(go.disabled).toBe(false);
    await press('이대로 넣기 (1건)');
    expect(sent(write).items).toEqual([{ op: 'sent', id: '2', note: '견적서 보냈어', task: '카페 견적서', assignee: '가' }]);
    expect([box.value, box.readOnly, root.querySelectorAll('.today-draft li').length]).toEqual(['견적서 보냈어', false, 1]);
    expect(root.querySelector('[data-say] [data-form-error]').textContent).toBe('방금 넣은 일입니다');
  });

  test('관리자는 다른 사람의 일을 말로 맡기고 끝낸다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const flow = [{ seat: '가', kind: 'person', tasks: [] }, { seat: '김철수', kind: 'person', tasks: [{ id: '8', title: '창고 계약', state: '하는 중' }] }];
    const { root, press } = await mount(payload({ ...manager }), { flow, write, role: 'owner' });
    expect(root.querySelector('.today-examples').textContent).toContain('철수한테');
    speak(root, '철수한테 금요일까지 견적서 맡겨 줘. 철수는 창고 계약 끝났어');
    await press('이대로 넣기 (2건)');
    expect(sent(write).items).toEqual([
      { op: 'create', task: '견적서', assignee: '김철수', due_date: '2026-12-18' }, { op: 'done', id: '8', note: '철수는 창고 계약 끝났어', task: '창고 계약', assignee: '김철수' },
    ]);
  });

  test('서명을 붙인 글은 그 서명으로 남긴다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const by = { code: 'CHC' };
    const flow = [{ seat: '가', kind: 'person', tasks: [] }, { seat: '김철수', kind: 'person', tasks: [] }];
    const { root, press } = await mount(() => payload({ ...manager, top: [task('1', { task: '제안서' })] }), { flow, write, role: 'owner' });
    speak(root, '[CHC]\n제안서 끝났어');
    expect(root.querySelector('.today-signed').textContent).toBe('[CHC] 서명으로 남깁니다');
    await press('이대로 넣기 (1건)');
    expect(sent(write)).toMatchObject({ by, items: [{ op: 'done', id: '1', note: '제안서 끝났어' }] });
    speak(root, '제안서 보냈어');
    await press('이대로 넣기 (1건)');
    expect(JSON.parse(write.mock.calls[1][1].body)).not.toHaveProperty('by');
  });

  test('배포 전에 열어 둔 옛 화면에서는 저장하지 않고 적은 글을 그대로 둔다', async () => {
    const answer = (text, ok = true) => async () => ({ ok, text: async () => text });
    const config = (build) => `window.ONEBOARD_CONFIG = Object.freeze(${JSON.stringify({ apiBase: 'x', ...(build ? { build } : {}) }, null, 2)});`;
    expect(await isStale('', answer(config('new2')))).toBe(false);
    expect(await isStale('old1', answer(config('old1')))).toBe(false);
    expect(await isStale('old1', answer(config('new2')))).toBe(true);
    for (const read of [answer('점검 중'), answer(config()), answer(config('new2'), false), async () => { throw new Error('offline'); }]) {
      expect(await isStale('old1', read)).toBe(false);
    }
    vi.stubGlobal('ONEBOARD_CONFIG', { build: 'old1' });
    vi.stubGlobal('fetch', answer(config('new2')));
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, press } = await mount(payload(), { write });
    const box = speak(root, '견적서 쓰고');
    await press('이대로 넣기 (1건)');
    await settle();
    vi.unstubAllGlobals();
    expect(write).not.toHaveBeenCalled();
    expect(box.value).toBe('견적서 쓰고');
    expect(root.querySelector('.today-say [role=alert]').textContent).toContain('새로고침');
  });

  test('새 화면인지 묻는 사이 다른 사람이 로그인하면 앞 사람의 글을 보내지 않는다', async () => {
    let answer;
    vi.stubGlobal('ONEBOARD_CONFIG', { build: 'same' });
    vi.stubGlobal('fetch', () => new Promise((resolve) => { answer = resolve; }));
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, board, press } = await mount(payload(), { write });
    speak(root, '견적서 쓰고');
    await press('이대로 넣기 (1건)');
    board.setUser(null);
    board.setUser({ id: 'u2', role: 'member' });
    answer({ ok: true, text: async () => '"build": "same"' });
    await settle();
    vi.unstubAllGlobals();
    expect(write).not.toHaveBeenCalled();
  });

  test('「처리」로 시작하는 업무 제목을 도입 문구로 삼키지 않는다', async () => {
    const { root } = await mount(payload());
    for (const title of ['처리내역서작성', '처리예정표작성', '처리합의서작성', '진행중단통보서작성', '없어진파일복구']) {
      speak(root, `[CHC] ${title}\n재고 확인`);
      expect(root.querySelectorAll('.today-draft li:not(.today-signed)').length, title).toBe(2);
    }
    for (const opening of ['오늘 두 가지 진행합니다', '오늘 두 가지 진행합니다:', '오늘 할 일 없어요~', '오늘 할 일 처리할 예정입니다.', '진행 중!']) {
      speak(root, `${opening}\n재고 확인`);
      expect(root.querySelectorAll('.today-draft li').length, opening).toBe(1);
    }
  });

  test('신분증·인수인계와 된 것·안 된 것 칸은 없고, 옛 서버가 기록을 보내도 그리지 않는다', async () => {
    const { root, fetcher } = await mount(() => ({ ...payload(manager), handoffs: [{ title: '옛일', seat: '가', steps: [] }] }), { role: 'owner' });
    expect([root.querySelector('.today-handoffs'), root.querySelector('#teamSummary')]).toEqual([null, null]);
    expect(root.textContent).not.toMatch(/신분증|된 것과 안 된 것/);
    expect(fetcher.mock.calls.map(([path]) => path)).toEqual(['/team/today?include=flow']);
  });

  const line = (id, over = {}) => ({
    id, title: `일 ${id}`, state: '하는 중', due_date: DATE, waiting_for: null, destination: null, blocks_others: false, ...over,
  });
  const card = (root, seat) => root.querySelector(`[data-team-seat="${seat}"]`);
  const shownLines = (box) => [...box.querySelectorAll(':scope > ul > li')]
    .map((item) => [item.querySelector('span').textContent, ...[...item.querySelectorAll('button')].map((node) => node.textContent)]);
  const submit = async (form, text) => {
    if (text !== undefined) {
      form.querySelector('input').value = text;
      form.querySelector('input').dispatchEvent(new Event('input'));
    }
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
  };
  const body = (write, index) => [write.mock.calls[index][0], JSON.parse(write.mock.calls[index][1].body)];

  test('대표는 팀 칸에서 내 답을 기다리는 일에 답하고, 기한 지난 일은 됐다고 하거나 담당자에게 알린다', async () => {
    const write = vi.fn(async (path) => reply(path.endsWith('/nudge') ? { ok: true, at: null, already: false } : { ok: true }));
    const flow = [
      { seat: '가', kind: 'person', current: null, tasks: [] },
      { seat: '다', kind: 'person', tasks: [line('d1'), line('d2')] },
      { seat: '온', kind: 'ai', tasks: [line('o1', { state: '기한 지남' }), line('o2')] },
      { seat: '나', kind: 'person', tasks: [line('n1'), line('n2', { state: '기한 지남', due_date: '2026-12-10' }), line('n3', { state: '기한 지남', waiting_for: '가' })] },
      { seat: '라', kind: 'person', tasks: [line('r1'), line('r2', { state: '나감' })] },
    ];
    const onMe = [
      { id: 'n3', title: '일 n3', seat: '나', destination: null, due_date: DATE },
      { id: 'x9', title: '다음 주 일', seat: '다', destination: null, due_date: null },
    ];
    const { root, press, status } = await mount(payload({ ...manager, waiting_on_me: onMe }), { flow, write, role: 'owner' });
    // 내 답이 필요한 사람이 먼저, 그다음 기한 지난 일이 있는 사람, 나머지는 명단 순서.
    expect([...root.querySelectorAll('[data-team-seat]')].map((node) => node.dataset.teamSeat)).toEqual(['다', '나', '온', '라']);
    expect(card(root, '나').querySelector('small').textContent).toBe(' 3건 · 내 답 1건 · 기한 지남 1건');
    expect(shownLines(card(root, '나'))).toEqual([['일 n3', '승인', '답 적기'], ['일 n2', '됐어요', '알리기']]);
    expect(card(root, '나').querySelector('summary').textContent).toBe('다른 일 1건 보기');
    // 날짜가 오늘이 아니어서 목록에 없던, 내 답을 기다리는 일도 그 사람 칸에 나온다.
    expect(shownLines(card(root, '다'))).toEqual([['다음 주 일', '승인', '답 적기']]);
    // 내가 볼 일이 없는 사람은 지금 하는 일 하나만 펴 둔다. AI 자리에는 알릴 계정이 없다.
    expect(shownLines(card(root, '라'))).toEqual([['일 r1', '됐어요', '알리기']]);
    expect(shownLines(card(root, '온'))).toEqual([['일 o1', '됐어요']]);
    expect([...root.querySelectorAll('.today-on-me li')].map((item) => item.textContent)).toEqual(['나 · 일 n3승인답 적기', '다 · 다음 주 일승인답 적기']);

    await press('승인', card(root, '나'));
    expect(body(write, 0)).toEqual(['/team/tasks/n3/answer', { task: '일 n3', note: '승인합니다' }]);
    expect(status()).toBe('나에게 답했습니다: 일 n3');

    // 왼쪽 「내 답을 기다리는 일」에서 답을 적는다. 빈 답은 보내지 않는다.
    await press('답 적기', root.querySelector('.today-on-me'));
    const form = () => root.querySelector('[data-ask]');
    expect([document.activeElement, card(root, '나').querySelector('[data-ask]')]).toEqual([form().querySelector('input'), null]);
    await submit(form());
    expect(write).toHaveBeenCalledTimes(1);
    write.mockImplementationOnce(async () => reply({ error: { message: '그 사이 바뀐 일입니다.' } }, 409));
    await submit(form(), '  금요일까지\n보내 주세요 ');
    expect([status(), form().querySelector('input').value]).toEqual(['그 사이 바뀐 일입니다.', '  금요일까지\n보내 주세요 '.replace('\n', '')]);
    await submit(form());
    expect(body(write, 2)).toEqual(['/team/tasks/n3/answer', { task: '일 n3', note: '금요일까지보내 주세요' }]);
    expect(form()).toBeNull();

    // 기한 지난 일: 한마디 없이도 알리고, Esc로 닫으면 눌렀던 단추로 돌아간다.
    await press('알리기', card(root, '나'));
    form().querySelector('input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect([form(), document.activeElement.getAttribute('aria-label')]).toEqual([null, '일 n2 알리기']);
    await press('알리기', card(root, '나'));
    await submit(form());
    expect(body(write, 3)).toEqual(['/team/tasks/n2/nudge', { task: '일 n2' }]);
    expect(status()).toBe('나의 원보드 알림에 남겼습니다. 잔디는 연결되어 있지 않습니다: 일 n2');
    await press('됐어요', card(root, '나'));
    expect(JSON.parse(write.mock.calls[4][1].body).items).toEqual([{ op: 'done', id: 'n2', task: '일 n2', assignee: '나' }]);

    // 펴 둔 「다른 일」은 다시 그려도 펴져 있다.
    const fold = card(root, '나').querySelector('details');
    fold.open = true;
    fold.dispatchEvent(new Event('toggle'));
    await press('됐어요', card(root, '라'));
    expect([card(root, '나').querySelector('details').open, card(root, '라').querySelector('details').open]).toEqual([true, false]);
    // 이미 내보낸 일에는 알릴 것이 없다.
    expect([...card(root, '라').querySelectorAll('details li')].map((item) => [...item.querySelectorAll('button')].map((node) => node.textContent))).toEqual([['됐어요']]);
    expect(root.querySelector('.today-team .today-section-head p').textContent).toContain('내가 답할 일과 기한 지난 일이 먼저');
  });

  test('남의 목록을 연 대표는 그 자리에서 담당자에게 알리고, 보낼 때를 알려 준다', async () => {
    const write = vi.fn(async () => reply({ ok: true, at: '2099-01-05T00:00:00Z', already: false }));
    const flow = [{ seat: '가', kind: 'person', tasks: [] }, { seat: '나', kind: 'person', tasks: [] }, { seat: '온', kind: 'ai', tasks: [] }];
    const today = (path) => (path.includes('seat=')
      ? payload({ ...manager, seat: decodeURIComponent(path.split('seat=')[1]), top: [task('1')] }) : payload({ ...manager, top: [task('1')] }));
    const { root, press, status } = await mount(today, { flow, write, role: 'owner' });
    expect(root.querySelector('.today-mine').textContent).not.toContain('알리기');
    await press('나');
    // 남의 목록을 열어 둔 동안에는 내 답을 기다리는 일이 오지 않는다고 알려 준다.
    expect(root.querySelector('.today-team .today-section-head p').textContent).toBe('기한 지난 일이 먼저 나옵니다. 내가 답할 일은 내 목록으로 돌아가면 보입니다');
    await press('알리기', root.querySelector('.today-mine'));
    await submit(root.querySelector('[data-ask]'), '오늘 중으로');
    expect(body(write, 0)).toEqual(['/team/tasks/1/nudge', { task: '일 1', note: '오늘 중으로' }]);
    expect(status()).toBe('나에게 1/5 09:00에 잔디로 알립니다. 잔디는 평일 9시부터 18시까지만 보냅니다: 일 1');
    write.mockImplementationOnce(async () => reply({ ok: true, at: '2099-01-05T00:00:00Z', already: true }));
    await press('알리기', root.querySelector('.today-mine'));
    await submit(root.querySelector('[data-ask]'));
    expect(status()).toBe('이미 알림이 나갈 차례입니다: 일 1');
    await press('내 목록으로');
    await press('온');
    expect(root.querySelector('.today-mine').textContent).not.toContain('알리기');
  });

  test('AI 자리에도 말로 일을 맡긴다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const flow = [{ seat: '가', kind: 'person', tasks: [] }, { seat: '온', kind: 'ai', tasks: [] }, { seat: '대표 폰(비서)', kind: 'ai', tasks: [] }];
    const { root, press } = await mount(payload({ ...manager }), { flow, write, role: 'owner' });
    speak(root, '온한테 경쟁사 가격 조사 맡겨 줘. 비서한테 영상 자료 정리 맡겨 줘. 온라인 광고 점검하기');
    await press('이대로 넣기 (3건)');
    expect(sent(write).items.map(({ task, assignee }) => [task, assignee])).toEqual([['경쟁사 가격 조사', '온'], ['영상 자료 정리', '대표 폰(비서)'], ['온라인 광고 점검', '가']]);
  });

  test('끝났어요는 한 번에 끝내고, 잘못 눌렀으면 되돌린다', async () => {
    const undo = [{ op: 'undo', id: '1', task: '일 1', assignee: '가', stage: 'working', ready: false, destination: '메일', note: '', wrote: ['reaction_note'] }];
    const write = vi.fn(async () => reply({ ok: true, undo: write.mock.calls.length === 1 ? undo : [] }));
    const { press, status, root } = await mount(payload({ top: [task('1', { stage: 'working' })], waiting: [task('2')] }), { write });
    await press('끝났어요');
    expect(sent(write).items).toEqual([{ op: 'done', id: '1', task: '일 1', assignee: '가' }]);
    expect(status()).toBe('끝냈습니다: 일 1');
    await press('방금 끝낸 일 되돌리기: 일 1');
    expect(JSON.parse(write.mock.calls[1][1].body).items).toEqual(undo);
    expect(root.querySelector('.today-undo')).toBeNull();
    await press('오늘 하기');
    expect(JSON.parse(write.mock.calls[2][1].body).ids).toEqual(['2', '1']);
  });

  test('비슷한 일이 있어도 목록에 없던 일로 남길 수 있고, 남이 기다리는 일은 먼저 묻는다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, press } = await mount(payload({ top: [task('1', { task: '호텔 견적서', blocks_others: true })] }), { write });
    speak(root, '부산 견적서 끝났어');
    const pick = root.querySelector('.today-draft select');
    expect([...pick.options].map(({ textContent }) => textContent)).toEqual(['어느 일인지 골라 주세요', '호텔 견적서', '목록에 없던 일, 끝낸 일로 남기기: 부산 견적서']);
    const facts = () => root.querySelector('.today-draft-facts').textContent;
    pick.value = '1';
    pick.dispatchEvent(new Event('change'));
    expect(facts()).toBe('기다리던 사람의 일도 풀립니다');
    pick.value = 'new';
    pick.dispatchEvent(new Event('change'));
    expect(facts()).toBe('');
    await press('이대로 넣기 (1건)');
    expect(sent(write).items).toEqual([{ op: 'create', task: '부산 견적서', done: true, note: '부산 견적서 끝났어' }]);
    const ask = vi.spyOn(globalThis, 'confirm').mockReturnValue(false);
    await press('끝났어요');
    expect([ask.mock.calls.length, write.mock.calls.length]).toEqual([1, 1]);
    ask.mockRestore();
  });

  test('미리 본 뒤에 일이 바뀌어도 처음 보여 준 일로 보내고, 새로고침하면 다시 맞춰 보여 준다', async () => {
    let title = '제안서';
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, press, board } = await mount(() => payload({ ...manager, top: [task('1', { task: title })] }), { write, role: 'owner' });
    speak(root, '제안서 끝났어');
    title = '계약서 검토';
    await board.reload({ quiet: true });
    await press('이대로 넣기 (1건)');
    expect(sent(write).items).toEqual([{ op: 'done', id: '1', note: '제안서 끝났어', task: '제안서', assignee: '가' }]);
    speak(root, '계약서 검토 내일로 미뤄 줘');
    title = '다른 일';
    await press('새로고침');
    expect(root.querySelector('[data-say] .btn-primary').disabled).toBe(true);
  });

  test('다른 사람의 목록에 없던 일은 그 사람의 일로 남긴다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const flow = [{ seat: '가', kind: 'person', tasks: [] }, { seat: '김철수', kind: 'person', tasks: [{ id: '8', title: '호텔 견적서', state: '' }] }];
    const { root, press } = await mount(payload({ ...manager }), { flow, write, role: 'owner' });
    speak(root, '철수는 부산 견적서 보냈어');
    const pick = root.querySelector('.today-draft select');
    pick.value = 'new';
    pick.dispatchEvent(new Event('change'));
    await press('이대로 넣기 (1건)');
    expect(sent(write).items).toEqual([{ op: 'create', task: '부산 견적서', assignee: '김철수', done: true, note: '철수는 부산 견적서 보냈어' }]);
  });

  test('말로 끝낸 일도 남의 일까지 한 번에 되돌린다', async () => {
    const undo = [{ op: 'undo', id: '1', task: '제안서', stage: 'received' }, { op: 'undo', id: '7', task: '창고 계약', assignee: '나', stage: 'working' }];
    const write = vi.fn(async () => reply({ ok: true, undo }));
    const flow = [{ seat: '나', kind: 'person', tasks: [{ id: '7', title: '창고 계약' }] }];
    const { root, press } = await mount(payload({ ...manager, top: [task('1', { task: '제안서', stage: 'received' })] }), { write, role: 'owner', flow });
    speak(root, '제안서 끝났어. 창고 계약 끝났어');
    await press('이대로 넣기 (2건)');
    await press('방금 끝낸 일 되돌리기: 제안서, 창고 계약');
    expect(JSON.parse(write.mock.calls[1][1].body).items).toEqual(undo);
  });

  test('저장을 기다리는 사이 계정이 바뀌면 앞 사람의 일을 보이지 않는다', async () => {
    let finish;
    const write = vi.fn(() => new Promise((resolve) => { finish = () => resolve(reply({ ok: true, undo: [{ op: 'undo', id: '1', task: '대표만 보는 일' }] })); }));
    let mine = '대표만 보는 일';
    const { root, press, board } = await mount(() => payload({ ...(mine === '내 일' ? {} : manager), top: [task('1', { task: mine })] }), { write, role: 'owner' });
    await press('끝났어요');
    mine = '내 일';
    board.setUser(null);
    board.setUser({ id: 'u2', role: 'member' });
    await settle();
    finish();
    await settle();
    expect(root.textContent).toContain('내 일');
    expect(root.textContent).not.toContain('대표만 보는 일');
  });

  test('남의 기다림이 풀렸으면 되돌리기를 내놓지 않는다', async () => {
    const { root, press } = await mount(payload({ top: [task('1')] }), { write: async () => reply({ ok: true, undo: [] }) });
    await press('끝났어요');
    expect(root.querySelector('.today-undo')).toBeNull();
  });

  test('고치다 저장하지 못하면 접힌 칸을 열어 그 자리를 알려 준다', async () => {
    const write = vi.fn(async () => reply({ error: { message: '나갈 곳을 정해 주세요.', field: 'destination' } }, 422));
    const { root, press } = await mount(payload({ ...manager, top: [task('1')] }), { write, role: 'owner' });
    await press('고치기');
    const form = root.querySelector('[data-detail]');
    expect(document.activeElement).toBe(form.elements.task);
    form.elements.memo.value = '적던 글';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect([form.elements.memo.value, form.querySelector('details').open, document.activeElement.name]).toEqual(['적던 글', true, 'destination']);
    expect(form.querySelector('[data-form-error]').textContent).toBe('나갈 곳을 정해 주세요.');
  });

  test('팀원끼리 서로 하는 일을 보고, 목록을 받지 못한 사람은 지금 일 하나만 보인다', async () => {
    const tasks = Array.from({ length: 5 }, (_, index) => ({ title: `<b>일 ${index}</b>`, state: '하는 중', due_date: DATE }));
    const { root } = await mount(payload(), { flow: [
      { seat: '대표', kind: 'person', current: { title: '지금 일', state: '하는 중' } },
      { seat: '가', kind: 'person', current: null, tasks: [] },
      { seat: '나', kind: 'person', current: tasks[0], tasks },
      { seat: '온', kind: 'ai', current: null, tasks: [] },
    ] });
    expect([...root.querySelectorAll('[data-team-seat]')].map((node) => node.dataset.teamSeat)).toEqual(['대표', '나', '온']);
    expect(root.querySelector('[data-team-seat="온"]').textContent).toBe('온 0건적어 둔 일이 없습니다');
    expect(root.querySelector('[data-team-seat="대표"]').textContent).toBe('대표지금 일하는 중');
    const card = root.querySelector('[data-team-seat="나"]');
    expect(card.querySelectorAll('li')).toHaveLength(5);
    expect(card.querySelector('summary').textContent).toBe('나머지 2건 보기');
    expect(card.querySelector('b, button')).toBeNull();
  });

  test('만들고 안 나간 일은 단추 한 번에 내보낸 일로 옮긴다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const { press } = await mount(payload({ unsent: [task('7', { ready_at: '2026-12-14T00:00:00Z' })] }), { write });
    await press('내보냈어요');
    expect(sent(write).items).toEqual([{ op: 'sent', id: '7', task: '일 7', assignee: '가' }]);
  });

  test('사용자가 적은 글은 글자로만 보인다', async () => {
    const evil = '<img src=x onerror="window.pwned=1">';
    const { root, press } = await mount(payload({
      ...manager, top: [task('1', { task: evil, memo: evil, waiting_for: evil })],
      goals: [{ text: evil, area: null, done: false }], waiting_on_me: [{ title: evil, seat: evil }],
      unsent: [task('1', { task: evil, ready_at: '2026-12-14T00:00:00Z' })],
    }), { flow: [{ seat: evil, kind: 'ai', current: { title: evil, state: evil, waiting_for: evil, destination: evil } }] });
    await press('고치기');
    expect(root.querySelector('img')).toBeNull();
    expect(window.pwned).toBeUndefined();
    expect(root.querySelector('h4').textContent).toBe(evil);
  });

  test('관리자는 이름을 눌러 그 자리의 목록을 열고, 팀원에게는 단추가 없다', async () => {
    const flow = [{ seat: '나', kind: 'person', current: null }];
    const boss = await mount((path) => payload({ ...manager, ...(path.includes('seat=') ? { seat: '나', top: [task('9', { assignee: '나' })] } : {}) }), { flow, role: 'owner' });
    await boss.press('나');
    expect(boss.fetcher).toHaveBeenCalledWith(`/team/today?include=flow&seat=${encodeURIComponent('나')}`, undefined);
    expect(boss.root.querySelector('#todayMineHeading').textContent).toBe('나의 오늘 세 가지');
    const member = await mount(payload(), { flow });
    expect(member.root.querySelector('.today-seat')).toBeNull();
  });

  test('고치기는 손댄 칸만 보내고, 손댄 것이 없으면 보내지 않고 닫는다', async () => {
    const write = vi.fn(async () => reply({ ok: true }));
    const { root, press } = await mount(payload({ ...manager, top: [task('1', { memo: '옛 메모\r\n둘째 줄 ', reaction_note: '옛 반응', dispatch_record: '옛 기록' })] }), { write, role: 'owner' });
    const submit = async (change) => {
      await press('고치기');
      const form = root.querySelector('[data-detail]');
      change(form.elements);
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      await settle();
    };
    await submit(() => {});
    expect([write.mock.calls.length, root.querySelector('[data-detail]')]).toEqual([0, null]);
    await submit((fields) => { fields.memo.value = '새 메모'; });
    expect(JSON.parse(write.mock.calls[0][1].body)).toEqual({ memo: '새 메모' });
    await submit((fields) => { fields.reaction_note.value = ''; });
    expect(Object.keys(JSON.parse(write.mock.calls[1][1].body))).toEqual(['reaction_note']);
  });

  test('정해진 기한은 팀원 화면에서 잠기고 보내지 않는다', async () => {
    const write = vi.fn(async () => reply({}));
    const { root, press } = await mount(payload({ top: [task('1')] }), { write });
    await press('고치기');
    const form = root.querySelector('[data-detail]');
    expect(form.elements.due_date.disabled).toBe(true);
    expect(form.elements.assignee).toBeUndefined();
    form.elements.memo.value = '적은 글';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    // 서버는 팀원이 보낸 제목과 기한을 받지 않고 저장 전체를 거절한다.
    expect(JSON.parse(write.mock.calls[0][1].body)).toEqual({ memo: '적은 글' });
  });

  test('로그아웃하면 앞 사람의 목록을 바로 지운다', async () => {
    const { board, root } = await mount(payload({ top: [task('1')] }));
    board.setUser(null);
    expect(root.querySelector('[data-today-body]').children).toHaveLength(0);
  });

  test('날짜를 쉬운 말로 만든다', () => {
    expect(dayLabel(DATE)).toBe('12월 15일 화요일');
    expect(['2026-12-13', DATE, '2026-12-16', '2026-12-20', null].map((due) => dueLabel(due, DATE)))
      .toEqual(['기한 2일 지남', '오늘까지', '내일까지', '12월 20일까지', '기한 없음']);
  });
});
