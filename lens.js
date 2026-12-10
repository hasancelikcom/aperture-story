/* The barrel stays fixed while the seven sections of the iris move.
   All geometry is expressed in the same coordinate system as a 500-unit radius. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = value => Math.max(0, Math.min(1, value));

  function smooth(start, end, value) {
    const t = clamp((value - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  function ring(context, outer, inner, paint) {
    context.beginPath();
    context.arc(0, 0, outer, 0, TAU);
    context.arc(0, 0, inner, 0, TAU, true);
    context.fillStyle = paint;
    context.fill();
  }

  function circle(context, radius, color, lineWidth, start = 0, end = TAU) {
    context.beginPath();
    context.arc(0, 0, radius, start, end);
    context.strokeStyle = color;
    context.lineWidth = lineWidth;
    context.stroke();
  }

  function graduatedMetal(context, colors, rotation = 0) {
    const gradient = context.createConicGradient
      ? context.createConicGradient(rotation, 0, 0)
      : context.createLinearGradient(-500, -250, 500, 250);
    colors.forEach(([stop, color]) => gradient.addColorStop(stop, color));
    return gradient;
  }

  function around(context, words, radius, midpoint, size, spacing) {
    context.save();
    context.font = '500 ' + size + 'px Arial, sans-serif';
    context.fillStyle = '#c6c0b1';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    const advances = [...words].map(ch => context.measureText(ch).width + spacing);
    let angle = midpoint - advances.reduce((sum, value) => sum + value, 0) / (2 * radius);
    [...words].forEach((ch, index) => {
      const half = advances[index] / (2 * radius);
      context.save();
      context.rotate(angle + half);
      context.translate(0, -radius);
      context.fillText(ch, 0, 0);
      context.restore();
      angle += half * 2;
    });
    context.restore();
  }

  function screw(context, x, y, rotation) {
    context.save();
    context.translate(x, y);
    context.rotate(rotation);
    context.shadowBlur = 4;
    context.shadowColor = '#000';
    const g = context.createLinearGradient(-5, -4, 5, 5);
    g.addColorStop(0, '#0b0c0d');
    g.addColorStop(.42, '#777a78');
    g.addColorStop(.62, '#464749');
    g.addColorStop(1, '#101011');
    context.fillStyle = g;
    context.beginPath();
    context.arc(0, 0, 5.3, 0, TAU);
    context.fill();
    context.shadowBlur = 0;
    context.fillStyle = '#0a0a0c';
    context.fillRect(-3.4, -.85, 6.8, 1.7);
    context.restore();
  }

  function barrel() {
    const sheet = document.createElement('canvas');
    const size = 1180;
    sheet.width = sheet.height = size;
    const ctx = sheet.getContext('2d');
    ctx.translate(size / 2, size / 2);
    const silver = graduatedMetal(ctx, [
      [0,'#171819'], [.12,'#5f6061'], [.22,'#222326'], [.35,'#08090a'],
      [.49,'#8c8580'], [.57,'#27292d'], [.68,'#aba699'], [.74,'#4d4f55'],
      [.83,'#101215'], [.94,'#64787b'], [1,'#171819']
    ], .2);
    const graphite = graduatedMetal(ctx, [
      [0,'#292b2f'], [.17,'#17191d'], [.32,'#090a0b'], [.51,'#343639'],
      [.64,'#4c4b49'], [.77,'#23272b'], [.93,'#161a1e'], [1,'#292b2f']
    ]);
    ctx.save();
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 35;
    ctx.shadowOffsetY = 12;
    ring(ctx, 498, 394, '#07080a');
    ctx.restore();
    ring(ctx, 499, 492, silver);
    ring(ctx, 492, 467, graphite);
    for (let i = 0; i < 320; i++) {
      const theta = TAU * i / 320;
      const glare = .1 + .39 * Math.pow((1 + Math.cos(theta + 2.2)) / 2, 1.8);
      ctx.save();
      ctx.rotate(theta);
      ctx.fillStyle = 'rgba(216,210,191,' + glare + ')';
      ctx.fillRect(469, -.6, 21, 1.05);
      ctx.fillStyle = '#050609b5';
      ctx.fillRect(469, .7, 21, 1.6);
      ctx.restore();
    }
    ring(ctx, 468, 460, silver);
    ring(ctx, 460, 394, graphite);
    for (let i = 0; i < 13; i++) circle(ctx, 397 + i * 4.8, i % 2 ? '#00000018' : '#ffffff0b', .7);
    around(ctx, 'SEVEN BLADE IRIS', 430, -.22, 17, 3.3);
    around(ctx, 'APERTURE STORY', 430, 2.62, 14, 2.5);
    around(ctx, '1 : 1.4', 430, 1.35, 13, 2.6);
    const radius = 430;
    [-1.23, 1.49, 3.76].forEach(angle => screw(ctx, radius * Math.cos(angle), radius * Math.sin(angle), angle + .4));
    ctx.save();
    ctx.rotate(-2.38);
    ctx.beginPath();
    ctx.arc(430, 0, 5.8, 0, TAU);
    ctx.fillStyle = '#eb9166';
    ctx.fill();
    ctx.restore();
    ring(ctx, 395, 389, silver);
    ring(ctx, 389, 347, '#0e1116');
    for (let i = 0; i < 9; i++) {
      circle(ctx, 386 - i * 4.25, silver, 1.3);
      circle(ctx, 384 - i * 4.25, '#08090a', 1.6);
    }
    ring(ctx, 350, 341.5, graphite);
    circle(ctx, 342, '#81818b88', 2.3);
    circle(ctx, 345, '#c7c2ba66', 1.1, 3.41, 4.86);
    circle(ctx, 342, '#778c9a6b', 2.2, .18, 1.5);
    return sheet;
  }

  const point = (radius, angle) => [radius * Math.cos(angle), radius * Math.sin(angle)];

  function iris(context, open) {
    const sides = 7;
    const inner = 29 + 301 * open;
    const sweep = TAU / sides;
    const twist = 1.18 - .33 * open;
    const yaw = -.62 + .33 * open;
    const seam = (start, end, middle) => point(middle, (start + end) / 2 - .17);
    for (let blade = 0; blade < sides; blade++) {
      const a = yaw + blade * sweep;
      const b = a + sweep;
      const r = 348;
      const path = new Path2D();
      const mid = inner + (r - inner) * .50;
      path.moveTo(...point(inner, a));
      path.quadraticCurveTo(...seam(a, a + twist, mid), ...point(r, a + twist));
      path.arc(0, 0, r, a + twist, b + twist);
      path.quadraticCurveTo(...seam(b, b + twist, mid), ...point(inner, b));
      path.closePath();
      const gradient = context.createLinearGradient(...point(inner * .95, a), ...point(r, b + twist));
      const light = Math.round(8 * Math.cos(a + 1.1));
      gradient.addColorStop(0, 'rgb(' + [75+light,78+light,81+light].join(',') + ')');
      gradient.addColorStop(.20, 'rgb(' + [69+light,72+light,73+light].join(',') + ')');
      gradient.addColorStop(.65, 'rgb(' + [41+light,43+light,45+light].join(',') + ')');
      gradient.addColorStop(1, 'rgb(' + [17+light,18+light,22+light].join(',') + ')');
      context.fillStyle = gradient;
      context.fill(path);
      context.lineWidth = 1.35;
      context.strokeStyle = '#17181cc7';
      context.stroke(path);
      // Machining lines follow the sweep of each individual curved leaf.
      context.save();
      context.clip(path);
      for (let stripe = 0; stripe < 20; stripe++) {
        const bend = stripe * .015;
        context.beginPath();
        context.moveTo(...point(inner + 9, a + .05 + bend));
        context.quadraticCurveTo(...point(mid, a + twist*.39 + bend), ...point(r, a + twist + bend));
        context.lineWidth = .55;
        context.strokeStyle = stripe % 2 ? '#ffffff0c' : '#00000018';
        context.stroke();
      }
      context.restore();
      // A narrow ground edge catches the light on the upper-left side of the iris.
      context.beginPath();
      context.moveTo(...point(inner, a));
      context.quadraticCurveTo(...seam(a, a + twist, mid), ...point(r, a + twist));
      context.lineWidth = 1.55;
      context.strokeStyle = 'rgba(206,209,202,' + (.09 + .24 * (1 + Math.cos(a + 2.3)) / 2) + ')';
      context.stroke();
      context.beginPath();
      context.moveTo(...point(inner, a));
      context.lineTo(...point(inner, b));
      context.lineWidth = 1.3;
      context.strokeStyle = '#bbb9ac77';
      context.stroke();
    }
  }

  window.createApertureRenderer = function(canvas) {
    const context = canvas.getContext('2d');
    if (!context) return null;
    const shell = barrel();
    let width = 0, height = 0, pixelRatio = 1, base = null;
    function resize(w, h) {
      width = w;
      height = h;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.7);
      canvas.width = Math.round(w * pixelRatio);
      canvas.height = Math.round(h * pixelRatio);
      base = context.createRadialGradient(w*.58, h*.37, 0, w*.55, h*.4, Math.max(w,h)*.8);
      base.addColorStop(0,'#37383a');
      base.addColorStop(.46,'#25262b');
      base.addColorStop(.8,'#17191e');
      base.addColorStop(1,'#0c1015');
    }
    function draw(progress, reduce) {
      if (!width || !height) return;
      const mobile = width <= 700 && height > width;
      const zoom = reduce ? 0 : smooth(.46,1,progress);
      const open = smooth(0,.8,progress);
      const startX = mobile ? .5 : .69;
      const startY = mobile ? .568 : .487;
      const x = width * (startX + (.5 - startX) * zoom);
      const y = height * (startY + (.5 - startY) * zoom);
      const baseR = mobile ? Math.min(width*.423,height*.29) : Math.min(width*.264,height*.35);
      const targetR = Math.hypot(width,height) * .93;
      const radius = baseR * Math.pow(targetR / baseR, zoom);
      context.setTransform(pixelRatio,0,0,pixelRatio,0,0);
      context.clearRect(0,0,width,height);
      const alpha = reduce ? 1 - smooth(.58,.86,progress) : 1 - smooth(.95,1,progress);
      if (alpha <= 0) return;
      context.globalAlpha = alpha;
      context.fillStyle = base;
      context.beginPath();
      context.rect(0,0,width,height);
      context.moveTo(x+radius*.696,y);
      context.arc(x,y,radius*.696,0,TAU,true);
      context.fill('evenodd');
      context.save();
      context.translate(x,y);
      context.scale(radius/500,radius/500);
      iris(context,open);
      context.drawImage(shell,-shell.width/2,-shell.height/2);
      context.restore();
      context.globalAlpha = 1;
    }
    return {resize,draw};
  };
})();
