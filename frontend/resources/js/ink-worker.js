// Dedicated, short-lived worker. No archive access or animation loop.
importScripts('ink.js','story-trails.js');
self.onmessage=({data:{size,key,marks}})=>{
	const {pixels}=inkRaster(new OffscreenCanvas(size,size),size,key,marks,true);
	self.postMessage({pixels},[pixels.data.buffer]);
};
