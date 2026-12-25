'use strict';
(() => {
  const hero = document.querySelector('.cinematic-hero');
  if (!hero) return;
  const overlay = hero.querySelector('.cinema-overlay');
  const scene = hero.querySelector('.cinema-scene');
  const canvas = document.getElementById('cinema-canvas');
  const image = hero.querySelector('.cinema-city');
  const skip = hero.querySelector('.cinema-skip');
  const replay = hero.querySelector('.cinema-replay');
  const introPause = hero.querySelector('.cinema-intro-pause');
  const motion = hero.querySelector('.hero-motion-toggle');
  const caption = hero.querySelector('.cinema-caption');
  // Escape the hero's stacking context so the intro covers the sticky header too.
  document.body.append(overlay);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  const filmFrame=overlay.querySelector('.cinema-frame');
  const sentence=caption.querySelector('.cinema-sentence');
  const progress=overlay.querySelector('.cinema-progress');
  const chapters=[
    ['어느 빵집의 아침'],
    ['재료비에 임대료까지,','계산이 길어집니다.'],
    ['“엄마, 다녀올게!”'],
    ['매일 문을 여는 당신 곁에','미소금융이 있습니다.'],
    [] // The homepage headline completes the story.
  ];
  const segments=chapters.map(()=>progress.appendChild(document.createElement('span')));
  const BEAT=4, DURATION=chapters.length*BEAT, HANDOFF=DURATION-1.9;
  const stills = [image, image, image, image, image];
  let renderer = null, frame = 0, last = 0, nextPaint = 0, clock = 0, introTime = 0;
  let intro = false, paused = reduced.matches, visible = true, chapter = -1;
  let x = 0, y = 0, targetX = 0, targetY = 0, savedFocus = null;
  let touchStart = null, resetSize = true, openingLoad = null, openingVariant = null, preparing = false;
  const inertStates = new Map();

  const clamp = value => Math.max(0,Math.min(1,value));
  const smooth = value => {const n=clamp(value);return n*n*(3-2*n);};
  const mix = (a,b,p) => a+(b-a)*p;

  // Brand photography follows one morning from unlocking the shop to serving bread.
  function createRenderer() {
    const gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,powerPreference:'low-power'});
    if(!gl)throw new Error('WebGL unavailable');
    const vertex=`attribute vec2 aPosition;varying vec2 vUV;void main(){vUV=aPosition*.5+.5;gl_Position=vec4(aPosition,0.,1.);}`;
    const fragment=`#ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      varying vec2 vUV;
      uniform sampler2D uPicture,uFirst,uQuiet,uFarewell,uWork;
      uniform vec2 uResolution,uImage,uFirstSize,uQuietSize,uFarewellSize,uWorkSize,uPointer,uCoverFocus;
      uniform float uBeat,uTime,uLanding;

      vec2 cropSize(vec2 size,float aspect,float zoom){
        float ratio=aspect*size.y/size.x;
        return min(vec2(1.),vec2(ratio,1./ratio))/zoom;
      }
      // Track the hands and faces inside the visible part of each photograph.
      vec3 shot(sampler2D source,vec2 size,vec2 uv,float aspect,vec2 centre,float zoom){
        vec2 crop=cropSize(size,aspect,zoom);
        centre=clamp(centre,crop*.5,1.-crop*.5);
        return texture2D(source,(uv-.5)*crop+centre).rgb;
      }
      vec3 cover(vec2 uv,float aspect){
        bool portrait=uImage.x<uImage.y;
        float pullback=smoothstep(3.88,5.,uBeat);
        float zoom=portrait?1.:1.018+sin(uTime*.065)*.002;
        vec2 crop=cropSize(uImage,aspect,zoom+.065*(1.-pullback));
        // CSS object-position is measured from the top, textures from the bottom.
        vec2 focus=mix(portrait?vec2(.54,.84):vec2(.55,.6),vec2(uCoverFocus.x,1.-uCoverFocus.y),uLanding);
        vec2 sampleUV=uv*crop+(1.-crop)*focus;
        if(!portrait){
          float depth=1.-uv.y;
          sampleUV+=uPointer*vec2(.0035,.002)*depth*depth*uLanding;
          sampleUV.x+=sin(uTime*.045)*.0012*uLanding;
        }
        return texture2D(uPicture,sampleUV).rgb;
      }
      void main(){
        float t=uBeat,aspect=uResolution.x/uResolution.y;
        if(t>=5.){gl_FragColor=vec4(cover(vUV,aspect),1.);return;}

        // Open the matte before moving the frame, keeping the photo proportional.
        float bars=mix(clamp(.5-aspect,.0,.15),.055,smoothstep(1.,1.45,aspect));
        bars*=1.-smoothstep(3.87,4.48,t);
        float height=1.-2.*bars;
        vec2 uv=vec2(vUV.x,(vUV.y-.5)/height+.5);
        aspect/=height;
        float c1=smoothstep(.88,1.12,t),c2=smoothstep(1.88,2.12,t);
        float c3=smoothstep(2.88,3.12,t),c4=smoothstep(3.88,4.12,t);
        vec3 picture=vec3(0.);
        if(c1<1.){
          float p=smoothstep(0.,1.12,t);
          picture=shot(uFirst,uFirstSize,uv,aspect,vec2(.612+.018*p,.50),mix(1.02,1.10,p));
        }
        if(c1>0. && c2<1.){
          float p=smoothstep(.88,2.12,t);
          vec3 quiet=shot(uQuiet,uQuietSize,uv,aspect,vec2(.685-.022*p,.55),mix(1.08,1.015,p));
          picture=mix(picture,quiet,c1);
        }
        if(c2>0. && c3<1.){
          float p=smoothstep(1.88,3.12,t);
          vec3 farewell=shot(uFarewell,uFarewellSize,uv,aspect,vec2(.545,.56),mix(1.045,1.,p));
          picture=mix(picture,farewell,c2);
        }
        if(c3>0. && c4<1.){
          float p=smoothstep(2.88,4.12,t);
          vec3 work=shot(uWork,uWorkSize,uv,aspect,vec2(.70+.025*p,.565),mix(1.02,1.095,p));
          picture=mix(picture,work,c3);
        }
        if(c4>0.)picture=mix(picture,cover(uv,aspect),c4);

        float vignette=smoothstep(.26,.74,length(uv-.5))*(1.-c4);
        picture*=1.-.23*vignette;
        float gate=smoothstep(bars-.001,bars+.001,min(vUV.y,1.-vUV.y));
        gl_FragColor=vec4(mix(vec3(.045,.058,.056),picture,gate*smoothstep(0.,.23,t)),1.);
      }`;

    const shader=(type,source)=>{const sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error('Opening shader unavailable');return sh;};
    const program=gl.createProgram(),shaders=[shader(gl.VERTEX_SHADER,vertex),shader(gl.FRAGMENT_SHADER,fragment)];
    shaders.forEach(sh=>gl.attachShader(program,sh));gl.linkProgram(program);shaders.forEach(sh=>gl.deleteShader(sh));
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error('Opening renderer unavailable');
    const quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    const textures=stills.map(()=>gl.createTexture());
    function upload(index,picture){
      gl.activeTexture(gl.TEXTURE0+index);gl.bindTexture(gl.TEXTURE_2D,textures[index]);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
      if(index>0&&picture===image)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,1,1,0,gl.RGB,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0]));
      else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGB,gl.RGB,gl.UNSIGNED_BYTE,picture);
    }
    stills.forEach((picture,index)=>upload(index,picture));
    const uniforms=Object.fromEntries(['uPicture','uFirst','uQuiet','uFarewell','uWork','uResolution','uImage','uFirstSize','uQuietSize','uFarewellSize','uWorkSize','uPointer','uCoverFocus','uBeat','uTime','uLanding'].map(n=>[n,gl.getUniformLocation(program,n)]));
    const attribute=gl.getAttribLocation(program,'aPosition');
    let focusX=.5,focusY=.5,bounds,destination,corners;
    function size(){
      const [horizontal,vertical]=getComputedStyle(image).objectPosition.split(' ');
      const fraction=part=>part?.endsWith('%') ? parseFloat(part)/100 : .5;
      focusX=fraction(horizontal);focusY=fraction(vertical);
      destination=scene.getBoundingClientRect();
      bounds=intro?overlay.getBoundingClientRect():destination;
      if(intro){
        const style=getComputedStyle(scene.parentElement);
        corners=['TopLeft','TopRight','BottomRight','BottomLeft'].map(key=>parseFloat(style['border'+key+'Radius']));
      }
      const ratio=Math.min(devicePixelRatio||1,innerWidth<761?1:1.25);
      canvas.width=Math.round(bounds.width*ratio);canvas.height=Math.round(bounds.height*ratio);
      gl.viewport(0,0,canvas.width,canvas.height);
      resetSize=false;
    }
    function placeFrame(p){
      // Change the viewing rectangle, not the GPU buffer, on each animation frame.
      // The shader uses the same dimensions so the photo never stretches.
      const width=mix(bounds.width,destination.width,p);
      const height=mix(bounds.height,destination.height,p);
      filmFrame.style.width=width+'px';
      filmFrame.style.height=height+'px';
      filmFrame.style.transform='translate3d('+destination.left*p+'px,'+destination.top*p+'px,0)';
      filmFrame.style.borderRadius=corners.map(radius=>radius*p+'px').join(' ');
      return {width,height};
    }
    return{setShot(index,picture){stills[index]=picture;upload(index,picture);},draw(t,time,px,py){
      if(resetSize)size();gl.useProgram(program);gl.bindBuffer(gl.ARRAY_BUFFER,quad);gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,2,gl.FLOAT,false,0,0);
      textures.forEach((texture,index)=>{gl.activeTexture(gl.TEXTURE0+index);gl.bindTexture(gl.TEXTURE_2D,texture);});
      gl.uniform1i(uniforms.uPicture,0);gl.uniform1i(uniforms.uFirst,1);gl.uniform1i(uniforms.uQuiet,2);gl.uniform1i(uniforms.uFarewell,3);gl.uniform1i(uniforms.uWork,4);
      const arrival=clamp((t-HANDOFF)/(DURATION-HANDOFF));
      const p=1-Math.pow(1-arrival,3)*(1+3*arrival);
      const view=intro&&p>0?placeFrame(p):bounds;
      gl.uniform2f(uniforms.uResolution,view.width,view.height);
      gl.uniform1f(uniforms.uLanding,p);
      ['uImage','uFirstSize','uQuietSize','uFarewellSize','uWorkSize'].forEach((name,index)=>gl.uniform2f(uniforms[name],stills[index].naturalWidth,stills[index].naturalHeight));
      gl.uniform2f(uniforms.uCoverFocus,focusX,focusY);gl.uniform2f(uniforms.uPointer,px,py);gl.uniform1f(uniforms.uBeat,t/BEAT);gl.uniform1f(uniforms.uTime,time);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    }};
  }

  function lock(active) {
    document.documentElement.classList.toggle('cinema-running',active);
    if(active) {
      const targets = [
        document.querySelector('.skip-link'),
        hero.querySelector('.world-hero-shell'),
        ...document.querySelectorAll('body > .header, body > .company-quick-bar, #main > :not(.cinematic-hero), body > .partner-strip, body > .footer, body > .back-top, body > dialog')
      ];
      targets.filter(Boolean).forEach(el=>{inertStates.set(el,el.inert);el.inert=true;});
    } else {inertStates.forEach((value,el)=>{el.inert=value;});inertStates.clear();}
  }
  function updateButtons() {
    hero.dataset.motionPaused=String(paused);
    motion.setAttribute('aria-pressed',String(paused));
    motion.setAttribute('aria-label',paused?'첫 화면 움직임 재생':'첫 화면 움직임 멈추기');
    motion.querySelector('.motion-label').textContent=paused?'움직임 재생':'움직임 멈추기';
    motion.querySelector('[aria-hidden]').textContent=paused?'▷':'Ⅱ';
    introPause.setAttribute('aria-pressed',String(paused));
    introPause.setAttribute('aria-label',paused?'오프닝 재생':'오프닝 멈추기');
  }
  function stopFrame(){cancelAnimationFrame(frame);frame=0;last=0;nextPaint=0;}
  function start(){if(!frame&&!paused&&!document.hidden&&(intro||(visible&&overlay.hidden))&&renderer)frame=requestAnimationFrame(tick);}
  function render(){if(renderer)renderer.draw(intro?introTime:DURATION,clock,x,y);}
  function updateIntro() {
    const beat=introTime/BEAT;
    const next=Math.min(Math.floor(beat),chapters.length-1);
    const age=introTime-next*BEAT;
    if(next!==chapter){
      chapter=next;overlay.dataset.chapter=String(chapter+1);
      sentence.replaceChildren(...chapters[chapter].map(text=>{
        const line=document.createElement('span');
        line.className='cinema-line';line.textContent=text;
        return line;
      }));
      segments.forEach((segment,i)=>segment.style.setProperty('--played',i<chapter?1:0));
    }
    const exit=smooth((age-BEAT+.88)/.65);
    caption.style.opacity=String(1-exit);
    for(let i=0;i<sentence.children.length;i++){
      const line=sentence.children[i];
      const enter=smooth((age-(chapter===0 ? .43 : .16)-i*.2)/.8);
      line.style.opacity=String(enter);
      line.style.transform='translateY('+((1-enter)*.32-exit*.08)+'em)';
    }
    segments[chapter].style.setProperty('--played',clamp(age/BEAT));
    if(beat<3.75)return;
    overlay.style.setProperty('--shade',1-smooth((beat-3.84)/.73));
    overlay.style.setProperty('--controls',1-smooth((introTime-HANDOFF+.5)/.65));
    if(introTime>=HANDOFF){
      if(hero.dataset.cinema!=='landing'){
        hero.dataset.cinema='landing';
        resetSize=true;
      }
      const arrival=(introTime-HANDOFF)/(DURATION-HANDOFF);
      overlay.style.setProperty('--paper',1-smooth((arrival-.26)/.5));
      hero.style.setProperty('--title-in',smooth((arrival-.48)/.38));
      hero.style.setProperty('--details-in',smooth((arrival-.62)/.34));
    }
  }
  function loadStill(path) {
    return new Promise(resolve=>{
      const picture=new Image();picture.decoding='async';picture.fetchPriority='high';
      let done=false;
      const finish=result=>{if(done)return;done=true;clearTimeout(timer);picture.onload=picture.onerror=null;resolve(result);};
      const timer=setTimeout(()=>finish(null),3500);
      picture.onload=()=>picture.decode().then(()=>finish(picture),()=>finish(null));
      picture.onerror=()=>finish(null);picture.src=new URL(path,document.baseURI).href;
    });
  }
  function prepareOpening() {
    const variant=innerWidth/innerHeight<1.1?'portrait':'wide';
    if(!openingLoad||openingVariant!==variant){
      openingVariant=variant;
      const paths=['assets/cinema/opening-key.webp','assets/cinema/quiet-morning-daylight.webp',variant==='portrait'?'assets/cinema/farewell-mobile.webp':'assets/cinema/farewell.webp','assets/cinema/hands-at-work.webp'];
      openingLoad=Promise.all(paths.map(loadStill)).then(pictures=>{
        if(openingVariant!==variant)return prepareOpening();
        pictures.forEach((picture,index)=>{if(picture){stills[index+1]=picture;if(renderer)renderer.setShot(index+1,picture);}});
        return pictures.every(Boolean);
      }).catch(()=>false);
    }
    return openingLoad;
  }

  function showOpening(returnTo){
    savedFocus=returnTo;
    filmFrame.removeAttribute('style');overlay.removeAttribute('style');
    overlay.hidden=false;lock(true);overlay.focus({preventScroll:true});
  }
  function finish(restoreFocus=false) {
    intro=false;introTime=DURATION;hero.dataset.introTime=String(DURATION);
    const focusInIntro = overlay.contains(document.activeElement);
    const autoEnd=document.activeElement===overlay;
    overlay.hidden=true;overlay.removeAttribute('aria-busy');
    lock(false);scene.append(canvas);resetSize=true;
    hero.dataset.cinema='ready';
    hero.style.removeProperty('--title-in');hero.style.removeProperty('--details-in');
    updateButtons();render();start();
    if (restoreFocus && focusInIntro) {
      const target = savedFocus && savedFocus.isConnected && savedFocus !== document.body
        ? savedFocus
        : hero.querySelector(autoEnd?'h1':'.world-primary');
      target.focus({ preventScroll: true });
    }
  }
  async function begin(returnTo=document.activeElement) {
    if(!renderer||reduced.matches||intro||preparing)return;
    const loading=!overlay.hidden;
    preparing=true;replay.disabled=true;replay.setAttribute('aria-busy','true');
    const ready=await prepareOpening();
    preparing=false;replay.disabled=false;replay.removeAttribute('aria-busy');
    if(loading && overlay.hidden)return; // Skipped while waiting for the photos.
    if(!renderer||reduced.matches||!ready){
      replay.hidden=true;
      if(!overlay.hidden)finish(true);
      return;
    }
    // The browser can restore the old scroll position while the images load.
    window.scrollTo({top:0,behavior:'instant'});
    if(overlay.hidden)showOpening(returnTo);
    overlay.removeAttribute('aria-busy');
    stopFrame();paused=false;intro=true;introTime=0;clock=0;chapter=-1;x=y=targetX=targetY=0;
    hero.dataset.cinema='intro';hero.dataset.introTime='0';
    filmFrame.append(canvas);resetSize=true;
    updateIntro();updateButtons();render();start();
  }
  function fallback() {
    stopFrame();renderer=null;canvas.style.display='none';hero.dataset.renderer='fallback';
    replay.hidden=true;finish(true);
  }
  function tick(now) {
    frame=0;if(paused||document.hidden||(!intro&&!visible))return;
    // Anchor deadlines to the display clock: a slightly early callback must not
    // turn a 33 ms interval into a 50 ms gap. Use 60 fps during the opening.
    if(nextPaint&&now+.5<nextPaint){start();return;}
    const interval=1000/(intro?60:30);
    nextPaint=nextPaint&&now-nextPaint<interval?nextPaint+interval:now+interval;
    const delta=last?Math.min((now-last)/1000,.12):0;last=now;clock+=delta;
    const follow=1-Math.exp(-3.4*delta);
    x+=(targetX-x)*follow;y+=(targetY-y)*follow;
    if(intro) {
      introTime+=delta;hero.dataset.introTime=introTime.toFixed(2);
      if(introTime>=DURATION){finish(true);return;}
      updateIntro();
    }
    render();start();
  }
  function toggle(){paused=!paused;updateButtons();if(paused)stopFrame();else start();}
  skip.addEventListener('click',()=>finish(true));replay.addEventListener('click',()=>begin(replay));
  introPause.addEventListener('click',toggle);motion.addEventListener('click',toggle);
  overlay.addEventListener('keydown',event=>{
    if(event.key==='Escape'){event.preventDefault();finish(true);return;}
    if (event.key === 'Tab') {
      event.preventDefault();
      if(!intro){skip.focus();return;}
      const focused = document.activeElement;
      const next = focused === overlay
        ? (event.shiftKey ? skip : introPause)
        : (focused === introPause ? skip : introPause);
      next.focus();
    }
  });
  overlay.addEventListener('wheel',event=>{if(event.deltaY>30)finish(true);},{passive:true});
  overlay.addEventListener('touchstart',event=>{touchStart=event.touches[0].clientY;},{passive:true});
  overlay.addEventListener('touchend',event=>{if(touchStart!==null&&touchStart-event.changedTouches[0].clientY>35)finish(true);touchStart=null;},{passive:true});
  const movePointer=event=>{
    if(!finePointer.matches||paused)return;
    const b=intro?{left:0,top:0,width:innerWidth,height:innerHeight}:hero.getBoundingClientRect();
    targetX=(event.clientX-b.left)/b.width*2-1;targetY=1-(event.clientY-b.top)/b.height*2;
  };
  hero.addEventListener('pointermove',movePointer,{passive:true});
  overlay.addEventListener('pointermove',movePointer,{passive:true});
  hero.addEventListener('pointerleave',()=>{targetX=targetY=0;});
  const resize=new ResizeObserver(()=>{resetSize=true;if(paused)render();});
  resize.observe(hero);resize.observe(scene);
  addEventListener('resize',()=>{resetSize=true;if(openingLoad)prepareOpening().then(()=>render());if(paused)render();});
  addEventListener('scroll',()=>{
    document.body.classList.toggle('is-scrolled',scrollY>60);
    const b=hero.getBoundingClientRect();hero.style.setProperty('--hero-scroll',Math.min(1,Math.max(0,-b.top/b.height)).toFixed(3));
  },{passive:true});
  new IntersectionObserver(entries=>{
    visible=entries[0].isIntersecting;document.body.classList.toggle('hero-in-view',visible);
    if(visible)start();else if(!intro)stopFrame();
  }).observe(hero);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopFrame();else start();});
  reduced.addEventListener('change',()=>{
    paused=reduced.matches;if(!overlay.hidden&&paused)finish(true);updateButtons();
    if(paused)stopFrame();else start();
    replay.hidden=reduced.matches||!renderer;
  });
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();fallback();});
  image.addEventListener('load',()=>{image.hidden=false;if(renderer){renderer.setShot(0,image);resetSize=true;render();}});
  image.addEventListener('error',()=>{image.hidden=true;fallback();});
  document.body.classList.toggle('is-scrolled',scrollY>60);updateButtons();
  async function init() {
    if(reduced.matches){hero.dataset.cinema='ready';hero.dataset.renderer='reduced';replay.hidden=true;return;}
    // A refresh always replays the film. Direct links still open their destination.
    const reload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    const initialHash = location.hash;
    const wanted = reload || !initialHash || initialHash === '#top';
    hero.dataset.renderer='loading';
    if(wanted){
      // Show the first title card immediately. A visitor may skip even before
      // image decoding or the WebGL initialization completes.
      overlay.setAttribute('aria-busy','true');
      showOpening(document.activeElement);
      updateIntro();
      prepareOpening();
    }
    try{
      await image.decode();
      if(reduced.matches){hero.dataset.renderer='reduced';replay.hidden=true;finish(true);return;}
      renderer=createRenderer();
      hero.dataset.renderer='webgl';
    }catch(error){console.warn('Cinematic opening: using the still image.',error.message);fallback();return;}
    if(wanted && !overlay.hidden && location.hash===initialHash)begin(savedFocus);
    else finish(true);
  }
  // Restoring the homepage from the back/forward cache does not run init again.
  window.addEventListener('pageshow', event => {
    if (!event.persisted || (location.hash && location.hash !== '#top')) return;
    if (intro) finish();
    begin();
  });
  init();
})();
