// Dedicated, short-lived worker. No archive access or animation loop.
importScripts('ink.js','story-trails.js');
self.onmessage=({data:{size,key,marks,previewSize}})=>{
	const {pixels}=inkRaster(new OffscreenCanvas(size,size),size,key,marks,true);
	const alpha=previewSize ? inkEntryAlpha(pixels,previewSize) : null;
	self.postMessage({pixels,alpha},alpha ? [pixels.data.buffer,alpha.buffer] : [pixels.data.buffer]);
};
