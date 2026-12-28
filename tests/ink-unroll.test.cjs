const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function script(file, globals = {}) {
	vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/resources/js/'+file+'.js'),'utf8'),globals);
	return globals;
}

test('the closed curve is the complete ring and the open curve spans the screen',()=>{
	const {inkArc}=script('ink-unroll');
	for (const [w,h,side] of [[1340,700,728],[390,590,398],[844,220,229]]) {
		const start=inkArc(0,w,h,side);
		assert.equal(start.half,Math.PI);
		assert.equal(start.radius,.337*side);
		assert.ok(Math.abs(start.top+start.radius-h/2)<1e-6);
		let previous=start;
		for (let step=1;step<=100;step++) {
			const current=inkArc(step/100,w,h,side);
			assert.ok(current.half<=previous.half);
			assert.ok(current.reach>=previous.reach-1e-6);
			assert.ok(current.fade>=previous.fade);
			assert.ok(current.top>=0 && current.top+current.sag<=h);
			previous=current;
		}
		assert.equal(previous.sag,0);
		assert.equal(previous.reach,w/2);
		assert.equal(previous.fade,1);
		assert.ok(inkArc(.8,w,h,side).reach<w/2);
	}
});

test('a narrow selection keeps pigment from every quadrant and only fades the two ends',()=>{
	const {inkUnroll}=script('ink-unroll',{window:{devicePixelRatio:1},storyPressure:()=>0});
	const width=600,height=360;
	const data=new Uint8ClampedArray(4*width*width);
	// Separate tones make any cropped, repeated or mirrored angular range visible.
	for (let y=0;y<width;y++) for (let x=0;x<width;x++) {
		const dx=x+.5-width/2,dy=y+.5-width/2;
		if (Math.abs(Math.hypot(dx,dy)-.337*width)<8) {
			data[4*(y*width+x)+3]=(dx<0 ? (dy>0?60:110) : (dy>0?230:170));
		}
	}
	let result;
	const ctx={createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(4*w*h)}),
		putImageData:buffer=>{result=buffer.data.slice();}};
	const paper={clientWidth:width,clientHeight:height,style:{setProperty(){}},getContext:()=>ctx};
	const ring={getBoundingClientRect:()=>({width:340})};
	const motion=inkUnroll(paper,ring,{pixels:{width,data}},{start:.7,span:.08});
	motion.paint(1);
	const alpha=x=>result[4*(108*width+x)+3];
	assert.deepEqual([120,220,370,480].map(alpha),[60,110,170,230]);
	assert.ok(alpha(0)<alpha(45) && alpha(45)<alpha(120));
	assert.ok(alpha(599)<alpha(555) && alpha(555)<alpha(480));
	const settled=result;
	motion.paint(.4);
	motion.paint(1);
	assert.ok(settled.every((v,i)=>result[i]===v));
});

test('Songti and Allura replace old trials and subsequent choices persist',()=>{
	const cache=new Map([['story-font-zh','xing'],['story-font-en','caveat']]);
	const fonts=script('story-fonts',{localStorage:{getItem:key=>cache.get(key)}});
	assert.equal(fonts.storyFontChoice('zh'),'song');
	assert.equal(fonts.storyFontChoice('en'),'allura');
	cache.set('story-typeface-v2-zh','kai');
	assert.equal(fonts.storyFontChoice('zh'),'kai');
});
