// Phone side of GBD-200: the settings page, sending the choices to the watch,
// and - when the seconds show the temperature - forwarding it from the Pebble
// app's weather plugin (Pebble.subscribeToSource, plugins developer preview).

var keys = require('message_keys');

var STORAGE_KEY = 'gbd200-settings';
var FILL = 0, ORIGINAL = 1, REAL = 2, CUSTOM = 3;
var MIN_PERCENT = 100, MAX_PERCENT = 136, REAL_PERCENT = 110;  // matches src/c/main.c
var SECONDS_OFF = 0, SECONDS_ON = 1, SECONDS_TEMPERATURE = 2;  // matches src/c/main.c
var TZ_DST = 0, TZ_NAME = 1, TZ_OFF = 2;                       // matches src/c/main.c
var PANEL_GRAY = 0, PANEL_INVERTED = 1, PANEL_OFF = 2;         // matches src/c/main.c
var SHADE_SOLID = 0, SHADE_DARKER = 1, SHADE_DARKEST = 2;      // matches src/c/main.c
var BOOT_OFF = 0, BOOT_P_EBBLE = 1, BOOT_G_PEBBLE = 2, BOOT_CUSTOM = 3;  // matches src/c/main.c
var FLICK_LOGO = 0, FLICK_SWAP = 1;                            // matches src/c/main.c
var DAY_WEEKDAY = 0, DAY_MUSIC = 1;                           // matches src/c/main.c
var MUSIC_MAX = 64;                                            // matches src/c/main.c
var BOOT_CUSTOM_MAX = 8;
var BADGE_LINE_MAX = 6;
var DEFAULT_BADGE = ['SHOCK', 'RESIST'];

// Badge text: the characters the watch's badge font has.
function cleanBadge(text, fallback) {
  if (typeof text !== 'string') return fallback;
  return text.toUpperCase().replace(/[^A-Z0-9+-]/g, '').slice(0, BADGE_LINE_MAX);
}

// Custom logo lettering: the same characters plus spaces.
function cleanBootText(text) {
  if (typeof text !== 'string') return 'P-EBBLE';
  var t = text.toUpperCase().replace(/[^A-Z0-9+ -]/g, '').replace(/^ +| +$/g, '').slice(0, BOOT_CUSTOM_MAX);
  return t || 'P-EBBLE';
}

// Indicators, as a bitmask (matches src/c/main.c).
var INDICATORS = [
  {bit: 1, label: 'SNZ', detail: 'Snooze'},
  {bit: 4, label: 'Button tone off', detail: 'The crossed-out note'},
  {bit: 8, label: 'VIB', detail: 'Vibration'},
  {bit: 16, label: 'LT', detail: 'Auto light'},
  {bit: 256, label: 'Low battery (!)', detail: 'Shown when the Pebble battery is at 20% or less', inverted: true},
  {bit: 512, label: 'Notification bubble', detail: 'Drawn without the count: Pebble watchfaces can\'t read notifications', inverted: true},
  {bit: 64, label: 'Airplane', detail: 'Shown instead of the Bluetooth icons while the phone is disconnected'},
  {bit: 128, label: 'PEBBLE / WR30M', detail: 'Case printing above and below the display (where CASIO and WR20BAR are)', inverted: true},
  {bit: 1024, label: 'Button labels', detail: 'REV, UP and DOWN beside the buttons (and RUN\'s orange triangle by Select), when the display size leaves room', inverted: true}
];
var DEFAULT_INDICATORS = 2 | 4 | 8;

// The alarm icon (the speaker) is its own choice, stored in two Indicators
// bits: 2 = shown, 2048 = even when no alarm is set (matches src/c/main.c).
var ALARM_SHOWN = 2, ALARM_ALWAYS = 2048;
var ALARM_AUTO = 'auto', ALARM_ON = 'always', ALARM_OFF = 'off';

