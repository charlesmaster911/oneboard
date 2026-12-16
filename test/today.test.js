import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { dayLabel, dueLabel, installToday, moveTask, nextStep } from '../modules/today.js';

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
    if (path === '/team/flow') return reply({ rows: flow });
    const value = typeof today === 'function' ? today(path) : today;
    return value instanceof Error ? Promise.reject(value) : reply(value);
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
    expect(root.querySelectorAll('.today-flow tbody tr')).toHaveLength(8);
  });

  test('비어 있을 때와 읽지 못했을 때를 다르게 보여 준다', async () => {
    const { root } = await mount(payload());
    for (const line of ['이번 주 목표가 아직 없습니다', '오늘 맡은 일이 없습니다', '대기함이 비었습니다', '지금 맡은 일이 없습니다', '만들고 아직 안 내보낸 일이 없습니다']) {
      expect(root.textContent).toContain(line);
    }
    const failed = await mount(new Error('down'));
    expect(failed.root.textContent).toContain('일을 불러오지 못했습니다. 다시 시도해 주세요.');
    expect(failed.root.textContent).not.toContain('오늘 맡은 일이 없습니다');
  });

  test('사용자가 적은 글은 글자로만 보인다', async () => {
    const evil = '<img src=x onerror="window.pwned=1">';
    const { root, press } = await mount(payload({
      ...manager, top: [task('1', { task: evil, memo: evil, waiting_for: evil })],
      goals: [{ text: evil, area: null, done: false }], waiting_on_me: [{ title: evil, seat: evil }],
      unsent: [task('1', { task: evil, ready_at: '2026-12-14T00:00:00Z' })],
    }), { flow: [{ seat: evil, kind: 'ai', current: { title: evil, state: evil, waiting_for: evil, destination: evil } }] });
    await press('자세히');
    expect(root.querySelector('img')).toBeNull();
    expect(window.pwned).toBeUndefined();
    expect(root.querySelector('h4').textContent).toBe(evil);
  });

  test('저장하지 못하면 적던 내용과 안내가 그 자리에 남는다', async () => {
    const write = vi.fn(async () => reply({ error: { message: '결과 주소나 보낸 기록을 남겨 주세요.', field: 'result_url' } }, 422));
    const { root, press } = await mount(payload({ top: [task('1', { stage: 'working', state: '내보낼 차례', ready: true })] }), { write });
    await press('내보냈어요');
    const form = root.querySelector('[data-detail]');
    expect(document.activeElement).toBe(form.elements.result_url);
    form.elements.reaction_note.value = '적던 글';
    await press('내보냈어요', form);
    expect(root.querySelector('[data-detail]').elements.reaction_note.value).toBe('적던 글');
    expect(root.querySelector('[data-form-error]').textContent).toBe('결과 주소나 보낸 기록을 남겨 주세요.');
    expect(form.elements.result_url.getAttribute('aria-invalid')).toBe('true');
    expect(JSON.parse(write.mock.calls[0][1].body)).toMatchObject({ flow_stage: 'sent', result_url: null });
  });

  test('나갈 곳이 없어 시작하지 못하면 그 칸을 열어 준다', async () => {
    const write = async () => reply({ error: { message: '담당 한 명과 기한, 나갈 곳을 정해 주세요.', field: 'destination' } }, 422);
    const { root, press } = await mount(payload({ top: [task('1', { destination: null })] }), { write });
    await press('시작하기');
    expect(document.activeElement.name).toBe('destination');
    expect(root.querySelector('[data-form-error]').textContent).toContain('나갈 곳');
  });

  test('대기함의 일을 올리면 내려간 일을 알려 준다', async () => {
    const write = vi.fn(async () => reply({}));
    const { press, status } = await mount(payload({ top: ['1', '2', '3'].map((id) => task(id)), waiting: [task('4')] }), { write });
    await press('오늘 할 일로 올리기');
    expect(JSON.parse(write.mock.calls[0][1].body).ids).toEqual(['1', '2', '4', '3']);
    expect(status()).toBe('올린 일: 일 4 · 대기함으로 내린 일: 일 3');
  });

  test('관리자는 이름을 눌러 그 자리의 목록을 열고, 팀원에게는 단추가 없다', async () => {
    const flow = [{ seat: '나', kind: 'person', current: null }];
    const boss = await mount((path) => payload({ ...manager, ...(path.includes('seat=') ? { seat: '나', top: [task('9', { assignee: '나' })] } : {}) }), { flow, role: 'owner' });
    await boss.press('나');
    expect(boss.fetcher).toHaveBeenCalledWith(`/team/today?seat=${encodeURIComponent('나')}`, undefined);
    expect(boss.root.querySelector('#todayMineHeading').textContent).toBe('나의 오늘 세 가지');
    const member = await mount(payload(), { flow });
    expect(member.root.querySelector('.today-seat')).toBeNull();
    expect(member.root.querySelector('[data-today-add]').textContent).toBe('내 일 적기');
  });

  test('팀원끼리 서로 맡은 일을 보고, 목록을 받지 못한 사람은 칸을 만들지 않는다', async () => {
    const tasks = Array.from({ length: 6 }, (_, index) => ({
      title: `<b>일 ${index}</b>`, state: '하는 중', due_date: DATE, waiting_for: null, destination: null,
    }));
    const { root } = await mount(payload(), { flow: [
      { seat: '찰스', kind: 'person', current: { title: '지금 일', state: '하는 중' } },
      { seat: '나', kind: 'person', current: tasks[0], tasks },
      { seat: '다', kind: 'person', current: null, tasks: [] },
      { seat: '온', kind: 'ai', current: null, tasks: [] },
    ] });
    expect([...root.querySelectorAll('[data-team-seat]')].map((node) => node.dataset.teamSeat)).toEqual(['나', '다']);
    const card = root.querySelector('[data-team-seat="나"]');
    expect(card.querySelectorAll('li')).toHaveLength(6);
    expect(card.querySelector('summary').textContent).toBe('나머지 1건 보기');
    expect(card.querySelector('b, button')).toBeNull();
    const old = await mount(payload());
    expect(old.root.querySelector('.today-team')).toBeNull();
  });

  test('오늘 목록에 없는 안 나간 일은 그 자리에서 열려 증거를 적는다', async () => {
    const write = vi.fn(async () => reply({}));
    const later = task('7', { assignee: '나', date: '2026-12-20', stage: 'working', state: '내보낼 차례', ready: true, ready_at: '2026-12-14T00:00:00Z' });
    const { root, press, fetcher } = await mount(payload({ ...manager, unsent: [later] }), { write, role: 'owner' });
    await press('내보냈어요');
    const form = root.querySelector('.today-unsent [data-detail]');
    expect(document.activeElement).toBe(form.elements.result_url);
    expect(fetcher.mock.calls.filter(([path]) => path.includes('seat='))).toHaveLength(0);
    form.elements.dispatch_record.value = '메일로 보냄';
    await press('내보냈어요', form);
    expect(write.mock.calls[0][0]).toBe('/team/tasks/7');
    expect(JSON.parse(write.mock.calls[0][1].body)).toMatchObject({ flow_stage: 'sent', dispatch_record: '메일로 보냄' });
  });

  test('세 번째 일을 내리면 대기함이 열리고 초점이 그 일에 남는다', async () => {
    let moved = false;
    const write = async () => { moved = true; return reply({}); };
    const { root, press, status } = await mount(() => (moved
      ? payload({ top: ['1', '2', '4'].map((id) => task(id)), waiting: [task('3')] })
      : payload({ top: ['1', '2', '3'].map((id) => task(id)), waiting: [task('4')] })), { write });
    await press('아래로', root.querySelector('[data-task="3"]'));
    expect(status()).toBe('올린 일: 일 4 · 대기함으로 내린 일: 일 3');
    expect(root.querySelector('.today-waiting').open).toBe(true);
    expect(document.activeElement.closest('[data-task]').dataset.task).toBe('3');
  });

  test('기다리는 상대를 빨리 바꿔도 앞 사람의 일이 섞이지 않는다', async () => {
    let release;
    const { root, press } = await mount((path) => {
      if (path.endsWith(encodeURIComponent('나'))) {
        return new Promise((resolve) => { release = () => resolve(payload({ top: [task('n')] })); });
      }
      if (path.endsWith(encodeURIComponent('온'))) return payload({ top: [task('o')] });
      return payload({ ...manager, top: [task('1', { waiting_for: '나' })] });
    }, { role: 'owner' });
    await press('자세히');
    const { waiting_for: who, waiting_task_id: which } = root.querySelector('[data-detail]').elements;
    expect(which.disabled).toBe(true);
    who.value = '온';
    who.dispatchEvent(new Event('change'));
    await settle();
    release();
    await settle();
    expect([which.disabled, ...[...which.options].map(({ value }) => value)]).toEqual([false, '', 'o']);
  });

  test('정해진 기한은 팀원 화면에서 잠기고 보내지 않는다', async () => {
    const write = vi.fn(async () => reply({}));
    const { root, press } = await mount(payload({ top: [task('1')] }), { write });
    await press('자세히');
    const form = root.querySelector('[data-detail]');
    expect(form.elements.due_date.disabled).toBe(true);
    expect(form.elements.assignee).toBeUndefined();
    await press('이대로 저장', form);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(JSON.parse(write.mock.calls[0][1].body)).not.toHaveProperty('due_date');
  });

  test('로그아웃하면 앞 사람의 목록을 바로 지운다', async () => {
    const { board, root } = await mount(payload({ top: [task('1')] }));
    board.setUser(null);
    expect(root.querySelector('[data-today-body]').children).toHaveLength(0);
  });

  test('날짜와 다음 단추를 쉬운 말로 만든다', () => {
    expect(dayLabel(DATE)).toBe('12월 15일 화요일');
    expect(['2026-12-13', DATE, '2026-12-16', '2026-12-20', null].map((due) => dueLabel(due, DATE)))
      .toEqual(['기한 2일 지남', '오늘까지', '내일까지', '12월 20일까지', '기한 없음']);
    expect(moveTask(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveTask(['a', 'b'], 'a', 5)).toEqual(['a', 'b']);
    expect(['received', 'planned', 'working', 'sent', 'reviewed'].map((stage) => nextStep({ stage })?.label))
      .toEqual(['정하기', '시작하기', '다 만들었어요', '반응 적고 끝내기', undefined]);
  });
});
