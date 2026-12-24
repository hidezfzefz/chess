// SPDX-License-Identifier: GPL-3.0-or-later
// Runs the Maia 1900 network with ONNX Runtime Web.
// It uses the GPU (WebGPU) when the browser and phone offer one, and the
// CPU (WASM SIMD, one thread) when they do not. The change is automatic.
import { Chess } from './chess.mjs';
import { infer, MODEL_SHA256 } from './neural.mjs';
import { search } from './search.mjs';
let ready=null,session=null,ort=null,generation=0;
const send=(id,type,value={})=>postMessage({id,type,...value});
const WASM_SHA256='fd078a39438a65660fc6c9df8d42fc886b5bf2931d6dbdd8dc51a17b1221499f';
const GPU_WASM_SHA256='ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec';
const GPU_WASM_BYTES=28747738;
const MODEL_BYTES=3483857;
const DOWNLOAD_BYTES=12297086+MODEL_BYTES; // CPU path: WASM runtime + model
const DOWNLOAD_BYTES_GPU=GPU_WASM_BYTES+MODEL_BYTES; // GPU path: WebGPU runtime + model
const RUNTIME_NAME={
  wasm:'ONNX Runtime Web 1.24.1 / WASM SIMD / 1 thread',
  webgpu:'ONNX Runtime Web 1.31.1 / WebGPU',
};
// CPU results for two fixed positions (checked against the native Lc0 reference).
// A GPU result must be close to these. If the GPU gives a different answer (bad
// driver or runtime), the worker uses the CPU instead of playing wrong moves.
const CHECK_POSITIONS=[
  {fen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',q:0.033730894327163696,wdl:[0.4895309805870056,0.05466890335083008,0.4558000862598419],top:'e2e4',topPrior:0.4420979913022776},
  {fen:'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',q:0.0907047688961029,wdl:[0.5309147834777832,0.028875136747956276,0.4402100145816803],top:'e2a6',topPrior:0.649458399704378},
];
function matchesCheck(ev,ref) {
  if (Math.abs(ev.q - ref.q) > 0.005) return false;
  if (ev.wdl.some((v, i) => Math.abs(v - ref.wdl[i]) > 0.005)) return false;
  const best = ev.priors.slice().sort((a, b) => b.prior - a.prior)[0];
  if (!best || best.uci !== ref.top) return false;
  return Math.abs(best.prior - ref.topPrior) < 0.01;
}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
async function fetchAsset(path,phase,offset,onProgress,total) {
  const response=await fetch(new URL(path,import.meta.url));
  if(!response.ok)throw new Error('LCZero '+phase+' HTTP '+response.status);
  if(!response.body){const bytes=await response.arrayBuffer();onProgress({phase,loaded:offset+bytes.byteLength,total});return bytes;}
  const reader=response.body.getReader(),chunks=[];let size=0,last=0;
  for(;;){const {done,value}=await reader.read();if(done)break;chunks.push(value);size+=value.length;
    if(performance.now()-last>=100){onProgress({phase,loaded:offset+size,total});last=performance.now();}}
  const bytes=new Uint8Array(size);let write=0;for(const chunk of chunks){bytes.set(chunk,write);write+=chunk.length;}
  onProgress({phase,loaded:offset+size,total});return bytes.buffer;
}
function historyFor(data) {
  if(Array.isArray(data.history))return data.history;
  if(!data.history?.moves)return [];
  const {startFen,moves}=data.history;
  if(!Array.isArray(moves))throw new Error('LCZero history moves must be an array');
  const board=new Chess(!startFen||startFen==='startpos'?undefined:startFen);
  const fens=[board.fen({forceEnpassantSquare:true})];
  for(const uci of moves){
    if(typeof uci!=='string'||!/^([a-h][1-8]){2}[qrbn]?$/.test(uci))throw new Error('Invalid LCZero history UCI');
    board.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci[4]});
    fens.push(board.fen({forceEnpassantSquare:true}));
  }
  // Both clients normalize EP to legal rights for equivalence; keep the
  // original FEN (including a last double push) as actual encoded root.
  const supplied=new Chess(data.fen);
  if(board.fen()!==supplied.fen())throw new Error('LCZero history does not reach requested FEN');
  fens[fens.length-1]=data.fen;
  return fens;
}

