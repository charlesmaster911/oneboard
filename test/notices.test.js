import { beforeEach, expect, test, vi } from 'vitest';
import { installNotices } from '../modules/notices.js';
import * as old from '../modules/summary.js';

const reply = (body, ok = true) => ({ ok, json: async () => body });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const click = async (root, label) => {
  [...root.querySelectorAll('button')].find((node) => node.textContent === label).click();
  await settle();
};
test('배포 직후 옛 화면이 찾는 이름은 남아 있고, 알림 방 하나로 받는다고 알린다', () => {
  expect(old.installNotices).toBe(installNotices);
  expect(old.installSummary().setUser()).toBeUndefined();
  document.body.innerHTML = '<section id="noticePanel" hidden></section>';
  installNotices(vi.fn(async () => reply({ people: [] }))).setUser({ id: 'u1', role: 'owner' });
  const said = document.getElementById('noticePanel').textContent;
  expect(said).toContain('잔디 팀 알림 방 한 곳으로');
  expect(said).toContain('평일 9시부터 18시까지만');
  expect(said).not.toContain('1:1');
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
