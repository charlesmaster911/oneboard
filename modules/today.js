import { createElement, replaceChildren, setText } from './dom.js';
import { EXAMPLES, managerExample, readSaying, readSignature, signText } from './say.js';

const KINDS = {
  create: '새로 적기', done: '끝냄', sent: '나감', ready: '다 만듦', move: '미루기', wait: '답 기다림', block: '막힘', remove: '지우기', none: '넣지 않음',
};
const KIND_TONES = { create: 'doing', done: 'sent', sent: 'sent', ready: 'ready', move: 'plan', wait: 'wait', block: 'wait', remove: 'late', none: 'plain' };
const STATE_TONES = {
  '기한 지남': 'late', '답 기다림': 'wait', 막힘: 'wait', '내보낼 차례': 'ready', '하는 중': 'doing', 나감: 'sent', 정해짐: 'plan',
};
const TEXT = {
  loading: '불러오는 중입니다.',
  readFailed: '일을 불러오지 못했습니다. 다시 시도해 주세요.',
  saveFailed: '저장하지 못했습니다. 입력한 내용은 그대로 있습니다.',
  session: '로그인이 끝났습니다. 다시 로그인해 주세요.',
  stale: '새 화면이 나왔습니다. 적은 글을 복사해 두고 새로고침한 뒤 다시 넣어 주세요.',
};
const DETAIL_FIELDS = [
  'task', 'destination', 'due_date', 'impact_area', 'waiting_for', 'waiting_task_id', 'blocked_reason',
  'result_url', 'dispatch_record', 'reaction_note', 'original_ref',
];

function el(tag, options = {}, ...children) {
  const { on = {}, ...rest } = options;
  const node = createElement(tag, rest);
  for (const [type, handler] of Object.entries(on)) node.addEventListener(type, handler);
  node.append(...children.flat(2).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

function button(label, className, onClick, attributes = {}) {
  return el('button', { className, text: label, attributes: { type: 'button', ...attributes }, on: { click: onClick } });
}

function dayNumber(value) {
  return Math.round(Date.parse(`${value}T00:00:00Z`) / 86400000);
}

function seoulDay(value) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(value));
}

