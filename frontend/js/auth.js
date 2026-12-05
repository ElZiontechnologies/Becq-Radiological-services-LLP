// Sign-in and first-time administrator setup.
import { api, errorText } from './api.js';
import { $ } from './ui.js';

/** Returns the signed-in user, or null. */
export async function currentUser() {
  try {
    const r = await api('/api/auth/me');
    return r.ok && r.data ? r.data.user : null;
  } catch (_) {
    return null;
  }
}

/**
 * Shows the sign-in screen, or the setup screen while no account exists yet.
 * @param {(user: object) => void} onSignedIn
 */
export async function showSignIn(onSignedIn, message = '') {
  let setupRequired = false;
  try {
    const r = await api('/api/auth/setup');
    setupRequired = r.ok && r.data.required;
  } catch (_) { /* server unreachable: sign-in shows the error */ }

  $('#app').style.display = 'none';
  $('#login').style.display = 'grid';
  $('#signIn').hidden = setupRequired;
  $('#setup').hidden = !setupRequired;
  $('#lp').value = '';
  $('#sp').value = '';
  $('#lerr').textContent = message;
  (setupRequired ? $('#sn') : $('#lu')).focus();

  $('#loginForm').onsubmit = (e) => {
    e.preventDefault();
    const username = $('#lu').value.trim();
    const password = $('#lp').value;
    if (!username || !password) { $('#lerr').textContent = 'Enter your username and password'; return; }
    submit($('#loginBtn'), 'Signing in…', $('#lerr'), '/api/auth/login', { username, password }, (r) =>
      r.status === 400 || r.status === 401 ? 'Invalid username or password' : errorText(r, 'Could not sign in. Try again.'));
  };

  $('#setupForm').onsubmit = (e) => {
    e.preventDefault();
    const name = $('#sn').value.trim();
    const username = $('#su').value.trim().toLowerCase();
    const password = $('#sp').value;
    if (!name || !username || !password) { $('#serr').textContent = 'Fill in all three fields'; return; }
    if (password.length < 12) { $('#serr').textContent = 'Password must be at least 12 characters'; return; }
    submit($('#setupBtn'), 'Creating…', $('#serr'), '/api/auth/setup', { name, username, password }, (r) => {
      if (r.status === 409) { showSignIn(onSignedIn, 'An administrator already exists. Sign in.'); return ''; }
      return errorText(r, 'Could not create the account. Try again.');
    });
  };

  async function submit(button, busyLabel, errorEl, path, body, failureText) {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyLabel;
    errorEl.textContent = '';
    try {
      const r = await api(path, { method: 'POST', body });
      if (r.ok && r.data && r.data.user) {
        $('#lp').value = '';
        $('#sp').value = '';
        $('#login').style.display = 'none';
        onSignedIn(r.data.user);
      } else {
        errorEl.textContent = failureText(r);
      }
    } catch (_) {
      errorEl.textContent = "Can't reach the server. Check your connection and try again.";
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  }
}
