// 「오늘」과 「이번 주」에 안 된 것과 된 것. 이미 적어 둔 업무로 서버가 정리해 주므로 따로 적는 칸이 없다.
import { createElement as el, replaceChildren } from './dom.js';
import { dayLabel, dueLabel, whenLabel } from './today.js';

const RANGES = [['day', '오늘'], ['week', '이번 주'], ['last', '지난주']];
const SHOWN = 2;
const text = (tag, value, className) => el(tag, { text: value, className });
const weekAgo = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(Date.now() - 7 * 86400000));

function openFacts(task, end) {
  return [
    task.carried ? `${task.carried}일째 남음` : null,
    task.due_date ? dueLabel(task.due_date, end) : null,
    task.waiting_for ? `${task.waiting_for} 답을 기다림` : null,
    task.blocked_reason ? `막힌 이유: ${task.blocked_reason}` : null,
  ].filter(Boolean).join(' · ');
}

function items(list, line) {
  const box = el('div');
  const group = (tasks) => { const ul = el('ul'); ul.append(...tasks.map(line)); return ul; };
  if (!list.length) box.append(text('p', '없음', 'today-empty'));
  else box.append(group(list.slice(0, SHOWN)));
  if (list.length > SHOWN) {
    const rest = el('details');
    rest.append(text('summary', `나머지 ${list.length - SHOWN}건 보기`), group(list.slice(SHOWN)));
    box.append(rest);
  }
  return box;
}

function personCard({ seat, open, done }, end) {
  const card = el('div', { className: 'summary-person', attributes: { 'data-summary-seat': seat } });
  card.append(
    text('h4', seat),
    text('h5', `안 된 것 ${open.length}건`, open.length ? 'summary-open' : ''),
    items(open, (task) => {
      const li = text('li', task.title);
      const facts = openFacts(task, end);
      if (facts) li.append(text('p', facts, 'today-facts'));
      return li;
    }),
    text('h5', `된 것 ${done.length}건`, 'summary-done'),
    items(done, (task) => {
      const li = text('li', task.title);
      li.append(text('p', `${dayLabel(task.day)}${task.timed ? '' : ' (업무 날짜 기준)'}`, 'today-facts'));
      return li;
    }),
  );
  return card;
}

export function installSummary(fetcher, root = document.getElementById('teamSummary')) {
  if (!root) return { setUser() {} };
  let user = null;
  let range = 'day';
  let revision = 0;
  const buttons = RANGES.map(([key, label]) => {
    const node = el('button', { text: label, className: 'today-text-button', attributes: { type: 'button' } });
    node.addEventListener('click', () => { range = key; void load(); });
    return [key, node];
  });
  const switcher = el('div', { className: 'summary-range', attributes: { role: 'group', 'aria-label': '기간' } });
  switcher.append(...buttons.map(([, node]) => node));
  const heading = el('h3', { text: '된 것과 안 된 것', attributes: { id: 'teamSummaryHeading' } });
  const period = el('p');
  const head = el('div', { className: 'today-section-head' });
  head.append(heading, period, switcher);
  const list = el('div', { className: 'today-team-grid', attributes: { role: 'status' } });

  async function load() {
    if (!user) return;
    const version = ++revision;
    const asked = range;
    for (const [key, node] of buttons) node.setAttribute('aria-pressed', String(key === asked));
    const query = asked === 'last' ? `range=week&date=${weekAgo()}` : `range=${asked}`;
    let data = null;
    try {
      const response = await fetcher(`/team/summary?${query}`);
      if (response.ok) data = await response.json();
    } catch { /* 아래에서 못 읽었다고 알린다 */ }
    // 그 사이 다른 기간을 눌렀거나 다른 사람이 로그인했으면 버린다.
    if (version !== revision) return;
    if (!data) {
      period.textContent = '';
      replaceChildren(list, text('p', '정리한 내용을 불러오지 못했습니다. 새로고침해 주세요.', 'today-empty'));
      return;
    }
    period.textContent = data.start === data.end ? dayLabel(data.start) : `${dayLabel(data.start)}부터 ${dayLabel(data.end)}까지`;
    replaceChildren(list, ...(data.people.length
      ? data.people.map((person) => personCard(person, data.end))
      : [text('p', '이 계정은 팀원 명단에 없어 보여 드릴 일이 없습니다.', 'today-empty')]));
  }

  document.querySelector('[data-today-refresh]')?.addEventListener('click', () => void load());
  globalThis.addEventListener('oneboard:team-changed', () => void load());
  return {
    setUser(next) {
      if (next?.id && user?.id === next.id && user.role === next.role) return;
      user = next?.id && next.role !== 'system' ? next : null;
      revision += 1;
      range = 'day';
      replaceChildren(list);
      replaceChildren(root, ...(user ? [head, list] : []));
      root.hidden = !user;
      void load();
    },
  };
}

