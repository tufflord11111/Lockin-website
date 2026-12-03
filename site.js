/* Lock-In home page script. Kept out of index.html so the Content-Security-
   Policy in vercel.json can be script-src 'self' with no inline hashes.
   Vanilla only: motion is CSS, keyed off classes this file adds. */
/* Apply the Google Fonts stylesheet that index.html loads as media="print"
   so it doesn't block rendering. */
(function () {
    var font = document.querySelector('link[data-async-font]');
    if (!font) return;
    if (font.sheet) { font.media = 'all'; return; }
    font.addEventListener('load', function () { font.media = 'all'; });
})();

(function () {
    var start = function () {
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* ── In view ──────────────────────────────────────────
       One observer adds .in once; sprite rows below the hero only
       load when their element gets it. */
    var io = window.IntersectionObserver && new IntersectionObserver(function (es) {
        es.forEach(function (e) {
            if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
        });
    }, { rootMargin: '0px 0px -12% 0px' });
    document.querySelectorAll('[data-in], .reveal').forEach(function (el) {
        if (io) io.observe(el); else el.classList.add('in');
    });

    /* ── Hero parrot ──────────────────────────────────────
       Flies in once per visit; later page loads find it asleep. */
    var perch = document.getElementById('perch');
    if (perch) {
        try {
            if (sessionStorage.getItem('lockin.perched')) perch.classList.add('perched');
            else sessionStorage.setItem('lockin.perched', '1');
        } catch (e) { /* no storage: it just flies in again */ }
        /* Sprites load (and the flight starts) after the page has. */
        var ready = function () { perch.classList.add('ready'); };
        if (document.readyState === 'complete') ready();
        else window.addEventListener('load', ready);
    }

    /* ── Ticker content ───────────────────────────────────────────── */
    var TICK = [
        ['Discord.exe', 'killed'], ['youtube.com', 'denied'], ['Steam.exe', 'killed'],
        ['tiktok.com', 'denied'], ['LeagueClient.exe', 'killed'], ['reddit.com', 'denied'],
        ['Spotify.exe', 'killed'], ['twitch.tv', 'denied']
    ];
    var track = document.getElementById('ticker');
    if (track) {
        var html = TICK.map(function (t) {
            return '<div class="ticker-item"><b>' + t[0] + '</b> · ' + t[1] + '</div>';
        }).join('');
        track.innerHTML = html + html;   /* duplicated for a seamless -50% loop */
    }

    /* ── Timer ────────────────────────────────────────────────────── */
    var timerEl = document.getElementById('timer');
    var endAt = Date.now() + 25 * 60 * 1000;
    function tick() {
        if (!timerEl) return;
        var left = Math.max(0, endAt - Date.now());
        var m = Math.floor(left / 60000), s = Math.floor(left / 1000) % 60;
        timerEl.textContent = m + ':' + (s < 10 ? '0' : '') + s;
    }
    tick();
    setInterval(tick, 1000);

    /* ── Kill feed ────────────────────────────────────────────────── */
    /* Kills accumulate rather than resetting one at a time: at almost
       any moment the card shows several struck-through rows, so the
       mechanic reads in a glance instead of needing to be watched. */
    var rows = Array.prototype.slice.call(document.querySelectorAll('#rows .row'));
    var denied = document.getElementById('denied');
    var order = [0, 2, 1, 4, 3];      /* not top-to-bottom — less mechanical */
    var step = 0;

    function setRow(row, state, text) {
        row.classList.remove('open', 'killed');
        if (state) row.classList.add(state);
        row.querySelector('.state').textContent = text;
    }

    function resetAll() {
        rows.forEach(function (r) { setRow(r, null, 'on your list'); });
        if (denied) denied.classList.remove('show');
    }

    function cycle() {
        if (step >= order.length) {          /* all dead — brief beat, then again */
            step = 0;
            setTimeout(resetAll, 900);
            return;
        }
        var row = rows[order[step]];
        step++;
        if (!row) return;

        setRow(row, 'open', 'opened');

        setTimeout(function () {
            setRow(row, 'killed', row.dataset.site ? 'denied · 0.8 s' : 'killed · 0.8 s');
            if (row.dataset.site && denied) denied.classList.add('show');
        }, 800);
    }

    if (reduce) {
        /* Final state, no loop: everything struck through, wall shown. */
        rows.forEach(function (r) {
            setRow(r, 'killed', r.dataset.site ? 'denied · 0.8 s' : 'killed · 0.8 s');
        });
        if (denied) denied.classList.add('show');
    } else {
        cycle();
        setInterval(cycle, 1700);
    }

    /* ── Research endpoint ──────────────────────────────────
       One POST, three seconds, then give up. The rules make these
       paths create-only and write-only, and the server stamps ts, so
       there is nothing here to read back and nothing to retry.
       Firebase is unreachable from China and from some school
       networks, so every caller must work when this does nothing. */
    var RESEARCH = 'https://synchrofocus-ac0f2-default-rtdb.asia-southeast1.firebasedatabase.app';
    function research(path, body) {
        try {
            var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
            var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 3000) : null;
            var done = function () { if (timer) clearTimeout(timer); };
            fetch(RESEARCH + path, {
                method: 'POST',
                keepalive: true,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: ctrl ? ctrl.signal : undefined
            }).then(done, done);
        } catch (e) {
            /* Blocked, offline, or no fetch. The page carries on. */
        }
    }

    /* ── Quiz ─────────────────────────────────────────── */
    var quizCard = document.getElementById('quizCard');
    if (quizCard) {
        var steps = Array.prototype.slice.call(quizCard.querySelectorAll('[data-step]'));
        var tapes = Array.prototype.slice.call(document.getElementById('quizTapes').children);
        var tapeBar = document.getElementById('quizTapes');
        var kick = document.getElementById('quizKick');
        var hoursInput = document.getElementById('quizHours');
        var hoursOut = document.getElementById('quizHoursOut');
        var answers = { worstApp: null, hoursLost: 2, examsSoon: null };
        var sent = false;   /* one write per page load, retake included */

        var showStep = function (n) {
            steps.forEach(function (el) { el.hidden = Number(el.dataset.step) !== n; });
            tapes.forEach(function (t, i) { t.classList.toggle('on', i < Math.min(n, 3)); });
            if (n <= 3) {
                tapeBar.setAttribute('aria-valuenow', String(n));
                tapeBar.setAttribute('aria-label', 'Question ' + n + ' of 3');
                kick.textContent = 'three questions, about twenty seconds';
            } else {
                kick.textContent = 'here\u2019s what i\u2019d try';
            }
            var head = steps.filter(function (el) { return Number(el.dataset.step) === n; })[0];
            var h3 = head && head.querySelector('h3');
            if (h3) { h3.setAttribute('tabindex', '-1'); h3.focus({ preventScroll: true }); }
        };

        var hoursLabel = function (v) {
            if (v === 0) return 'none';
            return (v % 1 ? v.toFixed(1) : String(v)) + (v === 1 ? ' hour' : ' hours');
        };
        var APP_NAMES = {
            discord: 'Discord', youtube: 'YouTube', tiktok: 'TikTok',
            games: 'your games', instagram: 'Instagram', other: 'it'
        };

        /* Same session lengths as the bookshelf: 25-minute sets, 45,
           45 + 45, 60, 90 straight. Nothing here is a measurement —
           the result card says so. */
        var planFor = function (a) {
            if (a.examsSoon && a.hoursLost >= 3) return '2 \u00d7 45 min, morning and night';
            if (a.examsSoon) return '90 min straight';
            if (a.hoursLost >= 3) return '2 \u00d7 45 min';
            if (a.hoursLost >= 1) return '45 min';
            return '25-min sets';
        };

        var finish = function () {
            var name = APP_NAMES[answers.worstApp] || 'it';
            document.getElementById('quizPlan').textContent = 'Your plan: ' + planFor(answers) + '.';
            document.getElementById('quizBlock').textContent =
                'Block ' + name + ' and anything you\u2019d open instead.';

            var math = document.getElementById('quizMath');
            if (answers.hoursLost >= 3) {
                /* The brief's figure is hoursLost x 30 / 2, which is
                   HALF the monthly loss, not the whole of it. Printing
                   that alone as "hours a month" would understate it by
                   half, so both numbers are shown and the hover spells
                   the arithmetic out. */
                var total = answers.hoursLost * 30;
                var half = total / 2;
                var fmt = function (v) { return v % 1 ? v.toFixed(1) : String(v); };
                math.textContent = 'That\u2019s about ' + fmt(total) +
                    ' hours a month. Winning half of it back is ' + fmt(half) +
                    ' \u2014 worth two 45-minute sessions a day.';
                math.title = answers.hoursLost + ' h a day \u00d7 30 days = ' + fmt(total) +
                    ' h; half of that is ' + fmt(half) + ' h';
                math.hidden = false;
            } else {
                math.hidden = true;
                math.removeAttribute('title');
            }

            showStep(4);

            /* Only now, and only once per page load. */
            if (!sent) {
                sent = true;
                research('/research/quiz.json', {
                    worstApp: answers.worstApp,
                    hoursLost: answers.hoursLost,
                    examsSoon: answers.examsSoon,
                    ts: { '.sv': 'timestamp' },
                    v: 1
                });
            }
        };

        quizCard.addEventListener('click', function (e) {
            var el = e.target.closest ? e.target.closest('button, [data-next], [data-back]') : null;
            if (!el) return;

            if (el.dataset.worst) {
                answers.worstApp = el.dataset.worst;
                quizCard.querySelectorAll('[data-worst]').forEach(function (c) {
                    c.setAttribute('aria-pressed', String(c === el));
                });
                showStep(2);
            } else if (el.hasAttribute('data-next')) {
                answers.hoursLost = Number(hoursInput.value);
                showStep(3);
            } else if (el.hasAttribute('data-back')) {
                showStep(Number(el.closest('[data-step]').dataset.step) - 1);
            } else if (el.dataset.exams) {
                answers.examsSoon = el.dataset.exams === 'yes';
                quizCard.querySelectorAll('[data-exams]').forEach(function (c) {
                    c.setAttribute('aria-pressed', String(c === el));
                });
                finish();
            } else if (el.id === 'quizRetake') {
                quizCard.querySelectorAll('[aria-pressed]').forEach(function (c) {
                    c.setAttribute('aria-pressed', 'false');
                });
                answers = { worstApp: null, hoursLost: 2, examsSoon: null };
                hoursInput.value = '2';
                hoursOut.textContent = hoursLabel(2);
                showStep(1);
            }
        });

        hoursInput.addEventListener('input', function () {
            hoursOut.textContent = hoursLabel(Number(hoursInput.value));
        });
        hoursOut.textContent = hoursLabel(Number(hoursInput.value));
    }

    /* ── Pack Pro (fake door) ─────────────────────────────
       One click per browser, counted once. localStorage is wrapped
       because it throws in a private window with site data blocked,
       and a counter is not worth breaking the page over. */
    var payBtn = document.getElementById('payIntent');
    var payNoted = document.getElementById('payNoted');
    if (payBtn && payNoted) {
        var FLAG = 'lockin.payIntent';
        var showNoted = function () {
            payBtn.hidden = true;
            payNoted.hidden = false;
        };
        var already = false;
        try { already = localStorage.getItem(FLAG) === '1'; } catch (e) { /* no storage */ }
        if (already) showNoted();

        payBtn.addEventListener('click', function () {
            showNoted();
            try { localStorage.setItem(FLAG, '1'); } catch (e) { /* no storage */ }
            research('/research/payIntent.json', {
                plan: 'pack-pro-3sgd',
                ts: { '.sv': 'timestamp' },
                v: 1
            });
        });
    }

    /* ── Hold to bail out (demo) ──────────────────────────
       Same rules as the app, 30x faster: hold two seconds, then a
       five-minute fuse during which blocking carries on, then the
       session counts as zero. Pointer, Space and Enter all hold. */
    var bail = document.getElementById('bail');
    if (bail) {
        var bBtn = document.getElementById('bailBtn'), bFill = bBtn.querySelector('i');
        var bReset = document.getElementById('bailReset'), bClock = document.getElementById('bailClock');
        var bSay = document.getElementById('bailSay'), bLog = document.getElementById('bailLog');
        var bWrap = bail.parentNode, bFuse = bWrap.querySelector('.fuse i');
        var bBird = document.getElementById('exitBird'), bTl = bWrap.querySelectorAll('.tl');
        var LOG = ['Discord.exe', 'youtube.com', 'Steam.exe', 'LeagueClient.exe'];
        var held = 0, holdT = null, fuseT = null, burnt = 0;
        var mmss = function (s) { return Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + s % 60; };
        var phase = function (p) {
            bail.dataset.phase = p;
            var n = ['idle', 'burning', 'done'].indexOf(p);
            bTl.forEach(function (t, i) { t.classList.toggle('on', i === n); });
            if (bBird) bBird.classList.toggle('sad', n > 0);
        };
        var burn = function () {
            burnt += 3;   /* 3 s of fuse every 100 ms */
            bFuse.style.transform = 'scaleX(' + burnt / 300 + ')';
            bClock.textContent = 'fuse ' + mmss(burnt);
            if (burnt % 30 === 0) {
                var app = LOG[(burnt / 30) % LOG.length];
                var li = document.createElement('li');
                li.className = 'row killed';
                li.innerHTML = '<span class="dot"></span><span class="name"></span><span class="state"></span>';
                li.children[1].textContent = app;
                li.children[2].textContent = /\.com$/.test(app) ? 'denied' : 'killed';
                bLog.insertBefore(li, bLog.firstChild);
                if (bLog.children.length > 3) bLog.removeChild(bLog.lastChild);
            }
            if (burnt >= 300) {
                clearInterval(fuseT); fuseT = null;
                phase('done');
                bSay.textContent = 'session = 0 min \u00b7 streak reset';
                bReset.hidden = false;
                bReset.focus();
            }
        };
        var hold = function () {
            if (holdT || bail.dataset.phase !== 'idle') return;
            holdT = setInterval(function () {
                held += 5;
                bFill.style.transform = 'scaleX(' + held / 100 + ')';
                if (held < 100) return;
                clearInterval(holdT); holdT = null;
                phase('burning');
                bSay.textContent = 'Fuse lit. Blocking continues.';
                fuseT = setInterval(burn, 100);
            }, 100);
        };
        var letGo = function () {
            if (holdT) { clearInterval(holdT); holdT = null; }
            if (bail.dataset.phase === 'idle') { held = 0; bFill.style.transform = 'scaleX(0)'; }
        };
        var isHoldKey = function (e) { return e.key === ' ' || e.key === 'Enter'; };
        bBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); hold(); });
        ['pointerup', 'pointerleave', 'pointercancel', 'blur'].forEach(function (ev) { bBtn.addEventListener(ev, letGo); });
        bBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        bBtn.addEventListener('keydown', function (e) {
            if (!isHoldKey(e)) return;
            e.preventDefault();
            if (!e.repeat) hold();
        });
        bBtn.addEventListener('keyup', function (e) { if (isHoldKey(e)) letGo(); });
        bReset.addEventListener('click', function () {
            held = burnt = 0;
            bFill.style.transform = bFuse.style.transform = 'scaleX(0)';
            bClock.textContent = 'fuse 0:00';
            bSay.textContent = '';
            bLog.textContent = '';
            bReset.hidden = true;
            phase('idle');
            bBtn.focus();
        });
        phase('idle');
    }

    /* ── Sticky CTA ─────────────────────────────────────
       Up once the hero has gone, down again over the download block
       so it never sits on top of the button it duplicates. */
    var cta = document.getElementById('stickyCta');
    var hero = document.querySelector('.hero');
    var dl = document.getElementById('download');
    if (cta && hero && dl && window.IntersectionObserver) {
        var heroOut = false, dlIn = false;
        var sync = function () {
            var show = heroOut && !dlIn;
            cta.classList.toggle('show', show);
            document.body.classList.toggle('has-cta', show);
        };
        new IntersectionObserver(function (es) {
            heroOut = !es[0].isIntersecting; sync();
        }, { threshold: 0 }).observe(hero);
        new IntersectionObserver(function (es) {
            dlIn = es[0].isIntersecting; sync();
        }, { threshold: 0 }).observe(dl);
    }

    /* ── Ink underline ─────────────────────────────────
       The viewBox is sized to the heading's measured width, so the
       drawing scale stays 1:1 — stroke-width is then exactly 2px and
       getTotalLength() is in the same units as the dash. */
    var NS = 'http://www.w3.org/2000/svg';
    var inks = [];

    var inkPath = function (w) {
        var y = 6, amp = 2.3;
        var n = Math.max(2, Math.round(w / 170));
        var step = (w - 4) / n;
        var d = 'M2 ' + (y + 0.4).toFixed(2);
        for (var i = 0; i < n; i++) {
            var x0 = 2 + step * i, x1 = 2 + step * (i + 1), dir = i % 2 ? 1 : -1;
            d += ' C ' + (x0 + step * 0.35).toFixed(1) + ' ' + (y + dir * amp).toFixed(2)
               + ', ' + (x0 + step * 0.68).toFixed(1) + ' ' + (y - dir * amp * 0.72).toFixed(2)
               + ', ' + x1.toFixed(1) + ' ' + (y + dir * amp * 0.28).toFixed(2);
        }
        return d;
    };

    var sizeInk = function (o, keepDrawn) {
        /* On a one-line heading the line starts after the [•] mark; on a
           wrapped one it runs under the whole last line. */
        var oneLine = o.span.offsetHeight < o.lead.getBoundingClientRect().height * 1.5;
        var off = oneLine ? Math.round(o.mark.offsetWidth + parseFloat(getComputedStyle(o.mark).marginRight)) : 0;
        var w = Math.round(o.span.offsetWidth) - off;
        if (w <= 0) return;
        o.svg.style.left = off + 'px';
        o.svg.style.width = off ? 'calc(100% - ' + off + 'px)' : '';
        o.svg.setAttribute('viewBox', '0 0 ' + w + ' 12');
        o.path.setAttribute('d', inkPath(w));
        var len = o.path.getTotalLength();
        o.len = len;
        o.path.style.strokeDasharray = len;
        o.path.style.strokeDashoffset = (keepDrawn && o.drawn) ? '0' : String(len);
    };

    Array.prototype.forEach.call(document.querySelectorAll('main section h2'), function (h2) {
        var span = document.createElement('span');
        span.className = 'h2-ink';
        while (h2.firstChild) span.appendChild(h2.firstChild);
        h2.appendChild(span);

        var svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('class', 'ink-ul');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('aria-hidden', 'true');
        var path = document.createElementNS(NS, 'path');
        svg.appendChild(path);
        span.appendChild(svg);

        /* [•] and the first word share one unbreakable span, so the mark
           never sits on a line of its own. */
        var mark = document.createElement('span');
        mark.className = 'hmark';
        mark.setAttribute('aria-hidden', 'true');
        mark.innerHTML = '<b>[</b><i>\u2022</i><b>]</b>';
        var lead = document.createElement('span');
        lead.className = 'h2-lead';
        lead.appendChild(mark);
        var t = span.firstChild;
        while (t && !(t.nodeType === 3 && t.data.trim())) t = t.nextSibling;
        if (t) {
            var m = /^\s*\S+/.exec(t.data);
            var rest = t.splitText(m[0].length);
            lead.appendChild(document.createTextNode(m[0].replace(/^\s+/, '')));
            span.insertBefore(lead, rest);
            span.removeChild(t);
        } else {
            span.insertBefore(lead, span.firstChild);
        }
        if (!h2.closest('.reveal')) h2.classList.add('in');

        var o = { span: span, mark: mark, lead: lead, svg: svg, path: path, drawn: false, section: h2.closest('section') || h2 };
        sizeInk(o);
        inks.push(o);
    });

    /* Drawing is CSS: .in on the section's .reveal zeroes the dash. */

    var inkTimer;
    window.addEventListener('resize', function () {
        clearTimeout(inkTimer);
        inkTimer = setTimeout(function () { inks.forEach(function (o) { sizeInk(o, true); }); }, 160);
    });

    /* ── Add your own row ───────────────────────────────
       Nothing here is stored or sent anywhere — the row is built in
       the DOM and forgotten on reload. */
    var addForm = document.getElementById('add');
    if (addForm) {
        var addInput = document.getElementById('addInput');
        var addBtn = addForm.querySelector('button');
        var addHint = document.getElementById('addHint');
        var rowList = document.getElementById('rows');
        var MAX_ADDED = 3;
        var added = 0;

        var clean = function (raw) {
            /* Whitelist, then cap. The value only ever reaches the page
               through textContent, so this is belt and braces. */
            return String(raw).replace(/[^A-Za-z0-9._\- ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
        };

        addForm.addEventListener('submit', function (e) {
            e.preventDefault();
            if (added >= MAX_ADDED) return;
            var name = clean(addInput.value);
            if (!name) { addHint.textContent = 'Type a name first, like discord.exe.'; return; }

            var isSite = /\.(com|tv|app)$/i.test(name);
            var li = document.createElement('li');
            li.className = 'row open';
            var dot = document.createElement('span'); dot.className = 'dot';
            var nm = document.createElement('span'); nm.className = 'name'; nm.textContent = name;
            var st = document.createElement('span'); st.className = 'state'; st.textContent = 'opened';
            li.appendChild(dot); li.appendChild(nm); li.appendChild(st);
            rowList.appendChild(li);

            added++;
            addInput.value = '';
            addHint.textContent = added >= MAX_ADDED
                ? 'That\u2019s three. You get the idea.'
                : name + ' added to the list.';
            if (added >= MAX_ADDED) { addInput.disabled = true; addBtn.disabled = true; }

            var finish = function () {
                li.classList.remove('open');
                li.classList.add('killed');
                st.textContent = isSite ? 'denied \u00b7 0.8 s' : 'killed \u00b7 0.8 s';
                if (isSite && denied) {
                    var sm = denied.querySelector('small');
                    if (sm) sm.textContent = name + ' \u2014 blocked for this session';
                    denied.classList.add('show');
                }
            };
            /* Reduced motion gets the end of the story straight away. */
            if (reduce) finish(); else setTimeout(finish, 800);
        });
    }

    /* ── Bookshelf ─────────────────────────────────── */
    var books = Array.prototype.slice.call(document.querySelectorAll('.book'));
    if (books.length) {
        var open = 0;
        var openBook = function (i, moveFocus) {
            var prev = books[open];
            if (i !== open) {
                prev.setAttribute('aria-selected', 'false');
                prev.tabIndex = -1;
                document.getElementById(prev.getAttribute('aria-controls')).hidden = true;
            }
            var b = books[i];
            b.setAttribute('aria-selected', 'true');
            b.tabIndex = 0;
            open = i;
            var panel = document.getElementById(b.getAttribute('aria-controls'));
            panel.hidden = false;
            if (moveFocus) b.focus();
            /* The right page swings open on its gutter hinge (CSS .turn);
               the reflow restarts the animation on every pick. */
            panel.classList.remove('turn');
            void panel.offsetWidth;
            panel.classList.add('turn');
        };
        books.forEach(function (b, i) {
            /* A button fires click for Enter and Space already. */
            b.addEventListener('click', function () { openBook(i); });
            b.addEventListener('keydown', function (e) {
                var n = null;
                if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % books.length;
                else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + books.length) % books.length;
                else if (e.key === 'Home') n = 0;
                else if (e.key === 'End') n = books.length - 1;
                if (n !== null) { e.preventDefault(); openBook(n, true); }
            });
        });
    }

    /* ── You've been on this page ───────────────────────── */
    var onPage = document.getElementById('onPage');
    if (onPage) {
        var t0 = Date.now(), onOut = onPage.querySelectorAll('[data-onpage]');
        var onTick = function () {
            var s = Math.floor((Date.now() - t0) / 1000);
            var txt = Math.floor(s / 60) + ':' + (s % 60 < 10 ? '0' : '') + s % 60;
            onOut.forEach(function (b) { b.textContent = txt; });
        };
        onPage.hidden = false;
        onTick();
        setInterval(onTick, 1000);
    }

    /* ── How it works: steps drive one card ──────────────
       Wide screens pin the card and show the step in the middle of
       the viewport; narrow ones stack all three panes. */
    var howCard = document.getElementById('howCard');
    if (howCard) {
        var panes = howCard.querySelectorAll('.how-pane');
        var hSteps = document.querySelectorAll('.how-step');
        var hRows = howCard.querySelectorAll('.how-rows .row');
        var wide = window.matchMedia('(min-width: 900px)');
        var hk = 0, hTimer = null, hNow = 1;
        var hKill = function () {
            if (hk >= hRows.length) {
                hk = 0;
                hRows.forEach(function (r) { setRow(r, null, 'on your list'); });
                return;
            }
            setRow(hRows[hk++], 'killed', 'killed \u00b7 0.8 s');
        };
        var setHow = function (n) {
            hNow = n;
            howCard.dataset.state = n;
            hSteps.forEach(function (s) { s.classList.toggle('on', Number(s.dataset.step) === n); });
            panes.forEach(function (p) { p.classList.toggle('on', !wide.matches || Number(p.dataset.pane) === n); });
            var rowsOn = panes[1].classList.contains('on');
            if (reduce) {
                hRows.forEach(function (r) { setRow(r, 'killed', 'killed \u00b7 0.8 s'); });
            } else if (rowsOn && !hTimer) {
                hKill(); hTimer = setInterval(hKill, 2000);
            } else if (!rowsOn && hTimer) {
                clearInterval(hTimer); hTimer = null;
            }
        };
        if (window.IntersectionObserver) {
            var hio = new IntersectionObserver(function (es) {
                es.forEach(function (e) { if (e.isIntersecting) setHow(Number(e.target.dataset.step)); });
            }, { rootMargin: '-45% 0px -45% 0px' });
            hSteps.forEach(function (s) { hio.observe(s); });
        }
        if (wide.addEventListener) wide.addEventListener('change', function () { setHow(hNow); });
        setHow(1);
    }

    /* ── Looks: the section takes the picked theme ───────── */
    var looksSec = document.getElementById('looks');
    if (looksSec) {
        var lookBtns = looksSec.querySelectorAll('.look-pick');
        var lookImgs = looksSec.querySelectorAll('.look-shot img');
        lookBtns.forEach(function (b) {
            b.addEventListener('click', function () {
                var k = b.dataset.look;
                looksSec.dataset.look = k;
                lookBtns.forEach(function (o) { o.setAttribute('aria-pressed', String(o === b)); });
                lookImgs.forEach(function (im) {
                    var on = im.dataset.look === k;
                    im.classList.toggle('on', on);
                    if (on) { im.removeAttribute('aria-hidden'); im.loading = 'eager'; }
                    else im.setAttribute('aria-hidden', 'true');
                });
            });
        });
    }
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();
