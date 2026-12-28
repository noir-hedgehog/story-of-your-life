const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

function entry(globals={}) {
	for (const file of ['ink','ink-entry']) {
		vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/resources/js/'+file+'.js'),'utf8'),globals);
	}
	return globals;
}

test('liquid starts in three directions and settles to only the archive pigment',()=>{
	const size=220;
	let frame;
	const ctx={
		createImageData:()=>({data:new Uint8ClampedArray(size*size*4)}),
		putImageData:image=>{frame=image.data;}
	};
	const liquid=entry().inkLiquid({getContext:()=>ctx},size);
	liquid.draw(0,0);
	assert.ok(frame.every(value=>!value));
	liquid.draw(740,0);
	const mass=[0,0,0];
	const data=new Uint8ClampedArray(size*size*4);
	for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
		const dx=(x+.5)/size-.5,dy=(y+.5)/size-.5;
		const a=Math.atan2(dy,dx);
		const j=(size*y+x)*4+3;
		mass[a< -1.6 || a>2.5 ? 0 : a<.35 ? 1 : 2]+=frame[j];
		if (Math.abs(Math.hypot(dx,dy)-.337)<.015) data[j]=x;
	}
	assert.ok(mass.every(n=>n>5000));
	liquid.land({data,width:size});
	liquid.draw(1400,.4);
	assert.ok(frame.some((v,i)=>v!==data[i]));
	liquid.draw(2320,1);
	assert.deepEqual(frame,data);
});

test('the worker receives drawing parameters without records and terminates after delivery',async()=>{
	let message,stopped=false;
	class Worker {
		postMessage(data) {
			message=data;
			this.onmessage({data:{pixels:'ready'}});
		}
		terminate() { stopped=true; }
	}
	const ink=entry({window:{Worker,OffscreenCanvas:true},Worker,setTimeout,clearTimeout});
	const result=await ink.inkStartupRaster(900,'cover',[{items:[{text:'private'}],label:'private',angle:1,profile:[1,2]}]);
	assert.equal(result.pixels,'ready');
	assert.ok(stopped);
	assert.equal(message.marks[0].angle,1);
	assert.doesNotMatch(JSON.stringify(message),/private|items|label/);
});

test('no worker or unavailable rendering falls back without blocking startup',async()=>{
	assert.equal(await entry({window:{}}).inkStartupRaster(900,'cover',[]),null);
	class Worker { constructor() { throw new Error('unsupported'); } }
	const ink=entry({window:{Worker,OffscreenCanvas:true},Worker,clearTimeout});
	assert.equal(await ink.inkStartupRaster(900,'cover',[]),null);
});

test('reduced motion reveals a ready page without creating an animation loop',()=>{
	const ink=entry({matchMedia:()=>({matches:true})});
	ink.inkMist=()=>{};
	let removed=0;
	const loader={querySelector:()=>({}),focus(){},remove(){removed++;}};
	ink.beginInkEntry(loader);
	assert.equal(removed,0);
	loader.reveal();
	assert.equal(removed,1);
});
