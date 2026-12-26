// Explicit, offline-on-device OCR. Only fixed same-origin engine assets are fetched.
const ASSETS=new URL('./vendor/ocr/',import.meta.url);
const MAX_PIXELS=1_800_000;
const MAX_DIM=1800;
const CANCELED=()=>new DOMException('Lecture annulée.','AbortError');
export async function createLocalOcr({signal,onProgress=()=>{}}={}){
 if(typeof document==='undefined'||typeof Worker==='undefined'||typeof WebAssembly==='undefined')throw new Error('La reconnaissance locale n’est pas disponible sur cet appareil.');
 let worker=null,dead=false;
 const close=()=>{dead=true;worker?.terminate().catch(()=>{});};
 signal?.addEventListener('abort',close,{once:true});
 try {
  if(signal?.aborted)throw CANCELED();
  const {default:T}=await import(new URL('tesseract.esm.min.js',ASSETS));
  if(signal?.aborted)throw CANCELED();
  const job=T.createWorker('fra',1,{
   workerPath:new URL('worker.min.js',ASSETS).href,
   corePath:new URL('tesseract-core-lstm.wasm.js',ASSETS).href,
   langPath:ASSETS.href,workerBlobURL:false,cacheMethod:'none',gzip:true,
   logger:m=>onProgress(Math.round((m.progress||0)*100),m.status),
   errorHandler:e=>{console.warn('OCR local indisponible',String(e?.message||e).slice(0,120))}
  });
  let timeout;
  try { worker=await Promise.race([job,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Le moteur OCR n’a pas démarré dans le temps imparti.')),45000)})]); }
  catch(e){job.then(w=>w.terminate()).catch(()=>{});throw e}
  finally{clearTimeout(timeout)}
  if(dead||signal?.aborted){close();throw CANCELED()}
  await worker.setParameters({tessedit_pageseg_mode:3,user_defined_dpi:'150'});
  return {
   async read(page){
    if(dead||signal?.aborted)throw CANCELED();
    const base=page.getViewport({scale:1}),scale=Math.min(2,MAX_DIM/Math.max(base.width,base.height),Math.sqrt(MAX_PIXELS/(base.width*base.height)));
    const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    let render,timer;
    const abort=()=>render?.cancel();
    signal?.addEventListener('abort',abort,{once:true});
    try{
     render=page.render({canvasContext:canvas.getContext('2d',{alpha:false}),viewport,background:'white'});
     await render.promise;
     if(dead||signal?.aborted)throw CANCELED();
     const result=await Promise.race([worker.recognize(canvas),new Promise((_,reject)=>{timer=setTimeout(()=>{close();reject(new Error('La page est trop longue à reconnaître.'))},60000)}),new Promise((_,reject)=>{if(signal?.aborted)reject(CANCELED());else signal?.addEventListener('abort',()=>reject(CANCELED()),{once:true})})]);
     return {text:String(result.data.text||'').trim(),confidence:Number(result.data.confidence)||0};
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);canvas.width=0;canvas.height=0;}
   },
   async dispose(){signal?.removeEventListener('abort',close);dead=true;if(worker)await worker.terminate().catch(()=>{});}
  }
 }catch(e){close();signal?.removeEventListener('abort',close);throw e}
}
