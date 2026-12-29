/* A generative visual score, with measured audio drawn over it.
   The dense score remains visible in silence, just as on the approved sketch. */
(() => {
  const TAU = Math.PI * 2;
  const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
  const ink = '#161c19', blue = '#3536ef', red = '#e33e3b', green = '#24835d', yellow = '#d5a600';
  function rng(seed) { return () => { seed = Math.imul(seed ^ seed >>> 15, 1 | seed); seed ^= seed + Math.imul(seed ^ seed >>> 7, 61 | seed); return ((seed ^ seed >>> 14) >>> 0) / 4294967296; }; }
  const gaussian = (x,c,s) => Math.exp(-Math.pow((x-c)/s,2));
  const line = (c, data, x, y, w, h) => { c.beginPath(); for(let n=0;n<data.length;n++){const px=x+n/(data.length-1)*w,py=y+data[n]*h;if(n)c.lineTo(px,py);else c.moveTo(px,py)}c.stroke(); };
  function makeScore(track, i, state) {
    const n=3600, signal=new Float32Array(n), color=new Float32Array(n), grains=new Float32Array(n), spare=new Float32Array(n);
    const random=rng(331923+i*9791), tension=state.tension/100, baseNotes=window.SignalAudio.makeState().tracks[i].notes;
    for(let j=0;j<n;j++) {
      const x=j/(n-1), step=Math.min(15,Math.floor(x*16)), r=random()*2-1;
      const bursts=.9*gaussian(x,.07,.025)+.75*gaussian(x,.28,.05)+.42*gaussian(x,.44,.06)+1.15*gaussian(x,.84,.032)+.55*gaussian(x,.97,.025);
      const broad=.05*Math.sin(x*23+i)+.024*Math.sin(x*77)+.015*Math.cos(x*149);
      const needle=Math.pow(Math.abs(r),14)*(r<0?-1:1);
      signal[j]=clamp(.52+broad+r*(.024+bursts*.09)+needle*(.14+bursts*.42),.015,.985);
      const divergence=(track.notes[step]-baseNotes[step])/32;
      const musical=.065*Math.sin(x*13+track.notes[step]*.25)+divergence*.15;
      color[j]=i ? .15+(1-track.levels[step])*.76 : .64-.29*gaussian(x,.31,.1)+.25*gaussian(x,.55,.07)-.10*gaussian(x,.73,.06)-.17*gaussian(x,.89,.08)+.07*Math.sin(x*19)+musical;
      grains[j]=(random()*2-1)*(.015+.085*Math.pow(random(),3))*(.7+tension*.5);
      spare[j]=.52+Math.sin(x*TAU*5.6+i)*(.18+.1*Math.cos(x*31))+.05*Math.sin(x*39);
    }
    return {signal,color,grains,spare};
  }
  function scoreLayer(v, i, state, model, bounds, running, data) {
    const c=v.ctx,b=bounds,w=b.w,h=b.h, x=b.x,y=b.y, color=i?red:blue;
    c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
    // Layered traces and translucent ink washes follow the sequence and macro controls.
    const a=model.art, n=a.signal.length;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const time=performance.now()/1000;
    let energy=0;if(running&&data){for(let j=0;j<data.length;j+=8)energy+=data[j]*data[j];energy=Math.sqrt(energy/(data.length/8));}
    const amplitude = reduced ? 0 : running ? .009 + Math.min(.026, energy * .8) : .0018;
    const drift=j=>amplitude*(Math.sin(j/n*17+time*(running?1.6:.34))+.4*Math.sin(j/n*38-time*(running?2.1:.23)));
    c.fillStyle=color; c.globalAlpha=.14;
    c.beginPath();for(let j=0;j<n;j++){const px=x+j/(n-1)*w,py=y+(a.color[j]+a.grains[j]+drift(j))*h;if(j)c.lineTo(px,py);else c.moveTo(px,py)}
    for(let j=n-1;j>=0;j--)c.lineTo(x+j/(n-1)*w,y+(a.color[j]+.13+Math.abs(a.grains[j])+drift(j))*h);c.closePath();c.fill();
    for(let k=0;k<8;k++) {
      c.strokeStyle=color;c.globalAlpha=k===0?.85:.13;c.lineWidth=k===0?1:.45;
      c.beginPath();for(let j=0;j<n;j++){const px=x+j/(n-1)*w,py=y+(a.color[j]+a.grains[j]*(k===0?.3:1+k*.35)+k*.012+drift(j))*h;if(j)c.lineTo(px,py);else c.moveTo(px,py)}c.stroke();
    }
    // The fine black seismogram is the persistent score, not a frozen audio analyser.
    c.globalAlpha=.85;c.strokeStyle=ink;c.lineWidth=.65;c.beginPath();for(let j=0;j<n;j++){const px=x+j/(n-1)*w,py=y+(a.signal[j]+drift(j)*1.3)*h;if(j)c.lineTo(px,py);else c.moveTo(px,py)}c.stroke();
    c.globalAlpha=.25;c.lineWidth=.45;c.beginPath();
    for(let j=0;j<n;j++){const px=x+j/(n-1)*w,py=y+(.54+(a.signal[j]-.52)*.66+a.grains[j]*.38)*h;if(j)c.lineTo(px,py);else c.moveTo(px,py)}c.stroke();
    c.setLineDash([2,4]);c.globalAlpha=.46;c.lineWidth=.65;line(c,a.spare,x,y,w,h);c.setLineDash([]);
    // Actual audio adds a moving fine trace; it does not erase the visual score in rests.
    if(running&&data){let peak=.003;for(let j=0;j<data.length;j+=3)peak=Math.max(peak,Math.abs(data[j]));
      c.globalAlpha=.4;c.lineWidth=.6;c.strokeStyle=ink;c.beginPath();
      for(let j=0;j<1000;j++){const p=j/999,idx=Math.floor(p*(data.length-1));const py=y+(.52+data[idx]/peak*.09)*h;if(j)c.lineTo(x+p*w,py);else c.moveTo(x+p*w,py)}c.stroke();
    }
    if(i){c.globalAlpha=.6;c.strokeStyle=ink;c.lineWidth=.7;c.beginPath();c.moveTo(x,y+h*.83);c.lineTo(x+w*.92,y+h*.1);c.moveTo(x+w*.11,y+h*.2);c.lineTo(x+w*.86,y+h*.96);c.stroke()}
    const scatter=rng(7757+i*223);c.fillStyle=ink;c.globalAlpha=.8;
    for(let group=0;group<5;group++){const cx=x+w*(.16+group*.17),cy=y+h*(.15+scatter()*.65);for(let j=0;j<9;j++){const px=cx+(j%3)*8,py=cy+Math.floor(j/3)*8;c.beginPath();c.arc(px,py,.9,0,TAU);c.fill()}}
    c.fillStyle=yellow;c.globalAlpha=1;for(let j=0;j<6;j++){c.fillRect(x+w*(.04+j*.18),y+h*(.11+scatter()*.78),w*.035,1)}
    c.restore();
  }
  function phase(v,state,engine) {
    const c=v.ctx,w=v.w,h=v.h;c.clearRect(0,0,w,h);if(w<1||h<1)return;
    const now=performance.now()/1000,live=engine?.running, reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const movement = reduced ? 0 : Math.sin(now * (live ? .48 : .13)) * (live ? .09 : .008);
    c.save();c.beginPath();c.rect(0,0,w,h);c.clip();
    c.strokeStyle='#4c514f80';c.lineWidth=.65;c.beginPath();c.moveTo(0,h*.51);c.lineTo(w,h*.51);c.moveTo(w*.51,0);c.lineTo(w*.51,h);c.stroke();
    const rotation=-.93+state.tracks[0].pan*.1+movement;
    const cos=Math.cos(rotation),sin=Math.sin(rotation);
    function point(t,offset){const a=.34+.08*Math.sin(t*.07+offset), b=.18+.07*Math.cos(t*.11+offset);
      const px=Math.cos(t+offset*.1)*a+.035*Math.sin(t*1.73)+.028*Math.cos(t*.23),py=Math.sin(t*1.027+offset*.25+movement)*b+.035*Math.sin(t*.31+offset);
      return [(px*cos-py*sin+.5)*w,((px*sin+py*cos)*1.12+.5)*h];}
    for(let k=0;k<3;k++){c.strokeStyle=k===2?'#24835d45':'#1b211c99';c.lineWidth=k===2?.5:.65;c.beginPath();for(let j=0;j<1800;j++){const t=j/1799*TAU*15,p=point(t,k*.8);if(j)c.lineTo(...p);else c.moveTo(...p)}c.stroke()}
    c.setLineDash([3,5]);c.strokeStyle='#3939ed55';c.beginPath();for(let j=0;j<500;j++){const p=point(j/499*TAU*3,2.5);if(j)c.lineTo(...p);else c.moveTo(...p)}c.stroke();c.setLineDash([]);
    const r=rng(394983);c.fillStyle=green;
    let l=engine?.stereoData[0],rr=engine?.stereoData[1],peak=.003;
    if(live)for(let j=0;j<1000;j+=4)peak=Math.max(peak,Math.abs(l[j]),Math.abs(rr[j]));
    for(let j=0;j<520;j++){const theta=r()*TAU,rad=Math.pow(r(),2),jitter=live?l[j]/peak*.025:0;const px=Math.cos(theta)*rad*.13,py=Math.sin(theta)*rad*.06;
      const x=(.52+px*cos-py*sin+jitter)*w,y=(.5+px*sin+py*cos+(live?rr[j]/peak*.018:0))*h;c.globalAlpha=.35+r()*.65;c.fillRect(x,y,1.3+r()*.8,1.3+r()*.8)}
    c.globalAlpha=1;c.strokeStyle=yellow;c.lineWidth=1;for(const xx of [.04,.96])for(const yy of [.08,.92]){c.beginPath();c.moveTo(w*xx-5,h*yy);c.lineTo(w*xx+5,h*yy);c.moveTo(w*xx,h*yy-5);c.lineTo(w*xx,h*yy+5);c.stroke()}
    c.restore();
  }
  function spectrum(v,state,engine){const c=v.ctx,w=v.w,h=v.h;if(w<1||h<1)return;c.clearRect(0,0,w,h);
    const count=Math.max(750,Math.round(w*2)),r=rng(51471),values=[],colorValues=[],live=engine?.running,data=engine?.frequencyData,time=performance.now()/1000;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    for(let j=0;j<count;j++){const x=j/(count-1),roll=Math.pow(1-x,.9);let shaped=.12+gaussian(x,.17,.065)*.32+gaussian(x,.39,.1)*.15+gaussian(x,.61,.08)*.18;
      const needle=Math.pow(r(),8)*(.1+gaussian(x,.17,.07)*.6+gaussian(x,.67,.1)*.6),grain=r()*.1;
      let actual=0;if(live){const freq=20*Math.pow(1000,x),idx=Math.min(data.length-1,Math.round(freq/(engine.ctx.sampleRate/2)*data.length));actual=data[idx]/255*.16}
      const motion = reduced ? 0 : Math.sin(x * 55 + time * (live ? 2 : .3)) * (live ? .025 : .0015);
      values.push(clamp((shaped+needle+grain)*roll+actual+motion,.02,.94));colorValues.push((shaped*.8+grain*.7)*roll+motion)}
    c.beginPath();c.moveTo(0,h-7);for(let j=0;j<count;j++)c.lineTo(j/(count-1)*w,h-7-values[j]*(h-20));c.lineTo(w,h-7);c.closePath();c.fillStyle='#d5a6001c';c.fill();
    c.strokeStyle=ink;c.lineWidth=.65;const pts=values.map(v=>1-v*.94);line(c,pts,0,0,w,h-7);
    c.beginPath();c.moveTo(0,h-7);for(let j=0;j<count;j++)c.lineTo(j/(count-1)*w,h-7-colorValues[j]*(h-20));c.lineTo(w,h-7);c.closePath();c.fillStyle='#e5b60035';c.fill();c.strokeStyle='#caa000bb';c.lineWidth=.7;c.stroke();
    c.strokeStyle='#444a3c90';c.beginPath();c.moveTo(0,h-7);c.lineTo(w,h-7);c.stroke();c.fillStyle=yellow;for(const x of [.18,.5,.76])c.fillRect(x*w,h*.18,22,1);
  }
  window.SignalVisuals={makeScore,scoreLayer,phase,spectrum};
})();
