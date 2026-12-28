// The same ordered samples drive the circular pressure field and its unrolled strip.
const storyTau = 2*Math.PI;
const storyOffset = a => ((a+Math.PI/2)%storyTau + storyTau)%storyTau;
const storyThemes = [
	['food','美食的足迹','knot',/美食|餐厅|餐馆|早餐|午餐|晚餐|早饭|午饭|晚饭|吃饭|聚餐|火锅|咖啡|甜品|面馆|菜谱|烘焙|烧烤|寿司|厨房|\b(food|dinner|lunch|breakfast|cafe|coffee|restaurant|sushi|brunch|bakery)\b/i],
	['travel','旅行的足迹','path',/旅行|旅游|旅途|旅程|出游|自驾|度假|航班|高铁|登机|机场|酒店|民宿|徒步|露营|机票|车票|列车|\b(travel|trip|flight|airport|hotel|vacation|journey|hiking|camping|boarding pass)\b/i]
];

function storyTracks(rows, typesOnly=false, tags={}) {
	const tracks = new Map();
	const seen = new Set();
	// Only join a handwritten name to an existing person when the match is unique.
	const identities=new Map();
	if (!typesOnly) for (const row of rows) for (const p of row.people || []) {
		const name=p.name?.trim();
		if (!name || !(p.id>1)) continue;
		if (!identities.has(name)) identities.set(name,p.id);
		else if (identities.get(name)!==p.id) identities.set(name,null);
	}
	for (const row of rows) {
		if (seen.has(row.id)) continue;
		seen.add(row.id);
		const hints = typesOnly ? '' : (row.hints || '').replace(/_/g,' ');
		const people = new Map();
		if (!typesOnly) for (const p of row.people || []) {
			if (p.id>1 && p.name?.trim()) people.set(p.id,p.name.trim());
		}
		const extra=typesOnly ? {} : tags[row.id] || {};
		const matched=identities.get(extra.person);
		if (matched) people.set(matched,extra.person);
		const media = /^(image|video)\//.test(row.data_type);
		const date = Date.parse(row.timestamp);
		const weight = 1 + (media ? .35 : 0) + Math.log1p(hints.length/28) +
			Math.min(2,people.size)*.55 + (!typesOnly && row.starred ? 3 : 0);
		const sample = {id:row.id, time:Number.isFinite(date) ? date : Infinity, timestamp:row.timestamp, data_type:row.data_type,
			classification:row.classification, day:Number.isFinite(date) ? storyDayKey(new Date(date)) : '', weight};
		function add(id,label,kind) {
			if (!tracks.has(id)) tracks.set(id,{id,label,kind,items:[],mass:0});
			const track = tracks.get(id);
			track.items.push(sample);
			track.mass += weight;
		}
		for (const [id,label,kind,pattern] of storyThemes) if (extra[id] || pattern.test(hints)) add(id,label,kind);
		for (const [id,name] of people) add('person-'+id,'与'+name,'voice');
		if (extra.person && !matched) add('person-local-'+extra.person,'与'+extra.person,'voice');
		if (media) add('images','影像','image');
		else if (['message','email','social'].includes(row.classification)) add('letters','往来','voice');
		else if (row.classification==='location') add('places','地点','path');
		else if (row.classification==='event') add('events','日程','knot');
		else add('days','日常','nib');
	}
	const order = ['food','travel','person','images','letters','places','events','days'];
	const rank = t => order.indexOf(t.id.split('-')[0]);
	const all = [...tracks.values()].sort((a,b)=>rank(a)-rank(b) || b.mass-a.mass || a.id.localeCompare(b.id));
	// Reserve touchable sectors. Further people remain individually selectable in the list.
	const displayed = all.filter((t,i)=>!t.id.startsWith('person-') || i<5);
	const shares = displayed.map(t=>2+Math.log1p(t.mass)**.78);
	const sum = shares.reduce((a,b)=>a+b,0);
	let start=0;
	for (let i=0;i<displayed.length;i++) {
		const t=displayed[i];
		t.start=start;
		t.span=storyTau*(.5/displayed.length+.5*shares[i]/sum);
		t.angle=start+t.span/2-Math.PI/2;
		start+=t.span;
	}
	for (const t of all) {
		t.items.sort((a,b)=>a.time-b.time || a.id-b.id);
		const days=new Map();
		for (const s of t.items) if (s.day) days.set(s.day,(days.get(s.day)||0)+1);
		// A run in a single day thickens a stroke. Unknown dates never form a fictitious day.
		const bins = new Float32Array(Math.min(t.items.length,512));
		t.items.forEach((s,i)=>{
			const bucket=Math.floor(i*bins.length/t.items.length);
			const raw=s.weight*(1+.55*Math.log(days.get(s.day)||1));
			bins[bucket]+=raw;
		});
		t.profile = bins;
		t.weight = Math.min(32,t.mass);
		t.pressure = 1-1/Math.sqrt(t.mass);
		t.lean = (inkRandom(t.id)()-.5)*1.2;
	}
	return {all,displayed,count:seen.size};
}

function storyTrackAt(tracks, angle) {
	const u=storyOffset(angle);
	return tracks.find(t=>u<t.start+t.span) || tracks.at(-1);
}

function storyPressure(t, u) {
	const p=t.profile;
	const x=Math.max(0, Math.min(p.length-1,u*p.length-.5));
	const i=Math.floor(x);
	const raw=p[i]+((p[i+1]??p[i])-p[i])*(x-i);
	// Saturating nib width. Expansion reverses the same response on the strip.
	return 1-1/(1+Math.log1p(raw)/2.5);
}

async function readStoryTracks(search,typesOnly,signal,tags) {
	const rows=[];
	const limit=512;
	for (let offset=0; !signal.aborted; offset+=limit) {
		const result=await search({flat:true,sort:'ASC',limit,offset,
			story_index:typesOnly?'types':'topics'});
		const batch=result.items || [];
		rows.push(...batch);
		if (batch.length<limit) break;
	}
	if (!signal.aborted) return storyTracks(rows,typesOnly,tags);
}
