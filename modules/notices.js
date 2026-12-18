// 원보드 알림을 잔디 팀 알림 방으로 받는 연결. 주소는 넣기만 하고 다시 보여 주지 않는다.
import { createElement as el, replaceChildren } from './dom.js';
import { whenLabel } from './today.js';

const text = (tag, value, className) => el(tag, { text: value, className });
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
    text('p', '맡은 일, 내 답을 기다리는 일, 받은 답, 확인 부탁을 잔디 팀 알림 방 한 곳으로 알려 드립니다. 글 첫머리에 받는 사람 이름이 붙습니다. 평일 9시부터 18시까지만 보내고, 급하지 않은 일은 11시 30분과 17시 30분에 묶어 보냅니다.'),
    text('p', '모두 같은 방의 주소를 씁니다. 방을 옮길 때만 잔디 커넥트의 「Incoming Webhook」에서 새 방의 주소를 복사해 사람마다 바꿔 넣으세요. 이 주소를 아는 사람은 누구나 글을 보낼 수 있으니 채팅에 올리지 마세요.'),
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
