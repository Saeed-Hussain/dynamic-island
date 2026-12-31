// Finds the time in "call Ali tomorrow at 5pm". Also loaded by the tests.
(function (root) {
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const DAY = '(sun|mon|tue|wed|thu|fri|sat|sunday|monday|tuesday|wednesday|thursday|friday|saturday)';
  const LONG_DAY = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday)';
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const PARTS = { morning: 9, noon: 12, midday: 12, afternoon: 15, evening: 18, tonight: 20, night: 21, midnight: 24 };
  const word = (s) => new RegExp('(?<=\\s)(?:' + s + ')(?=[\\s,.!?])', 'i');
  const RE = {
    prefix: /^\s*(?:please\s+)?remind me(?:\s+(?:to|about|that))?(?=\s)/i,
    soon: word('in (an?|half an|\\d+(?:\\.\\d+)?) ?(minutes?|mins?|m|hours?|hrs?|h|days?|weeks?)'),
    clock12: word('(?:(?:at|by) |@ ?)?(\\d{1,2})(?:[:.](\\d{2}))? ?([ap])\\.?m\\.?'),
    clock24: word('(?:(?:at|by) |@ ?)?(\\d{1,2}):(\\d{2})'),
    hour: /(?<=\s)(?:at |@ ?)(\d{1,2})(?![:.]?\d|\s?%)(?=[\s,.!?])/i,
    part: word('(?:in the |this |at )(morning|noon|midday|afternoon|evening|night|midnight)|tonight|(?<=\\s(?:every|tomorrow|today|' + LONG_DAY.slice(1, -1) + ') )(?:morning|afternoon|evening|night)'),
    daily: word('every ?day|daily|each day'),
    every: word('every'), // "every morning", once "morning" is taken out
    everyDay: word('every ' + DAY),
    overmorrow: word('(?:the )?day after tomorrow'),
    tomorrow: word('tomorrow|tmrw'),
    today: word('today'),
    weekday: word('(?:on|next|this) ' + DAY),
    bareDay: word(LONG_DAY),
    date: word('(?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?' + MONTH),
    dateUS: word('(?:on )?' + MONTH + ' (\\d{1,2})(?:st|nd|rd|th)?'),
  };

  // Returns { text, due, every }: due is 0 without a time, every is 0, 1 or 7 days.
  function parse(input, now = new Date()) {
    const none = { text: input.trim(), due: 0, every: 0 };
    let text = ' ' + input.trim().replace(/\s+/g, ' ') + ' ', every = 0;
    const take = (re, valid = () => true) => {
      const m = text.match(re);
      if (!m || !valid(m)) return null;
      text = text.slice(0, m.index) + ' ' + text.slice(m.index + m[0].length);
      text = text.replace(/\s+/g, ' ');
      return m;
    };
    const done = (date) => {
      const rest = text.trim().replace(/^[\s,.-]+|[\s,-]+$/g, '').replace(/(?:\s|^)(?:on|at|by)$/i, '').trim();
      return { text: rest, due: date.getTime(), every };
    };
    take(RE.prefix);

    let days = null, soon = take(RE.soon);
    if (soon) {
      const n = /^an?$/i.test(soon[1]) ? 1 : /^half/i.test(soon[1]) ? 0.5 : Number(soon[1]), unit = soon[2][0].toLowerCase();
      if (unit === 'm' || unit === 'h') return done(new Date(now.getTime() + n * (unit === 'm' ? 60000 : 3600000)));
      days = Math.round(n * (unit === 'w' ? 7 : 1));
    }

    // time of day
    let hour = null, minute = 0, sure = false;
    const part = take(RE.part), partName = part && (part[1] || part[0]).trim().toLowerCase();
    let m = take(RE.clock12, (x) => x[1] >= 1 && x[1] <= 12 && (x[2] || 0) < 60);
    if (m) { hour = (m[1] % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0); minute = Number(m[2] || 0); sure = true; }
    else if ((m = take(RE.clock24, (x) => x[1] < 24 && x[2] < 60) || take(RE.hour, (x) => x[1] < 24))) {
      hour = Number(m[1]);
      minute = Number(m[2] || 0);
      sure = hour > 12 || m[1][0] === '0';
      if (!sure && partName) { hour = (hour % 12) + (partName === 'morning' ? 0 : 12); sure = true; }
    } else if (partName) { hour = PARTS[partName]; sure = true; }
    const timed = hour !== null;

    // day
    let date = null, m2, today = partName === 'tonight';
    const weekday = (name) => {
      const diff = (DAYS.findIndex((d) => d.startsWith(name.toLowerCase().slice(0, 3))) - now.getDay() + 7) % 7;
      return diff;
    };
    let week = false;
    if ((m2 = take(RE.everyDay))) { every = 7; days = weekday(m2[1]); week = true; }
    else if (take(RE.daily) || (part && take(RE.every))) every = 1;
    else if (take(RE.overmorrow)) days = 2;
    else if (take(RE.tomorrow)) days = 1;
    else if ((m2 = take(RE.weekday))) { days = weekday(m2[1]); week = true; }
    else if ((m2 = take(RE.date, (x) => x[1] >= 1 && x[1] <= 31))) date = [m2[2], m2[1]];
    else if ((m2 = take(RE.dateUS, (x) => x[2] >= 1 && x[2] <= 31))) date = [m2[1], m2[2]];
    else if (timed && take(RE.today)) today = true;
    else if (timed && (m2 = take(RE.bareDay))) { days = weekday(m2[1]); week = true; }
    if (!timed && days === null && !date && !every) return none;

    if (!timed) {
      if (soon) { hour = now.getHours(); minute = now.getMinutes(); } else hour = 9;
      sure = true;
    }
    const at = (d, h) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, minute);
    if (date) {
      const month = MONTHS.indexOf(date[0].toLowerCase().slice(0, 3));
      if (!sure && hour < 7) hour += 12;
      let d = new Date(now.getFullYear(), month, Number(date[1]), hour, minute);
      if (d.getMonth() !== month && hour < 24) return none; // 31 February
      if (d <= now) d = new Date(now.getFullYear() + 1, month, Number(date[1]), hour, minute);
      return done(d);
    }
    if (days !== null || every) {
      if (!sure && hour < 7) hour += 12; // "tomorrow at 5" is in the afternoon
      let d = at(days || 0, hour);
      if (d <= now) d = at((days || 0) + (week ? 7 : 1), hour);
      return done(d);
    }
    if (sure) {
      const d = at(0, hour);
      if (d > now) return done(d);
      return done(partName === 'tonight' && !m ? new Date(now.getTime() + 3600000) : at(1, hour));
    }
    // "at 5" is the next 5 o'clock at which people are awake
    const options = [0, 1].flatMap((d) => [hour % 12, (hour % 12) + 12].map((h) => ({ h, d: at(d, h) }))).filter((o) => o.d > now);
    const best = (today && options.find((o) => o.d.getDate() === now.getDate())) || options.find((o) => o.h >= 7 && o.h <= 22) || options[0];
    return done(best.d);
  }

  // The next time for a repeating reminder.
  function next(due, every, now = Date.now()) {
    const d = new Date(due);
    do d.setDate(d.getDate() + every); while (d.getTime() <= now);
    return d.getTime();
  }

  function label(due, h24, now = new Date()) {
    const d = new Date(due), time = d.toLocaleTimeString([], { hour: h24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !h24 });
    const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
    if (days === 0) return time;
    if (days === 1) return 'Tomorrow ' + time;
    if (days === -1) return 'Yesterday ' + time;
    return d.toLocaleDateString([], days > 1 && days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }) + ' ' + time;
  }

  root.reminders = { parse, next, label };
})(typeof module === 'undefined' ? window : module.exports);
