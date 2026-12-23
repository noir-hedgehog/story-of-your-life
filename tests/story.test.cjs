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
		assert.ok(params.limit <= 4);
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
