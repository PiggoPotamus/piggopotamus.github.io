import {formatItem,exportExtension} from './item-format.js?v=20261212.3';
const runtimeURL='https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';
let runtime,job=0;
const post=message=>postMessage({...message,job});
async function load(){
 if(!runtime)runtime=(async()=>{
  post({type:'progress',value:.02,message:'Loading conversion tools (first use can take a moment)…'});
  const sources=Promise.all([['schem_to_commands.py',"Couldn't load the schematic converter."],['schematic_formats.py',"Couldn't load schematic format support."],['schem_ops.py',"Couldn't load the schematic optimiser."],['schematic_web.py',"Couldn't load the file-size splitter."]].map(async([name,problem])=>{const response=await fetch(new URL('./'+name+'?v=20261212.3',import.meta.url));if(!response.ok)throw Error(problem);return [name,await response.text()];}));
  sources.catch(()=>{});
  const {loadPyodide}=await import(runtimeURL+'pyodide.mjs');
  const py=await loadPyodide({indexURL:runtimeURL});
  for(const [name,text] of await sources)py.FS.writeFile('/home/pyodide/'+name,text);
  py.setStdout({batched:text=>post({type:'log',text})});
  py.setStderr({batched:text=>{const notice=/^NOTICE: (.*)/.exec(text);if(notice)post({type:'notice',text:notice[1]});const warn=/^WARN: ?(.*)/.exec(text);if(warn)post({type:'warn',text:warn[1]});const match=/\[(\d)\/5\]/.exec(text);if(match)post({type:'progress',value:.1+(+match[1]-1)*.17,message:text});post({type:'log',text});}});
  py.runPython('import json, schematic_web');
  return py;
 })().catch(error=>{runtime=null;throw error;});
 return runtime;
}
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(()=>run(data));};
async function run(data){
 let inputPath;job=data.job;
 try{
  const py=await load();
  if(/\.schematic$/i.test(data.file.name)&&!py.FS.analyzePath('/home/pyodide/legacy-states.json').exists){const states=await fetch(new URL('./legacy-states.json?v=20261212.3',import.meta.url));if(!states.ok)throw Error("Couldn't load support for older schematics.");py.FS.writeFile('/home/pyodide/legacy-states.json',await states.text());}
  for(const name of py.FS.readdir('/home/pyodide'))if(/^result.*\.txt$/.test(name))py.FS.unlink('/home/pyodide/'+name);
  inputPath=data.args[0];py.FS.writeFile(inputPath,new Uint8Array(await data.file.arrayBuffer()));
  py.globals.set('browser_args_json',JSON.stringify(data.args));py.globals.set('browser_max_bytes',data.maxBytes||0);py.globals.set('browser_format',raw=>formatItem(String(raw),data.syntax||'client'));py.globals.set('browser_file_key',String(data.fileKey||''));
  const code=await py.runPythonAsync(`schematic_web.convert(json.loads(browser_args_json), browser_max_bytes, browser_format, browser_file_key)`);
  if(code!==0)throw Error('Conversion failed. Open Conversion details to see why.');
  const files=py.FS.readdir('/home/pyodide').filter(name=>/^result.*\.txt$/.test(name)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).map(name=>({name:name.replace(/\.txt$/,exportExtension(data.syntax)),text:py.FS.readFile('/home/pyodide/'+name,{encoding:'utf8'})}));
  if(!files.length)throw Error("The converter didn't make an output file.");
  post({type:'done',files});
 }catch(error){post({type:'error',message:error.message||String(error)});}
 finally{if(runtime){try{const py=await runtime;if(inputPath)py.FS.unlink(inputPath);for(const name of py.FS.readdir('/home/pyodide'))if(/^result.*\.txt$/.test(name))py.FS.unlink('/home/pyodide/'+name);}catch{}}}
}
