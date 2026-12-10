/* Aperture Story controller.
   A classic script so it also runs from file:// and without WebGL. It owns the
   scroll timeline, the aperture experiment and the tour. lens.js (an ES module)
   subscribes to this state and draws the 3D lens when the browser allows it. */
(() => {
  'use strict';

  const root = document.documentElement;
  root.classList.add('js');

  const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const wideQuery = window.matchMedia('(min-width: 761px)');
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };

  /* Optics. Full stops are powers of √2, so N² doubles at every step and the
     light through the hole halves. The frame is shown as generated at ƒ/5.6. */
  const FOCAL_MM = 50;
  const REF_INDEX = 4;
  const LABELS = ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16'];
  const linkedStop = LABELS.indexOf(new URLSearchParams(window.location.search).get('f'));
  const initialStop = linkedStop < 0 ? REF_INDEX : linkedStop;
  const FRACTIONS = { 0.5: '½', 0.25: '¼', 0.125: '⅛' };

  function makeStop(k) {
    const N = Math.pow(2, (k + 1) / 2);
    const D = FOCAL_MM / N;
    const rel = Math.pow(2, REF_INDEX - k); // (N_ref / N)², exact for full stops
    return {
      k, N, D, rel,
      label: LABELS[k],
      area: Math.PI * D * D / 4,
      // Display values are roughly linear light raised to 1/2.2, so scaling
      // sRGB values by rel^(1/2.2) approximates scaling the light by rel.
      scale: Math.pow(rel, 1 / 2.2)
    };
  }

  const lightText = s => '×' + (s.rel >= 1 ? s.rel : FRACTIONS[s.rel]);
  const stopsText = s => {
    const d = REF_INDEX - s.k;
    if (d === 0) return 'reference';
    return (d > 0 ? '+' : '−') + Math.abs(d) + (Math.abs(d) === 1 ? ' stop' : ' stops');
  };
  const verdictText = s => {
    const d = REF_INDEX - s.k;
    if (d === 0) return 'reference exposure';
    return Math.abs(d) + (Math.abs(d) === 1 ? ' stop ' : ' stops ') + (d > 0 ? 'brighter' : 'darker');
  };
  const areaText = s => (s.area >= 100 ? Math.round(s.area) : s.area.toFixed(1)) + ' mm²';

  /* Timeline. Each chapter maps its scroll span onto a slice of progress p. */
  const BOUNDS = [0, 0.16, 0.34, 0.66, 0.86, 1];
  // Reduced motion: the camera cuts to one still pose per chapter.
  const REP = [0.06, 0.30, 0.50, 0.84, 0.95];

  const chapters = Array.from(document.querySelectorAll('.chapter'));
  const stage = document.querySelector('.stage');
  const ranges = Array.from(document.querySelectorAll('.stop-range'));
  const steps = Array.from(document.querySelectorAll('.step'));
  const outs = Array.from(document.querySelectorAll('[data-out]'));
  const pupilNow = document.querySelector('.pupil-now');
  const pupilWas = document.querySelector('.pupil-was');
  const thumb = document.querySelector('.sensor-thumb');
  const discovery = document.querySelector('[data-discovery]');
  const tourButton = document.getElementById('tour');
  const tourLabel = document.getElementById('tour-label');
  const tourIcon = tourButton.querySelector('.tour-icon');
  const navLinks = Array.from(document.querySelectorAll('.dock .chapters a'));
  const progressBar = document.querySelector('.dock .progress i');
  const details = document.querySelector('.photo-details');
  const credits = document.getElementById('credits-dialog');

  const listeners = new Set();
  const state = {
    p: 0,
    poseP: REP[0],
    chapter: 0,
    reduced: reduceQuery.matches,
    stop: makeStop(initialStop),
    has3d: false,
    touring: false
  };

  let tops = [0, 1, 2, 3, 4, 5];
  let pending = false;

  function measure() {
    const y = window.scrollY;
    tops = chapters.map(c => c.getBoundingClientRect().top + y);
    tops[0] = 0;
    tops.push(Math.max(tops[tops.length - 1] + 1, document.documentElement.scrollHeight - window.innerHeight));
    schedule();
  }

  function progressAt(y) {
    for (let i = 0; i < chapters.length; i++) {
      if (y < tops[i + 1]) {
        const f = clamp((y - tops[i]) / (tops[i + 1] - tops[i]));
        return BOUNDS[i] + f * (BOUNDS[i + 1] - BOUNDS[i]);
      }
    }
    return 1;
  }

  function scrollFor(p) {
    for (let i = 0; i < chapters.length; i++) {
      if (p <= BOUNDS[i + 1]) {
        const f = (p - BOUNDS[i]) / (BOUNDS[i + 1] - BOUNDS[i]);
        return tops[i] + f * (tops[i + 1] - tops[i]);
      }
    }
    return tops[tops.length - 1];
  }

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(update);
  }

  function update() {
    pending = false;
    const p = progressAt(window.scrollY);
    let chapter = 0;
    for (let i = 1; i < chapters.length; i++) if (p >= BOUNDS[i] - 1e-4) chapter = i;
    state.p = p;
    state.chapter = chapter;
    state.poseP = state.reduced ? REP[chapter] : p;

    // The 3D sensor hands over to the full-resolution photograph at the end.
    const fade = state.has3d ? smooth(0.86, 0.92, p) : smooth(0.80, 0.90, p);
    stage.style.setProperty('--city', (state.has3d ? fade : 0.16 + 0.84 * fade).toFixed(3));
    stage.style.setProperty('--canvas', (1 - fade).toFixed(3));
    root.classList.toggle('at-final', fade > 0.98);

    progressBar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    navLinks.forEach((a, i) => {
      if (i === chapter) a.setAttribute('aria-current', 'step');
      else a.removeAttribute('aria-current');
    });
    paintTour();
    listeners.forEach(fn => fn(state));
  }

  /* Aperture experiment */
  const visits = new Map([[initialStop, 0]]);
  let clock = 0;
  let lastPair = '';

  function setStop(k, source) {
    k = clamp(Math.round(k), 0, LABELS.length - 1);
    const prev = state.stop;
    if (k === prev.k && source !== 'init') return;
    if (source !== 'init') noteVisit(k);
    state.stop = makeStop(k);
    paintStop(source === 'init' ? state.stop : prev);
    schedule();
  }

  function noteVisit(k) {
    // Two full stops apart means N doubled or halved: the hole's width did too.
    const partners = [k - 2, k + 2].filter(j => visits.has(j));
    visits.set(k, ++clock);
    if (!partners.length) return;
    partners.sort((a, b) => visits.get(b) - visits.get(a));
    const from = makeStop(partners[0]);
    const to = makeStop(k);
    const pair = from.k + '>' + to.k;
    if (pair === lastPair) return;
    lastPair = pair;
    const narrower = to.k > from.k;
    discovery.innerHTML =
      '<b>ƒ/' + from.label + ' → ƒ/' + to.label + ':</b> the hole is ' + (narrower ? 'half' : 'twice') +
      ' as wide and lets in <b>' + (narrower ? 'a quarter of' : 'four times') + ' the light</b>. ' +
      'Light follows the hole’s area, and area grows with the diameter squared, so light scales as 1/N². ' +
      'That is why full stops step by √2 ≈ 1.4: each step halves the area.';
    root.classList.add('found');
  }

  function paintStop(prev) {
    const s = state.stop;
    const values = {
      f: 'ƒ/' + s.label,
      diameter: s.D.toFixed(1) + ' mm',
      area: areaText(s),
      light: lightText(s),
      stops: stopsText(s),
      verdict: verdictText(s)
    };
    outs.forEach(el => { el.textContent = values[el.dataset.out]; });
    ranges.forEach(r => {
      r.value = String(s.k);
      r.setAttribute('aria-valuetext', 'ƒ/' + s.label + ', hole ' + s.D.toFixed(1) + ' millimetres, light ' + lightText(s) + ', ' + stopsText(s));
    });
    steps.forEach(b => {
      const dir = Number(b.dataset.step);
      b.disabled = dir < 0 ? s.k === 0 : s.k === LABELS.length - 1;
    });
    // To scale: 3 SVG units per millimetre, so ƒ/1.4 (35.4 mm) is the r = 53 ring.
    pupilNow.setAttribute('r', (s.D * 1.5).toFixed(2));
    pupilWas.setAttribute('r', (prev.D * 1.5).toFixed(2));
    const exposure = s.scale.toFixed(4);
    stage.style.setProperty('--exposure', exposure);
    if (thumb) thumb.style.setProperty('--exposure', exposure);
  }

  ranges.forEach(r => r.addEventListener('input', () => {
    cancelTour();
    setStop(Number(r.value), 'user');
  }));
  steps.forEach(b => b.addEventListener('click', () => {
    cancelTour();
    setStop(state.stop.k + Number(b.dataset.step), 'user');
  }));

  /* The tour: one continuous nine-second take that also performs the experiment.
     It is user-started, interruptible, and a chapter jump under reduced motion. */
  const TOUR = [[0, 0], [700, 0.05], [1900, 0.31], [2700, 0.46], [4700, 0.5], [6000, 0.845], [6700, 0.935], [9000, 0.95]];
  const TOUR_STOPS = [[2500, 3], [3100, 2], [3800, 3], [4300, 4]];
  const TOUR_END = TOUR[TOUR.length - 1][0];
  let tourRaf = 0;
  let tourStart = 0;
  let tourStopIndex = 0;

  function tourProgress(t) {
    for (let i = 1; i < TOUR.length; i++) {
      if (t <= TOUR[i][0]) {
        const [t0, p0] = TOUR[i - 1];
        const [t1, p1] = TOUR[i];
        return p0 + (p1 - p0) * smooth(t0, t1, t);
      }
    }
    return TOUR[TOUR.length - 1][1];
  }

  function startTour() {
    cancelTour();
    if (state.reduced) {
      const next = state.chapter + 1 < chapters.length ? state.chapter + 1 : 0;
      window.scrollTo(0, tops[next]);
      return;
    }
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, 0);
    setStop(REF_INDEX, 'tour');
    state.touring = true;
    tourStopIndex = 0;
    tourStart = performance.now();
    tourRaf = requestAnimationFrame(tourTick);
    paintTour();
  }

  function tourTick(now) {
    const t = now - tourStart;
    while (tourStopIndex < TOUR_STOPS.length && t >= TOUR_STOPS[tourStopIndex][0]) {
      setStop(TOUR_STOPS[tourStopIndex][1], 'tour');
      tourStopIndex++;
    }
    window.scrollTo(0, scrollFor(tourProgress(t)));
    if (t < TOUR_END) tourRaf = requestAnimationFrame(tourTick);
    else cancelTour();
  }

  function cancelTour() {
    if (!state.touring) return;
    cancelAnimationFrame(tourRaf);
    tourRaf = 0;
    state.touring = false;
    root.style.scrollBehavior = '';
    paintTour();
  }

  function paintTour() {
    let label;
    let icon;
    if (state.touring) {
      label = 'Stop the tour';
      icon = '■';
    } else if (state.reduced) {
      const last = state.chapter === chapters.length - 1;
      label = last ? 'Back to the start' : 'Next chapter';
      icon = last ? '↑' : '↓';
    } else {
      label = state.p > 0.9 ? 'Replay the 9-second tour' : 'Play the 9-second tour';
      icon = '▶';
    }
    if (tourLabel.textContent !== label) tourLabel.textContent = label;
    if (tourIcon.textContent !== icon) tourIcon.textContent = icon;
  }

  tourButton.addEventListener('click', () => (state.touring ? cancelTour() : startTour()));
  window.addEventListener('wheel', cancelTour, { passive: true });
  window.addEventListener('touchstart', cancelTour, { passive: true });
  window.addEventListener('keydown', e => { if (e.target !== tourButton) cancelTour(); });

  /* Credits dialog */
  document.getElementById('credits-button').addEventListener('click', () => {
    if (typeof credits.showModal === 'function') credits.showModal();
  });
  credits.addEventListener('click', e => {
    if (e.target !== credits) return;
    const r = credits.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) credits.close();
  });

  // The final card stays compact over the photograph on phones.
  if (details) details.open = wideQuery.matches;

  reduceQuery.addEventListener('change', () => {
    state.reduced = reduceQuery.matches;
    cancelTour();
    schedule();
  });
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);

  /* Public API for lens.js */
  window.ApertureStory = {
    subscribe(fn) {
      listeners.add(fn);
      fn(state);
      return () => listeners.delete(fn);
    },
    getState: () => state,
    cancelTour,
    enable3d() {
      if (state.has3d) return;
      state.has3d = true;
      root.classList.add('has3d');
      schedule();
    },
    disable3d() {
      state.has3d = false;
      root.classList.remove('has3d');
      schedule();
    },
    REF_INDEX,
    FOCAL_MM
  };

  setStop(initialStop, 'init');
  measure();
})();
