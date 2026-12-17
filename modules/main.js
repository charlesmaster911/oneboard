import { getCurrentUser, initAuth, onAuthChanged, signInWithCode, signOut } from './auth.js';
import { apiFetch } from './api.js';
import { applyUiPolicy, createElement, formatWon, setText } from './dom.js';
import * as collaboration from './collaboration.js';
import * as workspace from './workspace.js';
import { installDailySales } from './daily-sales.js';
import { installSalesStrategy } from './sales-strategy.js';
import { installDevices } from './devices.js';
import { installToday } from './today.js';
import { installNotices, installSummary } from './summary.js';
import { installJandiArchive } from './jandi-archive.js';

globalThis.ONEBOARD_COLLABORATION = Object.freeze({ ...collaboration });
globalThis.ONEBOARD_WORKSPACE = Object.freeze({ ...workspace });

export function createAuthenticatedSessionGate() {
  let resolveReady;
  let settled = false;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });

  return {
    ready,
    publish(user) {
      if (!settled && user) {
        settled = true;
        resolveReady(user);
      }
    },
  };
}

export function renderAuthShell(user) {
  const loginScreen = document.getElementById('login-screen');
  const appShell = document.getElementById('app-shell');
  const authenticated = Boolean(user && user.role !== 'system');

  if (loginScreen) loginScreen.hidden = authenticated;
  if (appShell) appShell.hidden = !authenticated;
  setText(document.getElementById('current-user'), user?.displayName || user?.email || '');
  setText(document.getElementById('current-role'), user?.role || '');
  applyUiPolicy(authenticated ? user : null);
  globalThis.ONEBOARD_CURRENT_USER = authenticated ? Object.freeze({ ...user }) : null;
}

export function announceAuthTransition(user, reason) {
  const announcer = document.getElementById('auth-announcer');
  const messages = {
    'signed-in': '로그인되었습니다.',
    'signed-out': '로그아웃되었습니다.',
    'session-expired': '세션이 만료되었습니다. 다시 로그인해 주세요.',
  };
  if (!messages[reason]) return;
  setText(announcer, messages[reason]);
  const target = user ? document.getElementById('app-shell') : document.getElementById('login-title');
  target?.focus?.();
}

export const changedPerson = (before, user) => Boolean(before && user && user.id !== before);

const linkedCode = () => /^#login=(\d{10})$/.exec(globalThis.location?.hash || '')?.[1] || '';

// 로그인 번호 칸. 처음 로그인 확인이 끝난 뒤에 열어, 늦게 온 옛 로그인이 새 로그인을 덮지 않게 한다.
export function installCodeLogin() {
  const form = document.getElementById('login-code-form');
  if (!form) return { open() {} };
  const input = form.querySelector('input');
  const button = form.querySelector('button');
  const status = document.getElementById('login-status');
  const lock = (value) => { input.disabled = value; button.disabled = value; };
  input.value = linkedCode();
  lock(true);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = input.value.replace(/\D/g, '');
    if (code.length !== 10) {
      setText(status, '로그인 번호는 숫자 10자리입니다.');
      return;
    }
    lock(true);
    setText(status, '들어가는 중입니다. 잠시만 기다려 주세요.');
    try {
      await signInWithCode(code);
      input.value = '';
      setText(status, '');
      if (linkedCode()) history.replaceState(null, '', location.pathname);
    } catch (error) {
      setText(status, error?.status === 401
        ? '번호가 맞지 않거나, 이미 썼거나, 시간이 지났습니다. 대표님께 새 번호를 받아 주세요.'
        : error?.status === 429
          ? '번호를 너무 여러 번 넣었습니다. 10분 뒤에 다시 해 주세요.'
          : '서버에 연결하지 못했습니다. 잠시 후 다시 눌러 주세요.');
    } finally {
      lock(false);
    }
  });
  // 원보드가 이미 열린 탭에 링크를 붙여 넣으면 주소만 바뀌고 화면은 그대로라 다시 연다.
  globalThis.addEventListener?.('hashchange', () => { if (linkedCode()) location.reload(); });
  return { open() { lock(false); } };
}

