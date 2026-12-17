import {
  authRequest,
  beginSessionFamily,
  clearAccessToken,
  refreshSession,
  setAccessTokenForEpoch,
} from './api.js';

const listeners = new Set();
let currentUser = null;
let googleIdentity = null;

function publish(user, reason = user ? 'signed-in' : 'signed-out') {
  currentUser = user || null;
  for (const listener of listeners) listener(currentUser, { reason });
}

function publishSanitizedAuthError(code) {
  globalThis.dispatchEvent?.(new CustomEvent('oneboard:auth-error', {
    detail: {
      code,
      message: code === 'AUTH_SERVICE_UNAVAILABLE'
        ? '서버에 연결하지 못했습니다. 잠시 후 페이지를 새로고침해 주세요.'
        : '로그인을 완료하지 못했습니다. 승인된 계정인지 확인한 뒤 다시 시도해 주세요.',
    },
  }));
}

async function readAuthResponse({ response, payload }, epoch) {
  if (!response.ok || !payload?.data?.accessToken || !payload?.data?.user) {
    const error = new Error(payload?.error?.message || `Authentication failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  setAccessTokenForEpoch(payload.data.accessToken, epoch);
  return payload.data.user;
}

async function acceptGoogleCredential(credential) {
  const epoch = beginSessionFamily();
  const response = await authRequest('/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  const user = await readAuthResponse(response, epoch);
  publish(user);
  return user;
}

// 대표가 만들어 준 한 번짜리 번호로 들어온다. 번호에 적힌 기기로 등록까지 한다.
// 번호는 서버가 받는 순간 쓴 것이 되므로, 자던 서버가 깨어나는 시간(약 1분)까지 기다린다.
export async function signInWithCode(code) {
  const epoch = beginSessionFamily();
  const result = await authRequest('/auth/code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
    timeoutMs: 90000,
  });
  const user = await readAuthResponse(result, epoch);
  try {
    localStorage.setItem('oneboard.device.v1.' + user.id, result.payload.data.device);
  } catch { /* 저장이 막혀 있으면 기기만 직접 고르면 된다 */ }
  publish(user);
  return user;
}

function mountGoogleButton({ googleClientId, google }) {
  const mount = document.getElementById('google-signin');
  const provider = google?.accounts?.id;
  if (!googleClientId || !mount) return;
  if (!provider) {
    document.getElementById('google-identity-script')?.addEventListener('load', () => {
      mountGoogleButton({ googleClientId, google: globalThis.google });
    }, { once: true });
    return;
  }

  googleIdentity = provider;
  provider.initialize({
    client_id: googleClientId,
    callback: ({ credential } = {}) => {
      if (!credential) return;
      acceptGoogleCredential(credential).catch((error) => {
        publishSanitizedAuthError(!error.status || error.status >= 500
          ? 'AUTH_SERVICE_UNAVAILABLE' : 'GOOGLE_LOGIN_FAILED');
        publish(null, 'login-failed');
      });
    },
  });
  provider.renderButton(mount, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'rectangular',
  });
}

export async function initAuth({
  googleClientId,
  google = globalThis.google,
  restore = true,
} = {}) {
  currentUser = null;
  beginSessionFamily();

  // 로그인 번호 링크로 열었으면 이 브라우저에 남은 다른 사람의 로그인을 되살리지 않는다.
  if (!restore) publish(null, 'initial-unauthenticated');
  else try {
    const session = await refreshSession();
    publish(session.user, 'signed-in');
  } catch (error) {
    publish(null, 'initial-unauthenticated');
    if (!error.status || error.status >= 500) publishSanitizedAuthError('AUTH_SERVICE_UNAVAILABLE');
  }
  mountGoogleButton({ googleClientId, google: google || globalThis.google });
  return currentUser;
}

export function getCurrentUser() {
  return currentUser;
}

export async function signOut() {
  beginSessionFamily();
  let response;
  try {
    ({ response } = await authRequest('/auth/logout', { method: 'POST' }));
  } catch {
    const error = new Error('로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    error.code = 'LOGOUT_UNRESOLVED';
    throw error;
  }
  if (!response.ok) {
    const error = new Error('로그아웃을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    error.code = 'LOGOUT_UNRESOLVED';
    throw error;
  }
  clearAccessToken({ notify: false });
  googleIdentity?.disableAutoSelect?.();
  publish(null, 'signed-out');
}

export function onAuthChanged(listener) {
  if (typeof listener !== 'function') throw new TypeError('listener must be a function');
  listeners.add(listener);
  return () => listeners.delete(listener);
}

globalThis.addEventListener?.('oneboard:session-cleared', () => {
  if (currentUser) publish(null, 'session-expired');
});
