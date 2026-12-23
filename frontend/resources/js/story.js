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
		search({ ...base, start_timestamp: start, end_timestamp: end, sort: 'ASC', limit: 4 }),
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

function storyItem(item, repo, preview) {
	const media = { image: '照片', video: '视频', audio: '音频' };
	const kind = media[item.data_type?.split('/')[0]] || itemTypeNames[item.classification] || '记录';
	const row = document.createElement('li');
	const link = document.createElement('a');
	link.href = '/items/' + encodeURIComponent(repo) + '/' + item.id;
	const time = document.createElement('time');
	time.dateTime = item.timestamp;
	time.textContent = new Date(item.timestamp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
	const summary = document.createElement('span');
	summary.textContent = kind;
	if (preview) {
		const text = item.data_type?.startsWith('text/plain') && item.data_text?.trim();
		summary.textContent = text || item.filename || item.entity?.name || kind;
		if (item.data_type?.startsWith('image/') && item.data_type !== 'image/gif') {
			const src = itemImgSrc(item, true);
			if (src.startsWith('/repo/')) {
				const img = document.createElement('img');
				img.alt = '';
				img.onerror = () => img.remove();
				img.src = src;
				link.append(img);
			}
		}
	}
	const source = document.createElement('small');
	source.textContent = ({ Calendar: '日历', Media: '媒体文件' })[item.data_source_title] || item.data_source_title || '本地资料库';
	link.prepend(time);
	link.append(summary, source);
	row.append(link);
	return row;
}

async function renderStory() {
	const root = document.querySelector('.story');
	const find = selector => root.querySelector(selector);
	const repo = tlz.openRepos[0].instance_id;
	const key = new URLSearchParams(location.search).get('day');
	const cover = (label, title, detail) => {
		find('#story-kicker').textContent = label;
		find('#story-title').textContent = title;
		find('#story-context').textContent = detail;
	};
	function action(href, label) {
		const link = document.createElement('a');
		link.href = href;
		link.textContent = label;
		find('#story-actions').append(link);
	}

	try {
		const search = params => app.SearchItems({ repo, ...params });
		const page = await readStoryPage(search, key);
		if (!root.isConnected) return;
		find('#story-actions').replaceChildren();
		if (!page.start) {
			root.dataset.empty = 'true';
			if (page.undated) {
				cover('资料已收好', '还没有带日期的记录', '可以先在全部记录里查看，或导入保留了拍摄时间的照片。');
				action('/items', '查看全部记录');
			} else {
				cover('序章', '从一张照片开始', '导入带拍摄日期的照片，就能从那一天读起。');
			}
			action('/import', '导入本地文件');
			action('/', '重新读取');
			return;
		}

		const { start, previous, next, items } = page;
		const title = start.toLocaleDateString('zh-CN', { dateStyle: 'long' });
		const weekday = start.toLocaleDateString('zh-CN', { weekday: 'long' });
		let label = '故事中的一天';
		if (!items.length) label = '空白页';
		else if (!previous && !next) label = '第一页';
		else if (!next) label = '最近的一页';
		else if (!previous) label = '第一页';
		const detail = !items.length ? '这一天没有记录。可以翻到前后有记录的日子。' :
			items.length > 3 ? '先读前 3 条，打开时间线查看更多。' : '这一天有 ' + items.length + ' 条记录。';
		cover(label + '　/　' + weekday, title, detail);
		if (items.length) action('/timeline?start=' + dateToUnixSec(start), '打开当天时间线');
		if (previous) action('/?day=first', '翻到最早');
		if (next || !items.length) action('/', '回到最近');
		const picker = document.createElement('input');
		picker.type = 'date';
		picker.value = storyDayKey(start);
		picker.setAttribute('aria-label', '选择日期');
		picker.onchange = () => {
			if (storyDate(picker.value)) navigateSPA('/?day=' + picker.value, true);
		};
		find('#story-actions').append(picker);
		find('#story-day').hidden = false;
		const lookBack = find('#story-years');
		lookBack.hidden = !previous;
		lookBack.onclick = async () => {
			const results = find('#story-matches');
			lookBack.disabled = true;
			results.textContent = '查找中…';
			try {
				const years = await storyAnniversaries(search, start);
				results.textContent = years.length ? '' : '过去五年，这一天没有记录。';
				for (const date of years) {
					const link = document.createElement('a');
					link.href = '/?day=' + storyDayKey(date);
					link.textContent = '同日 · ' + date.toLocaleDateString('zh-CN', { dateStyle: 'long' });
					results.append(link);
				}
				lookBack.hidden = true;
			} catch {
				results.textContent = '查询未完成，请重试。';
				lookBack.disabled = false;
			}
		};
		find('.story-heading').hidden = !items.length;
		const toggle = find('#story-preview');
		const draw = show => {
			toggle.setAttribute('aria-pressed', String(show));
			toggle.textContent = show ? '隐藏内容预览' : '显示内容预览';
			find('#story-items').replaceChildren(...items.slice(0, 3).map(item => storyItem(item, repo, show)));
		};
		toggle.onclick = () => draw(toggle.getAttribute('aria-pressed') !== 'true');
		draw(false);
		for (const [selector, stamp, prefix, suffix] of [
			['#story-prev', previous, '← ', ''], ['#story-next', next, '', ' →']
		]) {
			if (!stamp) continue;
			const date = new Date(stamp);
			const link = find(selector);
			link.hidden = false;
			link.href = '/?day=' + storyDayKey(date);
			link.textContent = prefix + date.toLocaleDateString('zh-CN', { dateStyle: 'long' }) + suffix;
		}
	} catch {
		cover('读取中断', '暂时无法翻开这一页', '请检查本地服务和资料库是否已打开。');
		find('#story-day').hidden = true;
		find('#story-actions').replaceChildren();
		action(location.pathname + location.search, '重试');
		action('/items', '查看全部记录');
	}
}
