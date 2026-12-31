// Okkhor offline Bengali voice v9.0.0: mic -> 16k PCM -> sherpa-onnx in main.
// Live level meter callback, segmented decode, clean stop (final decode once).
//
// v8.3.0 fixes for "F8 diye kaj kore na":
//  - Mic constraints fall back to plain {audio:true}: echoCancellation /
//    noiseSuppression combos are rejected (OverconstrainedError) by some
//    Windows mics, which killed F8 before it started.
//  - AudioContext is resumed AND its state verified, and start() waits for
//    the first real audio frame. A suspended context (autoplay policy in
//    the never-clicked voice window) used to look like "listening" while
//    recording pure nothing; now it fails loudly with the reason.
//  - Decode errors are reported as 'error:...' instead of being swallowed,
//    so a model/DLL failure is visible instead of silent no-text.
//  - Samples are sent as a Float32Array (not a bare .buffer, whose
//    byteOffset could misalign the samples in the main process).
window.BanglaVoice = (function () {
  let stream=null, ctx=null, node=null, src=null, chunks=[], timer=null;
  let busy=null, starting=false, onText=null, onStatus=null, onLevel=null, baseText='', stopping=false;
  let frames=0, firstFrameResolve=null;
  const U = window.BanglaVoiceUtil || null;
  function downsample(buf, rate){
    if(U) return U.downsample(buf, rate);
    if(rate===16000) return buf;
    const ratio=rate/16000, out=new Float32Array(Math.floor(buf.length/ratio));
    for(let i=0;i<out.length;i++){
      const start=Math.floor(i*ratio), end=Math.min(buf.length,Math.floor((i+1)*ratio));
      let sum=0; for(let j=start;j<end;j++) sum+=buf[j];
      out[i]=sum/Math.max(1,end-start);
    }
    return out;
  }
  function cleanup(){
    clearInterval(timer); timer=null;
    try{if(node)node.disconnect(); if(src)src.disconnect();}catch(e){}
    if(stream) stream.getTracks().forEach(t=>t.stop());
    stream=null; node=null; src=null;
    if(ctx){ const c=ctx; ctx=null; c.close().catch(()=>{}); }
  }
  async function decode(final){
    // Final decode must never be dropped because a partial decode is in
    // flight (v7 returned immediately, losing the last words). Wait for
    // the partial, then decode the complete audio once.
    if(busy){ if(!final) return; await busy.catch(()=>{}); return decode(true); }
    if(!chunks.length) return;
    busy=(async()=>{
      const total=chunks.reduce((a,c)=>a+c.length,0);
      const all=new Float32Array(total); let o=0;
      for(const c of chunks){all.set(c,o);o+=c.length;}
      const cap=final?960000:192000; // main caps final to settings.voiceMaxSeconds; partial last 12s
      const samples=all.length>cap?all.slice(all.length-cap):all;
      const text=await window.banglaOmar.transcribe(samples,final);
      if(text&&text.trim()&&onText) onText((baseText?baseText+' ':'')+text.trim(),final);
    })();
    try{ await busy; }
    catch(e){
      // Never swallow: the caller (voice window / editor) shows this.
      if(onStatus) onStatus('error:Voice model error: '+e.message);
      if(final) throw e;
    }
    finally{ busy=null; }
  }
  async function getMic(){
    try{
      return await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
    }catch(e){
      if(e && (e.name==='OverconstrainedError'||e.name==='NotReadableError'||e.name==='TypeError')){
        return await navigator.mediaDevices.getUserMedia({audio:true});
      }
      throw e;
    }
  }
  async function start(opts){
    if(stream||starting) return;
    starting=true;
    try{
      onText=opts.onText; onStatus=opts.onStatus; onLevel=opts.onLevel||null;
      baseText=(opts.baseText||'').trim(); chunks=[]; stopping=false; frames=0;
      if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)
        throw new Error('Mic API pai ni (mediaDevices nai)');
      stream=await getMic();
      stream.getAudioTracks().forEach(t=>{ t.onended=()=>{ if(onStatus&&!stopping) onStatus('error:Microphone bondho hoye geche (device khule geche?)'); }; });
      try{ ctx=new (window.AudioContext||window.webkitAudioContext)({sampleRate:16000}); }
      catch(e){ ctx=new (window.AudioContext||window.webkitAudioContext)(); }
      if(ctx.state==='suspended') await ctx.resume();
      src=ctx.createMediaStreamSource(stream);
      node=ctx.createScriptProcessor(2048,1,1);
      node.onaudioprocess=(e)=>{
        frames++;
        if(firstFrameResolve){ const r=firstFrameResolve; firstFrameResolve=null; r(); }
        const data=e.inputBuffer.getChannelData(0);
        if(onLevel) onLevel(U ? U.levelOf(data) : 0);
        if(!stopping) chunks.push(downsample(new Float32Array(data),ctx.sampleRate));
      };
      src.connect(node); node.connect(ctx.destination);
      if(ctx.state==='suspended') await ctx.resume();
      // Prove audio is actually flowing before claiming "listening".
      // Capture ctx locally + clear the timer: if stop()/cleanup nulls the
      // shared ctx first, reading ctx.state in the timeout crashed the
      // renderer and masked the real error (caught in simulation).
      const myCtx=ctx;
      await new Promise((resolve,reject)=>{
        if(frames>0){ resolve(); return; }
        const t=setTimeout(()=>reject(new Error(
          'Mic theke audio asche na (AudioContext '+(myCtx?myCtx.state:'closed')+'). Windows Settings > Privacy > Microphone e Okkhor allow korun.')),3500);
        firstFrameResolve=()=>{ clearTimeout(t); resolve(); };
      });
      timer=setInterval(()=>{if(!stopping)decode(false);},900);
      if(onStatus) onStatus('🎤 শুনছি… বাংলায় বলুন (offline)। থামাতে voice shortcut আবার চাপুন।');
    }catch(e){
      cleanup(); chunks=[];
      const map={NotAllowedError:'Microphone permission denied. Windows Settings > Privacy > Microphone e Okkhor allow korun.',NotFoundError:'Microphone paoa jayni. Mic lagiye abar chesta korun.',NotReadableError:'Microphone onno app bebohar korche. Sei app bondho kore abar chesta korun.',AbortError:'Microphone start bondho hoye geche. Abar voice shortcut chapun.'};
      if(e&&map[e.name]) throw new Error(map[e.name]);
      throw e;
    }finally{ starting=false; }
  }
  async function stop(){
    if(!stream&&!ctx) return;
    stopping=true; clearInterval(timer); timer=null;
    if(onLevel) onLevel(0);
    try{if(node)node.disconnect(); if(src)src.disconnect();}catch(e){}
    if(stream) stream.getTracks().forEach(t=>t.stop());
    stream=null; node=null; src=null;
    let err=null;
    try{ await decode(true); }catch(e){ err=e; }
    if(ctx) await ctx.close().catch(()=>{});
    ctx=null; chunks=[];
    if(err) throw err;
    if(onStatus) onStatus('🎤 Voice বন্ধ। Enter চাপলে লেখা আগের app-এ বসবে।');
  }
  return {start,stop,get active(){return !!stream||starting;},get frames(){return frames;}};
})();
