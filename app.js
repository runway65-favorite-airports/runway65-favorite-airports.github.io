/* Runway v0.40.0.
   - Signs in with Google (token flow, token kept in memory only).
   - Opens the sheets the person picks (drive.file scope): the home-search sheet and the Runway planning sheet.
   - Shows Overview, Tasks, Decisions, Housing, a side-by-side Compare view, Requirements, Chronology, Journal, Documents and Trips (read-only trip expenses).
   - Editors (by Google's sharing settings) can check off tasks, add tasks, decisions and journal entries, and change a home's status pick why a home was rejected, keep the tour Decision in step with the status, add document links, check each home against the requirements, add a home, log a builder contact, and log a tour room by room.
   Sheet text is always inserted as text (never as HTML). */
(function () {
  'use strict';

  var APP_VERSION = '0.40.0';
  var C = window.RUNWAY_CONFIG;
  var SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file';
  var DRAFT_KEY = 'runway.tourdrafts'; // half-finished tours, kept on this device only
  var HOME_KEY = 'runway.sheet'; // only a sheet's id and name are stored; neither is secret
  var PLAN_KEY = 'runway.plan';
  var TABS = { listing: 'Home Listing', tours: 'Home Tour Notes', contacts: 'Contacts Log' };
  var DOCS_TAB = 'Documents & Links';
  var PLAN_TABS = { tasks: 'Tasks', decisions: 'Decisions', streams: 'Workstreams' };
  // Same list as the Rejected Reason question in the Home Listing Form.
  var REASONS = ['No enclosed WC', 'Small lots', 'Limited lot selection', 'Build quality or reviews', 'Flooring or finishes', 'Layout', 'No models available', 'Over budget', 'Other (explain in Notes)'];
  var OTHER_REASON = 'Other (explain in Notes)';
  var STATUS_ORDER = ['Active', 'To tour', 'Researching', 'Toured', 'Rejected', 'Purchased'];

  var state = {
    token: null, expires: 0, user: null, sheet: loadStore(HOME_KEY), plan: loadStore(PLAN_KEY),
    role: null, planRole: null, data: null, planData: null, planError: null,
    loadedAt: null, busy: false, error: null, saving: false, notice: null, drafts: loadDrafts(), openForms: {}, tourRoom: {}, routeArg: '',
    route: 'overview', openHomes: {}, openReq: {}, openTourNotes: {}, compareIds: null, compareDiff: false, filter: 'All', fBuilder: 'All', fCity: 'All', fTour: 'All', tourQuery: '', tourStatus: 'All', query: '', compareCities: [], showRejectedCities: false, sortHomes: 'az', beforeSearch: '', lastRoute: '', scrollTo: '', scrollBuilder: '', openBuilders: {}, fVet: 'All', compareBuilders: [], taskStream: 'All', showDone: false, needSignIn: true,
    trips: {}, tripF: { cat: 'All', from: '', to: '', sort: 'date-desc', trip: 'All', move: false }
  };

  var app = document.getElementById('app');
  if (window.top !== window.self) {
    app.textContent = 'Runway cannot be shown inside another page. Open it directly in your browser.';
    return;
  }

  /* ---------- small helpers ---------- */
  function loadStore(key) {
    try { var s = JSON.parse(localStorage.getItem(key) || 'null'); return s && s.id ? s : null; }
    catch (e) { return null; }
  }
  function saveStore(key, s) {
    try { if (s) localStorage.setItem(key, JSON.stringify({ id: s.id, name: s.name })); else localStorage.removeItem(key); }
    catch (e) { /* storage unavailable */ }
  }
  function enc(s) { return encodeURIComponent(s); }
  function colLetter(i) {
    var s = ''; i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  // Text typed in the app must never be read by Sheets as a formula (a leading apostrophe forces plain text).
  function safeText(v) {
    var t = String(v === null || v === undefined ? '' : v);
    return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
  }
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function todayText() { return new Date().toLocaleDateString('en-US'); }
  function startOfToday() { var d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function isoToUs(v) { var m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? (+m[2]) + '/' + (+m[3]) + '/' + m[1] : ''; }
  function safeUrl(u) {
    try {
      var x = new URL(u, location.href);
      return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : '#';
    } catch (e) { return '#'; }
  }
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var a = attrs || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
      else if (k === 'href') el.setAttribute('href', safeUrl(v));
      else el.setAttribute(k, v === true ? '' : v);
    });
    var kids = Array.prototype.slice.call(arguments, 2);
    (function add(list) {
      list.forEach(function (kid) {
        if (kid === null || kid === undefined || kid === false) return;
        if (Array.isArray(kid)) return add(kid);
        el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
      });
    })(kids);
    return el;
  }
  function num(s) {
    var n = parseFloat(String(s || '').replace(/[$,\s]/g, ''));
    return isNaN(n) ? null : n;
  }
  function money(n) {
    return n === null ? '' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);
  }
  function parseDate(s) {
    var m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? new Date(+m[3], +m[1] - 1, +m[2]) : null;
  }
  function fmtDate(d) {
    return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  }
  function col(o, re) {
    var keys = Object.keys(o);
    for (var i = 0; i < keys.length; i++) if (re.test(keys[i])) return o[keys[i]];
    return '';
  }
  function groupBy(rows, key) {
    var m = {};
    rows.forEach(function (r) { var k = r[key]; if (k) (m[k] = m[k] || []).push(r); });
    return m;
  }
  function table(values) {
    if (!values || !values.length) return [];
    var head = values[0].map(function (s) { return String(s == null ? '' : s).trim(); });
    var rows = values.slice(1).map(function (r, i) {
      var o = { _row: i + 2 };
      head.forEach(function (k, j) { if (k && o[k] === undefined) o[k] = r[j] == null ? '' : String(r[j]).trim(); });
      return o;
    }).filter(function (o) {
      return Object.keys(o).some(function (k) { return k !== '_row' && o[k] !== ''; });
    });
    rows.head = head;
    return rows;
  }
  function waitFor(test, ms) {
    return new Promise(function (resolve, reject) {
      var t0 = Date.now();
      (function poll() {
        if (test()) return resolve();
        if (Date.now() - t0 > (ms || 10000)) return reject(new Error('A Google script did not load. Check your connection and any content blockers, then reload.'));
        setTimeout(poll, 100);
      })();
    });
  }

  /* ---------- sign-in (token stays in memory) ---------- */
  function requestToken(prompt) {
    return waitFor(function () { return window.google && google.accounts && google.accounts.oauth2; }).then(function () {
      return new Promise(function (resolve, reject) {
        var client = google.accounts.oauth2.initTokenClient({
          client_id: C.CLIENT_ID,
          scope: SCOPES,
          callback: function (r) {
            if (r.error) return reject(new Error(r.error_description || r.error));
            state.token = r.access_token;
            state.expires = Date.now() + (Number(r.expires_in || 3600) - 60) * 1000;
            resolve();
          },
          error_callback: function (e) {
            reject(new Error(e && e.type === 'popup_closed' ? 'Sign-in was cancelled.' : (e && (e.message || e.type)) || 'Sign-in failed.'));
          }
        });
        // If Google never answers (a blocked pop-up, or an expired sign-in that cannot refresh quietly), stop waiting.
        // Otherwise a save would stay "saving" forever with its button disabled.
        var wait = setTimeout(function () {
          var err = new Error('Your sign-in expired and Google did not respond. Sign in again, then save.'); err.status = 401; reject(err);
        }, Number(C.TOKEN_TIMEOUT_MS) || 20000);
        var done = function (fn) { return function (v) { clearTimeout(wait); fn(v); }; };
        resolve = done(resolve); reject = done(reject);
        client.requestAccessToken(prompt ? { prompt: prompt } : {});
      });
    });
  }
  function ensureToken() {
    if (state.token && Date.now() < state.expires) return Promise.resolve();
    return requestToken('');
  }
  function api(url, opts) {
    opts = opts || {};
    return ensureToken().then(function () {
      var init = { method: opts.method || 'GET', headers: { Authorization: 'Bearer ' + state.token } };
      if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
      return fetch(url, init);
    }).then(function (r) {
      if (r.ok) return r.json();
      return r.json().catch(function () { return {}; }).then(function (j) {
        var err = new Error((j.error && j.error.message) || ('Request failed (' + r.status + ')'));
        err.status = r.status;
        err.reason = (j.error && j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || (j.error && j.error.status) || '';
        throw err;
      });
    });
  }
  function explain(e) {
    var m = String(e.message || '');
    if (/has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(m + ' ' + e.reason)) {
      var which = /drive/i.test(m) ? 'Google Drive API' : /sheets/i.test(m) ? 'Google Sheets API' : 'a Google API';
      return { title: 'Enable the ' + which, body: 'That API is switched off in the Runway Google Cloud project. Turn it on under APIs & Services > Library, wait a minute, then choose Refresh.' };
    }
    if (e.status === 401) return { title: 'Your sign-in expired', body: 'Sign in again to continue.', action: 'signin' };
    if (e.status === 404 || /not found/i.test(m)) return { title: 'Runway cannot open that sheet', body: 'Choose the sheet again. Runway can only open a file you pick with the Choose sheet button.', action: 'pick' };
    if (e.status === 403) return { title: 'Google refused access', body: m || 'This account may not have access to the sheet.', action: 'pick' };
    if (/Unable to parse range/i.test(m)) return { title: 'That does not look like the right sheet', body: 'The sheet you chose is missing a tab Runway needs (' + m + '). Choose the sheet again.', action: 'pick' };
    return { title: 'Something went wrong', body: m || 'Try again.' };
  }

  /* ---------- Picker ---------- */
  function pickSheet(title) {
    return ensureToken().then(function () {
      return waitFor(function () { return window.gapi; });
    }).then(function () {
      return new Promise(function (res) { gapi.load('picker', { callback: res }); });
    }).then(function () {
      return new Promise(function (resolve) {
        var mine = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setIncludeFolders(false);
        var shared = new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setOwnedByMe(false).setLabel('Shared with me');
        var picker = new google.picker.PickerBuilder()
          .addView(mine).addView(shared)
          .setOAuthToken(state.token).setDeveloperKey(C.API_KEY).setAppId(C.PROJECT_NUMBER)
          .setTitle(title || 'Choose your sheet')
          .setCallback(function (d) {
            if (d.action === google.picker.Action.PICKED) resolve({ id: d.docs[0].id, name: d.docs[0].name });
            else if (d.action === google.picker.Action.CANCEL) resolve(null);
          }).build();
        picker.setVisible(true);
      });
    });
  }

  /* ---------- data ---------- */
  function buildBuilders(rows) {
    var out = { has: false, list: [] };
    if (!rows) return out;
    out.has = !!(rows.head && rows.head.length);
    rows.forEach(function (r) {
      if (!r['Builder']) return;
      var v = String(r['Vetting status'] || '').trim(), vl = v.toLowerCase();
      out.list.push({ name: r['Builder'], division: r['Division'] || '', website: r['Website'] || '', gq: r['GuildQuality'] || '', gqLink: r['GuildQuality link'] || '',
        ratings: r['Other ratings'] || '', warranty: r['Warranty'] || '', refs: r['References'] || '',
        vetting: vl.indexOf('approved') === 0 ? 'Approved' : vl.indexOf('concern') === 0 ? 'Concern' : vl.indexOf('pending') === 0 ? 'Pending' : v,
        notes: r['Notes'] || '', checked: r['Last checked'] || '', sources: r['Sources'] || '', ask: r['Ask at the visit'] || '', priority: r['Trip priority'] || '' });
    });
    return out;
  }
  function buildCities(rows) {
    var out = { has: false, head: [], list: [] };
    if (!rows) return out;
    out.head = rows.head || [];
    out.has = !!(rows.head && rows.head.length);
    rows.forEach(function (r) {
      var name = r['City'] || r['Location'];
      if (!name) return;
      var rate = parseFloat(String(r['Property tax rate'] || '').replace('%', ''));
      out.list.push({ name: name, state: r['State'] || '', county: r['County'] || '', id: r['Location ID'] || r['ID'] || '', rate: isNaN(rate) ? null : rate / 100, rateText: r['Property tax rate'] || '',
        median: num(r['Median home price']), hospital: r['Hospital access'] || '', hospitalNote: r['Hospital note'] || '', crime: r['Crime'] || '', crimeNote: r['Crime note'] || '',
        climate: r['Climate risk'] || '', climateNote: r['Climate note'] || '', diversity: r['Diversity'] || '', diversityNote: r['Diversity note'] || '',
        notes: r['Notes'] || '', checked: r['Last checked'] || '', sources: r['Sources'] || '',
        row: r._row, status: String(r['Status'] || '').trim(), rejected: /^reject/i.test(String(r['Status'] || '').trim()), reason: r['Reason'] || '', rejectedOn: r['Rejected on'] || '' });
    });
    return out;
  }
  function homesInCity(c) {
    var k1 = normKey(c.name), k2 = normKey(c.id);
    return state.data.homes.filter(function (x) { var k = normKey(x.city); return k && (k === k1 || (k2 && k === k2)); });
  }
  // A city marked Rejected on the Cities tab hides its homes from the Housing list and Compare homes. Nothing is deleted.
  function rejectedCity(x) {
    var C = state.data && state.data.cities; if (!C || !x || !x.city) return null;
    var k = normKey(x.city), hit = null;
    C.list.forEach(function (c) { if (!hit && c.rejected && (normKey(c.name) === k || (c.id && normKey(c.id) === k))) hit = c; });
    return hit;
  }
  function setCityStatus(c, rejected, reason) {
    var head = state.data.cities.head || [], iS = head.indexOf('Status'), iR = head.indexOf('Reason'), iD = head.indexOf('Rejected on');
    var iC = head.indexOf('City'); if (iC < 0) iC = head.indexOf('Location');
    if (iS < 0 || iR < 0 || iC < 0 || !c.row) return Promise.reject(new Error('The Cities tab needs City, Status and Reason columns (and optionally Rejected on).'));
    return guardCell('Cities', iC, c.row, c.name).then(function () {
      var data = [{ range: "'Cities'!" + colLetter(iS) + c.row, values: [[rejected ? 'Rejected' : 'Considering']] },
        { range: "'Cities'!" + colLetter(iR) + c.row, values: [[rejected ? safeText(reason) : '']] }];
      if (iD >= 0) data.push({ range: "'Cities'!" + colLetter(iD) + c.row, values: [[rejected ? todayText() : '']] });
      return api(homeBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data: data } });
    }).then(function () {
      c.rejected = !!rejected; c.status = rejected ? 'Rejected' : 'Considering'; c.reason = rejected ? reason : ''; c.rejectedOn = rejected ? todayText() : '';
    });
  }
  function cityControl(c, homes) {
    if (!canEditHome()) return null;
    var k = 'city-' + c.name;
    if (c.rejected) {
      return h('div', { class: 'chips' }, h('button', { class: 'btn small', type: 'button', disabled: state.saving ? true : null, onclick: function () {
        submit(k, save(setCityStatus(c, false, ''), c.name + ' is back in the running. Its homes are visible again.'));
      } }, 'Restore ' + c.name));
    }
    var why = h('input', { type: 'text', maxlength: '200', placeholder: 'Why? This is shown to everyone.', 'aria-label': 'Why reject ' + c.name });
    var planned = ((state.data.plans && state.data.plans.list) || []).filter(function (p) { return p.status === 'Planned' && homes.some(function (x) { return x.id === p.id; }); }).length;
    return h('details', { class: 'subform' }, h('summary', null, 'Reject this city'),
      h('div', { class: 'stack', style: 'margin-top:12px' },
        h('p', { class: 'muted small' }, 'Its ' + homes.length + (homes.length === 1 ? ' home is' : ' homes are') + ' hidden from Housing and Compare homes, not deleted. You can restore the city at any time.' +
          (planned ? ' ' + planned + ' planned ' + (planned === 1 ? 'tour is' : 'tours are') + ' still in Tour Plans: delete ' + (planned === 1 ? 'it' : 'them') + ' from the sheet if you no longer want to go.' : '')),
        field('Reason (required)', why),
        h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          var r = why.value.trim();
          if (!r) { toast('Add a short reason so everyone knows why.', true); return; }
          submit(k, save(setCityStatus(c, true, r), c.name + ' rejected. Its homes are hidden.'));
        } }, 'Reject ' + c.name)));
  }
  // Where a builder stands once rejected cities are set aside: 'none' (every home is in a rejected city), 'some', or '' (nothing to flag).
  function builderCities(b) {
    var homes = state.data.homes.filter(function (x) { return builderFor(x) === b; });
    var out = { homes: homes, rejected: [], active: [], level: '' };
    homes.forEach(function (x) {
      var rc = rejectedCity(x), name = rc ? rc.name : (x.city || ''), list = rc ? out.rejected : out.active;
      if (name && list.indexOf(name) < 0) list.push(name);
    });
    var nRej = homes.filter(function (x) { return !!rejectedCity(x); }).length;
    out.level = !homes.length || !nRej ? '' : nRej === homes.length ? 'none' : 'some';
    out.nRej = nRej;
    return out;
  }
  function builderFor(x) {
    if (!state.data || !state.data.builders || !x || !x.builder) return null;
    var key = normKey(x.builder), list = state.data.builders.list, hit = null;
    list.forEach(function (b) { if (!hit && normKey(b.name) === key) hit = b; });
    list.forEach(function (b) { var k = normKey(b.name); if (!hit && key.length >= 4 && k.length >= 4 && (k.indexOf(key) === 0 || key.indexOf(k) === 0)) hit = b; });
    return hit;
  }
  function vetTag(b, label) {
    return h('span', { class: 'tag' + (b.vetting === 'Approved' ? ' active' : b.vetting === 'Concern' ? ' warn' : '') }, (label === undefined ? 'Builder: ' : label) + (b.vetting || 'Not rated'));
  }
  function shortText(t, n) { t = String(t || ''); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '...' : t; }
  function rawLink(cls, href, text, title) {
    var a = h('a', { class: cls }, text);
    a.setAttribute('href', href);
    if (/^https?:/i.test(href)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); }
    if (title) a.setAttribute('title', title);
    return a;
  }
  function homeLinkRow(x) {
    var out = [], https = function (u) { return /^https:\/\//i.test(String(u || '').trim()); };
    if (https(x.url)) out.push(rawLink('btn small', String(x.url).trim(), 'Open listing'));
    if (https(x.redfin)) out.push(rawLink('btn ghost small', String(x.redfin).trim(), 'Redfin'));
    var where = String(x.salesAddr || x.address || '').trim();
    if (where) out.push(rawLink('btn ghost small', 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where), 'Directions', where));
    var digits = String(x.phone || '').replace(/[^0-9+]/g, '');
    if (/^\+?[0-9]{7,15}$/.test(digits)) out.push(rawLink('btn ghost small', 'tel:' + digits, 'Call' + (x.contact ? ' ' + x.contact.split(/\s+/)[0] : '')));
    var mail = String(x.email || '').trim();
    if (/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(mail)) out.push(rawLink('btn ghost small', 'mailto:' + mail, 'Email' + (x.contact ? ' ' + x.contact.split(/\s+/)[0] : '')));
    return out.length ? h('div', { class: 'chips linkrow' }, out) : null;
  }
  function builderBox(x) {
    var b = builderFor(x); if (!b) return null;
    return h('div', { class: 'builderbox' },
      h('div', { class: 'chips', style: 'gap:8px;align-items:center' }, h('strong', null, 'Builder: ' + b.name), vetTag(b, ''), h('a', { class: 'small', href: '#/builders/' + enc(b.name) }, 'Open the builder page')),
      b.ratings ? h('div', { class: 'small' }, shortText(b.ratings, 200)) : null,
      b.ask ? h('div', { class: 'small' }, h('strong', null, 'Ask at the visit: '), b.ask) : null);
  }
  function buildPlans(rows) {
    var out = { has: false, head: [], list: [] };
    if (!rows) return out;
    out.head = rows.head || []; out.has = out.head.length > 0;
    rows.forEach(function (r) {
      if (!r['Home ID']) return;
      var st = String(r['Status'] || '').trim().toLowerCase();
      out.list.push({ row: r._row, id: r['Home ID'], date: parseDate(r['Planned date']), dateText: r['Planned date'] || '', time: String(r['Time'] || '').trim(),
        note: r['Note'] || '', rawStatus: String(r['Status'] || '').trim(), status: st === 'done' ? 'Done' : (st === 'cancelled' || st === 'canceled') ? 'Cancelled' : 'Planned', by: r['Planned by'] || '' });
    });
    return out;
  }
  // Sheets hands a time back as "1:00:00 PM" (seconds) or, in some locales, "13:00:00". Accept all of them.
  function parseClock(t) {
    var m = String(t || '').replace(/\u00a0/g, ' ').trim().replace(/\s*(CT|CST|CDT|Central)\.?$/i, '').match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
    if (!m) return null;
    var hh = +m[1], mm = +m[2];
    if (m[3]) { if (hh < 1 || hh > 12) return null; hh = (hh % 12) + (/pm/i.test(m[3]) ? 12 : 0); }
    else if (hh > 23) return null;
    return mm > 59 ? null : { h: hh, m: mm };
  }
  function clockText(t) {
    var c = parseClock(t);
    return c ? ((c.h % 12) || 12) + ':' + pad(c.m, 2) + ' ' + (c.h >= 12 ? 'PM' : 'AM') : String(t || '');
  }
  function planStart(p) {
    if (!p.date) return null;
    var d = new Date(p.date.getTime()), c = parseClock(p.time);
    if (c) { d.setHours(c.h, c.m, 0, 0); return { start: d, timed: true }; }
    return { start: d, timed: false };
  }
  function planWhen(p) { return p.dateText + (p.time ? ' at ' + clockText(p.time) : ''); }
  function timeFromInput(v) {
    var c = parseClock(v);
    return c ? ((c.h % 12) || 12) + ':' + pad(c.m, 2) + ' ' + (c.h >= 12 ? 'PM' : 'AM') : '';
  }
  function ymd(d) { return d.getFullYear() + pad(d.getMonth() + 1, 2) + pad(d.getDate(), 2); }
  function ymdhms(d) { return ymd(d) + 'T' + pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + '00'; }
  function tourSlot(ps) {
    if (ps.timed) return { a: ymdhms(ps.start), b: ymdhms(new Date(ps.start.getTime() + 60 * 60000)), allDay: false };
    var next = new Date(ps.start.getTime()); next.setDate(next.getDate() + 1);
    return { a: ymd(ps.start), b: ymd(next), allDay: true };
  }
  function tourDetails(x, p) {
    return [[x.contact, x.phone].filter(Boolean).length ? 'Builder contact: ' + [x.contact, x.phone].filter(Boolean).join(', ') : '', p.note].filter(Boolean).join('\n');
  }
  // Every home in this search is in Tennessee, so tour times are Central time wherever the person is sitting.
  var TOUR_TZ = 'America/Chicago';
  function calendarLink(x, p) {
    var ps = planStart(p); if (!ps) return null;
    var slot = tourSlot(ps), loc = x.address || [x.community, x.city].filter(Boolean).join(', ');
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + enc('Tour: ' + homeName(x)) + '&dates=' + slot.a + '/' + slot.b +
      '&details=' + enc(tourDetails(x, p)) + '&location=' + enc(loc) + (slot.allDay ? '' : '&ctz=' + enc(TOUR_TZ));
  }
  function icsText(t) { return String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
  function icsEvent(x, p) {
    var ps = planStart(p); if (!ps) return [];
    var slot = tourSlot(ps), loc = x.address || [x.community, x.city].filter(Boolean).join(', ');
    return ['BEGIN:VEVENT', 'UID:tour-' + x.id + '-' + slot.a + '@runway', 'DTSTAMP:' + ymdhms(new Date()),
      slot.allDay ? 'DTSTART;VALUE=DATE:' + slot.a : 'DTSTART;TZID=' + TOUR_TZ + ':' + slot.a, slot.allDay ? 'DTEND;VALUE=DATE:' + slot.b : 'DTEND;TZID=' + TOUR_TZ + ':' + slot.b,
      'SUMMARY:' + icsText('Tour: ' + homeName(x)), 'LOCATION:' + icsText(loc), 'DESCRIPTION:' + icsText(tourDetails(x, p)), 'END:VEVENT'];
  }
  function saveIcs(events, filename) {
    if (!events.length) { toast('Nothing to put in a calendar file.', true); return; }
    var lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Runway//Tour//EN'].concat(events, ['END:VCALENDAR']);
    try {
      var url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
      var a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    } catch (e) { toast('Could not create the calendar file on this device.', true); }
  }
  function downloadIcs(x, p) { saveIcs(icsEvent(x, p), 'tour-' + x.id + '.ics'); }
  function plannedFor(id) {
    return state.data.plans.list.filter(function (p) { return p.id === id && p.status === 'Planned'; }).sort(function (a, b) { return (a.date ? a.date.getTime() : 0) - (b.date ? b.date.getTime() : 0); });
  }
  function nextPlan(id) {
    var today = startOfToday(), up = plannedFor(id).filter(function (p) { return p.date && p.date >= today; });
    return up[0] || null;
  }
  function buildChecks(rows) {
    var out = { has: false, head: [], map: {} };
    if (!rows) return out;
    out.head = rows.head || []; out.has = out.head.length > 0;
    rows.forEach(function (r) {
      if (r['Home ID'] && r['Req ID']) out.map[r['Home ID'] + '|' + r['Req ID']] = { row: r._row, result: r['Result'] || '', note: r['Note'] || '', by: r['Checked by'] || '', on: r['Checked on'] || '' };
    });
    return out;
  }
  function normKey(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function tourValue(tour, fieldName) {
    if (!tour || !fieldName) return '';
    var fk = normKey(fieldName), keys = Object.keys(tour);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === '_row') continue;
      var kk = normKey(keys[i]);
      if (kk === fk || (fk.length >= 6 && kk.indexOf(fk) === 0) || (kk.length >= 6 && fk.indexOf(kk) === 0)) { if (tour[keys[i]] !== '') return tour[keys[i]]; }
    }
    return '';
  }
  function reqStatus(x, q) {
    var c = state.data.checks.map[x.id + '|' + q.id];
    var ex = c && /^(yes|no)$/i.test(c.result) ? (c.result.toLowerCase() === 'yes' ? 'Yes' : 'No') : '';
    var tv = tourValue(x.tour, q.tourField), tl = tv.trim().toLowerCase(), derived = '';
    if (tl === 'yes' || tl === 'no') derived = ((tl === 'yes') !== (q.meetsWhen === 'No')) ? 'Yes' : 'No';
    var base = { hint: derived ? '' : tv, note: c ? c.note : '', existing: c || null };
    if (ex && derived && ex !== derived) {
      // A hand check and a tour answer disagree: the newer one wins. With no date to compare, show the conflict.
      var vd = x.tour ? parseDate(x.tour['Visit Date']) : null, on = c ? parseDate(c.on) : null;
      if (vd && on) {
        // Same day: there is no way to tell which came last, so flag it rather than guess.
        if (on.getTime() === vd.getTime()) return { result: 'Conflict', source: 'conflict', hint: '', note: base.note, existing: c, manual: ex, tourResult: derived, sameDay: true };
        if (on > vd) return { result: ex, source: 'checked', hint: base.hint, note: base.note, existing: c };
        return { result: derived, source: 'tour', hint: '', note: base.note, existing: c, replaced: ex };
      }
      return { result: 'Conflict', source: 'conflict', hint: '', note: base.note, existing: c, manual: ex, tourResult: derived };
    }
    return { result: ex || derived || 'Unknown', source: ex ? 'checked' : derived ? 'tour' : 'none', hint: base.hint, note: base.note, existing: c || null };
  }
  function latestTour(rows) {
    var best = null;
    rows.forEach(function (r) {
      var d = parseDate(r['Visit Date']), bd = best ? parseDate(best['Visit Date']) : null;
      if (!best || (d && (!bd || d >= bd)) || (!d && !bd && r._row > best._row)) best = r;
    });
    return best;
  }
  function visitsNewestFirst(rows) {
    return rows.slice().sort(function (a, b) {
      var da = parseDate(a['Visit Date']), db = parseDate(b['Visit Date']);
      return ((db ? db.getTime() : 0) - (da ? da.getTime() : 0)) || (b._row - a._row);
    });
  }
  // A Visit Date in the future is a planned visit, not a tour, so it must not count as toured.
  function visitedOnly(v) {
    var t = String(v || '').trim(); if (!t) return '';
    var d = parseDate(t);
    return d && d.getTime() > startOfToday().getTime() + 86399999 ? '' : t;
  }
  function buildHomes(t) {
    var tours = groupBy(t.tours, 'Home ID');
    var contacts = groupBy(t.contacts, 'Home ID');
    return t.listing.filter(function (r) { return r['Home ID']; }).map(function (r) {
      var id = r['Home ID'];
      return {
        id: id, row: r._row, added: String(r['Timestamp'] || '').trim().split(' ')[0], beds: r['Bedrooms'] || '', baths: r['Baths'] || '', garage: r['Garage'] || '', builder: r['Builder'] || '', model: r['Model'] || '', community: r['Community'] || '', city: r['City'] || '',
        status: canonStatus(r['Status']), price: num(r['List Price']), upgrade: num(r['Upgrade Price']), sqft: num(r['Sq Ft']),
        visit: visitedOnly(r['Visit Date']), reason: r['Rejected Reason'] || '', url: r['Listing URL'] || '', redfin: r['Redfin URL'] || '', salesAddr: r['Sales Center Address'] || '', email: r['Contact Email'] || '', address: r['Address'] || '',
        notes: r['Notes'] || '', contact: r['Contact'] || '', phone: r['Tel. #'] || '',
        tour: latestTour(tours[id] || []), visits: visitsNewestFirst(tours[id] || []), contacts: contacts[id] || []
      };
    });
  }
  function canonStatus(s) {
    var k = String(s || '').trim().toLowerCase();
    for (var i = 0; i < STATUS_ORDER.length; i++) if (STATUS_ORDER[i].toLowerCase() === k) return STATUS_ORDER[i];
    return String(s || '').trim() || 'Unknown';
  }
  function homeName(x) { return (x.builder + (x.model ? ': ' + x.model : '')).trim() || x.id; }


  function buildTasks(rows) {
    return rows.filter(function (r) { return r['Task ID'] || r['Title']; }).map(function (r) {
      var s = String(r['Status'] || '').trim().toLowerCase();
      return {
        id: r['Task ID'] || '', row: r._row, stream: r['Workstream'] || 'Other', title: r['Title'] || '',
        owner: r['Owner'] || '', due: parseDate(r['Due date']), dueText: r['Due date'] || '',
        status: s === 'done' ? 'Done' : s === 'in progress' ? 'In progress' : s === 'skipped' ? 'Skipped' : 'To do',
        notes: r['Notes'] || '', completedOn: r['Completed on'] || '', completedBy: r['Completed by'] || ''
      };
    });
  }
  function buildDecisions(rows) {
    return rows.filter(function (r) { return r['Decision ID'] || r['Decision']; }).map(function (r) {
      var s = String(r['Status'] || '').trim().toLowerCase();
      return {
        id: r['Decision ID'] || '', row: r._row, title: r['Decision'] || '', stream: r['Workstream'] || '',
        options: r['Options'] || '', owners: r['Owners'] || '', cfp: /^y/i.test(r['CFP input needed'] || ''),
        status: s === 'decided' ? 'Decided' : s === 'deferred' ? 'Deferred' : 'Open',
        decidedOn: r['Decided on'] || '', reasoning: r['Reasoning'] || '', loggedBy: r['Logged by'] || ''
      };
    });
  }

  function buildJournal(rows) {
    return rows.filter(function (r) { return r['Entry ID'] || r['Title']; }).map(function (r) {
      return { id: r['Entry ID'] || '', row: r._row, date: parseDate(r['Date']), dateText: r['Date'] || '', title: r['Title'] || '', detail: r['Detail'] || '', by: r['Logged by'] || '' };
    });
  }

  function fetchRole(file) {
    return api('https://www.googleapis.com/drive/v3/files/' + enc(file.id) + '?fields=name,capabilities(canEdit)&supportsAllDrives=true')
      .then(function (f) { file.name = f.name; return f.capabilities && f.capabilities.canEdit ? 'editor' : 'viewer'; })
      .catch(function (e) { if (e.status === 404) throw e; return 'unknown'; });
  }

  function loadHome() {
    var id = enc(state.sheet.id);
    return fetchRole(state.sheet).then(function (r) {
      state.role = r; saveStore(HOME_KEY, state.sheet);
      var ranges = Object.keys(TABS).map(function (k) { return 'ranges=' + enc("'" + TABS[k] + "'"); }).join('&');
      return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values:batchGet?' + ranges + '&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE');
    }).then(function (j) {
      var keys = Object.keys(TABS), by = {};
      (j.valueRanges || []).forEach(function (vr, i) { by[keys[i]] = table(vr.values); });
      return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + enc("'" + DOCS_TAB + "'") + '?valueRenderOption=FORMATTED_VALUE')
        .then(function (d) { by.docs = table(d.values); })
        .catch(function () { by.docs = null; })
        .then(function () {
          return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + enc("'Home Checks'") + '?valueRenderOption=FORMATTED_VALUE')
            .then(function (c) { by.checks = table(c.values); })
            .catch(function () { by.checks = null; });
        })
        .then(function () {
          return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + enc("'Tour Plans'") + '?valueRenderOption=FORMATTED_VALUE')
            .then(function (c) { by.plans = table(c.values); })
            .catch(function () { by.plans = null; });
        })
        .then(function () {
          return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + enc("'Builders'") + '?valueRenderOption=FORMATTED_VALUE')
            .then(function (c) { by.builders = table(c.values); })
            .catch(function () { by.builders = null; });
        })
        .then(function () {
          return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + enc("'Cities'") + '?valueRenderOption=FORMATTED_VALUE')
            .then(function (c) { by.cities = table(c.values); })
            .catch(function () { by.cities = null; });
        })
        .then(function () { return by; });
    }).then(function (by) {
      state.data = { homes: buildHomes(by), tours: by.tours || [], contacts: by.contacts || [], docs: by.docs, listingHead: (by.listing && by.listing.head) || [], docsHead: (by.docs && by.docs.head) || [], listingRows: by.listing || [], tourHead: (by.tours && by.tours.head) || [], checks: buildChecks(by.checks), plans: buildPlans(by.plans), builders: buildBuilders(by.builders), cities: buildCities(by.cities), contactsHead: (by.contacts && by.contacts.head) || [] };
    });
  }

  function loadPlan() {
    if (!state.plan) { state.planData = null; state.planError = null; return Promise.resolve(); }
    var id = enc(state.plan.id);
    state.planError = null;
    return fetchRole(state.plan).then(function (r) {
      state.planRole = r; saveStore(PLAN_KEY, state.plan);
      var keys = Object.keys(PLAN_TABS);
      var ranges = keys.map(function (k) { return 'ranges=' + enc("'" + PLAN_TABS[k] + "'"); }).join('&');
      return api('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values:batchGet?' + ranges + '&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE');
    }).then(function (j) {
      var keys = Object.keys(PLAN_TABS), by = {};
      (j.valueRanges || []).forEach(function (vr, i) { by[keys[i]] = table(vr.values); });
      var tasks = by.tasks || [], decisions = by.decisions || [];
      state.planData = {
        tasks: buildTasks(tasks), decisions: buildDecisions(decisions),
        streams: (by.streams || []).map(function (r) { return r['Workstream']; }).filter(Boolean),
        journal: [], hasJournal: false,
        heads: { tasks: tasks.head || [], decisions: decisions.head || [], journal: [] }
      };
      state.planData.links = [];
      return api(sheetsBase() + '/values/' + enc("'Journal'") + '?valueRenderOption=FORMATTED_VALUE').then(function (j) {
        var rows = table(j.values);
        state.planData.journal = buildJournal(rows); state.planData.heads.journal = rows.head || [];
        state.planData.hasJournal = !!(rows.head && rows.head.length);
      }).catch(function () { state.planData.journal = []; state.planData.hasJournal = false; })
      .then(function () {
        return api(sheetsBase() + '/values/' + enc("'Links'") + '?valueRenderOption=FORMATTED_VALUE').then(function (j) {
          state.planData.links = table(j.values).map(function (r) { return { name: r['Name'] || '', url: r['URL'] || '', group: r['Group'] || '', field: r['Prefill field'] || '' }; });
        }).catch(function () { state.planData.links = []; });
      }).then(function () {
        state.planData.requirements = []; state.planData.hasRequirements = false;
        return api(sheetsBase() + '/values/' + enc("'Requirements'") + '?valueRenderOption=FORMATTED_VALUE').then(function (j) {
          var rows = table(j.values);
          state.planData.hasRequirements = !!(rows.head && rows.head.length);
          state.planData.requirements = rows.map(function (r) {
            return { section: r['Section'] || 'Other', group: r['Group'] || '', text: r['Requirement'] || '', detail: r['Detail'] || '',
              tracked: trackedKind(r['Where it is tracked']), trackedText: r['Where it is tracked'] || '', priority: r['Priority'] || '',
              id: r['Req ID'] || r['Requirement'] || '', tourField: r['Tour field'] || '', meetsWhen: /^no/i.test(r['Meets when'] || '') ? 'No' : 'Yes' };
          }).filter(function (q) { return q.text; });
        }).catch(function () { state.planData.requirements = []; state.planData.hasRequirements = false; });
      });
    }).catch(function (e) { state.planData = null; state.planError = explain(e); });
  }

  function loadAll() {
    state.busy = true; state.error = null; render();
    var p = Promise.resolve();
    if (!state.user) p = api('https://www.googleapis.com/oauth2/v3/userinfo').then(function (u) { state.user = u; });
    if (state.sheet) p = p.then(loadHome);
    return p.then(loadPlan)
      .then(function () { state.loadedAt = new Date(); })
      .catch(function (e) { state.error = explain(e); })
      .then(function () { state.busy = false; render(); });
  }

  /* ---------- writing to the planning sheet (editors only; Google enforces this) ---------- */
  function who() { return (state.user && (state.user.given_name || state.user.email)) || ''; }
  function canEditPlan() { return state.planRole === 'editor'; }
  function sheetsBase() { return 'https://sheets.googleapis.com/v4/spreadsheets/' + enc(state.plan.id); }
  function readCell(tab, a1) {
    return api(sheetsBase() + '/values/' + enc("'" + tab + "'!" + a1)).then(function (j) { return j.values && j.values[0] ? String(j.values[0][0]) : ''; });
  }
  function writeCells(data) {
    return api(sheetsBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data: data } });
  }
  function appendRow(tab, values) {
    return api(sheetsBase() + '/values/' + enc("'" + tab + "'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS', { method: 'POST', body: { values: [values] } });
  }
  function guardRow(tab, head, idName, id, row) {
    var i = head.indexOf(idName);
    if (i < 0 || !id) return Promise.resolve();
    return readCell(tab, colLetter(i) + row).then(function (v) {
      if (v !== id) throw new Error('The sheet changed since it was loaded. Runway refreshed it. Please try again.');
    });
  }
  function cell(tab, head, name, row, value) {
    var i = head.indexOf(name);
    return i < 0 ? null : { range: "'" + tab + "'!" + colLetter(i) + row, values: [[safeText(value)]] };
  }
  function rowLoose(head, obj) {
    var cut = head.indexOf(''); var cols = cut >= 0 ? head.slice(0, cut) : head;
    var map = {}; Object.keys(obj).forEach(function (k) { map[normKey(k)] = obj[k]; });
    return cols.map(function (k) { var v = map[normKey(k)]; return v === undefined ? '' : safeText(v); });
  }
  function rowFrom(head, obj) { return head.map(function (k) { return obj[k] === undefined ? '' : safeText(obj[k]); }); }
  function nextId(items, prefix) {
    var max = 0;
    items.forEach(function (x) { var m = String(x.id).match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
    return prefix + '-' + pad(max + 1, 3);
  }

  function setTaskStatus(t, status) {
    var head = state.planData.heads.tasks;
    if (head.indexOf('Status') < 0) return Promise.reject(new Error('The Tasks tab needs a Status column.'));
    var done = status === 'Done';
    var data = [cell('Tasks', head, 'Status', t.row, status),
      cell('Tasks', head, 'Completed on', t.row, done ? todayText() : ''),
      cell('Tasks', head, 'Completed by', t.row, done ? who() : '')].filter(Boolean);
    return guardRow('Tasks', head, 'Task ID', t.id, t.row).then(function () { return writeCells(data); }).then(function () {
      t.status = status; t.completedOn = done ? todayText() : ''; t.completedBy = done ? who() : '';
    });
  }
  function addTask(f) {
    var P = state.planData;
    var obj = { 'Task ID': nextId(P.tasks, 'T'), 'Workstream': f.stream, 'Title': f.title, 'Owner': f.owner, 'Due date': isoToUs(f.due), 'Status': 'To do', 'Notes': f.notes };
    return appendRow('Tasks', rowFrom(P.heads.tasks, obj)).then(loadPlan);
  }
  function addDecision(f) {
    var P = state.planData;
    var obj = { 'Decision ID': nextId(P.decisions, 'D'), 'Decision': f.title, 'Workstream': f.stream, 'Options': f.options, 'Owners': f.owners, 'CFP input needed': f.cfp, 'Status': 'Open', 'Logged by': who() };
    return appendRow('Decisions', rowFrom(P.heads.decisions, obj)).then(loadPlan);
  }
  function canEditHome() { return state.role === 'editor'; }
  function homeBase() { return 'https://sheets.googleapis.com/v4/spreadsheets/' + enc(state.sheet.id); }
  function splitReasons(text) {
    return String(text || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
  }
  // Rejection reason for the card. "Other (explain in Notes)" is replaced by the note written with it, when there is one.
  function reasonText(x) {
    var r = String(x.reason || '').trim();
    if (!r) return '';
    var m = String(x.notes || '').match(/Other: ([^;]+)/);
    return m ? splitReasons(r).map(function (p) { return p === OTHER_REASON ? m[1].trim() : p; }).join(', ') : r;
  }
  function setHomeStatus(x, status, reasons, syncTour, otherNote) {
    var head = state.data.listingHead, iS = head.indexOf('Status'), iId = head.indexOf('Home ID'), iR = head.indexOf('Rejected Reason');
    if (iS < 0 || iId < 0) return Promise.reject(new Error('The Home Listing tab needs Status and Home ID columns.'));
    if (STATUS_ORDER.indexOf(status) < 0) return Promise.reject(new Error('Choose one of the standard statuses.'));
    var rejected = status === 'Rejected';
    reasons = rejected ? (reasons || []) : [];
    if (rejected && !reasons.length) return Promise.reject(new Error('Pick at least one reason for the rejection.'));
    if (reasons.some(function (r) { return REASONS.indexOf(r) < 0; })) return Promise.reject(new Error('Choose reasons from the list.'));
    var reasonText = reasons.join(', ');
    var newNotes = null;
    var tour = syncTour ? x.tour : null, th = state.data.tourHead || [];
    var iD = th.indexOf('Decision'), iTid = th.indexOf('Home ID');
    if (tour && (iD < 0 || iTid < 0)) return Promise.reject(new Error('The Home Tour Notes tab needs Decision and Home ID columns.'));
    function guard(tab, colIndex, row, id) {
      return api(homeBase() + '/values/' + enc("'" + tab + "'!" + colLetter(colIndex) + row)).then(function (j) {
        var v = j.values && j.values[0] ? String(j.values[0][0]).trim() : '';
        if (v !== id) throw new Error('The sheet changed since it was loaded. Runway refreshed it. Please try again.');
      });
    }
    return guard('Home Listing', iId, x.row, x.id).then(function () {
      return tour ? guard('Home Tour Notes', iTid, tour._row, x.id) : null;
    }).then(function () {
      var data = [{ range: "'Home Listing'!" + colLetter(iS) + x.row, values: [[safeText(status)]] }];
      if (iR >= 0) data.push({ range: "'Home Listing'!" + colLetter(iR) + x.row, values: [[safeText(reasonText)]] });
      if (otherNote && rejected && reasons.indexOf(OTHER_REASON) >= 0 && head.indexOf('Notes') >= 0) {
        newNotes = (x.notes ? x.notes + '; ' : '') + 'Other: ' + otherNote;
        data.push({ range: "'Home Listing'!" + colLetter(head.indexOf('Notes')) + x.row, values: [[safeText(newNotes)]] });
      }
      if (tour) data.push({ range: "'Home Tour Notes'!" + colLetter(iD) + tour._row, values: [[safeText(status)]] });
      return api(homeBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data: data } });
    }).then(function () {
      x.status = status;
      if (newNotes !== null) x.notes = newNotes;
      if (iR >= 0) x.reason = reasonText;
      if (tour) tour['Decision'] = status;
    });
  }
  function guardCell(tab, colIndex, row, expected) {
    return api(homeBase() + '/values/' + enc("'" + tab + "'!" + colLetter(colIndex) + row)).then(function (j) {
      var v = j.values && j.values[0] ? String(j.values[0][0]).trim() : '';
      if (v !== expected) throw new Error('The sheet changed since it was loaded. Runway refreshed it. Please try again.');
    });
  }
  function setCheck(x, q, result) {
    var checks = state.data.checks, head = checks.head;
    if (!checks.has) return Promise.reject(new Error('Add a Home Checks tab to the home-search sheet to save checks.'));
    var iH = head.indexOf('Home ID'), iQ = head.indexOf('Req ID');
    if (iH < 0 || iQ < 0 || head.indexOf('Result') < 0) return Promise.reject(new Error('The Home Checks tab needs Home ID, Req ID and Result columns.'));
    var key = x.id + '|' + q.id, ex = checks.map[key], by = who(), on = todayText();
    if (ex) {
      var cells = [['Result', result], ['Checked by', result ? by : ''], ['Checked on', result ? on : '']].map(function (p) {
        var i = head.indexOf(p[0]); return i < 0 ? null : { range: "'Home Checks'!" + colLetter(i) + ex.row, values: [[safeText(p[1])]] };
      }).filter(Boolean);
      return guardCell('Home Checks', iH, ex.row, x.id).then(function () { return guardCell('Home Checks', iQ, ex.row, q.id); }).then(function () {
        return api(homeBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data: cells } });
      }).then(function () { ex.result = result; ex.by = result ? by : ''; ex.on = result ? on : ''; });
    }
    if (!result) return Promise.resolve();
    var obj = { 'Home ID': x.id, 'Req ID': q.id, 'Requirement': q.text, 'Result': result, 'Note': '', 'Checked by': by, 'Checked on': on };
    return api(homeBase() + '/values/' + enc("'Home Checks'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowFrom(head, obj)] } }).then(loadHome);
  }
  function stamp() {
    var d = new Date();
    return d.toLocaleDateString('en-US') + ' ' + d.getHours() + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2);
  }
  function commonValue(rows, key) {
    var n = {}, best = '', bestN = 0;
    rows.forEach(function (r) { var v = r[key]; if (v) { n[v] = (n[v] || 0) + 1; if (n[v] > bestN) { best = v; bestN = n[v]; } } });
    return best;
  }
  function addHome(f) {
    var head = state.data.listingHead, d = state.data;
    if (head.indexOf('Home ID') < 0 || head.indexOf('Status') < 0) return Promise.reject(new Error('The Home Listing tab needs Home ID and Status columns.'));
    var key = function (b, m, c) { return [b, m, c].map(function (t) { return String(t || '').trim().toLowerCase(); }).join('|'); };
    if (d.homes.some(function (x) { return key(x.builder, x.model, x.community) === key(f.builder, f.model, f.community); })) return Promise.reject(new Error('That home is already in the list.'));
    if (f.url && d.homes.some(function (x) { return x.url && x.url.trim() === f.url; })) return Promise.reject(new Error('A home with that listing link is already in the list.'));
    var id = nextId(d.homes, 'HOME');
    var obj = { 'Timestamp': stamp(), 'Status': f.status, 'City': f.city, 'Community': f.community, 'Builder': f.builder, 'Model': f.model,
      'Style': f.style, 'Address': f.address, 'List Price': f.price, 'Upgrade Price': f.upgrade, 'Bedrooms': f.beds, 'Baths': f.baths, 'Sq Ft': f.sqft,
      'Garage': f.garage, 'Listing URL': f.url, 'Contact': f.contact, 'Tel. #': f.phone, 'Notes': f.notes, 'Logged by': who(), 'Home ID': id };
    return api(homeBase() + '/values/' + enc("'Home Listing'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowFrom(head, obj)] } }).then(loadHome).then(function () {
        var formsInUse = state.planData && (state.planData.links || []).some(function (l) { return /housing/i.test(l.group) && formUrl(l.url); });
        state.notice = formsInUse ? 'Added ' + id + '. To log tours or contacts for it with the Forms, add "' + id + ' ' + (f.builder + ': ' + f.model) + '" to the "Which home?" dropdown in the Tour and Contact Forms. The Log a tour and Log a contact buttons need that option too.'
          : 'Added ' + id + '.';
      });
  }
  function addContact(x, f) {
    var head = state.data.contactsHead;
    if (!head.length) return Promise.reject(new Error('The Contacts Log tab was not found.'));
    var obj = { 'Timestamp': stamp(), 'Contact Name': f.name, 'Builder': x.builder, 'Community': x.community, 'Date': isoToUs(f.date) || todayText(),
      'Channel': f.channel, 'Direction': f.direction, 'Subject': f.subject, 'Summary': f.summary, 'Documents / Links Reference': f.link,
      'Action Required': f.action, 'Action Notes': f.actionNotes, 'Which Home?': homeFormLabel(x), 'Logged by': who(), 'Next action': f.next, 'Due date': isoToUs(f.due) };
    return api(homeBase() + '/values/' + enc("'Contacts Log'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowLoose(head, obj)] } }).then(loadHome);
  }
  function addTourRow(x, f) {
    var head = state.data.tourHead;
    if (!head.length) return Promise.reject(new Error('The Home Tour Notes tab was not found.'));
    var date = isoToUs(f.date);
    var again = (state.data.tours || []).some(function (r) { return r['Home ID'] === x.id && String(r['Visit Date'] || '').trim() === date; });
    if (again) return Promise.reject(new Error('A tour of this home on that date is already logged.'));
    var obj = { 'Timestamp': stamp(), 'Home Identification': (x.builder + (x.model ? ' - ' + x.model : '')).trim(), 'Community': x.community, 'Visit Date': date,
      'Address': x.address, 'Which home?': homeFormLabel(x), 'Logged by': who() };
    f.answers.forEach(function (a) { if (a.value) obj[a.header] = a.value; });
    return api(homeBase() + '/values/' + enc("'Home Tour Notes'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowLoose(head, obj)] } }).then(loadHome).then(function () {
        var done = state.data.plans.list.filter(function (p) { return p.id === x.id && p.status === 'Planned' && p.dateText === date; });
        var closePlans = done.reduce(function (chain, p) { return chain.then(function () { return setPlanStatus(p, 'Done'); }).catch(function () { return null; }); }, Promise.resolve());
        return closePlans.then(function () {
          if (!f.syncStatus) return null;
          var fresh = state.data.homes.filter(function (hm) { return hm.id === x.id; })[0];
          return fresh ? setHomeStatus(fresh, f.decision, f.reasons, false, f.otherNote) : null;
        });
      });
  }
  function setHomeNotes(x, text) {
    var head = state.data.listingHead, iN = head.indexOf('Notes'), iId = head.indexOf('Home ID');
    if (iN < 0 || iId < 0) return Promise.reject(new Error('The Home Listing tab needs Notes and Home ID columns.'));
    return guardCell('Home Listing', iId, x.row, x.id).then(function () {
      return api(homeBase() + '/values/' + enc("'Home Listing'!" + colLetter(iN) + x.row));
    }).then(function (j) {
      var cur = j.values && j.values[0] ? String(j.values[0][0]) : '';
      if (cur.trim() !== String(x.notes || '').trim()) throw new Error('The sheet changed since it was loaded. Runway refreshed it. Please try again.');
      return api(homeBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED',
        data: [{ range: "'Home Listing'!" + colLetter(iN) + x.row, values: [[safeText(text)]] }] } });
    }).then(function () { x.notes = text; });
  }
  function driveIdFrom(url) {
    var m = String(url).match(/\/d\/([A-Za-z0-9_-]{15,})/) || String(url).match(/[?&]id=([A-Za-z0-9_-]{15,})/);
    return m ? m[1] : '';
  }
  function addDocument(f) {
    var head = state.data.docsHead;
    var obj = { 'Title': f.title, 'URL': f.url, 'Drive file ID': driveIdFrom(f.url), 'Workstream': f.stream, 'Home ID': f.homeId, 'Owner': f.owner,
      'Sensitivity': f.sensitivity, 'Added by': who(), 'Added on': todayText(), 'Review date': isoToUs(f.review), 'Type': f.type, 'Notes': f.notes };
    return api(homeBase() + '/values/' + enc("'Documents & Links'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowFrom(head, obj)] } }).then(loadHome);
  }
  function addPlan(x, f) {
    var plans = state.data.plans, head = plans.head;
    if (!plans.has) return Promise.reject(new Error('Add a Tour Plans tab to the home-search sheet to save planned tours.'));
    var date = isoToUs(f.date);
    if (plannedFor(x.id).some(function (p) { return p.dateText === date; })) return Promise.reject(new Error('A tour is already planned for this home on that date.'));
    var obj = { 'Home ID': x.id, 'Planned date': date, 'Time': f.time, 'Note': f.note, 'Status': 'Planned', 'Planned by': who(), 'Planned on': todayText() };
    return api(homeBase() + '/values/' + enc("'Tour Plans'!A1") + ':append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS',
      { method: 'POST', body: { values: [rowLoose(head, obj)] } }).then(loadHome);
  }
  function setPlanStatus(p, status) {
    var head = state.data.plans.head, iS = head.indexOf('Status'), iH = head.indexOf('Home ID');
    if (iS < 0 || iH < 0) return Promise.reject(new Error('The Tour Plans tab needs Home ID and Status columns.'));
    return guardCell('Tour Plans', iH, p.row, p.id).then(function () {
      return api(homeBase() + '/values:batchUpdate', { method: 'POST', body: { valueInputOption: 'USER_ENTERED',
        data: [{ range: "'Tour Plans'!" + colLetter(iS) + p.row, values: [[status]] }] } });
    }).then(function () { p.status = status; });
  }
  function addJournal(f) {
    var P = state.planData;
    var obj = { 'Entry ID': nextId(P.journal, 'J'), 'Date': isoToUs(f.date) || todayText(), 'Title': f.title, 'Detail': f.detail, 'Logged by': who() };
    return appendRow('Journal', rowFrom(P.heads.journal, obj)).then(loadPlan);
  }
  function markDecided(d, reasoning) {
    var head = state.planData.heads.decisions;
    var data = [cell('Decisions', head, 'Status', d.row, 'Decided'), cell('Decisions', head, 'Decided on', d.row, todayText()),
      cell('Decisions', head, 'Reasoning', d.row, reasoning)].filter(Boolean);
    return guardRow('Decisions', head, 'Decision ID', d.id, d.row).then(function () { return writeCells(data); }).then(function () {
      d.status = 'Decided'; d.decidedOn = todayText(); d.reasoning = reasoning;
    });
  }
  var toastTimer = null;
  function toast(text, bad) {
    var el = document.getElementById('toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.className = 'toast' + (bad ? ' bad' : ''); el.textContent = text; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { el.hidden = true; }, 4500);
  }
  // Typed text in the add forms survives a redraw (drafts), and forms keep their open state.
  function loadDrafts() {
    try { var d = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}'); return d && typeof d === 'object' ? d : {}; } catch (e) { return {}; }
  }
  function persistDrafts() {
    try {
      var kept = {};
      Object.keys(state.drafts).forEach(function (k) { if (k.indexOf('tour-') === 0 && state.drafts[k] !== '') kept[k] = state.drafts[k]; });
      if (Object.keys(kept).length) localStorage.setItem(DRAFT_KEY, JSON.stringify(kept)); else localStorage.removeItem(DRAFT_KEY);
    } catch (e) { /* storage unavailable */ }
  }
  function setDraft(k, v) { state.drafts[k] = v; if (k.indexOf('tour-') === 0) persistDrafts(); }
  function keep(form, name, el) {
    var k = form + '.' + name;
    if (state.drafts[k] !== undefined) el.value = state.drafts[k];
    el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { setDraft(k, el.value); });
    return el;
  }
  function clearDraft(form) {
    Object.keys(state.drafts).forEach(function (k) { if (k.indexOf(form + '.') === 0) delete state.drafts[k]; });
    persistDrafts();
  }
  function formAttrs(form, openByDefault, cls) {
    var open = state.openForms[form] === undefined ? !!openByDefault : state.openForms[form];
    return { class: cls || 'card addform', open: open ? true : null, ontoggle: function (e) { state.openForms[form] = e.target.open; } };
  }
  function submit(form, p, after) {
    return p.then(function (ok) { if (ok) { clearDraft(form); if (after) after(); render(); } });
  }
  function save(promise, okText) {
    state.saving = true; render();
    return promise.then(function () { state.saving = false; toast(okText); render(); return true; })
      .catch(function (e) {
        state.saving = false;
        var msg = e && e.message ? e.message : 'Could not save.';
        if (/changed since/.test(msg)) loadAll().then(function () { toast(msg, true); }); else { toast(msg, true); render(); }
        return false;
      });
  }

  /* ---------- actions ---------- */
  function doSignIn(prompt) {
    state.error = null;
    return requestToken(prompt || '').then(function () {
      state.needSignIn = false;
      if (state.sheet) return loadAll();
      render();
    }).catch(function (e) { state.error = { title: 'Sign-in did not finish', body: e.message }; render(); });
  }
  function choose(title, key, setter) {
    pickSheet(title).then(function (s) {
      if (!s) return;
      setter(s); saveStore(key, s);
      return loadAll();
    }).catch(function (e) { state.error = explain(e); render(); });
  }
  function doPick() { choose('Choose your home-search sheet', HOME_KEY, function (s) { state.sheet = s; state.data = null; }); }
  function doPickPlan() { choose('Choose your Runway planning sheet', PLAN_KEY, function (s) { state.plan = s; state.planData = null; state.planRole = null; }); }
  function doSignOut() {
    var t = state.token;
    state.drafts = {}; persistDrafts(); state.token = null; state.expires = 0; state.user = null; state.data = null; state.planData = null;
    state.role = null; state.planRole = null; state.needSignIn = true; state.error = null; state.planError = null;
    try { if (t && window.google && google.accounts) google.accounts.oauth2.revoke(t, function () {}); } catch (e) { /* ignore */ }
    render();
  }

  function tagFor(status) { return h('span', { class: 'tag' + (status === 'Active' ? ' active' : status === 'To tour' ? ' warn' : '') }, status); }

  /* ---------- views ---------- */
  function connectCard(what) {
    return h('section', { class: 'card stack' },
      h('h2', null, 'Connect the Runway planning sheet'),
      h('p', { class: 'muted' }, what + ' live in a separate planning sheet. Choose it once and Runway remembers it on this device.'),
      h('button', { class: 'btn', type: 'button', onclick: doPickPlan, style: 'align-self:flex-start' }, 'Choose planning sheet'));
  }
  function formUrl(u) {
    try {
      var x = new URL(u);
      var ok = x.protocol === 'https:' && ((x.hostname === 'docs.google.com' && x.pathname.indexOf('/forms/') === 0) || x.hostname === 'forms.gle');
      return ok ? x.href : null;
    } catch (e) { return null; }
  }
  // Links between the Housing page and its companions, so each is one tap from the others.
  function subnav(head, cur) {
    var items = [['housing', 'Housing'], ['builders', 'Builders'], ['cities', 'Cities'], ['compare', 'Compare homes']];
    head.appendChild(h('nav', { class: 'chips subnav', 'aria-label': 'Housing pages', style: 'margin-top:10px' }, items.map(function (it) {
      return h('a', { class: 'btn small' + (it[0] === cur ? '' : ' ghost'), href: '#/' + it[0], 'aria-current': it[0] === cur ? 'page' : null }, it[1]);
    })));
    return head;
  }
  function pageHead(title, lede) { return h('div', null, h('h1', null, title), lede ? h('p', { class: 'lede' }, lede) : null); }
  function planProblem() {
    if (!state.plan) return null;
    var e = state.planError; if (!e) return null;
    return h('div', { class: 'alert', role: 'alert' }, h('strong', null, e.title), h('span', null, e.body),
      e.action === 'pick' ? h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn small', type: 'button', onclick: doPickPlan }, 'Choose planning sheet')) : null);
  }
  function bar(done, total) {
    var wrap = h('div', { class: 'meter', role: 'img', 'aria-label': done + ' of ' + total + ' done' }, h('i', null));
    wrap.firstChild.style.width = (total ? Math.round(done / total * 100) : 0) + '%';
    return wrap;
  }
  function dueTag(t) {
    if (!t.due || t.status === 'Done' || t.status === 'Skipped') return null;
    return t.due < startOfToday() ? h('span', { class: 'tag warn' }, 'Overdue') : null;
  }
  function openTasksSorted(tasks) {
    return tasks.filter(function (t) { return t.status !== 'Done' && t.status !== 'Skipped'; }).sort(function (a, b) {
      return (a.due ? a.due.getTime() : 9e15) - (b.due ? b.due.getTime() : 9e15);
    });
  }

  function viewOverview() {
    var d = state.data, homes = d.homes, P = state.planData;
    var target = new Date(C.TARGET_DATE + 'T00:00:00Z');
    var days = Math.ceil((target - Date.now()) / 864e5);
    var months = Math.max(0, Math.round(days / 30.44));
    var label = target.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    var counts = {};
    homes.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
    var statuses = Object.keys(counts).sort(function (a, b) {
      var ia = STATUS_ORDER.indexOf(a), ib = STATUS_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var active = homes.filter(function (x) { return x.status === 'Active'; });
    var toTour = homes.filter(function (x) { return x.status === 'To tour'; });
    var follow = d.contacts.filter(function (c) { return /^y/i.test(col(c, /^action required/i)); });

    var done = P ? P.tasks.filter(function (t) { return t.status === 'Done'; }).length : 0;
    var total = P ? P.tasks.length : 0;
    var nextUp = P ? openTasksSorted(P.tasks).slice(0, 5) : [];
    var openDecisions = P ? P.decisions.filter(function (x) { return x.status === 'Open'; }) : [];
    var latest = P && P.journal.length ? P.journal.slice().sort(function (a, b) { return (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0); })[0] : null;

    var hero = h('section', { class: 'card hero stack' },
      h('div', { class: 'small' }, 'Target date'),
      h('div', { class: 'big' }, label),
      h('div', null, days > 0 ? 'About ' + months + (months === 1 ? ' month' : ' months') + ' to go (' + days + ' days)' : 'The target date has arrived.'),
      P && total ? h('div', { class: 'stack', style: 'gap:6px' }, bar(done, total), h('div', { class: 'small' }, done + ' of ' + total + ' tasks done')) : null);

    var plan = !state.plan ? connectCard('Tasks and decisions')
      : state.planError ? planProblem()
      : h('div', { class: 'row' },
        h('section', { class: 'card col stack' }, h('h2', null, 'Next up'),
          nextUp.length ? h('ul', { class: 'list' }, nextUp.map(function (t) {
            return h('li', null, h('strong', null, t.title),
              h('div', { class: 'muted small' }, [t.stream, t.owner, t.dueText ? 'Due ' + t.dueText : ''].filter(Boolean).join(' | '), ' ', dueTag(t)));
          })) : h('p', { class: 'muted' }, 'Nothing open. Add tasks on the Tasks page.'),
          h('a', { class: 'btn ghost small', href: '#/tasks', style: 'align-self:flex-start' }, 'All tasks')),
        h('section', { class: 'card col stack' }, h('h2', null, 'Open decisions'),
          openDecisions.length ? h('ul', { class: 'list' }, openDecisions.map(function (x) {
            return h('li', null, h('strong', null, x.title),
              h('div', { class: 'muted small' }, [x.owners, x.cfp ? 'Needs CFP input' : ''].filter(Boolean).join(' | ')));
          })) : h('p', { class: 'muted' }, 'No open decisions.'),
          h('a', { class: 'btn ghost small', href: '#/decisions', style: 'align-self:flex-start' }, 'All decisions')));

    return h('div', { class: 'stack' },
      pageHead('Overview', 'Where things stand today.'),
      h('div', { class: 'row' },
        hero,
        h('section', { class: 'card col stack' },
          h('h2', null, 'Housing at a glance'),
          h('div', { class: 'chips' }, statuses.map(function (s) {
            return h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false', onclick: function () { state.filter = s; go('housing'); } }, s + ' (' + counts[s] + ')');
          })),
          homes.length ? null : h('p', { class: 'muted' }, 'No homes with a Home ID yet. Add IDs in the Home Listing tab.'),
          h('a', { class: 'btn ghost small', href: '#/housing', style: 'align-self:flex-start' }, 'See all homes'))),
      plan,
      upcomingToursCard(),
      h('div', { class: 'row' },
        h('section', { class: 'card col stack' },
          h('h2', null, 'Active candidates'),
          active.length ? h('ul', { class: 'list' }, active.map(function (x) {
            return h('li', null,
              h('div', { style: 'display:flex;justify-content:space-between;gap:12px' }, h('strong', null, homeName(x)), h('span', null, money(x.price))),
              h('div', { class: 'muted small' }, [x.community, x.city].filter(Boolean).join(', ')),
              h('div', { class: 'small' }, x.visit ? 'Toured ' + x.visit : 'Not toured yet'));
          })) : h('p', { class: 'muted' }, 'No homes marked Active.'),
          active.length > 1 ? h('a', { class: 'btn ghost small', href: '#/compare', style: 'align-self:flex-start' }, 'Compare these homes') : null),
        h('section', { class: 'card col stack' },
          h('h2', null, 'Homes to tour'),
          toTour.length ? h('ul', { class: 'list' }, toTour.map(function (x) {
            return h('li', null, h('strong', null, homeName(x)), h('div', { class: 'muted small' }, [x.community, x.city].filter(Boolean).join(', ')));
          })) : h('p', { class: 'muted' }, 'No homes waiting to be toured.'))),
      h('div', { class: 'row' },
        h('section', { class: 'card col stack' },
          h('h2', null, 'Open follow-ups'),
          follow.length ? h('ul', { class: 'list' }, follow.map(function (c) {
            return h('li', null,
              h('strong', null, col(c, /^next action/i) || c['Subject'] || 'Follow up'),
              h('div', { class: 'muted small' }, [c['Builder'], c['Contact Name']].filter(Boolean).join(', ')),
              col(c, /^due date/i) ? h('div', { class: 'small' }, 'Due ' + col(c, /^due date/i)) : null);
          })) : h('p', { class: 'muted' }, 'No follow-ups marked Yes in the Contacts Log.')),
        h('section', { class: 'card col stack' },
          h('h2', null, 'Latest journal entry'),
          latest ? h('div', { class: 'stack', style: 'gap:6px' }, h('strong', null, latest.title), h('div', { class: 'muted small' }, [latest.dateText, latest.by].filter(Boolean).join(' | ')),
            latest.detail ? h('p', null, latest.detail) : null, h('a', { class: 'btn ghost small', href: '#/journal', style: 'align-self:flex-start' }, 'Open the journal'))
          : h('p', { class: 'muted' }, 'No entries yet.'),
          !latest ? h('a', { class: 'btn ghost small', href: '#/journal', style: 'align-self:flex-start' }, 'Open the journal') : null))
    );
  }

  /* ----- Tasks ----- */
  function field(label, control) { return h('label', { class: 'fld' }, h('span', null, label), control); }
  function taskRow(t) {
    var done = t.status === 'Done';
    var box = h('input', {
      type: 'checkbox', checked: done ? true : null, disabled: (!canEditPlan() || state.saving) ? true : null,
      'aria-label': (done ? 'Mark not done: ' : 'Mark done: ') + t.title,
      onchange: function (e) { var on = e.target.checked; save(setTaskStatus(t, on ? 'Done' : 'To do'), on ? 'Marked done' : 'Marked not done'); }
    });
    return h('li', { class: 'task' + (done ? ' done' : '') },
      box,
      h('div', { class: 'tbody' },
        h('div', { class: 'ttitle' }, t.title),
        h('div', { class: 'muted small' }, [t.owner, t.dueText ? 'Due ' + t.dueText : '', t.status === 'In progress' ? 'In progress' : '', t.status === 'Skipped' ? 'Skipped' : '',
          done && t.completedOn ? 'Done ' + t.completedOn + (t.completedBy ? ' by ' + t.completedBy : '') : ''].filter(Boolean).join(' | '), ' ', dueTag(t)),
        t.notes ? h('div', { class: 'small' }, t.notes) : null));
  }
  function addTaskForm(P) {
    var title = keep('task', 'title', h('input', { type: 'text', maxlength: '200', placeholder: 'What needs doing' }));
    var stream = keep('task', 'stream', h('select', null, (P.streams.length ? P.streams : ['Other']).map(function (s) { return h('option', { value: s }, s); })));
    var owner = keep('task', 'owner', h('input', { type: 'text', list: 'owners', maxlength: '40' }));
    var owners = {}; P.tasks.forEach(function (t) { if (t.owner) owners[t.owner] = true; });
    var dl = h('datalist', { id: 'owners' }, Object.keys(owners).map(function (o) { return h('option', { value: o }); }));
    var due = keep('task', 'due', h('input', { type: 'date' }));
    var notes = keep('task', 'notes', h('input', { type: 'text', maxlength: '300' }));
    return h('details', formAttrs('task'), h('summary', null, 'Add a task'),
      h('div', { class: 'stack', style: 'margin-top:14px' },
        field('Task', title), field('Workstream', stream), field('Owner', owner), dl, field('Due date (optional)', due), field('Notes (optional)', notes),
        h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!title.value.trim()) { toast('Give the task a title.', true); return; }
          submit('task', save(addTask({ title: title.value.trim(), stream: stream.value, owner: owner.value.trim(), due: due.value, notes: notes.value.trim() }), 'Task added'));
        } }, 'Add task')));
  }
  function viewTasks() {
    var head = pageHead('Tasks', 'The checklist for the road ahead, grouped by workstream.');
    if (!state.plan) return h('div', { class: 'stack' }, head, connectCard('Tasks and decisions'));
    if (state.planError) return h('div', { class: 'stack' }, head, planProblem());
    var P = state.planData; if (!P) return h('div', { class: 'stack' }, head);
    var names = P.streams.slice();
    P.tasks.forEach(function (t) { if (names.indexOf(t.stream) < 0) names.push(t.stream); });
    if (names.indexOf(state.taskStream) < 0) state.taskStream = 'All';
    var chips = ['All'].concat(names).map(function (n) {
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.taskStream === n), onclick: function () { state.taskStream = n; render(); } }, n);
    });
    var sections = names.filter(function (n) { return state.taskStream === 'All' || state.taskStream === n; }).map(function (n) {
      var all = P.tasks.filter(function (t) { return t.stream === n; });
      var done = all.filter(function (t) { return t.status === 'Done'; }).length;
      var shown = all.filter(function (t) { return state.showDone || t.status !== 'Done'; }).sort(function (a, b) {
        return (a.due ? a.due.getTime() : 9e15) - (b.due ? b.due.getTime() : 9e15);
      });
      if (!all.length) return null;
      return h('section', { class: 'card stack' },
        h('div', { class: 'sechead' }, h('h2', null, n), h('span', { class: 'muted small' }, done + ' of ' + all.length + ' done')),
        bar(done, all.length),
        shown.length ? h('ul', { class: 'tasks' }, shown.map(taskRow)) : h('p', { class: 'muted' }, 'Everything here is done.'));
    });
    return h('div', { class: 'stack' }, head,
      canEditPlan() ? null : h('p', { class: 'muted small' }, 'You can see every task. Only people with edit access to the planning sheet can change them.'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by workstream' }, chips,
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.showDone), onclick: function () { state.showDone = !state.showDone; render(); } }, 'Show done')),
      sections,
      canEditPlan() ? addTaskForm(P) : null);
  }

  /* ----- Decisions ----- */
  function decisionCard(x) {
    var reason = h('textarea', { rows: '3', maxlength: '1000', placeholder: 'What was decided, and why' });
    return h('section', { class: 'card stack' },
      h('div', { class: 'sechead' }, h('h2', null, x.title),
        h('span', { class: 'tag' + (x.status === 'Open' ? ' warn' : x.status === 'Decided' ? ' active' : '') }, x.status)),
      h('div', { class: 'muted small' }, [x.stream, x.owners, x.cfp ? 'Needs CFP input' : ''].filter(Boolean).join(' | ')),
      x.options ? h('p', null, h('strong', null, 'Options: '), x.options) : null,
      x.status === 'Decided' ? h('p', null, h('strong', null, 'Decided' + (x.decidedOn ? ' ' + x.decidedOn : '') + ': '), x.reasoning || '') : null,
      x.status !== 'Decided' && canEditPlan() ? h('details', null, h('summary', null, 'Mark as decided'),
        h('div', { class: 'stack', style: 'margin-top:12px' }, field('Reasoning', reason),
          h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
            if (!reason.value.trim()) { toast('Add the reasoning first.', true); return; }
            save(markDecided(x, reason.value.trim()), 'Decision recorded');
          } }, 'Save decision'))) : null);
  }
  function addDecisionForm(P) {
    var title = keep('decision', 'title', h('input', { type: 'text', maxlength: '200' }));
    var stream = keep('decision', 'stream', h('select', null, (P.streams.length ? P.streams : ['Other']).map(function (s) { return h('option', { value: s }, s); })));
    var options = keep('decision', 'options', h('input', { type: 'text', maxlength: '400' }));
    var owners = keep('decision', 'owners', h('input', { type: 'text', maxlength: '80' }));
    var cfp = keep('decision', 'cfp', h('select', null, h('option', { value: 'No' }, 'No'), h('option', { value: 'Yes' }, 'Yes')));
    return h('details', formAttrs('decision'), h('summary', null, 'Add a decision'),
      h('div', { class: 'stack', style: 'margin-top:14px' },
        field('Decision', title), field('Workstream', stream), field('Options (optional)', options), field('Who decides', owners), field('Needs CFP input', cfp),
        h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!title.value.trim()) { toast('Give the decision a title.', true); return; }
          submit('decision', save(addDecision({ title: title.value.trim(), stream: stream.value, options: options.value.trim(), owners: owners.value.trim(), cfp: cfp.value }), 'Decision added'));
        } }, 'Add decision')));
  }
  function viewDecisions() {
    var head = pageHead('Decisions', 'What is still open, and what has been settled and why.');
    if (!state.plan) return h('div', { class: 'stack' }, head, connectCard('Tasks and decisions'));
    if (state.planError) return h('div', { class: 'stack' }, head, planProblem());
    var P = state.planData; if (!P) return h('div', { class: 'stack' }, head);
    var order = { Open: 0, Deferred: 1, Decided: 2 };
    var list = P.decisions.slice().sort(function (a, b) { return order[a.status] - order[b.status]; });
    return h('div', { class: 'stack' }, head,
      canEditPlan() ? null : h('p', { class: 'muted small' }, 'You can see every decision. Only people with edit access to the planning sheet can change them.'),
      list.length ? list.map(decisionCard) : h('p', { class: 'muted' }, 'No decisions yet.'),
      canEditPlan() ? addDecisionForm(P) : null);
  }

  function fact(label, value) {
    return value ? h('div', { class: 'kvp' }, h('dt', null, label), h('dd', null, value)) : null;
  }
  function homeFormLabel(x) { return x.id + ' ' + (x.builder + (x.model ? ': ' + x.model : '')).trim(); }
  function homeLinks(x) {
    if (effectiveRole() !== 'editor' || !state.planData) return [];
    return (state.planData.links || []).filter(function (k) {
      return /housing/i.test(k.group) && formUrl(k.url) && /^entry\.\d+$/.test(k.field.trim());
    }).map(function (l) {
      var u = new URL(formUrl(l.url));
      u.searchParams.set('usp', 'pp_url');
      u.searchParams.set(l.field.trim(), homeFormLabel(x));
      var label = /tour/i.test(l.name) ? 'Log a tour here' : /contact/i.test(l.name) ? 'Log a contact here' : (l.name || 'Open form') + ' for this home';
      return h('a', { class: 'btn small', href: u.href, target: '_blank', rel: 'noopener noreferrer' }, label);
    });
  }
  function addHomeForm() {
    var d = state.data;
    function txt(name, max, ph) { return keep('home', name, h('input', { type: 'text', maxlength: String(max || 80), placeholder: ph || '' })); }
    function numInput(name, ph) { return keep('home', name, h('input', { type: 'number', min: '0', step: 'any', inputmode: 'decimal', placeholder: ph || '' })); }
    var builder = txt('builder', 60), model = txt('model', 80), community = txt('community', 80), address = txt('address', 120), contact = txt('contact', 60), phone = txt('phone', 30), notes = txt('notes', 400);
    var cities = {}; d.homes.forEach(function (x) { if (x.city) cities[x.city] = true; });
    var city = keep('home', 'city', h('input', { type: 'text', list: 'home-cities', maxlength: '40' }));
    var cl = h('datalist', { id: 'home-cities' }, Object.keys(cities).map(function (c) { return h('option', { value: c }); }));
    var price = numInput('price', 'Price'), upgrade = numInput('upgrade', 'With upgrades (optional)'), beds = numInput('beds'), baths = numInput('baths'), sqft = numInput('sqft');
    var garage = keep('home', 'garage', h('input', { type: 'text', maxlength: '20', value: commonValue(state.data.listingRows || [], 'Garage') || '2-car' }));
    var url = keep('home', 'url', h('input', { type: 'url', maxlength: '800', placeholder: 'https:// (optional)', inputmode: 'url' }));
    var status = keep('home', 'status', h('select', null, STATUS_ORDER.map(function (o) { return h('option', { value: o, selected: o === 'Researching' ? true : null }, o); })));
    var style = commonValue(state.data.listingRows || [], 'Style') || 'Ranch / Single-story';
    return h('details', formAttrs('home'), h('summary', null, 'Add a home'),
      h('div', { class: 'stack', style: 'margin-top:14px' },
        h('p', { class: 'muted small' }, 'Runway gives the new home the next Home ID and adds it to the Home Listing tab.'),
        field('Builder', builder), field('Model', model), field('Community', community), field('City', city), cl, field('Address (optional)', address),
        field('List price', price), field('Price with upgrades (optional)', upgrade), field('Bedrooms', beds), field('Baths', baths), field('Square feet', sqft),
        field('Garage', garage), field('Listing link (optional)', url), field('Builder contact (optional)', contact), field('Phone (optional)', phone),
        field('Notes (optional)', notes), field('Status', status),
        h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!builder.value.trim() || !model.value.trim()) { toast('Builder and model are required.', true); return; }
          if (!city.value.trim()) { toast('Choose or type the city.', true); return; }
          var link = url.value.trim();
          if (link && !/^https:\/\//i.test(link)) { toast('The listing link must start with https://', true); return; }
          submit('home', save(addHome({ builder: builder.value.trim(), model: model.value.trim(), community: community.value.trim(), city: city.value.trim(), address: address.value.trim(),
            price: price.value, upgrade: upgrade.value, beds: beds.value, baths: baths.value, sqft: sqft.value, garage: garage.value.trim(), style: style, url: link,
            contact: contact.value.trim(), phone: phone.value.trim(), notes: notes.value.trim(), status: status.value }), 'Home added'));
        } }, 'Add home')));
  }
  // The tour, grouped by where you stand. Only fields whose column exists in the Tour Notes tab are shown.
  // t: yn (Yes/No taps), chips (pick one), multi (tick several), suggest (type or tap a past answer), text, long, num
  var TOUR_ROOMS = [
    { id: 'outside', title: 'Outside and lot', fields: [
      { h: 'Lot Size (sq ft)', label: 'Lot size (sq ft)', t: 'num' }, { h: 'House Spacing', label: 'House spacing', t: 'chips', opts: ['Close', 'Moderate', 'Well-spaced'] },
      { h: 'House Size (sq ft)', label: 'House size (sq ft)', t: 'num' }, { h: 'Covered Porch', label: 'Covered porch', t: 'yn' }, { h: 'Covered Patio', label: 'Covered patio', t: 'yn' },
      { h: 'Zero-Step Entry (Front Door)', label: 'Zero-step entry, front door', t: 'yn' }, { h: 'Exterior Note', label: 'Exterior notes', t: 'long' } ] },
    { id: 'living', title: 'Living areas', fields: [
      { h: 'Flex Room', label: 'Flex room', t: 'yn' }, { h: 'Room Choice / Layout Flexibility', label: 'Room choice and layout flexibility', t: 'yn' },
      { h: 'Wider Doorways / Hallways', label: 'Wider doorways and hallways (32 in or more)', t: 'yn' }, { h: 'Powder Room', label: 'Powder room', t: 'yn' },
      { h: 'Recessed Lighting', label: 'Recessed lighting', t: 'yn' }, { h: 'Ceiling Fans', label: 'Ceiling fans', t: 'chips', opts: ['Yes', 'No', 'Junction box only'] },
      { h: 'Blinds Included', label: 'Blinds included', t: 'yn' } ] },
    { id: 'kitchen', title: 'Kitchen', fields: [
      { h: 'Cooking Appliance Layout', label: 'Cooking appliance layout', t: 'suggest' }, { h: 'Walk-in Pantry', label: 'Walk-in pantry', t: 'yn' },
      { h: 'Large Island', label: 'Large island', t: 'yn' }, { h: 'Center Island Sink', label: 'Center island has a main sink (you want No)', t: 'yn' },
      { h: 'Stainless Steel Appliances', label: 'Stainless steel appliances', t: 'yn' },
      { h: 'Appliances Included', label: 'Appliances included', t: 'multi', opts: ['Refrigerator', 'Microwave', 'Oven', 'Range', 'Hood with Exterior Vent', 'Dishwasher', 'Washer / Dryer'] },
      { h: 'Kitchen Upgrade Package Available', label: 'Kitchen upgrade package available', t: 'yn' }, { h: 'Kitchen Upgrade Notes', label: 'Kitchen upgrade notes', t: 'text' },
      { h: 'Kitchen Notes', label: 'Kitchen notes', t: 'long' } ] },
    { id: 'laundry', title: 'Laundry, mud room and garage', fields: [
      { h: 'Laundry Tub', label: 'Laundry tub', t: 'yn' }, { h: 'Separate Mud Room', label: 'Separate mud room', t: 'yn' },
      { h: 'Zero-Step Entry (Garage)', label: 'Zero-step entry, garage', t: 'yn' }, { h: 'EV Charger / 240V Prewire in Garage', label: 'EV charger or 240V prewire in the garage', t: 'yn' } ] },
    { id: 'suite', title: 'Primary suite', fields: [
      { h: 'Walk-in Closet', label: 'Walk-in closet', t: 'yn' }, { h: 'Primary Suite Notes', label: 'Primary suite notes', t: 'long' } ] },
    { id: 'bath', title: 'Primary bath', fields: [
      { h: 'Enclosed WC', label: 'Enclosed WC', t: 'yn' }, { h: 'Tub Included', label: 'Tub included', t: 'yn' }, { h: 'Shower Type', label: 'Shower type', t: 'chips', opts: ['Standard', 'Oversize'] },
      { h: 'Curbless / Zero-Threshold Shower', label: 'Curbless shower', t: 'yn' }, { h: 'Grab Bar Blocking Available', label: 'Grab-bar blocking', t: 'yn' },
      { h: 'Bidet Available', label: 'Bidet available', t: 'yn' }, { h: 'GFCI Outlet Near Owner', label: 'GFCI outlet near the owner\'s suite toilet', t: 'yn' },
      { h: 'Primary Bath Notes', label: 'Primary bath notes', t: 'long' } ] },
    { id: 'package', title: 'Utilities, package and HOA', fields: [
      { h: 'Utilities', label: 'Utilities', t: 'suggest', opts: ['Electric Only', 'Unknown'] }, { h: 'HOA Monthly', label: 'HOA monthly ($)', t: 'num' },
      { h: 'HOA Includes', label: 'HOA includes', t: 'text' }, { h: 'Package Notes', label: 'Package notes', t: 'long' } ] },
    { id: 'builder', title: 'Builder', fields: [
      { h: 'Builder Reputation', label: 'Builder reputation', t: 'suggest' }, { h: 'GuildQuality Score', label: 'GuildQuality score (%)', t: 'num' },
      { h: 'Buyer References Provided', label: 'Buyer references provided', t: 'yn' }, { h: 'Warranty Terms', label: 'Warranty terms', t: 'long' } ] },
    { id: 'overall', title: 'Overall', fields: [
      { h: 'Overall Impression', label: 'Overall impression', t: 'text' }, { h: 'Pros', label: 'Pros', t: 'long' }, { h: 'Cons', label: 'Cons', t: 'long' },
      { h: 'Decision Notes', label: 'Decision notes', t: 'text' } ] }
  ];
  function matchHeader(head, name) {
    var want = normKey(name), found = '';
    head.forEach(function (hd) { if (!found && hd && normKey(hd) === want) found = hd; });
    head.forEach(function (hd) { if (!found && hd && normKey(hd).indexOf(want) === 0) found = hd; });
    return found;
  }
  function observed(header) {
    var n = {}, order = [];
    (state.data.tours || []).forEach(function (r) {
      var v = String(r[header] || '').trim();
      if (v && v.length <= 80) { if (!n[v]) { n[v] = 0; order.push(v); } n[v]++; }
    });
    return order.sort(function (a, b) { return n[b] - n[a]; });
  }
  function tourFieldKey(x, header) { return 'tour-' + x.id + '.f:' + header; }
  function tourRoomsFor() {
    var head = state.data.tourHead || [];
    return TOUR_ROOMS.map(function (room) {
      return { id: room.id, title: room.title, fields: room.fields.map(function (f) {
        var header = matchHeader(head, f.h);
        return header ? { header: header, label: f.label, t: f.t, opts: f.opts || [] } : null;
      }).filter(Boolean) };
    }).filter(function (room) { return room.fields.length || room.id === 'overall'; });
  }
  function tourDraftCount(x) {
    var p = 'tour-' + x.id + '.';
    return Object.keys(state.drafts).filter(function (k) { return k.indexOf(p) === 0 && state.drafts[k] !== '' && k !== p + 'date'; }).length;
  }
  function tourStart(x) {
    if (!canEditHome() || !(state.data.tourHead || []).length) return null;
    return h('a', { class: 'btn small', href: '#/tour/' + enc(x.id), style: 'align-self:flex-start' }, tourDraftCount(x) ? 'Continue your tour draft' : 'Log a tour');
  }
  function fieldControl(x, f) {
    var key = tourFieldKey(x, f.header), cur = state.drafts[key] || '';
    function set(v) { setDraft(key, v); render(); }
    if (f.t === 'yn' || f.t === 'chips') {
      var opts = f.t === 'yn' ? ['Yes', 'No'] : f.opts;
      return h('div', { class: 'chips', style: 'gap:6px' }, opts.map(function (o) {
        return h('button', { type: 'button', class: 'seg', 'aria-pressed': String(cur === o), 'aria-label': f.label + ': ' + o, onclick: function () { set(cur === o ? '' : o); } }, o);
      }));
    }
    if (f.t === 'multi') {
      var base = f.opts.slice(), have = splitReasons(cur);
      observed(f.header).forEach(function (v) { splitReasons(v).forEach(function (t) { if (base.indexOf(t) < 0) base.push(t); }); });
      have.forEach(function (t) { if (base.indexOf(t) < 0) base.push(t); });
      return h('div', { class: 'reasons', style: 'border:0;padding:0' }, base.map(function (o) {
        var box = h('input', { type: 'checkbox', checked: have.indexOf(o) >= 0 ? true : null, 'aria-label': o });
        box.addEventListener('change', function () {
          var next = base.filter(function (t) { return t === o ? box.checked : have.indexOf(t) >= 0; });
          set(next.join(', '));
        });
        return h('label', null, box, o);
      }));
    }
    if (f.t === 'long') return keep('tour-' + x.id, 'f:' + f.header, h('textarea', { rows: '3', maxlength: '2000', 'aria-label': f.label }));
    var input = h('input', { type: 'text', maxlength: '300', 'aria-label': f.label });
    if (f.t === 'num') input.setAttribute('inputmode', 'decimal');
    if (f.t === 'suggest') {
      var seen = {}, list = [];
      (f.opts || []).concat(observed(f.header)).forEach(function (v) { if (!seen[v]) { seen[v] = true; list.push(v); } });
      var id = 'dl-' + normKey(f.header);
      input.setAttribute('list', id);
      return h('div', null, keep('tour-' + x.id, 'f:' + f.header, input), h('datalist', { id: id }, list.map(function (v) { return h('option', { value: v }); })));
    }
    return keep('tour-' + x.id, 'f:' + f.header, input);
  }
  function viewTour() {
    var back = h('a', { href: '#/housing', class: 'btn ghost small', style: 'align-self:flex-start' }, 'Back to Housing');
    var x = state.data.homes.filter(function (hm) { return hm.id === state.routeArg; })[0];
    if (!x) return h('div', { class: 'stack' }, pageHead('Log a tour', 'That home was not found.'), back);
    if (!canEditHome() || !(state.data.tourHead || []).length) return h('div', { class: 'stack' }, pageHead('Log a tour', 'Only people with edit access can log a tour.'), back);
    var k = 'tour-' + x.id, rooms = tourRoomsFor();
    var roomId = state.tourRoom[x.id] && rooms.some(function (r) { return r.id === state.tourRoom[x.id]; }) ? state.tourRoom[x.id] : rooms[0].id;
    var idx = 0; rooms.forEach(function (r, i) { if (r.id === roomId) idx = i; });
    var room = rooms[idx];
    function answered(r) { return r.fields.filter(function (f) { return (state.drafts[tourFieldKey(x, f.header)] || '') !== ''; }).length; }
    function goRoom(i) { state.tourRoom[x.id] = rooms[i].id; render(); try { window.scrollTo(0, 0); } catch (e) { /* ignore */ } }

    var date = h('input', { type: 'date' });
    var d0 = new Date(); date.value = d0.getFullYear() + '-' + pad(d0.getMonth() + 1, 2) + '-' + pad(d0.getDate(), 2); keep(k, 'date', date);
    var chips = rooms.map(function (r, i) {
      var n = answered(r);
      return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(r.id === roomId), onclick: function () { goRoom(i); } }, r.title + (n ? ' (' + n + ')' : ''));
    });

    var body = room.fields.map(function (f) {
      return h('div', { class: 'tfield' }, h('div', { class: 'ttitle' }, f.label), fieldControl(x, f));
    });
    if (room.id === 'builder') { var bb = builderBox(x); if (bb) body.unshift(bb); }
    var decision = keep(k, 'decision', h('select', null, STATUS_ORDER.map(function (o) { return h('option', { value: o, selected: o === 'Toured' ? true : null }, o); })));
    var syncOn = (state.drafts[k + '.sync'] === undefined ? '1' : state.drafts[k + '.sync']) === '1';
    var sync = h('input', { type: 'checkbox', checked: syncOn ? true : null, 'aria-label': 'Also set the home status to the Decision' });
    sync.addEventListener('change', function () { setDraft(k + '.sync', sync.checked ? '1' : '0'); });
    var boxes = REASONS.map(function (r) {
      var b = h('input', { type: 'checkbox', checked: state.drafts[k + '.r:' + r] === '1' ? true : null, 'aria-label': r });
      b.addEventListener('change', function () { setDraft(k + '.r:' + r, b.checked ? '1' : '0'); });
      return b;
    });
    var group = h('fieldset', { class: 'reasons', hidden: decision.value === 'Rejected' ? null : true }, h('legend', null, 'Why was it rejected? Pick all that apply.'),
      REASONS.map(function (r, i) { return h('label', null, boxes[i], r); }));
    var otherBox = boxes[REASONS.indexOf(OTHER_REASON)];
    var otherInput = keep(k, 'other', h('input', { type: 'text', maxlength: '300', placeholder: 'In a few words', 'aria-label': 'Explain Other' }));
    var otherRow = h('label', { class: 'fld' }, h('span', null, 'Explain "Other" (added to this home\'s Notes)'), otherInput);
    function syncOther() { otherRow.hidden = !(decision.value === 'Rejected' && otherBox.checked); }
    otherBox.addEventListener('change', syncOther);
    decision.addEventListener('change', function () { group.hidden = decision.value !== 'Rejected'; syncOther(); decisionNote.textContent = 'Decision: ' + decision.value; });
    var decisionNote = h('span', { class: 'muted small' }, 'Decision: ' + decision.value + (room.id === 'overall' ? '' : ' (change it under Overall)'));
    var overall = room.id === 'overall' ? h('div', { class: 'stack' },
      h('div', { class: 'tfield' }, h('div', { class: 'ttitle' }, 'Decision'), decision), group, otherRow,
      h('label', { class: 'sync' }, sync, 'Also set this home\'s status in Home Listing to the Decision')) : null;

    function onSave() {
      if (!date.value) { toast('Choose the visit date.', true); return; }
      var dec = state.drafts[k + '.decision'] || 'Toured';
      var useSync = (state.drafts[k + '.sync'] === undefined ? '1' : state.drafts[k + '.sync']) === '1';
      var reasons = REASONS.filter(function (r) { return state.drafts[k + '.r:' + r] === '1'; });
      if (useSync && dec === 'Rejected' && !reasons.length) { toast('Pick at least one reason for the rejection.', true); goRoom(rooms.length - 1); return; }
      var otherText = String(state.drafts[k + '.other'] || '').trim();
      if (useSync && dec === 'Rejected' && reasons.indexOf(OTHER_REASON) >= 0 && !otherText) { toast('Explain "Other" in a few words. It is added to the home\'s Notes.', true); goRoom(rooms.length - 1); return; }
      var head = state.data.tourHead, answers = [];
      TOUR_ROOMS.forEach(function (r) { r.fields.forEach(function (f) {
        var header = matchHeader(head, f.h), v = header ? (state.drafts[tourFieldKey(x, header)] || '') : '';
        if (header && v !== '') answers.push({ header: header, value: v });
      }); });
      var decHeader = matchHeader(head, 'Decision'); if (decHeader) answers.push({ header: decHeader, value: dec });
      submit(k, save(addTourRow(x, { date: date.value, decision: dec, answers: answers, syncStatus: useSync, reasons: reasons, otherNote: otherText }), 'Tour logged'), function () { location.hash = '#/housing'; });
    }
    function discard() {
      if (!window.confirm('Discard this tour draft?')) return;
      clearDraft(k); state.tourRoom[x.id] = null; render();
    }
    var saveBar = h('div', { class: 'savebar' }, decisionNote,
      h('div', { class: 'chips', style: 'gap:8px' },
        h('button', { class: 'btn', type: 'button', disabled: state.saving ? true : null, onclick: onSave }, 'Save tour'),
        h('button', { class: 'btn ghost', type: 'button', onclick: discard }, 'Discard draft')));
    return h('div', { class: 'stack' },
      h('div', null, h('h1', null, homeName(x)), h('p', { class: 'lede' }, [x.community, x.city].filter(Boolean).join(', ') + '. Your answers are kept on this device as you go, until you save or discard.')),
      back, homeLinkRow(x),
      h('section', { class: 'card stack' },
        h('div', { class: 'tfield' }, h('div', { class: 'ttitle' }, 'Visit date'), date),
        h('div', { class: 'rooms', role: 'group', 'aria-label': 'Rooms' }, chips)),
      h('section', { class: 'card stack' }, h('h2', null, room.title), body, overall,
        h('div', { class: 'chips' },
          idx > 0 ? h('button', { type: 'button', class: 'btn ghost small', onclick: function () { goRoom(idx - 1); } }, 'Previous: ' + rooms[idx - 1].title) : null,
          idx < rooms.length - 1 ? h('button', { type: 'button', class: 'btn small', onclick: function () { goRoom(idx + 1); } }, 'Next: ' + rooms[idx + 1].title) : null)),
      saveBar);
  }
  var CHANNELS = ['In Person', 'Email', 'Phone', 'Text', 'Online form'];
  var DIRECTIONS = ['Inbound', 'Outbound', 'Meeting'];
  function contactForm(x) {
    if (!canEditHome() || !state.data.contactsHead.length) return null;
    var k = 'contact-' + x.id;
    function t(name, max, ph) { return keep(k, name, h('input', { type: 'text', maxlength: String(max), placeholder: ph || '' })); }
    function sel(name, list) { return keep(k, name, h('select', null, list.map(function (o) { return h('option', { value: o }, o); }))); }
    var name = t('name', 60), subject = t('subject', 200, 'What this was about'), next = t('next', 200, 'Only if action is required');
    if (state.drafts[k + '.name'] === undefined && x.contact) name.value = x.contact;
    var date = h('input', { type: 'date' });
    var d0 = new Date(); date.value = d0.getFullYear() + '-' + pad(d0.getMonth() + 1, 2) + '-' + pad(d0.getDate(), 2); keep(k, 'date', date);
    var channel = sel('channel', CHANNELS), direction = sel('direction', DIRECTIONS), action = sel('action', ['No', 'Yes']);
    var summary = keep(k, 'summary', h('textarea', { rows: '3', maxlength: '2000' }));
    var link = keep(k, 'link', h('input', { type: 'url', maxlength: '800', placeholder: 'https:// (optional)', inputmode: 'url' }));
    var due = keep(k, 'due', h('input', { type: 'date' }));
    return h('details', formAttrs(k, false, 'subform'), h('summary', null, 'Log a contact'),
      h('div', { class: 'stack', style: 'margin-top:12px' },
        field('Who you spoke with', name), field('Date', date), field('How', channel), field('Direction', direction), field('Subject', subject), field('Summary (optional)', summary),
        field('Link (optional)', link), field('Action required', action), field('Next action', next), field('Due date (optional)', due),
        h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!subject.value.trim()) { toast('Add a subject.', true); return; }
          if (link.value.trim() && !/^https:\/\//i.test(link.value.trim())) { toast('The link must start with https://', true); return; }
          if (action.value === 'Yes' && !next.value.trim()) { toast('Describe the next action.', true); return; }
          submit(k, save(addContact(x, { name: name.value.trim(), date: date.value, channel: channel.value, direction: direction.value, subject: subject.value.trim(),
            summary: summary.value.trim(), link: link.value.trim(), action: action.value, actionNotes: '', next: next.value.trim(), due: due.value }), 'Contact logged'));
        } }, 'Save contact')));
  }
  function planForm(x) {
    var k = 'plan-' + x.id;
    var date = keep(k, 'date', h('input', { type: 'date' }));
    var d0 = new Date(); date.min = d0.getFullYear() + '-' + pad(d0.getMonth() + 1, 2) + '-' + pad(d0.getDate(), 2);
    var slots = [h('option', { value: '' }, 'No set time (all-day event)')];
    for (var mins = 7 * 60; mins <= 19 * 60 + 30; mins += 30) {
      var label = ((Math.floor(mins / 60) % 12) || 12) + ':' + pad(mins % 60, 2) + ' ' + (mins >= 12 * 60 ? 'PM' : 'AM');
      slots.push(h('option', { value: label }, label));
    }
    var time = keep(k, 'time', h('select', null, slots));
    var note = keep(k, 'note', h('input', { type: 'text', maxlength: '200', placeholder: 'For example: meet the sales agent at the model home' }));
    return h('details', formAttrs(k, false, 'subform'), h('summary', null, 'Plan a tour'),
      h('div', { class: 'stack', style: 'margin-top:12px' },
        field('Date', date), field('Time', time), field('Note (optional)', note),
        h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!date.value) { toast('Choose the date.', true); return; }
          if (date.value < date.min) { toast('Choose today or a later date.', true); return; }
          var raw = String(time.value || '').trim(), t = timeFromInput(raw);
          if (!raw && time.validity && time.validity.badInput) { toast('The time is incomplete. Pick the hour, the minutes and AM or PM, or clear the time.', true); return; }
          if (raw && !t) { toast('Runway could not read that time. Try something like 1:00 PM.', true); return; }
          var when = isoToUs(date.value) + (t ? ' at ' + t : ' (no time set, so the calendar event will be all day)');
          submit(k, save(addPlan(x, { date: date.value, time: t, note: note.value.trim() }), 'Tour planned for ' + when));
        } }, 'Save plan')));
  }
  function planSection(x) {
    var P = state.data.plans, list = plannedFor(x.id);
    var form = canEditHome() ? (P.has ? planForm(x) : h('p', { class: 'muted small' }, 'To plan tours, add a tab named "Tour Plans" to the home-search sheet with the headers: Home ID, Planned date, Time, Note, Status, Planned by, Planned on.')) : null;
    if (!list.length && !form) return null;
    return h('div', { class: 'stack' },
      list.length ? h('ul', { class: 'tasks' }, list.map(function (p) {
        var link = calendarLink(x, p), past = p.date && p.date < startOfToday();
        return h('li', { class: 'req' },
          h('div', { class: 'tbody' }, h('div', { class: 'ttitle' }, (past ? 'Tour was planned for ' : 'Tour planned: ') + planWhen(p)),
            past ? h('div', { class: 'small' }, 'Log the tour to close this plan.') : null, p.note ? h('div', { class: 'muted small' }, p.note) : null),
          h('div', { class: 'chips', style: 'gap:6px' },
            link ? h('a', { class: 'btn small', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Add to Google Calendar') : null,
            h('button', { class: 'btn ghost small', type: 'button', onclick: function () { downloadIcs(x, p); } }, 'Download .ics'),
            canEditHome() ? h('button', { class: 'btn ghost small', type: 'button', disabled: state.saving ? true : null, onclick: function () { save(setPlanStatus(p, 'Cancelled'), 'Plan cancelled'); } }, 'Cancel plan') : null));
      })) : null, form);
  }
  function upcomingToursCard() {
    var d = state.data, today = startOfToday(), homes = {};
    d.homes.forEach(function (x) { homes[x.id] = x; });
    var all = d.plans.list.filter(function (p) { return p.status === 'Planned' && p.date && homes[p.id]; }).sort(function (a, b) { return a.date - b.date; });
    var up = all.filter(function (p) { return p.date >= today; }).slice(0, 5), late = all.filter(function (p) { return p.date < today; });
    if (!up.length && !late.length) return null;
    return h('section', { class: 'card stack' }, h('h2', null, 'Upcoming tours'), h('a', { class: 'small', href: '#/tours' }, 'See the whole plan, day by day'),
      up.length ? h('ul', { class: 'list' }, up.map(function (p) {
        var x = homes[p.id], link = calendarLink(x, p);
        return h('li', null, h('strong', null, planWhen(p)), h('div', null, homeName(x)),
          p.note ? h('div', { class: 'muted small' }, p.note) : null,
          link ? h('a', { href: link, target: '_blank', rel: 'noopener noreferrer', class: 'small' }, 'Add to Google Calendar') : null);
      })) : h('p', { class: 'muted' }, 'Nothing planned.'),
      late.length ? h('p', { class: 'small' }, 'Planned but not yet logged: ' + late.map(function (p) { return homeName(homes[p.id]) + ' (' + p.dateText + ')'; }).join(', ')) : null);
  }
  // Closes every open home card and the sections inside them.
  function collapseAllHomes() {
    state.openHomes = {}; state.openReq = {}; state.openTourNotes = {};
    Object.keys(state.openForms).forEach(function (k) { if (/^(contact|plan)-/.test(k)) delete state.openForms[k]; });
    render();
    try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  }
  // A requirement whose Priority says "Preference" (and not "Must") is counted apart when it is not met.
  function isPref(q) { var p = String(q.priority || ''); return /prefer/i.test(p) && !/must/i.test(p); }
  function prefText(n) { return n + (n === 1 ? ' preference' : ' preferences') + ' not met'; }
  function reqSummary(x) {
    var P = state.planData; if (!P || !P.requirements.length) return null;
    var yes = 0, no = 0, pref = 0, unk = 0, mustFail = false;
    P.requirements.forEach(function (q) {
      var r = reqStatus(x, q).result;
      if (r === 'Yes') yes++;
      else if (r === 'No') { if (isPref(q)) pref++; else { no++; if (/must/i.test(q.priority)) mustFail = true; } }
      else unk++;
    });
    return { yes: yes, no: no, pref: pref, unk: unk, total: P.requirements.length, mustFail: mustFail };
  }
  // Every answer logged on a tour, grouped by room. Shows only fields that have a value.
  function reqForHeader(header) {
    var P = state.planData; if (!P || !P.requirements) return null;
    var hk = normKey(header), found = null;
    P.requirements.forEach(function (q) {
      if (found || !q.tourField) return;
      var fk = normKey(q.tourField);
      if (fk === hk || (fk.length >= 6 && hk.indexOf(fk) === 0) || (hk.length >= 6 && fk.indexOf(hk) === 0)) found = q;
    });
    return found;
  }
  var TOUR_META = ['homeid', 'timestamp', 'visitdate', 'loggedby', 'decision', 'emailaddress', 'homeidentification', 'community', 'address', 'whichhome', 'city', 'builder', 'model'];
  function tourVisitBody(x, row) {
    var used = {}, blocks = [];
    var known = [];
    TOUR_ROOMS.forEach(function (room) { room.fields.forEach(function (f) { known.push(f); }); });
    function line(header, label) {
      var v = String(row[header] == null ? '' : row[header]).trim(); if (!v) return null;
      var q = row === x.tour ? reqForHeader(header) : null, tag = null;
      if (q) {
        var st = reqStatus(x, q);
        if (st.result === 'Yes' || st.result === 'No') tag = h('span', { class: 'tag' + (st.result === 'No' ? ' warn' : ' active') }, st.result === 'Yes' ? 'Requirement met' : 'Requirement not met');
        else if (st.result === 'Conflict') tag = h('span', { class: 'tag warn' }, 'Requirement: check it');
      }
      return h('li', { class: 'tn-line' }, h('strong', null, label + ': '), h('span', null, v), tag ? ' ' : null, tag);
    }
    var head = Object.keys(row).filter(function (k) { return k !== '_row'; });
    TOUR_ROOMS.forEach(function (room) {
      var lines = room.fields.map(function (f) {
        var header = matchHeader(head, f.h); if (!header) return null;
        used[header] = true; return line(header, f.label);
      }).filter(Boolean);
      if (lines.length) blocks.push(h('div', null, h('h4', null, room.title), h('ul', { class: 'list tn' }, lines)));
    });
    var other = head.filter(function (k) { return !used[k] && TOUR_META.indexOf(normKey(k)) < 0 && String(row[k] || '').trim(); }).map(function (k) { return line(k, k); }).filter(Boolean);
    if (other.length) blocks.push(h('div', null, h('h4', null, 'Other'), h('ul', { class: 'list tn' }, other)));
    return blocks.length ? h('div', { class: 'stack', style: 'margin-top:8px' }, blocks) : h('p', { class: 'muted small' }, 'Nothing else was logged for this visit.');
  }
  function tourNotes(x) {
    var visits = (x.visits || []).filter(function (r) { return r; });
    if (!visits.length) return null;
    var n = visits.length;
    var inner = visits.map(function (row, i) {
      var when = String(row['Visit Date'] || '').trim() || 'Date not set';
      var meta = [row['Decision'] ? 'Decision: ' + row['Decision'] : '', row['Logged by'] ? 'Logged by ' + row['Logged by'] : ''].filter(Boolean).join(' | ');
      return h('div', { class: 'stack' }, h('h3', null, (n > 1 ? 'Visit ' + (n - i) + ': ' : 'Visit: ') + when), meta ? h('div', { class: 'muted small' }, meta) : null, tourVisitBody(x, row));
    });
    return h('details', { class: 'reqlist', open: state.openTourNotes[x.id] ? true : null, ontoggle: function (e) { state.openTourNotes[x.id] = e.target.open; } },
      h('summary', null, 'Tour notes' + (n > 1 ? ' (' + n + ' visits)' : '')),
      h('div', { class: 'stack', style: 'margin-top:10px' }, inner));
  }
  function reqChecklist(x) {
    var P = state.planData; if (!P || !P.requirements.length) return null;
    var sm = reqSummary(x), editable = canEditHome() && state.data.checks.has;
    var sections = [], by = {};
    P.requirements.forEach(function (q) { if (!by[q.section]) { by[q.section] = []; sections.push(q.section); } by[q.section].push(q); });
    var body = sections.map(function (name) {
      return h('div', null, h('h3', null, name), h('ul', { class: 'tasks' }, by[name].map(function (q) {
        var st = reqStatus(x, q);
        var seg = editable ? ['Yes', 'No'].map(function (r) {
          var on = st.source === 'checked' && st.result === r;
          return h('button', { type: 'button', class: 'seg', 'aria-pressed': String(on), disabled: state.saving ? true : null,
            'aria-label': r + ': ' + q.text, onclick: function () { save(setCheck(x, q, on ? '' : r), on ? 'Cleared' : 'Saved: ' + r); } }, r);
        }) : null;
        var label = st.source === 'conflict' ? 'Conflict' : st.result + (st.source === 'tour' ? ' (Tour Notes)' : st.source === 'checked' ? ' (checked)' : '');
        return h('li', { class: 'req' },
          h('div', { class: 'tbody' }, h('div', { class: 'ttitle' }, q.text),
            st.hint ? h('div', { class: 'muted small' }, 'Tour Notes: ' + st.hint) : null,
            st.source === 'conflict' ? h('div', { class: 'small' }, st.sameDay ? 'Your hand check (' + (st.manual === 'Yes' ? 'met' : 'not met') + ') and your tour answer (' + (st.tourResult === 'Yes' ? 'met' : 'not met') + ') are dated the same day, so Runway cannot tell which is newer. Tap Yes or No to settle it.' : 'You checked this earlier as ' + (st.manual === 'Yes' ? 'met' : 'not met') + ', but your tour answer says ' + (st.tourResult === 'Yes' ? 'met' : 'not met') + '. Tap Yes or No to settle it.') : null,
            st.replaced ? h('div', { class: 'muted small' }, 'Updated from your tour. The earlier check said ' + (st.replaced === 'Yes' ? 'met' : 'not met') + '.') : null,
            st.note ? h('div', { class: 'muted small' }, st.note) : null),
          h('div', { class: 'chips', style: 'gap:6px' },
            q.priority ? h('span', { class: 'tag' + (/must/i.test(q.priority) ? ' active' : '') }, q.priority) : null,
            h('span', { class: 'tag' + ((st.result === 'No' && !isPref(q)) || st.result === 'Conflict' ? ' warn' : st.result === 'Yes' ? ' active' : '') }, label), seg));
      })));
    });
    var hint = canEditHome() && !state.data.checks.has
      ? h('p', { class: 'muted small' }, 'To save checks, add a tab named "Home Checks" to the home-search sheet with the headers: Home ID, Req ID, Requirement, Result, Note, Checked by, Checked on.') : null;
    return h('details', { class: 'reqlist', open: state.openReq[x.id] ? true : null, ontoggle: function (e) { state.openReq[x.id] = e.target.open; } },
      h('summary', null, 'Requirements: ' + sm.yes + ' met, ' + sm.no + ' not met, ' + (sm.pref ? prefText(sm.pref) + ', ' : '') + sm.unk + ' unknown of ' + sm.total),
      h('div', { class: 'stack', style: 'margin-top:10px' }, hint, body));
  }
  function statusEditor(x) {
    if (!canEditHome()) return null;
    var options = STATUS_ORDER.slice();
    if (options.indexOf(x.status) < 0) options.unshift(x.status);
    var sel = h('select', { 'aria-label': 'Status for ' + homeName(x) }, options.map(function (o) { return h('option', { value: o, selected: o === x.status ? true : null }, o); }));
    var current = splitReasons(x.reason);
    var boxes = REASONS.map(function (r) {
      return h('input', { type: 'checkbox', value: r, checked: current.indexOf(r) >= 0 ? true : null, 'aria-label': r });
    });
    var group = h('fieldset', { class: 'reasons', hidden: sel.value === 'Rejected' ? null : true },
      h('legend', null, 'Why was it rejected? Pick all that apply.'),
      REASONS.map(function (r, i) { return h('label', null, boxes[i], r); }));
    var otherBox = boxes[REASONS.indexOf(OTHER_REASON)];
    var otherInput = keep('status-' + x.id, 'other', h('input', { type: 'text', maxlength: '300', placeholder: 'In a few words', 'aria-label': 'Explain Other' }));
    var otherRow = h('label', { class: 'fld' }, h('span', null, 'Explain "Other" (added to this home\'s Notes)'), otherInput);
    function syncOther() { otherRow.hidden = !(sel.value === 'Rejected' && otherBox.checked); }
    sel.addEventListener('change', function () { group.hidden = sel.value !== 'Rejected'; syncOther(); });
    otherBox.addEventListener('change', syncOther); syncOther();
    function chosen() { return boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; }); }
    var tour = x.tour, td = tour ? String(tour['Decision'] || '').trim() : '';
    var sync = tour ? h('input', { type: 'checkbox', checked: true, 'aria-label': 'Also update the Decision in the latest Tour Notes entry' }) : null;
    var syncRow = tour ? h('label', { class: 'sync' }, sync, 'Also set the Decision in the latest Tour Notes entry' + (tour['Visit Date'] ? ' (' + tour['Visit Date'] + ')' : '') + ' to match') : null;
    var mismatch = tour && td && td.toLowerCase() !== x.status.toLowerCase()
      ? h('p', { class: 'muted small' }, 'Tour Notes says "' + td + '", but Home Listing says "' + x.status + '".') : null;
    return h('div', { class: 'stack', style: 'gap:8px' }, field('Change status', sel), group, otherRow, syncRow, mismatch,
      sel.value !== 'Rejected' && current.length ? h('p', { class: 'muted small' }, 'Changing a rejected home to another status clears its reason.') : null,
      h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
        var picked = chosen();
        var doSync = !!(sync && sync.checked);
        var tourOff = doSync && td.toLowerCase() !== sel.value.toLowerCase();
        var same = sel.value === x.status && (sel.value !== 'Rejected' || picked.slice().sort().join('|') === current.slice().sort().join('|'));
        var otherText = otherInput.value.trim(), newOther = picked.indexOf(OTHER_REASON) >= 0 && current.indexOf(OTHER_REASON) < 0;
        if (sel.value === 'Rejected' && newOther && !otherText) { toast('Explain "Other" in a few words. It is added to the home\'s Notes.', true); return; }
        var noteToAdd = sel.value === 'Rejected' && picked.indexOf(OTHER_REASON) >= 0 ? otherText : '';
        if (same && !tourOff && !noteToAdd) { toast('Nothing has changed.', true); return; }
        submit('status-' + x.id, save(setHomeStatus(x, sel.value, picked, doSync, noteToAdd), (sel.value === 'Rejected' ? 'Rejected, with reasons saved' : 'Status updated to ' + sel.value) + (doSync ? '. Tour Notes updated.' : '')));
      } }, 'Save status'));
  }
  function notesEditor(x) {
    if (!canEditHome() || (state.data.listingHead || []).indexOf('Notes') < 0) return null;
    var k = 'notes-' + x.id;
    var area = h('textarea', { rows: '5', maxlength: '2000', 'aria-label': 'Notes for ' + homeName(x) });
    area.value = x.notes || '';
    keep(k, 'text', area);
    return h('details', formAttrs(k, false, 'subform'), h('summary', null, 'Edit notes'),
      h('div', { class: 'stack', style: 'margin-top:12px' }, area,
        h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          var text = area.value.trim();
          if (text === String(x.notes || '').trim()) { toast('Nothing has changed.', true); return; }
          submit(k, save(setHomeNotes(x, text), 'Notes saved'));
        } }, 'Save notes')));
  }
  function homeCard(x) {
    var t = x.tour || {};
    var priceText = money(x.price) + (x.upgrade && x.upgrade !== x.price ? ' (' + money(x.upgrade) + ' with upgrades)' : '');
    return h('details', { class: 'home', 'data-home': x.id, open: state.openHomes[x.id] ? true : null, ontoggle: function (e) { state.openHomes[x.id] = e.target.open; } },
      h('summary', null,
        h('div', { class: 'head' }, h('h3', null, homeName(x)), h('strong', null, money(x.price))),
        h('div', { class: 'muted small' }, [x.community, x.city].filter(Boolean).join(', ')),
        h('div', { class: 'chips' }, tagFor(x.status), (function () { var rc = rejectedCity(x); return rc ? h('span', { class: 'tag warn', title: rc.reason || '' }, 'City rejected: ' + rc.name) : null; })(), (function () { var b = builderFor(x); return b && b.vetting ? vetTag(b) : null; })(), (function () { var np = nextPlan(x.id); return np ? h('span', { class: 'tag warn' }, 'Tour planned ' + planWhen(np)) : null; })(), (function () { var m = reqSummary(x); return m ? h('span', { class: 'tag' + (m.mustFail ? ' warn' : '') }, m.yes + ' of ' + m.total + ' requirements met' + (m.no ? ', ' + m.no + ' not met' : '') + (m.pref ? ', ' + prefText(m.pref) : '')) : null; })(), (function () { var rt = reasonText(x); return rt ? h('span', { class: 'tag', title: rt }, (x.status === 'Rejected' ? 'Reason: ' : '') + rt) : null; })(), x.visit ? h('span', { class: 'tag' }, 'Toured ' + x.visit) : null)
      ),
      h('div', { class: 'body' },
        homeLinkRow(x),
        h('dl', { class: 'kv' },
          fact('Address', x.address), fact('List price', priceText), fact('Square feet', x.sqft ? String(x.sqft) : ''),
          fact('Enclosed WC', t['Enclosed WC']), fact('HOA monthly', col(t, /^HOA Monthly/i)), fact('Decision', t['Decision']),
          fact('Contact', [x.contact, x.phone].filter(Boolean).join(', ')), fact('Added', x.added), fact('Home ID', x.id)),
        h('div', { class: 'two' },
          t['Pros'] ? h('div', null, h('h3', null, 'Pros'), h('p', null, t['Pros'])) : null,
          t['Cons'] ? h('div', null, h('h3', null, 'Cons'), h('p', null, t['Cons'])) : null,
          t['Decision Notes'] ? h('div', null, h('h3', null, 'Decision notes'), h('p', null, t['Decision Notes'])) : null,
          x.notes ? h('div', null, h('h3', null, 'Notes'), h('p', null, x.notes)) : null),
        x.contacts.length ? h('div', null, h('h3', null, 'Contacts'), h('ul', { class: 'list' }, x.contacts.map(function (c) {
          return h('li', null, h('strong', null, (c['Date'] ? c['Date'] + ': ' : '') + (c['Subject'] || 'Contact')),
            h('div', { class: 'muted small' }, [c['Contact Name'], c['Channel'], c['Direction']].filter(Boolean).join(', ')),
            c['Summary'] ? h('div', { class: 'small' }, c['Summary']) : null);
        }))) : null,
        builderBox(x),
        notesEditor(x),
        tourNotes(x),
        reqChecklist(x),
        planSection(x),
        tourStart(x),
        contactForm(x),
        statusEditor(x),
        h('div', { class: 'chips' }, homeLinks(x))
      )
    );
  }
  function viewHousing() {
    var homes = state.data.homes;
    var seen = {}, builders = {}, cities = {};
    function hid(x) { return !state.showRejectedCities && !!rejectedCity(x); }
    var inRejected = homes.filter(function (x) { return !!rejectedCity(x); });
    // Statuses come from visible homes only. Builders and cities list every home, so one whose homes are all in rejected cities still appears.
    homes.forEach(function (x) { if (!hid(x)) seen[x.status] = true; if (x.builder) builders[x.builder] = true; if (x.city) cities[x.city] = true; });
    var statuses = ['All'].concat(Object.keys(seen).sort(function (a, b) {
      var ia = STATUS_ORDER.indexOf(a), ib = STATUS_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    }));
    var builderList = Object.keys(builders).sort(), cityList = Object.keys(cities).sort();
    if (statuses.indexOf(state.filter) < 0) state.filter = 'All';
    if (state.fBuilder !== 'All' && !builders[state.fBuilder]) state.fBuilder = 'All';
    if (state.fCity !== 'All' && !cities[state.fCity]) state.fCity = 'All';
    function toured(x) { return !!(x.tour || x.visit); }
    // A home matches when it passes every filter; "skip" leaves one filter out so its own counts show the choices that remain.
    function match(x, skip) {
      return !hid(x) && (skip === 'status' || state.filter === 'All' || x.status === state.filter) &&
        (skip === 'builder' || state.fBuilder === 'All' || x.builder === state.fBuilder) &&
        (skip === 'city' || state.fCity === 'All' || x.city === state.fCity) &&
        (skip === 'tour' || state.fTour === 'All' || (state.fTour === 'Toured') === toured(x));
    }
    var shown = homes.filter(function (x) { return match(x, null); });
    var cmpText = function (p, q) { return String(p || '').localeCompare(String(q || ''), undefined, { sensitivity: 'base', numeric: true }); };
    var addedTime = function (x) { var m = String(x.added || '').match(/^(\d+)\/(\d+)\/(\d{4})$/); return m ? new Date(+m[3], +m[1] - 1, +m[2]).getTime() : 0; };
    shown.sort(function (a, b) {
      if (state.sortHomes === 'az') return cmpText(a.builder, b.builder) || cmpText(a.model, b.model) || cmpText(a.community, b.community) || a.id.localeCompare(b.id);
      if (state.sortHomes === 'new') return addedTime(b) - addedTime(a) || b.id.localeCompare(a.id);
      var ia = STATUS_ORDER.indexOf(a.status), ib = STATUS_ORDER.indexOf(b.status);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.id.localeCompare(b.id);
    });
    var sortSel = h('select', { 'aria-label': 'Sort homes' }, [['az', 'A to Z by builder'], ['status', 'By status'], ['new', 'Newest added first']].map(function (o) {
      return h('option', { value: o[0], selected: state.sortHomes === o[0] ? true : null }, o[1]);
    }));
    sortSel.value = state.sortHomes;
    sortSel.addEventListener('change', function () { state.sortHomes = sortSel.value; render(); });
    var sortPick = h('label', { class: 'fld filter' }, h('span', null, 'Sort'), sortSel);
    var quick = null;
    if (effectiveRole() === 'editor') {
      var links = ((state.planData && state.planData.links) || []).filter(function (l) { return /housing/i.test(l.group) && formUrl(l.url); });
      quick = h('section', { class: 'card stack' }, h('h2', null, 'Add or update'),
        links.length ? h('div', { class: 'chips' }, links.map(function (l) {
          return h('a', { class: 'btn small', href: formUrl(l.url), target: '_blank', rel: 'noopener noreferrer' }, l.name || 'Open form');
        }))
        : null);
      if (!links.length) quick = null;
    }
    function pickList(label, key, all, list, field) {
      var sel = h('select', { 'aria-label': label }, [h('option', { value: 'All' }, all + ' (' + homes.filter(function (x) { return match(x, field); }).length + ')')].concat(
        list.map(function (v) {
          var n = homes.filter(function (x) { return match(x, field) && x[field] === v; }).length;
          var all = homes.filter(function (x) { return x[field] === v; });
          var hiddenAll = all.length && all.every(hid);
          return h('option', { value: v, selected: state[key] === v ? true : null }, v + ' (' + n + (hiddenAll ? ', hidden: rejected city' : '') + ')');
        })));
      sel.value = state[key];
      sel.addEventListener('change', function () { state[key] = sel.value; render(); });
      return h('label', { class: 'fld filter' }, h('span', null, label), sel);
    }
    var anyFilter = state.filter !== 'All' || state.fBuilder !== 'All' || state.fCity !== 'All' || state.fTour !== 'All';
    var tourChips = [['Toured', 'Visited'], ['Not yet toured', 'Not visited yet']].map(function (t) {
      var n = homes.filter(function (x) { return match(x, 'tour') && (t[0] === 'Toured') === toured(x); }).length;
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.fTour === t[0]), onclick: function () { state.fTour = state.fTour === t[0] ? 'All' : t[0]; render(); } }, t[1] + ' (' + n + ')');
    });
    return h('div', { class: 'stack' },
      h('div', null, h('h1', null, 'Housing'), h('p', { class: 'lede' }, 'Every home in your listing sheet, joined with tour notes and builder contacts by Home ID.')),
      quick, canEditHome() ? addHomeForm() : null,
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by status' }, [h('span', { class: 'muted small' }, 'Status:')].concat(statuses.map(function (s) {
        return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.filter === s), onclick: function () { state.filter = s; render(); } },
          (s === 'Toured' ? 'Toured, undecided' : s) + ' (' + homes.filter(function (x) { return match(x, 'status') && (s === 'All' || x.status === s); }).length + ')');
      })).concat([h('button', { class: 'btn ghost small', type: 'button', onclick: collapseAllHomes }, 'Collapse all')])),
      h('div', { class: 'filters' }, pickList('Builder', 'fBuilder', 'All builders', builderList, 'builder'), pickList('City', 'fCity', 'All cities', cityList, 'city'), sortPick,
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by tour' }, [h('span', { class: 'muted small' }, 'Visits:')].concat(tourChips)),
        anyFilter ? h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.filter = 'All'; state.fBuilder = 'All'; state.fCity = 'All'; state.fTour = 'All'; render(); } }, 'Clear filters') : null),
      h('p', { class: 'muted small' }, 'Status is where each home stands now. "Toured, undecided" means you have visited and not decided yet. A home you visited and then rejected is under Rejected. Visits shows whether you have been to the home, whatever its status, so it is usually a bigger number.'),
      inRejected.length ? h('div', { class: 'chips', style: 'align-items:center' },
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!!state.showRejectedCities), onclick: function () { state.showRejectedCities = !state.showRejectedCities; render(); } },
          (state.showRejectedCities ? 'Showing ' : 'Show ') + inRejected.length + (inRejected.length === 1 ? ' home' : ' homes') + ' in rejected cities'),
        h('span', { class: 'muted small' }, (state.showRejectedCities ? '' : 'Hidden: ') + Object.keys(inRejected.reduce(function (m, x) { m[x.city] = 1; return m; }, {})).join(', '))) : null,
      h('div', { class: 'chips' }, h('a', { class: 'btn small', href: '#/compare' }, 'Compare homes side by side'), h('a', { class: 'btn ghost small', href: '#/builders' }, 'Builders'), h('a', { class: 'btn ghost small', href: '#/cities' }, 'Cities')),
      shown.length ? h('div', { class: 'homes' }, shown.map(homeCard)) : h('p', { class: 'muted' }, (function () {
        var hiddenMatch = state.showRejectedCities ? 0 : homes.filter(function (x) { return hid(x) && (state.filter === 'All' || x.status === state.filter) &&
          (state.fBuilder === 'All' || x.builder === state.fBuilder) && (state.fCity === 'All' || x.city === state.fCity) &&
          (state.fTour === 'All' || (state.fTour === 'Toured') === toured(x)); }).length;
        return hiddenMatch ? hiddenMatch + (hiddenMatch === 1 ? ' home matches' : ' homes match') + ' these filters but ' + (hiddenMatch === 1 ? 'is' : 'are') + ' in a rejected city. Tap Show homes in rejected cities to see ' + (hiddenMatch === 1 ? 'it.' : 'them.') : 'No homes match these filters.';
      })())
    );
  }

  /* ----- Requirements ----- */
  var TRACKED = ['Tour Notes', 'Home Listings', 'Pre-qualify', 'Not captured'];
  function trackedKind(text) {
    var t = String(text || '').toLowerCase();
    return t.indexOf('tour') === 0 ? 'Tour Notes' : t.indexOf('home listing') === 0 || t.indexOf('listing') === 0 ? 'Home Listings'
      : t.indexOf('pre-qual') === 0 || t.indexOf('prequal') === 0 ? 'Pre-qualify' : 'Not captured';
  }
  function viewRequirements() {
    var head = pageHead('Requirements', 'What you want in the new home, and where each item is checked.');
    if (!state.plan) return h('div', { class: 'stack' }, head, connectCard('Requirements'));
    if (state.planError) return h('div', { class: 'stack' }, head, planProblem());
    var P = state.planData; if (!P) return h('div', { class: 'stack' }, head);
    if (!P.hasRequirements) {
      return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'Add a Requirements tab'),
        h('p', null, 'In the Runway planning sheet, add a tab named "Requirements" with these headers in row 1, in this order:'),
        h('p', null, h('strong', null, 'Section, Group, Requirement, Detail, Where it is tracked, Priority')),
        h('p', { class: 'muted' }, 'Priority is optional. The quickest way is to copy the Requirements tab from the Retirement Research workbook: right-click its tab, choose Copy to > Existing spreadsheet, pick the planning sheet, and rename the copy to Requirements. Then choose Refresh.')));
    }
    var items = P.requirements;
    if (!items.length) return h('div', { class: 'stack' }, head, h('p', { class: 'muted' }, 'The Requirements tab has no rows yet.'));
    var counts = {}; TRACKED.forEach(function (k) { counts[k] = 0; });
    items.forEach(function (q) { counts[q.tracked]++; });
    var sections = []; var byName = {};
    items.forEach(function (q) { if (!byName[q.section]) { byName[q.section] = []; sections.push(q.section); } byName[q.section].push(q); });

    var kind = 'All', query = '', rowEls = [], cardEls = [];
    function apply() {
      var needle = query.trim().toLowerCase();
      rowEls.forEach(function (r) {
        var ok = (kind === 'All' || r.q.tracked === kind) && (!needle || (r.q.text + ' ' + r.q.detail + ' ' + r.q.group + ' ' + r.q.section).toLowerCase().indexOf(needle) >= 0);
        r.el.hidden = !ok;
      });
      cardEls.forEach(function (c) { c.el.hidden = !c.rows.some(function (r) { return !r.el.hidden; }); });
      empty.hidden = cardEls.some(function (c) { return !c.el.hidden; });
    }
    var chipEls = ['All'].concat(TRACKED).map(function (k) {
      var b = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(k === 'All'), onclick: function () {
        kind = k; chipEls.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.k === k)); }); apply();
      } }, k === 'All' ? 'All (' + items.length + ')' : k + ' (' + counts[k] + ')');
      b.dataset.k = k; return b;
    });
    var search = h('input', { type: 'search', placeholder: 'Search requirements', 'aria-label': 'Search requirements', class: 'searchbox' });
    search.addEventListener('input', function () { query = search.value; apply(); });
    var empty = h('p', { class: 'muted', hidden: true }, 'Nothing matches.');

    var cards = sections.map(function (name) {
      var rows = byName[name].map(function (q) {
        var li = h('li', { class: 'req' },
          h('div', { class: 'tbody' }, h('div', { class: 'ttitle' }, q.text),
            q.group || q.detail ? h('div', { class: 'muted small' }, [q.group, q.detail].filter(Boolean).join(' | ')) : null),
          h('div', { class: 'chips', style: 'gap:6px' },
            q.priority ? h('span', { class: 'tag' + (/must/i.test(q.priority) ? ' active' : '') }, q.priority) : null,
            h('span', { class: 'tag' + (q.tracked === 'Not captured' ? ' warn' : q.tracked === 'Pre-qualify' ? '' : ' active') }, q.tracked)));
        return { el: li, q: q };
      });
      var card = h('section', { class: 'card stack' }, h('div', { class: 'sechead' }, h('h2', null, name), h('span', { class: 'muted small' }, byName[name].length + (byName[name].length === 1 ? ' item' : ' items'))),
        h('ul', { class: 'tasks' }, rows.map(function (r) { return r.el; })));
      cardEls.push({ el: card, rows: rows }); rows.forEach(function (r) { rowEls.push(r); });
      return card;
    });
    return h('div', { class: 'stack' }, head,
      h('section', { class: 'card stack' },
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by where it is tracked' }, chipEls), search,
        h('p', { class: 'muted small' }, 'Tour Notes and Home Listings: captured when you log a tour or add a home. Pre-qualify: confirm before adding a home to the pipeline. Not captured: check it yourself on each visit.')),
      cards, empty);
  }

  /* ----- Search ----- */
  var SEARCH_GROUPS = ['Homes', 'Builders', 'Cities', 'Tours', 'Contacts', 'Planned tours', 'Tasks', 'Decisions', 'Journal', 'Documents', 'Requirements'];
  function rawFields(r, skip) {
    var out = [];
    Object.keys(r).forEach(function (k) { if (k && k !== '_row' && skip.indexOf(k) < 0 && String(r[k] || '').trim() !== '') out.push([k, String(r[k])]); });
    return out;
  }
  function openHome(id) {
    state.filter = 'All'; state.fBuilder = 'All'; state.fCity = 'All'; state.fTour = 'All';
    state.openHomes[id] = true; state.scrollTo = id;
    if (location.hash === '#/housing') render(); else location.hash = '#/housing';
  }
  function searchItems() {
    var d = state.data, P = state.planData, items = [], names = {};
    d.homes.forEach(function (x) { names[x.id] = homeName(x); });
    d.homes.forEach(function (x) {
      items.push({ kind: 'Homes', title: homeName(x), sub: [x.id, x.status, x.city, rejectedCity(x) ? 'City rejected' : ''].filter(Boolean).join(' | '), go: function () { openHome(x.id); },
        fields: [['Status', x.status], ['Builder', x.builder], ['Model', x.model], ['Community', x.community], ['City', x.city], ['Address', x.address], ['Notes', x.notes],
          ['Rejected reason', x.reason], ['Contact', x.contact], ['Phone', x.phone], ['Home ID', x.id]].filter(function (f) { return f[1]; }) });
    });
    (d.tours || []).forEach(function (r) {
      var id = r['Home ID']; if (!id) return;
      items.push({ kind: 'Tours', title: 'Tour of ' + (names[id] || id) + (r['Visit Date'] ? ' (' + r['Visit Date'] + ')' : ''), sub: id, go: function () { openHome(id); },
        fields: rawFields(r, ['Timestamp', 'Home ID', 'Which home?', 'Home Identification']) });
    });
    (d.contacts || []).forEach(function (r) {
      var id = r['Home ID'];
      items.push({ kind: 'Contacts', title: (r['Subject'] || 'Contact') + (r['Builder'] ? ' (' + r['Builder'] + ')' : ''), sub: [id, r['Date']].filter(Boolean).join(' | '), go: id ? function () { openHome(id); } : function () { go('housing'); },
        fields: rawFields(r, ['Timestamp', 'Home ID']) });
    });
    (d.plans && d.plans.list || []).filter(function (p) { return p.status === 'Planned'; }).forEach(function (p) {
      items.push({ kind: 'Planned tours', title: 'Planned tour: ' + (names[p.id] || p.id), sub: planWhen(p), go: function () { go('tours'); }, fields: [['Note', p.note], ['When', planWhen(p)]].filter(function (f) { return f[1]; }) });
    });
    (d.docs || []).forEach(function (r) {
      var url = r['URL'] || '';
      items.push({ kind: 'Documents', title: r['Title'] || 'Untitled', sub: [r['Type'] || 'Document', r['Workstream']].filter(Boolean).join(' | '), url: url, go: function () { go('documents'); },
        fields: [['Note', r['Notes']], ['Workstream', r['Workstream']], ['Type', r['Type']], ['Owner', r['Owner']]].filter(function (f) { return f[1]; }) });
    });
    ((d.builders && d.builders.list) || []).forEach(function (b) {
      items.push({ kind: 'Builders', title: b.name, sub: [b.vetting ? 'Vetting: ' + b.vetting : '', b.priority].filter(Boolean).join(' | '), go: function () { go('builders/' + enc(b.name)); },
        fields: [['Ratings', b.ratings], ['Warranty', b.warranty], ['Ask at the visit', b.ask], ['Notes', b.notes], ['Division', b.division], ['GuildQuality', b.gq]].filter(function (f) { return f[1]; }) });
    });
    ((d.cities && d.cities.list) || []).forEach(function (c) {
      items.push({ kind: 'Cities', title: c.name + (c.state ? ', ' + c.state : ''), sub: [c.county, c.rateText ? 'Tax ' + c.rateText : '', c.rejected ? 'Rejected' : ''].filter(Boolean).join(' | '), go: function () { go('cities'); },
        fields: [['Hospital', c.hospitalNote], ['Crime', c.crimeNote], ['Climate', c.climateNote], ['Diversity', c.diversityNote], ['Notes', c.notes]].filter(function (f) { return f[1]; }) });
    });
    if (P) {
      P.tasks.forEach(function (t) {
        items.push({ kind: 'Tasks', title: t.title, sub: [t.stream, t.owner, t.status].filter(Boolean).join(' | '), go: function () { go('tasks'); },
          fields: [['Notes', t.notes], ['Workstream', t.stream], ['Owner', t.owner], ['Status', t.status]].filter(function (f) { return f[1]; }) });
      });
      P.decisions.forEach(function (t) {
        items.push({ kind: 'Decisions', title: t.title, sub: [t.stream, t.status].filter(Boolean).join(' | '), go: function () { go('decisions'); },
          fields: [['Options', t.options], ['Owners', t.owners], ['Reasoning', t.reasoning], ['Workstream', t.stream], ['Status', t.status]].filter(function (f) { return f[1]; }) });
      });
      P.journal.forEach(function (e) {
        items.push({ kind: 'Journal', title: e.title, sub: [e.dateText, e.by].filter(Boolean).join(' | '), go: function () { go('journal'); }, fields: [['Entry', e.detail]].filter(function (f) { return f[1]; }) });
      });
      (P.requirements || []).forEach(function (q) {
        items.push({ kind: 'Requirements', title: q.text, sub: [q.section, q.group].filter(Boolean).join(' | '), go: function () { go('requirements'); },
          fields: [['Detail', q.detail], ['Section', q.section], ['Group', q.group]].filter(function (f) { return f[1]; }) });
      });
    }
    return items;
  }
  function searchTokens(q) { return String(q || '').toLowerCase().split(/\s+/).filter(Boolean); }
  function runQuery(q) {
    var tokens = searchTokens(q), found = [];
    if (!tokens.length) return found;
    searchItems().forEach(function (it) {
      var title = String(it.title || '').toLowerCase(), hay = title + ' ' + it.fields.map(function (f) { return f[1]; }).join(' ').toLowerCase() + ' ' + String(it.sub || '').toLowerCase();
      if (!tokens.every(function (t) { return hay.indexOf(t) >= 0; })) return;
      it.score = 1 + tokens.filter(function (t) { return title.indexOf(t) >= 0; }).length * 3;
      found.push(it);
    });
    return found.sort(function (a, b) { return b.score - a.score; });
  }
  function highlight(text, tokens) {
    var t = String(text);
    if (!tokens.length) return [t];
    var re = new RegExp('(' + tokens.map(function (x) { return x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')', 'ig');
    return t.split(re).map(function (part, i) { return i % 2 ? h('mark', null, part) : part; });
  }
  function snippetFor(it, tokens) {
    for (var i = 0; i < it.fields.length; i++) {
      var f = it.fields[i], low = String(f[1]).toLowerCase(), at = -1;
      for (var j = 0; j < tokens.length && at < 0; j++) at = low.indexOf(tokens[j]);
      if (at >= 0) {
        var from = Math.max(0, at - 50), to = Math.min(f[1].length, at + 90);
        return [h('span', { class: 'muted' }, f[0] + ': '), (from > 0 ? '...' : '')].concat(highlight(f[1].slice(from, to), tokens), [to < f[1].length ? '...' : '']);
      }
    }
    return null;
  }
  function runSearch(q) {
    q = String(q || '').trim();
    if (q.length < 2) { toast('Type at least two letters to search.', true); return; }
    state.query = q;
    if (state.route !== 'search') state.beforeSearch = location.hash || '#/overview';
    var target = '#/search/' + encodeURIComponent(q);
    if (location.hash === target) render(); else location.hash = target;
  }
  function closeSearch() {
    state.query = '';
    if (state.route === 'search') { var back = state.beforeSearch && state.beforeSearch.indexOf('#/search') !== 0 ? state.beforeSearch : '#/overview'; state.beforeSearch = ''; location.hash = back; }
  }
  function claudePrompt(q) {
    var clean = function (t) { return String(t || '').replace(/[<>]/g, '').trim(); };
    var files = [state.sheet && state.sheet.name ? '"' + clean(state.sheet.name) + '" (homes, tour notes, contacts, documents)' : '',
      state.plan && state.plan.name ? '"' + clean(state.plan.name) + '" (tasks, decisions, journal, requirements)' : ''].filter(Boolean).join(' and ');
    return 'I use a planning app called Runway. Its data is in these Google Sheets in my Google Drive: ' + files + '. Please read them and answer this question: ' + clean(q).slice(0, 500);
  }
  function askClaude(q) {
    var clean = String(q || '').replace(/[<>]/g, '').trim().slice(0, 500);
    if (!clean) { toast('Type your question first, then choose Ask Claude.', true); return; }
    try { if (navigator.clipboard) navigator.clipboard.writeText(clean); } catch (e) { /* ignore */ }
    toast('Opening Claude with your question. If the box is empty, paste it.');
    window.open('https://claude.ai/new?q=' + encodeURIComponent(claudePrompt(clean)), '_blank', 'noopener');
  }
  function searchBar() {
    var input = h('input', { type: 'search', class: 'searchbox', placeholder: 'Search Runway, or type a question to ask Claude', 'aria-label': 'Search Runway' });
    input.value = state.route === 'search' ? state.routeArg : state.query;
    var clearBtn = h('button', { class: 'btn ghost small', type: 'button', hidden: (state.route === 'search' || input.value) ? null : true, onclick: function () {
      input.value = ''; closeSearch(); clearBtn.hidden = true; input.focus();
    } }, state.route === 'search' ? 'Close search' : 'Clear');
    input.addEventListener('input', function () { state.query = input.value; clearBtn.hidden = !input.value && state.route !== 'search'; });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') runSearch(input.value);
      else if (e.key === 'Escape') { input.value = ''; closeSearch(); clearBtn.hidden = true; }
    });
    return h('div', { class: 'searchbar' }, input,
      h('button', { class: 'btn small', type: 'button', onclick: function () { runSearch(input.value); } }, 'Search'),
      h('button', { class: 'btn ghost small', type: 'button', onclick: function () { askClaude(input.value); } }, 'Ask Claude'), clearBtn);
  }
  function viewSearch() {
    var q = state.routeArg, tokens = searchTokens(q);
    var head = h('div', null, h('h1', null, 'Search'), h('button', { class: 'btn ghost small', type: 'button', onclick: closeSearch }, 'Close search and go back'), h('p', { class: 'lede' }, q ? 'Results for "' + q + '" across homes, tours, contacts, tasks, decisions, the journal, documents and requirements.' : 'Type a word or two in the box above.'));
    if (String(q).trim().length < 2) return h('div', { class: 'stack' }, head);
    var found = runQuery(q);
    var groups = SEARCH_GROUPS.map(function (g) { return { name: g, items: found.filter(function (it) { return it.kind === g; }) }; }).filter(function (g) { return g.items.length; });
    var ask = h('section', { class: 'card stack' }, h('h2', null, 'Not what you wanted?'),
      h('p', { class: 'muted' }, 'Search finds words in Runway. To ask a question in plain language, such as "which Active homes have an enclosed WC?", use Ask Claude. It opens Claude in a new tab with your question filled in. Claude reads your sheets with your own Google access. Runway sends nothing.'),
      h('button', { class: 'btn small', type: 'button', style: 'align-self:flex-start', onclick: function () { askClaude(q); } }, 'Ask Claude this'));
    if (!groups.length) return h('div', { class: 'stack' }, head, h('section', { class: 'card' }, h('p', null, 'Nothing matches "' + q + '". Try fewer or different words.')), ask);
    return h('div', { class: 'stack' }, head, h('p', { class: 'muted small', role: 'status' }, found.length + (found.length === 1 ? ' result' : ' results')),
      groups.map(function (g) {
        return h('section', { class: 'card stack' }, h('h2', null, g.name + ' (' + g.items.length + ')'),
          h('ul', { class: 'results' }, g.items.slice(0, 10).map(function (it) {
            var sn = snippetFor(it, tokens);
            var titleEl = it.url && /^https:\/\//i.test(it.url) ? h('a', { href: it.url, target: '_blank', rel: 'noopener noreferrer' }, highlight(it.title, tokens))
              : h('button', { class: 'linkbtn', type: 'button', onclick: it.go }, highlight(it.title, tokens));
            return h('li', { class: 'result' }, h('div', { class: 'ttitle' }, titleEl), it.sub ? h('div', { class: 'muted small' }, it.sub) : null, sn ? h('div', { class: 'small' }, sn) : null);
          })), g.items.length > 10 ? h('p', { class: 'muted small' }, 'Showing the first 10 of ' + g.items.length + '. Add a word to narrow it down.') : null);
      }), ask);
  }

  /* ----- Builders ----- */
  function priorityRank(b) { var m = String(b.priority || '').match(/^\s*(\d)/); return m ? +m[1] : 9; }
  function viewBuilders() {
    var head = h('div', null, h('h1', null, 'Builders'), h('p', { class: 'lede' }, 'What you know about each builder: reputation, warranty, references, and what to ask at the visit. Read from the Builders tab in the home-search sheet.'));
    head = subnav(head, 'builders');
    var B = state.data.builders;
    if (!B || !B.has) return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'Add a Builders tab'),
      h('p', null, 'In the home-search sheet, add a tab named "Builders" with these headers in row 1: Builder, Division, Website, GuildQuality, GuildQuality link, Other ratings, Warranty, References, Vetting status, Notes, Last checked, Sources, Ask at the visit, Trip priority.'),
      h('p', { class: 'muted' }, 'The quickest way is to copy the Builders tab from the Retirement Research workbook: right-click its tab, choose Copy to, Existing spreadsheet, pick the home-search sheet, and rename the copy to Builders. Then choose Refresh.')));
    var arg = state.routeArg ? normKey(state.routeArg) : '';
    var vets = ['All', 'Approved', 'Pending', 'Concern'];
    var counts = {}; vets.forEach(function (v) { counts[v] = v === 'All' ? B.list.length : B.list.filter(function (b) { return b.vetting === v; }).length; });
    var shown = B.list.filter(function (b) { return state.fVet === 'All' || b.vetting === state.fVet; }).slice().sort(function (a, c) { return priorityRank(a) - priorityRank(c) || a.name.localeCompare(c.name); });
    var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by vetting status' }, vets.map(function (v) {
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.fVet === v), onclick: function () { state.fVet = v; render(); } }, v + ' (' + counts[v] + ')');
    }));
    function row(label, val) { return val ? h('div', { class: 'brow' }, h('div', { class: 'muted small' }, label), h('div', null, val)) : null; }
    var picks = (state.compareBuilders || []).filter(function (n) { return B.list.some(function (b) { return b.name === n; }); });
    function togglePick(n) {
      var cur = picks.slice(), i = cur.indexOf(n);
      if (i >= 0) cur.splice(i, 1); else { if (cur.length >= 3) { toast('Compare up to three builders at a time.', true); return; } cur.push(n); }
      state.compareBuilders = cur; render();
    }
    var ordered = B.list.slice().sort(function (a, c) { return priorityRank(a) - priorityRank(c) || a.name.localeCompare(c.name); });
    var firstPicks = ordered.filter(function (b) { return priorityRank(b) === 1; }).slice(0, 3).map(function (b) { return b.name; });
    var chosen = picks.map(function (n) { return B.list.filter(function (b) { return b.name === n; })[0]; });
    var cmp = null;
    if (chosen.length >= 2) {
      var rows = [];
      var line = function (label, f) { rows.push(h('tr', null, h('th', { scope: 'row' }, label), chosen.map(function (b) { return h('td', null, f(b)); }))); };
      line('Vetting', function (b) { return b.vetting ? vetTag(b, '') : ''; });
      line('Trip priority', function (b) { return b.priority; });
      line('Ratings', function (b) { return b.ratings; });
      line('GuildQuality', function (b) { return b.gq; });
      line('Warranty', function (b) { return b.warranty; });
      line('References', function (b) { return b.refs; });
      line('Your homes', function (b) { return state.data.homes.filter(function (x) { return builderFor(x) === b; }).map(function (x) { return homeName(x) + ' (' + x.status + ')'; }).join('; '); });
      line('Active cities', function (b) { var c = builderCities(b); return c.level === 'none' ? h('span', { class: 'tag warn' }, 'No active cities') : c.active.join(', '); });
      line('Ask at the visit', function (b) { return b.ask; });
      line('Notes', function (b) { return b.notes; });
      line('Division', function (b) { return b.division; });
      line('Website', function (b) { return b.website && /^https:\/\//i.test(b.website) ? h('a', { href: b.website, target: '_blank', rel: 'noopener noreferrer' }, 'Open') : b.website; });
      line('Last checked', function (b) { return b.checked; });
      cmp = h('section', { class: 'card scroll cmp-scroll' }, h('table', { class: 'cmp' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), chosen.map(function (b) { return h('th', { scope: 'col' }, b.name); }))), h('tbody', null, rows)));
    }
    var cmpCard = h('section', { class: 'card stack' }, h('h2', null, 'Compare builders'),
      h('p', { class: 'muted small' }, picks.length === 1 ? 'Pick one more to see them side by side.' : 'Pick two or three builders to see them side by side.'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Builders to compare' }, ordered.map(function (b) {
        return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(picks.indexOf(b.name) >= 0), onclick: function () { togglePick(b.name); } }, b.name);
      })),
      h('div', { class: 'chips' }, firstPicks.length >= 2 ? h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.compareBuilders = firstPicks; render(); } }, 'Pick my To-tour builders') : null,
        picks.length ? h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.compareBuilders = []; render(); } }, 'Clear') : null));
    var cards = shown.map(function (b) {
      var homes = state.data.homes.filter(function (x) { return builderFor(x) === b; });
      var contacts = (state.data.contacts || []).filter(function (c) { var nm = normKey(c['Builder']); return nm && (nm === normKey(b.name) || normKey(b.name).indexOf(nm) === 0 || nm.indexOf(normKey(b.name)) === 0); }).slice(0, 3);
      var bc = builderCities(b);
      var open = state.openBuilders[b.name] !== undefined ? state.openBuilders[b.name] : (arg && normKey(b.name) === arg);
      return h('details', { class: 'card builder', 'data-builder': b.name, open: open ? true : null, ontoggle: function (e) { state.openBuilders[b.name] = e.target.open; } },
        h('summary', null, h('div', { class: 'chips', style: 'gap:8px;align-items:center' }, h('strong', null, b.name), vetTag(b, ''), b.priority ? h('span', { class: 'tag' }, b.priority) : null, bc.level === 'none' ? h('span', { class: 'tag warn' }, 'No active cities') : null),
          b.ratings ? h('div', { class: 'muted small' }, shortText(b.ratings, 160)) : null),
        h('div', { class: 'stack', style: 'margin-top:12px' },
          bc.level === 'none' ? h('div', { class: 'small' }, h('strong', null, 'No active cities: '), 'all ' + bc.homes.length + (bc.homes.length === 1 ? ' home' : ' homes') + ' from this builder ' + (bc.homes.length === 1 ? 'is' : 'are') + ' in ' + bc.rejected.join(', ') + ', which you rejected. Look for this builder\'s communities in other cities, or restore the city on the Cities page.')
            : bc.level === 'some' ? h('div', { class: 'small muted' }, bc.nRej + ' of ' + bc.homes.length + ' homes are in a rejected city (' + bc.rejected.join(', ') + '). Active: ' + bc.active.join(', ') + '.') : null,
          b.ask ? h('div', { class: 'askbox' }, h('strong', null, 'Ask at the visit'), h('div', null, b.ask)) : null,
          row('Division', b.division), row('Website', b.website && /^https:\/\//i.test(b.website) ? h('a', { href: b.website, target: '_blank', rel: 'noopener noreferrer' }, b.website) : b.website),
          row('GuildQuality', b.gq ? [b.gq, b.gqLink && /^https:\/\//i.test(b.gqLink) ? [' ', h('a', { href: b.gqLink, target: '_blank', rel: 'noopener noreferrer' }, 'Profile')] : null] : ''),
          row('Ratings', b.ratings), row('Warranty', b.warranty), row('References', b.refs), row('Notes', b.notes),
          row('Last checked', b.checked), row('Sources', b.sources),
          homes.length ? h('div', null, h('div', { class: 'muted small' }, 'Your homes from this builder'), h('div', { class: 'chips' }, homes.map(function (x) {
            return h('button', { class: 'chip', type: 'button', onclick: function () { openHome(x.id); } }, homeName(x) + ' | ' + x.status + (rejectedCity(x) ? ' | city rejected' : ''));
          }))) : null,
          contacts.length ? h('div', null, h('div', { class: 'muted small' }, 'Recent contacts'), h('ul', { class: 'list' }, contacts.map(function (c) {
            return h('li', null, [c['Date'], c['Contact Name'], c['Subject']].filter(Boolean).join(' | '));
          }))) : null));
    });
    return h('div', { class: 'stack' }, head, cmpCard, cmp, h('section', { class: 'card stack' }, chips, h('p', { class: 'muted small' }, 'Sorted by trip priority. Vetting status is set in the sheet: Approved, Pending or Concern.')),
      cards.length ? cards : h('p', { class: 'muted' }, 'No builders match.'));
  }

  /* ----- Tours ----- */
  function viewTours() {
    var d = state.data, today = startOfToday(), homes = {};
    d.homes.forEach(function (x) { homes[x.id] = x; });
    var head = h('div', null, h('h1', null, 'Tours'), h('p', { class: 'lede' }, 'Your planned house visits, day by day. Choose Completed to see tours you have already logged. Times are Central time. Change a plan from the home\'s card or in the Tour Plans tab of the sheet.'));
    var all = d.plans.list.filter(function (p) { return p.status === 'Planned' && p.date && homes[p.id]; }).sort(function (a, b) {
      var ca = parseClock(a.time), cb = parseClock(b.time);
      return a.date - b.date || (ca ? ca.h * 60 + ca.m : 9999) - (cb ? cb.h * 60 + cb.m : 9999);
    });
    var doneAll = d.plans.list.filter(function (p) { return p.status === 'Done' && p.date && homes[p.id]; }).sort(function (a, b) {
      var ca = parseClock(a.time), cb = parseClock(b.time);
      return b.date - a.date || (cb ? cb.h * 60 + cb.m : 0) - (ca ? ca.h * 60 + ca.m : 0);
    });
    if (!all.length && !doneAll.length) return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'No tours planned yet'),
      h('p', { class: 'muted' }, 'Open a home on the Housing page and use Plan a tour, or add rows to the Tour Plans tab of the sheet.')));
    function skey(p) { var r = String(p.rawStatus || '').toLowerCase(); return r === 'confirmed' ? 'Confirmed' : r === 'requested' ? 'Requested' : 'Planned'; }
    var sf = state.tourStatus || 'All';
    if (sf === 'Completed' && !doneAll.length) sf = 'All';
    var showDone = sf === 'Completed';
    function pass(p) { return sf === 'All' || skey(p) === sf; }
    var upcomingAll = all.filter(function (p) { return p.date >= today; });
    var late = showDone ? [] : all.filter(function (p) { return p.date < today && pass(p); }), upcoming = showDone ? [] : upcomingAll.filter(pass);
    var days = [], byDay = {};
    (showDone ? doneAll : upcoming).forEach(function (p) { var k = p.dateText; if (!byDay[k]) { byDay[k] = { date: p.date, items: [] }; days.push(byDay[k]); } byDay[k].items.push(p); });
    function statusTag(p) {
      var r = String(p.rawStatus || '').toLowerCase();
      return h('span', { class: 'tag' + (r === 'confirmed' ? ' active' : r === 'requested' ? ' warn' : '') }, r === 'confirmed' ? 'Confirmed' : r === 'requested' ? 'Requested' : 'Planned');
    }
    function item(p) {
      var x = homes[p.id], link = calendarLink(x, p), where = String(x.salesAddr || x.address || '').trim();
      var digits = String(x.phone || '').replace(/[^0-9+]/g, '');
      var actions = [];
      actions.push(h('button', { class: 'btn ghost small', type: 'button', onclick: function () { openHome(x.id); } }, 'Open home'));
      if (where) actions.push(rawLink('btn ghost small', 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where), 'Directions', where));
      if (/^\+?[0-9]{7,15}$/.test(digits)) actions.push(rawLink('btn ghost small', 'tel:' + digits, 'Call' + (x.contact ? ' ' + x.contact.split(/\s+/)[0] : '')));
      if (showDone && (x.visits || []).length) actions.push(h('button', { class: 'btn small', type: 'button', onclick: function () { state.openTourNotes[x.id] = true; openHome(x.id); } }, 'View tour notes'));
      if (!showDone && link) actions.push(rawLink('btn ghost small', link, 'Add to Google Calendar'));
      if (!showDone && canEditHome() && (d.tourHead || []).length) actions.push(rawLink('btn small', '#/tour/' + x.id, 'Log a tour'));
      var hay = [homeName(x), x.builder, x.model, x.community, x.city, x.contact, x.address, x.salesAddr, p.note, p.time, skey(p)].filter(Boolean).join(' ').toLowerCase();
      return h('li', { class: 'result tour-item', 'data-q': hay },
        h('div', { class: 'chips', style: 'gap:8px;align-items:center' }, h('strong', null, p.time ? clockText(p.time) : 'Time not set'), h('span', null, homeName(x)), showDone ? h('span', { class: 'tag active' }, 'Completed') : statusTag(p), tagFor(x.status), rejectedCity(x) ? h('span', { class: 'tag warn' }, 'City rejected') : null),
        h('div', { class: 'muted small' }, [x.community, x.city].filter(Boolean).join(', ')),
        p.note ? h('div', { class: 'small' }, p.note) : null,
        h('div', { class: 'chips linkrow' }, actions));
    }
    var dayCards = days.map(function (dd) {
      var cities = []; dd.items.forEach(function (p) { var c = homes[p.id].city; if (c && cities.indexOf(c) < 0) cities.push(c); });
      var label = dd.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      return h('section', { class: 'card stack tour-day' }, h('h2', null, label), h('p', { class: 'muted small' }, dd.items.length + (dd.items.length === 1 ? (showDone ? ' tour completed' : ' tour') : (showDone ? ' tours completed' : ' tours')) + (cities.length ? ' | ' + cities.join(', ') : '')),
        h('ul', { class: 'results' }, dd.items.map(item)));
    });
    var actionsTop = h('div', { class: 'chips' },
      h('button', { class: 'btn small', type: 'button', onclick: function () {
        var ev = []; upcomingAll.forEach(function (p) { ev = ev.concat(icsEvent(homes[p.id], p)); }); saveIcs(ev, 'runway-tours.ics');
      } }, 'Download all as a calendar file (.ics)'),
      h('button', { class: 'btn ghost small', type: 'button', onclick: function () { try { window.print(); } catch (e) { /* ignore */ } } }, 'Print'));
    var lateCard = late.length ? h('section', { class: 'card stack tour-day' }, h('h2', null, 'Planned but not yet logged'),
      h('ul', { class: 'results' }, late.map(item))) : null;
    var clash = all.filter(function (p) { return rejectedCity(homes[p.id]); });
    var clashCard = clash.length ? h('section', { class: 'card stack' }, h('h2', null, 'Tours in a rejected city'),
      h('p', { class: 'small' }, clash.length + (clash.length === 1 ? ' planned tour is' : ' planned tours are') + ' in a city you rejected. Delete ' + (clash.length === 1 ? 'it' : 'them') + ' from the Tour Plans tab, or restore the city on the Cities page.')) : null;
    var counts = { All: all.length, Confirmed: 0, Requested: 0, Planned: 0, Completed: doneAll.length };
    all.forEach(function (p) { counts[skey(p)] += 1; });
    var input = h('input', { type: 'search', id: 'tour-search', maxlength: '80', placeholder: 'Search by builder, model, community, city or contact', 'aria-label': 'Search tours', autocomplete: 'off', value: state.tourQuery || '' });
    var clearBtn = h('button', { class: 'btn ghost small', type: 'button' }, 'Clear');
    var tally = h('p', { class: 'muted small', role: 'status' });
    var noMatch = h('p', { class: 'muted', role: 'status', style: 'display:none' }, 'No tours match. ');
    var noLink = h('button', { class: 'btn ghost small', type: 'button' }, 'Clear search and filters');
    noMatch.append(noLink);
    var statusChips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by status' }, ['All', 'Confirmed', 'Requested', 'Planned', 'Completed'].map(function (n) {
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(sf === n), onclick: function () { state.tourStatus = n; render(); } }, n + ' (' + counts[n] + ')');
    }));
    var filterCard = h('section', { class: 'card stack' }, h('label', { for: 'tour-search', class: 'small' }, 'Search tours'), h('div', { class: 'chips', style: 'gap:8px;align-items:center' }, input, clearBtn), statusChips, tally);
    var root = h('div', { class: 'stack' }, head, clashCard, filterCard, !showDone && upcoming.length ? actionsTop : null, lateCard, dayCards, noMatch);
    function applyQ() {
      var terms = String(state.tourQuery || '').toLowerCase().split(/\s+/).filter(Boolean), shown = 0, total = 0;
      Array.prototype.forEach.call(root.querySelectorAll('.tour-item'), function (li) {
        var q = li.getAttribute('data-q') || '', ok = terms.every(function (t) { return q.indexOf(t) >= 0; });
        li.style.display = ok ? '' : 'none'; total += 1; if (ok) shown += 1;
      });
      Array.prototype.forEach.call(root.querySelectorAll('.tour-day'), function (card) {
        var any = Array.prototype.some.call(card.querySelectorAll('.tour-item'), function (li) { return li.style.display !== 'none'; });
        card.style.display = any ? '' : 'none';
      });
      var filtering = terms.length || sf !== 'All';
      var pool = showDone ? doneAll.length : all.length;
      tally.textContent = filtering ? 'Showing ' + shown + ' of ' + pool + (pool === 1 ? ' tour' : ' tours') + '.' : '';
      noMatch.style.display = filtering && !shown ? '' : 'none';
      clearBtn.style.display = state.tourQuery ? '' : 'none';
    }
    input.addEventListener('input', function () { state.tourQuery = input.value; applyQ(); });
    clearBtn.addEventListener('click', function () { state.tourQuery = ''; input.value = ''; applyQ(); input.focus(); });
    noLink.addEventListener('click', function () { state.tourQuery = ''; state.tourStatus = 'All'; render(); });
    applyQ();
    return root;
  }

  /* ----- Cities ----- */
  function cityLevelTag(v) {
    var l = String(v || '').toLowerCase();
    var bad = l === 'elevated' || l === 'high';
    return h('span', { class: 'tag' + (l === 'strong' || l === 'low' ? ' active' : bad ? ' warn' : '') }, v);
  }
  function viewCities() {
    var head = h('div', null, h('h1', null, 'Cities'), h('p', { class: 'lede' }, 'Compare the places your homes are in: tax, hospitals, crime, weather and more, from the Cities tab in the home-search sheet.'));
    head = subnav(head, 'cities');
    var C = state.data.cities;
    if (!C || !C.has) return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'Add a Cities tab'),
      h('p', null, 'In the home-search sheet, add a tab named "Cities" with these headers in row 1: City, State, County, Location ID, Property tax rate, Median home price, Hospital access, Hospital note, Crime, Crime note, Climate risk, Climate note, Diversity, Diversity note, Notes, Last checked, Sources.'),
      h('p', { class: 'muted' }, 'Then choose Refresh. The Retirement Research workbook has a Locations tab with the same kind of data that you can copy from.')));
    var ordered = C.list.slice().map(function (c) { var hs = homesInCity(c); return { c: c, homes: hs, open: hs.filter(function (x) { return x.status !== 'Rejected'; }).length }; }).sort(function (a, b) { return b.open - a.open || b.homes.length - a.homes.length || a.c.name.localeCompare(b.c.name); });
    var active = ordered.filter(function (o) { return !o.c.rejected; }), rejectedList = ordered.filter(function (o) { return o.c.rejected; });
    var picks = (state.compareCities || []).filter(function (n) { return C.list.some(function (c) { return c.name === n && !c.rejected; }); });
    function togglePick(n) {
      var cur = picks.slice(), i = cur.indexOf(n);
      if (i >= 0) cur.splice(i, 1); else { if (cur.length >= 3) { toast('Compare up to three cities at a time.', true); return; } cur.push(n); }
      state.compareCities = cur; render();
    }
    var chosen = picks.map(function (n) { return ordered.filter(function (o) { return o.c.name === n; })[0]; });
    var cmp = null;
    if (chosen.length >= 2) {
      var rows = [];
      var line = function (label, f) { rows.push(h('tr', null, h('th', { scope: 'row' }, label), chosen.map(function (o) { return h('td', null, f(o)); }))); };
      var live = function (o) { return o.homes.filter(function (x) { return x.status !== 'Rejected'; }); };
      line('County', function (o) { return [o.c.county, o.c.state].filter(Boolean).join(', '); });
      line('Property tax rate', function (o) { return o.c.rateText; });
      line('Tax on a $500,000 home', function (o) { return o.c.rate === null ? '' : money(Math.round(o.c.rate * 500000)) + ' a year'; });
      line('Median home price', function (o) { return o.c.median === null ? '' : money(o.c.median); });
      line('Hospital access', function (o) { return o.c.hospital ? [cityLevelTag(o.c.hospital), ' ', o.c.hospitalNote] : o.c.hospitalNote; });
      line('Crime', function (o) { return o.c.crime ? [cityLevelTag(o.c.crime), ' ', o.c.crimeNote] : o.c.crimeNote; });
      line('Climate risk', function (o) { return o.c.climate ? [cityLevelTag(o.c.climate), ' ', o.c.climateNote] : o.c.climateNote; });
      line('Diversity', function (o) { return o.c.diversity ? [o.c.diversity, ' ', o.c.diversityNote] : o.c.diversityNote; });
      line('Your homes here', function (o) { var l = live(o); return l.length + ' open' + (o.homes.length > l.length ? ', ' + (o.homes.length - l.length) + ' rejected' : ''); });
      line('Price range of open homes', function (o) { var p = live(o).map(function (x) { return x.price; }).filter(function (v) { return v; }); return p.length ? money(Math.min.apply(null, p)) + ' to ' + money(Math.max.apply(null, p)) : ''; });
      line('Notes', function (o) { return o.c.notes; });
      line('Last checked', function (o) { return o.c.checked; });
      cmp = h('section', { class: 'card scroll cmp-scroll' }, h('table', { class: 'cmp' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), chosen.map(function (o) { return h('th', { scope: 'col' }, o.c.name); }))), h('tbody', null, rows)));
    }
    var firstPicks = active.filter(function (o) { return o.open; }).slice(0, 3).map(function (o) { return o.c.name; });
    var cmpCard = h('section', { class: 'card stack' }, h('h2', null, 'Compare cities'),
      h('p', { class: 'muted small' }, picks.length === 1 ? 'Pick one more to see them side by side.' : 'Pick two or three cities to see them side by side.'),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Cities to compare' }, active.map(function (o) {
        return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(picks.indexOf(o.c.name) >= 0), onclick: function () { togglePick(o.c.name); } }, o.c.name + ' (' + o.homes.length + ')');
      })),
      h('div', { class: 'chips' }, firstPicks.length >= 2 ? h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.compareCities = firstPicks; render(); } }, 'Pick the cities with the most open homes') : null,
        picks.length ? h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.compareCities = []; render(); } }, 'Clear') : null));
    function row(label, val) { return val ? h('div', { class: 'brow' }, h('div', { class: 'muted small' }, label), h('div', null, val)) : null; }
    function cardFor(o) {
      var c = o.c, counts = {};
      o.homes.forEach(function (x) { counts[x.status] = (counts[x.status] || 0) + 1; });
      var summary = Object.keys(counts).map(function (k) { return counts[k] + ' ' + k; }).join(', ');
      return h('details', { class: 'card builder' + (c.rejected ? ' muted-card' : ''), 'data-city': c.name },
        h('summary', null, h('div', { class: 'chips', style: 'gap:8px;align-items:center' }, h('strong', null, c.name + (c.state ? ', ' + c.state : '')), h('span', { class: 'tag' }, o.homes.length + (o.homes.length === 1 ? ' home' : ' homes'))),
          h('div', { class: 'muted small' }, [c.rateText ? 'Tax ' + c.rateText : '', c.median !== null ? 'Median ' + money(c.median) : '', summary].filter(Boolean).join(' | '))),
        h('div', { class: 'stack', style: 'margin-top:12px' },
          c.rejected ? h('div', { class: 'small' }, h('strong', null, 'Rejected' + (c.rejectedOn ? ' on ' + c.rejectedOn : '') + ': '), c.reason || 'No reason recorded.') : null,
          cityControl(c, o.homes), row('County', c.county), row('Property tax rate', c.rateText), row('Median home price', c.median === null ? '' : money(c.median)),
          row('Hospital access', c.hospital ? [cityLevelTag(c.hospital), ' ', c.hospitalNote] : c.hospitalNote), row('Crime', c.crime ? [cityLevelTag(c.crime), ' ', c.crimeNote] : c.crimeNote),
          row('Climate risk', c.climate ? [cityLevelTag(c.climate), ' ', c.climateNote] : c.climateNote), row('Diversity', c.diversity ? [c.diversity, ' ', c.diversityNote] : c.diversityNote),
          row('Notes', c.notes), row('Last checked', c.checked), row('Sources', c.sources),
          o.homes.length ? h('div', null, h('div', { class: 'muted small' }, 'Your homes here'), h('div', { class: 'chips' }, o.homes.map(function (x) {
            return h('button', { class: 'chip', type: 'button', onclick: function () { openHome(x.id); } }, homeName(x) + ' | ' + x.status);
          }))) : null));
    }
    var cards = active.map(cardFor);
    var rejectedSection = rejectedList.length ? h('details', { class: 'card stack', 'data-rejected-cities': '1' },
      h('summary', null, h('strong', null, 'Rejected cities (' + rejectedList.length + ')'), ' ', h('span', { class: 'muted small' }, rejectedList.map(function (o) { return o.c.name; }).join(', '))),
      h('div', { class: 'stack', style: 'margin-top:12px' }, rejectedList.map(cardFor))) : null;
    return h('div', { class: 'stack' }, head, cmpCard, cmp, cards, rejectedSection);
  }

  /* ----- Compare ----- */
  function viewCompare() {
    var d = state.data, homes = d.homes.filter(function (x) { return state.showRejectedCities || !rejectedCity(x); });
    var head = subnav(pageHead('Compare homes', 'Pick up to six homes and see them side by side. Active homes are chosen to start.'), 'compare');
    if (!homes.length) return h('div', { class: 'stack' }, head, h('p', { class: 'muted' }, 'No homes yet.'));
    var ids = state.compareIds;
    if (!ids) { ids = homes.filter(function (x) { return x.status === 'Active'; }).map(function (x) { return x.id; }).slice(0, 6); state.compareIds = ids; }
    ids = ids.filter(function (id) { return homes.some(function (x) { return x.id === id; }); });
    var picked = ids.map(function (id) { return homes.filter(function (x) { return x.id === id; })[0]; });
    var chips = homes.map(function (x) {
      var on = ids.indexOf(x.id) >= 0;
      return h('button', { class: 'chip', type: 'button', 'aria-pressed': String(on), onclick: function () {
        var cur = (state.compareIds || []).slice(), i = cur.indexOf(x.id);
        if (i >= 0) cur.splice(i, 1); else { if (cur.length >= 6) { toast('Compare up to six homes at a time.', true); return; } cur.push(x.id); }
        state.compareIds = cur; render();
      } }, homeName(x));
    });
    var controls = h('section', { class: 'card stack' }, h('div', { class: 'chips', role: 'group', 'aria-label': 'Homes to compare' }, chips),
      h('div', { class: 'chips' }, h('button', { class: 'chip', type: 'button', 'aria-pressed': String(state.compareDiff), onclick: function () { state.compareDiff = !state.compareDiff; render(); } }, 'Show only requirement differences'),
        h('button', { class: 'chip', type: 'button', onclick: function () { state.compareIds = homes.filter(function (x) { return x.status === 'Active'; }).map(function (x) { return x.id; }).slice(0, 6); render(); } }, 'Reset to Active homes')));
    if (!picked.length) return h('div', { class: 'stack' }, head, controls, h('p', { class: 'muted' }, 'Choose at least one home above.'));

    var P = state.planData && state.planData.requirements && state.planData.requirements.length ? state.planData : null;
    var rows = [];
    function section(label) { rows.push(h('tr', { class: 'section' }, h('th', { colspan: String(picked.length + 1), scope: 'colgroup' }, label))); }
    function line(label, cells) { rows.push(h('tr', null, h('th', { scope: 'row' }, label), cells.map(function (c) { return h('td', null, c); }))); }
    function perSqft(x) { return x.price && x.sqft ? '$' + Math.round(x.price / x.sqft) + ' per sq ft' : ''; }
    function latestContact(x) {
      var best = null;
      x.contacts.forEach(function (c) { var dt = parseDate(c['Date']); if (!best || (dt && (!best.dt || dt > best.dt))) best = { c: c, dt: dt }; });
      return best ? (best.c['Date'] ? best.c['Date'] + ': ' : '') + (best.c['Subject'] || 'Contact') : '';
    }
    function followUp(x) {
      var f = x.contacts.filter(function (c) { return /^y/i.test(col(c, /^action required/i)); })[0];
      return f ? (col(f, /^next action/i) || f['Subject'] || 'Follow up') + (col(f, /^due date/i) ? ' (due ' + col(f, /^due date/i) + ')' : '') : '';
    }
    section('The basics');
    line('Status', picked.map(function (x) { return tagFor(x.status); }));
    line('Community', picked.map(function (x) { return [x.community, x.city].filter(Boolean).join(', '); }));
    if (d.builders && d.builders.has) {
      line('Builder vetting', picked.map(function (x) { var b = builderFor(x); return b ? vetTag(b, '') : ''; }));
      line('Builder rating', picked.map(function (x) { var b = builderFor(x); return b ? shortText(b.ratings, 140) : ''; }));
    }
    line('List price', picked.map(function (x) { return x.price !== null ? money(x.price) : ''; }));
    line('With upgrades', picked.map(function (x) { return x.upgrade !== null && x.upgrade !== x.price ? money(x.upgrade) : ''; }));
    line('Price per sq ft', picked.map(perSqft));
    line('Square feet', picked.map(function (x) { return x.sqft ? String(x.sqft) : ''; }));
    line('Beds and baths', picked.map(function (x) { return [x.beds ? x.beds + ' bed' : '', x.baths ? x.baths + ' bath' : ''].filter(Boolean).join(', '); }));
    line('Garage', picked.map(function (x) { return x.garage; }));
    line('HOA monthly', picked.map(function (x) { var v = x.tour ? tourValue(x.tour, 'HOA Monthly') : ''; return v ? (/^\d/.test(v) ? '$' + v : v) : ''; }));
    section('Where you stand');
    line('Toured', picked.map(function (x) { return x.visit || (x.tour && x.tour['Visit Date']) || 'Not yet'; }));
    line('Tour decision', picked.map(function (x) { return x.tour ? x.tour['Decision'] || '' : ''; }));
    line('Latest contact', picked.map(latestContact));
    line('Open follow-up', picked.map(followUp));
    line('Pros', picked.map(function (x) { return x.tour ? x.tour['Pros'] || '' : ''; }));
    line('Cons', picked.map(function (x) { return x.tour ? x.tour['Cons'] || '' : ''; }));
    line('Listing', picked.map(function (x) { return x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open listing') : ''; }));
    if (P) {
      section('Requirements');
      line('Summary', picked.map(function (x) {
        var m = reqSummary(x);
        return h('span', { class: 'tag' + (m.mustFail ? ' warn' : '') }, m.yes + ' met, ' + m.no + ' not met, ' + (m.pref ? prefText(m.pref) + ', ' : '') + m.unk + ' unknown');
      }));
      var shown = 0;
      P.requirements.forEach(function (q) {
        var st = picked.map(function (x) { return reqStatus(x, q); });
        var same = st.every(function (r) { return r.result === st[0].result; });
        if (state.compareDiff && same) return;
        shown++;
        line(q.text, st.map(function (r) { return h('span', { class: 'tag' + ((r.result === 'No' && !isPref(q)) || r.result === 'Conflict' ? ' warn' : r.result === 'Yes' ? ' active' : '') }, r.result === 'Unknown' ? '?' : r.result); }));
      });
      if (!shown) rows.push(h('tr', null, h('td', { colspan: String(picked.length + 1) }, 'The selected homes have the same answer on every requirement.')));
    }
    var grid = h('table', { class: 'cmp' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), picked.map(function (x) { return h('th', { scope: 'col' }, h('div', null, homeName(x)), h('div', { class: 'muted small' }, x.id)); }))),
      h('tbody', null, rows));
    return h('div', { class: 'stack' }, head, controls, h('section', { class: 'card scroll' }, grid));
  }

  /* ----- Journal ----- */
  function addJournalForm(P) {
    var title = keep('journal', 'title', h('input', { type: 'text', maxlength: '200', placeholder: 'A moment worth remembering' }));
    var date = h('input', { type: 'date' });
    var d0 = new Date(); date.value = d0.getFullYear() + '-' + pad(d0.getMonth() + 1, 2) + '-' + pad(d0.getDate(), 2);
    keep('journal', 'date', date);
    var detail = keep('journal', 'detail', h('textarea', { rows: '4', maxlength: '2000', placeholder: 'What happened, and how it felt' }));
    return h('details', formAttrs('journal', true), h('summary', null, 'Add an entry'),
      h('div', { class: 'stack', style: 'margin-top:14px' },
        field('Title', title), field('Date', date), field('Details (optional)', detail),
        h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          if (!title.value.trim()) { toast('Give the entry a title.', true); return; }
          submit('journal', save(addJournal({ title: title.value.trim(), date: date.value, detail: detail.value.trim() }), 'Entry added'));
        } }, 'Save entry')));
  }
  function viewJournal() {
    var head = pageHead('Journal', 'Moments from the journey, in your own words.');
    if (!state.plan) return h('div', { class: 'stack' }, head, connectCard('The journal'));
    if (state.planError) return h('div', { class: 'stack' }, head, planProblem());
    var P = state.planData; if (!P) return h('div', { class: 'stack' }, head);
    if (!P.hasJournal) {
      return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'Add a Journal tab'),
        h('p', null, 'In the Runway planning sheet, add a tab named "Journal" with these headers in row 1, in this order:'),
        h('p', null, h('strong', null, 'Entry ID, Date, Title, Detail, Logged by')),
        h('p', { class: 'muted' }, 'Then choose Refresh.')));
    }
    var list = P.journal.slice().sort(function (a, b) { return (b.date ? b.date.getTime() : 0) - (a.date ? a.date.getTime() : 0); });
    return h('div', { class: 'stack' }, head,
      canEditPlan() ? addJournalForm(P) : h('p', { class: 'muted small' }, 'You can read every entry. Only people with edit access to the planning sheet can add them.'),
      list.length ? list.map(function (e) {
        return h('section', { class: 'card stack', style: 'gap:6px' }, h('h2', null, e.title),
          h('div', { class: 'muted small' }, [e.dateText, e.by].filter(Boolean).join(' | ')),
          e.detail ? h('p', { style: 'white-space:pre-wrap' }, e.detail) : null);
      }) : h('p', { class: 'muted' }, 'No entries yet.'));
  }

  function viewChronology() {
    var d = state.data, names = {}, ev = [], seen = {};
    d.homes.forEach(function (x) { names[x.id] = homeName(x); });
    function addTour(id, dateStr, detail) {
      var dt = parseDate(dateStr); if (!dt) return;
      var key = id + '|' + dt.getTime(); if (seen[key]) return; seen[key] = true;
      ev.push({ date: dt, tag: 'Tour', title: 'Toured ' + (names[id] || id || 'a home'), detail: detail || '' });
    }
    d.tours.forEach(function (t) { addTour(t['Home ID'], t['Visit Date'], [t['Decision'], t['Decision Notes']].filter(Boolean).join('. ')); });
    d.homes.forEach(function (x) { addTour(x.id, x.visit, x.reason); });
    d.contacts.forEach(function (c) {
      var dt = parseDate(c['Date']); if (!dt) return;
      ev.push({ date: dt, tag: 'Contact', title: c['Subject'] || 'Contact',
        detail: [c['Contact Name'], c['Builder']].filter(Boolean).join(', ') + (c['Summary'] ? ': ' + c['Summary'] : '') });
    });
    if (state.planData) {
      state.planData.tasks.forEach(function (t) {
        var dt = t.status === 'Done' ? parseDate(t.completedOn) : null;
        if (dt) ev.push({ date: dt, tag: 'Task', title: 'Done: ' + t.title, detail: [t.stream, t.completedBy ? 'by ' + t.completedBy : ''].filter(Boolean).join(', ') });
      });
      state.planData.journal.forEach(function (e) {
        if (e.date) ev.push({ date: e.date, tag: 'Journal', title: e.title, detail: e.detail });
      });
      state.planData.decisions.forEach(function (x) {
        var dt = x.status === 'Decided' ? parseDate(x.decidedOn) : null;
        if (dt) ev.push({ date: dt, tag: 'Decision', title: 'Decided: ' + x.title, detail: x.reasoning });
      });
    }
    d.plans.list.forEach(function (p) {
      if (p.status !== 'Planned' || !p.date) return;
      var late = p.date < startOfToday();
      ev.push({ date: p.date, tag: 'Planned', title: (late ? 'Planned tour, not yet logged: ' : 'Planned tour: ') + (names[p.id] || p.id), detail: [p.time ? 'At ' + clockText(p.time) : '', p.note].filter(Boolean).join('. ') });
    });
    tripList().forEach(function (t) {
      var sd = tripDate(t.startDate); if (!sd || isAllTrips(t)) return;
      ev.push({ date: sd, tag: 'Trip', title: t.name, detail: tripRange(t) + '. Expenses are on the Trips page.' });
    });
    var target = new Date(C.TARGET_DATE + 'T00:00:00');
    ev.push({ date: target, tag: 'Milestone', title: 'Target date', detail: '' });
    ev.sort(function (a, b) { return a.date - b.date; });
    var now = new Date(), rows = [], placed = false;
    function row(e, kind) {
      return h('div', { class: 'ev' + (kind === 'today' ? ' today-row' : '') },
        h('div', { class: 'when' }, kind === 'today' ? 'Today' : fmtDate(e.date).replace(/, (\d{4})$/, ''), h('small', null, kind === 'today' ? '' : String(e.date.getFullYear()))),
        h('div', { class: 'rail' }, h('div', { class: 'dot ' + kind }), h('div', { class: 'line' })),
        h('div', { class: 'what' }, kind === 'today' ? h('h3', null, 'You are here') : [h('span', { class: 'tag' }, e.tag), h('h3', null, e.title), e.detail ? h('p', { class: 'muted' }, e.detail) : null]));
    }
    ev.forEach(function (e) {
      if (!placed && e.date > now) { rows.push(row({ date: now }, 'today')); placed = true; }
      rows.push(row(e, e.date > now ? 'future' : ''));
    });
    if (!placed) rows.push(row({ date: now }, 'today'));
    return h('div', { class: 'stack' },
      pageHead('Chronology', 'The journey in order: tours, builder contacts, finished tasks, decisions and journal entries.'),
      h('section', { class: 'card' }, h('div', { class: 'tl' }, rows)));
  }

  var DOC_TYPES = ['Document', 'Video', 'Article', 'Form', 'Other'];
  function isVideoUrl(u) { return /^https:\/\/([a-z0-9-]+\.)?(youtube\.com|youtu\.be|vimeo\.com)\//i.test(String(u || '')); }
  function addDocForm() {
    var d = state.data, hasType = d.docsHead.indexOf('Type') >= 0, hasNotes = d.docsHead.indexOf('Notes') >= 0;
    var title = keep('doc', 'title', h('input', { type: 'text', maxlength: '200', placeholder: 'What it is' }));
    var url = keep('doc', 'url', h('input', { type: 'url', maxlength: '800', placeholder: 'https://', inputmode: 'url' }));
    var type = keep('doc', 'type', h('select', null, DOC_TYPES.map(function (t) { return h('option', { value: t }, t); })));
    url.addEventListener('change', function () { if (type.value === 'Document' && isVideoUrl(url.value)) { type.value = 'Video'; setDraft('doc.type', 'Video'); } });
    var notes = keep('doc', 'notes', h('input', { type: 'text', maxlength: '300', placeholder: 'One line: what to take from it' }));
    var names = {};
    ((state.planData && state.planData.streams) || []).forEach(function (n) { names[n] = true; });
    (d.docs || []).forEach(function (r) { if (r['Workstream']) names[r['Workstream']] = true; });
    var stream = keep('doc', 'stream', h('input', { type: 'text', list: 'doc-streams', maxlength: '60' }));
    var dl = h('datalist', { id: 'doc-streams' }, Object.keys(names).map(function (n) { return h('option', { value: n }); }));
    var home = keep('doc', 'home', h('select', null, h('option', { value: '' }, 'Not about one home'), d.homes.map(function (x) { return h('option', { value: x.id }, homeFormLabel(x)); })));
    var owner = keep('doc', 'owner', h('input', { type: 'text', maxlength: '40' }));
    var sens = keep('doc', 'sens', h('select', null, h('option', { value: 'Normal' }, 'Normal'), h('option', { value: 'Sensitive' }, 'Sensitive')));
    var review = keep('doc', 'review', h('input', { type: 'date' }));
    return h('details', formAttrs('doc'), h('summary', null, 'Add a link'),
      h('div', { class: 'stack', style: 'margin-top:14px' },
        h('p', { class: 'muted small' }, 'Add the link only. A Drive file stays in Drive, and Runway does not change who can open it, so share the file in Drive first. Never add account numbers, SSNs or passwords.'),
        field('Title', title), field('Link (https)', url),
        hasType ? field('Type', type) : null, hasNotes ? field('Note (optional)', notes) : null,
        !hasType || !hasNotes ? h('p', { class: 'muted small' }, 'To keep a Type and a Note, add columns named Type and Notes to the Documents & Links tab.') : null,
        field('Workstream', stream), dl, field('About a home (optional)', home), field('Owner (optional)', owner),
        field('Sensitivity', sens), field('Review date (optional)', review),
        h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', disabled: state.saving ? true : null, onclick: function () {
          var link = url.value.trim();
          if (!title.value.trim()) { toast('Give it a title.', true); return; }
          if (!/^https:\/\//i.test(link)) { toast('The link must start with https://', true); return; }
          var dup = (d.docs || []).some(function (r) { return String(r['URL'] || '').trim() === link; });
          if (dup) { toast('That link is already in the list.', true); return; }
          submit('doc', save(addDocument({ title: title.value.trim(), url: link, type: type.value, notes: notes.value.trim(), stream: stream.value.trim(), homeId: home.value,
            owner: owner.value.trim(), sensitivity: sens.value, review: review.value }), 'Link added'));
        } }, 'Add link')));
  }
  function viewDocuments() {
    var docs = state.data.docs;
    var head = h('div', null, h('h1', null, 'Documents and videos'), h('p', { class: 'lede' }, 'Links and files, listed from the Documents & Links tab. Runway lists them; the files and videos stay where they are.'));
    if (docs === null) return h('div', { class: 'stack' }, head, h('section', { class: 'card' }, h('p', null, 'Runway could not find a tab named "Documents & Links". Add it, then choose Refresh.')));
    var form = canEditHome() && state.data.docsHead.length ? addDocForm() : null;
    if (!docs.length) return h('div', { class: 'stack' }, head, form, h('section', { class: 'card' }, h('p', null, 'Nothing here yet.' + (form ? '' : ' Add a row in the Documents & Links tab.'))));

    var items = docs.map(function (r, i) {
      var url = r['URL'] || (r['Drive file ID'] ? 'https://drive.google.com/open?id=' + encodeURIComponent(r['Drive file ID']) : '');
      return { r: r, i: i, url: url, type: r['Type'] || 'Document', stream: r['Workstream'] || '', added: parseDate(r['Added on']) };
    }).sort(function (a, b) { return ((b.added ? b.added.getTime() : 0) - (a.added ? a.added.getTime() : 0)) || (b.i - a.i); });
    var types = {}, streams = {};
    items.forEach(function (it) { types[it.type] = true; if (it.stream) streams[it.stream] = true; });
    var typeList = Object.keys(types).sort(), streamList = Object.keys(streams).sort();

    var q = '', tFilter = 'All', sFilter = 'All', rowEls = [];
    var count = h('span', { class: 'muted small', role: 'status' });
    var empty = h('p', { class: 'muted', hidden: true }, 'Nothing matches.');
    function apply() {
      var needle = q.trim().toLowerCase(), n = 0;
      rowEls.forEach(function (x) {
        var it = x.it, ok = (tFilter === 'All' || it.type === tFilter) && (sFilter === 'All' || it.stream === sFilter) &&
          (!needle || [it.r['Title'], it.r['Notes'], it.stream, it.type, it.r['Owner']].join(' ').toLowerCase().indexOf(needle) >= 0);
        x.el.hidden = !ok; if (ok) n++;
      });
      count.textContent = n === items.length ? items.length + (items.length === 1 ? ' item' : ' items') : n + ' of ' + items.length + ' items';
      empty.hidden = n > 0;
    }
    var search = h('input', { type: 'search', class: 'searchbox', placeholder: 'Search titles and notes', 'aria-label': 'Search titles and notes' });
    search.addEventListener('input', function () { q = search.value; apply(); });
    function picker(label, all, list, set) {
      var sel = h('select', { 'aria-label': label }, [h('option', { value: 'All' }, all)].concat(list.map(function (v) { return h('option', { value: v }, v); })));
      sel.addEventListener('change', function () { set(sel.value); apply(); });
      return h('label', { class: 'fld filter' }, h('span', null, label), sel);
    }
    var list = items.map(function (it) {
      var r = it.r, meta = [r['Added by'] ? 'Added by ' + r['Added by'] : '', r['Added on'] || '', r['Review date'] ? 'Review by ' + r['Review date'] : ''].filter(Boolean).join(' | ');
      var li = h('li', { class: 'doc' },
        h('div', { class: 'chips', style: 'gap:6px' }, h('span', { class: 'tag' + (it.type === 'Video' ? ' active' : '') }, it.type),
          it.stream ? h('span', { class: 'tag' }, it.stream) : null, r['Home ID'] ? h('span', { class: 'tag' }, r['Home ID']) : null,
          /sensitive/i.test(r['Sensitivity'] || '') ? h('span', { class: 'tag warn' }, 'Sensitive') : null),
        h('div', { class: 'ttitle' }, it.url ? h('a', { href: it.url, target: '_blank', rel: 'noopener noreferrer' }, r['Title'] || 'Untitled') : (r['Title'] || 'Untitled')),
        r['Notes'] ? h('div', { class: 'doc-note' }, r['Notes']) : null,
        meta ? h('div', { class: 'muted small' }, meta) : null);
      rowEls.push({ el: li, it: it });
      return li;
    });
    var controls = h('section', { class: 'card stack' }, search,
      h('div', { class: 'filters' }, picker('Type', 'All types', typeList, function (v) { tFilter = v; }), picker('Workstream', 'All workstreams', streamList, function (v) { sFilter = v; })), count);
    apply();
    return h('div', { class: 'stack' }, head, form, controls, h('ul', { class: 'doclist' }, list), empty);
  }

  function viewSheets() {
    function row(title, file, onChange, role, extra) {
      return h('section', { class: 'card stack' }, h('h2', null, title),
        file ? h('p', null, h('strong', null, file.name || 'Chosen sheet'), role ? h('span', { class: 'tag', style: 'margin-left:8px' }, role === 'editor' ? 'You can edit' : role === 'viewer' ? 'View only' : 'Role unknown') : null) : h('p', { class: 'muted' }, 'Not connected.'),
        extra || null,
        h('div', { class: 'chips' }, h('button', { class: 'btn small', type: 'button', onclick: onChange }, file ? 'Change sheet' : 'Choose sheet')));
    }
    return h('div', { class: 'stack' }, pageHead('Sheets', 'The two Google Sheets Runway reads. Runway can open only the files you choose here.'),
      row('Home-search sheet', state.sheet, doPick, state.role),
      row('Runway planning sheet', state.plan, doPickPlan, state.planRole),
      h('section', { class: 'card stack' }, h('h2', null, 'About'),
        h('p', null, 'Runway version ' + APP_VERSION), h('p', null, h('a', { href: 'privacy.html' }, 'Privacy policy'))));
  }

  /* ---------- Trips: read-only trip expenses ---------- */
  // Each entry in RUNWAY_CONFIG.TRIPS is one Google Sheet. Runway reads its Expenses tab and, when there is one, its Trips tab.
  // Columns are matched by header name, never by position. An Expenses tab with a Trip column is an all-trips sheet: the page
  // then offers a trip picker and a "Move-related only" toggle (from the Trips tab's Move-related column). Totals, categories
  // and years are worked out here from the expense rows. Runway only ever reads these sheets; nothing here writes to them.
  var TRIP_SORTS = [['date-desc', 'Date, newest first'], ['date-asc', 'Date, oldest first'], ['amount-desc', 'Amount, highest first'], ['amount-asc', 'Amount, lowest first'], ['merchant', 'Merchant, A to Z']];
  var NO_TRIP = '__none__';
  var EXP_COLS = { date: ['date'], merchant: ['merchant'], category: ['category'], amount: ['amount'], method: ['payment method', 'payment', 'method'], paidBy: ['paid by'], source: ['source'], note: ['notes', 'note'], trip: ['trip'] };
  var EXP_REQUIRED = [['date', 'Date'], ['merchant', 'Merchant'], ['category', 'Category'], ['amount', 'Amount']];
  var TRIP_COLS = { name: ['trip', 'trip name'], start: ['start', 'start date'], end: ['end', 'end date'], move: ['move-related', 'move related', 'related to move', 'related to the move'] };
  function resetTripF() { state.tripF = { cat: 'All', from: '', to: '', sort: 'date-desc', trip: 'All', move: false }; }
  function tripList() { return Array.isArray(C.TRIPS) ? C.TRIPS : []; }
  function tripById(id) { var l = tripList(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
  function tripState(t) {
    if (!state.trips[t.id]) state.trips[t.id] = { file: loadStore('runway.trip.' + t.id), data: null, loading: false, started: false, error: null, loadedAt: null };
    return state.trips[t.id];
  }
  // Local dates only, so a date never slips a day. Accepts M/D/YYYY, YYYY-MM-DD and a Sheets serial number.
  function tripDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? new Date(1899, 11, 30 + Math.floor(v)) : null;
    var s = String(v).trim(), m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    return parseDate(s);
  }
  function tripNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = String(v === null || v === undefined ? '' : v).trim();
    if (!s) return null;
    var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    var n = num(s.replace(/[()\-]/g, ''));
    return n === null ? null : (neg ? -Math.abs(n) : n);
  }
  function cents(n) { return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0); }
  function tripCell(r, i) { return r && r[i] !== undefined && r[i] !== null ? r[i] : ''; }
  function tripKey(s) { return String(s === undefined || s === null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }
  function round2(n) { return Math.round(n * 100) / 100; }
  // Maps each wanted column to its position in the header row (-1 when the sheet has no such header).
  function headerMap(row, spec) {
    var names = (row || []).map(function (c) { return String(c === undefined || c === null ? '' : c).trim().toLowerCase(); });
    var map = {};
    Object.keys(spec).forEach(function (k) {
      map[k] = -1;
      for (var j = 0; j < spec[k].length && map[k] < 0; j++) map[k] = names.indexOf(spec[k][j]);
    });
    return map;
  }
  function sheetCol(r, i) { return i < 0 ? '' : tripCell(r, i); }
  // A sheet that covers many trips, such as "Travel Expenses". It is flagged in config (allTrips: true) or spans more than a year.
  function isAllTrips(t) {
    if (t && t.allTrips === true) return true;
    var s = tripDate(t && t.startDate), e = tripDate(t && t.endDate);
    return !!(s && e && e - s > 400 * 86400000);
  }
  function parseTripData(resp, hasTripsTab) {
    var vr = (resp && resp.valueRanges) || [];
    var exp = (vr[0] && vr[0].values) || [], trp = hasTripsTab ? ((vr[1] && vr[1].values) || []) : [];
    var hm = headerMap(exp[0], EXP_COLS);
    var missing = EXP_REQUIRED.filter(function (p) { return hm[p[0]] < 0; }).map(function (p) { return p[1]; });
    if (missing.length) { var me = new Error('Missing column: ' + missing.join(', ')); me.missing = missing; throw me; }
    var list = [];
    exp.slice(1).forEach(function (r, i) {
      var blank = !r || r.every(function (c) { return String(c === undefined || c === null ? '' : c).trim() === ''; });
      if (blank) return;
      var rawDate = sheetCol(r, hm.date), amount = tripNum(sheetCol(r, hm.amount)), merchant = String(sheetCol(r, hm.merchant)).trim();
      if (!merchant && amount === null) return;
      var note = String(sheetCol(r, hm.note)).trim(), trip = String(sheetCol(r, hm.trip)).trim();
      list.push({ row: i + 2, date: tripDate(rawDate), dateText: typeof rawDate === 'number' ? '' : String(rawDate).trim(), merchant: merchant || '(no merchant)',
        category: String(sheetCol(r, hm.category)).trim() || 'Uncategorized', amount: amount === null ? 0 : amount, method: String(sheetCol(r, hm.method)).trim(), paidBy: String(sheetCol(r, hm.paidBy)).trim(),
        source: String(sheetCol(r, hm.source)).trim(), note: note, pending: /^pending/i.test(note), trip: trip, tripKey: tripKey(trip) });
    });
    // Trips tab: one row per trip. Move-related is Yes or No; anything else counts as not yet decided.
    var tm = headerMap(trp[0], TRIP_COLS), trips = [], byKey = {};
    if (hasTripsTab && tm.name >= 0) {
      trp.slice(1).forEach(function (r) {
        var name = String(sheetCol(r, tm.name)).trim(), k = tripKey(name); if (!name || byKey[k]) return;
        var mv = String(sheetCol(r, tm.move)).trim();
        byKey[k] = { name: name, key: k, start: tripDate(sheetCol(r, tm.start)), end: tripDate(sheetCol(r, tm.end)), move: /^(y|true|1)/i.test(mv) ? true : /^(n|false|0)/i.test(mv) ? false : null, listed: true };
        trips.push(byKey[k]);
      });
    }
    var hasTripCol = hm.trip >= 0, noTripCount = 0;
    if (hasTripCol) {
      list.forEach(function (x) {
        if (!x.tripKey) { noTripCount++; return; }
        if (!byKey[x.tripKey]) { byKey[x.tripKey] = { name: x.trip, key: x.tripKey, start: null, end: null, move: null, listed: false }; trips.push(byKey[x.tripKey]); }
      });
    }
    return { expenses: list, trips: trips, tripByKey: byKey, hasTripCol: hasTripCol, hasMove: hasTripsTab && tm.move >= 0, noTripCount: noTripCount };
  }
  function tripExplain(e) {
    var m = String(e && e.message || '');
    if (e && e.missing) return { title: 'The Expenses tab is missing a column', body: 'Row 1 of the Expenses tab needs a header named ' + e.missing.join(', ') + '. Runway finds columns by their header name.', action: 'retry' };
    if ((typeof navigator !== 'undefined' && navigator.onLine === false) || (e && e.name === 'TypeError') || /failed to fetch|network/i.test(m))
      return { title: 'You appear to be offline', body: 'Connect to the internet, then choose Retry.', action: 'retry' };
    if (e && e.status === 401) return { title: 'Your sign-in expired', body: 'Sign in again, then choose Retry.', action: 'signin' };
    if (e && (e.status === 403 || e.status === 404)) return { title: 'Runway cannot open the trip sheet', body: 'Runway can only open a file you choose. Choose it again. If that fails, ask the owner to share the sheet with this Google account.', action: 'pick' };
    if (/Unable to parse range/i.test(m)) return { title: 'That sheet is missing a tab', body: 'The trip sheet needs an Expenses tab. An all-trips sheet also uses a Trips tab.', action: 'retry' };
    var x = explain(e || new Error('')); x.action = x.action === 'pick' ? 'pick' : x.action === 'signin' ? 'signin' : 'retry'; return x;
  }
  function sheetTab(titles, want) {
    for (var i = 0; i < titles.length; i++) if (String(titles[i]).trim().toLowerCase() === want) return titles[i];
    return null;
  }
  function quoteTab(n) { return "'" + String(n).replace(/'/g, "''") + "'"; }
  function loadTrip(t) {
    var ts = tripState(t); if (!ts.file) return Promise.resolve();
    ts.started = true; ts.loading = true; ts.error = null; render();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { ts.error = tripExplain(new Error('offline')); ts.loading = false; render(); return Promise.resolve(); }
    var base = 'https://sheets.googleapis.com/v4/spreadsheets/' + enc(t.spreadsheetId);
    // Ask which tabs exist first, so a sheet without a Trips tab (like the old Nashville sheet) still loads.
    return api(base + '?fields=' + enc('sheets.properties.title')).then(function (meta) {
      var titles = ((meta && meta.sheets) || []).map(function (s) { return s.properties && s.properties.title; });
      var ex = sheetTab(titles, 'expenses'), tr = sheetTab(titles, 'trips');
      if (!ex) throw new Error('Unable to parse range: Expenses');
      var ranges = [quoteTab(ex) + '!A1:Z']; if (tr) ranges.push(quoteTab(tr) + '!A1:Z');
      var url = base + '/values:batchGet?' + ranges.map(function (r) { return 'ranges=' + enc(r); }).join('&') +
        '&majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING';
      return api(url).then(function (r) { ts.data = parseTripData(r, !!tr); ts.loadedAt = new Date(); });
    }).catch(function (e) { ts.error = tripExplain(e); })
      .then(function () { ts.loading = false; render(); });
  }
  function doPickTrip(t) {
    pickSheet('Choose the "' + t.name + '" expenses sheet').then(function (s) {
      if (!s) return;
      if (s.id !== t.spreadsheetId) { toast('That is not the expenses sheet for "' + t.name + '". Choose "' + t.name + '" again.', true); return; }
      var ts = tripState(t); ts.file = { id: s.id, name: s.name }; saveStore('runway.trip.' + t.id, ts.file); ts.data = null; ts.started = false;
      return loadTrip(t);
    }).catch(function (e) { toast(explain(e).title, true); });
  }
  function tripPhase(t) {
    var s = tripDate(t.startDate), e = tripDate(t.endDate), today = startOfToday();
    if (!s || !e) return { label: '', kind: '' };
    if (today < s) { var n = Math.round((s - today) / 86400000); return { label: n === 1 ? 'Starts tomorrow' : 'Starts in ' + n + ' days', kind: 'upcoming' }; }
    if (today <= e) return { label: 'In progress', kind: 'now' };
    return { label: 'Past', kind: 'past' };
  }
  function rangeText(s, e) {
    if (!s || !e) return s ? fmtDate(s) : e ? fmtDate(e) : '';
    return s.getFullYear() === e.getFullYear() ? fmtDate(s).replace(/, \d{4}$/, '') + ' to ' + fmtDate(e) : fmtDate(s) + ' to ' + fmtDate(e);
  }
  function tripRange(t) { return rangeText(tripDate(t.startDate), tripDate(t.endDate)); }
  function viewTripsList() {
    var head = pageHead('Trips', 'Spending for each trip, read from its Google Sheet. Runway only reads the sheet and never changes it.');
    var list = tripList().slice();
    if (!list.length) return h('div', { class: 'stack' }, head, h('section', { class: 'card' }, h('p', { class: 'muted' }, 'No trips are set up yet.')));
    var open = list.filter(function (t) { return isAllTrips(t) || tripPhase(t).kind !== 'past'; }).sort(function (a, b) { return String(a.startDate).localeCompare(String(b.startDate)); });
    var past = list.filter(function (t) { return !isAllTrips(t) && tripPhase(t).kind === 'past'; }).sort(function (a, b) { return String(b.startDate).localeCompare(String(a.startDate)); });
    return h('div', { class: 'stack' }, head, open.concat(past).map(function (t) {
      var ts = tripState(t), all = isAllTrips(t), ph = all ? { label: '', kind: '' } : tripPhase(t);
      return h('section', { class: 'card stack', 'data-trip': t.id },
        h('div', { class: 'chips', style: 'align-items:center' }, h('h2', null, h('a', { href: '#/trips/' + enc(t.id) }, t.name)), ph.label ? h('span', { class: 'tag' + (ph.kind === 'now' ? ' active' : ph.kind === 'upcoming' ? ' warn' : '') }, ph.label) : null),
        h('p', { class: 'muted' }, all ? 'Every trip, with a picker for each one.' : tripRange(t)),
        ts.data ? h('p', null, h('strong', null, cents(round2(ts.data.expenses.reduce(function (s, x) { return s + x.amount; }, 0)))), ' across ' + ts.data.expenses.length + (ts.data.expenses.length === 1 ? ' item' : ' items') +
          (ts.data.hasTripCol ? ' and ' + ts.data.trips.length + (ts.data.trips.length === 1 ? ' trip' : ' trips') : '')) : null,
        h('a', { class: 'btn small', href: '#/trips/' + enc(t.id), style: 'align-self:flex-start' }, 'Open'));
    }));
  }
  function tripFilterRows(D) {
    var f = state.tripF, from = f.from ? tripDate(f.from) : null, to = f.to ? tripDate(f.to) : null;
    var rows = D.expenses.filter(function (x) {
      if (f.cat !== 'All' && x.category !== f.cat) return false;
      if ((from || to) && !x.date) return false;
      if (from && x.date < from) return false;
      if (to && x.date > to) return false;
      return true;
    });
    var k = f.sort;
    rows.sort(function (a, b) {
      var r = 0;
      if (k === 'amount-desc') r = b.amount - a.amount;
      else if (k === 'amount-asc') r = a.amount - b.amount;
      else if (k === 'merchant') r = a.merchant.toLowerCase().localeCompare(b.merchant.toLowerCase());
      else {
        var ta = a.date ? a.date.getTime() : null, tb = b.date ? b.date.getTime() : null;
        if (ta === null && tb === null) r = 0; else if (ta === null) return 1; else if (tb === null) return -1;
        else r = k === 'date-asc' ? ta - tb : tb - ta;
      }
      return r || a.row - b.row;
    });
    return rows;
  }
  // The rows for the chosen trip and the Move-related toggle. Everything on the page below the pickers is worked out from these.
  function tripScope(D) {
    var f = state.tripF, moveOnly = !!(f.move && D.hasMove);
    return D.expenses.filter(function (x) {
      if (D.hasTripCol && f.trip !== 'All' && (f.trip === NO_TRIP ? x.tripKey !== '' : x.tripKey !== f.trip)) return false;
      if (moveOnly) { var tr = D.tripByKey[x.tripKey]; if (!tr || tr.move !== true) return false; }
      return true;
    });
  }
  function tallyBy(rows, keyFn) {
    var m = {}, order = [];
    rows.forEach(function (x) { var k = keyFn(x); if (!m[k]) { m[k] = { name: k, total: 0, items: 0 }; order.push(k); } m[k].total += x.amount; m[k].items++; });
    return order.map(function (k) { m[k].total = round2(m[k].total); return m[k]; });
  }
  function expenseMeta(x) { return [x.paidBy ? 'Paid by ' + x.paidBy : '', x.method, x.source].filter(Boolean).join(' · '); }
  function tripExpenses(D, showTrip) {
    var f = state.tripF;
    var cats = []; D.expenses.forEach(function (x) { if (cats.indexOf(x.category) < 0) cats.push(x.category); });
    var countBy = {}; D.expenses.forEach(function (x) { countBy[x.category] = (countBy[x.category] || 0) + 1; });
    var chipEls = ['All'].concat(cats).map(function (c) {
      return h('button', { class: 'chip', type: 'button', 'data-cat': c, 'aria-pressed': String(f.cat === c), onclick: function () { f.cat = c; paint(); } }, c === 'All' ? 'All (' + D.expenses.length + ')' : c + ' (' + countBy[c] + ')');
    });
    var from = h('input', { type: 'date', id: 'trip-from', value: f.from }), to = h('input', { type: 'date', id: 'trip-to', value: f.to });
    var sort = h('select', { id: 'trip-sort' }, TRIP_SORTS.map(function (s) { return h('option', { value: s[0] }, s[1]); }));
    sort.value = f.sort;
    from.addEventListener('change', function () { f.from = from.value; paint(); });
    to.addEventListener('change', function () { f.to = to.value; paint(); });
    sort.addEventListener('change', function () { f.sort = sort.value; paint(); });
    var clear = h('button', { class: 'btn ghost small', type: 'button', onclick: function () { f.cat = 'All'; f.from = ''; f.to = ''; from.value = ''; to.value = ''; paint(); } }, 'Clear filters');
    var status = h('p', { class: 'muted small', role: 'status' }), box = h('div', { class: 'stack' });
    function paint() {
      chipEls.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-cat') === f.cat)); });
      var rows = tripFilterRows(D), sum = rows.reduce(function (s, x) { return s + x.amount; }, 0);
      var filtered = f.cat !== 'All' || f.from || f.to;
      clear.hidden = !filtered;
      status.textContent = 'Showing ' + rows.length + ' of ' + D.expenses.length + (D.expenses.length === 1 ? ' expense' : ' expenses') + '. Total ' + cents(sum) + '.';
      box.replaceChildren();
      if (!rows.length) { box.appendChild(h('p', { class: 'muted' }, 'No expenses match these filters.')); return; }
      box.appendChild(h('ul', { class: 'trip-cards' }, rows.map(function (x) {
        return h('li', { class: 'trip-card' },
          h('div', { class: 'row1' }, h('span', null, x.merchant), h('span', { class: 'amt' + (x.amount < 0 ? ' refund' : '') }, cents(x.amount))),
          h('div', { class: 'chips' }, h('span', { class: 'muted small' }, x.date ? fmtDate(x.date) : (x.dateText || 'No date')), h('span', { class: 'tag' }, x.category),
            showTrip && x.trip ? h('span', { class: 'tag' }, x.trip) : null,
            x.amount < 0 ? h('span', { class: 'tag active' }, 'Refund') : null, x.pending ? h('span', { class: 'tag warn' }, 'Pending') : null),
          expenseMeta(x) ? h('div', { class: 'muted small' }, expenseMeta(x)) : null,
          x.note ? h('div', { class: 'small' }, x.note) : null);
      })));
      var heads = ['Date', 'Merchant', 'Category'].concat(showTrip ? ['Trip'] : [], ['Paid by', 'Payment', 'Notes']);
      box.appendChild(h('div', { class: 'trip-table-wrap' }, h('table', { class: 'trip-table' },
        h('thead', null, h('tr', null, heads.map(function (c) { return h('th', { scope: 'col' }, c); }), h('th', { scope: 'col', class: 'num' }, 'Amount'))),
        h('tbody', null, rows.map(function (x) {
          return h('tr', null, h('td', null, x.date ? fmtDate(x.date) : (x.dateText || '')), h('td', null, x.merchant), h('td', null, x.category), showTrip ? h('td', null, x.trip) : null, h('td', null, x.paidBy), h('td', null, x.method),
            h('td', null, x.pending ? h('span', { class: 'tag warn' }, 'Pending') : null, x.amount < 0 ? h('span', { class: 'tag active' }, 'Refund') : null, x.note),
            h('td', { class: 'num' }, cents(x.amount)));
        })))));
    }
    var sec = h('section', { class: 'card stack', 'data-trip-expenses': '1' }, h('h2', null, 'Expenses'),
      h('div', { class: 'chips', 'aria-label': 'Filter by category' }, chipEls),
      h('div', { class: 'trip-filters' }, h('label', null, 'From', from), h('label', null, 'To', to), h('label', null, 'Sort by', sort), clear), status, box);
    paint();
    return sec;
  }
  // A bar list (By category, By year). Bars show each row's share of the money spent, ignoring refunds.
  function tripBars(title, rows, attr, ariaWhat) {
    var pos = rows.reduce(function (s, c) { return s + Math.max(0, c.total); }, 0);
    var els = rows.map(function (c) {
      var pct = pos > 0 ? Math.round(Math.max(0, c.total) / pos * 100) : 0, bar = h('div', { class: 'sbar', role: 'img', 'aria-label': c.name + ' is ' + pct + ' percent of ' + ariaWhat }, h('i', null));
      bar.firstChild.style.width = pct + '%';
      var o = { class: 'trip-cat' }; o[attr] = c.name;
      return h('div', o, h('span', { class: 'name' }, c.name, h('span', { class: 'muted small' }, ' · ' + c.items + (c.items === 1 ? ' item' : ' items') + (pos > 0 ? ' · ' + pct + '%' : ''))), h('span', { class: 'amt' }, cents(c.total)), bar);
    });
    return h('section', { class: 'card stack' }, h('h2', null, title), els.length ? els : h('p', { class: 'muted' }, 'Nothing spent yet.'));
  }
  function viewTrip(id) {
    var t = tripById(id), back = tripList().length > 1 ? h('a', { class: 'small', href: '#/trips' }, 'Trips') : null;
    if (!t) return h('div', { class: 'stack' }, h('a', { class: 'small', href: '#/trips' }, 'Trips'), pageHead('Trip not found', 'There is no trip with that address.'), h('section', { class: 'card' }, h('a', { class: 'btn small', href: '#/trips' }, 'See all trips')));
    var all = isAllTrips(t), ts = tripState(t), ph = all ? { label: '', kind: '' } : tripPhase(t), f = state.tripF;
    var actions = h('div', { class: 'chips' },
      ts.file ? h('button', { class: 'btn small', type: 'button', disabled: ts.loading ? true : null, onclick: function () { loadTrip(t); } }, ts.loading ? 'Loading' : 'Refresh') : null,
      ts.file && effectiveRole() !== 'viewer' ? h('a', { class: 'btn ghost small', href: 'https://docs.google.com/spreadsheets/d/' + enc(t.spreadsheetId) + '/edit', target: '_blank', rel: 'noopener noreferrer' }, 'Open sheet') : null);
    var head = h('div', { class: 'stack' }, back, pageHead(t.name, all ? 'Every trip, read from one Google Sheet. Runway only reads the sheet and never changes it.' : tripRange(t) + (ph.label ? ' · ' + ph.label : '')), actions);
    if (!ts.file) return h('div', { class: 'stack' }, head, h('section', { class: 'card stack' }, h('h2', null, 'Connect the trip sheet'),
      h('p', { class: 'muted' }, all ? 'The expenses for every trip live in one Google Sheet. Choose it once and Runway remembers it on this device. Runway only reads it.' : 'The expenses for this trip live in their own Google Sheet. Choose it once and Runway remembers it on this device. Runway only reads it.'),
      h('button', { class: 'btn', type: 'button', style: 'align-self:flex-start', onclick: function () { doPickTrip(t); } }, 'Choose trip sheet')));
    if (!ts.started && !ts.loading) { ts.started = true; setTimeout(function () { loadTrip(t); }, 0); }
    var err = ts.error ? h('div', { class: 'alert', role: 'alert' }, h('strong', null, ts.error.title), h('span', null, ts.error.body),
      h('div', { style: 'margin-top:10px', class: 'chips' },
        ts.error.action === 'pick' ? h('button', { class: 'btn small', type: 'button', onclick: function () { doPickTrip(t); } }, 'Choose trip sheet') : null,
        ts.error.action === 'signin' ? h('button', { class: 'btn small', type: 'button', onclick: function () { doSignIn('').then(function () { return loadTrip(t); }); } }, 'Sign in again') : null,
        h('button', { class: ts.error.action === 'retry' ? 'btn small' : 'btn ghost small', type: 'button', onclick: function () { loadTrip(t); } }, 'Retry'))) : null;
    var D = ts.data;
    if (!D) return h('div', { class: 'stack' }, head, err, ts.loading ? screenLoading() : null);
    if (!D.expenses.length) return h('div', { class: 'stack' }, head, err, h('section', { class: 'card stack' }, h('p', { class: 'muted small' }, 'Trip total'), h('div', { class: 'trip-total', 'data-trip-total': '1' }, cents(0)), h('p', null, '0 items')),
      h('section', { class: 'card' }, h('p', { class: 'muted' }, 'No expenses yet. Add them in the trip sheet, then choose Refresh.')));
    if (!D.hasMove) f.move = false;
    if (!D.hasTripCol) f.trip = 'All';
    var scopeBox = h('div', { class: 'stack' }), controls = null, picker = null;
    function moveOnly() { return !!(f.move && D.hasMove); }
    function fillPicker() {
      var opts = [h('option', { value: 'All' }, 'All trips')], values = ['All'];
      D.trips.forEach(function (tr) { if (moveOnly() && tr.move !== true) return; opts.push(h('option', { value: tr.key }, tr.name)); values.push(tr.key); });
      if (D.noTripCount && !moveOnly()) { opts.push(h('option', { value: NO_TRIP }, '(No trip named)')); values.push(NO_TRIP); }
      if (values.indexOf(f.trip) < 0) f.trip = 'All';
      picker.replaceChildren();
      opts.forEach(function (o) { picker.appendChild(o); });
      picker.value = f.trip;
    }
    function paintScope() {
      var rows = tripScope(D), total = round2(rows.reduce(function (s, x) { return s + x.amount; }, 0));
      var sel = !D.hasTripCol || f.trip === 'All' ? null : f.trip === NO_TRIP ? { name: '(No trip named)', start: null, end: null, move: null } : D.tripByKey[f.trip];
      var label = !D.hasTripCol ? 'Trip total' : sel ? sel.name : moveOnly() ? 'All move-related trips' : 'All trips';
      var dates = sel && (sel.start || sel.end) ? rangeText(sel.start, sel.end) : '';
      var skipped = moveOnly() ? D.expenses.filter(function (x) { var tr = D.tripByKey[x.tripKey]; return !tr || tr.move === null; }).length : 0;
      scopeBox.replaceChildren();
      scopeBox.appendChild(h('section', { class: 'card stack' }, h('p', { class: 'muted small' }, label), h('div', { class: 'trip-total', 'data-trip-total': '1' }, cents(total)),
        h('p', null, rows.length + (rows.length === 1 ? ' item' : ' items')),
        dates || (sel && D.hasMove && sel.move !== null) ? h('div', { class: 'chips' }, dates ? h('span', { class: 'muted small' }, dates) : null,
          sel && D.hasMove && sel.move !== null ? h('span', { class: 'tag' + (sel.move ? ' active' : '') }, sel.move ? 'Move-related' : 'Not move-related') : null) : null,
        skipped ? h('p', { class: 'muted small' }, skipped + (skipped === 1 ? ' expense is' : ' expenses are') + ' on a trip with no Yes or No in the Trips tab, so ' + (skipped === 1 ? 'it is' : 'they are') + ' left out here.') : null,
        ts.loadedAt ? h('p', { class: 'muted small' }, 'Loaded ' + ts.loadedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) : null));
      if (!rows.length) { scopeBox.appendChild(h('section', { class: 'card' }, h('p', { class: 'muted' }, 'No expenses for this choice.'))); return; }
      if (D.hasTripCol) {
        var yrs = tallyBy(rows, function (x) { return x.date ? String(x.date.getFullYear()) : 'No date'; }).sort(function (a, b) { return a.name === 'No date' ? 1 : b.name === 'No date' ? -1 : a.name.localeCompare(b.name); });
        var yb = tripBars('By year', yrs, 'data-year-row', 'the spending'); yb.setAttribute('data-by-year', '1'); scopeBox.appendChild(yb);
      }
      var cats = tallyBy(rows, function (x) { return x.category; }).sort(function (a, b) { return b.total - a.total; });
      if (f.cat !== 'All' && !cats.some(function (c) { return c.name === f.cat; })) f.cat = 'All';
      scopeBox.appendChild(tripBars('By category', cats, 'data-cat-row', 'spending'));
      scopeBox.appendChild(tripExpenses({ expenses: rows }, D.hasTripCol && f.trip === 'All'));
    }
    if (D.hasTripCol) {
      picker = h('select', { id: 'trip-pick' });
      picker.addEventListener('change', function () { f.trip = picker.value; paintScope(); });
      var moveBtn = D.hasMove ? h('button', { class: 'chip', type: 'button', id: 'trip-move', 'aria-pressed': String(moveOnly()), onclick: function () {
        f.move = !f.move; moveBtn.setAttribute('aria-pressed', String(moveOnly())); fillPicker(); paintScope();
      } }, 'Move-related only') : null;
      controls = h('section', { class: 'card stack' }, h('div', { class: 'trip-filters' }, h('label', null, 'Trip', picker), moveBtn));
      fillPicker();
    }
    paintScope();
    return h('div', { class: 'stack' }, head, err, controls, scopeBox);
  }
  function viewTrips() { return state.routeArg ? viewTrip(state.routeArg) : tripList().length === 1 ? viewTrip(tripList()[0].id) : viewTripsList(); }

  /* ---------- shell ---------- */
  var ROUTES = {
    overview: ['Overview', viewOverview], tasks: ['Tasks', viewTasks], decisions: ['Decisions', viewDecisions],
    housing: ['Housing', viewHousing], search: ['Search', viewSearch], builders: ['Builders', viewBuilders], cities: ['Cities', viewCities], tours: ['Tours', viewTours], tour: ['Log a tour', viewTour], compare: ['Compare homes', viewCompare], requirements: ['Requirements', viewRequirements], chronology: ['Chronology', viewChronology], journal: ['Journal', viewJournal], documents: ['Documents', viewDocuments], trips: ['Trips', viewTrips], sheets: ['Sheets', viewSheets]
  };
  var NAV = ['overview', 'tasks', 'decisions', 'housing', 'tours', 'requirements', 'chronology', 'journal', 'documents', 'trips'];

  function go(r) { location.hash = '#/' + r; }
  function readRoute() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/');
    state.route = ROUTES[parts[0]] ? parts[0] : 'overview';
    state.routeArg = parts[1] ? decodeURIComponent(parts[1]) : '';
  }

  function logo() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '28'); svg.setAttribute('height', '28'); svg.setAttribute('viewBox', '0 0 28 28');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke-width', '2.5'); svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
    ['M3 22 L11 14 L16 18 L25 6', 'M19 6 H25 V12'].forEach(function (d) {
      var p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.appendChild(p);
    });
    return svg;
  }
  function errorBox() {
    var e = state.error; if (!e) return null;
    return h('div', { class: 'alert', role: 'alert' }, h('strong', null, e.title), h('span', null, e.body),
      e.action === 'pick' ? h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn small', type: 'button', onclick: doPick }, 'Choose sheet')) : null,
      e.action === 'signin' ? h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn small', type: 'button', onclick: function () { doSignIn(''); } }, 'Sign in again')) : null);
  }

  function screenSignIn() {
    return h('div', { class: 'center' }, h('div', { class: 'box' },
      h('div', { class: 'brand' }, logo(), 'Runway'),
      h('h1', null, 'One shared plan for what comes next.'),
      h('p', { class: 'muted' }, 'Sign in with the Google account the owner shared Runway with. Runway reads only the sheets you choose.'),
      h('button', { class: 'btn', type: 'button', onclick: function () { doSignIn(''); } }, 'Continue with Google'),
      errorBox(),
      h('p', { class: 'muted small' }, 'Private. Invitation only. ', h('a', { href: 'privacy.html' }, 'Privacy policy'))));
  }
  function screenChoose() {
    return h('div', { class: 'center' }, h('div', { class: 'box' },
      h('div', { class: 'brand' }, logo(), 'Runway'),
      h('h1', null, 'Choose your sheet'),
      h('p', { class: 'muted' }, 'Pick your home-search sheet once. Runway remembers the choice on this device and can open only the files you choose.'),
      h('button', { class: 'btn', type: 'button', onclick: doPick }, 'Choose sheet'),
      errorBox(),
      h('button', { class: 'btn ghost small', type: 'button', onclick: doSignOut }, 'Sign out')));
  }
  function screenLoading() {
    return h('div', { class: 'center' }, h('div', { class: 'spin', role: 'status', 'aria-label': 'Loading' }), h('p', { class: 'muted' }, 'Loading your sheets'));
  }

  function effectiveRole() {
    if (state.role === 'viewer' || (state.plan && state.planRole === 'viewer')) return 'viewer';
    if (state.role === 'editor' && (!state.plan || state.planRole === 'editor')) return 'editor';
    return 'unknown';
  }

  function screenApp() {
    var name = (state.user && (state.user.given_name || state.user.email)) || 'you';
    var role = effectiveRole(), banner = null;
    if (role === 'viewer') {
      banner = h('div', { class: 'banner', role: 'status' }, h('div', { class: 'in' },
        h('strong', null, 'View only.'), h('span', null, 'You\'re signed in as ' + name + '. You can see everything in Runway. Only the sheet\'s owner and editors can make changes.'),
        h('span', { class: 'pill' }, 'Role: viewer')));
    } else if (role === 'unknown') {
      banner = h('div', { class: 'banner', role: 'status' }, h('div', { class: 'in' },
        h('span', null, 'Runway could not confirm whether you can edit. Changes are blocked unless Google confirms your access.')));
    }
    var links = NAV.map(function (k) { return h('a', { href: '#/' + k, 'aria-current': state.route === k ? 'page' : null }, ROUTES[k][0]); });
    var top = h('header', { class: 'top' }, h('div', { class: 'in' },
      h('div', { class: 'brand' }, logo(), 'Runway'),
      h('nav', { 'aria-label': 'Main' }, links),
      h('div', { class: 'who' },
        state.user ? h('span', null, state.user.email) : null,
        role === 'editor' ? h('span', { class: 'pill' }, 'Role: editor') : null,
        h('button', { class: 'btn ghost small', type: 'button', onclick: loadAll }, 'Refresh'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: function () { go('sheets'); } }, 'Sheets'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: doSignOut }, 'Sign out'))));
    var content = state.route === 'sheets' ? viewSheets() : state.error ? errorBox() : (state.data ? ROUTES[state.route][1]() : null);
    var foot = h('div', { class: 'foot' },
      'Runway v' + APP_VERSION + '. ',
      state.loadedAt ? 'Loaded ' + state.loadedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '. ' : '',
      'Housing changes are made in Runway or in the home-search sheet. ',
      h('a', { href: 'privacy.html' }, 'Privacy policy'));
    var note = state.notice ? h('div', { class: 'notice', role: 'status' }, h('span', null, state.notice),
      h('button', { class: 'btn ghost small', type: 'button', onclick: function () { state.notice = null; render(); } }, 'Dismiss')) : null;
    return h('div', null, banner, top, state.data ? searchBar() : null, note, h('main', null, content), foot);
  }

  function render() {
    readRoute();
    if (state.lastRoute === 'search' && state.route !== 'search') state.query = '';
    if (state.lastRoute === 'tours' && state.route !== 'tours') { state.tourQuery = ''; state.tourStatus = 'All'; }
    if (state.lastRoute === 'trips' && state.route !== 'trips') resetTripF();
    state.lastRoute = state.route;
    var y = window.scrollY || 0;
    app.replaceChildren(
      state.needSignIn || !state.token && !state.data ? screenSignIn()
        : !state.sheet ? screenChoose()
        : state.busy && !state.data ? screenLoading()
        : screenApp()
    );
    if (state.route === 'builders' && state.routeArg) {
      var wantB = normKey(state.routeArg);
      var elB = [].slice.call(document.querySelectorAll('details.builder')).filter(function (c) { return normKey(c.getAttribute('data-builder')) === wantB; })[0];
      try { if (elB) { elB.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); } } catch (e) { /* ignore */ }
    } else if (state.scrollTo) {
      var want = state.scrollTo; state.scrollTo = '';
      var el = [].slice.call(document.querySelectorAll('details.home')).filter(function (c) { return c.getAttribute('data-home') === want; })[0];
      try { if (el) { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); } } catch (e) { /* ignore */ }
    } else {
      try { if (y) window.scrollTo(0, y); } catch (e) { /* ignore */ }
    }
    document.title = (state.needSignIn ? 'Runway' : ROUTES[state.route][0] + ' | Runway');
  }

  window.addEventListener('hashchange', render);
  // The sheet is read once per load, so a page left open can show old statuses. Say so when the tab comes back.
  var staleShownAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden || !state.data || !state.loadedAt) return;
    var now = Date.now();
    if (now - state.loadedAt.getTime() < 10 * 60000 || now - staleShownAt < 10 * 60000) return;
    staleShownAt = now;
    toast('This page was loaded at ' + state.loadedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + '. Choose Refresh to see the latest sheet changes.');
  });
  render();
})();
