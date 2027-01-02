'use strict';
(function(){
  const api=window.companiondesk;
  const cast=window.CompanionCast;
  const desktop=typeof api?.character_desktop==='function';
  const host=document.getElementById('presence-visual');
  const setup=document.getElementById('ob-progress');
  const about=document.getElementById('view-about');
  if(!host||!setup||!about||!cast)return;
  const create=(tag,cls,text)=>{
    const node=document.createElement(tag);node.className=cls;
    if(text)node.textContent=text;
    return node;
  };
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  let state={pack:'pip',owner:'dashboard'}, chosen='rin', timer, visible=false, wave=0, image=null, loaded='', gaze=0, gazeY=0;
  const localKey='companiondesk.appearance';
  const choices={rin:['Rin','Playful & curious'],kai:['Kai','Calm & candid'],pip:['Pip','Classic companion']};
  const gallery=create('section','card cast-gallery');
  const initial=create('div','cast-initial');
  gallery.id='cast-gallery';
  const time=create('input',''),dailyInfo=create('p','hint');
  const observe=create('input',''),geometrySetting=create('label','check'),geometryHelp=create('p','hint');
  geometrySetting.hidden=geometryHelp.hidden=true;
  observe.type='checkbox';
  observe.addEventListener('change',()=>send('geometry',{value:observe.checked}));
  geometrySetting.append(observe,' Use focused window edges for this session');
  const message=create('p','hint');
  message.setAttribute('role','status');
  gallery.append(create('h2','','Your companion'),create('p','hint','Switch styles anytime. Your conversations, memories and tasks stay with you.'));
  initial.append(create('h2','','Choose your companion'));
  setup.before(initial);
  (document.getElementById('appearance-h')?.parentNode || about.querySelector('.card')).before(gallery);
  const button=create('button','cast-hero');
  button.type='button';button.hidden=true;
  const stage=create('canvas','');stage.width=420;stage.height=490;
  const dot=create('span','cast-badge','•');dot.hidden=true;
  button.append(stage,dot);
  host.append(button);
  function paint(){
    clearTimeout(timer);
    if(!image||button.hidden||document.hidden||!visible)return;
    const t=performance.now()/1000;
    const reduced=motion.matches||state.paused;
    const pose=state.signal && state.signal!=='idle'?state.signal:t<wave?'wave':'idle';
    cast.draw(stage.getContext('2d'),image,loaded,{state:pose,mouth:state.mouth,reduced,gaze,gazeY},t);
    if(!reduced)timer=setTimeout(paint,pose==='idle'?95:46);
  }
  function render(){
    const id=state.pack;
    const anime=Object.hasOwn(cast.art,id);
    if(anime)host.dataset.cast=id;else delete host.dataset.cast;
    button.hidden=!anime||state.owner!=='dashboard';
    host.classList.toggle('away',anime&&button.hidden);
    if(anime){
      host.removeAttribute('aria-hidden');
      button.setAttribute('aria-label',state.badge?'Open check-in':desktop?'Talk to '+choices[id][0]:'Ask a question');
      dot.hidden=!state.badge;
      if(loaded!==id){
        loaded='';image=null;
        stage.getContext('2d').clearRect(0,0,stage.width,stage.height);
        cast.load(id).then(sheet=>{
          if(state.pack!==id)return;
          image=sheet;loaded=id;paint();
        }).catch(()=>{message.textContent='Artwork unavailable. Choose another character.';});
      }
    }
    for(const b of gallery.querySelectorAll('[data-pack]'))b.setAttribute('aria-pressed',String(b.dataset.pack===id));
    for(const input of gallery.querySelectorAll('[data-option]')){
      input.checked=Boolean(state[input.dataset.option]);
      input.disabled=(input.dataset.option==='details'&&(!state.spoken||!state.output))||
        (input.dataset.option==='spoken'&&!state.output);
    }
    if(desktop){
      if(document.activeElement!==time)time.value=state.daily||time.value||'09:00';
      dailyInfo.textContent=state.daily?'Daily at '+state.daily+' local time · '+(state.lastBrief?'Last prepared '+state.lastBrief:'Waiting for first run'):'Daily brief is off.';
      geometrySetting.hidden=geometryHelp.hidden=!state.canObserve;
      observe.checked=!!state.geometry;
      observe.disabled=!state.geometry&&(!state.wanted||state.focus||state.paused);
      geometryHelp.textContent=state.geometryError==='permission'?
        'Off. macOS Accessibility permission is missing. Enable it in Privacy & Security and retry if you want window detection.':
        state.geometryError?'Window detection stopped. You can still use Focus mode.':
        'Optional macOS Accessibility access reads only focused window bounds and fullscreen status. Hiding the character or quitting turns it off.';
      showButton.textContent=state.wanted?'Hide desktop character':'Show desktop character';
      message.textContent=state.fallback?'Character artwork failed verification. Using Pip until a valid pack is available.':state.output?'Character voice follows the selected style.':'Speech is off. Enable Read answers aloud in voice settings to allow spoken check-ins.';
    }
    if(anime)queueMicrotask(()=>host.removeAttribute('aria-hidden'));
    paint();
  }
  function accept(data){if(data?.ok&&data.pack){state=data;render();}}
  async function send(command,fields={}){
    if(!desktop){
      if(fields.pack){
        state.pack=fields.pack;
        try{localStorage.setItem(localKey,state.pack);
          if(window.Phone)window.dispatchEvent(new Event("phone-pack"));}catch{}
      }
      render();return;
    }
    try{
      const result=await api.character_desktop({command,...fields});
      if(!result?.ok)throw Error();
      accept(result.pack?result:await api.character_desktop({command:'status'}));
    }catch{message.textContent='Could not update the character. Please try again.';}
  }
  function cards(parent,first){
    const row=create('div','cast-options');
    for(const [id,[name,trait]] of Object.entries(choices)){
      if(first&&id==='pip')continue;
      const b=create('button','cast-choice');b.type='button';b.dataset.pack=id;
      const c=create('canvas','');c.width=140;c.height=164;
      if(id!=='pip'){
        cast.load(id).then(sheet=>cast.draw(c.getContext('2d'),sheet,id,{state:first?'idle':id==='rin'?'wave':'thinking',reduced:true},0))
          .catch(()=>{b.disabled=true;if(first&&chosen===id){chosen='pip';row.querySelector('[data-pack=pip]')?.click();}});
        b.append(c);
      }else {b.append(c);}
      const label=create('span','');
      label.append(create('strong','',name),create('small','',trait));
      b.append(label);
      b.setAttribute('aria-pressed',String(first?id===chosen:id===state.pack));
      b.addEventListener('click',()=>{
        if(!first)return send('select',{pack:id});
        chosen=id;
        for(const item of row.children)item.setAttribute('aria-pressed',String(item===b));
      });
      row.append(b);
    }
    parent.append(row);
  }
  cards(initial,true);cards(gallery,false);
  const skip=create('input','');skip.type='checkbox';
  const opt=create('label','check');
  opt.append(skip,' Start without a desktop character');
  if(desktop)initial.append(opt);
  const showButton=create('button','');
  showButton.type='button';
  if(desktop){
    showButton.addEventListener('click',()=>send(state.wanted?'hide':'enable'));
    gallery.append(showButton);
    for(const [key,label] of Object.entries({
      startup:'Show at app launch',roam:'Roam the desktop',focus:'Focus mode · hide and silence',
      social:'Friendly check-ins',spoken:'Speak check-ins outside quiet hours',details:'Allow personal details on speakers'
    })){
      const item=create('label','check');
      const input=create('input','');input.type='checkbox';input.dataset.option=key;
      input.addEventListener('change',()=>send('option',{key,value:input.checked}));
      item.append(input,' '+label);gallery.append(item);
    }
    const clock=create('label','field','Daily brief');
    time.type='time';time.value='09:00';
    clock.append(time);
    const approve=create('button','','Enable daily brief'),cancel=create('button','','Turn off');
    approve.type=cancel.type='button';
    approve.onclick=()=>{if(time.value)send('daily',{time:time.value});};
    cancel.onclick=()=>send('daily',{time:''});
    const actions=create('div','actions');
    actions.append(approve,cancel);
    gallery.append(message,geometrySetting,geometryHelp,clock,create('p','hint','Once a day while the companion is active, count today’s open tasks on this device. A badge waits for you after quiet hours. No messages are sent.'),actions,dailyInfo);
    api.on('character:presence',accept);
    send('status');
  }else{
    try{const key=localStorage.getItem(localKey);if(Object.hasOwn(choices,key))state.pack=key;else if(window.Phone){state.pack='rin';localStorage.setItem(localKey,'rin');}}catch{}
    render();
  }
  if (window.Phone) window.addEventListener('phone-turn', ({detail}) => {
    state.signal=detail.state;
    paint();
  });
  window.CompanionGallery={finish:()=>skip.checked?Promise.resolve():send('select',{pack:chosen,setup:true})};
  button.addEventListener('pointerenter',()=>{wave=performance.now()/1000+1.2;paint();});
  button.addEventListener('pointermove',e=>{gaze=(e.clientX-button.getBoundingClientRect().left)/button.clientWidth*2-1;gazeY=(e.clientY-button.getBoundingClientRect().top)/button.clientHeight*2-1;});
  button.addEventListener('pointerleave',()=>{gaze=gazeY=0;});
  button.addEventListener('click',()=>desktop?send('chat'):document.getElementById('ask-input').focus());
  const observer=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting;
    if(desktop)send('home',{visible});
    paint();
  });
  observer.observe(host);
  motion.addEventListener('change',paint);
  document.addEventListener('visibilitychange',paint);
  window.addEventListener('pagehide',()=>{observer.disconnect();clearTimeout(timer);});
})();
