const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

process.env.TZ = 'America/New_York';
const story = { Date };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/resources/js/story.js'), 'utf8'), story);

function archive(stamps) {
	const requests = [];
	const search = async params => {
		requests.push(params);
		assert.ok(params.limit === 1 || params.limit === 97);
		const rows = stamps.filter(stamp => {
			if (params.flat) return true;
			assert.ok(params.inclusive && params.strict_start_timestamp);
			const t = Date.parse(stamp);
			return t >= +new Date(params.start_timestamp) && (!params.end_timestamp || t <= params.end_timestamp);
		}).sort((a, b) => Date.parse(a) - Date.parse(b));
		if (params.sort === 'DESC') rows.reverse();
		return {items: rows.slice(0, params.limit).map(timestamp => ({ timestamp }))};
	};
	return { search, requests };
}

test('empty and undated archives lead to distinct actions', async () => {
	assert.equal((await story.readStoryPage(archive([]).search)).undated, false);
	assert.equal((await story.readStoryPage(archive([null]).search)).undated, true);
});

test('first, last, and adjacent pages skip gaps and include both day boundaries', async () => {
	const stamps = ['2018-05-20T00:00:00-04:00', '2018-05-20T23:59:59.999-04:00', '2022-01-01T00:00:00-05:00'];
	const {search, requests} = archive(stamps);
	const latest = await story.readStoryPage(search);
	assert.equal(requests.length, 4);
	assert.equal(latest.previous, stamps[1]);
	assert.equal(latest.next, undefined);
	const first = await story.readStoryPage(search, 'first');
	assert.equal(first.previous, undefined);
	assert.equal(first.next, stamps[2]);
	assert.equal(first.items.length, 2);
	const blank = await story.readStoryPage(search, '2020-02-29');
	assert.equal(blank.items.length, 0);
	assert.equal(blank.previous, stamps[1]);
	assert.equal(blank.next, stamps[2]);
});

test('browser-local days can be 23 or 25 hours', () => {
	for (const [key, length] of [['2024-03-10', 23], ['2024-11-03', 25]]) {
		const {start, end} = story.storyDay(story.storyDate(key));
		assert.equal(end - start + 1, length * 3600000);
		assert.equal(story.storyDayKey(end), key);
	}
});

test('invalid dates do not roll forward, leap-day lookups skip non-leap years', async () => {
	assert.equal(story.storyDate('2023-02-29'), null);
	assert.equal(story.storyDate('2024-13-01'), null);
	const {search, requests} = archive(['2020-02-29T18:00:00Z','2023-03-01T16:00:00Z']);
	const hits = await story.storyAnniversaries(search, story.storyDate('2024-02-29'));
	assert.equal(requests.length, 1);
	assert.equal(hits.length, 1);
	assert.equal(story.storyDayKey(hits[0]), '2020-02-29');
});

test('same-day search is bounded to five years and ordered most recent first', async () => {
	const {search, requests} = archive(['2017-05-14T10:00:00Z', '2018-05-14T10:00:00Z', '2022-05-14T10:00:00Z']);
	const hits = await story.storyAnniversaries(search, story.storyDate('2023-05-14'));
	assert.equal(requests.length, 5);
	assert.deepEqual(Array.from(hits, story.storyDayKey), ['2022-05-14', '2018-05-14']);
});

test('a search error never becomes an empty archive', async () => {
	await assert.rejects(story.readStoryPage(async () => { throw new Error('offline'); }), /offline/);
});

test('day labels count calendar boundaries across clock changes', () => {
	const now = new Date(2024, 2, 11, 0, 1);
	assert.equal(story.storyDistance(new Date(2024, 2, 10, 23), now), '1 天前');
	assert.equal(story.storyDistance(new Date(2024, 2, 11, 23), now), '今天');
	assert.equal(story.storyDistance(new Date(2024, 2, 12), now), '1 天后');
});

test('nib lean follows the local minute even on a short day', () => {
	assert.equal(story.storyDayFraction(new Date(2024, 2, 10)), 0);
	assert.equal(story.storyDayFraction(new Date(2024, 2, 10, 12)), 0.5);
	assert.equal(story.storyDayFraction(new Date(2024, 2, 10, 23, 59, 59)), 1439 / 1440);
});

for (const file of ['ink','ink-motion']) {
	vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/resources/js/'+file+'.js'), 'utf8'), story);
}

