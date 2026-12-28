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

test('ink drops form bounded, reproducible groups near the bends even for dense books',()=>{
	const {inkDrops,inkRandom}=entry();
	const bends=Array.from({length:120},(_,i)=>[i*.24,30]);
	const draw=()=>inkDrops(bends,inkRandom('book'));
	const dots=draw();
	assert.deepEqual(dots,draw());
	assert.equal(inkDrops([],inkRandom('empty')).length,0);
	assert.ok(dots.length>=27 && dots.length<=45);
	const inside=dots.filter(d=>Math.hypot(d.x,d.y)<337);
	assert.ok(inside.length>0 && inside.length<dots.length);
	assert.ok(dots.some(d=>d.opacity<.35) && dots.some(d=>d.opacity>.8));
	for (const {x,y,radius} of dots) {
		const r=Math.hypot(x,y);
		assert.ok(r>225 && r<480 && Math.abs(r-337)>20 && radius>=1 && radius<4);
		assert.ok(bends.slice(0,9).some(([a])=>Math.cos(a-Math.atan2(y,x))>.95));
	}
});

test('a stain has a non-circular edge and an off-centre ink pool',()=>{
	const {inkStamp}=entry();
	const points=new Map();
	inkStamp({x:.5,y:.5,radius:12,opacity:1,tilt:.4,stretch:1.2,phase:1,bleed:.3},1000,
		(k,a)=>points.set(k,a));
	const at=(x,y)=>points.get((500+y)*1000+500+x)||0;
	assert.notEqual(at(6,0),at(-6,0));
	assert.ok(Math.abs(at(11,0)-at(0,11))>20);
	assert.ok(at(0,0)>at(9,0));
});

test('drops grow with nearby arcs and finish before the high resolution handoff',()=>{
	const {inkLiquid,inkStamp}=entry();
	const size=160;
	let frame;
	const ctx={
		createImageData:()=>({data:new Uint8ClampedArray(size*size*4)}),
		putImageData:image=>{frame=image.data;}
	};
	const liquid=inkLiquid({getContext:()=>ctx},size);
	// One drop at each origin, one halfway around a sector and one at a join.
	const drops=[-2.60,-.69,1.40,-2.14,(-2.60-.69)/2].map(a=>({
		x:455*Math.cos(a),y:455*Math.sin(a),radius:3,opacity:.89
	}));
	const samples=drops.map(drop=>{
		let k, max=0;
		inkStamp(drop,size,(i,v)=>{ if (v>max) { k=4*i+3; max=v; } });
		return {k,end:Math.round(max)};
	});
	const blank=new Uint8ClampedArray(size*size);
	liquid.land(null,blank,drops);
	const at=spread=>{
		liquid.draw(820+1500*spread,spread);
		return samples.map(({k})=>frame[k]);
	};
	assert.deepEqual(at(0),[0,0,0,0,0]);
	const early=at(.19);
	assert.ok(early.slice(0,3).every((v,i)=>v>0 && v<samples[i].end));
	assert.deepEqual(early.slice(3),[0,0]);
	const middle=at(.47);
	assert.ok(middle[3]>0 && middle[4]===0);
	const end=samples.map(d=>d.end);
	assert.deepEqual(at(.8),end);
	assert.deepEqual(at(1),end);
	liquid.land(null,blank,[]);
	assert.deepEqual(at(1),[0,0,0,0,0]);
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

test('a catalogue return opens a fresh three-stream entry, even at the same book URL',()=>{
	let current=null, starts=0;
	const template={content:{firstElementChild:{cloneNode:()=>({
		remove(){ if (current===this) current=null; }
	})}}};
	const document={
		getElementById:id=>id==='app-loader' ? current : template,
		body:{prepend:node=>{ current=node; }}
	};
	const ink=entry({document,URLSearchParams});
	ink.beginInkEntry=()=>{starts++;};
	const path='/pages/story.html';
	const first=ink.mountInkEntry();
	assert.equal(ink.inkEntryForPage(path,undefined,true),first);
	assert.equal(starts,1);
	first.remove();
	const again=ink.inkEntryForPage(path,undefined,false);
	assert.ok(again && again!==first);
	assert.equal(starts,2);
	ink.inkEntryForPage(path,'?day=latest',false);
	assert.equal(current,null);
	ink.inkEntryForPage('/pages/gallery.html',undefined,false);
	assert.equal(starts,2);
	assert.ok(ink.inkEntryForPage(path,'?other=1',false));
	assert.equal(starts,3);
});
