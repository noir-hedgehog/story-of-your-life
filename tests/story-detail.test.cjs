const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { setImmediate: flush } = require('node:timers/promises');

process.env.TZ = 'UTC';
const repo = 'synthetic';
const event = {
	id: 17, repo_id: repo, timestamp: '2023-05-14T00:15:00Z', classification: 'event',
	data_source_title: 'Calendar', data_type: 'text/plain', data_text: '去码头买花'
};
const photo = {
	id: 18, repo_id: repo, timestamp: event.timestamp, classification: 'media',
	data_source_title: 'Media', data_type: 'image/jpeg', data_file: 'data/2023/snow.jpg',
	filename: 'snow.jpg', metadata: { Title: '第一场雪' }
};
const letter = { ...event, data_text: undefined, data_file: 'data/2023/a #?.txt' };

// Minimal tree for node --test. No real repository, network or UI timers.
class Element {
	constructor(tag) { this.tag = tag; this.children = []; }
	get textContent() { return this.children.map(c => c.textContent ?? c).join(''); }
	set textContent(value) { this.children = [value]; }
	get isConnected() { return this.parent?.isConnected ?? this.mounted; }
	hasChildNodes() { return !!this.children.length; }
	append(...nodes) {
		for (const node of nodes) this.insertBefore(node, undefined);
	}
	insertBefore(node, ref) {
		if (typeof node !== 'string') node.parent = this;
		this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, node);
	}
	replaceWith(node) {
		this.parent.insertBefore(node, this);
		this.parent.children.splice(this.parent.children.indexOf(this), 1);
		this.parent = null;
	}
	find(name) { return this.children.find(c => c.tag === name || c.className === name); }
}

function setup(fetch) {
	const context = vm.createContext({
		luxon: {}, tabler: {}, URLSearchParams, load: () => [{ instance_id: repo }],
		setInterval() {}, get: async () => ({}), on() {}, fetch,
		document: { createElement: tag => new Element(tag) }
	});
	// Use the app's real classification labels and image URL builder.
	for (const name of ['common-lib', 'story-detail']) {
		const file = path.join(__dirname, '../frontend/resources/js', name + '.js');
		vm.runInContext(fs.readFileSync(file, 'utf8'), context);
	}
	return context;
}

const { storyReading, storyDetail } = setup();

test('the complete calendar sentence appears only in the ink', () => {
	assert.equal(storyReading(event), '去码头买花');
	const article = storyDetail(event, repo);
	assert.notEqual(article, storyDetail(event, repo));
	assert.equal(article.tag, 'article');
	assert.equal(article.className, 'story-detail');
	assert.equal(article.find('story-meta').textContent, '00:15 · 日历');
	assert.equal(article.find('story-original').href, '/items/synthetic/17');
	assert.doesNotMatch(article.textContent, /去码头买花/);
});

test('summary and full description retain their original text, including literal markup', () => {
	const item = { ...event, data_type: 'text/plain; charset=utf-8', data_text: '去码头买花\n<img src="//example.invalid">\n第二段' };
	assert.equal(storyReading(item), event.data_text);
	const content = storyDetail(item, repo).find('story-content');
	assert.equal(content.textContent, item.data_text);
	assert.equal(content.tabIndex, 0);
});

test('16 graphemes fit exactly, longer text and photo titles keep 15 plus ellipsis', () => {
	const prefix = '雪'.repeat(14) + '👩🏽‍🚀';
	const full = prefix + 'e\u0301';
	assert.equal(storyReading({ ...event, data_text: full }), full);
	const long = full + '花'.repeat(20000);
	for (const item of [{ ...event, data_text: long }, { ...photo, metadata: { Title: long } }]) {
		assert.equal(storyReading(item), prefix + '…');
		const content = storyDetail(item, repo).find('story-content');
		assert.ok(content.children[0] === long);
	}
});