// 「12/17 09:05」처럼 한국 시각으로 짧게 적는다.
export function whenLabel(value) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value)).map(({ type, value: part }) => [type, part]));
  return `${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

// 배포 전에 열어 둔 옛 화면은 새 글을 잘못 나눌 수 있다. 저장 직전에 지금 나와 있는 화면과 같은지 본다.
// 확인 자체가 안 되면 저장을 막지 않는다.
export async function isStale(build = globalThis.ONEBOARD_CONFIG?.build, read = globalThis.fetch) {
  if (!build) return false;
  try {
    const response = await read('config.js', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    const text = response.ok ? await response.text() : '';
    const latest = /"build":\s*"([^"]+)"/.exec(text)?.[1];
    return Boolean(latest) && latest !== build;
  } catch {
    return false;
  }
}

export function dayLabel(value) {
  const [, month, day] = String(value).split('-').map(Number);
  const weekday = '일월화수목금토'[new Date(`${value}T00:00:00Z`).getUTCDay()];
  return `${month}월 ${day}일 ${weekday}요일`;
}

export function dueLabel(due, today) {
  if (!due) return '기한 없음';
  const gap = dayNumber(due) - dayNumber(today);
  if (gap < 0) return `기한 ${-gap}일 지남`;
  if (gap === 0) return '오늘까지';
  if (gap === 1) return '내일까지';
  const [, month, day] = due.split('-').map(Number);
  return `${month}월 ${day}일까지`;
}

function pill(label, tone = STATE_TONES[label] || 'plain') {
  return el('span', { className: `today-pill today-pill-${tone}`, text: label });
}

// 아직 시작 전인 일에는 표시를 붙이지 않는다. 눈에 띄어야 할 상태만 남긴다.
const statePill = (state) => (['들어옴', '정해짐'].includes(state) ? null : pill(state));

function field(name, label, control, hint) {
  control.name = name;
  return el('label', { className: 'today-field' },
    el('span', { text: label }), control, hint ? el('small', { text: hint }) : null);
}

function input(value, attributes = {}, onInput) {
  const control = el('input', { className: 'form-input', attributes: { type: 'text', ...attributes } });
  if (onInput) control.addEventListener('input', () => onInput(control.value));
  control.value = value || '';
  return control;
}

function options(pairs) {
  return pairs.map(([key, label]) => {
    const option = el('option', { text: label });
    option.value = key;
    return option;
  });
}

function select(pairs, value) {
  const control = el('select', { className: 'form-input' }, options(pairs));
  control.value = value || '';
  return control;
}

function errorLine() {
  return el('p', { className: 'today-form-error', attributes: { 'data-form-error': '', role: 'alert' } });
}

function showFormError(form, error) {
  if (!form) return;
  setText(form.querySelector('[data-form-error]'), error.message);
  form.querySelectorAll('[aria-invalid]').forEach((control) => control.removeAttribute('aria-invalid'));
  const control = error.field ? form.elements[error.field] : null;
  if (control?.focus) {
    const folded = control.closest('details');
    if (folded) folded.open = true;
    control.setAttribute('aria-invalid', 'true');
    control.focus();
  }
}

function readForm(form, names) {
  return Object.fromEntries(names
    .filter((name) => form.elements[name] && !form.elements[name].disabled)
    .map((name) => [name, form.elements[name].value.trim() || null]));
}

export function installToday({
  fetcher,
  root = document.getElementById('todayBoard'),
  tab = document.querySelector('[data-section="today"]'),
} = {}) {
  if (!root) return { setUser() {}, reload() {} };
  const body = root.querySelector('[data-today-body]');
  const status = root.querySelector('[role=status]');
  const dateLabel = root.querySelector('[data-today-date]');
  // 「된 것과 안 된 것」은 summary.js가 채운다. 여기서는 자리만 잡아 준다.
  const summaryBox = root.querySelector('#teamSummary');
  const blankView = () => ({ seat: null, openId: null, waitingOpen: false, goalsOpen: false, editingGoals: false, undo: null });
  let user = null;
  let revision = 0;
  let saving = false;
  let data = null;
  let rows = [];
  let view = blankView();

  const tell = (message) => setText(status, message);
  const allTasks = () => [...data.top, ...data.waiting];
  const areaPairs = () => [['', '아직 모름'], ...data.areas.map((area) => [area, area])];
  const seatPairs = () => data.seats.map((seat) => [seat, seat]);

  async function call(path, request) {
    const failed = request ? TEXT.saveFailed : TEXT.readFailed;
    let response;
    if (request) {
      const account = user;
      const stale = await isStale();
      // 확인을 기다리는 사이 다른 사람이 로그인했으면 앞 사람의 글을 보내지 않는다.
      if (user !== account) throw new Error(failed);
      if (stale) throw new Error(TEXT.stale);
    }
    try {
      response = await fetcher(path, request);
    } catch (error) {
      throw new Error(error?.code === 'SESSION_EXPIRED' ? TEXT.session : failed);
    }
    const payload = await response.json().catch(() => null);
    if (response.ok) return payload;
    const failure = new Error(response.status < 500 && payload?.error?.message ? payload.error.message : failed);
    failure.field = payload?.error?.field;
    throw failure;
  }

  const send = (path, method, payload) => call(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const patchTask = (id, patch) => send(`/team/tasks/${encodeURIComponent(id)}`, 'PATCH', patch);

  async function load({ quiet = false } = {}) {
    if (!user) return;
    const version = ++revision;
    root.setAttribute('aria-busy', 'true');
    if (!quiet) tell(TEXT.loading);
    try {
      const query = `?include=flow${view.seat ? `&seat=${encodeURIComponent(view.seat)}` : ''}`;
      const today = await call(`/team/today${query}`);
      if (version !== revision) return;
      data = today;
      rows = today.flow || [];
      render();
      // 목록을 새로 받았으면 적던 글도 새 목록에 다시 맞춰 보여 준다.
      if (!quiet) { readDraft(); tell(''); }
    } catch (error) {
      if (version !== revision) return;
      data = null;
      sayBox.hidden = true;
      replaceChildren(body, el('div', { className: 'today-failed' },
        el('p', { text: error.message }), button('다시 시도', 'btn-primary', () => void load())));
      tell('');
    } finally {
      if (version === revision) root.setAttribute('aria-busy', 'false');
    }
  }

  // 저장이 끝난 뒤에만 화면을 다시 그린다. 실패하면 적던 내용이 그 자리에 남는다.
  async function save(work, { done, settle, onError }) {
    if (saving) return false;
    let result;
    const account = user;
    saving = true;
    root.classList.add('is-saving');
    tell('저장하는 중입니다.');
    try {
      result = await work();
      // 저장을 기다리는 사이 계정이 바뀌었으면 앞 사람의 내용을 보이지 않는다.
      if (user !== account) return false;
      view.undo = null;
      settle?.(result);
      globalThis.dispatchEvent?.(new CustomEvent('oneboard:team-changed'));
      await load({ quiet: true });
      if (user === account) tell(done);
      return true;
    } catch (error) {
      if (user !== account) return false;
      tell(error.message);
      onError?.(error);
      return false;
    } finally {
      saving = false;
      root.classList.remove('is-saving');
    }
  }

  function focusTask(id) {
    [...body.querySelectorAll('[data-task]')].find((item) => item.dataset.task === String(id))
      ?.querySelector('button')?.focus();
  }

  function closeDetail() {
    const id = view.openId;
    view.openId = null;
    render();
    focusTask(id);
  }

  function openDetail(id) {
    view.openId = id;
    if (data.waiting.some((task) => task.id === id)) view.waitingOpen = true;
    render();
    body.querySelector('[data-detail] :is(input, textarea):enabled')?.focus();
  }

  // 사람이 보고 누른 제목과 담당을 함께 보낸다. 그 사이 바뀌었으면 서버가 저장하지 않는다.
  const shown = ({ task, assignee }) => ({ task, assignee });
  const sendSaid = (items, by) => send('/team/today/say', 'POST', { date: data.date, items, ...(by ? { by } : {}) });

  // 되돌릴 값은 서버가 끝내기 바로 앞의 모습으로 준다.
  const canUndo = (result) => { view.undo = result?.undo?.length ? result.undo : null; };
  const titles = (tasks) => tasks.map(({ task }) => task).join(', ');

  function undo(tasks) {
    void save(() => sendSaid(tasks), { done: `되돌렸습니다: ${titles(tasks)}` });
  }

  function finish(task) {
    // 끝내면 기다리던 쪽의 연결도 풀린다. 그 연결은 되돌려도 살아나지 않아 먼저 묻는다.
    if (task.blocks_others && !globalThis.confirm(`다른 사람이 기다리는 일입니다. 「${task.task}」을 끝냈다고 할까요?`)) return;
    void save(() => sendSaid([{ op: 'done', id: task.id, ...shown(task) }]), {
      done: `끝냈습니다: ${task.task}`, settle: canUndo,
    });
  }

  function raise(task) {
    const ids = [task.id, ...allTasks().map(({ id }) => id).filter((id) => id !== task.id)];
    void save(() => send('/team/today/order', 'PUT', {
      date: data.date, ids, ...(view.seat ? { seat: view.seat } : {}),
    }), { done: `오늘 할 일 맨 위로 올렸습니다: ${task.task}` });
  }

  // ── 말로 적는 칸. 화면을 다시 그려도 적던 글이 사라지지 않게 한 번만 만든다.
  const sayText = el('textarea', {
    className: 'form-textarea',
    attributes: { id: 'todaySay', rows: 3, maxlength: 3000, 'aria-describedby': 'todaySayExamples' },
    on: { input: () => readDraft() },
  });
  const sayExamples = el('div', { className: 'today-examples', attributes: { id: 'todaySayExamples' } });
  const sayList = el('ul', { className: 'today-draft' });
  const sayError = errorLine();
  const sayButton = button('이대로 넣기', 'btn-primary', () => submitDraft());
  const sayActions = el('div', { className: 'today-detail-actions' }, sayButton,
    button('지우고 다시 적기', 'today-text-button', () => { clearDraft(); sayText.focus(); }));
  const sayBox = el('section', { className: 'today-say', attributes: { 'data-say': '' } },
    el('label', { text: '할 일이나 끝난 일을 말하듯 적어 주세요', attributes: { for: 'todaySay' } }),
    sayText, sayExamples, sayList, sayError, sayActions);
  sayBox.hidden = true;
  body.before(sayBox);
  let draft = [];
  let signature = null;

  function knownTasks() {
    const own = data.seat === data.my_seat || data.can_manage ? allTasks() : [];
    const others = rows.flatMap(({ seat, tasks = [] }) => tasks.filter(({ id }) => id)
      .map(({ title, ...task }) => ({ ...task, task: title, assignee: seat })));
    return [...new Map([...others, ...own].map((task) => [task.id, task])).values()];
  }

  const peopleNames = () => rows.filter(({ kind }) => kind === 'person').map(({ seat }) => seat);
  const ready = (item) => item.op !== 'none' && (item.op === 'create' ? Boolean(item.task.trim()) : Boolean(item.id));

  function readDraft() {
    if (!data) return;
    const signed = readSignature(sayText.value);
    signature = signed.by;
    draft = readSaying(signed.rest, {
      today: data.date, me: data.my_seat || data.seats?.[0], manager: data.can_manage, names: rows.map(({ seat }) => seat), tasks: knownTasks(),
    });
    renderDraft();
  }

  function clearDraft() {
    sayText.value = '';
    signature = null;
    draft = [];
    renderDraft();
  }

  function checkDraft() {
    const wanted = draft.filter(({ op }) => op !== 'none');
    sayButton.disabled = !wanted.length || !wanted.every(ready);
    setText(sayButton, wanted.length ? `이대로 넣기 (${wanted.length}건)` : '이대로 넣기');
  }

  function draftFacts(item) {
    if (item.op === 'none') return item.message;
    if (item.op === 'move') return `${dayLabel(item.date)}로`;
    if (item.op === 'wait') return `${item.note} 답을 기다림`;
    if (item.op === 'block') return `막힌 이유: ${item.note}`;
    if (item.op !== 'create') {
      return [
        data.can_manage ? item.assignee : null,
        item.op !== 'remove' && knownTasks().find(({ id }) => id === item.id)?.blocks_others ? '기다리던 사람의 일도 풀립니다' : null,
      ].filter(Boolean).join(' · ');
    }
    return [
      item.hint || (data.can_manage ? item.assignee : null),
      item.done ? '목록에 없던 일이라 끝낸 일로 남깁니다' : null,
      item.date ? `${dayLabel(item.date)}부터` : null,
      item.due_date ? dueLabel(item.due_date, data.date) : null,
    ].filter(Boolean).join(' · ');
  }

  function draftSubject(item) {
    if (item.op === 'create') {
      return input(item.task, {
        maxlength: 300, 'aria-label': '할 일',
      }, (value) => { item.task = value; checkDraft(); });
    }
    if (!item.choices) return el('span', { className: 'today-draft-title', text: item.task || item.said });
    const pick = select([['', '어느 일인지 골라 주세요'], ...item.choices.map(({ id, task, assignee }) => (
      [id, data.can_manage ? `${task} (${assignee})` : task])),
    ...(item.title ? [['new', `목록에 없던 일, 끝낸 일로 남기기: ${item.title}`]] : [])], item.id);
    pick.setAttribute('aria-label', `「${item.said}」에 맞는 일`);
    pick.addEventListener('change', () => {
      // 고른 순간 화면에 보인 제목과 담당을 붙잡아 둔다.
      const { task, assignee } = item.choices.find(({ id }) => id === pick.value) || {};
      Object.assign(item, { id: pick.value || null, task, assignee });
      setText(pick.closest('li').querySelector('.today-draft-facts'), draftFacts(item));
      checkDraft();
    });
    return pick;
  }

  function renderDraft() {
    setText(sayError, '');
    sayExamples.hidden = draft.length > 0;
    sayActions.hidden = !draft.length;
    replaceChildren(sayList, ...(signature && draft.length ? [el('li', { className: 'today-signed' },
      el('span', { text: `${signText(signature)} 서명으로 남깁니다` }))] : []), ...draft.map((item) => el('li', { className: item.op === 'none' ? 'is-none' : '' },
      pill(item.op === 'create' && item.done ? KINDS.done : KINDS[item.op], KIND_TONES[item.op]),
      draftSubject(item),
      el('span', { className: 'today-draft-facts', text: draftFacts(item) }),
      button('빼기', 'today-text-button', () => {
        draft = draft.filter((other) => other !== item);
        renderDraft();
        (sayList.querySelector('button') || sayText).focus();
      }, { 'aria-label': `「${item.said}」 빼기` }))));
    checkDraft();
  }

  function submitDraft() {
    if (sayButton.disabled) return;
    const items = draft.filter(({ op }) => op !== 'none').map((item) => (item.id === 'new'
      ? { op: 'create', task: item.title, assignee: item.owner, done: true, note: item.note }
      : item));
    const counted = items.length;
    sayText.readOnly = true;
    void save(() => sendSaid(items.map(({ op, id, task, assignee, date, due_date, done, note }) => (op === 'create'
      ? { op, task: task.trim(), date, due_date, done, note, ...(data.can_manage ? { assignee } : {}) }
      : { op, id, date, note, task, assignee })), signature), {
      done: `${counted}건을 넣었습니다.`,
      settle: (result) => { clearDraft(); canUndo(result); },
      onError: (error) => setText(sayError, error.message),
    }).finally(() => { sayText.readOnly = false; });
  }

  function showSeat(seat) {
    view = { ...blankView(), seat: seat === data.my_seat ? null : seat };
    return load();
  }

  // 관리자는 기다리는 일을 정확히 골라 이을 수 있다. 이어 두면 그 일이 앞으로 올라온다.
  function waitingLink(task, waitingFor) {
    const control = select([], '');
    function fill() {
      const seat = waitingFor.value.trim();
      const pairs = [['', '고르지 않음'], ...(rows.find((row) => row.seat === seat)?.tasks || [])
        .filter(({ id }) => id && id !== task.id).map(({ id, title }) => [id, title])];
      const linked = seat === task.waiting_for ? task.waiting_task_id : null;
      if (linked && !pairs.some(([id]) => id === linked)) pairs.push([linked, '이어 둔 일']);
      control.replaceChildren(...options(pairs));
      control.value = linked || '';
    }
    waitingFor.addEventListener('change', fill);
    fill();
    return control;
  }

  function renderDetail(task) {
    const manager = data.can_manage;
    const listId = `today-seats-${task.id}`;
    const waitingFor = input(task.waiting_for, { maxlength: 60, list: listId });
    const due = input(task.due_date, { type: 'date' });
    due.disabled = !manager && Boolean(task.due_date);
    const area = select(areaPairs(), task.impact_area);
    area.disabled = !manager && Boolean(task.impact_area);
    const title = input(task.task, { maxlength: 300 });
    title.disabled = !manager;
    const memo = el('textarea', { className: 'form-textarea', attributes: { rows: 2 } });
    memo.value = task.memo;

    function submit(event) {
      event.preventDefault();
      const now = readForm(form, DETAIL_FIELDS);
      if (manager && !now.task) {
        showFormError(form, { message: '할 일을 적어 주세요.', field: 'task' });
        return;
      }
      // 손댄 칸만 보낸다. 그 사이 다른 사람이 적은 칸을 옛 값으로 덮지 않는다.
      const patch = Object.fromEntries(Object.entries(now).filter(([name, value]) => value !== opened[name]));
      if ('waiting_for' in patch && 'waiting_task_id' in now) patch.waiting_task_id = now.waiting_task_id;
      if (memo.value !== openedMemo) patch.memo = memo.value.trim();
      const owner = form.elements.assignee?.value;
      if (owner && owner !== task.assignee) patch.assignee = owner;
      if (!Object.keys(patch).length) { closeDetail(); return; }
      void save(() => patchTask(task.id, patch), {
        done: patch.assignee ? `${task.task}: ${patch.assignee}에게 넘겼습니다.` : `${patch.task || task.task}: 저장했습니다.`,
        settle: () => { view.openId = null; },
        onError: (error) => showFormError(form, error),
      });
    }

    const form = el('form', {
      className: 'today-detail',
      attributes: { 'data-detail': task.id, 'aria-label': `${task.task} 고치기`, novalidate: '' },
      on: { submit, keydown: (event) => { if (event.key === 'Escape') closeDetail(); } },
    },
    el('fieldset', { attributes: { 'aria-label': '기본' } },
      field('task', '할 일', title),
      manager ? field('assignee', '담당', select(seatPairs(), task.assignee)) : null,
      field('due_date', '기한', due, due.disabled ? '정해진 기한은 관리자가 바꿉니다' : null),
      field('waiting_for', '누구의 답을 기다리나요', waitingFor, '답을 줘야 하는 사람입니다. 일을 맡을 사람은 「담당」에서 고릅니다'),
      field('blocked_reason', '막힌 이유', input(task.blocked_reason, { maxlength: 300 })),
      field('memo', '메모', memo)),
    el('details', {}, el('summary', { text: '더 적기' }), el('fieldset', { attributes: { 'aria-label': '더 적기' } },
      field('destination', '나갈 곳', input(task.destination, { maxlength: 120, placeholder: '예: 스마트스토어, 거래처 메일' })),
      field('impact_area', '닿는 칸', area),
      field('result_url', '결과 주소', input(task.result_url, { inputmode: 'url', maxlength: 1000, placeholder: 'https://' })),
      field('dispatch_record', '보낸 기록', input(task.dispatch_record, { maxlength: 500 })),
      field('reaction_note', '반응 한 줄', input(task.reaction_note, { maxlength: 500 })),
      manager ? field('waiting_task_id', '기다리는 일', waitingLink(task, waitingFor)) : null,
      manager ? field('original_ref', '원래 번호', input(task.original_ref, { maxlength: 80 })) : null)),
    el('datalist', { attributes: { id: listId } }, options(rows.map(({ seat }) => [seat, '']))),
    errorLine(),
    el('div', { className: 'today-detail-actions' },
      el('button', { className: 'btn-primary', text: '저장', attributes: { type: 'submit' } }),
      button('닫기', 'today-text-button', closeDetail),
      manager ? button('이 일 지우기', 'today-text-button today-remove', () => {
        if (!globalThis.confirm(`「${task.task}」을 지울까요?`)) return;
        void save(() => sendSaid([{ op: 'remove', id: task.id, ...shown(task) }]), {
          done: `지웠습니다: ${task.task}`, settle: () => { view.openId = null; },
        });
      }) : null));
    // 입력칸이 줄바꿈을 바꿔 담으므로 서버 원문이 아니라 입력칸의 처음 값과 견준다.
    const opened = readForm(form, DETAIL_FIELDS);
    const openedMemo = memo.value;
    return form;
  }

  function taskFacts(task) {
    return [
      task.due_date ? dueLabel(task.due_date, data.date) : null,
      task.waiting_for ? `${task.waiting_for} 답을 기다림` : null,
      task.blocked_reason ? `막힌 이유: ${task.blocked_reason}` : null,
      task.blocks_others ? '다른 사람이 이 일을 기다림' : null,
    ].filter(Boolean).join(' · ');
  }

  function renderTask(task, inWaiting) {
    const open = view.openId === task.id;
    const facts = taskFacts(task);
    const act = (label, className, run) => button(label, className, run, { 'aria-label': `${task.task} ${label}` });
    return el('li', { className: `today-task${open ? ' is-open' : ''}`, attributes: { 'data-task': task.id } },
      el('div', { className: 'today-task-head' }, el('h4', { text: task.task }), statePill(task.state)),
      facts ? el('p', { className: 'today-facts', text: facts }) : null,
      open ? renderDetail(task) : el('div', { className: 'today-task-actions' },
        inWaiting ? act('오늘 하기', 'btn-secondary', () => raise(task)) : null,
        act('끝났어요', 'btn-secondary', () => finish(task)),
        act('고치기', 'today-text-button', () => openDetail(task.id))));
  }

  function renderGoals() {
    if (view.editingGoals) return renderGoalForm();
    if (!data.goals.length && !data.can_manage) return null;
    const done = data.goals.filter((goal) => goal.done).length;
    const box = el('details', { className: 'today-week' },
      el('summary', { text: data.goals.length ? `이번 주 목표 ${data.goals.length}가지, ${done}가지 이룸` : '이번 주 목표가 아직 없습니다' }),
      data.goals.length ? el('ol', { className: 'today-goals' }, data.goals.map((goal) => el('li', { className: goal.done ? 'is-done' : '' },
        el('strong', { text: goal.text }),
        goal.area ? pill(goal.area, 'area') : null,
        goal.done ? pill('이룸', 'sent') : null))) : null,
      data.weak_area ? el('p', { text: `이번 주 가장 약한 칸: ${data.weak_area}` }) : null,
      data.can_manage ? button('목표 고치기', 'today-text-button', () => {
        view.editingGoals = true;
        render();
        body.querySelector('[data-goal-form] input')?.focus();
      }, { 'aria-label': '이번 주 목표 고치기' }) : null);
    box.open = view.goalsOpen;
    box.addEventListener('toggle', () => { view.goalsOpen = box.open; });
    return box;
  }

  function renderGoalForm() {
    const lines = [0, 1, 2].map((index) => {
      const goal = data.goals[index] || {};
      const done = el('input', { attributes: { type: 'checkbox' } });
      done.checked = goal.done === true;
      const area = select(areaPairs(), goal.area);
      area.setAttribute('aria-label', `목표 ${index + 1}이 닿는 칸`);
      return { text: input(goal.text, { maxlength: 120, 'aria-label': `목표 ${index + 1}` }), area, done };
    });
    const weak = select(areaPairs(), data.weak_area);
    const close = () => {
      view.editingGoals = false;
      render();
      body.querySelector('[aria-label="이번 주 목표 고치기"]')?.focus();
    };
    const form = el('form', {
      className: 'today-week today-goal-form',
      attributes: { 'data-goal-form': '', 'aria-label': '이번 주 목표 고치기' },
      on: {
        submit: (event) => {
          event.preventDefault();
          void save(() => send('/team/week-focus', 'PUT', {
            date: data.date,
            weak_area: weak.value || null,
            goals: lines.map(({ text, area, done }) => ({ text: text.value.trim(), area: area.value || null, done: done.checked }))
              .filter(({ text }) => text),
          }), {
            done: '이번 주 목표를 저장했습니다.',
            settle: () => { view.editingGoals = false; },
            onError: (error) => showFormError(form, error),
          });
        },
        keydown: (event) => { if (event.key === 'Escape') close(); },
      },
    },
    el('h3', { text: '이번 주 꼭 이룰 세 가지' }),
    lines.map(({ text, area, done }) => el('div', { className: 'today-goal-line' }, text, area, el('label', {}, done, ' 이룸'))),
    field('weak_area', '이번 주 가장 약한 칸', weak),
    errorLine(),
    el('div', { className: 'today-detail-actions' },
      el('button', { className: 'btn-primary', text: '저장', attributes: { type: 'submit' } }),
      button('닫기', 'today-text-button', close)));
    return form;
  }

  function renderMine() {
    const viewing = view.seat && view.seat !== data.my_seat;
    const { top, waiting, waiting_on_me: onMe } = data;
    const waitingBox = el('details', { className: 'today-waiting' },
      el('summary', { text: `대기함 ${waiting.length}건` }),
      waiting.length
        ? el('ul', { className: 'today-tasks' }, waiting.map((task) => renderTask(task, true)))
        : null);
    waitingBox.hidden = !waiting.length;
    waitingBox.open = view.waitingOpen;
    waitingBox.addEventListener('toggle', () => { view.waitingOpen = waitingBox.open; });
    return el('section', { className: 'today-mine', attributes: { 'aria-labelledby': 'todayMineHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: viewing ? `${view.seat}의 오늘 세 가지` : '내 오늘 세 가지', attributes: { id: 'todayMineHeading' } }),
        viewing ? button('내 목록으로', 'today-text-button', () => void showSeat(null)) : null),
      view.undo ? button(`방금 끝낸 일 되돌리기: ${titles(view.undo)}`, 'today-text-button today-undo', () => undo(view.undo)) : null,
      onMe.length ? el('div', { className: 'today-on-me' },
        el('strong', { text: `${viewing ? `${view.seat}의` : '내'} 답을 기다리는 일 ${onMe.length}건` }),
        el('ul', {}, onMe.map(({ seat, title }) => el('li', { text: `${seat} · ${title}` })))) : null,
      top.length
        ? el('ol', { className: 'today-tasks' }, top.map((task) => renderTask(task, false)))
        : el('p', { className: 'today-empty', text: viewing ? '지금 맡은 일이 없습니다' : '아직 없습니다. 위에 말하듯 적으면 여기에 나옵니다' }),
      waitingBox);
  }

  // 서로 무슨 일을 하는지 보는 자리. 읽기만 하고, 고치는 일은 그 사람 목록에서 한다.
  function renderTeam() {
    const shown = data.seat;
    const line = (task) => {
      const facts = taskFacts(task);
      return el('li', {},
        el('div', { className: 'today-task-head' }, el('span', { text: task.title }), statePill(task.state)),
        facts ? el('p', { className: 'today-facts', text: facts }) : null);
    };
    const cards = rows.filter(({ seat }) => seat !== shown).map(({ seat, current, tasks }) => {
      // 전체 목록을 받지 못한 사람은 지금 하는 일 하나만 보인다.
      const list = tasks || (current ? [current] : []);
      return el('div', { attributes: { 'data-team-seat': seat } },
        el('h4', {}, data.can_manage
          ? button(seat, 'today-seat', () => void showSeat(seat), { 'aria-label': `${seat} 목록 열기` })
          : seat,
        tasks ? el('small', { text: ` ${list.length}건` }) : null),
        list.length
          ? el('ul', {}, list.slice(0, 3).map(line))
          : el('p', { className: 'today-empty', text: '적어 둔 일이 없습니다' }),
        list.length > 3 ? el('details', {},
          el('summary', { text: `나머지 ${list.length - 3}건 보기` }), el('ul', {}, list.slice(3).map(line))) : null);
    });
    return el('section', { className: 'today-team', attributes: { 'aria-labelledby': 'todayTeamHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: '팀이 지금 하는 일', attributes: { id: 'todayTeamHeading' } }),
        data.can_manage ? el('p', { text: '이름을 누르면 그 사람 목록이 열립니다' }) : null),
      el('div', { className: 'today-team-grid' }, cards));
  }

  // 사람이 직접 한 일에는 이름만, AI가 한 일에는 서명과 풀어 쓴 말을 붙인다.
  const actor = ({ by, person }) => (by ? `${signText(by)} ${by.reading}` : person || '이름 모름');

  function renderHandoffs() {
    const { handoffs } = data;
    if (handoffs === undefined) return null;
    const heading = el('div', { className: 'today-section-head' },
      el('h3', { text: '신분증과 인수인계', attributes: { id: 'todayHandoffHeading' } }),
      el('p', { text: '최근 7일, 누가 무엇으로 했고 누구에게 넘어갔는지' }));
    const section = (...parts) => el('section', { className: 'today-handoffs', attributes: { 'aria-labelledby': 'todayHandoffHeading' } }, heading, ...parts);
    if (!handoffs) return section(el('p', { className: 'today-empty', text: '기록을 불러오지 못했습니다. 새로고침해 주세요.' }));

    const cards = new Map(peopleNames().map((name) => [name, new Map()]));
    for (const { steps } of handoffs) {
      for (const step of steps) {
        const owner = step.by?.owner || step.person;
        if (!owner) continue;
        if (!cards.has(owner)) cards.set(owner, new Map());
        const card = step.by ? `[${step.by.code}] ${step.by.reading}` : '직접';
        const seen = cards.get(owner).get(card) || { count: 0, at: step.at };
        cards.get(owner).set(card, { count: seen.count + 1, at: seen.at > step.at ? seen.at : step.at });
      }
    }
    const stepLine = (step) => {
      const facts = [
        step.by?.author ? `작성 ${step.by.author}` : null, step.by?.requested ? `요청 ${step.by.requested}` : null,
        step.by?.directed ? `지시 ${step.by.directed}` : null, step.by?.approved ? `승인 ${step.by.approved}` : null,
      ].filter(Boolean).join(' · ');
      return el('li', {},
        el('time', { text: whenLabel(step.at), attributes: { datetime: step.at } }),
        el('strong', { text: step.to ? `${step.step} → ${step.to}` : step.step }),
        el('span', { text: actor(step) }),
        facts ? el('p', { className: 'today-facts', text: facts }) : null);
    };
    const chain = ({ title, seat, steps }) => el('li', {},
      el('div', { className: 'today-task-head' }, el('span', { text: title }), el('small', { text: seat ? `지금 ${seat}` : '지운 일' })),
      el('ol', {}, steps.map(stepLine)));
    return section(
      el('ul', { className: 'today-id-cards' }, [...cards].map(([owner, used]) => el('li', {},
        el('h4', { text: owner }),
        used.size ? [...used].map(([card, { count, at }]) => el('p', {},
          el('span', { text: card }), el('small', { text: `${count}번 · 마지막 ${whenLabel(at)}` }))) : el('p', { className: 'today-empty', text: '아직 기록 없음' })))),
      handoffs.length ? el('ul', { className: 'today-chains' }, handoffs.slice(0, 5).map(chain))
        : el('p', { className: 'today-empty', text: '아직 넘겨받은 일이 없습니다. 지금부터 일을 맡기거나 끝내면 여기에 쌓입니다.' }),
      handoffs.length > 5 ? el('details', {}, el('summary', { text: `나머지 ${handoffs.length - 5}건 보기` }),
        el('ul', { className: 'today-chains' }, handoffs.slice(5).map(chain))) : null);
  }

  function renderUnsent() {
    if (!data.unsent.length) return null;
    return el('section', { className: 'today-unsent', attributes: { 'aria-labelledby': 'todayUnsentHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: `만들었는데 아직 안 나간 일 ${data.unsent.length}건`, attributes: { id: 'todayUnsentHeading' } })),
      el('ul', {}, data.unsent.map((task) => {
        const days = dayNumber(data.date) - dayNumber(seoulDay(task.ready_at));
        return el('li', {},
          el('strong', { text: task.task }),
          el('span', { text: `${task.assignee} · ${days > 0 ? `만든 지 ${days}일` : '오늘 만듦'}` }),
          button('내보냈어요', 'btn-secondary', () => void save(() => sendSaid([{ op: 'sent', id: task.id, ...shown(task) }]), {
            done: `내보낸 일로 옮겼습니다: ${task.task}`,
          }), { 'aria-label': `${task.task} 내보냈어요` }));
      })));
  }

  function renderExamples() {
    const other = data.can_manage ? peopleNames().find((name) => name !== data.my_seat) : null;
    replaceChildren(sayExamples, el('p', { text: '이렇게 적으면 알아서 나눕니다' }),
      el('ul', {}, [...EXAMPLES, other ? managerExample(other) : null].filter(Boolean).map((text) => el('li', { text }))));
  }

  function render() {
    if (!data) return;
    setText(dateLabel, dayLabel(data.date));
    sayBox.hidden = false;
    renderExamples();
    replaceChildren(body,
      el('div', { className: 'today-middle' }, renderMine(), renderTeam()),
      summaryBox,
      renderHandoffs(),
      renderUnsent(),
      renderGoals());
  }

  renderDraft();
  root.querySelector('[data-today-refresh]').addEventListener('click', () => void load());
  tab?.addEventListener('click', () => void load());

  return {
    reload: load,
    setUser(next) {
      const same = next && user && next.id === user.id && next.role === user.role;
      if (same) return;
      user = next && next.role !== 'system' ? next : null;
      revision += 1;
      data = null;
      rows = [];
      view = blankView();
      replaceChildren(body);
      sayBox.hidden = true;
      clearDraft();
      setText(dateLabel, '');
      tell('');
      if (user) void load();
    },
  };
}
