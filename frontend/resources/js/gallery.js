// The timeline shows a single day by default. Give undated images a direct,
// paginated route without inventing capture times or loading all thumbnails.
async function renderPhotoLibrary() {
	const bar = $('.photo-library');
	if (!bar || bar.childElementCount) return;
	const all = document.createElement('a'), undated = document.createElement('a');
	all.href = '/gallery?videos=0';
	undated.href = '/gallery?videos=0&undated=1';
	all.textContent = '全库图片';
	undated.textContent = '无日期图片';
	const qs = new URLSearchParams(location.search);
	if (location.pathname === '/gallery' && qs.get('videos') === '0') {
		(qs.get('undated') === '1' ? undated : all).setAttribute('aria-current','page');
	}
	const note = document.createElement('span');
	note.textContent = '无日期的图片不会出现在按日浏览中';
	bar.append(all,undated,note);
	const params = {
		repo:tlz.openRepos[0].instance_id, flat:true, data_type:['image/*'], only_total:true,
		relations:[{not:true,relation_label:'motion'}]
	};
	try {
		const [total,missing] = await Promise.all([app.SearchItems(params),app.SearchItems({...params,undated:true})]);
		all.textContent += '　'+total.total.toLocaleString('zh-CN');
		undated.textContent += '　'+missing.total.toLocaleString('zh-CN');
		note.textContent = missing.total ? '其中 '+(total.total-missing.total).toLocaleString('zh-CN')+' 张有日期，可按日浏览' : '所有图片都有日期';
	} catch {
		// Navigation remains usable when the optional counts are unavailable.
		note.textContent = '图片数量暂时无法读取';
	}
}

var pageItems;

const galleryLimit = 100;

async function galleryPageMain() {
	renderPhotoLibrary();
	const undated = new URLSearchParams(location.search).get('undated') === '1';
	$('.date-input-container').hidden = undated;

	// Date-only navigation cannot advance through null or identical timestamps.
	// Keep the actual ordering used by the grid, including across page boundaries.
	const offsets = new Map();
	const neighbour = async (item, step) => {
		const offset = offsets.get(item.id)+step;
		if (!Number.isFinite(offset) || offset<0) return;
		const params = {...galleryFilterParams(),offset,limit:1};
		const other = (await app.SearchItems(params)).items?.[0];
		if (other) offsets.set(other.id,offset);
		return other;
	};
	PreviewModal.prev = item => neighbour(item,-1);
	PreviewModal.next = item => neighbour(item,1);

	// perform search
	const grid = $('.filter-results');
	const params = galleryFilterParams();
	const results = await app.SearchItems(params);
	if (!grid.isConnected) return;
	for (const number of $$('.pagination .page-number')) number.textContent = '第 '+currentPageNum()+' 页';

	// configure pagination links: enable next if we overflowed the search results limit,
	// and enable prev if we are not on page 1; otherwise disable prev/next link(s)
	for (const elem of $$('.pagination .page-next')) {
		if (results.items?.length > galleryLimit) {
			elem.classList.remove('disabled');
			let newQS = new URLSearchParams(window.location.search);
			newQS.set('page', currentPageNum() + 1);
			elem.href = '?'+newQS.toString();
		} else {
			elem.classList.add('disabled');
			elem.href = '';
		}
	}
	for (const elem of $$('.pagination .page-prev')) {
		if (currentPageNum() > 1) {
			elem.classList.remove('disabled');
			let newQS = new URLSearchParams(window.location.search);
			if (currentPageNum() == 2) {
				newQS.delete('page');
			} else {
				newQS.set('page', currentPageNum() - 1);
			}
			elem.href = '?'+newQS.toString();
		} else {
			elem.classList.add('disabled');
			elem.href = '';
		}
	}

	pageItems = {};
	grid.replaceChildren();
	if (!results.items?.length) {
		grid.textContent = '没有符合条件的记录。';
		return;
	}
	for (const [index,item] of results.items.slice(0,galleryLimit).entries()) {
		offsets.set(item.id,params.offset+index);
		const elem = cloneTemplate('#tpl-media');
		elem.id = `item-${item.id}`;

		let mediaElem = itemContentElement(item, { thumbnail: true });
		mediaElem.classList.add('card-img-top', 'overflow-hidden'); // overflow-hidden is needed for obfuscation mode...

		elem.prepend(mediaElem);
		elem.dataset.rowid = item.id;
		$('.media-owner-avatar', elem).innerHTML = avatar(true, item.entity, "me-3");
		$('.media-owner-name', elem).innerText = entityDisplayNameAndAttr(item.entity).name;
		$('.media-timestamp', elem).innerText = item.timestamp ? DateTime.fromISO(item.timestamp).toLocaleString(DateTime.DATETIME_MED) : '无日期';
		
		if (item.score) {
			$('.media-similarity-score', elem).innerHTML = `<b>${(item.score * 100).toFixed(3)}%</b> match`;
		}

		$('.filter-results').append(elem);
		pageItems[item.id] = item;
	}
};


// when preview modal is brought up, render item content
on('click', '#content-column .filter-results [data-bs-target="#modal-preview"]', async e => {
	const itemID = e.target.closest('[data-rowid]')?.dataset.rowid;
	if (!pageItems?.[itemID]) return;
	await PreviewModal.renderItem(pageItems[itemID]);
});


function galleryFilterParams() {
	const params = {
		related: 1,
		relations: [
			// don't show motion pictures / live photos, since they are not
			// considered their own item in a gallery sense, and perhaps
			// more importantly, we don't want to have to generate a thumbnail
			// for them (literally no need for a thumbnail of those, just
			// wasted CPU time and storage space)
			{
				"not": true,
				"relation_label": "motion"
			}
		],
		flat: $('#include-attachments').checked,
		offset: galleryLimit * (currentPageNum()-1),
		limit: galleryLimit+1, // add one to know if there's a next page
		sort: $('.date-sort').value,
	};
	commonFilterSearchParams(params);

	// media types
	params.data_type = [];
	if ($('#format-images').checked) {
		params.data_type.push("image/*");
	}
	if ($('#format-videos').checked) {
		params.data_type.push("video/*");
	}

	if (new URLSearchParams(location.search).get('undated') === '1') {
		params.undated = true;
		delete params.start_timestamp;
		delete params.end_timestamp;
		delete params.timestamp;
	}
	return params;
}
