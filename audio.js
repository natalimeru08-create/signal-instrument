/* Original generative instrument. No samples, network calls or external music. */
(() => {
  'use strict';
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  function random(seed = 713901) {
    let n = seed >>> 0;
    return () => { n += 0x6D2B79F5; let t = n; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function makeState() {
    return { tempo: 118, tension: 45, instability: 18, density: 94, master: 65, rhythmMute: false, scene: 'background', seed: 713901,
      tracks: [
        { pan: -.24, mute: false, notes: [38,38,50,38,45,38,41,45,38,38,50,45,38,41,45,38], levels: [.94,.42,.62,.72,.78,.4,.66,.48,.92,.4,.7,.55,.82,.5,.74,.6], active: [true,false,false,true,true,false,true,false,true,false,true,true,true,false,true,false] },
        { pan: .24, mute: false, notes: [74,77,81,77,76,74,72,69,74,77,81,84,81,77,76,73], levels: [.74,.5,.6,.64,.55,.5,.68,.42,.82,.5,.62,.5,.72,.5,.58,.48], active: [true,false,true,true,false,false,true,false,true,false,true,false,true,false,true,true] }
      ] };
  }
  class SignalEngine {
    constructor(ctx, state, offline = false) {
      this.ctx = ctx; this.state = state; this.offline = offline; this.rng = random(state.seed);
      this.notes = new Set(); this.channels = []; this.queue = []; this.running = false; this.nextStep = 0; this.visibleStep = -1; this.cycle = 0;
      this.master = ctx.createGain(); this.master.gain.value = state.master / 100 * .8;
      this.compressor = ctx.createDynamicsCompressor();
      Object.assign(this.compressor.threshold, { value: -17 });
      this.compressor.knee.value = 15; this.compressor.ratio.value = 5; this.compressor.attack.value = .004; this.compressor.release.value = .24;
      this.output = ctx.createGain(); this.output.gain.value = .78;
      this.master.connect(this.compressor); this.compressor.connect(this.output); this.output.connect(ctx.destination);
      this.rhythm = ctx.createGain(); this.rhythm.connect(this.master);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      this.whiteNoise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const noise = this.noise.getChannelData(0), white = this.whiteNoise.getChannelData(0); let pink = 0;
      for (let i = 0; i < noise.length; i++) { white[i] = this.rng() * 2 - 1; pink = .95 * pink + .05 * white[i]; noise[i] = pink * 3; }
      this.impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.4), ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const data = this.impulse.getChannelData(c); for (let i = 0; i < data.length; i++) data[i] = (this.rng() * 2 - 1) * Math.pow(1 - i / data.length, 3.4) * .7; }
      this.driveCurve = new Float32Array(2048);
      for (let i = 0; i < 2048; i++) { const x = i * 2 / 2047 - 1; this.driveCurve[i] = Math.tanh(x * 2.5) / Math.tanh(2.5); }
      this.buildChannels();
      this.splitter = ctx.createChannelSplitter(2); this.output.connect(this.splitter);
      this.stereoAnalysers = [0, 1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 2048; this.splitter.connect(a, i); return a; });
      this.stereoData = this.stereoAnalysers.map(a => new Float32Array(a.fftSize));
      this.spectrum = ctx.createAnalyser(); this.spectrum.fftSize = 4096; this.spectrum.smoothingTimeConstant = .82; this.output.connect(this.spectrum);
      this.frequencyData = new Uint8Array(this.spectrum.frequencyBinCount);
      if (!offline) {
        ctx.addEventListener('statechange', () => {
          if (ctx.state === 'suspended' && this.running) { this.pause(); this.onSuspended?.(); }
        });
      }
    }
    buildChannels() {
      this.channels.forEach(ch => ch.nodes.forEach(n => n.disconnect()));
      this.channels = [0, 1].map(i => {
        const c = this.ctx, filter = c.createBiquadFilter(), drive = c.createWaveShaper(), level = c.createGain(), pump = c.createGain(), pan = c.createStereoPanner();
        filter.type = 'lowpass'; filter.Q.value = i ? .8 : 1.7;
        const curve = new Float32Array(2048), strength = i ? 1.25 : 1.8;
        for(let n=0;n<curve.length;n++){const x=n*2/(curve.length-1)-1;curve[n]=Math.tanh(x*strength)/Math.tanh(strength);}
        drive.curve = curve; drive.oversample = '2x';
        filter.connect(drive); drive.connect(level); level.connect(pump);
        const dry = c.createGain(), wet = c.createGain(); pump.connect(dry); dry.connect(pan); wet.connect(pan); pan.connect(this.master);
        dry.gain.value = i ? .9 : .95;
        const nodes = [filter, drive, level, pump, pan, dry, wet];
        let delay, feedback, reverb;
        if (i === 0) {
          delay = c.createDelay(2); feedback = c.createGain(); feedback.gain.value = .24;
          pump.connect(delay); delay.connect(feedback); feedback.connect(delay); delay.connect(wet); nodes.push(delay, feedback);
        } else {
          reverb = c.createConvolver(); reverb.buffer = this.impulse;
          pump.connect(reverb); reverb.connect(wet); nodes.push(reverb);
        }
        const analyser = c.createAnalyser(); analyser.fftSize = 2048; pan.connect(analyser); nodes.push(analyser);
        return { filter, drive, level, pump, pan, dry, wet, delay, feedback, reverb, analyser, data: new Float32Array(2048), nodes };
      });
      this.update(true);
    }
    update(immediate = false) {
      const now = this.ctx.currentTime, s = this.state;
      const set = (p, v) => immediate ? p.setValueAtTime(v, now) : p.setTargetAtTime(v, now, .035);
      set(this.master.gain, s.master / 100 * .8);
      set(this.rhythm.gain, s.rhythmMute ? 0 : .82);
      this.channels.forEach((ch, i) => {
        set(ch.filter.frequency, i ? 1000 + s.tension * 45 : 160 + Math.pow(s.tension / 100, 2) * 2000);
        set(ch.filter.Q, i ? .65 + s.tension / 220 : 1.1 + s.tension / 70);
        set(ch.level.gain, s.tracks[i].mute ? 0 : i ? .63 : .57);
        set(ch.pan.pan, s.tracks[i].pan);
        set(ch.wet.gain, i ? .18 + s.instability / 400 : .12 + s.instability / 500);
        if (ch.delay) set(ch.delay.delayTime, 60 / s.tempo * .75);
      });
    }
    tone(i, midi, velocity, at, duration) {
      if (this.state.tracks[i].mute) return;
      const ctx = this.ctx, s = this.state, env = ctx.createGain(), sources = [], extras = [];
      const f = 440 * Math.pow(2, (midi - 69) / 12), rand = this.rng;
      const attack = i ? .012 : .005;
      const release = i ? .17 + s.instability / 400 : .105;
      const life = duration + release, peak = (i ? .38 : .48) * velocity;
      env.gain.setValueAtTime(.00001, at);
      env.gain.exponentialRampToValueAtTime(Math.max(.0001, peak), at + attack);
      env.gain.exponentialRampToValueAtTime(Math.max(.0001, peak * (i ? .27 : .12)), at + Math.max(attack + .01, duration * .7));
      env.gain.exponentialRampToValueAtTime(.00001, at + life);
      env.connect(this.channels[i].filter);
      const osc = (frequency, wave, gain = 1, detune = 0) => {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.type = wave; o.frequency.value = frequency; o.detune.value = detune; g.gain.value = gain;
        o.connect(g); g.connect(env); sources.push(o); extras.push(g); return o;
      };
      const detune = (rand() - .5) * s.instability * .16;
      if (!i) { osc(f, 'triangle', .7, detune); osc(f * .5, 'sine', .44); osc(f * 1.001, 'sawtooth', .22); }
      else {
        const carrier = osc(f, 'sine', .7, detune);
        osc(f * 1.001, 'triangle', .3, -detune); osc(f * 2, 'sine', .06);
        const mod = ctx.createOscillator(), modGain = ctx.createGain(); mod.frequency.value = f * 2; modGain.gain.value = f * (.035 + s.tension / 500);
        mod.connect(modGain); modGain.connect(carrier.frequency); sources.push(mod); extras.push(modGain);
        const noise = ctx.createBufferSource(), noiseGain = ctx.createGain(); noise.buffer = this.noise; noise.loop = true; noiseGain.gain.value = .006 + s.instability / 4000;
        noise.connect(noiseGain); noiseGain.connect(env); sources.push(noise); extras.push(noiseGain);
      }
      const note = { sources, env, extras };
      this.notes.add(note); let ended = 0;
      for (const src of sources) {
        src.onended = () => { if (++ended === sources.length) { sources.forEach(o => o.disconnect()); extras.forEach(g => g.disconnect()); env.disconnect(); this.notes.delete(note); } };
        src.start(at); src.stop(at + life + .03);
      }
    }
    hit(type, at, velocity = 1) {
      const ctx=this.ctx, env=ctx.createGain(), sources=[], extras=[];
      const life=type==='kick'?.24:type==='snare'?.16:.055;
      env.connect(this.rhythm); env.gain.setValueAtTime(.00001,at);
      env.gain.exponentialRampToValueAtTime(Math.max(.0001,velocity),at+.003);
      env.gain.exponentialRampToValueAtTime(.00001,at+life);
      if(type==='kick'){
        const osc=ctx.createOscillator();osc.type='sine';osc.frequency.setValueAtTime(135,at);osc.frequency.exponentialRampToValueAtTime(47,at+.09);osc.connect(env);sources.push(osc);
      }else{
        const noise=ctx.createBufferSource(),filter=ctx.createBiquadFilter();noise.buffer=this.whiteNoise;
        filter.type=type==='snare'?'bandpass':'highpass';filter.frequency.value=type==='snare'?1900:7200;filter.Q.value=type==='snare'?.7:.5;
        noise.connect(filter);filter.connect(env);sources.push(noise);extras.push(filter);
        if(type==='snare'){const body=ctx.createOscillator(),g=ctx.createGain();body.type='triangle';body.frequency.value=185;g.gain.value=.25;body.connect(g);g.connect(env);sources.push(body);extras.push(g);}
      }
      const note={sources,extras,env};this.notes.add(note);let ended=0;
      for(const src of sources){src.onended=()=>{if(++ended===sources.length){sources.forEach(o=>o.disconnect());extras.forEach(o=>o.disconnect());env.disconnect();this.notes.delete(note)}};src.start(at);src.stop(at+life+.02)}
    }
    scheduleStep(step, at, bar = this.cycle) {
      const s = this.state, interval = 60 / s.tempo / 4;
      const harmony = ((bar % 4) + 4) % 4, rootOffset = [0,-4,-7,-5][harmony];
      if(!s.rhythmMute){
        if(step%4===0){this.hit('kick',at,step===0?.72:.64);this.channels.forEach((ch,i)=>{const p=ch.pump.gain;p.setValueAtTime(i?.68:.52,at);p.exponentialRampToValueAtTime(1,at+interval*1.25)})}
        if(step===4||step===12)this.hit('snare',at+.005,.24);
        if(step%2===0)this.hit('hat',at+.002,step%4===2?.095:.045);
        else if(step===7||step===15)this.hit('hat',at+.004,.025);
      }
      s.tracks.forEach((track, i) => {
        if (!track.active[step] || track.mute) return;
        // Density is a live event probability; enabled steps are always audible at 100%.
        const anchor=(step===0||step===8)&&s.density>=35;
        if (this.rng() > s.density / 100 && !anchor) return;
        const skipOctave = s.instability>65 && step%4!==0 && this.rng() < (s.instability-65)/280 ? (i ? 12 : -12) : 0;
        let note=track.notes[step]+rootOffset;
        // D minor → B-flat → G minor → A. Major thirds on the two major chords.
        const degree=((track.notes[step]-38)%12+12)%12;
        if((harmony===1||harmony===3)&&degree===3)note++;
        if(harmony===1&&degree===10)note++;
        const velocity = track.levels[step] * (.94 + this.rng() * .06);
        const micro = this.rng() * s.instability / 100 * .012;
        const offbeat=step%4===2?interval*.065:0;
        const length=i?(track.active[(step+1)%16]? .9:1.6):.7;
        this.tone(i, note + skipOctave, velocity, at + micro + offbeat, interval * length);
      });
    }
    async start() {
      if (this.running) return;
      const request = (this.startRequest || 0) + 1; this.startRequest = request;
      await this.ctx.resume();
      if (request !== this.startRequest) return;
      if (this.ctx.state !== 'running') throw new Error('Браузер приостановил звук. Нажми «Пуск» ещё раз.');
      this.running = true; this.nextAt = this.ctx.currentTime + .06; this.queue = []; this.tick();
      this.timer = setInterval(() => this.tick(), 25);
    }
    tick() {
      if (!this.running) return;
      // Recover from a sleeping/backgrounded tab without scheduling a burst of past notes.
      if (this.nextAt < this.ctx.currentTime - .2) this.nextAt = this.ctx.currentTime + .025;
      while (this.nextAt < this.ctx.currentTime + .12) {
        this.scheduleStep(this.nextStep, this.nextAt);
        this.queue.push({ step: this.nextStep, at: this.nextAt });
        this.nextAt += 60 / this.state.tempo / 4;
        this.nextStep = (this.nextStep + 1) % 16;
        if (!this.nextStep) this.cycle++;
      }
    }
    playhead() {
      while (this.queue.length && this.queue[0].at <= this.ctx.currentTime) { const q = this.queue.shift(); this.visibleStep = q.step; this.visibleAt = q.at; }
      return this.visibleStep < 0 ? -1 : (this.visibleStep + clamp((this.ctx.currentTime - this.visibleAt) / (60 / this.state.tempo / 4), 0, 1)) / 16;
    }
    pause(reset = false) {
      this.startRequest = (this.startRequest || 0) + 1;
      this.running = false; clearInterval(this.timer); this.queue = [];
      const now = this.ctx.currentTime;
      for (const note of this.notes) {
        note.env.gain.cancelScheduledValues(now); note.env.gain.setTargetAtTime(0, now, .008);
        note.sources.forEach(src => { try { src.stop(now + .06); } catch { /* Source already ended. */ } });
      }
      this.nextStep = reset ? 0 : Math.max(0, this.visibleStep + 1) % 16;
      if (reset) { this.visibleStep = -1; this.cycle = 0; this.buildChannels(); }
    }
    read() {
      this.channels.forEach(ch => ch.analyser.getFloatTimeDomainData(ch.data));
      this.stereoAnalysers.forEach((a, i) => a.getFloatTimeDomainData(this.stereoData[i]));
      this.spectrum.getByteFrequencyData(this.frequencyData);
    }
    async render(cycles = 8) {
      const snapshot = JSON.parse(JSON.stringify(this.state)), tail = 2.8;
      const duration = cycles * 16 * 60 / snapshot.tempo / 4;
      const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Offline) throw new Error('В этом браузере нет экспорта WAV. Попробуй Chrome или Safari.');
      const ctx = new Offline(2, Math.ceil((duration + tail + .1) * 44100), 44100);
      const offline = new SignalEngine(ctx, snapshot, true);
      for (let n = 0; n < cycles * 16; n++) offline.scheduleStep(n % 16, .04 + n * 60 / snapshot.tempo / 4, Math.floor(n / 16));
      // Fade only the exported tail, preserving reverb while preventing a hard cut.
      offline.output.gain.setValueAtTime(.78, duration + .2);
      offline.output.gain.exponentialRampToValueAtTime(.0001, duration + tail);
      return ctx.startRendering();
    }
  }
  function wav(buffer) {
    const channels = buffer.numberOfChannels, length = buffer.length;
    const bytes = new ArrayBuffer(44 + length * channels * 2), v = new DataView(bytes);
    const text = (at, s) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    text(0, 'RIFF'); v.setUint32(4, bytes.byteLength - 8, true); text(8, 'WAVE'); text(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, buffer.sampleRate, true); v.setUint32(28, buffer.sampleRate * channels * 2, true);
    v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, length * channels * 2, true);
    const data = Array.from({ length: channels }, (_, i) => buffer.getChannelData(i)); let at = 44;
    for (let n = 0; n < length; n++) for (let c = 0; c < channels; c++) { const x = clamp(data[c][n], -1, 1); v.setInt16(at, x < 0 ? x * 32768 : x * 32767, true); at += 2; }
    return new Blob([bytes], { type: 'audio/wav' });
  }
  window.SignalAudio = { SignalEngine, makeState, random, wav };
})();
