import { beforeEach, describe, expect, test } from 'vitest';
import { readFile } from 'node:fs/promises';
import { fileSize, installJandiArchive, renderDetail, renderResults, searchQuery } from '../modules/jandi-archive.js';
import { applyUiPolicy } from '../modules/dom.js';

const html = await readFile(`${process.cwd()}/index.html`, 'utf8');
const evil = '<img src=x onerror="window.pwned=1">';
const item = (id, extra = {}) => ({ roomId: '21780104', roomName: '공지', messageId: String(id), createdAt: '2026-12-15T00:30:00Z', writer: '김팀장', isBot: false, kind: 'text', parentId: null, snippet: '본문 ' + id, taskNumbers: ['SJ-038'], maybeCut: false, files: 0, ...extra });
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

function mount() {
  document.body.replaceChildren();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  document.body.append(document.importNode(doc.querySelector('[data-section="jandi"]'), true), document.importNode(doc.getElementById('section-jandi'), true));
  return { root: document.getElementById('section-jandi'), nav: document.querySelector('[data-section="jandi"]') };
}
const tick = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => { delete window.pwned; });

describe('잔디 기록 화면', () => {
  test('tab and section are owner-only in markup and policy', () => {
    const { root, nav } = mount();
    for (const role of ['ops', 'marketing', 'member', 'system', null]) {
      applyUiPolicy(role ? { role } : null);
      expect(nav.hidden).toBe(true); expect(root.hidden).toBe(true);
    }
    applyUiPolicy({ role: 'owner' });
    expect(nav.hidden).toBe(false); expect(root.hidden).toBe(false);
  });

  test('team text renders as plain text, never markup', () => {
    const list = document.createElement('ol');
    renderResults(list, [item(1, { roomName: evil, writer: evil, snippet: evil, taskNumbers: [evil], maybeCut: true })]);
    expect(list.querySelector('img')).toBeNull();
    expect(list.textContent).toContain(evil);
    expect(list.textContent).toContain('원문 일부만 저장됐을 수 있음');
    const detail = document.createElement('div');
    renderDetail(detail, { message: { ...item(2), body: evil, roomName: evil, files: [{ id: '9', name: evil, size: 2048, drivePath: 'rooms/1/' + evil }] }, parent: { ...item(1), body: evil }, replies: [{ ...item(3), body: evil }] });
    expect(detail.querySelector('img')).toBeNull();
    expect(detail.textContent).toContain('대표전용_잔디백업/rooms/1/');
    expect(detail.textContent).toContain('2.0KB');
    expect(window.pwned).toBeUndefined();
  });

  test('query keeps only filled fields and the cursor', () => {
    expect(searchQuery({ q: ' 출고 ', roomId: '', writer: '', taskNo: '#SJ-038', limit: 30 }, 'abc')).toBe('q=%EC%B6%9C%EA%B3%A0&taskNo=%23SJ-038&limit=30&cursor=abc');
    expect(fileSize(undefined)).toBe('크기 미확인');
  });

  test('loads only for owner on first open, pages, and opens a message', async () => {
    const { root, nav } = mount();
    const calls = [];
    const fetcher = async path => {
      calls.push(path);
      if (path === '/jandi-archive/rooms') return json({ rooms: [{ id: '21780104', name: '공지', type: 'channel', messages: 3 }] });
      if (path.startsWith('/jandi-archive/messages')) return json(path.includes('cursor=') ? { items: [item(3)], nextCursor: null } : { items: [item(1), item(2)], nextCursor: 'c1' });
      return json({ message: { ...item(2), body: '전체 본문', files: [] }, parent: null, replies: [] });
    };
    const ui = installJandiArchive({ fetcher, root, navButton: nav });
    ui.setUser({ role: 'ops' }); nav.click(); await tick();
    expect(calls).toEqual([]);
    ui.setUser({ role: 'owner' }); nav.click(); await tick(); await tick();
    expect(calls[0]).toBe('/jandi-archive/rooms');
    expect(root.querySelectorAll('.jandi-item').length).toBe(2);
    expect(root.querySelector('[name=roomId]').options.length).toBe(2);
    const more = root.querySelector('[data-jandi-more]');
    expect(more.hidden).toBe(false);
    more.click(); await tick(); await tick();
    expect(calls.at(-1)).toContain('cursor=c1');
    expect(root.querySelectorAll('.jandi-item').length).toBe(3);
    expect(more.hidden).toBe(true);
    root.querySelectorAll('.jandi-open')[1].click(); await tick(); await tick();
    expect(calls.at(-1)).toBe('/jandi-archive/rooms/21780104/messages/2');
    expect(root.querySelector('[data-jandi-detail]').textContent).toContain('전체 본문');
    ui.setUser(null);
    expect(root.querySelectorAll('.jandi-item').length).toBe(0);
  });

  test('bad conditions explain the shape; server failure does not leak', async () => {
    const { root, nav } = mount();
    let status = 400;
    const ui = installJandiArchive({ fetcher: async path => path.endsWith('/rooms') ? json({ rooms: [] }) : json({ error: { code: 'secret' } }, status), root, navButton: nav });
    ui.setUser({ role: 'owner' }); nav.click(); await tick(); await tick();
    expect(root.querySelector('[data-jandi-status]').textContent).toContain('업무 번호는');
    status = 503; await ui.search();
    expect(root.querySelector('[data-jandi-status]').textContent).toContain('불러오지 못했습니다');
    expect(root.textContent).not.toContain('secret');
  });
});

