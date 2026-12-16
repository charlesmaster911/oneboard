// 잔디 기록 찾기(대표 전용). 원본은 대표 PC가 매일 올린 사본이며 여기서는 읽기만 한다.
// 모든 글은 textContent로만 넣는다(innerHTML 금지).
const ROOT_FOLDER = '대표전용_잔디백업';
const KST = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  if (cls) node.className = cls;
  return node;
}
export const kstTime = v => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '시각 미확인' : KST.format(d); };
export function fileSize(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '크기 미확인';
  if (n < 1024) return n + 'B';
  if (n < 1048576) return (n / 1024).toFixed(1) + 'KB';
  return (n / 1048576).toFixed(1) + 'MB';
}
/** 찾기 조건 → 주소 뒷부분. 빈 칸은 보내지 않는다. */
export function searchQuery(form, cursor) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(form)) { const s = String(v ?? '').trim(); if (s) p.set(k, s); }
  if (cursor) p.set('cursor', cursor);
  return p.toString();
}

function chips(numbers) {
  const box = el('span', undefined, 'jandi-chips');
  for (const t of numbers || []) box.append(el('span', t, 'jandi-chip'));
  return box;
}
function cutNote(maybeCut) { return maybeCut ? el('span', '원문 일부만 저장됐을 수 있음', 'jandi-cut') : null; }

export function renderResults(target, items, { onOpen, append = false } = {}) {
  if (!append) target.replaceChildren();
  if (!append && !items.length) { target.append(el('p', '조건에 맞는 글이 없습니다.', 'empty-state')); return; }
  for (const it of items) {
    const li = el('li', undefined, 'jandi-item');
    const btn = el('button', undefined, 'jandi-open'); btn.type = 'button';
    const head = el('span', undefined, 'jandi-head');
    head.append(el('time', kstTime(it.createdAt)), el('span', it.roomName, 'jandi-room'), el('span', (it.writer || '이름 없음') + (it.isBot ? ' (봇)' : ''), 'jandi-writer'));
    if (it.parentId) head.append(el('span', '댓글', 'jandi-kind'));
    if (it.files) head.append(el('span', '첨부 ' + it.files, 'jandi-kind'));
    btn.append(head, el('span', it.snippet || '(글 없음, 첨부만)', 'jandi-snippet'));
    const extra = cutNote(it.maybeCut); if (extra) btn.append(extra);
    if (it.taskNumbers?.length) btn.append(chips(it.taskNumbers));
    btn.addEventListener('click', () => onOpen?.(it));
    li.append(btn); target.append(li);
  }
}

function messageBlock(m, title) {
  const box = el('article', undefined, 'jandi-message');
  if (title) box.append(el('h4', title));
  box.append(el('p', `${kstTime(m.createdAt)} · ${m.writer || '이름 없음'}${m.isBot ? ' (봇)' : ''}`, 'jandi-meta'));
  box.append(el('p', m.body || '(글 없음, 첨부만)', 'jandi-body'));
  const extra = cutNote(m.maybeCut); if (extra) box.append(extra);
  if (m.taskNumbers?.length) box.append(chips(m.taskNumbers));
  return box;
}
export function renderDetail(target, data) {
  target.replaceChildren();
  const m = data.message;
  target.append(el('h3', m.roomName, 'jandi-detail-room'));
  if (data.parent) target.append(messageBlock(data.parent, '원글'));
  target.append(messageBlock(m, data.parent ? '이 댓글' : null));
  if (m.files?.length) {
    const box = el('section', undefined, 'jandi-files');
    box.append(el('h4', '첨부 ' + m.files.length + '개'), el('p', `파일 원본은 Google Drive 「${ROOT_FOLDER}」 폴더에 있습니다. 아래 위치에서 찾으세요.`, 'jandi-note'));
    const ul = el('ul');
    for (const f of m.files) {
      const li = el('li');
      li.append(el('strong', f.name || '(이름 없음)'), el('span', ' · ' + fileSize(f.size)), el('code', f.drivePath ? `${ROOT_FOLDER}/${f.drivePath}` : '저장 위치 미확인'));
      ul.append(li);
    }
    box.append(ul); target.append(box);
  }
  if (data.replies?.length) {
    const box = el('section', undefined, 'jandi-replies');
    box.append(el('h4', '댓글 ' + data.replies.length + '개'));
    for (const r of data.replies) box.append(messageBlock(r));
    target.append(box);
  }
}

