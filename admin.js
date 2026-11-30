(function () {
  'use strict';
  var EL = window.EL, h = EL.h, clear = EL.clear;
  var CFG = window.ELECTION_CONFIG;
  var $ = function (id) { return document.getElementById(id); };

  var configured = CFG.supabaseUrl && CFG.supabaseAnonKey &&
    CFG.supabaseUrl.indexOf('PASTE') === -1 && CFG.supabaseAnonKey.indexOf('PASTE') === -1 && window.supabase;
  var sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;

  function nationName(id) { return id === 'other' ? 'Not from any nation' : ((CFG.nations && CFG.nations[id]) || id); }
  function say(id, text, isErr) { var m = $(id); m.textContent = text; m.className = 'msg' + (isErr ? ' err' : ''); }

  if (!sb) {
    say('login-msg', 'Not connected yet. Add your Supabase URL and anon key in js/config.js first.', true);
    $('login-form').hidden = true;
    return;
  }

  function showDash(on) { $('login').hidden = on; $('dash').hidden = !on; $('signout').hidden = !on; }

  function load() {
    return sb.rpc('am_i_admin').then(function (r) {
      if (r.error || r.data !== true) {
        showDash(false);
        say('login-msg', 'This account is not an admin. Add its email to the admin_emails table in Supabase.', true);
        return sb.auth.signOut();
      }
      showDash(true);
      return Promise.all([
        sb.from('candidates').select('*').order('created_at', { ascending: true }),
        sb.from('votes').select('id,mc_username,nation,candidate_id,created_at').not('mc_username', 'like', 'admin_test_%').order('created_at', { ascending: false }).limit(500),
        sb.from('senate_candidates').select('*').order('created_at', { ascending: true }),
        sb.from('senate_votes').select('id,mc_username,nation,candidate_id,created_at').not('mc_username', 'like', 'admin_test_%').order('created_at', { ascending: false }).limit(500),
        sb.from('nation_info').select('*'),
        sb.from('votes').select('id', { count: 'exact', head: true }).like('mc_username', 'admin_test_%'),
        sb.from('senate_votes').select('id', { count: 'exact', head: true }).like('mc_username', 'admin_test_%'),
        sb.from('parties').select('*').order('sort', { ascending: true }).order('created_at', { ascending: true }),
        sb.from('markets').select('*').order('created_at', { ascending: false }),
        sb.from('wallets').select('username,display_name,balance,discord_name').order('balance', { ascending: false }).limit(300),
        sb.from('market_settings').select('*')
      ]).then(function (res) {
        partyRows = res[7].error ? null : res[7].data;
        if (partyRows && partyRows.length) { var pm = {}; partyRows.forEach(function (r) { pm[r.id] = { name: r.name, short: r.short || undefined, color: r.color }; }); PARTIES = pm; }
        renderParties(partyRows);
        renderArchiveAdmin();
        allCands = res[0].error ? [] : res[0].data;
        renderMarketAdmin(res[8].error ? null : res[8].data, res[9].error ? [] : res[9].data, res[10].error ? [] : res[10].data);
        if (res[0].error || res[1].error) { say('dash-msg', 'Could not load data.', true); return; }
        render(res[0].data, res[1].data);
        renderSenate(res[2].error ? null : res[2].data, res[3].error ? null : res[3].data);
        renderNations(res[4].error ? null : res[4].data);
        $('test-count').textContent = (res[5].count || 0).toLocaleString() + ' admin test votes are hidden from this list.';
        $('test-count-sen').textContent = (res[6].count || 0).toLocaleString() + ' admin test votes are hidden from this list.';
      });
    });
  }

  var PARTIES = CFG.parties || { blue: { name: 'Blue Party', color: '#1063DF' }, gold: { name: 'Gold Party', color: '#DDAA22' }, red: { name: 'Red Party', color: '#D32F2F' } };
  var partyRows = null;
  var allCands = [];
  function party(c) { return PARTIES[c.party] || PARTIES[Object.keys(PARTIES)[0]]; }

  function act(promise, okText) {
    return promise.then(function (r) {
      if (r.error) {
        say('dash-msg', r.error.code === '23503' ? 'That party still has candidates. Remove or reassign them first.' : 'That did not work: ' + r.error.message, true);
        return;
      }
      say('dash-msg', okText, false);
      return load();
    });
  }


  function isTest(x) { return /^admin_test_/i.test(x.mc_username); }
  function nationIds() { return Object.keys(CFG.nations || {}).filter(function (k) { return k !== 'igt-town'; }); }

  // One vote row with a "Change vote" editor. table is 'votes' or 'senate_votes'.
  // withNation: president votes can also change the voter's nation. Senate votes keep their nation.
  function voteRow(table, x, cands, who, withNation) {
    var wrap = h('div', { 'class': 'item' });
    var label = isTest(x) ? 'Admin test vote' : x.mc_username;
    function showNormal() {
      clear(wrap);
      wrap.appendChild(h('div', { 'class': 'who' }, h('b', { text: label }),
        h('span', { text: 'Voted ' + who + ' · ' + nationName(x.nation) + ' · ' + new Date(x.created_at).toLocaleString() })));
      wrap.appendChild(h('div', { 'class': 'acts' },
        h('button', { 'class': 'btn small ghost', type: 'button', text: 'Change vote', onclick: showEdit }),
        h('button', { 'class': 'btn small ghost', type: 'button', text: 'Remove vote', onclick: function () {
          act(sb.from(table).delete().eq('id', x.id), 'Removed the vote.');
        } })));
    }
    function showEdit() {
      clear(wrap);
      var opts = cands.filter(function (c) { return c.approved && (withNation || c.nation === x.nation); });
      var candSel = h('select', { 'aria-label': 'Candidate' });
      opts.forEach(function (c) { candSel.appendChild(h('option', { value: c.id, text: c.name + ' (' + party(c).name + ')' })); });
      candSel.value = x.candidate_id;
      var natSel = null;
      if (withNation) {
        natSel = h('select', { 'aria-label': 'Voter nation' });
        nationIds().forEach(function (n) { natSel.appendChild(h('option', { value: n, text: nationName(n) })); });
        natSel.value = x.nation;
      }
      wrap.appendChild(h('div', { 'class': 'who' }, h('b', { text: 'Change vote: ' + label }), candSel, natSel));
      wrap.appendChild(h('div', { 'class': 'acts' },
        h('button', { 'class': 'btn small', type: 'button', text: 'Save', onclick: function () {
          var patch = { candidate_id: candSel.value };
          if (natSel) patch.nation = natSel.value;
          act(sb.from(table).update(patch).eq('id', x.id), 'Vote changed.');
        } }),
        h('button', { 'class': 'btn small ghost', type: 'button', text: 'Cancel', onclick: showNormal })));
    }
    showNormal();
    return wrap;
  }

  function render(cands, votes) {
    var pending = cands.filter(function (c) { return !c.approved; });
    var approved = cands.filter(function (c) { return c.approved; });
    var byId = {}; cands.forEach(function (c) { byId[c.id] = c; });

    $('n-pending').textContent = '(' + pending.length + ')';
    $('n-approved').textContent = '(' + approved.length + ')';
    $('n-votes').textContent = '(' + votes.length + (votes.length === 500 ? '+' : '') + ')';

    var p = $('pending'); clear(p);
    if (!pending.length) p.appendChild(h('p', { 'class': 'muted', text: 'Nobody is waiting.' }));
    pending.forEach(function (c) {
      p.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' }, h('b', { text: c.name }),
          h('span', { text: party(c).name + ' · username ' + c.mc_username + ' · from ' + nationName(c.home_nation) }),
          c.pitch ? h('span', { text: c.pitch }) : null),
        h('div', { 'class': 'acts' },
          h('button', { 'class': 'btn small', type: 'button', text: 'Approve', onclick: function () {
            act(sb.from('candidates').update({ approved: true, color: party(c).color }).eq('id', c.id), c.name + ' is on the ballot.');
          } }),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Reject', onclick: function () {
            if (confirm('Reject and delete ' + c.name + '?')) act(sb.from('candidates').delete().eq('id', c.id), c.name + ' was rejected.');
          } }))));
    });

    var a = $('approved'); clear(a);
    if (!approved.length) a.appendChild(h('p', { 'class': 'muted', text: 'No approved candidates yet.' }));
    approved.forEach(function (c) {
      a.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' },
          h('b', null, h('span', { 'class': 'sw', style: 'background:' + party(c).color }), c.name),
          h('span', { text: party(c).name + ' · username ' + c.mc_username + ' · from ' + nationName(c.home_nation) })),
        h('div', { 'class': 'acts' },
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Remove', onclick: function () {
            if (confirm('Remove ' + c.name + ' and all of their votes?')) act(sb.from('candidates').delete().eq('id', c.id), c.name + ' was removed.');
          } }))));
    });

    var v = $('votes'); clear(v);
    if (!votes.length) v.appendChild(h('p', { 'class': 'muted', text: 'No votes yet.' }));
    votes.forEach(function (x) {
      var who = byId[x.candidate_id] ? byId[x.candidate_id].name : 'Unknown';
      v.appendChild(voteRow('votes', x, cands, who, true));
    });
  }


  function renderSenate(cands, votes) {
    var ids = ['sen-pending', 'sen-approved', 'sen-votes'];
    if (!cands || !votes) {
      ids.forEach(function (id) { var el = $(id); clear(el); el.appendChild(h('p', { 'class': 'muted', text: 'The senate tables are not set up yet. Run add-senate-and-red.sql in Supabase first.' })); });
      return;
    }
    var pending = cands.filter(function (c) { return !c.approved; });
    var approved = cands.filter(function (c) { return c.approved; });
    var byId = {}; cands.forEach(function (c) { byId[c.id] = c; });
    $('sn-pending').textContent = '(' + pending.length + ')';
    $('sn-approved').textContent = '(' + approved.length + ')';
    $('sn-votes').textContent = '(' + votes.length + (votes.length === 500 ? '+' : '') + ')';

    function info(c) { return party(c).name + ' · ' + nationName(c.nation) + ' · username ' + c.mc_username; }

    var p = $('sen-pending'); clear(p);
    if (!pending.length) p.appendChild(h('p', { 'class': 'muted', text: 'Nobody is waiting.' }));
    pending.forEach(function (c) {
      p.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' }, h('b', { text: c.name }), h('span', { text: info(c) }), c.pitch ? h('span', { text: c.pitch }) : null),
        h('div', { 'class': 'acts' },
          h('button', { 'class': 'btn small', type: 'button', text: 'Approve', onclick: function () {
            act(sb.from('senate_candidates').update({ approved: true }).eq('id', c.id), c.name + ' is on the ' + nationName(c.nation) + ' senate ballot.');
          } }),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Reject', onclick: function () {
            if (confirm('Reject and delete ' + c.name + '?')) act(sb.from('senate_candidates').delete().eq('id', c.id), c.name + ' was rejected.');
          } }))));
    });

    var a = $('sen-approved'); clear(a);
    if (!approved.length) a.appendChild(h('p', { 'class': 'muted', text: 'No approved senate candidates yet.' }));
    approved.forEach(function (c) {
      a.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' }, h('b', null, h('span', { 'class': 'sw', style: 'background:' + party(c).color }), c.name), h('span', { text: info(c) })),
        h('div', { 'class': 'acts' },
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Remove', onclick: function () {
            if (confirm('Remove ' + c.name + ' and all of their votes?')) act(sb.from('senate_candidates').delete().eq('id', c.id), c.name + ' was removed.');
          } }))));
    });

    var v = $('sen-votes'); clear(v);
    if (!votes.length) v.appendChild(h('p', { 'class': 'muted', text: 'No senate votes yet.' }));
    votes.forEach(function (x) {
      var who = byId[x.candidate_id] ? byId[x.candidate_id].name : 'Unknown';
      v.appendChild(voteRow('senate_votes', x, cands, who, false));
    });
  }

  /* ---------- gold markets ---------- */
  function lmsrYes(m) { var qy = Number(m.q_yes), qn = Number(m.q_no), b = Number(m.b), mx = Math.max(qy, qn), ey = Math.exp((qy - mx) / b), en = Math.exp((qn - mx) / b); return ey / (ey + en); }
  function actRpc(promise, okText) {
    return promise.then(function (r) {
      if (r.error) { say('dash-msg', 'That did not work: ' + r.error.message, true); return; }
      if (r.data && r.data.ok === false) { say('dash-msg', (r.data.error || 'That did not work.').replace(/diamonds?/gi, function (m) { return m[0] === 'D' ? 'Gold' : 'gold'; }), true); return; }
      say('dash-msg', okText, false);
      return load();
    });
  }
  function renderMarketAdmin(markets, wallets, settings) {
    var tools = $('mk-tools'), pend = $('mk-pending'), live = $('mk-live'), wal = $('mk-wallets');
    [tools, pend, live, wal].forEach(clear);
    if (!markets) { tools.appendChild(h('p', { 'class': 'muted', text: 'The markets tables are not set up yet. Run add-markets.sql in Supabase first.' })); $('mk-pend-n').textContent = ''; return; }

    // one-click election markets
    var existing = {}; markets.forEach(function (m) { if (m.ref) existing[m.kind + ':' + m.ref] = true; });
    var toMake = [];
    allCands.filter(function (c) { return c.approved; }).forEach(function (c) {
      if (!existing['candidate:' + c.id]) toMake.push({ question: 'Will ' + c.name + ' win the ' + EL.race.title + '?', kind: 'candidate', ref: c.id, status: 'open', description: 'Settles when the polls close.' });
    });
    Object.keys(PARTIES).forEach(function (k) {
      if (!existing['senate:' + k]) toMake.push({ question: 'Will ' + PARTIES[k].name + ' win the most Senate seats?', kind: 'senate', ref: k, status: 'open', description: 'Settles on the final Senate seat count.' });
    });
    tools.appendChild(h('div', { 'class': 'acts', style: 'margin-bottom:12px' },
      h('button', { 'class': 'btn small', type: 'button', text: toMake.length ? 'Create ' + toMake.length + ' election market' + (toMake.length === 1 ? '' : 's') : 'Election markets are up to date', disabled: toMake.length ? null : 'disabled',
        onclick: function () { act(sb.from('markets').insert(toMake), 'Created ' + toMake.length + ' markets.'); } })));

    // custom market
    var cq = h('input', { type: 'text', maxlength: 160, placeholder: 'Question (a Yes or No)', 'aria-label': 'Market question' });
    var cd = h('input', { type: 'text', maxlength: 500, placeholder: 'How it settles (optional)', 'aria-label': 'Market details' });
    var cb = h('select', { 'aria-label': 'Liquidity' });
    [['25', 'Twitchy (prices jump, low risk)'], ['50', 'Normal'], ['100', 'Steady'], ['250', 'Deep (prices barely move, costs the house more)']].forEach(function (o) { cb.appendChild(h('option', { value: o[0], text: o[1] })); });
    cb.value = '50';
    var cc = h('input', { type: 'datetime-local', 'aria-label': 'Trading closes' });
    tools.appendChild(h('div', { 'class': 'item', style: 'display:block' },
      h('div', { 'class': 'who' }, h('b', { text: 'New custom market' }), cq, cd, cb, h('span', { text: 'Trading closes (optional)' }), cc),
      h('div', { 'class': 'acts', style: 'margin-top:8px' }, h('button', { 'class': 'btn small', type: 'button', text: 'Create market', onclick: function () {
        if (cq.value.trim().length < 5) { say('dash-msg', 'Write the question out.', true); return; }
        act(sb.from('markets').insert({ question: cq.value.trim(), description: cd.value.trim() || null, kind: 'custom', status: 'open', b: Number(cb.value), closes_at: cc.value ? new Date(cc.value).toISOString() : null }), 'Market created.');
      } }))));

    // starter gold
    var starterRow = (settings || []).filter(function (r) { return r.key === 'starter_diamonds'; })[0];
    var st = h('input', { type: 'number', min: 0, step: 1, value: starterRow ? starterRow.value : 100, 'aria-label': 'Starter gold', style: 'width:110px' });
    tools.appendChild(h('div', { 'class': 'item' },
      h('div', { 'class': 'who' }, h('b', { text: 'Free starter gold' }), h('span', { text: 'What a new wallet starts with. Set 0 to turn the freebie off.' })),
      h('div', { 'class': 'acts' }, st, h('button', { 'class': 'btn small', type: 'button', text: 'Save', onclick: function () {
        act(sb.from('market_settings').update({ value: Math.max(0, Number(st.value) || 0) }).eq('key', 'starter_diamonds'), 'Starter gold updated.');
      } }))));

    // corporation fees
    [['mm_capital', 'Market maker cash per company', 'Most gold the bank will lend the market maker per company so players can sell.', 250, 10], ['mm_spread_pct', 'Spread (%)', 'Gap between the buy and sell price. Real markets are around 1 to 2.', 1.5, 0.5], ['mm_max_pct', 'Market maker max holding (%)', 'Most of a company\'s shares the market maker will own.', 25, 1], ['depth_pct', 'Market depth (%)', 'How many shares (as a percent of the company) it takes to move the price about 2.7x. Lower means bigger swings from trades.', 50, 5], ['drift_minutes', 'Price update every (minutes)', 'How often prices take a random step (they catch up when someone opens the Corps page).', 5, 1], ['drift_bias_pct', 'Upward lean per step (%)', 'Steady push upward on every price step. 0.006 is about +1.7% a day. 0 means no lean, negative makes stocks sink.', 0.006, 0.001], ['drift_vol_pct', 'Volatility per step (%)', 'Typical size of one random step. 0.45 is about 8 to 10% a day. Set 0 to freeze random movement.', 0.45, 0.05], ['trade_bonus', 'Daily trading bonus', 'Gold paid from the bank for each player\'s first stock trade of the day (UTC). 0 turns it off.', 0.5, 0.1], ['trade_bonus_pool', 'Daily bonus pool', 'Most gold the bank pays out in trading bonuses per day, across everyone.', 25, 1], ['trade_bonus_min', 'Min trade for the bonus', 'The first trade has to be worth at least this many gold.', 1, 0.5], ['short_margin_pct', 'Short margin (%)', 'Share of a short position that has to be locked up as margin.', 50, 5], ['short_max_pct', 'Max shorted (%)', 'Most of a company\'s shares that can be shorted at once.', 10, 1], ['short_liq_pct', 'Short auto-close (%)', 'A short closes by itself once it loses this percent of its margin.', 80, 5], ['etf_spread_pct', 'ETF spread (%)', 'Gap between the buy and sell price of ETF units.', 1, 0.25], ['etf_cap', 'ETF money cap', 'Most gold that can sit in one ETF at a time (the bank is the other side).', 1000, 100], ['summary_hours', 'Market summary every (hours)', 'How often an automatic market summary is posted to the news feed.', 12, 1], ['mp_fee_pct', 'Marketplace fee (%)', 'Cut taken from each marketplace sale. It goes back to the bank. 0 means free.', 0, 0.5], ['mp_max_listings', 'Marketplace live listings per player', 'How many things one player can have for sale at once.', 10, 1], ['mp_timeout_hours', 'Marketplace delivery window (hours)', 'How long a seller has to deliver and a buyer has to confirm before they can cancel or claim.', 72, 1], ['corp_fee', 'Corporation registration fee', 'Gold it costs to start a corporation (goes back to the bank).', 50, 1], ['transfer_fee_pct', 'Player payment fee (%)', 'Percent added on top of every player-to-player payment (goes back to the bank). 0 means free.', 0, 0.5]].forEach(function (cfg) {
      var row = (settings || []).filter(function (r) { return r.key === cfg[0]; })[0];
      if (!row) return;
      var inp = h('input', { type: 'number', min: 0, step: cfg[4], value: row.value, 'aria-label': cfg[1], style: 'width:110px' });
      tools.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' }, h('b', { text: cfg[1] }), h('span', { text: cfg[2] })),
        h('div', { 'class': 'acts' }, inp, h('button', { 'class': 'btn small', type: 'button', text: 'Save', onclick: function () {
          act(sb.from('market_settings').update({ value: Math.max(0, Number(inp.value) || 0) }).eq('key', cfg[0]), cfg[1] + ' updated.');
        } }))));
    });
    var corpBox = h('div', { 'class': 'item', style: 'display:block' }); tools.appendChild(corpBox);
    sb.from('corps_view').select('id,ticker,name,owner_name,balance').order('created_at').then(function (r) {
      if (r.error) { corpBox.appendChild(h('p', { 'class': 'muted', text: 'Run add-corporations.sql in Supabase to turn on corporations.' })); return; }
      corpBox.appendChild(h('b', { text: 'Corporations' }));
      if (!r.data.length) corpBox.appendChild(h('p', { 'class': 'muted', text: 'None yet.' }));
      r.data.forEach(function (c) {
        corpBox.appendChild(h('div', { 'class': 'row-head', style: 'margin:6px 0' }, h('span', null, h('b', { text: c.ticker }), ' ' + c.name + ' (owner ' + c.owner_name + ', wallet ' + Number(c.balance).toFixed(2) + ' gold)'),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Dissolve', onclick: function () {
            if (confirm('Dissolve ' + c.ticker + '? Its wallet goes back to the bank and all shares vanish. This cannot be undone.')) actRpc(sb.rpc('admin_dissolve_corp', { p_corp: c.id }), c.ticker + ' dissolved.');
          } })));
      });
    });

    // ETFs
    var etfBox = h('div', { 'class': 'item', style: 'display:block' }); tools.appendChild(etfBox);
    sb.from('etfs_stats_view').select('id,ticker,name,kind,members,pool').order('ticker').then(function (r) {
      if (r.error) { etfBox.appendChild(h('p', { 'class': 'muted', text: 'Run add-market-extras.sql in Supabase to turn on ETFs.' })); return; }
      etfBox.appendChild(h('b', { text: 'ETFs' }));
      r.data.forEach(function (e) {
        etfBox.appendChild(h('div', { 'class': 'row-head', style: 'margin:6px 0' }, h('span', null, h('b', { text: e.ticker }), ' ' + e.name + ' (' + (e.kind === 'cap' ? 'by market cap' : 'equal weight') + ', ' + e.members + ' companies, ' + Number(e.pool).toFixed(2) + ' gold inside)'),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Delete', onclick: function () {
            if (confirm('Delete ' + e.ticker + '? Everyone holding it gets what they paid back.')) actRpc(sb.rpc('admin_delete_etf', { p_etf: e.id }), e.ticker + ' deleted.');
          } })));
      });
      var ft = h('input', { type: 'text', placeholder: 'Ticker', maxlength: 5, style: 'width:90px', 'aria-label': 'ETF ticker' });
      var fn = h('input', { type: 'text', placeholder: 'Name', maxlength: 40, style: 'width:180px', 'aria-label': 'ETF name' });
      var fk = h('select', { 'aria-label': 'Weighting', style: 'width:150px' }); [['equal', 'Equal weight'], ['cap', 'By market cap']].forEach(function (o) { fk.appendChild(h('option', { value: o[0], text: o[1] })); });
      var fl = h('input', { type: 'text', placeholder: 'Company tickers, e.g. ACME, BOLT', style: 'width:260px', 'aria-label': 'Company tickers' });
      etfBox.appendChild(h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px' }, ft, fn, fk, fl,
        h('button', { 'class': 'btn small', type: 'button', text: 'Create ETF', onclick: function () {
          actRpc(sb.rpc('admin_create_etf', { p_ticker: ft.value, p_name: fn.value, p_desc: '', p_kind: fk.value, p_tickers: fl.value.split(',').map(function (x) { return x.trim(); }).filter(Boolean) }), 'ETF created.');
        } })));
    });

    // marketplace
    var mpBox = h('div', { 'class': 'item', style: 'display:block' }); tools.appendChild(mpBox);
    sb.rpc('admin_mp_list').then(function (r) {
      if (r.error) { mpBox.appendChild(h('b', { text: 'Marketplace' })); mpBox.appendChild(h('p', { 'class': 'muted', text: 'Run add-marketplace.sql in Supabase to turn on the marketplace.' })); return; }
      var rowsM = r.data || [];
      mpBox.appendChild(h('b', { text: 'Marketplace (' + rowsM.length + ' live)' }));
      if (!rowsM.length) mpBox.appendChild(h('p', { 'class': 'muted', text: 'Nothing listed.' }));
      rowsM.forEach(function (l) {
        var held = Number(l.escrow) > 0;
        var line = h('span', null, h('b', { text: l.title }), ' ' + Number(l.price).toFixed(2) + ' gold, seller ' + l.seller + (l.buyer ? ', buyer ' + l.buyer : '') + ' [' + l.status + (l.status === 'disputed' && l.dispute_by ? ' by ' + l.dispute_by : '') + ']');
        var acts = h('div', { 'class': 'acts' });
        if (held) {
          acts.appendChild(h('button', { 'class': 'btn small', type: 'button', text: 'Pay seller', onclick: function () { if (confirm('Pay ' + l.seller + ' for ' + l.title + '?')) actRpc(sb.rpc('admin_mp_resolve', { p_id: l.id, p_release: true }), 'Seller paid.'); } }));
          acts.appendChild(h('button', { 'class': 'btn small ghost', type: 'button', text: 'Refund buyer', onclick: function () { if (confirm('Refund ' + l.buyer + ' and take the listing down?')) actRpc(sb.rpc('admin_mp_resolve', { p_id: l.id, p_release: false }), 'Buyer refunded.'); } }));
        }
        acts.appendChild(h('button', { 'class': 'btn small danger', type: 'button', text: 'Remove', onclick: function () { if (confirm('Remove "' + l.title + '"?' + (held ? ' The buyer gets their gold back.' : ''))) actRpc(sb.rpc('admin_mp_remove', { p_id: l.id }), 'Listing removed.'); } }));
        mpBox.appendChild(h('div', { 'class': 'row-head', style: 'margin:6px 0' }, line, acts));
      });
    });

    // proposals
    var pending = markets.filter(function (m) { return m.status === 'pending'; });
    $('mk-pend-n').textContent = '(' + pending.length + ')';
    if (!pending.length) pend.appendChild(h('p', { 'class': 'muted', text: 'Nobody is waiting.' }));
    pending.forEach(function (m) {
      pend.appendChild(h('div', { 'class': 'item' },
        h('div', { 'class': 'who' }, h('b', { text: m.question }), h('span', { text: 'From ' + (m.created_by || 'someone') + (m.description ? ' · ' + m.description : '') + (m.closes_at ? ' · closes ' + new Date(m.closes_at).toLocaleString() : '') })),
        h('div', { 'class': 'acts' },
          h('button', { 'class': 'btn small', type: 'button', text: 'Approve', onclick: function () { act(sb.from('markets').update({ status: 'open' }).eq('id', m.id), 'Market is live.'); } }),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Reject', onclick: function () { if (confirm('Reject this suggestion?')) act(sb.from('markets').delete().eq('id', m.id), 'Rejected.'); } }))));
    });

    // live markets
    var liveList = markets.filter(function (m) { return m.status === 'open' || m.status === 'closed'; });
    if (!liveList.length) live.appendChild(h('p', { 'class': 'muted', text: 'No open markets.' }));
    liveList.forEach(function (m) {
      function settle(outcome, label) { if (confirm(label + ' for: ' + m.question + '\n\nThis pays everyone out and cannot be undone.')) actRpc(sb.rpc('admin_settle_market', { p_market: m.id, p_outcome: outcome }), 'Settled.'); }
      live.appendChild(h('div', { 'class': 'item', style: 'display:block' },
        h('div', { 'class': 'who' }, h('b', { text: m.question }), h('span', { text: (m.status === 'open' ? 'Open' : 'Trading closed') + ' · Yes at ' + Math.round(lmsrYes(m) * 100) + '% · Volume ' + Number(m.volume || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' gold' })),
        h('div', { 'class': 'acts', style: 'margin-top:8px;display:flex;gap:6px;flex-wrap:wrap' },
          h('button', { 'class': 'btn small ghost', type: 'button', text: m.status === 'open' ? 'Close trading' : 'Reopen', onclick: function () { act(sb.from('markets').update({ status: m.status === 'open' ? 'closed' : 'open' }).eq('id', m.id), m.status === 'open' ? 'Trading closed.' : 'Reopened.'); } }),
          h('button', { 'class': 'btn small', type: 'button', text: 'Settle Yes', onclick: function () { settle('yes', 'Settle YES'); } }),
          h('button', { 'class': 'btn small', type: 'button', text: 'Settle No', onclick: function () { settle('no', 'Settle NO'); } }),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Void (refund)', onclick: function () { settle('void', 'VOID and refund'); } }))));
    });
    var done = markets.filter(function (m) { return m.status === 'settled'; }).slice(0, 8);
    done.forEach(function (m) { live.appendChild(h('div', { 'class': 'item' }, h('div', { 'class': 'who' }, h('b', { text: m.question }), h('span', { text: 'Settled: ' + m.outcome })))); });

    // wallets
    var wu = h('input', { type: 'text', placeholder: 'Minecraft username', 'aria-label': 'Wallet username', autocomplete: 'off' });
    var wa = h('input', { type: 'number', step: 'any', placeholder: 'Gold (negative to take away)', 'aria-label': 'Amount' });
    var wr = h('input', { type: 'text', maxlength: 80, placeholder: 'Reason, e.g. won the build contest', 'aria-label': 'Note' });
    wal.appendChild(h('div', { 'class': 'item', style: 'display:block' },
      h('div', { 'class': 'who' }, h('b', { text: 'Add or remove gold' }), wu, wa, wr),
      h('div', { 'class': 'acts', style: 'margin-top:8px' }, h('button', { 'class': 'btn small', type: 'button', text: 'Apply', onclick: function () {
        var n = Number(wa.value); if (!wu.value.trim() || !n) { say('dash-msg', 'Enter a username and a non-zero amount.', true); return; }
        actRpc(sb.rpc('admin_credit', { p_user: wu.value, p_amount: n, p_reason: wr.value }), (n > 0 ? 'Added ' : 'Removed ') + Math.abs(n) + ' gold.');
      } }))));
    var pu = h('input', { type: 'text', placeholder: 'Minecraft username', 'aria-label': 'Username to reset', autocomplete: 'off' });
    var pp = h('input', { type: 'text', maxlength: 8, placeholder: 'New PIN (4 to 8 digits)', 'aria-label': 'New PIN', autocomplete: 'off' });
    wal.appendChild(h('div', { 'class': 'item', style: 'display:block' },
      h('div', { 'class': 'who' }, h('b', { text: 'Reset someone\'s PIN' }), pu, pp),
      h('div', { 'class': 'acts', style: 'margin-top:8px' }, h('button', { 'class': 'btn small', type: 'button', text: 'Set PIN', onclick: function () {
        actRpc(sb.rpc('admin_set_pin', { p_user: pu.value, p_pin: pp.value }), 'PIN changed.');
      } }))));
    if (!wallets.length) wal.appendChild(h('p', { 'class': 'muted', text: 'No wallets yet.' }));
    var supply = h('p', { 'class': 'muted', text: 'Total in circulation: loading...' }); wal.appendChild(supply);
    var bankBox = h('div', { 'class': 'item', style: 'display:block' }); wal.appendChild(bankBox);
    sb.rpc('bank_info').then(function (r) {
      if (r.error || !r.data) { bankBox.appendChild(h('p', { 'class': 'muted', text: 'Run add-bank.sql in Supabase to turn on the bank and gold cap.' })); return; }
      var d = r.data, f = function (n) { return Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 }); };
      var cap = h('input', { type: 'number', min: 0, step: 100, value: Number(d.cap), 'aria-label': 'Total gold cap' });
      bankBox.appendChild(h('div', { 'class': 'who' }, h('b', { text: 'Bank' }), h('span', { text: f(d.bank) + ' gold left of ' + f(d.cap) + ' total' })));
      bankBox.appendChild(h('p', { 'class': 'muted', style: 'margin:6px 0', text: f(d.wallets) + ' in wallets, ' + f(d.corps || 0) + ' in corporations and market makers, ' + f(d.orders || 0) + ' in open buy orders, ' + f(d.markets) + ' locked in live markets. Prizes and starter gold come out of the bank.' }));
      bankBox.appendChild(h('div', { 'class': 'acts', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, h('label', { text: 'Total cap' }), cap,
        h('button', { 'class': 'btn small', type: 'button', text: 'Set cap', onclick: function () { actRpc(sb.rpc('admin_set_cap', { p_cap: Number(cap.value) }), 'Cap updated.'); } })));
    });
    var shown = [];
    sb.rpc('market_supply').then(function (r) {
      if (r.error || !r.data) { supply.textContent = 'Run add-diamond-supply.sql in Supabase to see the total.'; return; }
      var tot = Number(r.data.total); supply.textContent = 'Total in circulation: ' + tot.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' gold across ' + r.data.wallets + ' wallets.';
      shown.forEach(function (x) { x.el.textContent = (tot > 0 ? Number(x.w.balance) / tot * 100 : 0).toFixed(2) + '% of all'; });
    });
    wallets.forEach(function (w) {
      var pct = h('span', { 'class': 'muted', text: '' }); shown.push({ w: w, el: pct });
      wal.appendChild(h('div', { 'class': 'item' }, h('div', { 'class': 'who' }, h('b', { text: w.display_name }), h('span', { text: Number(w.balance).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' gold' }), pct, h('span', { 'class': 'muted', text: w.discord_name ? 'Discord: ' + w.discord_name : 'No Discord linked' })),
        h('div', { 'class': 'acts' }, w.discord_name ? h('button', { 'class': 'btn small ghost', type: 'button', text: 'Unlink Discord', onclick: function () { if (confirm('Unlink Discord from ' + w.display_name + '? They will have to link again.')) actRpc(sb.rpc('admin_unlink_discord', { p_user: w.username }), 'Unlinked.'); } }) : null, h('button', { 'class': 'btn small ghost', type: 'button', text: 'Use name', onclick: function () { wu.value = w.display_name; pu.value = w.display_name; wa.focus(); } }))));
    });
  }

  function slug(name, taken) {
    var base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'party', id = base, i = 2;
    while (taken[id]) id = base.slice(0, 20) + '-' + (i++);
    return id;
  }

  function renderParties(rows) {
    var box = $('parties'); clear(box);
    if (!rows) { box.appendChild(h('p', { 'class': 'muted', text: 'The parties table is not set up yet. Run add-parties-table.sql in Supabase first.' })); return; }
    var taken = {}; rows.forEach(function (r) { taken[r.id] = true; });
    rows.forEach(function (p) {
      var col = p.color;
      var swatch = h('span', { 'class': 'sw big', style: 'background:' + col });
      var name = h('input', { type: 'text', maxlength: 60, value: p.name, 'aria-label': 'Party name' });
      var short = h('input', { type: 'text', maxlength: 16, value: p.short || '', placeholder: 'Short name for map labels', 'aria-label': 'Short name' });
      var picker = EL.colorPicker(col, function (c) { col = c; swatch.style.background = c; });
      box.appendChild(h('div', { 'class': 'item', style: 'display:block' },
        h('div', { 'class': 'who' }, h('b', null, swatch, p.name), name, short, picker),
        h('div', { 'class': 'acts', style: 'margin-top:8px' },
          h('button', { 'class': 'btn small', type: 'button', text: 'Save', onclick: function () {
            if (name.value.trim().length < 2) { say('dash-msg', 'Give the party a name.', true); return; }
            act(sb.from('parties').update({ name: name.value.trim(), short: short.value.trim() || null, color: col }).eq('id', p.id), name.value.trim() + ' saved.');
          } }),
          h('button', { 'class': 'btn small danger', type: 'button', text: 'Delete', onclick: function () {
            if (confirm('Delete ' + p.name + '?')) act(sb.from('parties').delete().eq('id', p.id), p.name + ' was deleted.');
          } }))));
    });
    // New party form
    var used = rows.map(function (r) { return r.color.toLowerCase(); });
    var ncol = EL.PARTY_COLORS.filter(function (c) { return used.indexOf(c.toLowerCase()) === -1; })[0] || EL.PARTY_COLORS[0];
    var nswatch = h('span', { 'class': 'sw big', style: 'background:' + ncol });
    var nname = h('input', { type: 'text', maxlength: 60, placeholder: 'New party name', 'aria-label': 'New party name' });
    var nshort = h('input', { type: 'text', maxlength: 16, placeholder: 'Short name for map labels (optional)', 'aria-label': 'New party short name' });
    var npicker = EL.colorPicker(ncol, function (c) { ncol = c; nswatch.style.background = c; });
    box.appendChild(h('div', { 'class': 'item', style: 'display:block' },
      h('div', { 'class': 'who' }, h('b', null, nswatch, 'Add a party'), nname, nshort, npicker),
      h('div', { 'class': 'acts', style: 'margin-top:8px' },
        h('button', { 'class': 'btn small', type: 'button', text: 'Add party', onclick: function () {
          var nm = nname.value.trim();
          if (nm.length < 2) { say('dash-msg', 'Give the new party a name.', true); return; }
          var max = rows.reduce(function (a, r) { return Math.max(a, r.sort || 0); }, 0);
          act(sb.from('parties').insert({ id: slug(nm, taken), name: nm, short: nshort.value.trim() || null, color: ncol, sort: max + 1 }), nm + ' added.');
        } }))));
  }

  function renderNations(rows) {
    var box = $('nation-info'); clear(box);
    if (!rows) { box.appendChild(h('p', { 'class': 'muted', text: 'The nation info table is not set up yet. Run add-nation-info.sql in Supabase first.' })); return; }
    var byN = {}; rows.forEach(function (r) { byN[r.nation] = r; });
    nationIds().forEach(function (n) {
      var cur = byN[n] || {};
      var leader = h('input', { type: 'text', maxlength: 60, value: cur.leader || '', placeholder: 'Leader', 'aria-label': nationName(n) + ' leader' });
      var capital = h('input', { type: 'text', maxlength: 60, value: cur.capital || '', placeholder: 'Capital', 'aria-label': nationName(n) + ' capital' });
      var blurb = h('textarea', { maxlength: 500, placeholder: 'Short description', 'aria-label': nationName(n) + ' description' });
      blurb.value = cur.blurb || '';
      box.appendChild(h('div', { 'class': 'item', style: 'display:block' },
        h('div', { 'class': 'who' }, h('b', { text: nationName(n) }), leader, capital, blurb),
        h('div', { 'class': 'acts', style: 'margin-top:8px' },
          h('button', { 'class': 'btn small', type: 'button', text: 'Save', onclick: function () {
            act(sb.from('nation_info').upsert({ nation: n, leader: leader.value.trim() || null, capital: capital.value.trim() || null, blurb: blurb.value.trim() || null, updated_at: new Date().toISOString() }), nationName(n) + ' saved.');
          } }))));
    });
  }


  /* ---------- archive and reset ---------- */
  function renderArchiveAdmin() {
    var box = $('archive-tools'); clear(box);
    var title = h('input', { type: 'text', placeholder: 'e.g. Aljanna Mayor Election, November 2026', maxlength: 120 });
    box.appendChild(h('div', { 'class': 'field' }, h('label', { text: 'Archive title' }), title));
    box.appendChild(h('button', { 'class': 'btn small', type: 'button', text: 'Archive this election', onclick: function () {
      var t = title.value.trim(); if (!t) { say('dash-msg', 'Give the archive a title first.', true); return; }
      if (!confirm('Archive the current election as "' + t + '"? Nothing is deleted yet.')) return;
      var meta = { race: { title: EL.race.title, short: EL.race.short, lower: EL.race.lower }, nations: CFG.nations, seats: CFG.senateSeats, excluded: CFG.senateExcluded };
      actRpc(sb.rpc('admin_archive_election', { p_title: t, p_meta: meta }), 'Archived. You can see it on the Archive page.');
    } }));
    var list = h('div', { style: 'margin:16px 0' }); box.appendChild(list);
    sb.from('archives').select('id,title,created_at').order('created_at', { ascending: false }).then(function (r) {
      if (r.error) { list.appendChild(h('p', { 'class': 'muted', text: 'Archives are not set up yet. Run add-archive.sql in Supabase.' })); return; }
      if (!r.data.length) list.appendChild(h('p', { 'class': 'muted', text: 'No archives yet.' }));
      r.data.forEach(function (a) {
        list.appendChild(h('div', { 'class': 'row-head', style: 'margin:6px 0' }, h('span', null, h('b', { text: a.title }), ' ' + new Date(a.created_at).toLocaleDateString()),
          h('button', { 'class': 'btn small ghost', type: 'button', text: 'Delete', onclick: function () { if (confirm('Delete the archive "' + a.title + '" for good?')) act(sb.from('archives').delete().eq('id', a.id), 'Archive deleted.'); } })));
      });
    });
    box.appendChild(h('h3', { text: 'Start next election', style: 'margin-top:20px' }));
    box.appendChild(h('p', { 'class': 'muted', text: 'Wipes all candidates and votes (both races). Gold wallets are kept.' }));
    var cp = h('input', { type: 'checkbox', checked: true }), cm = h('input', { type: 'checkbox', checked: true });
    box.appendChild(h('label', { style: 'display:block;margin:6px 0' }, cp, ' Also delete all parties (blank slate)'));
    box.appendChild(h('label', { style: 'display:block;margin:6px 0' }, cm, ' Also delete the old candidate/senate markets'));
    var conf = h('input', { type: 'text', placeholder: 'Type RESET to confirm' });
    box.appendChild(h('div', { 'class': 'field' }, conf));
    box.appendChild(h('button', { 'class': 'btn small danger', type: 'button', text: 'Reset for next election', onclick: function () {
      if (conf.value.trim() !== 'RESET') { say('dash-msg', 'Type RESET in the box first.', true); return; }
      actRpc(sb.rpc('admin_reset_election', { p_parties: cp.checked, p_markets: cm.checked }), 'Reset done. The live site is blank for the next election.');
    } }));
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    say('login-msg', 'Signing in...', false);
    sb.auth.signInWithPassword({ email: $('a-email').value.trim(), password: $('a-pass').value }).then(function (r) {
      if (r.error) { say('login-msg', 'Wrong email or password.', true); return; }
      say('login-msg', '', false);
      return load();
    });
  });
  $('clr-votes').addEventListener('click', function () {
    if (confirm('Delete every admin test vote in the ' + EL.race.lower + ' race?')) act(sb.from('votes').delete().like('mc_username', 'admin_test_%'), 'Cleared the admin test votes.');
  });
  $('clr-sen').addEventListener('click', function () {
    if (confirm('Delete every admin test vote in the senate race?')) act(sb.from('senate_votes').delete().like('mc_username', 'admin_test_%'), 'Cleared the senate admin test votes.');
  });
  $('signout').addEventListener('click', function () { sb.auth.signOut().then(function () { showDash(false); }); });

  sb.auth.getSession().then(function (r) { if (r.data && r.data.session) load(); });
})();
