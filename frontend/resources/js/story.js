// The book uses the browser's calendar, just like the timeline date picker.
// Step by calendar days (not 24 hours) so DST changes don't lose records.
function storyDay(date) {
	const start = new Date(date);
	start.setHours(0, 0, 0, 0);
	const end = new Date(start);
	end.setHours(23, 59, 59, 999);
	return { start, end };
}

function storyDayKey(date) {
	const pad = n => String(n).padStart(2, '0');
	return String(date.getFullYear()).padStart(4, '0') + '-' + pad(date.getMonth()+1) + '-' + pad(date.getDate());
}

function storyDate(key) {
	if (!/^\d{4}-\d\d-\d\d$/.test(key)) return null;
	const date = new Date(key + 'T12:00:00');
	return storyDayKey(date) === key ? date : null;
}

const storyLimit = 96;

async function readStoryPage(search, key) {
	// Exclude undated items even when sorting oldest first (SQLite NULLs sort first).
	const base = { strict_start_timestamp: true, start_timestamp: '0001-01-01T00:00:00Z', inclusive: true };
	async function edge(params) {
		const result = await search({ ...base, limit: 1, ...params });
		return result.items?.[0]?.timestamp;
	}
	let date = storyDate(key);
	if (!date) {
		const stamp = await edge({ sort: key === 'first' ? 'ASC' : 'DESC' });
		if (!stamp) {
			const result = await search({ flat: true, limit: 1 });
			return { undated: !!result.items?.length };
		}
		date = new Date(stamp);
	}
	const { start, end } = storyDay(date);
	const [day, previous, next] = await Promise.all([
		search({ ...base, start_timestamp: start, end_timestamp: end, sort: 'ASC', limit: storyLimit+1 }),
		edge({ sort: 'DESC', end_timestamp: new Date(start.getTime()-1) }),
		edge({ sort: 'ASC', start_timestamp: new Date(end.getTime()+1) })
	]);
	return { start, previous, next, items: day.items || [] };
}

// Only run on demand. Limit each lookup to a single matching record, and
// skip non-leap years instead of rolling February 29 over into March.
async function storyAnniversaries(search, start) {
	const dates = [];
	for (let back = 1; back <= 5; back++) {
		const date = new Date(start);
		date.setFullYear(start.getFullYear() - back);
		if (date.getMonth() === start.getMonth() && date.getFullYear() > 0) dates.push(date);
	}
	const hits = await Promise.all(dates.map(async date => {
		const { start, end } = storyDay(date);
		const result = await search({ start_timestamp: start, end_timestamp: end, inclusive: true, strict_start_timestamp: true, limit: 1 });
		return result.items?.length ? date : null;
	}));
	return hits.filter(Boolean);
}

function storyDistance(day, now = new Date()) {
	// Count local calendar boundaries, including days spanning a clock change.
	const ordinal = d => {
		const utc = new Date(0);
		utc.setUTCFullYear(d.getFullYear(), d.getMonth(), d.getDate());
		return utc.getTime() / 86400000;
	};
	const distance = ordinal(now) - ordinal(day);
	if (!distance) return '今天';
	return Math.abs(distance).toLocaleString('zh-CN') + (distance > 0 ? ' 天前' : ' 天后');
}

function storyDayFraction(date) {
	return (date.getHours() * 60 + date.getMinutes()) / 1440;
}

// Keep neighbouring records together, including runs with the same timestamp.
// The largest gaps separate strokes. Hours influence the nib, not its position.
function storyMarks(key, items) {
	const clips = items.slice(0,storyLimit);
	const gaps = clips.slice(1).map((item,i) => ({
		index: i+1, gap: new Date(item.timestamp) - new Date(clips[i].timestamp)
	}));
	const cuts = gaps.filter(g => g.gap > 0).sort((a,b) => b.gap-a.gap).slice(0,6)
		.map(g => g.index).sort((a,b) => a-b);
	if (!clips.length) return [];
	const random = inkRandom(key);
	const phase = random()*Math.PI*2;
	const starts = [0,...cuts];
	return starts.map((first,i) => {
		const item = clips[first];
		const fraction = storyDayFraction(new Date(item.timestamp));
		const kind = /^(image|video)\//.test(item.data_type) ? 'image' :
			({message:'voice', email:'voice', social:'voice', location:'path', event:'knot'})[item.classification] || 'nib';
		return {
			first, weight:(starts[i+1] ?? clips.length)-first, kind,
			angle: phase + (i+(random()-.5)*.38)*2*Math.PI/starts.length,
			pressure: .28+.65*random(), lean:(fraction-.5)*1.45
		};
	});
}