// ── 맡은 일을 본인의 잔디 1:1 대화로 받는 연결. 주소는 넣기만 하고 다시 보여 주지 않는다.
const RESULTS = { sent: '잘 갔습니다', failed: '잔디가 받지 않았습니다. 주소를 다시 넣어 주세요', unknown: '갔는지 확인하지 못했습니다' };

export function installNotices(fetcher, root = document.getElementById('noticePanel')) {
  if (!root) return { setUser() {} };
  let user = null;
  let revision = 0;

  async function call(path, method, body) {
    const account = user;
    let payload = null;
    let response = null;
    try {
      response = await fetcher(`/team/notices${path}`, method && {
        method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
      });
      payload = await response.json();
    } catch { /* 아래에서 처리 */ }
    if (account !== user) return null;
    if (response?.ok) return payload || { problem: '답을 끝까지 받지 못했습니다. 새로고침해서 확인해 주세요.' };
    return { problem: payload?.error?.message || '저장하지 못했습니다. 다시 눌러 주세요.' };
  }

  function personRow(person, notice) {
    const row = el('div', { className: 'notice-person' });
    const state = person.connected
      ? `연결됨${person.last_result ? ` · ${whenLabel(person.last_result_at)} ${RESULTS[person.last_result]}` : ''}` : '아직 연결 안 됨';
    const form = el('form');
    const address = el('input', {
      className: 'form-input',
      attributes: { type: 'password', autocomplete: 'off', required: '', maxlength: 300, 'aria-label': `${person.name} 잔디 주소`, placeholder: '잔디에서 복사한 주소' },
    });
    const act = (label, run, className = 'btn-secondary', type = 'button') => {
      const node = el('button', { text: label, className, attributes: { type, 'aria-label': `${person.name} ${label}` } });
      if (run) node.addEventListener('click', () => void run(node));
      return node;
    };
    const finish = async (work, done) => {
      for (const node of row.querySelectorAll('button')) node.disabled = true;
      const result = await work();
      if (!result) return;
      const loaded = await load();
      // 다시 그리지 못한 줄은 단추를 풀어 둔다.
      for (const node of row.querySelectorAll('button')) node.disabled = false;
      if (loaded === null) return;
      const said = result.problem || done(result);
      notice.textContent = loaded ? said : `${said} 목록은 다시 불러오지 못했습니다. 새로고침해 주세요.`;
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const url = address.value.trim();
      address.value = '';
      void finish(() => call(`/${person.user_id}`, 'PUT', { url }), () => `${person.name}: 연결했습니다. 「시험 보내기」로 확인해 주세요.`);
    });
    form.append(address, act(person.connected ? '주소 바꾸기' : '연결하기', null, 'btn-primary', 'submit'));
    if (person.connected) {
      form.append(
        act('시험 보내기', () => finish(() => call(`/${person.user_id}/test`, 'POST'), ({ result }) => `${person.name}: 시험 결과: ${RESULTS[result]}.`)),
        act('끊기', () => finish(() => call(`/${person.user_id}`, 'DELETE'), () => `${person.name}: 연결을 끊었습니다.`), 'today-text-button'),
      );
    }
    row.append(text('strong', person.name), text('span', state), form);
    return row;
  }

  const summary = text('summary', '잔디로 알림 받기');
  const box = el('details');
  const notice = el('p', { attributes: { role: 'status' } });
  const people = el('div');
  box.append(
    summary,
    text('p', '다른 사람이 나에게 맡긴 일을 잔디 1:1 대화로 알려 드립니다. 급한 일은 바로, 나머지는 평일 11시 30분과 17시 30분에 한 통으로 갑니다.'),
    text('p', '잔디 커넥트에서 「Incoming Webhook」을 추가하고, 받을 곳을 본인의 「1:1 JANDI 대화」로 고른 뒤 나온 주소를 아래에 붙여 넣으세요. 이 주소를 아는 사람은 누구나 글을 보낼 수 있으니 채팅에 올리지 마세요.'),
    notice, people,
  );

  // 다시 그렸으면 true, 못 읽었으면 false, 그사이 계정이나 목록이 바뀌었으면 null.
  async function load() {
    const version = ++revision;
    const data = await call('');
    if (version !== revision || !data) return null;
    if (!Array.isArray(data.people)) {
      notice.textContent = '알림 연결을 불러오지 못했습니다. 새로고침해 주세요.';
      return false;
    }
    const mine = data.people.find((person) => person.mine);
    summary.textContent = `잔디로 알림 받기 · ${mine?.connected ? '연결됨' : '아직 연결 안 됨'}`;
    notice.textContent = '';
    replaceChildren(people, ...data.people.map((person) => personRow(person, notice)));
    return true;
  }

  return {
    setUser(next) {
      if (next?.id && user?.id === next.id && user.role === next.role) return;
      user = next?.id && next.role !== 'system' ? next : null;
      revision += 1;
      box.open = false;
      notice.textContent = '';
      summary.textContent = '잔디로 알림 받기';
      replaceChildren(people);
      replaceChildren(root, user && box);
      root.hidden = !user;
      if (user) void load();
    },
  };
}
