import { beforeEach, expect, test, vi } from 'vitest';
import { installNotices, installSummary } from '../modules/summary.js';

const reply = (body, ok = true) => ({ ok, json: async () => body });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (root, label) => {
  [...root.querySelectorAll('button')].find((node) => node.textContent === label).click();
  await settle();
};
const open = (title, over = {}) => ({ id: title, title, state: '들어옴', due_date: null, waiting_for: null, blocked_reason: null, carried: 0, ...over });
const summary = (over = {}) => ({ range: 'day', start: '2026-12-17', end: '2026-12-17', people: [{
  seat: '가', open: [open('막힌 일', { carried: 3, blocked_reason: '샘플' }), open('둘'), open('셋')],
  done: [{ id: 'd', title: '끝낸 일', day: '2026-12-17', timed: false }],
}], ...over });

beforeEach(() => { document.body.innerHTML = '<button data-today-refresh></button><section id="teamSummary"></section><section id="noticePanel"></section>'; });

test('안 된 것을 위에 두 건만 펴고, 기간을 바꾸면 늦게 온 앞 답은 버린다', async () => {
  const waiting = [];
  const fetcher = vi.fn((path) => new Promise((resolve) => waiting.push([path, resolve])));
  const board = installSummary(fetcher);
  const root = document.getElementById('teamSummary');
  board.setUser({ id: 'u', role: 'member' });
  await click(root, '이번 주');
  expect(waiting.map(([path]) => path)).toEqual(['/team/summary?range=day', '/team/summary?range=week']);
  waiting[1][1](reply(summary({ start: '2026-12-14' })));
  await settle();
  waiting[0][1](reply(summary({ people: [] })));
  await settle();
  expect(root.textContent).toContain('12월 14일 월요일부터 12월 17일 목요일까지');
  expect([...root.querySelectorAll('h5')].map((node) => node.textContent)).toEqual(['안 된 것 3건', '된 것 1건']);
  expect(root.textContent).toContain('3일째 남음 · 막힌 이유: 샘플');
  expect(root.textContent).toContain('(업무 날짜 기준)');
  expect(root.querySelector('details summary').textContent).toBe('나머지 1건 보기');
  expect(root.querySelector('[aria-pressed="true"]').textContent).toBe('이번 주');
  await click(root, '지난주');
  expect(waiting[2][0]).toMatch(/^\/team\/summary\?range=week&date=\d{4}-\d{2}-\d{2}$/);
  board.setUser(null);
  waiting[2][1](reply(summary()));
  await settle();
  expect([root.hidden, root.textContent]).toEqual([true, '']);
});

test('정리를 못 읽으면 없다고 하지 않고 못 읽었다고 알린다', async () => {
  installSummary(async () => reply({}, false)).setUser({ id: 'u', role: 'member' });
  await settle();
  expect(document.getElementById('teamSummary').textContent).toContain('불러오지 못했습니다');
});

test('잔디 주소는 보낸 뒤 칸에서 지우고 화면에 남기지 않는다', async () => {
  const address = 'https://wh.jandi.com/connect-api/webhook/1/abc';
  let connected = false;
  const fetcher = vi.fn(async (path, options) => {
    if (options?.method === 'PUT') { connected = true; return reply({ ok: true }); }
    if (options?.method === 'POST') return reply({ result: 'sent' });
    return reply({ people: [{ user_id: 'u', name: '가', mine: true, connected, last_result: null, last_result_at: null }] });
  });
  const root = document.getElementById('noticePanel');
  installNotices(fetcher).setUser({ id: 'u', role: 'member' });
  await settle();
  expect(root.querySelector('summary').textContent).toBe('잔디로 알림 받기 · 아직 연결 안 됨');
  const input = root.querySelector('input');
  expect(input.type).toBe('password');
  input.value = address;
  root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }));
  await settle(); await settle();
  expect(JSON.parse(fetcher.mock.calls.find(([, options]) => options?.method === 'PUT')[1].body)).toEqual({ url: address });
  expect(root.querySelector('summary').textContent).toContain('연결됨');
  expect(input.value + root.innerHTML + root.querySelector('input').value).not.toContain('webhook/1');
  await click(root, '시험 보내기');
  await settle();
  expect(root.querySelector('[role=status]').textContent).toBe('가: 시험 결과: 잘 갔습니다.');
});

test('목록을 다시 못 읽으면 단추를 풀고 알리며, 계정이 바뀌면 앞 사람의 결과를 적지 않는다', async () => {
  const people = [{ user_id: 'u', name: '가', mine: true, connected: true, last_result: null }];
  const reads = [async () => reply({ people }), async () => reply({}, false)];
  const root = document.getElementById('noticePanel');
  const board = installNotices(async (path, options) => (options ? reply({ result: 'sent' }) : reads.shift()()));
  board.setUser({ id: 'u', role: 'member' });
  await settle();
  await click(root, '시험 보내기');
  await settle();
  expect(root.querySelector('[role=status]').textContent).toContain('잘 갔습니다. 목록은 다시 불러오지 못했습니다');
  expect([...root.querySelectorAll('button')].some((node) => node.disabled)).toBe(false);

  let late;
  reads.push(() => new Promise((resolve) => { late = resolve; }), async () => reply({ people: [{ ...people[0], user_id: 'v', name: '나' }] }));
  await click(root, '시험 보내기');
  await settle();
  board.setUser({ id: 'v', role: 'member' });
  late(reply({ people }));
  await settle(); await settle();
  expect(root.querySelector('strong').textContent).toBe('나');
  expect(root.querySelector('[role=status]').textContent).toBe('');
});

test('답이 끊기거나 두 줄을 함께 눌러도 단추가 잠긴 채 남지 않는다', async () => {
  const people = ['가', '나'].map((name) => ({ user_id: name, name, mine: name === '가', connected: true, last_result: null }));
  const broken = { ok: true, json: async () => { throw new Error('cut'); } };
  const reads = [async () => reply({ people }), async () => broken, async () => reply({})];
  const root = document.getElementById('noticePanel');
  const locked = () => [...root.querySelectorAll('button')].filter((node) => node.disabled).length;
  installNotices(async (path, options) => (options ? reply({ result: 'sent' }) : reads.shift()())).setUser({ id: '가', role: 'owner' });
  await settle();
  await click(root, '시험 보내기'); await settle();
  expect([locked(), root.querySelector('[role=status]').textContent.includes('다시 불러오지 못했습니다')]).toEqual([0, true]);

  await click(root, '시험 보내기'); await settle();
  expect(locked()).toBe(0);

  const late = [];
  reads.push(...[0, 1].map(() => () => new Promise((resolve) => late.push(resolve))));
  for (const node of [...root.querySelectorAll('button')].filter(({ textContent }) => textContent === '시험 보내기')) { node.click(); await settle(); }
  late[1](reply({}, false)); await settle();
  late[0](reply({ people })); await settle();
  expect(locked()).toBe(0);
});