describe('잔디 기록 화면: 늦게 온 답', () => {
  test('a rooms reply that arrives after logout fills nothing and asks for nothing more', async () => {
    const { root, nav } = mount();
    const calls = []; let release;
    const late = new Promise(r => { release = r; });
    const fetcher = async path => { calls.push(path); if (path.endsWith('/rooms')) { await late; return json({ rooms: [{ id: '1', name: '비공개 방', type: 'privateGroup', messages: 9 }] }); } return json({ items: [item(1)], nextCursor: null }); };
    const ui = installJandiArchive({ fetcher, root, navButton: nav });
    ui.setUser({ role: 'owner' }); nav.click(); await tick();
    ui.setUser(null);
    release(); await tick(); await tick();
    expect(root.textContent).not.toContain('비공개 방');
    expect(root.querySelector('[name=roomId]').options.length).toBe(1);
    expect(calls.filter(p => p.startsWith('/jandi-archive/messages'))).toEqual([]);
  });

  test('logout clears the topic list and typed conditions; the later click wins', async () => {
    const { root, nav } = mount();
    const waits = {};
    const fetcher = async path => {
      if (path.endsWith('/rooms')) return json({ rooms: [{ id: '1', name: '토픽A', type: 'channel', messages: 2 }] });
      if (path.startsWith('/jandi-archive/messages')) return json({ items: [item(1), item(2)], nextCursor: null });
      const id = path.split('/').pop(); await new Promise(r => { waits[id] = r; });
      return json({ message: { ...item(id), body: '본문' + id, files: [] }, parent: null, replies: [] });
    };
    const ui = installJandiArchive({ fetcher, root, navButton: nav });
    ui.setUser({ role: 'owner' }); nav.click(); await tick(); await tick();
    const [a, b] = root.querySelectorAll('.jandi-open');
    a.click(); b.click(); await tick();
    waits['2'](); await tick(); await tick();
    waits['1'](); await tick(); await tick();
    expect(root.querySelector('[data-jandi-detail]').textContent).toContain('본문2');
    expect(root.querySelector('[data-jandi-detail]').textContent).not.toContain('본문1');
    root.querySelector('[name=q]').value = '비밀';
    ui.setUser(null);
    expect(root.querySelector('[name=roomId]').options.length).toBe(1);
    expect(root.querySelector('[name=q]').value).toBe('');
    expect(root.textContent).not.toContain('토픽A');
  });
});
