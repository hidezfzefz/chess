'use strict';

// Adds the processor to the Lc0 engine note: "Lc0 is ready (GPU)" when the
// engine runs on WebGPU, or "Lc0 is ready (CPU)" when it runs on WASM.
// Loaded after app.js. It wraps lc0.adapter (to keep the proof that
// adapter.prepare returns) and renderEngineNote (to add the word GPU or CPU).

(function () {
  let proof = null;
  let adapter = lc0.adapter;

  Object.defineProperty(lc0, 'adapter', {
    configurable: true,
    get() {
      return adapter;
    },
    set(value) {
      adapter = value || null;
      proof = null;
      if (adapter && typeof adapter.prepare === 'function') {
        const prepare = adapter.prepare.bind(adapter);
        adapter.prepare = async (args) => {
          const result = await prepare(args);
          proof = result || null;
          return result;
        };
      }
    },
  });

  const baseRenderEngineNote = renderEngineNote;
  renderEngineNote = function () {
    baseRenderEngineNote();
    if (mode === 'lc0' && lc0.status === 'ready') {
      const gpu = !!(proof && proof.provider === 'webgpu');
      engineNote.textContent = 'Lc0 is ready (' + (gpu ? 'GPU' : 'CPU') + ')';
    }
  };
})();
