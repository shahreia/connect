/* CONNECT — Vanilla JavaScript color-link puzzle. No libraries or server needed. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const palette = ['#ff779e','#f6c86f','#61e2b6','#8d96ff','#69d6f5','#d895ff','#ff9a67'];
  const modeInfo = {
    classic:{title:'Classic',description:'Connect the dots. Find your flow.',tag:'MAKE EVERY CONNECTION'},
    time:{title:'Time Attack',description:'Think quickly. Beat the clock.',tag:'BEAT THE CLOCK'},
    moves:{title:'Move Limit',description:'Every move counts.',tag:'THINK BEFORE YOU TRACE'},
    zen:{title:'Zen Mode',description:'Breathe in. Connect out.',tag:'NO PRESSURE, JUST FLOW'},
    obstacles:{title:'Obstacles',description:'Find a path around the blocks.',tag:'THE PATH LESS TRAVELED'}
  };
  const TOTAL_LEVELS = 12;
  const state = {
    screen:'welcome',mode:'classic',level:0,puzzle:null,paths:{},active:null,
    dragging:false,paused:false,ended:false,seconds:0,remaining:0,
    score:0,hints:0,hintColor:null,undoStack:[],sound:true,timer:null,
    hintTimeout:null, audio:null,toastTimeout:null
  };
  let saved = {completed:{},best:0};
  try { saved = {...saved,...JSON.parse(localStorage.getItem('connect-progress-v1')||'{}')}; } catch(e) {}
  try { state.sound = localStorage.getItem('connect-sound-v1') !== 'off'; } catch(e) {}
  function store(){ try{localStorage.setItem('connect-progress-v1',JSON.stringify(saved));}catch(e){} }
  const posKey=(x,y)=>`${x},${y}`;
  const same=(a,b)=>a && b && a.x===b.x && a.y===b.y;
  const adjacent=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y)===1;
  const rand=(seed)=>{let v=seed>>>0;return()=>{v=(Math.imul(1664525,v)+1013904223)>>>0;return v/4294967296;};};

  /* Each generated board is guaranteed solvable: partition a single continuous
     serpentine route into disjoint colorful paths covering every open cell. */
  function makePuzzle(mode,level){
    const obstacle=mode==='obstacles';
    const n=obstacle ? (level<4?5:level<8?6:7) : (level<4?5:level<8?6:7);
    const blocked=new Set();
    if(obstacle){
      // Bottom-right cutout leaves a perfectly tileable irregular route.
      for(let y=n-2;y<n;y++)for(let x=(n%2===0?n-2:0);x<(n%2===0?n:2);x++)blocked.add(posKey(x,y));
    }
    let route=[];
    for(let y=0;y<n;y++){
      const xs=[];for(let x=0;x<n;x++)if(!blocked.has(posKey(x,y)))xs.push(x);
      if(y%2===1)xs.reverse();
      xs.forEach(x=>route.push({x,y}));
    }
    const rng=rand((level+1)*834927+mode.length*9973);
    const count=Math.min(7,n===5?4:n===6?5:6);
    const lengths=Array(count).fill(3);let left=route.length-count*3;
    while(left>0){const i=Math.floor(rng()*count);lengths[i]++;left--;}
    // Randomly mirror the board, flip vertically, or rotate axes.
    const flipX=rng()>.5, flipY=rng()>.5, swap=rng()>.5;
    route=route.map(p=>{
      let x=flipX?n-1-p.x:p.x,y=flipY?n-1-p.y:p.y;
      return swap?{x:y,y:x}:{x,y};
    });
    const transformedBlocked=new Set([...blocked].map(k=>{
      let [x,y]=k.split(',').map(Number);x=flipX?n-1-x:x;y=flipY?n-1-y:y;
      return swap?posKey(y,x):posKey(x,y);
    }));
    const paths=[];let index=0;
    for(let i=0;i<count;i++){
      const solution=route.slice(index,index+lengths[i]);index+=lengths[i];
      paths.push({id:i, color:palette[i],a:solution[0],b:solution[solution.length-1],solution});
    }
    return {n,blocked:transformedBlocked,pairs:paths,open:n*n-transformedBlocked.size};
  }

  function showScreen(name){
    ['welcome','modes','game'].forEach(x=>$(x+'Screen').classList.toggle('hidden',x!==name));
    state.screen=name;
    window.scrollTo(0,0);
  }
  function sound(freq=580,duration=.055,type='sine'){
    if(!state.sound)return;
    try{
      state.audio ||= new (window.AudioContext||window.webkitAudioContext)();
      if(state.audio.state==='suspended')state.audio.resume();
      const osc=state.audio.createOscillator(),gain=state.audio.createGain();
      osc.type=type;osc.frequency.setValueAtTime(freq,state.audio.currentTime);
      gain.gain.setValueAtTime(.038,state.audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(.0001,state.audio.currentTime+duration);
      osc.connect(gain);gain.connect(state.audio.destination);osc.start();osc.stop(state.audio.currentTime+duration);
    }catch(e){}
  }
  function toast(message){
    const el=$('toast');el.textContent=message;el.classList.add('show');
    clearTimeout(state.toastTimeout);state.toastTimeout=setTimeout(()=>el.classList.remove('show'),2300);
  }
  function hideModal(){$('dialog').classList.add('hidden');}
  function showModal({icon='✦',title,text,buttons=[]}){
    $('modalIcon').textContent=icon;$('modalTitle').textContent=title;$('modalText').textContent=text;
    const actions=$('modalActions');actions.replaceChildren();
    buttons.forEach(b=>{const btn=document.createElement('button');btn.className='button '+(b.primary?'primary':'secondary');btn.textContent=b.label;btn.addEventListener('click',()=>{hideModal();b.action?.();});actions.append(btn);});
    $('dialog').classList.remove('hidden');
  }
  function openModes(){stopTimer();state.paused=false;state.dragging=false;state.active=null;hideModal();showScreen('modes');}
  function startMode(mode,level=0){
    state.mode=mode;state.level=level;showScreen('game');loadLevel();
  }
  function drawLevels(){
    const grid=$('levelGrid');grid.replaceChildren();
    for(let i=0;i<TOTAL_LEVELS;i++){
      const b=document.createElement('button');b.className='level-btn'+(i===state.level?' active':'')+(saved.completed?.[state.mode]?.includes(i)?' complete':'');
      b.textContent=String(i+1).padStart(2,'0');b.title=`Level ${i+1}`;
      b.addEventListener('click',()=>{if(i!==state.level)startMode(state.mode,i);});grid.append(b);
    }
    $('levelCount').textContent=`${String(state.level+1).padStart(2,'0')} / ${TOTAL_LEVELS}`;
  }
  function timerAllowed(){return state.screen==='game'&&!state.paused&&!state.ended;}
  function stopTimer(){if(state.timer){clearInterval(state.timer);state.timer=null;}}
  function startTimer(){
    stopTimer();state.timer=setInterval(()=>{
      if(!timerAllowed())return;
      if(state.mode==='time'){
        state.remaining=Math.max(0,state.remaining-1);
        if(state.remaining===0){lose('Time is up!','The clock ran out. Try that level again.');return;}
      }else state.seconds++;
      updateStats();
    },1000);
  }
  function formatTime(s){return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;}
  function loadLevel(){
    stopTimer();clearTimeout(state.hintTimeout);state.puzzle=makePuzzle(state.mode,state.level);
    state.paths={};state.active=null;state.dragging=false;state.paused=false;state.ended=false;
    state.seconds=0;state.remaining=state.level<4?90:state.level<8?120:150;
    state.score=0;state.hints=state.mode==='zen'?Infinity:3;state.hintColor=null;state.undoStack=[];
    const info=modeInfo[state.mode];$('gameModeName').textContent=info.title;
    $('gameModeDescription').textContent=info.description;
    $('levelLabel').textContent=`${info.tag}  /  LEVEL ${String(state.level+1).padStart(2,'0')}`;
    $('gameTitle').innerHTML='Make the connection<span>.</span>';
    $('boardOverlay').classList.add('hidden');$('pauseButton').textContent='Ⅱ';
    drawLevels();buildBoard();updateStats();startTimer();
  }
  function buildBoard(){
    const {n,pairs,blocked}=state.puzzle,board=$('board');board.replaceChildren();
    board.style.setProperty('--n',n);board.dataset.n=String(n);
    const ends=new Map();pairs.forEach(p=>{ends.set(posKey(p.a.x,p.a.y),p);ends.set(posKey(p.b.x,p.b.y),p);});
    for(let y=0;y<n;y++)for(let x=0;x<n;x++){
      const cell=document.createElement('div');cell.className='cell';cell.dataset.x=x;cell.dataset.y=y;
      if(blocked.has(posKey(x,y)))cell.classList.add('blocked');
      if(ends.has(posKey(x,y))){
        const p=ends.get(posKey(x,y));cell.classList.add('endpoint-cell');
        const dot=document.createElement('div');dot.className='endpoint';dot.style.setProperty('--dot',p.color);cell.append(dot);
        cell.setAttribute('aria-label',`Color ${p.id+1} endpoint, column ${x+1}, row ${y+1}`);
      }
      board.append(cell);
    }
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.id='pathsSVG';svg.classList.add('path-layer');svg.setAttribute('viewBox',`0 0 ${n*100} ${n*100}`);svg.setAttribute('preserveAspectRatio','none');
    svg.style.width='100%';svg.style.height='100%';board.append(svg);drawPaths();
  }
  function pathD(points){return points.map((p,i)=>`${i===0?'M':'L'} ${p.x*100+50} ${p.y*100+50}`).join(' ');}
  function makeSVGPath(points,color,active=false,hint=false){
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',pathD(points));path.setAttribute('stroke',color);
    path.setAttribute('stroke-width',hint?'22':active?'21':'23');
    if(hint){path.setAttribute('stroke-dasharray','5 17');path.setAttribute('opacity','.43');}
    else if(active){path.setAttribute('opacity','.8');}
    return path;
  }
  function drawPaths(){
    const svg=$('pathsSVG');if(!svg)return;svg.replaceChildren();
    state.puzzle.pairs.forEach(p=>{
      if(state.paths[p.id])svg.append(makeSVGPath(state.paths[p.id],p.color));
      if(state.hintColor===p.id&&!state.paths[p.id])svg.append(makeSVGPath(p.solution,p.color,false,true));
    });
    if(state.active){const p=state.puzzle.pairs[state.active.id];svg.append(makeSVGPath(state.active.points,p.color,true));}
  }
  function pointFromEvent(e){
    const r=$('board').getBoundingClientRect(),n=state.puzzle.n;
    const x=Math.floor((e.clientX-r.left)/r.width*n),y=Math.floor((e.clientY-r.top)/r.height*n);
    return (x>=0&&x<n&&y>=0&&y<n)?{x,y}:null;
  }
  function endpointAt(pt){if(!pt)return null;return state.puzzle.pairs.find(p=>same(pt,p.a)||same(pt,p.b));}
  function occupied(pt,excludeId){return Object.entries(state.paths).some(([id,route])=>Number(id)!==excludeId&&route.some(q=>same(q,pt)));}
  function moveCount(){return Object.values(state.paths).reduce((v,p)=>v+p.length-1,0)+(state.active?state.active.points.length-1:0);}
  function moveBudget(){return state.puzzle.open-state.puzzle.pairs.length+3;}
  function beginAt(pt){
    if(!pt||state.puzzle.blocked.has(posKey(pt.x,pt.y))||!timerAllowed())return;
    const pair=endpointAt(pt);
    if(pair){
      if(state.paths[pair.id]){ const old=state.paths[pair.id];state.score=Math.max(0,state.score-(100+Math.max(0,old.length-2)*10));delete state.paths[pair.id];state.undoStack=state.undoStack.filter(id=>id!==pair.id); }
      state.active={id:pair.id,points:[pt]};
      sound(450,.04);drawPaths();updateStats();return;
    }
    // A player may continue a partial route by clicking its final cell.
    if(state.active&&same(pt,state.active.points.at(-1)))return;
    if(state.active)extendTo(pt);
  }
  function extendTo(pt){
    if(!state.active||!pt||!timerAllowed())return;
    const {id,points}=state.active,prev=points.at(-1);
    if(same(prev,pt)||!adjacent(prev,pt))return;
    if(state.puzzle.blocked.has(posKey(pt.x,pt.y))||occupied(pt,id))return;
    const pair=state.puzzle.pairs[id];
    const endpoint=endpointAt(pt);
    if(endpoint&&endpoint.id!==id)return;
    const earlier=points.findIndex(p=>same(p,pt));
    if(earlier!==-1){state.active.points=points.slice(0,earlier+1);drawPaths();updateStats();return;}
    if(endpoint&&same(pt,points[0]))return;
    if(state.mode==='moves'&&moveCount()>=moveBudget()){
      toast('Move limit reached. Undo or restart to try another route.');return;
    }
    points.push(pt);sound(320+Math.min(points.length*18,270),.022);
    if(endpoint){
      state.paths[id]=points.slice();state.undoStack.push(id);state.active=null;
      state.score+=100+Math.max(0,points.length-2)*10;
      sound(710,.13);setTimeout(()=>sound(910,.14),90);
      if(checkWin())return;
    }
    drawPaths();updateStats();
  }
  function checkWin(){
    const {pairs,open}=state.puzzle;
    if(Object.keys(state.paths).length!==pairs.length)return false;
    const covered=new Set();Object.values(state.paths).forEach(path=>path.forEach(p=>covered.add(posKey(p.x,p.y))));
    if(covered.size!==open){toast('Every open square must be filled to win!');return false;}
    state.ended=true;stopTimer();state.dragging=false;
    const bonus=state.mode==='time'?state.remaining*5:state.mode==='moves'?(moveBudget()-moveCount())*30:Math.max(0,150-state.seconds)*2;
    state.score+=Math.max(0,bonus);
    saved.best=Math.max(saved.best||0,state.score);
    saved.completed ||= {};saved.completed[state.mode] ||= [];
    if(!saved.completed[state.mode].includes(state.level))saved.completed[state.mode].push(state.level);
    store();updateStats();drawLevels();
    sound(650,.18);setTimeout(()=>sound(810,.18),150);setTimeout(()=>sound(1000,.3),300);
    setTimeout(()=>showModal({icon:'🏆',title:state.level===TOTAL_LEVELS-1?'You mastered Connect!':'Beautifully connected!',text:`Level ${state.level+1} complete · ${state.score.toLocaleString()} points · ${formatTime(state.seconds)} played.`,buttons:[{label:'Replay level',action:()=>loadLevel()},{label:state.level===TOTAL_LEVELS-1?'Choose a mode':'Next level →',primary:true,action:()=>state.level===TOTAL_LEVELS-1?openModes():startMode(state.mode,state.level+1)}]}),420);
    return true;
  }
  function lose(title,text){state.ended=true;state.dragging=false;stopTimer();
    sound(210,.26,'triangle');showModal({icon:'◷',title,text,buttons:[{label:'All modes',action:openModes},{label:'Try again ↗',primary:true,action:loadLevel}]});
  }
  function updateStats(){
    const solved=Object.keys(state.paths).length,pairs=state.puzzle.pairs.length;
    $('connectionsStat').textContent=`${solved} / ${pairs}`;
    $('scoreStat').textContent=state.score.toLocaleString();
    const isTime=state.mode==='time',isMoves=state.mode==='moves';
    $('secondaryStatLabel').textContent=isMoves?'MOVES LEFT':isTime?'TIME LEFT':'TIME';
    $('secondaryStat').textContent=isMoves?String(Math.max(0,moveBudget()-moveCount())):formatTime(isTime?state.remaining:state.seconds);
    $('secondaryStat').style.color=isTime&&state.remaining<=20?'var(--pink)':'var(--text)';
    const covered=new Set();Object.values(state.paths).forEach(path=>path.forEach(p=>covered.add(posKey(p.x,p.y))));
    if(state.active)state.active.points.forEach(p=>covered.add(posKey(p.x,p.y)));
    const percent=Math.round(covered.size/state.puzzle.open*100);
    $('progressPercent').textContent=`${percent}%`;$('progressFill').style.width=percent+'%';
    $('progressSubtext').textContent=`${solved} of ${pairs} connections made.`;
    $('hintsRemaining').textContent=state.hints===Infinity?'∞':`(${state.hints})`;
    $('undoButton').disabled=!state.active&&state.undoStack.length===0;
    $('hintButton').disabled=state.hints===0||state.ended;
  }
  function undo(){
    if(!timerAllowed())return;
    if(state.active){state.active=null;drawPaths();updateStats();return;}
    const id=state.undoStack.pop();if(id===undefined)return;
    const p=state.paths[id];if(!p)return;delete state.paths[id];state.score=Math.max(0,state.score-(100+Math.max(0,p.length-2)*10));
    sound(270,.06);drawPaths();updateStats();
  }
  function hint(){
    if(!timerAllowed())return;
    if(state.hints===0){toast('No hints left on this level.');return;}
    const missing=state.puzzle.pairs.find(p=>!state.paths[p.id]);
    if(!missing){toast('All pairs are connected. Try filling the empty cells!');return;}
    if(state.hints!==Infinity)state.hints--;
    state.hintColor=missing.id;drawPaths();updateStats();
    toast(`Follow the dotted ${['pink','yellow','green','purple','blue','lavender'][missing.id]||'colored'} route.`);
    clearTimeout(state.hintTimeout);state.hintTimeout=setTimeout(()=>{state.hintColor=null;drawPaths();},2800);
  }
  function pause(){
    if(state.screen!=='game'||state.ended)return;
    state.paused=!state.paused;state.dragging=false;
    $('pauseButton').textContent=state.paused?'▶':'Ⅱ';
    if(state.paused){
      showModal({icon:'Ⅱ',title:'Taking a breather?',text:'Your puzzle is paused. The timer will not run until you return.',buttons:[{label:'All modes',action:openModes},{label:'Resume game →',primary:true,action:()=>{state.paused=false;$('pauseButton').textContent='Ⅱ';}}]});
    }else hideModal();
  }
  function how(){
    showModal({icon:'◈',title:'How to play Connect',text:'Press or click a colored dot, then drag through neighboring squares to its matching dot. Lines cannot cross each other or blocked cells. Connect every pair AND cover every open square to win. Use a hint if you get stuck!',buttons:[{label:'Got it!',primary:true,action:()=>{}}]});
  }

  $('playButton').addEventListener('click',()=>showScreen('modes'));
  $('howButton').addEventListener('click',how);
  $('brandButton').addEventListener('click',()=>{stopTimer();hideModal();showScreen('welcome');});
  $('modesBack').addEventListener('click',()=>showScreen('welcome'));
  $('exitButton').addEventListener('click',openModes);
  document.querySelectorAll('[data-mode]').forEach(b=>b.addEventListener('click',()=>startMode(b.dataset.mode)));
  $('restartButton').addEventListener('click',()=>{if(state.screen==='game')loadLevel();});
  $('hintButton').addEventListener('click',hint);
  $('undoButton').addEventListener('click',undo);
  $('pauseButton').addEventListener('click',pause);
  $('soundButton').addEventListener('click',()=>{
    state.sound=!state.sound;$('soundButton').style.color=state.sound?'var(--text)':'var(--pink)';
    $('soundButton').title=state.sound?'Mute sound':'Enable sound';
    try{localStorage.setItem('connect-sound-v1',state.sound?'on':'off');}catch(e){}
    if(state.sound)sound(800,.13);toast(state.sound?'Sound enabled':'Sound muted');
  });
  $('soundButton').style.color=state.sound?'var(--text)':'var(--pink)';
  $('fullscreenButton').addEventListener('click',async()=>{
    try{if(!document.fullscreenElement)await document.documentElement.requestFullscreen();else await document.exitFullscreen();}
    catch(e){toast('Fullscreen is unavailable in this browser.');}
  });
  const board=$('board');
  board.addEventListener('pointerdown',e=>{
    if(!timerAllowed()||e.button>0)return;
    const point=pointFromEvent(e);if(!point)return;
    e.preventDefault();board.setPointerCapture?.(e.pointerId);
    if(state.active&&!endpointAt(point))extendTo(point);
    else beginAt(point);
    state.dragging=true;
  });
  board.addEventListener('pointermove',e=>{
    if(!state.dragging||!state.active)return;
    const pt=pointFromEvent(e);if(pt)extendTo(pt);
  });
  board.addEventListener('pointerup',e=>{
    if(!state.dragging)return;
    if(state.active){const pt=pointFromEvent(e);if(pt)extendTo(pt);}
    state.dragging=false;
  });
  board.addEventListener('pointercancel',()=>{state.dragging=false;});
  board.addEventListener('contextmenu',e=>e.preventDefault());
  document.addEventListener('keydown',e=>{
    if(state.screen!=='game'||e.ctrlKey||e.metaKey||e.altKey)return;
    const k=e.key.toLowerCase();
    if(k==='escape'||k==='p'){e.preventDefault();pause();}
    if(!timerAllowed())return;
    if(k==='h')hint();if(k==='r')loadLevel();if(k==='z')undo();
  });
  showScreen('welcome');
})();