function loadSettings() {
  var s;
  try {
    s = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch (e) {
    s = {};
  }
  // Settings saved before the seconds could show the temperature.
  if (typeof s.SecondsMode !== 'number') {
    s.SecondsMode = s.ShowSeconds === true ? SECONDS_ON : defaultSecondsMode();
  }
  return s;
}

function oneOf(value, allowed, fallback) {
  return allowed.indexOf(value) >= 0 ? value : fallback;
}

// Defaults (match src/c/main.c): real size, the temperature in place of the
// seconds, and the octagon panel in its darkest shade - off on the
// Pebble 2 / 2 Duo, whose panel gray is a dot pattern.
function defaultSecondsMode() {
  return SECONDS_TEMPERATURE;
}

function defaultPanelMode() {
  return narrowScreen() ? PANEL_OFF : PANEL_GRAY;
}

// Pebble 2 / 2 Duo: 144 pixels wide, where the face is always drawn 1:1.
function narrowScreen() {
  try {
    var platform = Pebble.getActiveWatchInfo && Pebble.getActiveWatchInfo().platform;
    return platform === 'diorite' || platform === 'flint';
  } catch (e) {
    return false;
  }
}

function pageHtml(settings) {
  var mode = oneOf(settings.ScaleMode, [FILL, ORIGINAL, REAL, CUSTOM], REAL);
  var pct = typeof settings.ScalePercent === 'number' ? settings.ScalePercent : REAL_PERCENT;
  var secs = oneOf(settings.SecondsMode, [SECONDS_OFF, SECONDS_ON, SECONDS_TEMPERATURE], defaultSecondsMode());
  var tz = oneOf(settings.TzMode, [TZ_DST, TZ_NAME, TZ_OFF], TZ_DST);
  var panel = oneOf(settings.PanelMode, [PANEL_GRAY, PANEL_INVERTED, PANEL_OFF], defaultPanelMode());
  var shade = oneOf(settings.PanelShade, [SHADE_SOLID, SHADE_DARKER, SHADE_DARKEST], SHADE_DARKEST);
  var flick = oneOf(settings.FlickMode, [FLICK_LOGO, FLICK_SWAP], FLICK_LOGO);
  var day = oneOf(settings.DayMode, [DAY_WEEKDAY, DAY_MUSIC], DAY_WEEKDAY);
  var boot = oneOf(settings.BootText, [BOOT_OFF, BOOT_P_EBBLE, BOOT_G_PEBBLE, BOOT_CUSTOM], BOOT_P_EBBLE);
  var bootCustom = cleanBootText(settings.BootCustom);
  var badge1 = cleanBadge(settings.BadgeLine1, DEFAULT_BADGE[0]);
  var badge2 = cleanBadge(settings.BadgeLine2, DEFAULT_BADGE[1]);
  var ind = typeof settings.Indicators === 'number' ? settings.Indicators : DEFAULT_INDICATORS;
  var alarm = !(ind & ALARM_SHOWN) ? ALARM_OFF : (ind & ALARM_ALWAYS) ? ALARM_ON : ALARM_AUTO;
  function option(group, current, value, title, detail) {
    return '<label class="opt"><input type="radio" name="' + group + '" value="' + value + '"' +
      (current === value ? ' checked' : '') + '><span><b>' + title + '</b><small>' + detail +
      '</small></span></label>';
  }
  // An inverted item's bit means "hidden", so it is shown by default.
  function check(item) {
    var on = item.inverted ? !(ind & item.bit) : !!(ind & item.bit);
    return '<label class="opt"><input type="checkbox" class="ind' + (item.inverted ? ' inv' : '') +
      '" value="' + item.bit + '"' + (on ? ' checked' : '') + '><span><b>' + item.label + '</b><small>' +
      item.detail + '</small></span></label>';
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>GBD-200 Settings</title><style>' +
    'body{margin:0;padding:16px;background:#111;color:#eee;font:16px/1.4 -apple-system,Roboto,sans-serif}' +
    'h1{font-size:22px;margin:4px 0 16px}h2{font-size:18px;margin:24px 0 12px}' +
    '.opt{display:flex;gap:12px;align-items:flex-start;padding:14px;margin-bottom:10px;' +
    'background:#222;border-radius:10px}' +
    '*{box-sizing:border-box}' +
    '.opt input[type=radio],.opt input[type=checkbox]{margin-top:4px;transform:scale(1.3)}' +
    '.opt input[type=range]{display:block;width:100%;margin:10px 0 0}' +
    '.opt small{display:block;color:#aaa;font-size:14px;margin-top:2px}' +
    '.txt{display:block;width:100%;margin-top:10px;padding:10px;font:16px monospace;text-transform:uppercase;' +
    'background:#111;color:#eee;border:1px solid #444;border-radius:8px}' +
    'button{width:100%;padding:14px;font-size:17px;border:0;border-radius:10px;' +
    'background:#ff6a00;color:#fff;margin-top:8px}' +
    '</style></head><body><h1>Display size</h1>' +
    (narrowScreen()
      ? '<div class="opt"><span><b>Original scale</b><small>On Pebble 2 and 2 Duo the face is always one ' +
        'watch LCD dot per pixel, which is about the real watch\'s size.</small></span></div>' +
        '<input type="hidden" name="mode" value="' + mode + '">' +
        '<input type="hidden" id="pct" value="' + pct + '">'
      : option('mode', mode, FILL, 'Fill width', 'Scaled up 4/3 to fill the screen width, same proportions as the real watch.') +
        option('mode', mode, ORIGINAL, 'Original scale', 'One watch LCD dot per screen pixel, centered on the screen.') +
        option('mode', mode, REAL, 'Real size', 'The same physical size as the real watch (' + REAL_PERCENT +
        '%, matched side by side against a real GBD-200).') +
        option('mode', mode, CUSTOM, 'Custom size', 'Pick your own scale below.') +
        '<div class="opt"><span style="flex:1;min-width:0"><b>Custom size: <span id="pctv">' + pct + '</span>%</b>' +
        '<input id="pct" type="range" min="' + MIN_PERCENT + '" max="' + MAX_PERCENT + '" value="' + pct + '"' +
        ' oninput="document.getElementById(\'pctv\').textContent=this.value;' +
        'document.querySelector(\'input[name=mode][value=\\\'' + CUSTOM + '\\\']\').checked=true">' +
        '<small>100% is original scale, 136% fills the width.</small></span></div>') +
    '<h2>Display panel</h2>' +
    option('panel', panel, PANEL_GRAY, 'Octagon', 'The real watch\'s LCD panel shape in dark gray, on black.') +
    option('panel', panel, PANEL_INVERTED, 'Inverted', 'A black octagon with dark gray around it.') +
    option('panel', panel, PANEL_OFF, 'Off', 'All black.') +
    '<h2>Panel shade</h2>' +
    option('shade', shade, SHADE_SOLID, 'Dark gray', 'Solid #555555, the darkest gray the screen has.') +
    option('shade', shade, SHADE_DARKER, 'Darker', 'Every other pixel gray, close to the real LCD.') +
    option('shade', shade, SHADE_DARKEST, 'Darkest', 'One pixel in four gray.') +
    '<h2>Wrist flick</h2>' +
    option('flick', flick, FLICK_LOGO, 'Logo screen', 'Shows the watch\'s logo screen, lettered as chosen below.') +
    option('flick', flick, FLICK_SWAP, 'Swap seconds and temperature',
      'For 5 seconds, the seconds show the temperature, or the temperature shows the seconds. ' +
      'With seconds off, shows the seconds. Flick again to switch back early.') +
    '<h2>Logo screen</h2>' +
    option('boot', boot, BOOT_P_EBBLE, 'P-EBBLE logo', 'Flick your wrist to show the watch\'s logo screen for 6 seconds.') +
    option('boot', boot, BOOT_G_PEBBLE, 'G-PEBBLE logo', 'The same, lettered G-PEBBLE.') +
    option('boot', boot, BOOT_CUSTOM, 'Custom logo', 'Your own lettering, up to 8 letters, numbers, spaces or dashes:') +
    '<input id="bootCustom" class="txt" maxlength="8" autocapitalize="characters" value="' + bootCustom + '"' +
    ' oninput="document.querySelector(\'input[name=boot][value=\\\'' + BOOT_CUSTOM + '\\\']\').checked=true">' +
    option('boot', boot, BOOT_OFF, 'Off', 'No logo screen: flicks do nothing while Logo screen is picked above.') +
    '<div class="opt"><span style="flex:1;min-width:0"><b>Badge text</b>' +
    '<small>The two lines in the badge under the logo, up to 6 letters or numbers each.</small>' +
    '<input id="badge1" class="txt" maxlength="6" autocapitalize="characters" value="' + badge1 + '">' +
    '<input id="badge2" class="txt" maxlength="6" autocapitalize="characters" value="' + badge2 + '">' +
    '</span></div>' +
    '<h2>Seconds</h2>' +
    option('secs', secs, SECONDS_OFF, 'Off', 'Saves battery: the watch only wakes once a minute.') +
    option('secs', secs, SECONDS_ON, 'Seconds', 'Like the real watch.') +
    option('secs', secs, SECONDS_TEMPERATURE, 'Temperature',
      'Current temperature from the Pebble app\'s weather plugin, in your units. Needs plugins turned on ' +
      'in the Pebble app and the Location permission. Shows -- until a reading arrives.') +
    '<h2>Weekday</h2>' +
    option('day', day, DAY_WEEKDAY, 'Day of the week', 'Like the real watch.') +
    option('day', day, DAY_MUSIC, 'Now playing (experimental)',
      'While music plays on your phone, the title and artist replace the weekday, scrolling when ' +
      'they don\'t fit. Uses the Pebble app\'s music plugin (Android), so plugins must be on. ' +
      'Scrolling redraws the screen often, which uses more battery.') +
    '<h2>Time zone</h2>' +
    option('tz', tz, TZ_DST, 'DST indicator', 'Like the real watch: DST while daylight saving time is on.') +
    option('tz', tz, TZ_NAME, 'Time zone', 'The zone\'s abbreviation, such as EST or CEST, in the same spot.') +
    option('tz', tz, TZ_OFF, 'Off', 'Nothing there.') +
    '<h2>Alarm icon</h2>' +
    option('alarm', alarm, ALARM_AUTO, 'When an alarm is set', 'The speaker icon shows while you have a Pebble alarm on.') +
    option('alarm', alarm, ALARM_ON, 'Always', 'Shown even with no alarm set.') +
    option('alarm', alarm, ALARM_OFF, 'Off', 'Never shown.') +
    '<h2>Indicators</h2>' + INDICATORS.map(check).join('') +
    '<button id="save">Save</button><script>' +
    'function pick(n){var e=document.querySelector("input[name="+n+"]:checked")||document.querySelector("input[name="+n+"]");return Number(e.value);}' +
    'document.getElementById("save").onclick=function(){' +
    'var ind=0;[].forEach.call(document.querySelectorAll(".ind"),function(c){' +
    'if(c.checked!==c.classList.contains("inv"))ind|=Number(c.value);});' +
    'var al=document.querySelector("input[name=alarm]:checked").value;' +
    'if(al!=="' + ALARM_OFF + '")ind|=' + ALARM_SHOWN + ';if(al==="' + ALARM_ON + '")ind|=' + ALARM_ALWAYS + ';' +
    'location.href="pebblejs://close#"+encodeURIComponent(JSON.stringify({ScaleMode:pick("mode"),' +
    'ScalePercent:Number(document.getElementById("pct").value),Indicators:ind,' +
    'SecondsMode:pick("secs"),DayMode:pick("day"),FlickMode:pick("flick"),TzMode:pick("tz"),PanelMode:pick("panel"),PanelShade:pick("shade"),' +
    'BootText:pick("boot"),BootCustom:document.getElementById("bootCustom").value,' +
    'BadgeLine1:document.getElementById("badge1").value,' +
    'BadgeLine2:document.getElementById("badge2").value}));};' +
    '</script></body></html>';
}

function send(msg, what) {
  Pebble.sendAppMessage(msg, function () {}, function () {
    console.log('GBD-200: could not send ' + what + ' to the watch.');
  });
}

// ---- Temperature from the weather plugin ----------------------------------

var weatherSubscription = null;

// The plugin's shortText is already in the user's units ("72°F", "-3°C");
// numericValue is always Celsius, so the number is read from the text.
function temperatureOf(envelope) {
  var place = envelope && envelope.instances && envelope.instances[0];
  var reading = place && place.properties && place.properties.temperature;
  var text = reading && reading.shortText && reading.shortText.text;
  if (!text) return null;
  var m = String(text).replace('−', '-').match(/-?\d+/);
  return m ? parseInt(m[0], 10) : null;
}

function updateWeatherSubscription(settings) {
  // A flick swap can show the temperature even when the seconds show seconds.
  var wanted = settings.SecondsMode === SECONDS_TEMPERATURE || settings.FlickMode === FLICK_SWAP;
  if (!wanted && weatherSubscription) {
    weatherSubscription.unsubscribe();
    weatherSubscription = null;
  }
  if (!wanted || weatherSubscription) return;
  if (typeof Pebble.subscribeToSource !== 'function') {
    console.log('GBD-200: this Pebble app has no plugin support, so no temperature.');
    return;
  }
  weatherSubscription = Pebble.subscribeToSource({
    category: 'weather',
    item: 'location',
    properties: ['temperature'],
    onData: function (envelope) {
      var t = temperatureOf(envelope);
      if (t === null) return;
      var msg = {};
      msg[keys.Temperature] = t;
      send(msg, 'the temperature');
    },
    // Errors (e.g. PERMISSION_DENIED while the request is pending) don't end
    // the subscription; the watch keeps its last reading until it goes stale.
    onError: function (err) {
      console.log('GBD-200: weather plugin: ' + (err && (err.code || err.message)));
    }
  });
}

// ---- Now playing from the music plugin -------------------------------------

var musicSubscription = null;
var lastMusic = null;
var loggedMusicShape = false;

// The music plugin's property names aren't published yet, so this takes the
// likeliest ones and logs the first reading to show what it really sends.
function propText(props, names) {
  for (var i = 0; i < names.length; i++) {
    var p = props[names[i]];
    if (p === undefined || p === null) continue;
    if (typeof p === 'string') return p;
    var t = (p.shortText && p.shortText.text) || (p.longText && p.longText.text);
    if (t) return String(t);
  }
  return '';
}

function isPaused(props) {
  var names = ['playing', 'isPlaying', 'is_playing', 'state', 'playbackState', 'playback_state', 'status'];
  for (var i = 0; i < names.length; i++) {
    var p = props[names[i]];
    if (p === undefined || p === null) continue;
    if (typeof p === 'boolean') return !p;
    if (typeof p.boolean === 'boolean') return !p.boolean;
    if (p.boolean && typeof p.boolean.value === 'boolean') return !p.boolean.value;
    var t = propText(props, [names[i]]);
    if (t) return /pause|stop|idle|none/i.test(t);
  }
  return false;
}

// Upper case, accents dropped, and only the characters the watch has.
function cleanMusic(text) {
  if (text.normalize) text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return text.toUpperCase()
    .replace(/[\u2018\u2019`]/g, "'").replace(/[\u2013\u2014]/g, '-')
    .replace(/[^A-Z0-9 \-.,'!?:&()\/]/g, ' ')
    .replace(/ +/g, ' ').replace(/^ | $/g, '')
    .slice(0, MUSIC_MAX);
}

function musicOf(envelope) {
  var track = envelope && envelope.instances && envelope.instances[0];
  var props = track && track.properties;
  if (!props || isPaused(props)) return '';
  var title = propText(props, ['title', 'track', 'name', 'song', 'trackName']);
  var artist = propText(props, ['artist', 'artists', 'albumArtist', 'artistName', 'author']);
  return cleanMusic(title && artist ? title + ' - ' + artist : title || artist);
}

function sendMusic(text) {
  if (text === lastMusic) return;
  lastMusic = text;
  var msg = {};
  msg[keys.Music] = text;
  send(msg, 'the playing track');
}

function updateMusicSubscription(settings) {
  var wanted = settings.DayMode === DAY_MUSIC;
  if (!wanted && musicSubscription) {
    musicSubscription.unsubscribe();
    musicSubscription = null;
    sendMusic('');
  }
  if (!wanted || musicSubscription) return;
  if (typeof Pebble.subscribeToSource !== 'function') {
    console.log('GBD-200: this Pebble app has no plugin support, so no music.');
    return;
  }
  musicSubscription = Pebble.subscribeToSource({
    category: 'music',
    item: 'track',
    onData: function (envelope) {
      if (!loggedMusicShape) {
        loggedMusicShape = true;
        console.log('GBD-200: music plugin sent ' + JSON.stringify(envelope));
      }
      sendMusic(musicOf(envelope));
    },
    onError: function (err) {
      console.log('GBD-200: music plugin: ' + (err && (err.code || err.message)));
    }
  });
}

// The watch's copy of the settings, as one AppMessage. Cleans the text
// fields in `settings` too, so they're saved cleaned.
function settingsMessage(settings) {
  var msg = {};
  msg[keys.ScaleMode] = oneOf(settings.ScaleMode, [FILL, ORIGINAL, REAL, CUSTOM], REAL);
  if (typeof settings.ScalePercent === 'number') msg[keys.ScalePercent] = settings.ScalePercent;
  if (typeof settings.Indicators === 'number') msg[keys.Indicators] = settings.Indicators;
  msg[keys.SecondsMode] = oneOf(settings.SecondsMode, [SECONDS_OFF, SECONDS_ON, SECONDS_TEMPERATURE], defaultSecondsMode());
  msg[keys.TzMode] = oneOf(settings.TzMode, [TZ_DST, TZ_NAME, TZ_OFF], TZ_DST);
  msg[keys.FlickMode] = oneOf(settings.FlickMode, [FLICK_LOGO, FLICK_SWAP], FLICK_LOGO);
  msg[keys.DayMode] = oneOf(settings.DayMode, [DAY_WEEKDAY, DAY_MUSIC], DAY_WEEKDAY);
  msg[keys.PanelMode] = oneOf(settings.PanelMode, [PANEL_GRAY, PANEL_INVERTED, PANEL_OFF], defaultPanelMode());
  msg[keys.PanelShade] = oneOf(settings.PanelShade, [SHADE_SOLID, SHADE_DARKER, SHADE_DARKEST], SHADE_DARKEST);
  msg[keys.BootText] = oneOf(settings.BootText, [BOOT_OFF, BOOT_P_EBBLE, BOOT_G_PEBBLE, BOOT_CUSTOM], BOOT_P_EBBLE);
  msg[keys.BootCustom] = settings.BootCustom = cleanBootText(settings.BootCustom);
  msg[keys.BadgeLine1] = settings.BadgeLine1 = cleanBadge(settings.BadgeLine1, DEFAULT_BADGE[0]);
  msg[keys.BadgeLine2] = settings.BadgeLine2 = cleanBadge(settings.BadgeLine2, DEFAULT_BADGE[1]);
  return msg;
}

Pebble.addEventListener('ready', function () {
  var settings = loadSettings();
  // Resend the saved settings, so the watch catches up on any it missed
  // (e.g. ones the watch was too old to accept), in one message with the
  // track cleared - the watch forgets it when the face restarts.
  lastMusic = '';
  if (localStorage.getItem(STORAGE_KEY)) {
    var msg = settingsMessage(settings);
    msg[keys.Music] = '';
    send(msg, 'settings');
  }
  updateWeatherSubscription(settings);
  updateMusicSubscription(settings);
});

Pebble.addEventListener('showConfiguration', function () {
  Pebble.openURL('data:text/html;charset=utf-8,' + encodeURIComponent(pageHtml(loadSettings())));
});

Pebble.addEventListener('webviewclosed', function (e) {
  if (!e || !e.response) return;  // closed without saving
  var settings;
  try {
    settings = JSON.parse(decodeURIComponent(e.response));
  } catch (err) {
    console.log('GBD-200: settings page sent something unreadable.');
    return;
  }
  var msg = settingsMessage(settings);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  send(msg, 'settings');
  updateWeatherSubscription(settings);
  updateMusicSubscription(settings);
});
