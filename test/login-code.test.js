import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { initAuth, onAuthChanged } from '../modules/auth.js';
import { changedPerson, installCodeLogin } from '../modules/main.js';
import { deviceRows, installDevices, inviteText } from '../modules/devices.js';

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers:{ 'Content-Type':'application/json' } });
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const session = { data:{ accessToken:'t', device:'1', user:{ id:'company', displayName:'회사 공용', role:'member' } } };

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  document.body.innerHTML = '<form id="login-code-form"><input><button type="submit"></button></form><p id="login-status"></p>';
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); history.replaceState(null, '', '/'); });

const press = async (value) => {
  if (value !== undefined) document.querySelector('input').value = value;
  document.querySelector('form').dispatchEvent(new Event('submit', { cancelable:true }));
  await settle(); await settle();
};
const status = () => document.getElementById('login-status').textContent;

test('번호 링크로 열면 번호가 채워지고, 눌러야 들어가며, 기기까지 등록된다', async () => {
  history.replaceState(null, '', '/#login=1234567890');
  const fetch = vi.fn(async () => reply(200, session));
  vi.stubGlobal('fetch', fetch);
  const seen = vi.fn(); const off = onAuthChanged(seen);
  const login = installCodeLogin();
  expect(document.querySelector('button').disabled).toBe(true);
  // 남아 있는 다른 사람의 로그인을 되살리지 않는다.
  await initAuth({ restore:false }); login.open();
  expect(fetch).not.toHaveBeenCalled();
  expect(document.querySelector('input').value).toBe('1234567890');
  await press();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toMatch(/\/auth\/code$/);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ code:'1234567890' });
  expect(seen).toHaveBeenLastCalledWith(session.data.user, { reason:'signed-in' });
  expect(localStorage.getItem('oneboard.device.v1.company')).toBe('1');
  expect(location.hash).toBe('');
  expect(document.querySelector('input').value).toBe('');
  off();
});

test('같은 화면에서 다른 사람이 들어올 때만 화면을 새로 연다', () => {
  expect(changedPerson('', { id:'a' })).toBe(false);
  expect(changedPerson('a', null)).toBe(false);
  expect(changedPerson('a', { id:'a' })).toBe(false);
  expect(changedPerson('a', { id:'b' })).toBe(true);
});

test('틀린 번호는 이유를 알리고 다시 넣을 수 있다', async () => {
  const fetch = vi.fn(async () => reply(401, { error:{ code:'LOGIN_CODE_INVALID' } }));
  vi.stubGlobal('fetch', fetch);
  installCodeLogin().open();
  await press('123');
  expect(fetch).not.toHaveBeenCalled();
  expect(status()).toContain('10자리');
  await press('123 456 7890');
  expect(status()).toContain('새 번호를 받아');
  fetch.mockImplementation(async () => reply(429, {}));
  await press('1234567890');
  expect(status()).toContain('10분 뒤');
  fetch.mockImplementation(async () => { throw new Error('offline'); });
  await press('1234567890');
  expect(status()).toContain('연결하지 못했습니다');
  expect(document.querySelector('button').disabled).toBe(false);
});

const now = '2026-12-17T02:00:00Z';
const data = { now, all:true, devices:[], signed:[], apps:{}, owners:{ C:'찰스', J:'전찬호', N:'권나경', S:'권수지', T:'회사 공용' },
  labels:{ H:'홈', O:'사무실', M:'맥북', P:'찰스 폰', 1:'회사폰 1', 2:'회사폰 2', 3:'회사 여분 컴퓨터' } };

test('대표에게만 여섯 자리의 번호 만들기가 보이고, 들어온 뒤에는 번호가 사라진다', async () => {
  const root = document.createElement('section');
  let view = data; let made = 0;
  const api = vi.fn(async (url, options) => url.endsWith('/codes')
    ? { ok:true, json:async () => ({ code:'0123456789', name:'권수지 대리', expiresAt:'2026-12-18T02:00:00Z', made:made += 1 }) }
    : { ok:true, json:async () => view });
  const panel = installDevices(api, root);
  panel.setUser({ id:'boss' }); await settle();
  const buttons = () => [...root.querySelectorAll('article button')].map(node => node.getAttribute('aria-label'));
  expect(buttons()).toEqual(['전찬호 · 사무실','권나경 · 사무실','권수지 · 사무실','회사폰 1','회사폰 2','회사 여분 컴퓨터'].map(name => name + ' 로그인 번호 만들기'));
  const write = vi.fn(async () => {});
  vi.stubGlobal('navigator', { userAgent:'Windows', clipboard:{ writeText:write } });
  root.querySelector('[aria-label="권수지 · 사무실 로그인 번호 만들기"]').click(); await settle();
  expect(JSON.parse(api.mock.calls.at(-1)[1].body)).toEqual({ seat:'SO' });
  expect(root.querySelector('.device-code').textContent).toBe('012 345 6789');
  root.querySelector('[aria-label="권수지 · 사무실 안내 글 복사"]').click(); await settle();
  expect(write.mock.calls[0][0]).toContain('/#login=0123456789');
  expect(write.mock.calls[0][0]).toContain('권수지 대리 님 원보드 로그인\n1. 사무실 컴퓨터의 크롬에서');
  view = { ...data, devices:[{ owner:'S', name:'권수지 대리', device:'O', seen:'2026-12-17T02:05:00Z', mine:false }] };
  root.querySelector('.device-head button').click(); await settle(); await settle();
  expect(root.querySelector('.device-code')).toBeNull();
  expect(buttons()).toContain('권수지 대리 · 사무실 로그인 번호 만들기');
  view = { ...data, all:false };
  panel.setUser({ id:'suji' }); await settle();
  expect(buttons()).toEqual([]);
  panel.setUser(null);
});

test('회사 기기는 회사 공용 자리로 번호를 만들고, 안내 글에 기기 이름이 나온다', () => {
  expect(deviceRows(data).filter(({ device }) => '123'.includes(device)).map(({ seat }) => seat)).toEqual(['T1','T2','T3']);
  expect(inviteText({ who:'회사폰 1', where:'회사폰 1', code:'0123456789', until:'12. 18. 11:00', origin:'https://x' }).split('\n')[0]).toBe('회사폰 1 원보드 로그인');
});
