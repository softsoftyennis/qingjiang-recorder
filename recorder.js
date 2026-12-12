'use strict';
const $=id=>document.getElementById(id), canvas=$('canvas'),ctx=canvas.getContext('2d');
const state={mode:'none',slides:[],page:-1,image:null,ss:null,cs:null,selected:'slide',rects:{slide:{x:0,y:0,w:1280,h:720},camera:{x:920,y:426,w:320,h:240}},recording:false,busy:false,importing:false,rec:null,chunks:[],ac:null,analyser:null,output:null,started:0,loadToken:0,drag:null,downloadURLs:[],wake:null};
function message(text,error=false){$('status').textContent=text;$('status').classList.toggle('error',error)}
function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
function saveLayout(){try{localStorage.setItem('qingjiang-layout',JSON.stringify({rects:state.rects,background:$('background').value,shape:$('shape').value,beauty:$('beauty').checked,mirror:$('mirror').checked}))}catch{}}
try{const s=JSON.parse(localStorage.getItem('qingjiang-layout'));if(s&&['slide','camera'].every(k=>{const r=s.rects?.[k];return r&&['x','y','w','h'].every(p=>Number.isFinite(r[p]))&&r.w>0&&r.h>0&&r.x>=0&&r.y>=0&&r.x+r.w<=1281&&r.y+r.h<=721})){state.rects=s.rects;$('background').value=s.background;$('shape').value=s.shape;$('beauty').checked=s.beauty;$('mirror').checked=s.mirror}}catch{}
function select(which){state.selected=which;$('target').value=which;updateSelection()}
function updateSelection(){const r=state.rects[state.selected],el=$('selection');el.style.display=$('locked').checked?'none':'block';el.style.left=r.x/12.8+'%';el.style.top=r.y/7.2+'%';el.style.width=r.w/12.8+'%';el.style.height=r.h/7.2+'%';$('selectionLabel').textContent=state.selected==='slide'?'课件 / 图片':'讲师人像';$('scale').value=Math.round(r.w/12.8);$('scaleValue').value=Math.round(r.w/12.8)+'%';$('scale').disabled=$('locked').checked;$('overlayPreset').disabled=$('locked').checked;$('sidePreset').disabled=$('locked').checked;$('layoutHint').textContent=$('locked').checked?'布局已锁定 · 可正常翻页':'点击画面选择对象，拖动移动，拖动右下角缩放。'}
function fitRect(r){r.w=clamp(r.w,100,1280);r.h=clamp(r.h,70,720);r.x=clamp(r.x,0,1280-r.w);r.y=clamp(r.y,0,720-r.h)}
function resize(r,width){const aspect=r.w/r.h;const max=Math.min(1280-r.x,(720-r.y)*aspect);r.w=clamp(width,Math.min(100,max),max);r.h=r.w/aspect}
$('target').onchange=()=>select($('target').value);$('locked').onchange=updateSelection;
$('scale').oninput=()=>{resize(state.rects[state.selected],+$('scale').value*12.8);updateSelection();saveLayout()};
$('overlayPreset').onclick=()=>{state.rects={slide:{x:0,y:0,w:1280,h:720},camera:{x:930,y:450,w:320,h:240}};shapeCamera();updateSelection();saveLayout()};
$('sidePreset').onclick=()=>{state.rects={slide:{x:24,y:105,w:900,h:506.25},camera:{x:950,y:245,w:306,h:229.5}};shapeCamera();updateSelection();saveLayout()};
function shapeCamera(){const r=state.rects.camera;r.h=$('shape').value==='circle'?r.w:r.w*.75;if(r.h>720){r.h=720;r.w=$('shape').value==='circle'?720:960}fitRect(r)}
$('shape').onchange=()=>{shapeCamera();updateSelection();saveLayout()};for(const id of ['beauty','mirror','background'])$(id).onchange=saveLayout;
function point(e){const b=$('stage').getBoundingClientRect();return{x:(e.clientX-b.left)/b.width*1280,y:(e.clientY-b.top)/b.height*720}}
// Use the same 1280 × 720 logical coordinates as the slide and camera.
const stage = $('stage'), laserBtn = $('laserBtn');
let laserPosition = null;
function hideLaser() {
  laserPosition = null;
  stage.classList.remove('pointing');
}
function trackLaser(e) {
  if (!e.isPrimary || laserBtn.getAttribute('aria-pressed') !== 'true' ||
      e.target === $('resizeHandle') || state.drag) {
    hideLaser();
    return;
  }
  const p = point(e);
  if (p.x < 0 || p.x > 1280 || p.y < 0 || p.y > 720) {
    hideLaser();
    return;
  }
  laserPosition = p;
  stage.classList.add('pointing');
}
laserBtn.onclick = () => {
  const enabled = laserBtn.getAttribute('aria-pressed') !== 'true';
  laserBtn.setAttribute('aria-pressed', String(enabled));
  $('laserStatus').textContent = enabled ? '开' : '关';
  if (!enabled) hideLaser();
};
stage.addEventListener('pointerenter', trackLaser);
stage.addEventListener('pointermove', trackLaser);
stage.addEventListener('pointerdown', e => {
  if ($('locked').checked) trackLaser(e);
  else hideLaser();
});
stage.addEventListener('pointerup', e => {
  if (e.pointerType === 'touch') hideLaser();
  else trackLaser(e);
});
stage.addEventListener('pointerleave', hideLaser);
stage.addEventListener('pointercancel', hideLaser);
window.addEventListener('blur', hideLaser);
window.addEventListener('resize', hideLaser);
window.addEventListener('scroll', hideLaser);
document.addEventListener('visibilitychange', hideLaser);

