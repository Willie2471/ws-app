/* Holiday theme for the Home page only. On the day itself (Eastern time) Home shows a greeting card and
   something drifting down the screen; the next day it is gone. Nothing here blocks a tap.
   To preview a day: home.html?holiday=christmas (newyear, easter, memorial, july4, labor, veterans, thanksgiving). */
(function () {
  function ymd() {
    var p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return [+p.year, +p.month, +p.day];
  }
  function dow(y, m, d) { return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
  function nth(y, m, wd, n) { return 1 + (wd - dow(y, m, 1) + 7) % 7 + (n - 1) * 7; }
  function lastMonday(y, m) { var end = new Date(Date.UTC(y, m, 0)).getUTCDate(); return end - (dow(y, m, end) + 6) % 7; }
  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
    var l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return [Math.floor((h + l - 7 * m + 114) / 31), (h + l - 7 * m + 114) % 31 + 1];
  }
  function which() {
    var t = ymd(), y = t[0], m = t[1], d = t[2], e = easter(y);
    if (m === 1 && d === 1) return 'newyear';
    if (m === e[0] && d === e[1]) return 'easter';
    if (m === 5 && d === lastMonday(y, 5)) return 'memorial';
    if (m === 7 && d === 4) return 'july4';
    if (m === 9 && d === nth(y, 9, 1, 1)) return 'labor';
    if (m === 11 && d === 11) return 'veterans';
    if (m === 11 && d === nth(y, 11, 4, 4)) return 'thanksgiving';
    if (m === 12 && d === 25) return 'christmas';
    return '';
  }

  var FLAKE = '<svg viewBox="-10 -10 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M0-9V9M-7.8-4.5L7.8 4.5M-7.8 4.5L7.8-4.5M-2.5-8L0-5.5 2.5-8M-2.5 8L0 5.5 2.5 8"/></svg>';
  var STAR = '<svg viewBox="-10 -10 20 20" fill="currentColor"><path d="M0-9L2.2-2.8 8.6-2.8 3.5 1.1 5.3 7.3 0 3.6-5.3 7.3-3.5 1.1-8.6-2.8-2.2-2.8Z"/></svg>';
  var LEAF = '<svg viewBox="-10 -10 20 20" fill="currentColor"><path d="M0-9C6-6 8 1 0 8C-8 1-6-6 0-9Z"/><path d="M0 5V10" stroke="currentColor" stroke-width="1.5"/></svg>';
  var DOT = '<svg viewBox="-10 -10 20 20" fill="currentColor"><rect x="-4" y="-7" width="8" height="14" rx="2"/></svg>';

  function sky(top, bottom, inner) {
    return '<svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="hsky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + top + '"/><stop offset="1" stop-color="' + bottom + '"/></linearGradient></defs><rect width="360" height="150" fill="url(#hsky)"/>' + inner + '</svg>';
  }
  var NATIVITY = sky('#0B1B3F', '#27457A',
    '<g fill="#fff"><circle cx="28" cy="24" r="1.4"/><circle cx="74" cy="52" r="1"/><circle cx="108" cy="18" r="1.2"/><circle cx="262" cy="30" r="1.3"/><circle cx="306" cy="60" r="1"/><circle cx="336" cy="20" r="1.5"/><circle cx="52" cy="82" r="1"/></g>' +
    '<path d="M180 4L183 20 199 23 183 26 180 62 177 26 161 23 177 20Z" fill="#FFE7A3"/><circle cx="180" cy="23" r="9" fill="#FFF6D5" opacity=".8"/>' +
    '<path d="M0 132Q90 112 180 128T360 124V150H0Z" fill="#EAF2FB"/>' +
    '<path d="M104 70L180 34 256 70" fill="none" stroke="#8A5A33" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M116 68V132M244 68V132" stroke="#8A5A33" stroke-width="6"/>' +
    '<path d="M122 70L180 43 238 70V128H122Z" fill="#F2B84B" opacity=".22"/>' +
    /* Mary, kneeling */
    '<path d="M126 131Q128 100 142 92Q156 94 160 108L166 131Z" fill="#3E6FB8"/><circle cx="147" cy="86" r="9" fill="#E8B98F"/><path d="M137 90Q136 73 149 75Q158 78 157 87Q150 80 143 84Q141 94 143 100Z" fill="#BFD7F5"/>' +
    /* Joseph, standing with his staff */
    '<path d="M205 131L210 90Q218 82 227 90L233 131Z" fill="#7A4E2D"/><circle cx="218" cy="77" r="9" fill="#D9A87C"/><path d="M211 80Q218 95 225 80Q218 85 211 80Z" fill="#4A3323"/><path d="M237 66Q237 58 244 60M237 66V131" fill="none" stroke="#C9A06A" stroke-width="3" stroke-linecap="round"/>' +
    /* the child in the manger */
    '<path d="M168 118L190 134M192 118L170 134" stroke="#6B4424" stroke-width="4"/><path d="M163 109H197L192 121H168Z" fill="#A9743F"/><path d="M164 110L158 103M172 109L170 102M188 109L191 102M196 110L202 104" stroke="#F1CF63" stroke-width="2"/>' +
    '<circle cx="173" cy="103" r="10" fill="#FFE7A3" opacity=".75"/><path d="M176 109Q182 99 196 105L194 109Z" fill="#fff"/><circle cx="173" cy="104" r="5" fill="#E8B98F"/>');

  function crosses(y) { return '<g stroke="#5B3B22" stroke-width="4" stroke-linecap="round"><path d="M252 ' + y + 'V' + (y + 46) + 'M241 ' + (y + 12) + 'H263"/><path d="M222 ' + (y + 12) + 'V' + (y + 50) + 'M214 ' + (y + 22) + 'H230M282 ' + (y + 12) + 'V' + (y + 50) + 'M274 ' + (y + 22) + 'H290"/></g>'; }
  var EASTER = sky('#FFD9A0', '#FFF3D6',
    '<circle cx="104" cy="104" r="34" fill="#FFC94D"/><path d="M104 56V38M62 66L50 52M146 66L158 52M50 100H30M158 100H178" stroke="#FFC94D" stroke-width="4" stroke-linecap="round"/>' +
    crosses(54) + '<path d="M0 120Q90 96 180 122T360 108V150H0Z" fill="#5FAE5A"/>' +
    '<path d="M62 136Q66 96 102 96Q138 96 142 136Z" fill="#8B8F96"/><path d="M84 136Q84 108 102 108Q120 108 120 136Z" fill="#FFF8E1"/><circle cx="141" cy="123" r="15" fill="#A7ABB2"/>');

  function flag(inner) {
    var s = '';
    for (var i = 0; i < 13; i++) s += '<rect y="' + (i * 150 / 13) + '" width="360" height="' + (150 / 13 + .5) + '" fill="' + (i % 2 ? '#fff' : '#B22234') + '"/>';
    return '<svg viewBox="0 0 360 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + s + '<rect width="150" height="81" fill="#1F2F5E"/>' + inner + '</svg>';
  }
  function stars() { var s = ''; for (var r = 0; r < 4; r++) for (var c = 0; c < 7; c++) s += '<circle cx="' + (14 + c * 20) + '" cy="' + (12 + r * 19) + '" r="2.6" fill="#fff"/>'; return s; }
  var FLAG = flag(stars());
  var HARVEST = sky('#F6C169', '#FBE3B0',
    '<circle cx="180" cy="96" r="38" fill="#F08A24"/><path d="M0 108Q90 84 180 112T360 100V150H0Z" fill="#A9682C"/>' +
    '<g fill="#E8731A" stroke="#B4540C" stroke-width="2"><ellipse cx="96" cy="120" rx="26" ry="20"/><ellipse cx="96" cy="120" rx="11" ry="20"/><ellipse cx="136" cy="128" rx="17" ry="13"/><ellipse cx="262" cy="122" rx="23" ry="18"/><ellipse cx="262" cy="122" rx="10" ry="18"/></g><path d="M96 101Q96 92 104 90M262 105Q262 97 270 95" stroke="#4E7A27" stroke-width="4" fill="none" stroke-linecap="round"/>');
  var PARTY = sky('#161B33', '#37306B',
    [[70, 52, '#FFD166'], [180, 36, '#EF476F'], [286, 62, '#06D6A0'], [130, 100, '#6EC6FF'], [240, 108, '#FFB35C']].map(function (f) {
      var s = '';
      for (var a = 0; a < 12; a++) { var r = a * Math.PI / 6; s += 'M' + (f[0] + 9 * Math.cos(r)) + ' ' + (f[1] + 9 * Math.sin(r)) + 'L' + (f[0] + 26 * Math.cos(r)) + ' ' + (f[1] + 26 * Math.sin(r)); }
      return '<path d="' + s + '" stroke="' + f[2] + '" stroke-width="3" stroke-linecap="round"/>';
    }).join(''));

  var DAYS = {
    christmas: { title: 'Merry Christmas', line: 'For unto you is born this day in the city of David a Saviour, which is Christ the Lord.', ref: 'Luke 2:11', art: NATIVITY, label: 'The birth of Jesus: Mary and Joseph beside the manger under the star', fall: FLAKE, colors: ['#6FAEE0', '#9CC9EE', '#4F8FC9'], n: 40 },
    easter: { title: 'He Is Risen', line: 'He is not here: for he is risen, as he said.', ref: 'Matthew 28:6', art: EASTER, label: 'Sunrise over the empty tomb and three crosses', fall: LEAF, colors: ['#F4A6C0', '#C6A4E8', '#F7C95C'], n: 18 },
    thanksgiving: { title: 'Happy Thanksgiving', line: 'O give thanks unto the Lord, for he is good: for his mercy endureth for ever.', ref: 'Psalm 107:1', art: HARVEST, label: 'Harvest pumpkins at sunset', fall: LEAF, colors: ['#C8561B', '#E09020', '#8E4A22'], n: 24 },
    newyear: { title: 'Happy New Year', line: 'Behold, I make all things new.', ref: 'Revelation 21:5', art: PARTY, label: 'Fireworks', fall: DOT, colors: ['#EF476F', '#F2B300', '#06B58A', '#3C8DDE'], n: 36 },
    july4: { title: 'Happy Independence Day', line: 'Where the Spirit of the Lord is, there is liberty.', ref: '2 Corinthians 3:17', art: FLAG, label: 'American flag', fall: STAR, colors: ['#B22234', '#3C5AA8', '#E0A800'], n: 26 },
    memorial: { title: 'Memorial Day', line: 'Remembering those who gave their lives for our freedom.', ref: '', art: FLAG, label: 'American flag', fall: STAR, colors: ['#B22234', '#3C5AA8'], n: 14 },
    veterans: { title: 'Veterans Day', line: 'Thank you to all who have served.', ref: '', art: FLAG, label: 'American flag', fall: STAR, colors: ['#B22234', '#3C5AA8'], n: 18 },
    labor: { title: 'Happy Labor Day', line: 'And whatsoever ye do, do it heartily, as to the Lord.', ref: 'Colossians 3:23', art: FLAG, label: 'American flag', fall: STAR, colors: ['#B22234', '#3C5AA8', '#21A348'], n: 18 }
  };

  var CSS = '.holiday{margin-top:18px;border-radius:18px;overflow:hidden;border:1px solid var(--line);background:#fff}' +
    '.holiday svg{display:block;width:100%;height:150px}' +
    '.holiday-t{padding:10px 16px 12px;text-align:center}.holiday-t b{display:block;font-size:20px;color:var(--dark-green)}' +
    '.holiday-t p{margin:4px 0 0;font-size:13.5px;line-height:1.4;color:var(--muted)}.holiday-t i{white-space:nowrap}' +
    '.holiday-fall{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:60}' +
    '.holiday-fall span{position:absolute;top:-30px;animation:holidayFall linear infinite;opacity:.85}.holiday-fall svg{display:block;width:100%;height:100%}' +
    '@keyframes holidayFall{from{transform:translate(0,0) rotate(0)}50%{transform:translate(22px,52vh) rotate(160deg)}to{transform:translate(-8px,106vh) rotate(340deg)}}' +
    '@media (min-width:820px){.holiday{display:flex;align-items:center}.holiday>svg{width:440px;height:170px;flex:none}.holiday-t{flex:1;padding:16px 28px}.holiday-t b{font-size:26px}.holiday-t p{font-size:15px}}' +
    '@media (prefers-reduced-motion:reduce){.holiday-fall{display:none}}';

  var preview = '';
  try { preview = new URLSearchParams(location.search).get('holiday') || ''; } catch (e) {}
  var shown = '';
  function paint() {
    var key = DAYS.hasOwnProperty(preview) ? preview : which();
    if (key === shown) return;
    shown = key;
    [].forEach.call(document.querySelectorAll('.holiday, .holiday-fall'), function (x) { x.remove(); });
    var apps = document.getElementById('apps'), day = DAYS[key];
    if (!day || !apps) return;
    if (!document.getElementById('holidayCss')) {
      var st = document.createElement('style'); st.id = 'holidayCss'; st.textContent = CSS; document.head.appendChild(st);
    }
    var card = document.createElement('section');
    card.className = 'holiday';
    card.setAttribute('aria-label', day.title + '. ' + day.label);
    card.innerHTML = day.art + '<div class="holiday-t"><b>' + day.title + '</b><p>' + day.line + (day.ref ? ' <i>' + day.ref + '</i>' : '') + '</p></div>';
    apps.parentNode.insertBefore(card, apps);
    var fall = document.createElement('div');
    fall.className = 'holiday-fall';
    fall.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < day.n; i++) {
      var s = document.createElement('span'), size = 9 + Math.random() * 13, dur = 8 + Math.random() * 9;
      s.innerHTML = day.fall;
      s.style.cssText = 'left:' + (Math.random() * 100) + '%;width:' + size + 'px;height:' + size + 'px;color:' + day.colors[i % day.colors.length] +
        ';animation-duration:' + dur + 's;animation-delay:-' + (Math.random() * dur) + 's';
      fall.appendChild(s);
    }
    document.body.appendChild(fall);
  }
  try {
    paint();
    setInterval(paint, 60 * 1000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) paint(); });
  } catch (e) { /* decoration only: never break the start page */ }
})();
