import {copyText,saveBlob} from './downloads.js?v=20261212.3';
import {createDatapack,syncRecipient} from './datapack.js?v=20261212.3';
import {exportFilename,exportExtension,formatItem} from './item-format.js?v=20261212.3';
import {argsFor} from './schematic-options.js?v=20261212.3';
const $=s=>document.querySelector(s),form=$('#schemSettings');
let file=null,worker=null,busy=false,files=[],floor=0,started=0,elapsedTimer=null;
function progress(value,message){floor=Math.max(floor,value);$('#schemProgress').value=floor;$('#schemPercent').textContent=Math.round(floor*100)+'%';$('#schemStatus').textContent=message;}
function setBusy(value){if(elapsedTimer)clearInterval(elapsedTimer);elapsedTimer=null;if(value){$('#schemElapsed').textContent='0.0 s';started=performance.now();elapsedTimer=setInterval(()=>$('#schemElapsed').textContent=((performance.now()-started)/1000).toFixed(1)+' s',100);}else if(busy)$('#schemElapsed').textContent=((performance.now()-started)/1000).toFixed(1)+' s';busy=value;$('#schemConvert').disabled=value||!file;$('#schemCancel').hidden=!value;$('#schemDrop').disabled=value;for(const control of form.elements)if(!control.classList.contains('help'))control.disabled=value;}
function error(message){$('#schemError').textContent=message;$('#schemError').hidden=!message;}
function notify(text){$('#schemNotice').textContent=text;$('#schemNotice').hidden=!text;}
let overLimit='';
function clear(){files=[];overLimit='';notify('');$('#schemFiles').replaceChildren();error('');}
function choose(chosen){if(busy||!chosen)return;if(!/\.(?:schem|litematic|schematic)$/i.test(chosen.name)||chosen.size>100*1024*1024){error('Choose a .schem, .litematic or .schematic file under 100 MB.');return;}file=chosen;clear();floor=0;$('#schemElapsed').textContent='0.0 s';progress(0,'Ready to convert');$('#schemName').textContent=chosen.name;$('#schemLog').textContent='';setBusy(false);startEarly();}
function download(output){saveBlob(new Blob([output.text],{type:'text/plain;charset=utf-8'}),exportFilename(file.name.replace(/\.(?:schem|litematic|schematic)$/i,'')+'_'+output.name.replace(/\.[^.]+$/,''),output.name.endsWith('.mcfunction')?'datapack':output.name.endsWith('.snbt')?'snbt':'client'));}
async function downloadPack(button){
 if(!form.reportValidity())return;
 const currentFiles=files,currentFile=file,recipient=form.elements.recipient.value;button.disabled=true;
 try{const zip=await createDatapack(currentFiles.map(f=>f.text),recipient);if(files!==currentFiles||file!==currentFile||form.elements.recipient.value!==recipient)return;saveBlob(new Blob([zip],{type:'application/zip'}),exportFilename(file.name.replace(/\.(?:schem|litematic|schematic)$/i,'')+'-schematic','datapack').replace(/\.mcfunction$/,'.zip'));}catch(e){error(e.message);}finally{button.disabled=false;}
}
function showFiles(){
 $('#schemFiles').replaceChildren();
 if(files.length>1){const note=document.createElement('p');note.className='schem-parts-note';note.textContent=`This schematic is split into ${files.length} items. In game, place them all in any order, but put the last one where you want the schematic.`;$('#schemFiles').append(note);}
 if(form.elements.syntax.value==='datapack'){
  const row=document.createElement('div');row.className='schem-output';const label=document.createElement('span');label.textContent=files.length+' item'+(files.length===1?'':'s')+' · For '+(form.elements.recipient.value||'your Minecraft username')+', once';const button=document.createElement('button');button.className='primary';button.textContent='Download datapack .zip';button.onclick=()=>downloadPack(button);row.append(label,button);$('#schemFiles').append(row);return;
 }
 for(const output of files){
  const row=document.createElement('div');row.className='schem-output';const label=document.createElement('span');label.textContent=output.name+' · '+(new TextEncoder().encode(output.text).length/1000).toFixed(1)+' KB';
  const copy=document.createElement('button');copy.className='primary';copy.textContent=output.name.endsWith('.snbt')?'Copy SNBT':'Copy command';copy.onclick=async()=>{try{if(await copyText(output.text))copy.textContent='Copied';}catch{error('Copying didn\'t work. Download the file instead.');}};
  const save=document.createElement('button');save.textContent='Download '+output.name.slice(output.name.lastIndexOf('.'));save.onclick=()=>download(output);row.append(label,copy,save);$('#schemFiles').append(row);
 }
}
let jobs=0,shownJob=0,early=null,earlyTimer=null,behind=null;
function handle(data){if(data.type==='progress')progress(data.value,data.message);else if(data.type==='log'){const log=$('#schemLog');log.textContent=(log.textContent+'\n'+data.text).slice(-60000);log.scrollTop=log.scrollHeight;}else if(data.type==='notice')notify(data.text);else if(data.type==='warn')overLimit=data.text;else if(data.type==='done'){notify(overLimit);files=data.files;progress(1,'Complete');setBusy(false);showFiles();if(quickAgain){quickAgain=false;quickConvert();}}else if(data.type==='error'){error(data.message);progress(floor,'Failed');setBusy(false);}}
function getWorker(){if(worker)return worker;worker=new Worker(new URL('./schematic-worker.js?v=20261212.3',import.meta.url),{type:'module'});worker.onmessage=({data})=>{if(data.job===shownJob)handle(data);else if(early&&data.job===early.id){early.messages.push(data);if(data.type==='done'||data.type==='error')early.finished=true;}else if(behind&&data.job===behind.id&&(data.type==='progress'||data.type==='log'))handle(data);};worker.onerror=()=>{early=null;error('The converter couldn\'t load. Check your connection and try again.');progress(floor,'Failed');setBusy(false);worker?.terminate();worker=null;};return worker;}
function request(){const settings=Object.fromEntries(new FormData(form)),message={file,fileKey:[file.name,file.size,file.lastModified].join('|'),args:argsFor(settings,file.name),syntax:settings.syntax,maxBytes:Number(settings.maxSizeKB||0)*1000};return {message,key:JSON.stringify([message.fileKey,message.args,message.syntax,message.maxBytes])};}
function startEarly(){clearTimeout(earlyTimer);earlyTimer=setTimeout(()=>{if(busy||!file||!form.checkValidity())return;const {message,key}=request();if(early?.key===key)return;early={id:++jobs,key,messages:[]};try{getWorker().postMessage({...message,job:early.id});}catch{early=null;}},600);}
$('#schemDrop').onclick=()=>$('#schemFile').click();$('#schemFile').onchange=e=>{choose(e.target.files[0]);e.target.value='';};$('#schemDrop').ondragover=e=>e.preventDefault();$('#schemDrop').ondrop=e=>{e.preventDefault();choose(e.dataTransfer.files[0]);};
function sizeWarning(){$('#schemSizeWarn').hidden=!(Number(form.elements.maxSizeKB.value)>8100);}
const QUICK=new Set(['name','author','description','credit','boundsBlock','thickness','maxSizeKB']);
let quickTimer=null,quickAgain=false;
function quickConvert(){clearTimeout(quickTimer);quickTimer=setTimeout(()=>{if(busy){quickAgain=true;return;}if(file&&form.checkValidity())convert('Updating the item…');},400);}
form.onsubmit=e=>e.preventDefault();form.oninput=e=>{
 sizeWarning();
 syncRecipient(form,$('#recipientField'));
 if(e.target.name==='recipient'&&files.length){showFiles();return;}
 if(QUICK.has(e.target.name)){if(files.length)quickConvert();return;}
 if(e.target.name==='syntax'&&files.length){
  try{
   const syntax=form.elements.syntax.value,next=files.map(output=>({name:output.name.replace(/\.[^.]+$/,exportExtension(syntax)),text:formatItem(output.text,syntax)+'\n'})),limit=Number(form.elements.maxSizeKB.value)*1000;
   if(!limit||next.every(output=>new TextEncoder().encode(output.text).length<=limit)){files=next;error('');showFiles();progress(1,'Output format updated');return;}
   clear();progress(floor,'This format needs smaller parts. Press Convert again.');return;
  }catch(err){clear();error(err.message);return;}
 }
 if(!QUICK.has(e.target.name)&&e.target.name!=='syntax'&&e.target.name!=='recipient')startEarly();
 if(!files.length)return;
 clear();progress(floor,'Settings changed. Convert again.');
};
function convert(text='Preparing…'){clearTimeout(earlyTimer);clear();floor=0;$('#schemLog').textContent='';progress(.01,text);let job;try{job=request();}catch(e){error(e.message);return;}const {message,key}=job;setBusy(true);try{if(early?.key===key){shownJob=early.id;const done=early.messages;early=null;for(const data of done)handle(data);return;}behind=early&&!early.finished?early:null;if(behind)for(const data of behind.messages)if(data.type==='progress'||data.type==='log')handle(data);early=null;shownJob=++jobs;getWorker().postMessage({...message,job:shownJob});}catch(e){error(e.message);setBusy(false);}}
$('#schemConvert').onclick=()=>{if(busy||!file||!form.reportValidity())return;quickAgain=false;clearTimeout(quickTimer);convert();};
$('#schemCancel').onclick=()=>{worker?.terminate();worker=null;early=behind=null;setBusy(false);progress(floor,'Cancelled');};window.addEventListener('beforeunload',()=>worker?.terminate());

syncRecipient(form,$('#recipientField'));

$('#schemReset').onclick=()=>{if(busy)return;form.reset();sizeWarning();clear();floor=0;syncRecipient(form,$('#recipientField'));progress(0,file?'Settings reset. Press Convert when ready.':'Settings reset. Choose a schematic.');$('#schemElapsed').textContent='0.0 s';};