test('a photo has its own title or type, local preview and full-size download', () => {
	assert.equal(storyReading(photo), '第一场雪');
	for (const metadata of [undefined, { Title: '  ', Location: '地址' }, { Title: 123 }]) {
		assert.equal(storyReading({ ...photo, metadata, entity: { name: '某人' } }), '照片');
	}
	const content = storyDetail(photo, repo).find('story-content');
	assert.match(content.find('img').src, /^\/repo\/synthetic\/image\/18\.avif\?/);
	assert.equal(content.find('a').href, '/repo/synthetic/dl/18');
	assert.equal(content.find('a').download, '');
	assert.doesNotMatch(content.textContent, /第一场雪|snow.jpg/);
});

test('a failed image can be retried and app obfuscation omits the original download', () => {
	const app = setup();
	vm.runInContext('tlz.settings = { application: { obfuscation: { enabled: true } } }', app);
	const article = app.storyDetail(photo, repo);
	article.mounted = true;
	const content = article.find('story-content');
	assert.equal(content.find('a'), undefined);
	const image = content.find('img');
	image.onerror();
	assert.equal(content.find('img'), undefined);
	content.find('button').onclick();
	assert.equal(content.find('img').src, image.src);
});

test('closing preview exposes no text, title, file or media request', () => {
	const requests = [];
	const app = setup(url => requests.push(url));
	for (const [row, kind] of [[event, '日程'], [letter, '日程'], [photo, '照片']]) {
		const item = new Proxy(row, { get(target, key) {
			assert.ok(!['metadata', 'data_text', 'data_file', 'filename'].includes(key));
			return target[key];
		} });
		assert.equal(app.storyReading(item, true), kind);
		const article = app.storyDetail(item, repo, true);
		assert.equal(article.find('story-content'), undefined);
		assert.equal(article.find('story-meta').textContent.endsWith(kind), true);
		assert.equal(article.find('story-original').href, '/items/synthetic/' + item.id);
	}
	assert.deepEqual(requests, []);
});

test('unsafe paths, foreign rows and closed repositories never request resources', () => {
	const requests = [];
	const app = setup(url => requests.push(url));
	for (const data_file of ['https://example.invalid/image', '//example.invalid', 'data/../other', 'data/..\\other']) {
		assert.equal(app.storyDetail({ ...photo, data_file }, repo).find('story-content').find('img'), undefined);
		app.storyDetail({ ...letter, data_file }, repo);
	}
	assert.equal(app.storyDetail({ ...photo, repo_id: 'other' }, repo).find('story-original').href, '/items');
	assert.equal(app.storyDetail({ ...letter, repo_id: 'closed' }, 'closed').find('story-content'), undefined);
	assert.deepEqual(requests, []);
});

test('audio and video are local and wait for user playback', () => {
	for (const type of ['audio', 'video']) {
		const item = { ...photo, data_type: type + '/mp4', data_file: 'data/a b.mp4' };
		const node = storyDetail(item, repo).find('story-content').find(type);
		assert.equal(node.src, '/repo/synthetic/data/a%20b.mp4');
		assert.equal(node.controls, true);
		assert.equal(node.preload, 'none');
		assert.ok(!node.autoplay);
	}
});

test('file error leaves the original link and a working retry, without exposing error data', async () => {
	const requests = [];
	const app = setup(async url => {
		requests.push(url);
		return { ok: requests.length > 1, text: async () => '重新读取的正文' };
	});
	const article = app.storyDetail(letter, repo);
	article.mounted = true;
	await flush();
	const content = article.find('story-content');
	assert.match(content.textContent, /读取失败/);
	assert.equal(article.find('story-original').href, '/items/synthetic/17');
	content.find('button').onclick();
	await flush();
	assert.deepEqual(requests, Array(2).fill('/repo/synthetic/data/2023/a%20%23%3F.txt'));
	assert.equal(content.textContent, '重新读取的正文');
});

test('a late response cannot populate a removed article or its replacement', async () => {
	let finish;
	const app = setup(() => new Promise(resolve => { finish = resolve; }));
	const old = app.storyDetail(letter, repo);
	old.mounted = true;
	const current = app.storyDetail(photo, repo, true);
	old.mounted = false;
	current.mounted = true;
	finish({ ok: true, text: async () => '迟到的正文' });
	await flush();
	assert.doesNotMatch(old.textContent + current.textContent, /迟到的正文/);
});