function storyStroke(marks, angle) {
	// Cosine is continuous across the seam at ±π.
	return marks.reduce((best,m) => Math.cos(angle-m.angle) > Math.cos(angle-best.angle) ? m : best);
}

async function renderStory() {
	const root = document.querySelector('.story');
	root.dispose?.();
	const find = selector => root.querySelector(selector);
	const repo = tlz.openRepos[0].instance_id;
	const key = new URLSearchParams(location.search).get('day');
	const search = params => app.SearchItems({repo,...params});
	if (key===null) return renderBook(root,repo,search);
	const stage = find('.story-stage');
	const guide = find('#story-guide');
	const title = find('#story-title');
	const ink = find('.ink');
	const catalog = find('#story-catalog');
	const calendar = find('#story-calendar');
	const preview = find('#story-preview');
	const wheel = find('.ink-wheel');
	const actions = find('#story-actions');
	const back = find('.translation .back-day');
	const focus = find('#story-focus');
	const reading = find('#reading');
	const selected = find('#story-selected');
	const prev = find('#story-prev'), next = find('#story-next');
	const keys = new AbortController();
	let page, marks, motion, stamp, hint, origin, current = 0, turning = false;
	let mode = 'face', privateMode = load('story-type-only') === true;
	root.dispose = () => {
		keys.abort();
		motion?.dispose();
		selected.replaceChildren();
	};
	storyFonts(root,()=>{ if (mode==='focus') readClip(current,origin,true); });
	inkMist(find('.mist'));
	actions.replaceChildren();
	delete root.dataset.empty;

	function action(href, label) {
		const link = document.createElement('a');
		link.href = href;
		link.textContent = label;
		actions.append(link);
	}
	function show(name) {
		mode = root.dataset.mode = name;
		const open = name === 'focus';
		const panel = name === 'index' || name === 'dates';
		find('#story-dates').hidden = name !== 'dates';
		find('#story-index').hidden = name !== 'index';
		stage.hidden = find('.translation').hidden = panel;
		catalog.setAttribute('aria-expanded',name === 'index');
		catalog.hidden = name === 'dates';
		const count = Math.min(page?.items?.length || 0,storyLimit);
		preview.hidden = !count || panel;
		preview.setAttribute('aria-pressed',privateMode);
		calendar.hidden = !page?.start || open;
		actions.hidden = open;
		back.hidden = !open;
		wheel.disabled = !page?.start;
		wheel.setAttribute('aria-label',open ? '回到墨字' : count ? '触碰墨迹，读一笔' : '这一天没有记录');
		title.textContent = stamp;
		guide.textContent = open ? (current+1)+'　/　'+count : hint;
		prev.hidden = open ? count < 2 : !page?.previous;
		next.hidden = open ? count < 2 : !page?.next;
		prev.setAttribute('aria-label',open ? '上一条' : '上一个有记录的日子');
		next.setAttribute('aria-label',open ? '下一条' : '下一个有记录的日子');
	}
	function clearDetail() {
		focus.hidden = true;
		reading.textContent = '';
		selected.replaceChildren();
	}
	function returnInk(instant = false) {
		clearDetail();
		show('face');
		motion.read(null, origin, () => { delete root.dataset.returning; }, instant);
		if (ink.dataset.state === 'flow') root.dataset.returning = 'true';
	}
	function readClip(i, angle, instant = false) {
		clearDetail();
		delete root.dataset.returning;
		current = i;
		origin = angle;
		const item = page.items[i];
		const word = storyReading(item,privateMode);
		// When the reading is already complete, keep the line near the optical centre.
		stage.classList.toggle('brief',privateMode || item.data_text?.trim() === word);
		show('focus');
		motion.read(word, angle, () => {
			reading.textContent = word;
			selected.replaceChildren(storyDetail(item,repo,privateMode));
			focus.hidden = false;
			focus.scrollTop = 0;
		},instant);
	}
	function toggle(angle) {
		if (mode === 'focus') returnInk();
		else if (root.dataset.returning) readClip(current,origin);
		else if (mode === 'face' && marks.length) {
			const stroke = angle == null ? marks[0] : storyStroke(marks,angle);
			readClip(stroke.first,angle ?? stroke.angle);
		}
	}
	function turn(forward) {
		if (!page?.start || turning) return;
		if (mode === 'focus') {
			const n = Math.min(page.items.length,storyLimit);
			if (n < 2) return;
			const i = (current + (forward ? 1 : -1) + n)%n;
			readClip(i,marks.findLast(m => m.first<=i).angle,true);
		} else if (mode === 'face') {
			const when = forward ? page.next : page.previous;
			if (!when) {
				guide.textContent = forward ? '已是最近的一天' : '已是最早的一天';
				return;
			}
			turning = true;
			navigateSPA('/?day='+storyDayKey(new Date(when)),true);
		}
	}
	function closeLayer() {
		if (mode === 'focus') {
			returnInk();
			wheel.focus();
		} else if (mode === 'index' || mode === 'dates') {
			const target = mode === 'index' ? catalog : calendar;
			show('face');
			target.focus();
		}
	}
	catalog.onclick = () => {
		if (mode === 'index') return closeLayer();
		if (mode === 'focus' || root.dataset.returning) returnInk(true);
		show('index');
		find('#story-index a').focus();
	};
	calendar.onclick = () => {
		show('dates');
		find('#story-picker').focus();
	};
	find('#catalog-back').onclick = back.onclick = find('#story-dates .back-day').onclick = closeLayer;
	prev.onclick = () => turn(false);
	next.onclick = () => turn(true);
	preview.onclick = () => {
		privateMode = !privateMode;
		store('story-type-only',String(privateMode));
		if (mode === 'focus') readClip(current,origin,true);
		else if (root.dataset.returning) returnInk(true);
		else show('face');
	};
	document.addEventListener('keydown', e => {
		if (root.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || document.querySelector('.modal.show')) return;
		if (e.key === 'Escape') return closeLayer();
		if (e.target.closest('input,textarea,select,audio,video') || !page?.start ||
			!['face','focus'].includes(mode) || !['ArrowLeft','ArrowRight'].includes(e.key)) return;
		e.preventDefault();
		turn(e.key === 'ArrowRight');
	}, {signal:keys.signal});

	try {
		page = await readStoryPage(search,key);
		if (!root.isConnected || keys.signal.aborted) return;
		if (!page.start) {
			root.dataset.empty = '';
			const glyph = await inkGlyph(ink,'prologue',[]);
			if (keys.signal.aborted) return;
			motion = inkMotion(ink,glyph);
			stamp = page.undated ? '尚无日期' : '从一张照片开始';
			action('/import','导入本地文件　→');
			if (page.undated) action('/items','全部记录');
			hint = '照片、日历和对话，会在这里留下墨迹';
			show('face');
			return;
		}
		const {start,previous,items} = page;
		const date = storyDayKey(start);
		marks = storyMarks(date,items);
		stamp = date.replaceAll('-', '.');
		title.className = 'story-date';
		title.setAttribute('aria-label',start.toLocaleDateString('zh-CN',{dateStyle:'long'})+'，'+storyDistance(start));
		if (items.length) {
			action('/timeline?start='+dateToUnixSec(start),(items.length>storyLimit?storyLimit+'+':items.length)+' 个片段　↗');
			hint = '轻触墨迹读一笔　·　旋转翻日';
		} else {
			hint = '这一天没有记录';
		}
		const glyph = await inkGlyph(ink,date,marks);
		if (keys.signal.aborted) return;
		motion = inkMotion(ink,glyph);
		inkGestures(wheel,motion,toggle,turn);
		const picker = find('#story-picker');
		picker.value = date;
		picker.onchange = () => {
			if (storyDate(picker.value)) navigateSPA('/?day='+picker.value,true);
		};
		const years = find('#story-years');
		years.hidden = !previous;
		years.onclick = async () => {
			const result = find('#story-matches');
			years.disabled = true;
			result.textContent = '查找中…';
			try {
				const dates = await storyAnniversaries(search,start);
				result.textContent = dates.length ? '' : '前五年同日没有记录';
				for (const d of dates) {
					const link = document.createElement('a');
					link.href = '/?day='+storyDayKey(d);
					link.textContent = d.getFullYear()+' 年';
					link.title = d.toLocaleDateString('zh-CN',{dateStyle:'long'});
					result.append(link);
				}
				years.hidden = true;
			} catch {
				result.textContent = '查找失败，请重试';
				years.disabled = false;
			}
		};
		show('face');
	} catch (error) {
		if (!root.isConnected || keys.signal.aborted) return;
		console.error('Could not render story',error);
		stamp = '暂时无法翻开';
		hint = '';
		page = null;
		actions.replaceChildren();
		action(location.pathname+location.search,'重试');
		action('/items','全部记录');
		show('face');
	}
}
