import { test, expect, vi } from 'vitest';
import { installDevices, deviceRows } from '../modules/devices.js';
const data = {now:'2026-12-17T00:00:00Z',devices:[{owner:'C',name:'찰스',device:'H',seen:'2026-12-16T23:59:00Z'}],
  signed:[{code:'COC',events:4,last_at:'2026-12-16T22:50:00Z'}],owners:{C:'찰스'},labels:{H:'홈',O:'사무실'},apps:{C:'클로드'}};
test('access and agent activity are separate',()=>{
  const rows = deviceRows(data);
  expect(rows[0].logs).toHaveLength(0);
  expect(rows[1].seen).toBeNull();
});
test('no heartbeat until registration, account isolation, stop on logout',async()=>{
  vi.useFakeTimers();
  const root=document.createElement('section');
  const api=vi.fn(async()=>({ok:true,json:async()=>data}));
  const panel=installDevices(api,root);
  panel.setUser({id:'a'});
  await vi.advanceTimersByTimeAsync(1);
  expect(root.textContent).toContain('접속 기록 없음');
  expect(root.textContent).toContain('최근 AI 서명 없음');
  expect(root.querySelector('details').textContent).toContain('O 사무실');
  const sel=root.querySelector('select');
  sel.value='H';
  sel.dispatchEvent(new Event('change'));
  root.querySelector('.btn-primary').click();
  await vi.advanceTimersByTimeAsync(120001);
  const beats=()=>api.mock.calls.filter(([url])=>url.endsWith('/seen')).length;
  expect(beats()).toBe(2);
  panel.setUser({id:'b'});
  await vi.advanceTimersByTimeAsync(120001);
  expect(beats()).toBe(2);
  panel.setUser(null);
  const count=api.mock.calls.length;
  await vi.advanceTimersByTimeAsync(120001);
  expect(api.mock.calls.length).toBe(count);
  expect(root.textContent).toBe('');
  vi.useRealTimers();
});
