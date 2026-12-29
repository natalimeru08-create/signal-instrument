(() => {
  'use strict';
  const { SignalEngine, makeState, random, wav } = window.SignalAudio;
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const copy = o => JSON.parse(JSON.stringify(o));
  const COLORS = { ink: '#282b27', blue: '#3939ed', red: '#e33e3b', yellow: '#e5b600', green: '#23805b', paper: '#f4f3ed', pale: '#92968b' };
  const STORE = 'signal-instrument.v2';
  let state = makeState(), engine = null, toastTimer, saveTimer, morph = null, starting = false;
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const noteName = n => names[(n + 120) % 12] + (Math.floor(n / 12) - 1);
  const scenes = { background: { tension: 45, instability: 18, density: 94, tempo: 118 }, fault: { tension: 61, instability: 40, density: 88, tempo: 122 }, limit: { tension: 78, instability: 54, density: 100, tempo: 126 } };
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    if (saved && saved.version === 2) {
      for (const key of ['tension', 'instability', 'density', 'master']) if (Number.isFinite(saved[key])) state[key] = clamp(saved[key], key === 'density' ? 5 : 0, 100);
      if (Number.isFinite(saved.tempo)) state.tempo = clamp(Math.round(saved.tempo), 45, 160);
      if (scenes[saved.scene]) state.scene = saved.scene;
      if (Number.isFinite(saved.seed)) state.seed = saved.seed >>> 0;
      state.rhythmMute = saved.rhythmMute === true;
      if (Array.isArray(saved.tracks) && saved.tracks.length === 2) saved.tracks.forEach((t, i) => {
        if (Number.isFinite(t.pan)) state.tracks[i].pan = clamp(t.pan, -1, 1);
        state.tracks[i].mute = t.mute === true;
        for (const key of ['notes', 'levels', 'active']) if (Array.isArray(t[key]) && t[key].length === 16) {
          state.tracks[i][key] = t[key].map((v, n) => key === 'active' ? v === true : Number.isFinite(v) ? key === 'notes' ? clamp(Math.round(v), 30, 84) : clamp(v, .05, 1) : state.tracks[i][key][n]);
        }
      });
    }
  } catch { /* Storage is optional, including file:// and private browsing. */ }
  function save() {
    clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify({ version: 2, ...state })); } catch { /* Instrument remains usable. */ } }, 200);
  }
  function toast(text) { $('#toast').textContent = text; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3000); }
  function ensureEngine() {
    if (!engine) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error('Для звука нужен браузер с Web Audio: Chrome, Safari или Firefox.');
      engine = new SignalEngine(new Context({ latencyHint: 'interactive' }), state);
      engine.onSuspended = () => { updateTransport(); toast('Браузер приостановил звук. Нажми «Пуск», чтобы продолжить.'); };
    }
    return engine;
  }
  function updateTransport() {
    const running = engine?.running || false;
    $('#play').innerHTML = running ? 'Пауза <span>Ⅱ</span>' : 'Пуск <span>↗</span>';
    $('#play').classList.toggle('playing', running);
    $('#play').setAttribute('aria-label', running ? 'Приостановить музыку' : 'Запустить музыку');
    $('#status-light').classList.toggle('active', running);
    $('#status-text').textContent = running ? 'Сигнал активен' : engine?.visibleStep >= 0 ? 'Пауза' : 'Готов к запуску';
    if (!running && (!engine || engine.visibleStep < 0)) $('#step-counter').textContent = '00 / 16';
    $('.analysis-note').textContent = running ? 'стереосигнал + геометрия' : 'генеративная партитура';
  }
  async function togglePlay() {
    if (starting) return;
    if (engine?.running) { engine.pause(); updateTransport(); return; }
    starting = true;
    try { await ensureEngine().start(); updateTransport(); } catch (e) { toast(e.message); } finally { starting = false; }
  }
  function stop() {
    if (morph) { morph = null; save(); }
    engine?.pause(true); updateTransport();
  }
  $('#play').addEventListener('click', togglePlay); $('#stop').addEventListener('click', stop);
  $('#help').addEventListener('click', () => { const open = $('#help-panel').hidden; $('#help-panel').hidden = !open; $('#help').setAttribute('aria-expanded', open); });
  function sync() {
    for (const key of ['tension', 'instability', 'density', 'master', 'tempo']) {
      $('#' + key).value = Math.round(state[key]);
      const out = $(`output[for="${key}"]`); if (out) out.textContent = Math.round(state[key]) + '%';
    }
    $('#pan-a').value = Math.round(state.tracks[0].pan * 100); $('#pan-b').value = Math.round(state.tracks[1].pan * 100);
    $$('.mute').forEach(b => { const i = +b.dataset.voice, muted = state.tracks[i].mute; b.textContent = muted ? 'Звук выкл.' : 'Звук вкл.'; b.setAttribute('aria-pressed', String(muted)); b.setAttribute('aria-label', `${muted ? 'Включить' : 'Заглушить'} канал ${i ? 'B' : 'A'}`); });
    $$('.scenes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scene === state.scene)));
    $('#beat').setAttribute('aria-pressed', String(!state.rhythmMute)); $('#beat').textContent = state.rhythmMute ? 'Бит выкл.' : 'Бит вкл.';
  }
  function setTempo(value) {
    state.tempo = clamp(Math.round(value || state.tempo), 45, 160); morph = null; sync(); engine?.update(); save();
  }
  $('#tempo').addEventListener('change', e => setTempo(+e.target.value));
  $('#slower').addEventListener('click', () => setTempo(state.tempo - 1)); $('#faster').addEventListener('click', () => setTempo(state.tempo + 1));
  for (const key of ['tension', 'instability', 'density', 'master']) $('#' + key).addEventListener('input', e => {
    if (key !== 'master') { morph = null; state.scene = ''; }
    state[key] = +e.target.value; sync(); engine?.update(); rebuildModels(); save();
  });
  ['pan-a', 'pan-b'].forEach((id, i) => $('#' + id).addEventListener('input', e => { state.tracks[i].pan = +e.target.value / 100; engine?.update(); save(); }));
  function mute(i) { state.tracks[i].mute = !state.tracks[i].mute; engine?.update(); sync(); save(); }
  $$('.mute').forEach(b => b.addEventListener('click', () => mute(+b.dataset.voice)));
  function toggleBeat() { state.rhythmMute = !state.rhythmMute; engine?.update(); sync(); save(); }
  $('#beat').addEventListener('click', toggleBeat);
  $$('.scenes button[data-scene]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.scene, target = scenes[key];
    state.scene = key; morph = { start: performance.now(), from: copy(state), to: target };
    sync(); toast('Сцена «' + b.textContent.replace(/^\d+\s*/, '') + '» · плавный переход');
  }));
  function shuffle(i) {
    state.seed = (state.seed + 977) >>> 0;
    const rand = random(state.seed + i), t = state.tracks[i];
    const pitches = i ? [69,72,74,76,77,79,81,84] : [38,41,43,45,50];
    // Repeat a short idea before giving it a small answer; keep generated notes in D minor.
    const motif=Array.from({length:8},()=>pitches[Math.floor(rand()*pitches.length)]);
    for (let n = 0; n < 16; n++) { t.notes[n] = n<14?motif[n%8]:pitches[Math.floor(rand()*pitches.length)]; t.levels[n] = .48 + rand() * .4; t.active[n] = n%4===0||rand()<(i?.64:.72); }
    t.notes[0]=i?74:38;t.notes[8]=i?74:38;t.active[0]=t.active[8]=true;rebuildModels();save();toast(`Новый мотив канала ${i ? 'B' : 'A'} · можно менять на ходу`);
  }
  $$('.shuffle').forEach(b => b.addEventListener('click', () => shuffle(+b.dataset.voice)));
  document.addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
    if (e.code === 'Escape') { e.preventDefault(); stop(); return; }
    if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (!e.repeat) togglePlay(); }
    if (e.code === 'KeyR' && !e.repeat && !e.metaKey && !e.ctrlKey) { e.preventDefault(); shuffle(0); shuffle(1); }
    if (e.code === 'Digit1' && !e.repeat) mute(0);
    if (e.code === 'Digit2' && !e.repeat) mute(1);
    if (e.code === 'Digit3' && !e.repeat) toggleBeat();
  });

  const views = ['wave-a', 'wave-b', 'phase', 'spectrum'].map(id => ({ el: $('#' + id), ctx: $('#' + id).getContext('2d'), w: 0, h: 0 }));
  function resize(v) {
    const r = v.el.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (v.w !== r.width || v.h !== r.height || v.dpr !== dpr) {
      v.w = r.width; v.h = r.height; v.dpr = dpr; v.el.width = Math.round(v.w * dpr); v.el.height = Math.round(v.h * dpr); v.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }
  const observer = new ResizeObserver(() => views.forEach(resize)); views.forEach(v => observer.observe(v.el));
  let models = [];
  function rebuildModels() {
    models = state.tracks.map((t, i) => {
      const rand = random(18391 + i), noise = new Float32Array(1600);
      for (let n = 0; n < noise.length; n++) noise[n] = (rand() * 2 - 1) * (.12 + Math.pow(rand(), 7) * 1.4);
      return { noise, centers: t.notes.map((note, n) => i ? 1 - t.levels[n] : 1 - clamp((note - 30) / 32, 0, 1)), art: SignalVisuals.makeScore(t, i, state) };
    });
  }
  function plotBounds(v) { return { x: 8, y: 14, w: Math.max(1, v.w - 16), h: Math.max(1, v.h - 36) }; }
  function pointY(i, n, bounds) { return bounds.y + bounds.h * (.12 + models[i].centers[n] * .76); }
  function pointX(n, bounds) { return bounds.x + (n + .5) / 16 * bounds.w; }
  const selected = [-1, -1];
  function selectedLabel(i, n) {
    const t = state.tracks[i]; return `Шаг ${String(n + 1).padStart(2, '0')} · ${i ? Math.round(t.levels[n] * 100) + '%' : noteName(t.notes[n])} · ${t.active[n] ? 'вкл.' : 'выкл.'}`;
  }
  function showSelection(i, n) {
    const v = views[i], bounds = plotBounds(v), label = $('#selection-' + (i ? 'b' : 'a'));
    selected[i] = n; label.textContent = selectedLabel(i, n); label.hidden = false;
    label.style.left = clamp(pointX(n, bounds) - 50, 0, Math.max(0, v.w - 160)) + 'px';
    label.style.top = clamp(pointY(i, n, bounds) - 35, 0, Math.max(0, v.h - 25)) + 'px';
    $('#readout-' + (i ? 'b' : 'a')).textContent = selectedLabel(i, n);
  }
  function changePoint(i, n, clientY) {
    const v = views[i], bounds = plotBounds(v), y = clientY - v.el.getBoundingClientRect().top;
    const p = clamp((y - bounds.y) / bounds.h, .12, .88);
    if (i) state.tracks[i].levels[n] = clamp(1 - (p - .12) / .76, .05, 1);
    else state.tracks[i].notes[n] = Math.round(30 + (1 - (p - .12) / .76) * 32);
    rebuildModels(); showSelection(i, n); save();
  }
  views.slice(0, 2).forEach((v, i) => {
    let drag = null;
    const nearest = e => { const r = v.el.getBoundingClientRect(), b = plotBounds(v); return clamp(Math.floor((e.clientX - r.left - b.x) / b.w * 16), 0, 15); };
    v.el.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); v.el.focus({ preventScroll: true }); const n = nearest(e); drag = n; v.el.setPointerCapture(e.pointerId); showSelection(i, n); });
    v.el.addEventListener('pointermove', e => { if (drag !== null) changePoint(i, drag, e.clientY); else showSelection(i, nearest(e)); });
    const release = () => { drag = null; };
    v.el.addEventListener('pointerup', release); v.el.addEventListener('pointercancel', release); v.el.addEventListener('lostpointercapture', release);
    v.el.addEventListener('pointerleave', () => { if (drag === null && document.activeElement !== v.el) { selected[i] = -1; $('#selection-' + (i ? 'b' : 'a')).hidden = true; } });
    v.el.addEventListener('blur', () => { selected[i] = -1; $('#selection-' + (i ? 'b' : 'a')).hidden = true; });
    v.el.addEventListener('dblclick', e => { const n = nearest(e); state.tracks[i].active[n] = !state.tracks[i].active[n]; showSelection(i, n); save(); });
    v.el.addEventListener('keydown', e => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter','Delete','Backspace'].includes(e.key)) return;
      e.preventDefault(); let n = selected[i] < 0 ? 0 : selected[i];
      if (e.key === 'ArrowLeft') n = (n + 15) % 16;
      if (e.key === 'ArrowRight') n = (n + 1) % 16;
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        const dir = e.key === 'ArrowUp' ? 1 : -1;
        if (i) state.tracks[i].levels[n] = clamp(state.tracks[i].levels[n] + dir * .05, .05, 1);
        else state.tracks[i].notes[n] = clamp(state.tracks[i].notes[n] + dir, 30, 62);
      }
      if (e.key === 'Enter') state.tracks[i].active[n] = !state.tracks[i].active[n];
      if (e.key === 'Delete' || e.key === 'Backspace') state.tracks[i].active[n] = false;
      rebuildModels(); showSelection(i, n); save();
    });
  });

  function path(c, length, fn) { c.beginPath(); for (let n = 0; n < length; n++) { const [x, y] = fn(n); if (!n) c.moveTo(x, y); else c.lineTo(x, y); } c.stroke(); }
  function drawVoice(v, i, playhead) {
    const c = v.ctx, w = v.w, h = v.h;
    if (w < 1 || h < 1) return;
    const b = plotBounds(v), track = state.tracks[i];
    c.clearRect(0, 0, w, h);
    c.save(); c.globalAlpha = track.mute ? .35 : 1;
    SignalVisuals.scoreLayer(v, i, state, models[i], b, engine?.running, engine?.channels[i]?.data);
    // Four quiet control anchors preserve the sketch's sparse interactive vocabulary.
    // Other steps become visible on hover or keyboard selection.
    const anchors = i ? [3, 8, 11] : [1, 6, 8, 15];
    c.strokeStyle = '#1b211cbb'; c.lineWidth = .85;
    c.beginPath();
    for (let n = 0; n < 16; n++) {
      const x = pointX(n, b), y = pointY(i, n, b);
      if (!n) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.stroke();
    for (const n of [...new Set([...anchors, selected[i]])]) {
      if (n < 0) continue;
      const x = pointX(n, b), y = pointY(i, n, b), hover = selected[i] === n;
      const radius = hover ? 6 : i ? 3.5 : 5;
      c.fillStyle = hover ? COLORS.yellow : '#edaf00'; c.strokeStyle = COLORS.paper; c.lineWidth = 1.4;
      c.beginPath(); if (i) c.rect(x-radius,y-radius,radius*2,radius*2); else c.arc(x,y,radius,0,Math.PI*2);
      c.fill(); c.stroke();
      if (!track.active[n]) {c.strokeStyle=COLORS.ink;c.lineWidth=.7;c.beginPath();c.moveTo(x-2,y+2);c.lineTo(x+2,y-2);c.stroke();}
    }
    c.strokeStyle = '#41443eaa'; c.lineWidth = .7;
    c.beginPath(); c.moveTo(b.x,b.y+b.h+8); c.lineTo(b.x+b.w,b.y+b.h+8); c.stroke();
    c.font='11px Arial, sans-serif'; c.textAlign='center';
    for(let n=0;n<16;n++) {
      const x=pointX(n,b); c.fillStyle='#252b27';
      c.fillText(String(n+1),x,h-1);
      c.strokeStyle='#41443e88';c.beginPath();c.moveTo(x,b.y+b.h+8);c.lineTo(x,b.y+b.h+13);c.stroke();
    }
    // A restrained silent scan is part of the visual score, not the audio transport.
    const scan = engine?.running && playhead >= 0 ? playhead : .414 + Math.sin(performance.now()/9000)*.0015;
    const x=b.x+scan*b.w;c.strokeStyle=COLORS.yellow;c.lineWidth=1.2;c.beginPath();c.moveTo(x,0);c.lineTo(x,h-18);c.stroke();
    c.fillStyle=COLORS.yellow;c.beginPath();c.arc(x,3,3,0,Math.PI*2);c.fill();
    c.restore();
  }
  function drawPhase(v) { SignalVisuals.phase(v, state, engine); }
  function drawSpectrum(v) { SignalVisuals.spectrum(v, state, engine); }
  let previousPaint = 0, previousStep = -2;
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (now - previousPaint < (reduced ? 80 : 30)) return; previousPaint = now;
    if (morph) {
      const p = clamp((now - morph.start) / 1800, 0, 1), eased = p * p * (3 - 2 * p);
      for (const key of ['tension','instability','density','tempo']) state[key] = morph.from[key] + (morph.to[key] - morph.from[key]) * eased;
      sync(); engine?.update(); rebuildModels(); if (p === 1) { morph = null; save(); }
    }
    const p = engine?.running ? engine.playhead() : -1;
    if (engine?.running) { engine.read(); if (engine.visibleStep !== previousStep) { previousStep = engine.visibleStep; $('#step-counter').textContent = `${String(engine.visibleStep + 1).padStart(2, '0')} / 16`; } }
    drawVoice(views[0], 0, p); drawVoice(views[1], 1, p); drawPhase(views[2]); drawSpectrum(views[3]);
  }
  let exporting = false;
  async function renderAudio(cycles = 8) {
    if (morph) { morph = null; save(); }
    return ensureEngine().render(cycles);
  }
  $('#export').addEventListener('click', async () => {
    if (exporting) return; exporting = true; const b = $('#export'); b.disabled = true; b.textContent = 'Собираю WAV…';
    try {
      const buffer = await renderAudio(8), blob = wav(buffer), url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = `signal-${Math.round(state.tempo)}bpm.wav`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); toast('WAV готов · 8 циклов текущего рисунка');
    } catch (e) { toast('Не удалось сохранить: ' + e.message); }
    finally { exporting = false; b.disabled = false; b.textContent = 'Сохранить WAV ↓'; }
  });
  // Small read-only integration surface for verification, audio export and future presentation embeds.
  window.signalInstrument = Object.freeze({ getState: () => copy(state), getStatus: () => ({ running: engine?.running || false, step: engine?.visibleStep ?? -1, context: engine?.ctx.state || 'not-started', notes: engine?.notes.size || 0 }), renderAudio, toWav: wav });
  window.addEventListener('pagehide', () => { engine?.pause(true); try { localStorage.setItem(STORE, JSON.stringify({ version: 2, ...state })); } catch { /* Optional persistence. */ } });
  sync(); rebuildModels(); updateTransport(); views.forEach(resize); requestAnimationFrame(frame);
})();
