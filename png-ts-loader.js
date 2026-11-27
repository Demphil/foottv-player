(function (root) {
  'use strict';
  let decoded = 0;
  function extractTransportStream(rgb) {
    if (rgb.byteLength < 568) throw new Error('Invalid HD media container.');
    const length = new DataView(rgb.buffer, rgb.byteOffset, rgb.byteLength).getUint32(0, false);
    if (!length || length % 188 || length > rgb.byteLength - 4) throw new Error('Invalid HD media length.');
    for (let offset = 4; offset < Math.min(4 + length, 4 + 188 * 3); offset += 188) {
      if (rgb[offset] !== 0x47) throw new Error('Invalid HD transport stream.');
    }
    return rgb.slice(4, 4 + length).buffer;
  }
  async function decodeFragment(data) {
    const bytes = new Uint8Array(data);
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!signature.every((value, index) => bytes[index] === value)) return data;
    if (bytes.length < 33) throw new Error('Invalid HD PNG header.');
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const declaredWidth = header.getUint32(16, false), declaredHeight = header.getUint32(20, false);
    if (!declaredWidth || !declaredHeight || declaredWidth * declaredHeight > 4194304) throw new Error('HD media container exceeds its pixel limit.');
    const blob = new Blob([data], { type: 'image/png' });
    let image, objectUrl;
    try {
      if (typeof createImageBitmap === 'function') {
        image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      } else {
        objectUrl = URL.createObjectURL(blob);
        image = await new Promise((resolve, reject) => {
          const element = new Image(); element.onload = () => resolve(element);
          element.onerror = () => reject(new Error('Cannot decode HD media container.')); element.src = objectUrl;
        });
      }
      const width = image.width, height = image.height;
      if (!width || !height || width * height > 4194304) throw new Error('HD media container exceeds its pixel limit.');
      const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, width, height).data;
      const rgb = new Uint8Array(width * height * 3);
      for (let input = 0, output = 0; input < pixels.length; input += 4) {
        rgb[output++] = pixels[input]; rgb[output++] = pixels[input + 1]; rgb[output++] = pixels[input + 2];
      }
      const transport = extractTransportStream(rgb);
      decoded++; canvas.width = 0; canvas.height = 0;
      return transport;
    } finally {
      image?.close?.();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    }
  }
  function fragmentLoader(BaseLoader) {
    return class extends BaseLoader {
      constructor(...args) { super(...args); this.generation = 0; }
      load(context, config, callbacks) {
        const generation = ++this.generation;
        return super.load(context, config, { ...callbacks, onSuccess: async (response, stats, loadContext, networkDetails) => {
          try {
            response.data = await decodeFragment(response.data);
            if (generation === this.generation) callbacks.onSuccess(response, stats, loadContext, networkDetails);
          } catch (error) {
            if (generation === this.generation) callbacks.onError({ code: 0, text: error.message }, loadContext, networkDetails, stats);
          }
        } });
      }
      abort() { this.generation++; return super.abort(); }
      destroy() { this.generation++; return super.destroy(); }
    };
  }
  root.HdPngTs = Object.freeze({ extractTransportStream, decodeFragment, fragmentLoader, get decoded() { return decoded; } });
})(window);