// True when this browser (or Android WebView) has WebGPU and gives us a GPU.
async function gpuAvailable() {
  try {
    if (typeof navigator === 'undefined' || !navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return !!adapter;
  } catch (error) {
    return false;
  }
}

// Load one backend ('webgpu' or 'wasm'): runtime, model, session and warmup.
// CPU uses ONNX Runtime Web 1.24.1 (pinned in the Lc0 manifest). The GPU path
// uses 1.31.1, whose WebGPU backend gives the same answers as the CPU.
async function createBackend(mode, onProgress) {
  const total = mode === 'webgpu' ? DOWNLOAD_BYTES_GPU : DOWNLOAD_BYTES;
  // The WebGPU bundle also runs the WASM ops, so it uses the asyncify runtime.
  const runtimeUrl = mode === 'webgpu' ? './runtime/ort.webgpu.min.mjs' : './runtime/ort.wasm.min.mjs';
  const runtimeFile = mode === 'webgpu' ? './runtime/ort-wasm-simd-threaded.asyncify.wasm' : './runtime/ort-wasm-simd-threaded.wasm';
  const runtimeWant = mode === 'webgpu' ? GPU_WASM_SHA256 : WASM_SHA256;
  const runtime = await import(runtimeUrl);
  runtime.env.wasm.numThreads = 1;
  runtime.env.wasm.proxy = false;
  runtime.env.wasm.wasmPaths = new URL('./runtime/', import.meta.url).href;
  onProgress({phase:'runtime',loaded:0,total});
  const runtimeBytes = await fetchAsset(runtimeFile,'runtime',0,onProgress,total);
  const runtimeDigest = await digest(runtimeBytes);
  if (runtimeDigest !== runtimeWant) throw new Error('LCZero WASM SHA-256 mismatch');
  runtime.env.wasm.wasmBinary = new Uint8Array(runtimeBytes);
  const bytes = await fetchAsset('./maia-1900.onnx','model',runtimeBytes.byteLength,onProgress,total);
  const modelDigest = await digest(bytes);
  if (modelDigest !== MODEL_SHA256) throw new Error('LCZero model SHA-256 mismatch');
  const executionProviders = mode === 'webgpu' ? ['webgpu'] : ['wasm'];
  const created = await runtime.InferenceSession.create(new Uint8Array(bytes), {executionProviders, graphOptimizationLevel:'all'});
  const warm = await infer(runtime, created, new Chess(), []); // warmup excluded from movetime
  if (!Number.isFinite(warm.q) || warm.wdl.some(v => !Number.isFinite(v)) || !warm.priors.length) {
    throw new Error('LCZero neural output is not valid');
  }
  if (mode === 'webgpu') {
    // Use the GPU only when its answers match the CPU reference.
    for (let i = 0; i < CHECK_POSITIONS.length; i++) {
      const ref = CHECK_POSITIONS[i];
      const ev = i === 0 ? warm : await infer(runtime, created, new Chess(ref.fen), []);
      if (!matchesCheck(ev, ref)) {
        try { await created.release?.(); } catch (error) { /* ignore */ }
        throw new Error('LCZero GPU result does not match the CPU result');
      }
    }
  }
  return {
    ort: runtime, session: created,
    proof: {model:'Maia 1900 / 64x6-SE',modelSha256:modelDigest,modelBytes:bytes.byteLength,provider:mode,threads:1,runtimeSha256:runtimeDigest,
      input:'INPUT_CLASSICAL_112_PLANE',policy:1858,value:'WDL',nativeUciSearch:false,search:'browser PUCT'},
  };
}

// request: 'auto' (GPU when possible), 'webgpu' (must use the GPU) or 'wasm' (CPU only).
async function prepare(onProgress=()=>{}, request='auto') {
  if(!ready) ready=(async()=>{
    const wantGpu = request === 'webgpu' || (request === 'auto' && await gpuAvailable());
    if (wantGpu) {
      try {
        const gpu = await createBackend('webgpu', onProgress);
        ort = gpu.ort; session = gpu.session;
        return gpu.proof;
      } catch (error) {
        if (request === 'webgpu') throw error;
        // The GPU did not work here. Fall back to the CPU path below.
      }
    }
    const cpu = await createBackend('wasm', onProgress);
    ort = cpu.ort; session = cpu.session;
    return cpu.proof;
  })().catch(error=>{ready=null;throw error;});
  return ready;
}
self.onmessage=async({data})=>{
  const {id,type}=data;
  if(type==='stop'){generation++;return;}
  const own=type==='analyze' ? ++generation : generation;
  try{
    const proof=await prepare(progress=>send(id,'progress',progress),data.provider||'auto');
    if(type==='prepare'){send(id,'ready',{proof});return;}
    if(type==='evaluate'){
      const evaluation=await infer(ort,session,new Chess(data.fen),historyFor(data));
      send(id,'evaluation',{evaluation:{q:evaluation.q,wdl:evaluation.wdl,priors:evaluation.priors.map(p=>({uci:p.uci,index:p.index,prior:p.prior,logit:p.logit}))},proof});return;
    }
    if(type==='analyze'){
      if(own!==generation){send(id,'cancelled');return;}
      const descriptor={id:'lc0',name:'LCZero NN / Maia 1900 / browser PUCT',version:'Maia1900 / lc0-export-0.32.1 / browser-PUCT-R8',model:proof.model,modelSha256:proof.modelSha256,runtimeSha256:proof.runtimeSha256,backend:proof.provider,source:'CSSLab/maia-chess@749204cf5979ce7f8b0412e804a4ee7c83c49ff8',nativeUciSearch:false};
      const history=historyFor(data);
      const decorate=snapshot=>({...snapshot,engine:descriptor,historyMode:history.length?'verified-explicit-history':'fen-only',proof});
      send(id,'started',{proof});
      const result=await search({...data,history,ort,session,runtime:RUNTIME_NAME[proof.provider],isStopped:()=>own!==generation,onInfo:snapshot=>send(id,'info',{snapshot:decorate(snapshot)})});
      send(id,'result',{snapshot:decorate(result)});
    }
  }catch(error){send(id,'error',{error:error.message || String(error)});}
};
