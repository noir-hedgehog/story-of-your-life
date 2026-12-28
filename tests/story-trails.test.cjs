const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const story = { Date };
for (const file of ['ink','story','story-trails']) {
	vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../frontend/resources/js/'+file+'.js'),'utf8'),story);
}
const entry = {id:1, hints:'在旅行的最后一晚吃火锅', classification:'event', timestamp:'2026-01-01T03:00:00Z',
	people:[{id:1,name:'自己'},{id:2,name:'阿遥'},{id:2,name:'阿遥'}]};

test('one moment participates in several tracks without duplicating a person or the owner',()=>{
	const book=story.storyTracks([entry,entry]);
	assert.deepEqual(Array.from(book.all,t=>t.id),['food','travel','person-2','events']);
	assert.equal(book.count,1);
	for (const t of book.all) assert.equal(t.items.length,1);
});

test('a missing date stays missing and sorts after the dated photographs',()=>{
	const rows=[undefined,'1970-01-01T00:00:00Z','1963-01-01T00:00:00Z',undefined]
		.map((timestamp,id)=>({id,timestamp,data_type:'image/jpeg'}));
	const book=story.storyTracks(rows);
	assert.equal(book.all.length,1);
	assert.deepEqual(Array.from(book.all[0].items,s=>s.id),[2,1,0,3]);
	assert.equal(book.all[0].items.at(-1).day,'');
});

test('private mode ignores text, people and local annotations',()=>{
	const tags={1:{travel:true,person:'另一个人'}};
	const book=story.storyTracks([entry],true,tags);
	assert.deepEqual(Array.from(book.all,t=>t.label),['日程']);
	assert.doesNotMatch(JSON.stringify(book),/旅行|阿遥|另一个人|火锅/);
	const image=story.storyTracks([{id:1,data_type:'image/png'}],false,tags);
	assert.deepEqual(Array.from(image.all,t=>t.label),['旅行的足迹','与另一个人','影像']);
});

test('compressed pressure grows with density, description and stars, but has a finite bound',()=>{
	const pressure=rows=>story.storyPressure(story.storyTracks(rows).all.at(-1),.5);
	const plain={...entry,people:[],hints:''};
	assert.ok(pressure([entry])>pressure([plain]));
	assert.ok(pressure([{...entry,starred:true}])>pressure([entry]));
	const run=Array.from({length:3000},(_,i)=>({...plain,id:i}));
	assert.ok(pressure(run)>pressure([plain]));
	assert.ok(pressure(run)<1);
	assert.equal(story.storyTracks(run).all[0].items.length,3000);
});

test('all angular sectors are reachable across the seam, with secondary people in the list',()=>{
	const people=Array.from({length:20},(_,i)=>({id:2+i,name:'人'+i}));
	const model=story.storyTracks([{...entry,people}]);
	assert.equal(model.all.length,23);
	assert.ok(model.displayed.length<model.all.length);
	for (const t of model.displayed) for(const angle of [t.angle,t.angle+2*Math.PI,t.angle-2*Math.PI]) {
		assert.equal(story.storyTrackAt(model.displayed,angle),t);
	}
	assert.ok(Math.abs(model.displayed.reduce((sum,t)=>sum+t.span,0)-2*Math.PI)<1e-10);
});

test('pages cover more than 512 entries, and aborting navigation stops further queries',async()=>{
	const seen=[];
	const signal={aborted:false};
	const search=async params=>{
		seen.push(params.offset);
		assert.equal(params.story_index,'topics');
		assert.equal(params.flat,true);
		return {items:Array.from({length:Math.min(params.limit,1010-params.offset)},(_,i)=>({id:i+params.offset}))};
	};
	assert.equal((await story.readStoryTracks(search,false,signal)).count,1010);
	assert.deepEqual(seen,[0,512]);
	await story.readStoryTracks(async p=>{signal.aborted=true;return search(p);},false,signal);
	assert.deepEqual(seen,[0,512,0]);
});

test('handwritten names join a unique person without conflating namesakes',()=>{
	const extra={id:3,data_type:'image/png'};
	const tags={3:{person:'阿遥'}};
	const joined=story.storyTracks([extra,entry],false,tags);
	assert.equal(joined.all.find(t=>t.id==='person-2').items.length,2);
	const split=story.storyTracks([extra,entry,{id:5,people:[{id:5,name:'阿遥'}]}],false,tags);
	assert.equal(split.all.filter(t=>t.id.startsWith('person-')).length,3);
});
