(() => {
  'use strict';
  const story = document.querySelector('#story');
  const stage = story.querySelector('.stage');
  const canvas = story.querySelector('#lens');
  const photo = story.querySelector('.scene img');
  const range = story.querySelector('#aperture');
  const stop = story.querySelector('#fstop');
  const travel = story.querySelector('#travel');
  const travelLabel = story.querySelector('#travel-label');
  const intro = story.querySelector('.intro');
  const finale = story.querySelector('.frame-title');
  const credits = document.querySelector('#credits-dialog');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const renderer = window.createApertureRenderer(canvas);

  const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
  function smooth(lo, hi, value) {
    const t = clamp((value - lo) / (hi - lo));
    return t*t*(3 - 2*t);
  }

  let origin = 0;
  let distance = 1;
  let focalOffsetX = 0;
  let focalOffsetY = 0;
  let drawPending = false;
  let run = 0;
  const progress = () => clamp((window.scrollY - origin) / distance);

  function paint() {
    drawPending = false;
    const p = progress();
    const open = smooth(0,.8,p);
    const introOpacity = 1 - smooth(.04,.26,p);
    const finalOpacity = smooth(.84,.98,p);
    const value = Math.round(p*100);
    const f = 16 * 29 / (29 + 301 * open);
    const fText = Number(f.toFixed(1)).toString();

    if (renderer) renderer.draw(p,reduce.matches);
    stage.style.setProperty('--intro',introOpacity.toFixed(3));
    stage.style.setProperty('--end',finalOpacity.toFixed(3));
    stage.style.setProperty('--rise',reduce.matches ? '0px' : (smooth(0,.3,p)*31).toFixed(1)+'px');
    stage.style.setProperty('--photo-scale',reduce.matches ? 1 : (1.04 + .04 * smooth(.25,.9,p)).toFixed(4));
    // The small iris frames Galata Tower before the full still settles into place.
    const frameLandmark = reduce.matches ? 0 : 1 - smooth(.5,.9,p);
    stage.style.setProperty('--photo-x',(focalOffsetX * frameLandmark).toFixed(1)+'px');
    stage.style.setProperty('--photo-y',(focalOffsetY * frameLandmark).toFixed(1)+'px');
    stage.style.setProperty('--position',value+'%');
    range.value = value;
    range.setAttribute('aria-valuetext',value+' percent of lens travel, illustrative f/'+fText);
    stop.value = 'ƒ/'+fText;
    const replay = p >= .985;
    travelLabel.textContent = replay ? 'Replay' : 'Open the iris';
    travel.querySelector('.arrow').textContent = replay ? '↺' : '↓';
    intro.setAttribute('aria-hidden',introOpacity === 0 ? 'true' : 'false');
    finale.setAttribute('aria-hidden',finalOpacity === 0 ? 'true' : 'false');
  }

  function redraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(paint);
  }

  function measure() {
    const box = stage.getBoundingClientRect();
    origin = story.getBoundingClientRect().top + window.scrollY;
    distance = Math.max(1,story.offsetHeight - stage.offsetHeight);
    const portrait = box.width <= 700 && box.height > box.width;
    const aspect = photo.naturalWidth ? photo.naturalWidth / photo.naturalHeight : 16/9;
    const renderedHeight = Math.max(box.height, box.width / aspect);
    const focusX = clamp(Number(photo.dataset.focusX ?? .5));
    const focusY = clamp(Number(photo.dataset.focusY ?? .5));
    focalOffsetX = (portrait ? 0 : box.width * .19) + renderedHeight * aspect * (.5 - focusX);
    focalOffsetY = box.height * (portrait ? .068 : -.013) + renderedHeight * (.5 - focusY);
    if (renderer) renderer.resize(box.width,box.height);
    redraw();
  }

  function cancelTravel() {
    cancelAnimationFrame(run);
    run = 0;
  }

  function setProgress(fraction) {
    window.scrollTo(0, origin + clamp(fraction) * distance);
    redraw();
  }

  function go(target) {
    cancelTravel();
    const current = progress();
    if (reduce.matches) {
      setProgress(target);
      return;
    }
    const start = performance.now();
    const duration = 360 + 1650 * Math.abs(target - current);
    function advance(now) {
      const step = clamp((now-start)/duration);
      setProgress(current + (target-current) * smooth(0,1,step));
      run = step < 1 ? requestAnimationFrame(advance) : 0;
    }
    run = requestAnimationFrame(advance);
  }

  travel.addEventListener('click',() => go(progress() >= .985 ? 0 : 1));
  range.addEventListener('input',() => {
    cancelTravel();
    setProgress(Number(range.value)/100);
  });
  window.addEventListener('scroll',redraw,{passive:true});
  window.addEventListener('wheel',cancelTravel,{passive:true});
  window.addEventListener('touchstart',cancelTravel,{passive:true});
  window.addEventListener('keydown',cancelTravel);
  window.addEventListener('resize',measure);
  photo.addEventListener('load',measure);
  reduce.addEventListener('change',() => { cancelTravel(); redraw(); });

  document.querySelector('#credits-button').addEventListener('click',() => credits.showModal());
  credits.addEventListener('click',event => {
    if (event.target !== credits) return;
    const {left,top,right,bottom} = credits.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) credits.close();
  });
  measure();
})();