export function renderPlatformDetail(target, rows = []) {
  const table = createElement('table');
  const tbody = createElement('tbody');
  for (const row of rows) {
    const tr = createElement('tr');
    const raw = String(row.platform_raw || row.platform || '');
    const label = raw.startsWith('etc:') ? raw.slice(4) : raw;
    tr.append(
      createElement('td', { text: label }),
      createElement('td', { text: formatWon(row.total_sales) }),
      createElement('td', { text: formatWon(row.ad_spend) }),
    );
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  target?.replaceChildren(table);
  return table;
}

export function bootOneBoard() {
  const dailySales = installDailySales({ fetcher: apiFetch });
  const salesStrategy = installSalesStrategy({ fetcher: apiFetch });
  const devices = installDevices(apiFetch);
  const summary = installSummary(apiFetch);
  const notices = installNotices(apiFetch);
  const today = installToday({ fetcher: apiFetch });
  const jandiArchive = installJandiArchive({ fetcher: apiFetch });
  const gate = createAuthenticatedSessionGate();
  const codeLogin = installCodeLogin();
  globalThis.ONEBOARD_SESSION_READY = gate.ready;
  globalThis.ONEBOARD_API = Object.freeze({ fetch: apiFetch });
  globalThis.dispatchEvent?.(new Event('oneboard:session-ready'));

  renderAuthShell(null);
  let person = '';
  onAuthChanged((user, { reason } = {}) => {
    // 같은 화면에서 다른 사람으로 로그인하면 앞사람이 쓰던 창이 남지 않게 처음부터 다시 연다.
    if (changedPerson(person, user)) {
      if (linkedCode()) history.replaceState(null, '', location.pathname);
      location.reload();
      return;
    }
    person = user?.id || person;
    if (reason === 'signed-in' || reason === 'initial-unauthenticated') {
      if (googleClientId) setText(document.getElementById('login-status'), linkedCode() && !user ? '번호가 채워져 있습니다. 「들어가기」를 눌러 주세요.' : '');
    }
    renderAuthShell(user);
    dailySales.setUser(user);
    salesStrategy.setUser(user);
    today.setUser(user);
    devices.setUser(user);
    summary.setUser(user);
    notices.setUser(user);
    jandiArchive.setUser(user);
    gate.publish(user);
    announceAuthTransition(user, reason);
    globalThis.dispatchEvent?.(new CustomEvent('oneboard:auth-changed', { detail: { user } }));
  });

  document.getElementById('logout-button')?.addEventListener('click', async () => {
    const button = document.getElementById('logout-button');
    const status = document.getElementById('auth-action-status');
    if (button) button.disabled = true;
    try {
      await signOut();
      setText(status, '');
    } catch {
      setText(status, '로그아웃을 완료하지 못했습니다. 현재 세션은 유지됩니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      if (button) button.disabled = false;
    }
  });

  const googleClientId = globalThis.ONEBOARD_CONFIG?.googleClientId
    || globalThis.GOOGLE_CLIENT_ID
    || document.documentElement.dataset.googleClientId
    || '';
  if (!googleClientId) {
    setText(document.getElementById('login-status'), 'Google 로그인 설정이 필요합니다. 관리자에게 문의하세요.');
  } else {
    setText(document.getElementById('login-status'), '서버를 켜는 중입니다. 1분쯤 걸릴 수 있으니 이 화면에서 기다려 주세요.');
  }

  globalThis.addEventListener?.('oneboard:auth-error', ({ detail } = {}) => {
    setText(document.getElementById('login-status'), detail?.message || '로그인을 완료하지 못했습니다.');
  });

  // 로그인 결과는 위의 onAuthChanged가 받는다. 여기서 또 부르면 화면마다 자료를 두 번 읽는다.
  initAuth({ googleClientId, restore: !linkedCode() }).then(codeLogin.open, () => {
    codeLogin.open();
    renderAuthShell(null);
    setText(document.getElementById('login-status'), '로그인 상태를 확인하지 못했습니다. 다시 시도해 주세요.');
  });

  return { ready: gate.ready, getCurrentUser };
}

if (typeof document !== 'undefined' && document.getElementById('login-screen')) {
  bootOneBoard();
}