function drawLaser() {
  if (!laserPosition || state.drag) return;
  const {x, y} = laserPosition;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 38, 62, 0.20)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, 6, 0, Math.PI * 2);
  ctx.fillStyle = '#ff183b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}
function inside(p,r){return p.x>=r.x&&p.y>=r.y&&p.x<=r.x+r.w&&p.y<=r.y+r.h}
$('stage').onpointerdown=e=>{if($('locked').checked)return;let p=point(e),resizing=e.target===$('resizeHandle');if(!resizing){if(inside(p,state.rects.camera))select('camera');else if(inside(p,state.rects.slide))select('slide');else return}const r=state.rects[state.selected];state.drag={p,r:{...r},resizing};$('stage').setPointerCapture(e.pointerId);e.preventDefault()};
$('stage').onpointermove=e=>{if(!state.drag)return;const p=point(e),d=state.drag,r=state.rects[state.selected];if(d.resizing){Object.assign(r,d.r);resize(r,d.r.w+p.x-d.p.x)}else{r.x=clamp(d.r.x+p.x-d.p.x,0,1280-r.w);r.y=clamp(d.r.y+p.y-d.p.y,0,720-r.h)}updateSelection()};
function endDrag(){if(state.drag)saveLayout();state.drag=null}$('stage').onpointerup=endDrag;$('stage').onpointercancel=endDrag;
function drawFit(source,r,cover=false){const sw=source.videoWidth||source.naturalWidth,sh=source.videoHeight||source.naturalHeight;if(!sw||!sh)return;const scale=cover?Math.max(r.w/sw,r.h/sh):Math.min(r.w/sw,r.h/sh);const w=sw*scale,h=sh*scale;ctx.drawImage(source,r.x+(r.w-w)/2,r.y+(r.h-h)/2,w,h)}
function placeholder(r,title,detail){ctx.fillStyle='#243246';ctx.fillRect(r.x,r.y,r.w,r.h);ctx.textAlign='center';ctx.fillStyle='#c4d1e6';ctx.font=`${Math.min(28,r.w/12)}px sans-serif`;ctx.fillText(title,r.x+r.w/2,r.y+r.h/2-8);ctx.fillStyle='#7f94b2';ctx.font=`${Math.min(16,r.w/20)}px sans-serif`;ctx.fillText(detail,r.x+r.w/2,r.y+r.h/2+25)}
function draw(){ctx.setTransform(canvas.width/1280,0,0,canvas.height/720,0,0);ctx.fillStyle=$('background').value;ctx.fillRect(0,0,1280,720);const s=state.rects.slide,r=state.rects.camera;if(state.mode==='screen'&&$('screen').videoWidth)drawFit($('screen'),s);else if(state.image)drawFit(state.image,s);else placeholder(s,'导入你的课件','PPT / PDF / 图片');ctx.save();ctx.beginPath();if($('shape').value==='circle')ctx.arc(r.x+r.w/2,r.y+r.h/2,r.w/2,0,Math.PI*2);else ctx.roundRect(r.x,r.y,r.w,r.h,16);ctx.clip();if(state.cs&&$('cam').videoWidth){if($('mirror').checked){ctx.translate(2*r.x+r.w,0);ctx.scale(-1,1)}ctx.filter=$('beauty').checked?'brightness(1.09) contrast(.96) saturate(1.06) blur(0.7px)':'none';drawFit($('cam'),r,true)}else placeholder(r,'讲师人像','开启摄像头');ctx.restore();
  // Draw last, outside the camera clip and mirror transform, into the captured canvas.
  drawLaser();
  if(state.analyser){const data=new Uint8Array(state.analyser.fftSize);state.analyser.getByteTimeDomainData(data);let sum=0;for(const v of data)sum+=(v-128)**2;$('audioMeter').value=Math.min(1,Math.sqrt(sum/data.length)/40)}if(state.recording){const secs=Math.floor((performance.now()-state.started)/1000);$('timer').textContent=String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0')}requestAnimationFrame(draw)}
function stopStream(stream){stream?.getTracks().forEach(t=>t.stop())}
async function attach(id,stream){const v=$(id);v.srcObject=stream;await v.play();if(!v.videoWidth)await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('视频未启动，请检查设备权限')),10000);v.onloadeddata=()=>{clearTimeout(t);resolve()}})}
async function audioSetup(){if(!state.ac||state.ac.state==='closed')state.ac=new AudioContext();await state.ac.resume();if(state.monitor)state.monitor.disconnect();state.monitor=state.ac.createMediaStreamSource(state.cs);state.analyser=state.ac.createAnalyser();state.analyser.fftSize=256;state.monitor.connect(state.analyser)}
$('camBtn').onclick=async()=>{let stream;try{stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio:{echoCancellation:true,noiseSuppression:true}});await attach('cam',stream);stopStream(state.cs);state.cs=stream;await audioSetup();for(const track of stream.getTracks())track.onended=()=>{message('摄像头或麦克风连接中断，请重新开启',true);if(state.recording)stopRecording()};$('camBtn').textContent='重新选择摄像头与麦克风';message('摄像头已就绪。可调整布局、试翻页，再开始录制。')}catch(e){if(stream!==state.cs)stopStream(stream);message('无法开启摄像头或麦克风：'+e.message,true)}};
function clearSlides(){for(const s of state.slides)if(s.url.startsWith('blob:'))URL.revokeObjectURL(s.url);state.slides=[];state.image=null;state.page=-1}
function paging(){const n=state.slides.length;$('pageCount').textContent=n?`${state.page+1} / ${n}`:'0 / 0';$('prevBtn').disabled=state.page<=0;$('nextBtn').disabled=state.page>=n-1;[...$('thumbs').children].forEach((el,i)=>el.classList.toggle('active',i===state.page))}
function thumbs(){const box=$('thumbs');box.replaceChildren();state.slides.forEach((s,i)=>{const b=document.createElement('button');b.className='thumb';b.title=s.name||`第 ${i+1} 页`;const image=document.createElement('img');image.src=s.url;image.loading='lazy';const label=document.createElement('span');label.textContent=`${i+1}`;b.append(image,label);b.onclick=()=>showPage(i);box.append(b)});paging()}
async function showPage(i){if(i<0||i>=state.slides.length)return;const token=++state.loadToken;try{const img=new Image();img.src=state.slides[i].url;await img.decode();if(token!==state.loadToken)return;state.image=img;state.page=i;paging();const thumb=$('thumbs').children[i],strip=$('thumbs');if(thumb){const x=thumb.offsetLeft-strip.offsetLeft;if(x<strip.scrollLeft)strip.scrollLeft=x;else if(x+thumb.offsetWidth>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=x+thumb.offsetWidth-strip.clientWidth}}catch(e){message('这一页无法读取，请重新导入文件',true)}}
async function useSlides(slides,name){stopStream(state.ss);state.ss=null;clearSlides();state.mode='slides';state.slides=slides;thumbs();await showPage(0);$('sourceName').textContent=name+` · ${slides.length} 页`;message('导入完成。调整布局后开始录制，录制中也可翻页。')}
function controls(){const blocked=state.recording||state.busy||state.importing;for(const id of ['pptBtn','imagesBtn','screenBtn','camBtn','quality','compression','compressBtn'])$(id).disabled=blocked;$('startBtn').disabled=blocked;$('stopBtn').disabled=!state.recording}
$('pptBtn').onclick=()=>$('pptFile').click();$('imagesBtn').onclick=()=>$('imageFiles').click();
$('pptFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;state.importing=true;controls();message('正在本机转换课件，大文件可能需要一两分钟…');try{if(file.size>150*1024*1024)throw Error('课件不能超过 150 MB');const ext=file.name.split('.').pop().toLowerCase();const r=await fetch('/import?ext='+encodeURIComponent(ext),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file});const data=await r.json();if(!r.ok)throw Error(data.error||'导入失败');await useSlides(data.slides.map(url=>({url})),file.name)}catch(error){message(error.message,true)}finally{state.importing=false;controls();e.target.value=''}};
$('imageFiles').onchange=async e=>{const files=[...e.target.files].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));if(!files.length)return;state.importing=true;controls();const slides=[];try{if(files.length>300)throw Error('每次最多导入 300 张图片');for(const f of files){const url=URL.createObjectURL(f);slides.push({url,name:f.name});const img=new Image();img.src=url;await img.decode()}await useSlides(slides,files.length===1?files[0].name:'图片课件')}catch(error){slides.forEach(s=>URL.revokeObjectURL(s.url));message('图片导入失败，请使用 PNG、JPG 或 WebP 图片：'+error.message,true)}finally{state.importing=false;controls();e.target.value=''}};
$('screenBtn').onclick=async()=>{let stream;try{stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:30},audio:true});await attach('screen',stream);stopStream(state.ss);clearSlides();state.ss=stream;state.mode='screen';thumbs();$('sourceName').textContent='正在分享窗口';stream.getVideoTracks()[0].onended=()=>{if(state.recording)stopRecording();message('窗口分享已结束',true)};message('窗口已连接。请保持录制器预览可见，以保证画面持续更新。')}catch(error){if(stream!==state.ss)stopStream(stream);message(error.message,true)}};
$('prevBtn').onclick=()=>showPage(state.page-1);$('nextBtn').onclick=()=>showPage(state.page+1);document.addEventListener('keydown',e=>{if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||e.ctrlKey||e.metaKey)return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();showPage(state.page+(e.key==='ArrowRight'?1:-1))}});
$('fullscreenBtn').onclick=()=>{document.body.classList.toggle('focus');$('fullscreenBtn').textContent=document.body.classList.contains('focus')?'返回排版面板':'放大工作台'};
function addDownload(blob,name,label){const url=URL.createObjectURL(blob);state.downloadURLs.push(url);const a=document.createElement('a');a.href=url;a.download=name;a.textContent=label;$('downloads').append(a);return a}
async function exportVideo(blob,profile=$('compression').value){state.busy=true;controls();message('正在本机压缩并生成 MP4，请保持页面打开；长视频需要一些时间…');try{const response=await fetch('/convert?profile='+encodeURIComponent(profile),{method:'POST',headers:{'Content-Type':blob.type},body:blob});if(!response.ok){let detail='转换服务返回 '+response.status;try{detail=(await response.json()).error||detail}catch{}throw Error(detail)}const mp4=await response.blob();addDownload(mp4,'轻讲-'+new Date().toISOString().replace(/[:.]/g,'-')+'.mp4','下载 MP4 / 再次下载').click();message('MP4 已生成：'+(mp4.size/1000000).toFixed(1)+' MB。可在浏览器下载列表中查看。')}catch(e){message('MP4 转换失败。原始录像已保留，请下载备份或重试：'+e.message,true);addDownload(blob,'轻讲-原始录像.'+(blob.type.includes('mp4')?'mp4':blob.type.includes('quicktime')?'mov':'webm'),'下载原始录像备份');const retry=document.createElement('button');retry.textContent='重试生成 MP4';retry.onclick=()=>{retry.remove();exportVideo(blob,profile)};$('downloads').append(retry)}finally{state.busy=false;controls()}}
function stopRecording(){if(!state.recording)return;state.recording=false;state.busy=true;controls();state.rec.stop();$('liveBadge').textContent='正在生成影片';$('liveBadge').classList.remove('recording')}
$('startBtn').onclick=async()=>{state.busy=true;controls();try{if(!(state.mode==='slides'&&state.image)&&!(state.mode==='screen'&&state.ss?.getVideoTracks()[0]?.readyState==='live'))throw Error('请先导入课件、图片，或分享一个窗口');if(!state.cs?.getVideoTracks().some(t=>t.readyState==='live')||!state.cs?.getAudioTracks().some(t=>t.readyState==='live'))throw Error('请先开启摄像头与麦克风');if(!window.MediaRecorder)throw Error('请使用 Chrome 打开录制器');canvas.width=+$('quality').value;canvas.height=canvas.width*9/16;await state.ac.resume();const dest=state.ac.createMediaStreamDestination(),sources=[];for(const stream of [state.cs,state.mode==='screen'?state.ss:null])if(stream?.getAudioTracks().length){const source=state.ac.createMediaStreamSource(stream);source.connect(dest);sources.push(source)}const capture=canvas.captureStream(25);const stream=new MediaStream([...capture.getVideoTracks(),...dest.stream.getAudioTracks()]);state.output=stream;const mime=['video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus','video/webm'].find(m=>MediaRecorder.isTypeSupported(m));if(!mime)throw Error('浏览器不支持录像，请使用 Chrome');const rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:canvas.width===1920?4000000:2500000,audioBitsPerSecond:128000});state.rec=rec;state.chunks=[];rec.ondataavailable=e=>{if(e.data.size)state.chunks.push(e.data)};rec.onerror=e=>{message('录制出错：'+e.error?.message,true);if(state.recording)stopRecording()};rec.onstop=async()=>{state.recording=false;stopStream(state.output);sources.forEach(s=>s.disconnect());dest.disconnect();try{await state.wake?.release()}catch{}state.wake=null;const blob=new Blob(state.chunks,{type:mime});state.chunks=[];if(blob.size)await exportVideo(blob);else{state.busy=false;controls();message('录像为空，请检查预览后重试',true)}$('liveBadge').textContent='排版预览'};for(const u of state.downloadURLs)URL.revokeObjectURL(u);state.downloadURLs=[];$('downloads').replaceChildren();$('locked').checked=true;updateSelection();rec.start(1000);state.started=performance.now();state.recording=true;try{state.wake=await navigator.wakeLock?.request('screen')}catch{}$('liveBadge').textContent='● 正在录制';$('liveBadge').classList.add('recording');message('正在录制。可用 ← → 翻页。开启讲解光标后，在预览区移动鼠标即可指示重点。')}catch(e){stopStream(state.output);message(e.message,true)}finally{state.busy=false;controls()}};
$('stopBtn').onclick=stopRecording;
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state.recording)message('请返回此页，浏览器隐藏页面可能导致视频画面暂停。',true)});
window.addEventListener('beforeunload',e=>{if(state.recording||state.busy){e.preventDefault();e.returnValue=''}});
$('compression').onchange=()=>{const hints={compact:'省空间：约 10 MB / 分钟，静态课件通常更小。PPT 小字较多时可选 1080p。',balanced:'均衡：约 19 MB / 分钟，适合较多人物动作或动画。',clear:'高清：约 31 MB / 分钟，适合优先保留画面细节。'};$('sizeHint').textContent=hints[$('compression').value]};
$('compressBtn').onclick=()=>$('compressFile').click();
$('compressFile').onchange=async e=>{const file=e.target.files[0];if(!file)return;try{if(file.size>=2000000000)throw Error('单个视频请控制在 2 GB 以内，可先拆分后压缩');await exportVideo(file)}catch(error){message(error.message,true)}finally{e.target.value=''}};
updateSelection();draw();
