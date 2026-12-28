// The day search already returns the item row. Reading the ink never needs I/O.
function storyEntry(item, privateMode) {
	const mime = item.data_type?.split(';', 1)[0].trim().toLowerCase() || '';
	const media = /^(image|video|audio)\//.exec(mime)?.[1];
	const names = { image: '照片', video: '视频', audio: '音频' };
	const type = Object.hasOwn(itemTypeNames, item.classification) && itemTypeNames[item.classification];
	const kind = names[media] || type || '记录';
	if (privateMode) return { kind, reading: kind };

	const plain = mime === 'text/plain' || mime === 'text/markdown';
	const value = media ? item.metadata?.Title : plain ? item.data_text : '';
	const text = typeof value === 'string' ? value.trim() : '';
	// Calendar stores the summary on its own line, followed by the description.
	const first = text.split(/[\r\n]/, 1)[0];
	const line = first.trim().replace(/\s+/g, ' ');
	const chars = [];
	for (const { segment } of new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(line)) {
		if (chars.length === 16) {
			chars[15] = '…';
			break;
		}
		chars.push(segment);
	}
	const reading = chars.join('') || kind;
	const complete = first === text && line === reading;
	return { kind, reading, body: complete ? '' : text, fileText: plain && !text, media };
}

function storyReading(item, privateMode = false) {
	return storyEntry(item, privateMode).reading;
}

// data_file is a slash-separated path relative to this repository. Encode
// filenames (including #, ? and %) without allowing a change of route.
function storyDataPath(file) {
	if (typeof file !== 'string' || !file.startsWith('data/') || file.includes('\\')) return;
	const parts = file.split('/');
	if (parts.some(part => !part || part === '.' || part === '..')) return;
	return parts.map(encodeURIComponent).join('/');
}

function storyDetail(item, repo, privateMode = false, heading = null) {
	const article = document.createElement('article');
	article.className = 'story-detail';
	const meta = document.createElement('div');
	meta.className = 'story-meta';
	const time = document.createElement('time');
	const date = new Date(item.timestamp);
	if (item.timestamp && Number.isFinite(date.getTime())) {
		time.dateTime = item.timestamp;
		time.textContent = date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
	} else {
		time.textContent = '时间未知';
	}
	const source = item.data_source_title || item.data_source_name;
	const label = source === 'Calendar' ? '日历' : source === 'Media' ? '媒体文件' : source || '本地资料库';
	meta.append(time, ' · ' + label);
	article.append(meta);

	const original = document.createElement('a');
	original.className = 'story-original';
	original.textContent = '查看原始记录';
	article.append(original);
	const open = typeof tlz === 'undefined' || tlz.openRepos.some(r => r.instance_id === repo);
	if (!open || typeof repo !== 'string' || !/^[\w-]+$/.test(repo) || !/^\d+$/.test(item.id)
		|| (item.repo_id && item.repo_id !== repo)) {
		original.href = '/items';
		original.textContent = '全部记录';
		return article;
	}
	original.href = '/items/' + repo + '/' + item.id;
	const { kind, body, fileText, media } = storyEntry(item, privateMode);
	if (privateMode) {
		meta.append(' · ' + kind);
		return article;
	}

	const content = document.createElement('div');
	content.className = 'story-content';
	if (body) {
		// The book already shows the first line if it fit without truncation.
		const cut = body.search(/[\r\n]/);
		content.textContent = cut > 0 && body.slice(0,cut).trim() === heading
			? body.slice(cut).replace(/^\r?\n|^\r/,'') : body;
		content.tabIndex = 0;
	}
	if (media || (fileText && item.data_file)) {
		storyResource(content, item, repo, media, kind);
	}
	if (content.hasChildNodes()) article.insertBefore(content, original);
	return article;
}

function storyResource(content, item, repo, media, kind) {
	const file = storyDataPath(item.data_file);
	if (!file) {
		content.append('内容暂不可用');
		return;
	}
	const base = '/repo/' + repo + '/';
	function failed(node, retry) {
		if (!node.isConnected) return;
		const button = document.createElement('button');
		button.type = 'button';
		button.textContent = '读取失败，重试';
		button.onclick = () => {
			button.replaceWith(node);
			retry();
		};
		node.replaceWith(button);
	}

	// Only update the requesting node, never the next selected item.
	async function readText() {
		node.textContent = '读取中…';
		try {
			const response = await fetch(base + file, { mode: 'same-origin', redirect: 'error' });
			if (!response.ok) throw new Error();
			const body = await response.text();
			if (!node.isConnected) return;
			node.textContent = body.trim() ? body : '没有正文';
			content.tabIndex = 0;
		} catch {
			failed(node, readText);
		}
	}

	const node = document.createElement(media === 'image' ? 'img' : media || 'div');
	content.append(node);
	if (!media) {
		readText();
		return;
	}
	const src = media === 'image' ? itemImgSrc({ ...item, repo_id: repo }, false) : base + file;
	const loadMedia = () => { node.src = src; };
	node.onerror = () => failed(node, loadMedia);
	if (media === 'image') {
		node.alt = kind;
		// The app's image preview is resized. Keep the full file available.
		if (typeof tlz === 'undefined' || !tlz.settings?.application?.obfuscation?.enabled) {
			const download = document.createElement('a');
			download.href = base + 'dl/' + item.id;
			download.download = '';
			download.textContent = '下载原图';
			content.append(download);
		}
	} else {
		node.controls = true;
		node.preload = 'none';
	}
	loadMedia();
}
