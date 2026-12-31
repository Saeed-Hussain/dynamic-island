// Sums, web addresses and app matching for the search box. Also loaded by the tests.
(function (root) {
  // A small calculator: + - * / ^ ( ) and percentages, also "15% of 200" and "200 + 10%".
  function calc(input) {
    let s = input.toLowerCase().replace(/=\s*$/, '').replace(/\bof\b/g, '*').replace(/[×]/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    s = s.replace(/(?<=[\d)%]\s*)x(?=\s*[\d(.-])/g, '*').replace(/(?<=\d),(?=\d{3}(?!\d))/g, '');
    if (!/^[\d\s.+\-*/^()%]+$/.test(s) || !/\d/.test(s) || !/[+\-*/^%]/.test(s.trim().replace(/^-/, ''))) return null;
    const tokens = s.match(/\d+(?:\.\d*)?|\.\d+|[-+*/^()%]/g);
    if (tokens.join('') !== s.replace(/\s/g, '') || /\d\s+[\d.]/.test(s)) return null;
    let i = 0;
    const fail = () => { throw new Error('not a sum'); };
    const value = () => {
      const t = tokens[i++];
      if (t === '(') { const v = sum(); if (tokens[i++] !== ')') fail(); return v; }
      if (t === undefined || !/[\d.]/.test(t)) fail();
      return Number(t);
    };
    const power = () => { const v = value(); if (tokens[i] !== '^') return v; i++; return v ** signed(); };
    const signed = () => { if (tokens[i] === '-') { i++; return -signed(); } if (tokens[i] === '+') { i++; return signed(); } return power(); };
    let percent = false; // whether the last term was only a percentage
    const share = () => { let v = signed(); percent = false; while (tokens[i] === '%') { i++; v /= 100; percent = true; } return v; };
    const product = () => {
      let v = share(), only = percent;
      while (tokens[i] === '*' || tokens[i] === '/') { v = tokens[i++] === '*' ? v * share() : v / share(); only = false; }
      percent = only;
      return v;
    };
    const sum = () => {
      let v = product();
      while (tokens[i] === '+' || tokens[i] === '-') {
        const sign = tokens[i++] === '+' ? 1 : -1, right = product();
        v += sign * (percent ? v * right : right);
      }
      percent = false;
      return v;
    };
    try {
      const v = sum();
      return i === tokens.length && Number.isFinite(v) ? Number(v.toPrecision(12)) : null;
    } catch { return null; }
  }

  const FILES = /\.(exe|txt|pdf|docx?|xlsx?|pptx?|png|jpe?g|zip|js|json|html?|csv|mp[34])$/i;
  function address(input) {
    const s = input.trim();
    if (/\s/.test(s) || FILES.test(s)) return null;
    if (!/^(https?:\/\/)?(localhost|([a-z0-9-]+\.)+[a-z]{2,})(:\d+)?([/?#].*)?$/i.test(s)) return null;
    try { return new URL(/^https?:/i.test(s) ? s : (/^localhost/i.test(s) ? 'http://' : 'https://') + s).href; } catch { return null; }
  }

  function score(name, query) {
    const n = name.toLowerCase(), words = n.split(/[\s\-_.()]+/).filter(Boolean), asked = query.split(' ');
    if (n === query) return 100;
    if (n.startsWith(query)) return 80;
    if (words.some((w) => w.startsWith(query))) return 60;
    if (asked.every((a) => words.some((w) => w.startsWith(a)))) return 55;
    if (query.length > 1 && words.map((w) => w[0]).join('').startsWith(query)) return 50;
    // "vs code": initials of some words, then the start of another
    if (asked.length > 1 && asked.every((a) => words.some((w) => w.startsWith(a)) || words.map((w) => w[0]).join('').includes(a))) return 45;
    return query.length > 1 && n.includes(query) ? 30 : 0;
  }
  function rank(apps, input, max = 5) {
    const query = input.toLowerCase().trim().replace(/\s+/g, ' ');
    if (!query) return [];
    return apps.map((app) => ({ app, s: score(app.name, query) })).filter((r) => r.s)
      .sort((a, b) => b.s - a.s || a.app.name.length - b.app.name.length || a.app.name.localeCompare(b.app.name))
      .slice(0, max).map((r) => r.app);
  }

  root.search = { calc, address, rank };
})(typeof module === 'undefined' ? window : module.exports);
