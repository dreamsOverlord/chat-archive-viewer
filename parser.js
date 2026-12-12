/* ChatArchive parser — WhatsApp export (.txt) -> message objects.
   Pure JS: runs in browser and in Node (for tests).
   Design rules (from pre-build research, 2026-12-04):
   - Detect system/media messages by SHAPE, never by localized strings
     (Persian/Arabic system strings are documented nowhere).
   - Digits may be Latin, Persian (U+06F0-06F9) or Arabic-Indic (U+0660-0669);
     headers may carry bidi control marks. Probe-normalize for matching,
     keep the original text for display.
   - Day/month order is inferred per file (>12 evidence), default day-first,
     with a manual override.
*/
(function (global) {
  'use strict';

  var BIDI = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069\uFEFF]/g;

  function normalizeDigits(s) {
    return s.replace(/[٠-٩۰-۹]/g, function (c) {
      var code = c.charCodeAt(0);
      if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
      return String(code - 0x06F0);
    });
  }

  // Length-preserving probe: bidi marks -> space, digits -> Latin.
  // probe.length === line.length, so match offsets map back to the raw line
  // and message bodies keep their original digits/marks for display.
  function probeLine(line) {
    return normalizeDigits(line.replace(BIDI, ' '));
  }

  // Header patterns. Each returns {a,b,year,hour,min,sec,rest} or null.
  // a/b are the two date numbers in file order; day/month resolved later.
  var DAYPART = "(?:AM|PM|am|pm|a\\.m\\.|p\\.m\\.|nachm\\.|vorm\\.|morgens|abends|de la mañana|de la tarde|da manhã|da tarde|da noite|a las|à|klo|오전|오후|上午|下午|ص|م|شب|صبح|ظهر|عصر|نیمه‌شب|بعداز‌ظهر|قبل‌ازظهر|ق\\.ظ|ب\\.ظ)";

  var PATTERNS = [
    // iOS: [12/03/2024, 14:20:05] Rest   |   [03/12/2024, 2:20:05 PM] Rest
    {
      name: 'ios',
      re: new RegExp("^\\s*\\[\\s*(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{2,4})[,\\u060C]?\\s+(?:(" + DAYPART + ")\\s+)?(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?\\s*(" + DAYPART + ")?\\s*\\]\\s*(.*)$")
    },
    // Android: 12/03/2024, 14:20 - Rest   |   03/12/24, 2:20 PM - Rest  |  19.09.24, 1:15 nachm. - Rest
    {
      name: 'android',
      re: new RegExp("^\\s*(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{2,4})[,\\u060C]?\\s+(?:(" + DAYPART + ")\\s+)?(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?\\s*(" + DAYPART + ")?\\s*-\\s*(.*)$")
    }
  ];

  function matchHeader(probe) {
    var ymdRes = [
      new RegExp("^\\s*\\[\\s*(\\d{4})[/.\\-](\\d{1,2})[/.\\-](\\d{1,2})[,\\u060C]?\\s+(?:(" + DAYPART + ")\\s+)?(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?\\s*(" + DAYPART + ")?\\s*\\]\\s*(.*)$"),
      new RegExp("^\\s*(\\d{4})[/.\\-](\\d{1,2})[/.\\-](\\d{1,2})[,\\u060C]?\\s+(?:(" + DAYPART + ")\\s+)?(\\d{1,2})[:.](\\d{2})(?:[:.](\\d{2}))?\\s*(" + DAYPART + ")?\\s*-\\s*(.*)$")
    ];
    for (var yi = 0; yi < ymdRes.length; yi++) {
      var ym = ymdRes[yi].exec(probe);
      if (ym) {
        return { ymd: true, year: parseInt(ym[1], 10),
          a: parseInt(ym[3], 10), b: parseInt(ym[2], 10),
          daypart: (ym[4] || ym[8] || '').toLowerCase(),
          hour: parseInt(ym[5], 10), min: parseInt(ym[6], 10),
          sec: ym[7] ? parseInt(ym[7], 10) : 0,
          rest: ym[9] || '', restLen: (ym[9] || '').length };
      }
    }
    for (var i = 0; i < PATTERNS.length; i++) {
      var m = PATTERNS[i].re.exec(probe);
      if (m) {
        return {
          a: parseInt(m[1], 10), b: parseInt(m[2], 10),
          year: parseInt(m[3], 10),
          daypart: (m[4] || m[8] || '').toLowerCase(),
          hour: parseInt(m[5], 10), min: parseInt(m[6], 10),
          sec: m[7] ? parseInt(m[7], 10) : 0,
          rest: m[9] || '',
          restLen: (m[9] || '').length
        };
      }
    }
    return null;
  }

  function inferDayFirst(headers) {
    var sawDayEvidence = false, sawMonthEvidence = false;
    for (var i = 0; i < headers.length; i++) {
      if (headers[i].a > 12) sawDayEvidence = true;
      if (headers[i].b > 12) sawMonthEvidence = true;
    }
    if (sawDayEvidence && !sawMonthEvidence) return true;
    if (sawMonthEvidence && !sawDayEvidence) return false;
    return true; // default: most of the world writes day first
  }

  function toTimestamp(h, dayFirst) {
    var day = h.ymd ? h.a : (dayFirst ? h.a : h.b);
    var month = h.ymd ? h.b : (dayFirst ? h.b : h.a);
    var year = h.year < 100 ? 2000 + h.year : h.year;
    var hour = h.hour;
    var dp = h.daypart || '';
    var isPM = /pm|nachm|tarde|noite|abends|오후|下午/.test(dp) || dp.indexOf('ب.ظ') >= 0 || dp === 'م' || dp === 'شب' || dp.indexOf('عصر') >= 0 || dp.indexOf('بعدازظهر') >= 0;
    var isAM = /am|vorm|mañana|manhã|morgens|오전|上午/.test(dp) || dp.indexOf('ق.ظ') >= 0 || dp === 'ص' || dp.indexOf('صبح') >= 0 || dp.indexOf('قبل') >= 0 || dp.indexOf('نیمه') >= 0;
    if (isPM && hour < 12) hour += 12;
    if (isAM && hour === 12) hour = 0;
    var d = new Date(year, month - 1, day, hour, h.min, h.sec);
    return isNaN(d.getTime()) ? null : d;
  }

  var MEDIA_NAME_RE = /([A-Za-z0-9_\-]*?(?:IMG|VID|AUD|PTT|STK|DOC|PHOTO|VIDEO|VOICE|GIF)[A-Za-z0-9_\-]*?\.(?:jpg|jpeg|png|webp|gif|mp4|mov|3gp|opus|mp3|m4a|aac|ogg|pdf|docx?|xlsx?|pptx?|zip|vcf|txt))/i;
  var MEDIA_OMITTED = ['<media omitted>', '<média omis>', '<medien ausgelassen>', '<archivo multimedia omitido>', '<mídia omitida>', '<media weggelaten>', '<medya atlandı>', '<медиа пропущено>'];

  // Classify the body of a message: media (with filename if any), omitted-media, or text.
  function classifyBody(body, mediaSet) {
    var t = body.trim();
    var att = /<attached:\s*([^>]+)>/i.exec(t);
    if (att) return { kind: 'media', file: att[1].trim() };
    var low = t.toLowerCase();
    for (var i = 0; i < MEDIA_OMITTED.length; i++) {
      if (low === MEDIA_OMITTED[i]) return { kind: 'omitted' };
    }
    var mm = MEDIA_NAME_RE.exec(t);
    if (mm) {
      var fname = mm[1];
      var restText = t.replace(BIDI, '').replace(mm[0], '').replace(/\(file attached\)/i, '').replace(/فایل پیوست شد/g, '').trim();
      if (mediaSet && mediaSet[fname]) {
        return { kind: 'media', file: fname, caption: restText || null };
      }
      if (!mediaSet && restText === '') {
        return { kind: 'media', file: fname };
      }
      if (mediaSet && restText === '') {
        return { kind: 'media', file: fname };
      }
    }
    return { kind: 'text' };
  }

  /**
   * parseWhatsApp(text, options)
   * options: { mediaFiles: [names] | null, dayFirst: true|false|null }
   * returns { messages, participants, dayFirst, dateRange }
   * message: { ts: Date, sender: string|null, text, system: bool,
   *            kind: 'text'|'media'|'omitted', file, caption }
   */
  function parseWhatsApp(text, options) {
    options = options || {};
    var mediaSet = null;
    if (options.mediaFiles) {
      mediaSet = {};
      options.mediaFiles.forEach(function (n) { mediaSet[n] = true; });
    }
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    // Pass 1: find headers, infer day/month order.
    var probes = lines.map(probeLine);
    var rawHeaders = [];
    probes.forEach(function (p) { var h = matchHeader(p); if (h) rawHeaders.push(h); });
    var dayFirst = (options.dayFirst === null || options.dayFirst === undefined)
      ? inferDayFirst(rawHeaders) : !!options.dayFirst;

    // Pass 2: build messages; non-header lines continue the previous message.
    var messages = [];
    var participants = [];
    var seen = {};
    var current = null;
    lines.forEach(function (rawLine, idx) {
      var h = matchHeader(probes[idx]);
      if (h) {
        // Take the body from the RAW line (same length as probe) so the
        // original digits and marks survive into the message text.
        var rest = h.restLen > 0 ? rawLine.slice(rawLine.length - h.restLen) : '';
        var ts = toTimestamp(h, dayFirst);
        var splitAt = rest.indexOf(': ');
        var sender = null, body = rest;
        if (splitAt > 0) {
          sender = rest.slice(0, splitAt).trim();
          body = rest.slice(splitAt + 2);
        }
        current = {
          ts: ts, sender: sender, text: body,
          system: sender === null, kind: 'text', file: null, caption: null
        };
        if (sender && !seen[sender]) { seen[sender] = true; participants.push(sender); }
        messages.push(current);
      } else if (current) {
        current.text += '\n' + rawLine;
      }
    });
    // Classify bodies (after full text assembled, so multi-line captions work).
    messages.forEach(function (msg) {
      if (msg.system) return;
      var c = classifyBody(msg.text, mediaSet);
      msg.kind = c.kind;
      if (c.file) msg.file = c.file;
      if (c.caption) msg.caption = c.caption;
    });
    var range = null;
    for (var i = 0; i < messages.length; i++) {
      if (!messages[i].ts) continue;
      if (!range) range = { from: messages[i].ts, to: messages[i].ts };
      else {
        if (messages[i].ts < range.from) range.from = messages[i].ts;
        if (messages[i].ts > range.to) range.to = messages[i].ts;
      }
    }
    return { messages: messages, participants: participants, dayFirst: dayFirst, dateRange: range };
  }

  // Normalization for search: Arabic/Persian letter unification, digit folding,
  // diacritic + tatweel removal, ZWNJ/ZWJ dropped. Applied to BOTH haystack and needle.
  function normalizeForSearch(s) {
    return String(s)
      .replace(/[٠-٩۰-۹]/g, function (c) {
        var code = c.charCodeAt(0);
        return code >= 0x0660 && code <= 0x0669 ? String(code - 0x0660) : String(code - 0x06F0);
      })
      .replace(/ي/g, 'ی').replace(/ك/g, 'ک')
      .replace(/ة|ۀ/g, 'ه').replace(/[أإآ]/g, 'ا')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ی').replace(/ٰ/g, 'ا')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/ـ/g, '')
      .replace(/[\u200C\u200D]/g, '')
      .toLowerCase();
  }

  // ---------------- Telegram (Desktop JSON export) ----------------
  // Schema: core.telegram.org/import-export. Single chat = Chat object at the
  // top level; account export = root.chats.list[]; owner = personal_information.
  function flattenText(t) {
    if (t == null) return '';
    if (typeof t === 'string') return t;
    if (Array.isArray(t)) {
      return t.map(function (p) {
        if (typeof p === 'string') return p;
        return (p && p.text) || '';
      }).join('');
    }
    return '';
  }

  function serviceText(m) {
    var actor = m.actor || '';
    var members = (m.members || []).join(', ');
    switch (m.action) {
      case 'create_group': return actor + ' created the group' + (m.title ? ' "' + m.title + '"' : '');
      case 'create_channel': return actor + ' created the channel' + (m.title ? ' "' + m.title + '"' : '');
      case 'edit_group_title': return actor + ' changed the group name to "' + (m.title || '') + '"';
      case 'edit_group_photo': return actor + ' changed the group photo';
      case 'delete_group_photo': return actor + ' removed the group photo';
      case 'invite_members': return actor + ' invited ' + members;
      case 'join_group_by_link': return actor + ' joined the group via an invite link';
      case 'remove_members': return actor + ' removed ' + members;
      case 'pin_message': return actor + ' pinned a message';
      case 'unpin_message': return actor + ' unpinned a message';
      case 'create_topic': return actor + ' created the topic "' + (m.title || '') + '"';
      case 'edit_topic': return actor + ' edited the topic';
      default: return (actor ? actor + ' · ' : '') + String(m.action || 'service').replace(/_/g, ' ');
    }
  }

  function parseTelegramChat(chat) {
    var msgs = [], participants = [], seen = {};
    (chat.messages || []).forEach(function (m) {
      var ts = m.date_unixtime ? new Date(parseInt(m.date_unixtime, 10) * 1000)
        : (m.date ? new Date(m.date) : null);
      if (m.type === 'service') {
        msgs.push({ ts: ts, sender: null, senderId: null, text: serviceText(m), system: true, kind: 'text', file: null, caption: null });
        return;
      }
      var sender = m.from || null;
      if (sender && !seen[sender]) { seen[sender] = 1; participants.push(sender); }
      var text = flattenText(m.text);
      if (!text && m.text_entities) text = flattenText(m.text_entities);
      if (m.forwarded_from) text = 'Forwarded from ' + m.forwarded_from + (text ? '\n' + text : '');
      var file = null;
      if (m.photo) file = m.photo;
      else if (m.file) file = m.file;
      if (file) {
        msgs.push({ ts: ts, sender: sender, senderId: m.from_id || null, text: text, system: false, kind: 'media', file: file, caption: text || null });
      } else {
        msgs.push({ ts: ts, sender: sender, senderId: m.from_id || null, text: text, system: false, kind: 'text', file: null, caption: null });
      }
    });
    var range = null;
    for (var i = 0; i < msgs.length; i++) {
      if (!msgs[i].ts) continue;
      if (!range) range = { from: msgs[i].ts, to: msgs[i].ts };
      else {
        if (msgs[i].ts < range.from) range.from = msgs[i].ts;
        if (msgs[i].ts > range.to) range.to = msgs[i].ts;
      }
    }
    return { messages: msgs, participants: participants, dayFirst: true, dateRange: range };
  }

  function parseTelegramRoot(root) {
    var chats = [], ownerName = null, ownerId = null;
    if (root && root.personal_information && root.personal_information.user_id) {
      ownerId = 'user' + root.personal_information.user_id;
    }
    var list = null;
    if (root && Array.isArray(root.messages)) list = [root];
    else if (root && root.chats && Array.isArray(root.chats.list)) list = root.chats.list;
    (list || []).forEach(function (c) {
      if (ownerId && !ownerName && Array.isArray(c.messages)) {
        for (var i = 0; i < c.messages.length; i++) {
          if (c.messages[i].from_id === ownerId && c.messages[i].from) { ownerName = c.messages[i].from; break; }
        }
      }
      chats.push({ name: c.name || '(no name)', type: c.type || '', id: c.id, parsed: parseTelegramChat(c) });
    });
    return { chats: chats, ownerName: ownerName };
  }

  var VISUAL_EXTS = { jpg: 1, jpeg: 1, png: 1, webp: 1, gif: 1, mp4: 1, mov: 1, '3gp': 1 };
  function isVisualMedia(m) {
    if (!m || m.kind !== 'media' || !m.file) return false;
    var e = m.file.split('.').pop().toLowerCase();
    return !!VISUAL_EXTS[e];
  }
  /* Group consecutive visual-media messages from the same sender, sent within
     ALBUM_GAP_MS of each other, into album units (WhatsApp/Telegram albums).
     Returns render units: [{type:'single'|'album', idxs:[message indexes]}]. */
  var ALBUM_GAP_MS = 5000;
  function groupMediaRuns(messages) {
    var units = [];
    var i = 0;
    while (i < messages.length) {
      var m = messages[i];
      if (isVisualMedia(m)) {
        var run = [i];
        var j = i + 1;
        while (j < messages.length && isVisualMedia(messages[j]) &&
               messages[j].sender === m.sender &&
               messages[j - 1].ts && messages[j].ts &&
               messages[j].ts - messages[j - 1].ts >= 0 &&
               messages[j].ts - messages[j - 1].ts <= ALBUM_GAP_MS) {
          run.push(j); j++;
        }
        if (run.length >= 2) { units.push({ type: 'album', idxs: run }); i = j; continue; }
      }
      units.push({ type: 'single', idxs: [i] });
      i++;
    }
    return units;
  }

  /* ---- Telegram Desktop HTML export (messages.html, messages2.html, ...) ---- */
  var MONTH_NAMES = { January: 0, February: 1, March: 2, April: 3, May: 4, June: 5, July: 6, August: 7, September: 8, October: 9, November: 10, December: 11 };
  function parseServiceDate(text) {
    var m = /(\d{1,2}) (\w+) (\d{4})/.exec(text);
    if (m && MONTH_NAMES[m[2]] !== undefined) return new Date(+m[3], MONTH_NAMES[m[2]], +m[1]);
    m = /(\w+) (\d{1,2}),? (\d{4})/.exec(text);
    if (m && MONTH_NAMES[m[1]] !== undefined) return new Date(+m[3], MONTH_NAMES[m[1]], +m[2]);
    return null;
  }
  function parseTitleDate(title) {
    var m = /(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})/.exec(title || '');
    if (!m) return null;
    return new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]);
  }
  function parseTelegramHtml(htmlTexts, domParser) {
    var DP = domParser || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (!DP) throw new Error('DOMParser unavailable');
    var messages = [];
    var participants = [];
    var seen = {};
    var lastSender = null;
    var pendingTs = null;
    function addParticipant(name) { if (name && !seen[name]) { seen[name] = 1; participants.push(name); } }
    function extractText(el) {
      if (!el) return '';
      var out = '';
      (function walk(node) {
        for (var i = 0; i < node.childNodes.length; i++) {
          var n = node.childNodes[i];
          if (n.nodeType === 3) out += n.textContent;
          else if (n.nodeType === 1) { if (n.tagName === 'BR') out += '\n'; else walk(n); }
        }
      })(el);
      return out.replace(/[ \t]+\n/g, '\n').trim();
    }
    function ownField(body, selector, forwarded) {
      var all = body.querySelectorAll(selector);
      for (var i = 0; i < all.length; i++) {
        var insideFwd = all[i].closest && all[i].closest('.forwarded');
        if (forwarded ? insideFwd : !insideFwd) return all[i];
      }
      return null;
    }
    htmlTexts.forEach(function (html) {
      var doc = new DP().parseFromString(html, 'text/html');
      var nodes = doc.querySelectorAll('.message');
      for (var k = 0; k < nodes.length; k++) {
        var el = nodes[k];
        if (el.classList.contains('service')) {
          var st = extractText(el.querySelector('.body') || el);
          var sd = parseServiceDate(st);
          if (sd) { pendingTs = sd; continue; }
          if (st) messages.push({ ts: pendingTs, sender: null, text: st, system: true, kind: 'text' });
          continue;
        }
        var body = el.querySelector('.body') || el;
        var dateEl = body.querySelector('.date');
        var ts = parseTitleDate(dateEl && dateEl.getAttribute('title'));
        if (ts) pendingTs = ts;
        var fromEl = ownField(body, '.from_name', null);
        var sender = fromEl ? extractText(fromEl) : (el.classList.contains('joined') ? lastSender : null);
        if (sender) lastSender = sender;
        addParticipant(sender);
        var fwd = body.querySelector('.forwarded');
        var fwdPrefix = '';
        if (fwd) {
          var ff = fwd.querySelector('.from_name');
          if (ff) fwdPrefix = 'Forwarded from ' + extractText(ff) + ': ';
        }
        var textEl = ownField(body, '.text', null) || (fwd ? ownField(body, '.text', true) : null);
        var text = extractText(textEl);
        var mediaA = el.querySelector('a.photo_wrap, a.video_file_wrap, a.voice_message_wrap, a.audio_file_wrap, a.file_wrap, a.sticker_wrap, a.animated_wrap, a.video_message_wrap');
        if (mediaA && mediaA.getAttribute('href')) {
          var msg = { ts: ts, sender: sender, text: '', system: false, kind: 'media', file: mediaA.getAttribute('href') };
          var cap = (fwdPrefix + text).trim();
          if (cap) msg.caption = cap;
          messages.push(msg);
          continue;
        }
        if (fwdPrefix) text = fwdPrefix + text;
        messages.push({ ts: ts, sender: sender, text: text, system: false, kind: 'text' });
      }
    });
    var range = null;
    messages.forEach(function (m) {
      if (!m.ts) return;
      if (!range) range = { from: m.ts, to: m.ts };
      else { if (m.ts < range.from) range.from = m.ts; if (m.ts > range.to) range.to = m.ts; }
    });
    return { messages: messages, participants: participants, dateRange: range, dayFirst: true };
  }


  /* ---- Features: months, filters, stats, export (pure, testable) ---- */
  var PHOTO_EXTS={jpg:1,jpeg:1,png:1,webp:1,gif:1,bmp:1,heic:1};
  var VIDEO_EXTS={mp4:1,mov:1,'3gp':1,webm:1,mkv:1,avi:1};
  var VOICE_EXTS={opus:1,ogg:1,mp3:1,m4a:1,aac:1,wav:1,amr:1};
  var LINK_RE=/(?:https?:\/\/|www\.|t\.me\/|telegram\.me\/)[^\s<>"'،؛]+/i;
  function extOfFile(f){ if(!f) return ''; var i=String(f).lastIndexOf('.'); return i>=0?String(f).slice(i+1).toLowerCase():''; }
  function mediaTypeOf(m){
    if(!m) return 'text';
    if(m.system) return 'system';
    if(m.kind==='omitted') return 'omitted';
    if(m.kind==='media' && m.file){
      var e=extOfFile(m.file);
      if(PHOTO_EXTS[e]) return 'photo';
      if(VIDEO_EXTS[e]) return 'video';
      if(VOICE_EXTS[e]) return 'voice';
      return 'file';
    }
    var t=(m.text||'')+' '+(m.caption||'');
    if(LINK_RE.test(t)) return 'link';
    return 'text';
  }
  function monthKey(d){ return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2); }
  function monthIndex(messages){
    var out=[], byKey={};
    (messages||[]).forEach(function(m,i){
      if(!m.ts || m.system) return; // stray encryption notice can carry a far-off date
      var k=monthKey(m.ts);
      if(!byKey[k]){ byKey[k]={key:k,year:m.ts.getFullYear(),month:m.ts.getMonth(),count:0,firstIdx:i}; out.push(byKey[k]); }
      byKey[k].count++;
    });
    out.sort(function(a,b){ return a.year-b.year || a.month-b.month; });
    return out;
  }
  // First message index at/after start of given month; if month is before chat -> 0,
  // if after chat -> last index. Works even if a stray system notice is out of order:
  // prefer exact month's firstIdx from monthIndex when present.
  function firstIndexOfMonth(messages, year, month){
    if(!messages || !messages.length) return 0;
    var mi=monthIndex(messages);
    for(var i=0;i<mi.length;i++){ if(mi[i].year===year && mi[i].month===month) return mi[i].firstIdx; }
    var target=new Date(year,month,1).getTime();
    for(var j=0;j<messages.length;j++){ if(messages[j].ts && messages[j].ts.getTime()>=target) return j; }
    return messages.length-1;
  }
  function filterIndices(messages, f){
    f=f||{}; var out=[];
    var from=f.from?new Date(f.from).getTime():null;
    var to=f.to?new Date(f.to).getTime():null;
    if(to!==null && f.toInclusiveDay) to+=24*3600*1000-1;
    (messages||[]).forEach(function(m,i){
      if(f.sender && m.sender!==f.sender) return;
      if(f.type && f.type!=='all'){
        var t=mediaTypeOf(m);
        if(f.type==='media'){ if(!(t==='photo'||t==='video'||t==='voice'||t==='file'||t==='omitted')) return; }
        else if(t!==f.type) return;
      }
      if(from!==null && (!m.ts || m.ts.getTime()<from)) return;
      if(to!==null && (!m.ts || m.ts.getTime()>to)) return;
      out.push(i);
    });
    return out;
  }
  function median(arr){
    if(!arr.length) return null;
    var a=arr.slice().sort(function(x,y){return x-y;});
    var mid=Math.floor(a.length/2);
    return a.length%2?a[mid]:(a[mid-1]+a[mid])/2;
  }
  var STOP={the:1,and:1,for:1,you:1,that:1,this:1,with:1,have:1,are:1,was:1,not:1,but:1,all:1,can:1,her:1,one:1,our:1,out:1,has:1,had:1,what:1,when:1,were:1,will:1,there:1,their:1,from:1,been:1,more:1,into:1,than:1,them:1,very:1,just:1,like:1,know:1,take:1,yeah:1,yes:1,
    'و':1,'در':1,'به':1,'از':1,'که':1,'این':1,'رو':1,'را':1,'با':1,'برای':1,'من':1,'تو':1,'او':1,'ما':1,'شما':1,'آنها':1,'است':1,'بود':1,'شد':1,'می':1,'نمی':1,'هم':1,'یا':1,'اگر':1,'اما':1,'تا':1,'بر':1,'نیز':1,'چه':1,'کی':1,'چرا':1,'چطور':1,'آره':1,'نه':1,'خب':1,'دیگه':1,'یه':1,'یک':1,'دو':1,'سه':1};
  function computeStats(messages, participants){
    messages=messages||[]; participants=participants||[];
    var per={}, order=[];
    function P(name){ if(!per[name]){ per[name]={name:name,count:0,chars:0,photo:0,video:0,voice:0,file:0,link:0,text:0,starts:0,responses:[],first:null,last:null}; order.push(name);} return per[name]; }
    participants.forEach(P);
    var total=0, system=0, byDay={}, byHour=[], heat=[], emojiCount={}, wordCount={};
    for(var h=0;h<24;h++) byHour.push(0);
    for(var d=0;d<7;d++){ heat.push([]); for(var hh=0;hh<24;hh++) heat[d].push(0); }
    var types={photo:0,video:0,voice:0,file:0,link:0,text:0,omitted:0};
    var prev=null, GAP=6*3600*1000;
    var EMOJI_RE=null;
    try{ EMOJI_RE=new RegExp('\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic})*','gu'); }catch(e){}
    messages.forEach(function(m){
      if(m.system || !m.sender){ system++; return; }
      total++;
      var p=P(m.sender); p.count++;
      var txt=m.text||m.caption||'';
      p.chars+=txt.length;
      var t=mediaTypeOf(m);
      if(types[t]!==undefined) types[t]++;
      if(p[t]!==undefined) p[t]++;
      if(m.ts){
        if(!p.first||m.ts<p.first) p.first=m.ts;
        if(!p.last||m.ts>p.last) p.last=m.ts;
        var dk=m.ts.getFullYear()+'-'+('0'+(m.ts.getMonth()+1)).slice(-2)+'-'+('0'+m.ts.getDate()).slice(-2);
        byDay[dk]=(byDay[dk]||0)+1;
        byHour[m.ts.getHours()]++;
        heat[m.ts.getDay()][m.ts.getHours()]++;
      }
      if(EMOJI_RE && txt){
        var ems=txt.match(EMOJI_RE);
        if(ems) ems.forEach(function(e){ emojiCount[e]=(emojiCount[e]||0)+1; });
      }
      if(txt && t!=='link' || txt){
        var norm=normalizeForSearch(txt).replace(/https?:\/\/\S+|www\.\S+|t\.me\/\S+/g,' ');
        var words=norm.split(/[^\p{L}\p{N}]+/u);
        words.forEach(function(w){ if(w.length>=3 && !STOP[w] && !/^\d+$/.test(w)) wordCount[w]=(wordCount[w]||0)+1; });
      }
      if(prev && prev.sender && m.ts && prev.ts){
        var gap=m.ts-prev.ts;
        if(gap>GAP) p.starts++;
        else if(prev.sender!==m.sender && gap>=0) p.responses.push(gap);
      } else if(!prev){ p.starts++; }
      prev=m;
    });
    var days=Object.keys(byDay).sort();
    var busiestDay=null;
    days.forEach(function(k){ if(!busiestDay||byDay[k]>busiestDay.count) busiestDay={date:k,count:byDay[k]}; });
    var busiestHour=null;
    byHour.forEach(function(c,h){ if(c>0&&(!busiestHour||c>busiestHour.count)) busiestHour={hour:h,count:c}; });
    // longest streak of consecutive calendar days with >=1 message
    var streak={length:0,from:null,to:null}, curLen=0, curFrom=null, prevDayMs=null;
    days.forEach(function(k){
      var parts=k.split('-'); var ms=new Date(+parts[0],+parts[1]-1,+parts[2]).getTime();
      if(prevDayMs!==null && Math.round((ms-prevDayMs)/86400000)===1){ curLen++; }
      else { curLen=1; curFrom=k; }
      if(curLen>streak.length) streak={length:curLen,from:curFrom,to:k};
      prevDayMs=ms;
    });
    function top(obj,n){ return Object.keys(obj).map(function(k){return {key:k,count:obj[k]};}).sort(function(a,b){return b.count-a.count;}).slice(0,n||10); }
    var people=order.map(function(name){
      var p=per[name];
      return {name:p.name,count:p.count,percent:total?Math.round(p.count/total*1000)/10:0,chars:p.chars,
        avgChars:p.count?Math.round(p.chars/p.count):0,photo:p.photo,video:p.video,voice:p.voice,file:p.file,link:p.link,text:p.text,
        starts:p.starts,medianResponseMs:median(p.responses),responses:p.responses.length,first:p.first,last:p.last};
    }).sort(function(a,b){return b.count-a.count;});
    var firstMsg=null,lastMsg=null;
    messages.forEach(function(m){ if(m.ts&&!m.system){ if(!firstMsg||m.ts<firstMsg.ts)firstMsg=m; if(!lastMsg||m.ts>lastMsg.ts)lastMsg=m; } });
    return {total:total,system:system,people:people,types:types,byDay:byDay,byHour:byHour,heat:heat,
      busiestDay:busiestDay,busiestHour:busiestHour,streak:streak,activeDays:days.length,
      topEmoji:top(emojiCount,12),topWords:top(wordCount,15),
      first:firstMsg?{ts:firstMsg.ts,sender:firstMsg.sender}:null,
      last:lastMsg?{ts:lastMsg.ts,sender:lastMsg.sender}:null};
  }
  function escHtml(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function pad2(n){ return (n<10?'0':'')+n; }
  function fmtDateTime(d){ if(!d) return ''; return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+' '+pad2(d.getHours())+':'+pad2(d.getMinutes()); }
  function msgExportText(m){
    if(m.kind==='media'&&m.file) return '[file: '+m.file+']'+(m.caption?'\n'+m.caption:'');
    if(m.kind==='omitted') return '[media omitted]';
    return m.text||m.caption||'';
  }
  function toCSV(messages, indices, nameFn){
    function q(s){ s=String(s==null?'':s); return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; }
    var rows=['date,time,sender,type,text,file'];
    (indices||messages.map(function(_,i){return i;})).forEach(function(i){
      var m=messages[i]; if(!m) return;
      rows.push([m.ts?m.ts.getFullYear()+'-'+pad2(m.ts.getMonth()+1)+'-'+pad2(m.ts.getDate()):'',
        m.ts?pad2(m.ts.getHours())+':'+pad2(m.ts.getMinutes()):'',
        q(m.sender?(nameFn?nameFn(m.sender):m.sender):''), mediaTypeOf(m), q(msgExportText(m)), q(m.file||'')].join(','));
    });
    return '\uFEFF'+rows.join('\n');
  }
  function toMarkdown(messages, indices, title, nameFn){
    var out=['# '+(title||'Chat export'),''];
    var lastDay='';
    (indices||messages.map(function(_,i){return i;})).forEach(function(i){
      var m=messages[i]; if(!m) return;
      var day=m.ts?m.ts.getFullYear()+'-'+pad2(m.ts.getMonth()+1)+'-'+pad2(m.ts.getDate()):'';
      if(day&&day!==lastDay){ out.push('','## '+day,''); lastDay=day; }
      var who=m.system?'_system_':'**'+(m.sender?(nameFn?nameFn(m.sender):m.sender):'')+'**';
      out.push('- '+(m.ts?pad2(m.ts.getHours())+':'+pad2(m.ts.getMinutes()):'')+' '+who+': '+msgExportText(m).replace(/\n/g,'\n  '));
    });
    return out.join('\n');
  }
  function toStandaloneHTML(messages, indices, title, nameFn){
    var rows=[];
    (indices||messages.map(function(_,i){return i;})).forEach(function(i){
      var m=messages[i]; if(!m) return;
      var who=m.system?'':escHtml(m.sender?(nameFn?nameFn(m.sender):m.sender):'');
      rows.push('<div class="m'+(m.system?' sys':'')+'"><div class="meta">'+escHtml(fmtDateTime(m.ts))+(who?' · <b>'+who+'</b>':'')+'</div><div class="t" dir="auto">'+escHtml(msgExportText(m))+'</div></div>');
    });
    return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+escHtml(title||'Chat export')+'</title>'+
      '<style>body{font-family:system-ui,sans-serif;background:#0b141a;color:#e9edef;max-width:820px;margin:0 auto;padding:16px}h1{font-size:19px}.m{background:#1f2c34;border-radius:10px;padding:8px 11px;margin:6px 0}.sys{opacity:.75;text-align:center}.meta{color:#8696a0;font-size:12px;margin-bottom:3px}.t{white-space:pre-wrap;word-break:break-word;font-size:14.5px;line-height:1.5}@media print{body{background:#fff;color:#000}.m{background:#f2f2f2;break-inside:avoid}.meta{color:#555}}</style></head><body><h1>'+escHtml(title||'Chat export')+'</h1>'+rows.join('\n')+'</body></html>';
  }
  function anonymizer(participants){
    var map={};
    (participants||[]).forEach(function(p,i){ map[p]='Person '+String.fromCharCode(65+(i%26))+(i>=26?Math.floor(i/26):''); });
    return function(name){ return map[name]||name; };
  }
  function bookmarkOf(messages, idx){
    var m=messages[idx]; if(!m) return null;
    return {idx:idx,ts:m.ts?m.ts.toISOString():null,sender:m.sender||null,
      snippet:String(m.text||m.caption||m.file||'').replace(/\s+/g,' ').slice(0,120)};
  }
  // Resolve imported bookmarks against current messages; returns valid idx list.
  function resolveBookmarks(messages, list){
    var out=[], seen={};
    (list||[]).forEach(function(b){
      if(!b) return;
      var idx=(typeof b.idx==='number')?b.idx:null;
      function matches(i){
        var m=messages[i]; if(!m) return false;
        if(b.ts && (!m.ts || m.ts.toISOString()!==b.ts)) return false;
        if(b.sender && m.sender!==b.sender) return false;
        return true;
      }
      if(idx===null || !matches(idx)){
        idx=null;
        for(var i=0;i<messages.length;i++){ if(matches(i)){ idx=i; break; } }
      }
      if(idx!==null && !seen[idx]){ seen[idx]=1; out.push(idx); }
    });
    return out.sort(function(a,b){return a-b;});
  }

  var api = {
    parseWhatsApp: parseWhatsApp,
    parseTelegramRoot: parseTelegramRoot,
    parseTelegramHtml: parseTelegramHtml,
    normalizeForSearch: normalizeForSearch,
    groupMediaRuns: groupMediaRuns,
    mediaTypeOf: mediaTypeOf,
    monthIndex: monthIndex,
    firstIndexOfMonth: firstIndexOfMonth,
    filterIndices: filterIndices,
    computeStats: computeStats,
    toCSV: toCSV,
    toMarkdown: toMarkdown,
    toStandaloneHTML: toStandaloneHTML,
    anonymizer: anonymizer,
    bookmarkOf: bookmarkOf,
    resolveBookmarks: resolveBookmarks,
    _probeLine: probeLine,
    _matchHeader: matchHeader
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ChatParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