export function installJandiArchive({ fetcher, root = document.getElementById('section-jandi'), navButton = document.querySelector('[data-section="jandi"]') } = {}) {
  if (!root) return { setUser() {} };
  const form = root.querySelector('form'), list = root.querySelector('[data-jandi-results]'), detail = root.querySelector('[data-jandi-detail]');
  const status = root.querySelector('[data-jandi-status]'), more = root.querySelector('[data-jandi-more]'), roomSelect = form.querySelector('[name=roomId]');
  let allowed = false, revision = 0, openRevision = 0, cursor = null, roomsLoaded = false, opened = false;
  const say = t => { status.textContent = t; };
  const fields = () => Object.fromEntries(['q', 'roomId', 'writer', 'taskNo', 'from', 'to'].map(k => [k, form.elements[k]?.value ?? '']));

  async function getJson(path) {
    const response = await fetcher(path);
    if (!response.ok) { const e = new Error('READ_FAILED'); e.status = response.status; throw e; }
    return response.json();
  }
  function clearRooms() { roomSelect.replaceChildren(el('option', '모든 토픽')); roomSelect.options[0].value = ''; }
  async function loadRooms(version) {
    if (roomsLoaded) return true;
    const { rooms } = await getJson('/jandi-archive/rooms');
    if (version !== revision || !allowed) return false;                       // 로그아웃·다른 사람으로 바뀐 뒤 늦게 온 답은 버린다
    roomSelect.replaceChildren(el('option', '모든 토픽'));
    roomSelect.options[0].value = '';
    for (const r of rooms) { const o = el('option', `${r.name} (${r.messages})`); o.value = r.id; roomSelect.append(o); }
    roomsLoaded = true;
    return true;
  }
  async function search({ append = false } = {}) {
    if (!allowed) return;
    const version = ++revision;
    if (!append) { cursor = null; detail.replaceChildren(); }
    more.hidden = true; say('찾는 중…');
    try {
      if (!(await loadRooms(version))) return;
      const data = await getJson('/jandi-archive/messages?' + searchQuery({ ...fields(), limit: 30 }, append ? cursor : null));
      if (version !== revision || !allowed) return;
      renderResults(list, data.items, { onOpen: open, append });
      cursor = data.nextCursor; more.hidden = !cursor;
      say(data.items.length || append ? (cursor ? '최근 글부터 보여 줍니다. 더 보려면 아래 「더 보기」.' : '끝까지 보여 줬습니다.') : '조건에 맞는 글이 없습니다.');
    } catch (e) {
      if (version !== revision) return;
      say(e.status === 400 ? '찾기 조건을 확인해 주세요. 날짜는 시작이 끝보다 앞이어야 하고, 업무 번호는 #SJ-038 또는 Q-20261215-016 모양입니다.' : '잔디 기록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }
  async function open(item) {
    const version = revision, mine = ++openRevision;
    detail.replaceChildren(el('p', '글을 여는 중…'));
    try {
      const data = await getJson(`/jandi-archive/rooms/${encodeURIComponent(item.roomId)}/messages/${encodeURIComponent(item.messageId)}`);
      if (version !== revision || mine !== openRevision || !allowed) return;   // 나중에 누른 글이 이긴다
      renderDetail(detail, data);
      detail.focus?.();
    } catch { if (version === revision && mine === openRevision) detail.replaceChildren(el('p', '이 글을 열지 못했습니다.')); }
  }
  form.addEventListener('submit', e => { e.preventDefault(); void search(); });
  form.addEventListener('reset', () => setTimeout(() => void search(), 0));
  more.addEventListener('click', () => void search({ append: true }));
  navButton?.addEventListener('click', () => { if (allowed && !opened) { opened = true; void search(); } });
  return {
    setUser(user) {
      revision++; openRevision++; allowed = user?.role === 'owner'; opened = false; roomsLoaded = false; cursor = null;
      clearRooms(); for (const x of form.querySelectorAll('input')) x.value = ''; list.replaceChildren(); detail.replaceChildren(); more.hidden = true; say('');
      if (!allowed) root.hidden = true;
    },
    search,
  };
}
