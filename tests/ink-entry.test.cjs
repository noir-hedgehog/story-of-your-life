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

test('the travelling brush keeps a dense core and distinct folds in its translucent fringe across its seam',()=>{
	const ribbon=entry().inkRibbon();
	let core=0, fringe=0, outer=0, thin=0, ridge=0;
	for (let x=-128;x<896;x+=2) {
		core+=ribbon(x,0);
		const alpha=ribbon(x,20);
		assert.equal(alpha,ribbon(x+1024,20));
		assert.equal(ribbon(x,80),0);
		if (alpha>.01 && alpha<.5) fringe++;
		if (alpha<.01) thin++;
		if (alpha>.35) ridge++;
		outer+=ribbon(x,40);
	}
	assert.ok(core/512>.8);
	assert.ok(fringe>300 && thin>30 && ridge>5);
	assert.ok(outer/512<.01);
	assert.ok(Math.abs(ribbon(-.001,0)-ribbon(.001,0))<.003);
});

test('smoke diffuses the brush without spawning flecks or moving the dense core',()=>{
	const {inkDiffuse,inkSmoke}=entry();
	const width=128,height=64;
	const ink=new Float32Array(width*height);
	ink.fill(1,28*width,36*width);
	const spread=inkDiffuse(ink,width,height,7);
	assert.ok(Math.abs(spread.reduce((a,b)=>a+b)-8*width)<.001);
	const smoke=inkSmoke(ink,width,height,1,true);
	assert.equal(smoke(42,32,4,6),1);
	assert.ok(smoke(42,22,0,0)>0);
	assert.ok(smoke(42,22,0,6)>smoke(42,22,0,0));
	assert.equal(smoke(42,9,0,0),0);
	assert.equal(smoke(-.25,22,0,0),smoke(width-.25,22,0,0));
	const blank=inkSmoke(new Float32Array(ink.length),width,height,1);
	assert.equal(blank(42,19,4,6),0);
});

test('each fold rejoins the stroke and its hems turn around the same centre',()=>{
	const {inkFold,inkRandom,inkNoise}=entry();
	const random=inkRandom('fold');
	const fold=inkFold(random,inkNoise(random),100);
	let min=0,max=0;
	for (let j=0;j<=100;j++) {
		const a=fold(j,16,-1), b=fold(j,16,1);
		assert.ok(Math.abs((a+b)/2-fold(j,16,0))<1e-5);
		if (j===0 || j===100) assert.ok(Math.abs(a)+Math.abs(b)<1e-5);
		min=Math.min(min,a-b);
		max=Math.max(max,a-b);
	}
	assert.ok(min<0 && max>0);
});

test('ink drops stay sparse, fixed and near the selected bends even for dense books',()=>{
	const {inkDrops,inkRandom}=entry();
	const bends=Array.from({length:120},(_,i)=>[i*.24,30]);
	const draw=()=>inkDrops(bends,inkRandom('book'));
	const dots=draw();
	assert.deepEqual(dots,draw());
	assert.equal(inkDrops([],inkRandom('empty')).length,0);
	assert.ok(dots.length>=6 && dots.length<=18);
	for (const {x,y,radius} of dots) {
		const r=Math.hypot(x,y);
		assert.ok(r>380 && r<480 && radius>0 && radius<3);
		assert.ok(bends.slice(0,6).some(([a])=>Math.cos(a-Math.atan2(y,x))>.97));
	}
});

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
	const jets=frame.slice();
	liquid.land({data,width:size});
	// Even an early worker response must not leak the ring into the jets.
	liquid.draw(740,0);
	assert.deepEqual(frame,jets);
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
