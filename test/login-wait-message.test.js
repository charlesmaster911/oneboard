import { expect, it, vi } from 'vitest';

it('tells the user to wait while the server wakes, then clears the message and shows the Google button', async () => {
  document.body.innerHTML = '<section id="login-screen"><div id="google-signin"></div><p id="login-status"></p></section><div id="app-shell" hidden></div>';
  globalThis.ONEBOARD_CONFIG = { googleClientId: 'test-client', apiBase: 'https://api.test/api' };
  const renderButton = vi.fn();
  globalThis.google = { accounts: { id: { initialize: vi.fn(), renderButton } } };
  let wake;
  globalThis.fetch = vi.fn(() => new Promise((resolve) => { wake = resolve; }));
  const status = document.getElementById('login-status');

  await import('../modules/main.js');
  await vi.waitFor(() => expect(wake).toBeTypeOf('function'));
  expect(status.textContent).toContain('서버를 켜는 중');
  expect(renderButton).not.toHaveBeenCalled();

  wake(new Response('{"error":{"code":"NO_SESSION"}}', { status: 401, headers: { 'Content-Type': 'application/json' } }));
  await vi.waitFor(() => expect(renderButton).toHaveBeenCalledOnce());
  expect(status.textContent).toBe('');
});