test('the same day reproduces its strokes, with a distinct gesture for each record type', () => {
	const items = ['media','message','location','event','note'].map((classification,i) => ({
		classification, timestamp: new Date(2023,4,14,9+i), data_type:i ? 'text/plain' : 'image/jpeg'
	}));
	const marks = story.storyMarks('2023-05-14',items);
	assert.deepEqual(Array.from(marks,m => m.kind),['image','voice','path','knot','nib']);
	assert.deepEqual(story.storyMarks('2023-05-14',items),marks);
	assert.notEqual(story.storyMarks('2023-05-15',items)[0].angle,marks[0].angle);
	for (const m of marks) {
		assert.equal(story.storyStroke(marks,m.angle-2*Math.PI),m);
		assert.ok(m.pressure>0 && m.pressure<1);
	}
	assert.equal(story.storyMarks('blank',[]).length,0);
});

test('dense days retain exactly the first 96 records in contiguous groups, including ties', () => {
	const items = Array.from({length:110},(_,i) => ({timestamp:new Date(2023,4,14,0,Math.floor(i/3))}));
	const marks = story.storyMarks('dense',items);
	assert.equal(marks.length,7);
	let first=0;
	for (const mark of marks) {
		assert.equal(mark.first,first);
		assert.equal(mark.weight%3,0);
		first+=mark.weight;
	}
	assert.equal(first,96);
});

test('taps require pigment, cancelled and short drags never disclose, signed turns skip taps', () => {
	const taps=[], turns=[];
	story.matchMedia = () => ({matches:false});
	const canvas = {
		dataset:{state:'ink'}, style:{}, clientWidth:400,
		getContext:() => ({createImageData:() => ({})}),
		getBoundingClientRect:() => ({left:0,top:0,width:400,height:400})
	};
	const button = {style:{}, querySelector:()=>canvas, setPointerCapture(){}};
	const pixels = {width:400,data:new Uint8Array(400*400*4)};
	pixels.data[(200*400+340)*4+3] = 255;
	const motion = story.inkMotion(canvas,{pixels,visible:pixels});
	const pulls=[];
	motion.pull = (...args) => { if (args[2]) pulls.push(args[2]); };
	story.inkGestures(button,motion,a=>taps.push(a),next=>turns.push(next));
	const point = (x,y,type='pointerup') => ({isPrimary:true, pointerId:1, clientX:x, clientY:y, type});
	button.onpointermove(point(340,200));
	assert.equal(button.style.cursor,'pointer');
	assert.deepEqual(pulls,[], 'hover must not displace pigment');
	button.onpointerdown(point(200,200));
	button.onpointerup(point(200,200));
	button.onpointerdown(point(340,200));
	button.onpointermove(point(340,220));
	button.onpointerup(point(340,200));
	button.onpointerdown(point(340,200));
	button.onpointercancel(point(200,340,'pointercancel'));
	for (const y of [340,60]) {
		button.onpointerdown(point(340,200));
		button.onpointerup(point(200,y));
	}
	assert.deepEqual(turns,[false,true]);
	assert.deepEqual(taps,[]);
	button.onpointerdown(point(340,200));
	button.onpointerup(point(340,200));
	assert.deepEqual(taps,[0]);
});

test('reversals preserve the trajectory, cancel stale callbacks and end without a pending frame', () => {
	let now=0, draw, progress, still, generated=0;
	const reduced = {matches:false};
	const sandbox = {
		matchMedia:()=>reduced,
		performance:{now:()=>now},
		requestAnimationFrame:cb=>{ draw=cb; },
		cancelAnimationFrame:()=>{ draw=null; }
	};
	vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../frontend/resources/js/ink-motion.js'), 'utf8'), sandbox);
	sandbox.inkReading = text => text;
	sandbox.inkFlow = () => {
		generated++;
		return (_,t)=>{ progress=t; };
	};
	const canvas = {
		width:100, isConnected:true, dataset:{}, parentElement:{style:{setProperty(){}}},
		getContext:()=>({createImageData:()=>({}),putImageData:pixels=>{ still=pixels; }})
	};
	const motion = sandbox.inkMotion(canvas,{pixels:'ring',finish(){}});
	const callbacks = [];
	const advance = frames => {
		while (frames-- && draw) {
			const next = draw;
			draw = null;
			next(now+=50);
		}
	};
	motion.read('word',0,()=>callbacks.push('stale'));
	advance(14);
	const halfway = progress;
	motion.read(null,0,()=>callbacks.push('stale'));
	assert.equal(progress,halfway);
	advance(3);
	assert.ok(progress>0 && progress<halfway);
	motion.read('word',0,()=>callbacks.push('read'));
	advance(40);
	assert.equal(still,'word');
	assert.deepEqual(callbacks,['read']);
	assert.equal(generated,1);
	assert.equal(draw,null);
	motion.read(null,0);
	advance(40);
	assert.equal(still,'ring');
	assert.equal(draw,null);
	reduced.matches=true;
	motion.read('type',0);
	assert.equal(still,'type');
	assert.equal(generated,1);
	assert.equal(draw,null);
});
