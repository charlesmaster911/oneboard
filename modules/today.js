import { createElement, replaceChildren, setText } from './dom.js';

const STEPS = [
  ['received', '들어옴'], ['planned', '정해짐'], ['working', '하는 중'], ['sent', '나감'], ['reviewed', '반응 확인'],
];
const STATE_TONES = {
  '기한 지남': 'late', '답 기다림': 'wait', 막힘: 'wait', '내보낼 차례': 'ready', '하는 중': 'doing', 나감: 'sent', 정해짐: 'plan',
};
const TEXT = {
  loading: '불러오는 중입니다.',
  readFailed: '일을 불러오지 못했습니다. 다시 시도해 주세요.',
  saveFailed: '저장하지 못했습니다. 입력한 내용은 그대로 있습니다.',
  session: '로그인이 끝났습니다. 다시 로그인해 주세요.',
};
const DETAIL_FIELDS = [
  'destination', 'due_date', 'impact_area', 'waiting_for', 'waiting_task_id', 'blocked_reason',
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

// 올리거나 내린 뒤의 순서. 범위를 벗어나면 그대로 돌려준다.
export function moveTask(ids, id, target) {
  const from = ids.indexOf(id);
  if (from < 0 || target < 0 || target >= ids.length || from === target) return ids;
  const next = ids.filter((item) => item !== id);
  next.splice(target, 0, id);
  return next;
}

// 지금 칸에서 누를 다음 단추 하나. 적을 것이 더 있으면 자세히를 먼저 연다.
export function nextStep(task) {
  if (task.stage === 'received') return { label: '정하기', open: 'destination', stage: 'planned', save: '정했어요' };
  if (task.stage === 'planned') return { label: '시작하기', patch: { flow_stage: 'working' }, stage: 'working', save: '시작하기' };
  if (task.stage === 'working' && !task.ready) {
    return {
      label: '다 만들었어요', patch: { flow_stage: 'working', ready: true }, stage: 'working', ready: true, save: '다 만들었어요',
    };
  }
  if (task.stage === 'working') return { label: '내보냈어요', open: 'result_url', stage: 'sent', save: '내보냈어요' };
  if (task.stage === 'sent') return { label: '반응 적고 끝내기', open: 'reaction_note', stage: 'reviewed', save: '끝내기' };
  return null;
}

function doneMessage(task, step) {
  if (step.ready) return `${task.task}: 다 만든 일로 올렸습니다. 이제 내보낼 차례입니다.`;
  return {
    planned: `${task.task}: 정했습니다.`,
    working: `${task.task}: 시작했습니다.`,
    sent: `${task.task}: 내보낸 일로 옮겼습니다.`,
    reviewed: `${task.task}: 끝냈습니다.`,
  }[step.stage];
}

function pill(label, tone = STATE_TONES[label] || 'plain') {
  return el('span', { className: `today-pill today-pill-${tone}`, text: label });
}

function field(name, label, control, hint) {
  control.name = name;
  return el('label', { className: 'today-field' },
    el('span', { text: label }), control, hint ? el('small', { text: hint }) : null);
}

function input(value, attributes = {}) {
  const control = el('input', { className: 'form-input', attributes: { type: 'text', ...attributes } });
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
  const addButton = root.querySelector('[data-today-add]');
  const blankView = () => ({ seat: null, openId: null, waitingOpen: false, adding: false, editingGoals: false });
  let user = null;
  let revision = 0;
  let saving = false;
  let data = null;
  let rows = [];
  let view = blankView();

  const say = (message) => setText(status, message);
  const allTasks = () => [...data.top, ...data.waiting];
  const areaPairs = () => [['', '아직 모름'], ...data.areas.map((area) => [area, area])];
  const seatPairs = () => data.seats.map((seat) => [seat, seat]);

  async function call(path, request) {
    const failed = request ? TEXT.saveFailed : TEXT.readFailed;
    let response;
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
    if (!quiet) say(TEXT.loading);
    try {
      const query = view.seat ? `?seat=${encodeURIComponent(view.seat)}` : '';
      const [today, flow] = await Promise.all([call(`/team/today${query}`), call('/team/flow')]);
      if (version !== revision) return;
      data = today;
      rows = flow.rows;
      render();
      if (!quiet) say('');
    } catch (error) {
      if (version !== revision) return;
      data = null;
      replaceChildren(body, el('div', { className: 'today-failed' },
        el('p', { text: error.message }), button('다시 시도', 'btn-primary', () => void load())));
      say('');
    } finally {
      if (version === revision) root.setAttribute('aria-busy', 'false');
    }
  }

  // 저장이 끝난 뒤에만 화면을 다시 그린다. 실패하면 적던 내용이 그 자리에 남는다.
  async function save(work, { done, settle, onError }) {
    if (saving) return false;
    saving = true;
    root.classList.add('is-saving');
    say('저장하는 중입니다.');
    try {
      await work();
      settle?.();
      globalThis.dispatchEvent?.(new CustomEvent('oneboard:team-changed'));
      await load({ quiet: true });
      say(done);
      return true;
    } catch (error) {
      say(error.message);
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

  function openDetail(id, focusField) {
    view.openId = id;
    if (data.waiting.some((task) => task.id === id)) view.waitingOpen = true;
    render();
    const form = body.querySelector('[data-detail]');
    (form?.elements[focusField] || form?.querySelector('input, select'))?.focus();
    return form;
  }

  function advance(task) {
    const step = nextStep(task);
    if (step.open) {
      openDetail(task.id, step.open);
      return;
    }
    void save(() => patchTask(task.id, step.patch), {
      done: doneMessage(task, step),
      onError: (error) => { if (error.field) showFormError(openDetail(task.id, error.field), error); },
    });
  }

  async function reorder(task, target) {
    const before = allTasks().map(({ id }) => id);
    const ids = moveTask(before, task.id, target);
    if (ids === before) return;
    const titleOf = (id) => allTasks().find((item) => item.id === id).task;
    const lowered = before.slice(0, 3).find((id) => !ids.slice(0, 3).includes(id));
    const raised = ids.slice(0, 3).find((id) => !before.slice(0, 3).includes(id));
    const done = lowered
      ? `올린 일: ${titleOf(raised)} · 대기함으로 내린 일: ${titleOf(lowered)}`
      : `순서를 바꿨습니다: ${task.task}`;
    const saved = await save(() => send('/team/today/order', 'PUT', {
      date: data.date, ids, ...(view.seat ? { seat: view.seat } : {}),
    }), { done });
    if (!saved || !data) return;
    // 대기함으로 내려간 일이면 대기함을 열어, 누른 자리를 잃지 않게 한다.
    if (data.waiting.some(({ id }) => id === task.id) && !view.waitingOpen) {
      view.waitingOpen = true;
      render();
    }
    focusTask(task.id);
  }

  function showSeat(seat) {
    view = { ...blankView(), seat: seat === data.my_seat ? null : seat };
    return load();
  }

  // 관리자는 기다리는 일을 정확히 골라 이을 수 있다. 이어 두면 그 일이 앞으로 올라온다.
  function waitingLink(task, waitingFor) {
    const control = select([['', '고르지 않음']], '');
    let turn = 0;
    async function fill() {
      const mine = ++turn;
      control.disabled = true;
      const seat = waitingFor.value.trim();
      const pairs = [['', '고르지 않음']];
      if (data?.seats.includes(seat)) {
        try {
          const other = await call(`/team/today?seat=${encodeURIComponent(seat)}`);
          pairs.push(...[...other.top, ...other.waiting]
            .filter(({ id }) => id !== task.id).map(({ id, task: title }) => [id, title]));
        } catch { /* 고르지 못해도 나머지 내용은 저장할 수 있다 */ }
      }
      // 늦게 온 앞 사람의 목록이 지금 고른 사람의 목록을 덮지 않게 한다.
      if (mine !== turn) return;
      const linked = seat === task.waiting_for ? task.waiting_task_id : null;
      if (linked && !pairs.some(([id]) => id === linked)) pairs.push([linked, '이어 둔 일']);
      control.replaceChildren(...options(pairs));
      control.value = linked || '';
      control.disabled = false;
    }
    waitingFor.addEventListener('change', () => void fill());
    void fill();
    return control;
  }

  function renderDetail(task) {
    const step = nextStep(task);
    const manager = data.can_manage;
    const started = ['working', 'sent'].includes(task.stage);
    const listId = `today-seats-${task.id}`;
    const waitingFor = input(task.waiting_for, { maxlength: 60, list: listId, placeholder: '없으면 비워 두세요' });
    const due = input(task.due_date, { type: 'date' });
    due.disabled = !manager && Boolean(task.due_date);
    const area = select(areaPairs(), task.impact_area);
    area.disabled = !manager && Boolean(task.impact_area);
    const memo = el('textarea', { className: 'form-textarea', attributes: { rows: 2 } });
    memo.value = task.memo;

    function submit(extra, done) {
      const patch = { ...readForm(form, DETAIL_FIELDS), memo: memo.value.trim(), ...extra };
      const owner = form.elements.assignee?.value;
      if (owner && owner !== task.assignee) patch.assignee = owner;
      void save(() => patchTask(task.id, patch), {
        done: patch.assignee ? `${task.task}: ${patch.assignee}에게 넘겼습니다.` : done,
        settle: () => { view.openId = null; },
        onError: (error) => showFormError(form, error),
      });
    }

    const evidence = started ? el('fieldset', {}, el('legend', { text: '내보낸 증거와 반응' }),
      field('result_url', '결과 주소', input(task.result_url, { inputmode: 'url', maxlength: 1000, placeholder: 'https://' })),
      field('dispatch_record', '보낸 기록', input(task.dispatch_record, { maxlength: 500 }), '주소가 없으면 언제 누구에게 보냈는지 적습니다'),
      field('reaction_note', '반응 한 줄', input(task.reaction_note, { maxlength: 500 }), '예: 조회 320, 문의 2건')) : null;

    const form = el('form', {
      className: 'today-detail',
      attributes: { 'data-detail': task.id, 'aria-label': `${task.task} 자세히`, novalidate: '' },
      on: {
        submit: (event) => { event.preventDefault(); submit({}, `${task.task}: 저장했습니다.`); },
        keydown: (event) => { if (event.key === 'Escape') closeDetail(); },
      },
    },
    el('ol', { className: 'today-steps', attributes: { 'aria-label': '지금 어디까지 왔나' } }, STEPS.map(([key, label]) => (
      el('li', key === task.stage
        ? { className: 'is-now', text: label, attributes: { 'aria-current': 'step' } }
        : { text: label })
    ))),
    // 내보낼 차례이거나 나간 일이면 증거를 적는 칸이 먼저 온다.
    started && (task.ready || task.stage === 'sent') ? evidence : null,
    el('fieldset', {}, el('legend', { text: '정할 것' }),
      manager ? field('assignee', '담당', select(seatPairs(), task.assignee)) : null,
      field('destination', '나갈 곳', input(task.destination, { maxlength: 120, placeholder: '예: 스마트스토어, 거래처 메일' })),
      field('due_date', '기한', due, due.disabled ? '정해진 기한은 관리자가 바꿉니다' : null),
      field('impact_area', '닿는 칸', area)),
    el('fieldset', {}, el('legend', { text: '멈춰 있다면' }),
      field('waiting_for', '기다리는 상대', waitingFor),
      manager ? field('waiting_task_id', '그 사람의 어떤 일', waitingLink(task, waitingFor)) : null,
      field('blocked_reason', '막힌 이유', input(task.blocked_reason, { maxlength: 300 }))),
    started && !task.ready && task.stage !== 'sent' ? evidence : null,
    el('fieldset', {}, el('legend', { text: '기록' }),
      manager ? field('original_ref', '원래 번호', input(task.original_ref, { maxlength: 80 })) : null,
      field('memo', '메모', memo)),
    el('datalist', { attributes: { id: listId } }, options(rows.map(({ seat }) => [seat, '']))),
    errorLine(),
    el('div', { className: 'today-detail-actions' },
      step ? button(step.save, 'btn-primary', () => submit(
        { flow_stage: step.stage, ...(step.ready ? { ready: true } : {}) }, doneMessage(task, step),
      )) : null,
      el('button', { className: 'btn-secondary', text: '이대로 저장', attributes: { type: 'submit' } }),
      task.stage === 'sent' ? button('아직 안 나갔어요', 'today-text-button', () => submit(
        { flow_stage: 'working' }, `${task.task}: 하는 중으로 되돌렸습니다.`,
      )) : null,
      button('닫기', 'today-text-button', closeDetail)));
    return form;
  }

  function renderTask(task, index, inWaiting) {
    const step = nextStep(task);
    const open = view.openId === task.id;
    const total = allTasks().length;
    const facts = [
      dueLabel(task.due_date, data.date),
      `나갈 곳 ${task.destination || '미정'}`,
      task.waiting_for ? `${task.waiting_for} 답을 기다림` : null,
      task.blocked_reason ? `막힌 이유: ${task.blocked_reason}` : null,
      task.blocks_others ? '다른 사람이 이 일을 기다림' : null,
    ].filter(Boolean);
    const move = (label, target, off) => button(label, 'today-text-button', () => void reorder(task, target), {
      'aria-label': `${task.task} ${label}`, ...(off ? { disabled: '' } : {}),
    });
    return el('li', { className: `today-task${open ? ' is-open' : ''}`, attributes: { 'data-task': task.id } },
      el('div', { className: 'today-task-head' },
        el('h4', { text: task.task }),
        task.impact_area ? pill(task.impact_area, 'area') : null,
        pill(task.state)),
      el('p', { className: 'today-facts', text: facts.join(' · ') }),
      open ? renderDetail(task) : el('div', { className: 'today-task-actions' },
        step && !inWaiting ? button(step.label, 'btn-primary', () => advance(task)) : null,
        inWaiting ? button('오늘 할 일로 올리기', 'btn-secondary', () => void reorder(task, 2)) : null,
        button('자세히', 'btn-secondary', () => openDetail(task.id), { 'aria-label': `${task.task} 자세히` }),
        inWaiting ? null : move('위로', index - 1, index === 0),
        inWaiting ? null : move('아래로', index + 1, index === total - 1)));
  }

  function renderGoals() {
    if (view.editingGoals) return renderGoalForm();
    return el('section', { className: 'today-week', attributes: { 'aria-labelledby': 'todayWeekHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: '이번 주 꼭 이룰 세 가지', attributes: { id: 'todayWeekHeading' } }),
        data.weak_area ? el('p', { text: `이번 주 가장 약한 칸: ${data.weak_area}` }) : null,
        data.can_manage ? button('고치기', 'today-text-button', () => {
          view.editingGoals = true;
          render();
          body.querySelector('[data-goal-form] input')?.focus();
        }, { 'aria-label': '이번 주 목표 고치기' }) : null),
      data.goals.length
        ? el('ol', { className: 'today-goals' }, data.goals.map((goal) => el('li', { className: goal.done ? 'is-done' : '' },
          el('strong', { text: goal.text }),
          goal.area ? pill(goal.area, 'area') : null,
          goal.done ? pill('이룸', 'sent') : null)))
        : el('p', { className: 'today-empty', text: '이번 주 목표가 아직 없습니다' }));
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
        ? el('ul', { className: 'today-tasks' }, waiting.map((task, index) => renderTask(task, index + top.length, true)))
        : el('p', { className: 'today-empty', text: '대기함이 비었습니다' }));
    waitingBox.open = view.waitingOpen;
    waitingBox.addEventListener('toggle', () => { view.waitingOpen = waitingBox.open; });
    return el('section', { className: 'today-mine', attributes: { 'aria-labelledby': 'todayMineHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: viewing ? `${view.seat}의 오늘 세 가지` : '내 오늘 세 가지', attributes: { id: 'todayMineHeading' } }),
        viewing ? button('내 목록으로', 'today-text-button', () => void showSeat(null)) : null),
      onMe.length ? el('div', { className: 'today-on-me' },
        el('strong', { text: `${viewing ? `${view.seat}의` : '내'} 답을 기다리는 일 ${onMe.length}건` }),
        el('ul', {}, onMe.map(({ seat, title }) => el('li', { text: `${seat} · ${title}` })))) : null,
      top.length
        ? el('ol', { className: 'today-tasks' }, top.map((task, index) => renderTask(task, index, false)))
        : el('p', { className: 'today-empty', text: '오늘 맡은 일이 없습니다' }),
      waitingBox);
  }

  function renderFlow() {
    const cell = (label, child) => el('td', { attributes: { 'data-label': label } }, child);
    const opened = view.seat || data.my_seat;
    return el('section', { className: 'today-flow', attributes: { 'aria-labelledby': 'todayFlowHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: '흐름판', attributes: { id: 'todayFlowHeading' } }),
        el('p', { text: data.can_manage ? '이름을 누르면 그 사람의 목록이 열립니다' : '지금 누가 무엇을 하는지 보는 표' })),
      el('table', {},
        el('thead', {}, el('tr', {}, ['누가', '지금 하는 일', '상태', '기다리는 상대', '나갈 곳'].map((label) => (
          el('th', { text: label, attributes: { scope: 'col' } })
        )))),
        el('tbody', {}, rows.map(({ seat, current }) => el('tr', { className: seat === opened ? 'is-opened' : '' },
          el('th', { attributes: { scope: 'row' } }, data.can_manage
            ? button(seat, 'today-seat', () => void showSeat(seat), {
              'aria-label': `${seat} 목록 열기`, 'aria-pressed': String(seat === opened),
            })
            : seat),
          current ? [
            cell('지금 하는 일', current.title),
            cell('상태', pill(current.state)),
            cell('기다리는 상대', current.waiting_for || '없음'),
            cell('나갈 곳', current.destination || '미정'),
          ] : el('td', { className: 'today-none', text: '지금 맡은 일이 없습니다', attributes: { colspan: 4 } }))))));
  }

  // 서로 무슨 일을 맡고 있는지 보는 자리. 읽기만 하고, 고치는 일은 그 사람 목록에서 한다.
  function renderTeam() {
    const people = rows.filter(({ kind, tasks }) => kind === 'person' && tasks);
    if (!people.length) return null;
    const line = (task) => el('li', {},
      el('div', { className: 'today-task-head' }, el('span', { text: task.title }), pill(task.state)),
      el('p', { className: 'today-facts', text: [
        dueLabel(task.due_date, data.date),
        `나갈 곳 ${task.destination || '미정'}`,
        task.waiting_for ? `${task.waiting_for} 답을 기다림` : null,
      ].filter(Boolean).join(' · ') }));
    return el('section', { className: 'today-team', attributes: { 'aria-labelledby': 'todayTeamHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: '팀 전체가 오늘 맡은 일', attributes: { id: 'todayTeamHeading' } })),
      el('div', { className: 'today-team-grid' }, people.map(({ seat, tasks }) => el('div', { attributes: { 'data-team-seat': seat } },
        el('h4', { text: `${seat} ${tasks.length}건` }),
        tasks.length
          ? el('ul', {}, tasks.slice(0, 5).map(line))
          : el('p', { className: 'today-empty', text: '지금 맡은 일이 없습니다' }),
        tasks.length > 5 ? el('details', {},
          el('summary', { text: `나머지 ${tasks.length - 5}건 보기` }), el('ul', {}, tasks.slice(5).map(line))) : null))));
  }

  function renderUnsent() {
    return el('section', { className: 'today-unsent', attributes: { 'aria-labelledby': 'todayUnsentHeading' } },
      el('div', { className: 'today-section-head' },
        el('h3', { text: `만들었는데 아직 안 나간 일 ${data.unsent.length}건`, attributes: { id: 'todayUnsentHeading' } })),
      data.unsent.length
        ? el('ul', {}, data.unsent.map((task) => {
          const days = dayNumber(data.date) - dayNumber(seoulDay(task.ready_at));
          const here = allTasks().some(({ id }) => id === task.id);
          // 내 오늘 목록에 없는 일(남의 일, 앞날의 일)은 이 자리에서 바로 연다.
          return el('li', here ? {} : { attributes: { 'data-task': task.id } },
            el('strong', { text: task.task }),
            el('span', { text: `${task.assignee} · ${days > 0 ? `만든 지 ${days}일` : '오늘 만듦'} · 나갈 곳 ${task.destination || '미정'}` }),
            !here && view.openId === task.id ? renderDetail(task) : button('내보냈어요', 'btn-secondary',
              () => openDetail(task.id, 'result_url'), { 'aria-label': `${task.task} 내보냈어요` }));
        }))
        : el('p', { className: 'today-empty', text: '만들고 아직 안 내보낸 일이 없습니다' }));
  }

  function renderAddForm() {
    const manager = data.can_manage;
    const close = () => { view.adding = false; render(); addButton.focus(); };
    const form = el('form', {
      className: 'today-add',
      attributes: { 'data-add-form': '', 'aria-label': manager ? '일 맡기기' : '내 일 적기' },
      on: {
        submit: (event) => {
          event.preventDefault();
          const values = readForm(form, ['assignee', 'task', 'destination', 'due_date', 'impact_area']);
          if (!values.task) {
            showFormError(form, { message: '할 일을 적어 주세요.', field: 'task' });
            return;
          }
          void save(() => send('/team/tasks', 'POST', { date: data.date, ...values }), {
            done: manager ? `${values.assignee}에게 맡겼습니다: ${values.task}` : `적었습니다: ${values.task}`,
            settle: () => { view.adding = false; },
            onError: (error) => showFormError(form, error),
          });
        },
        keydown: (event) => { if (event.key === 'Escape') close(); },
      },
    },
    field('task', '할 일', input('', { maxlength: 300 })),
    manager ? field('assignee', '담당', select(seatPairs(), view.seat || data.my_seat || data.seats[0])) : null,
    field('destination', '나갈 곳', input('', { maxlength: 120, placeholder: '예: 스마트스토어, 거래처 메일' })),
    field('due_date', '기한', input(data.date, { type: 'date' })),
    field('impact_area', '닿는 칸', select(areaPairs(), '')),
    el('div', { className: 'today-detail-actions' },
      el('button', { className: 'btn-primary', text: manager ? '맡기기' : '적기', attributes: { type: 'submit' } }),
      button('닫기', 'today-text-button', close)),
    errorLine());
    return form;
  }

  function render() {
    if (!data) return;
    setText(dateLabel, dayLabel(data.date));
    setText(addButton, data.can_manage ? '일 맡기기' : '내 일 적기');
    addButton.hidden = false;
    addButton.setAttribute('aria-expanded', String(view.adding));
    replaceChildren(body,
      view.adding ? renderAddForm() : null,
      renderGoals(),
      el('div', { className: 'today-middle' }, renderMine(), renderFlow()),
      renderTeam(),
      renderUnsent());
  }

  addButton.addEventListener('click', () => {
    if (!data) return;
    view.adding = !view.adding;
    render();
    body.querySelector('[data-add-form] input')?.focus();
  });
  root.querySelector('[data-today-refresh]').addEventListener('click', () => void load());
  tab?.addEventListener('click', () => void load());

  return {
    reload: load,
    setUser(next) {
      const same = next && user && next.id === user.id && next.role === user.role;
      user = next && next.role !== 'system' ? next : null;
      if (same) return;
      revision += 1;
      data = null;
      rows = [];
      view = blankView();
      replaceChildren(body);
      addButton.hidden = true;
      setText(dateLabel, '');
      say('');
      if (user) void load();
    },
  };
}
