/* Delete your Lock-In account — the same sequence the apps use
   (desktop apps/web/src/components/DeleteAccountButton.tsx, Android
   cloud/Cloud.kt deleteAccount):
     1. sign in with the password (a fresh sign-in, which Firebase needs
        before it deletes an account);
     2. find every usernames/{key} this account owns, by value;
     3. one atomic write: users/{uid} and each of those keys set to null,
        plus this account's friend links the rules let its own token
        remove (see friendLinks below);
     4. only if 3 worked, delete the sign-in itself.
   Firebase over REST with the user's own ID token, so the database rules
   decide exactly as they do for the apps. No admin key, no server code.
   The password lives only in the sign-in request; the token only in
   memory, for this page; nothing is logged. */
(function () {
    'use strict';

    /* The project's public web API key: it names the Firebase project (the
       desktop app ships the same one). Access is decided by the database
       rules and the user's own sign-in, not by this key. */
    var API_KEY = 'AIzaSyAmN21K_oWOUX2XZKkYJEFsDs1pmb7o17k';
    var AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:';
    var DB = 'https://synchrofocus-ac0f2-default-rtdb.asia-southeast1.firebasedatabase.app';
    var SUPPORT = 'support@lockinme.com';
    /* Firebase deletes an account only on a recent sign-in (about 5 min).
       Past this, sign in again rather than delete the data and then fail. */
    var FRESH_MS = 4 * 60 * 1000;

    var $ = function (id) { return document.getElementById(id); };
    var steps = { signIn: $('stepSignIn'), confirm: $('stepConfirm'), done: $('stepDone') };
    var form = $('signInForm'), email = $('email'), password = $('password');
    var signInBtn = $('signInBtn'), forgotBtn = $('forgotBtn');
    var signInMsg = $('signInMsg'), confirmMsg = $('confirmMsg');
    var confirmBtn = $('confirmBtn'), cancelBtn = $('cancelBtn');

    /* What the confirm step needs; dropped on Cancel and after the delete. */
    var session = null; // { idToken, uid, owned: [keys], friends: [uids], incoming: [uids], at, name }

    function show(name, focusId) {
        Object.keys(steps).forEach(function (k) { steps[k].hidden = k !== name; });
        var h = $(focusId);
        if (h) h.focus();
    }

    function say(el, text, kind, html) {
        el.className = 'msg' + (kind ? ' ' + kind : '');
        if (html) el.innerHTML = text; else el.textContent = text;
    }

    function busy(on, buttons) {
        buttons.forEach(function (b) { b.disabled = on; });
    }

    var mail = '<a href="mailto:' + SUPPORT + '">' + SUPPORT + '</a>';

    /* fetch with a time limit. Rejects with {offline:true} when the request
       never got an answer (no network, blocked, or timed out). */
    function call(url, opts) {
        var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
        if (ctrl) opts.signal = ctrl.signal;
        return fetch(url, opts).then(function (res) {
            if (timer) clearTimeout(timer);
            return res.text().then(function (t) {
                var body = null;
                try { body = t ? JSON.parse(t) : null; } catch (e) { body = null; }
                return { ok: res.ok, status: res.status, body: body };
            });
        }, function () {
            if (timer) clearTimeout(timer);
            throw { offline: true };
        });
    }

    function authPost(method, payload) {
        return call(AUTH + method + '?key=' + API_KEY, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    }

    /* Firebase Auth's error code, e.g. "INVALID_LOGIN_CREDENTIALS" or
       "TOO_MANY_ATTEMPTS_TRY_LATER : ..." (it may carry a note after a colon). */
    function authCode(r) {
        var m = r && r.body && r.body.error && r.body.error.message;
        return m ? String(m).split(' ')[0] : 'UNKNOWN';
    }

    function authProblem(code) {
        switch (code) {
            case 'INVALID_LOGIN_CREDENTIALS':
            case 'INVALID_PASSWORD':
            case 'EMAIL_NOT_FOUND':
                return 'That email and password don’t match a Lock-In account.';
            case 'INVALID_EMAIL':
                return 'That email address doesn’t look right.';
            case 'MISSING_PASSWORD':
                return 'Type your password.';
            case 'TOO_MANY_ATTEMPTS_TRY_LATER':
                return 'Too many attempts. Wait a few minutes and try again, or reset your password.';
            case 'USER_DISABLED':
                return 'This account has been disabled. Email ' + SUPPORT + ' from its email address and we’ll delete it.';
            default:
                return 'Couldn’t sign in (' + code + '). Try again in a moment.';
        }
    }

    var OFFLINE = 'Can’t reach Lock-In’s servers. Check your connection and try again. Nothing was deleted.';

    function dbUrl(path, token, query) {
        return DB + path + '.json?auth=' + encodeURIComponent(token) + (query || '');
    }

    /* ── 1. Sign in, then gather what the confirm step shows. ───────── */
    form.addEventListener('submit', function (e) {
        e.preventDefault();
        var mailAddr = email.value.trim();
        var pw = password.value;
        password.value = '';          // the field never holds it past this point
        if (!mailAddr || !pw) {
            say(signInMsg, 'Type the email and password of your Lock-In account.', 'bad');
            (mailAddr ? password : email).focus();
            return;
        }
        busy(true, [signInBtn, forgotBtn]);
        say(signInMsg, 'Signing in…');
        var payload = { email: mailAddr, password: pw, returnSecureToken: true };
        pw = null;
        authPost('signInWithPassword', payload).then(function (r) {
            payload = null;
            if (!r.ok) throw { message: authProblem(authCode(r)) };
            var s = { idToken: r.body.idToken, uid: r.body.localId, owned: [], friends: [], incoming: [], at: Date.now(), name: '' };
            // Every handle this account owns, from the index (the rules allow exactly this query).
            var q = '&orderBy=' + encodeURIComponent('"$value"') + '&equalTo=' + encodeURIComponent('"' + s.uid + '"');
            return Promise.all([
                call(dbUrl('/usernames', s.idToken, q), { method: 'GET' }),
                call(dbUrl('/users/' + s.uid + '/public/userName', s.idToken), { method: 'GET' }),
                // Friend links: your own list, and requests sent to you (the only friend data your token can read).
                call(dbUrl('/users/' + s.uid + '/friends', s.idToken, '&shallow=true'), { method: 'GET' }),
                call(dbUrl('/friendRequests/' + s.uid, s.idToken, '&shallow=true'), { method: 'GET' })
            ]).then(function (res) {
                if (!res[0].ok) throw { message: 'Signed in, but couldn’t read your account (' + res[0].status + '). Nothing was deleted. Try again in a moment.' };
                s.owned = res[0].body ? Object.keys(res[0].body) : [];
                var shown = res[1].ok && typeof res[1].body === 'string' ? res[1].body : '';
                s.name = shown || s.owned[0] || mailAddr;
                s.friends = keysOf(res[2]);
                s.incoming = keysOf(res[3]);
                return s;
            });
        }).then(function (s) {
            session = s;
            $('confirmName').textContent = s.name;
            say(signInMsg, '');
            say(confirmMsg, '');
            show('confirm', 'confirmTitle');
        }).catch(function (err) {
            payload = null;
            session = null;
            say(signInMsg, err && err.offline ? OFFLINE : (err && err.message) || 'Something went wrong. Nothing was deleted.', 'bad');
        }).then(function () {
            busy(false, [signInBtn, forgotBtn]);
        });
    });

    /* ── Forgot password: Firebase's reset email. ───────────────────── */
    forgotBtn.addEventListener('click', function () {
        var mailAddr = email.value.trim();
        if (!mailAddr) {
            say(signInMsg, 'Type your email above first, then choose “Forgot your password?”', 'bad');
            email.focus();
            return;
        }
        busy(true, [signInBtn, forgotBtn]);
        authPost('sendOobCode', { requestType: 'PASSWORD_RESET', email: mailAddr }).then(function (r) {
            if (r.ok || authCode(r) === 'EMAIL_NOT_FOUND') {
                // Same answer either way, so this page doesn't reveal which emails have accounts.
                say(signInMsg, 'If there’s a Lock-In account for ' + mailAddr + ', we’ve sent it a password reset link. Reset your password, then come back here and sign in.', 'ok');
            } else if (authCode(r) === 'TOO_MANY_ATTEMPTS_TRY_LATER' || authCode(r) === 'RESET_PASSWORD_EXCEED_LIMIT') {
                say(signInMsg, 'Too many reset emails. Wait a while and try again.', 'bad');
            } else {
                say(signInMsg, authProblem(authCode(r)), 'bad');
            }
        }, function () {
            say(signInMsg, 'Can’t reach Lock-In’s servers. Check your connection and try again.', 'bad');
        }).then(function () {
            busy(false, [signInBtn, forgotBtn]);
        });
    });

    /* ── Cancel: forget the sign-in, nothing deleted. ───────────────── */
    cancelBtn.addEventListener('click', function () {
        session = null;
        confirmBtn.hidden = false;
        say(signInMsg, 'Cancelled. Nothing was deleted.', 'ok');
        show('signIn', 'email');
    });

    /* ── 2. Delete: data first, then the sign-in. ───────────────────── */
    confirmBtn.addEventListener('click', function () {
        var s = session;
        if (!s) { show('signIn', 'email'); return; }
        if (Date.now() - s.at > FRESH_MS) {
            session = null;
            say(signInMsg, 'That sign-in is a few minutes old. Sign in again to delete. Nothing was deleted.', 'bad');
            show('signIn', 'email');
            return;
        }
        busy(true, [confirmBtn, cancelBtn]);
        say(confirmMsg, 'Deleting…');

        // One multi-path write: the whole users/{uid} subtree, every handle and the
        // friend links, or nothing.
        var core = {};
        core['users/' + s.uid] = null;
        s.owned.forEach(function (k) { core['usernames/' + k] = null; });
        var links = friendLinks(s);
        var all = {};
        Object.keys(core).forEach(function (k) { all[k] = null; });
        Object.keys(links).forEach(function (k) { all[k] = null; });
        var linksLeft = false;

        patch(s, all).then(function (r) {
            // If the rules refuse the friend links, they must not block the delete:
            // try once more with the account alone.
            if ((r.status === 401 || r.status === 403) && Object.keys(links).length) {
                return patch(s, core).then(function (r2) {
                    if (r2.ok) linksLeft = true;
                    return r2;
                });
            }
            return r;
        }).then(function (r) {
            if (!r.ok) {
                // Atomic: a refused write removed nothing. The rules refuse it while a
                // locked session is running on one of your devices.
                throw {
                    html: true,
                    message: r.status === 401 || r.status === 403
                        ? 'Nothing was deleted: the database refused the delete. If a focus session is running on your laptop or phone, let it finish (or bail out) and try again. If it keeps happening, email ' + mail + '.'
                        : 'Nothing was deleted (error ' + r.status + '). Try again, or email ' + mail + '.'
                };
            }
            // The data is gone. Now the sign-in.
            return authPost('delete', { idToken: s.idToken }).then(function (d) {
                session = null;
                if (d.ok) {
                    $('doneMsg').textContent = 'You’re signed out everywhere. Sessions saved only on your phone or laptop stay there until you uninstall the app.' +
                        (linksLeft ? ' Your user ID may still be listed by friends you had; it points to nothing now. Email ' + SUPPORT + ' to have it removed.' : '');
                    show('done', 'doneTitle');
                    return;
                }
                partial(authCode(d));
            }, function () {
                session = null;
                partial('NETWORK');
            });
        }).catch(function (err) {
            if (err && err.offline) {
                // The request may or may not have reached the database, so don't guess.
                session = null;
                say(confirmMsg, 'The connection dropped, so we can’t tell whether anything was deleted. Check your connection, then sign in again here: if the sign-in works and shows your username, your data is still there and you can delete it. If it says the email and password don’t match, your account is already gone. Questions: ' + mail + '.', 'bad', true);
                confirmBtn.hidden = true;
            } else {
                say(confirmMsg, (err && err.message) || 'Something went wrong. Nothing was deleted.', 'bad', err && err.html);
            }
        }).then(function () {
            busy(false, [confirmBtn, cancelBtn]);
        });
    });

    function keysOf(r) {
        return r.ok && r.body && typeof r.body === 'object' ? Object.keys(r.body) : [];
    }

    /* Friend links this account can remove with its own token (live rules
       rules-2026-12-03): for each friend on its list and each user who sent
       it a request, their users/{fid}/friends/{uid}; every request sent to it
       (friendRequests/{uid}); and every request it sent, which the rules only
       allow to someone on its own list (friendRequests/{fid}/{uid}). Lists
       held only by other users can't be read, so links to it from someone
       not on its list and with no request pending stay behind. */
    function friendLinks(s) {
        var out = {};
        var ok = function (k) { return /^[A-Za-z0-9_-]{1,128}$/.test(k) && k !== s.uid; };
        s.friends.concat(s.incoming).filter(ok).forEach(function (fid) { out['users/' + fid + '/friends/' + s.uid] = null; });
        out['friendRequests/' + s.uid] = null;
        s.friends.filter(ok).forEach(function (fid) { out['friendRequests/' + fid + '/' + s.uid] = null; });
        return out;
    }

    function patch(s, updates) {
        return call(dbUrl('/', s.idToken), {  // the database root: /.json
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updates)
        });
    }

    /* The data went, the sign-in didn't: say exactly that. */
    function partial(code) {
        $('doneTitle').textContent = 'Your data is deleted, but your sign-in isn’t.';
        $('doneMsg').innerHTML = 'Your username, settings and session history are deleted. Your sign-in (email and password) couldn’t be removed (' +
            code.replace(/[^A-Z_]/g, '') + '), so the email is still registered. Email ' + mail +
            ' from that address and we’ll remove it.';
        show('done', 'doneTitle');
    }
})();
