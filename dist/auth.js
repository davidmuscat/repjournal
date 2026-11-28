const ownerEmailHash = '7c1ce52d2602e6c15a996be13944ee8da1abb753ec13e61d444aa15c97e28f42';
const signInButton = document.getElementById('sign-in');
const signOutButton = document.getElementById('sign-out');
const panel = document.getElementById('sign-in-panel');
const journal = document.getElementById('journal');
const status = document.getElementById('auth-status');
let journalStarted = false;

async function isOwner(user) {
  if (!user.emailVerified || !user.email) return false;
  const email = new TextEncoder().encode(user.email.toLowerCase());
  const digest = await crypto.subtle.digest('SHA-256', email);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('') === ownerEmailHash;
}

async function setupAuth() {
  const sdk = 'https://www.gstatic.com/firebasejs/13.4.0';
  const [{ initializeApp }, { getAuth, GoogleAuthProvider, onIdTokenChanged, signInWithPopup, signOut }, response] =
    await Promise.all([
      import(sdk + '/firebase-app.js'),
      import(sdk + '/firebase-auth.js'),
      fetch('/__/firebase/init.json')
    ]);

  if (!response.ok) throw new Error('Firebase Hosting configuration is unavailable.');
  const config = await response.json();
  if (config.projectId !== 'rep-journal') throw new Error('Unexpected Firebase project.');

  const auth = getAuth(initializeApp(config));
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  async function updateAccess(user) {
    if (!user) {
      journal.hidden = true;
      signOutButton.hidden = true;
      const dialog = document.getElementById('delete-dialog');
      if (dialog.open) dialog.close();
      if (journalStarted) {
        window.location.reload();
        return;
      }
      panel.hidden = false;
      signInButton.disabled = false;
      return;
    }

    const { signInProvider } = await user.getIdTokenResult();
    const allowed = signInProvider === 'google.com' && await isOwner(user);
    if (auth.currentUser !== user) return;

    if (!allowed) {
      journal.hidden = true;
      signOutButton.hidden = true;
      status.textContent = 'This Google account does not have access to Rep Journal.';
      await signOut(auth);
      return;
    }

    journalStarted = true;
    await import('./app.js');
    if (auth.currentUser !== user) return;
    panel.hidden = true;
    journal.hidden = false;
    signOutButton.hidden = false;
    status.textContent = '';
  }

  onIdTokenChanged(auth, user => {
    if (status.textContent === 'Checking sign-in…') status.textContent = '';
    updateAccess(user).catch(() => {
      if (auth.currentUser !== user) return;
      journal.hidden = true;
      signOutButton.hidden = true;
      panel.hidden = false;
      signInButton.disabled = false;
      status.textContent = 'Could not verify access. Try signing in again.';
    });
  });

  signInButton.addEventListener('click', async () => {
    signInButton.disabled = true;
    status.textContent = '';
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      const messages = {
        'auth/popup-blocked': 'Allow pop-ups for this site, then try again.',
        'auth/popup-closed-by-user': 'Sign-in was cancelled.',
        'auth/operation-not-allowed': 'Google sign-in is not enabled in Firebase Authentication.',
        'auth/unauthorized-domain': 'This domain is not authorized in Firebase Authentication.'
      };
      status.textContent = messages[error.code] ?? 'Could not sign in with Google. Try again.';
      signInButton.disabled = false;
    }
  });

  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    try {
      await signOut(auth);
    } catch {
      document.getElementById('status').textContent = 'Could not sign out. Try again.';
      signOutButton.disabled = false;
    }
  });
}

setupAuth().catch(() => {
  status.textContent = 'Google sign-in is unavailable. Reload the page to try again.';
});
