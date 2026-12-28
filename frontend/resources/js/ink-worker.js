// Dedicated, short-lived worker. No archive access or animation loop.
importScripts('ink.js','story-trails.js');
self.onmessage=({data:{size,key,marks,previewSize}})=>{
	const {pixels,alpha,drops}=inkRaster(new OffscreenCanvas(size,size),size,key,marks,true,null,previewSize);
	self.postMessage({pixels,alpha,drops},alpha ? [pixels.data.buffer,alpha.buffer] : [pixels.data.buffer]);
};
