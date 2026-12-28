async function renderBook(root,repo,search) {
	const find=s=>root.querySelector(s);
	const keys=new AbortController();
	const {signal}=keys;
	const wheel=find('.ink-wheel'), ink=find('.ink'), paper=find('#story-scroll');
	const strip=find('#story-strip'), range=strip.querySelector('input');
	const title=find('#story-title'), guide=find('#story-guide'), actions=find('#story-actions');
	const prev=find('#story-prev'), next=find('#story-next'), back=find('.translation .back-day');
	const preview=find('#story-preview'), calendar=find('#story-calendar'), catalog=find('#story-catalog');
	const selected=find('#story-selected'), focus=find('#story-focus'), index=find('#story-index');
	const stage=find('.story-stage'), footer=find('.translation'), assign=find('#story-assign');
	const tagKey='story-tags-'+repo;
	const list=document.createElement('dialog');
	list.className='track-list';
	list.setAttribute('aria-label','选择故事');
	root.append(list);
	let tags={};
	try { tags=JSON.parse(localStorage.getItem(tagKey)) || {}; } catch {}
	let mode='face', privateMode=load('story-type-only')===true;
	let model, active, glyph, motion, roll, request=0, current=0, pending=false, busy=false;
	let drag=false, version=0;
	const button=(text,click)=>{
		const b=document.createElement('button');
		b.textContent=text;
		b.onclick=click;
		return b;
	};
	const resize=new ResizeObserver(()=>{ if (mode==='line') roll?.paint(1); });
	resize.observe(stage);
	root.dataset.book='';
	root.dispose=()=>{
		keys.abort();
		resize.disconnect();
		roll?.dispose();
		motion?.dispose();
		selected.replaceChildren();
		list.remove();
		delete root.refreshBook;
	};
	root.refreshBook=()=>{
		if (mode==='face' && !root.querySelector('dialog[open]')) build();
		else pending=true;
	};
	root.addEventListener('close',()=>{
		if (pending && mode==='face') build();
	},{signal,capture:true});
	inkMist(find('.mist'));
	storyFonts(root);
	calendar.textContent='按日';
	calendar.removeAttribute('aria-controls');
	calendar.onclick=()=>navigateSPA('/?day=latest',true);
	back.textContent='合环';
	wheel.disabled=true;
	function resetDetail() {
		request++;
		focus.hidden=true;
		selected.replaceChildren();
	}
	title.onclick=()=>{ if (mode==='face') open(); };
	function label(t) {
		active=t;
		title.textContent=t.label;
		guide.textContent=t.items.length+' 条　·　触墨展开';
		wheel.setAttribute('aria-label','展开'+t.label);
	}
	function show(name) {
		mode=root.dataset.mode=name;
		const panel=name==='index', line=name==='line', face=name==='face';
		const empty=!model?.count;
		stage.hidden=footer.hidden=panel;
		index.hidden=!panel;
		catalog.setAttribute('aria-expanded',panel);
		catalog.disabled=name==='unfold';
		wheel.disabled=!face || empty;
		wheel.style.visibility=face || panel?'':'hidden';
		paper.hidden=face || panel;
		strip.hidden=!line;
		back.hidden=!line;
		actions.hidden=!face;
		preview.hidden=panel || empty || name==='unfold';
		preview.setAttribute('aria-pressed',privateMode);
		calendar.hidden=!face || empty;
		prev.hidden=next.hidden=line ? active.items.length<2 : !face || empty || model.displayed.length<2;
		prev.setAttribute('aria-label',line?'上一条':'上一个故事');
		next.setAttribute('aria-label',line?'下一条':'下一个故事');
		if (empty) return;
		if (face) label(active);
		if (name==='unfold') {
			title.textContent=active.label;
			guide.textContent='';
		}
	}
	function locate(i) {
		current=i;
		range.value=i;
		const entry=active.items[i];
		const stamp=entry.day?.replaceAll('-','.') || '日期未知';
		const position=(i+.5)/active.items.length;
		strip.style.setProperty('--cursor',(position*100)+'%');
		title.textContent=stamp;
		title.className='story-date';
		guide.textContent=(i+1)+'　/　'+active.items.length+(active.items.length>1?'　·　沿墨拖动':'');
		range.setAttribute('aria-valuetext',stamp+'，第 '+(i+1)+' 条');
	}
	async function read(i) {
		locate(i);
		resetDetail();
		const serial=request;
		const entry=active.items[i];
		try {
			const item=privateMode ? entry : (await search({flat:true,row_id:[entry.id],limit:1})).items?.[0];
			if (serial!==request || signal.aborted) return;
			if (item?.id!==entry.id) throw new Error('Missing entry');
			const heading=document.createElement('h3');
			heading.textContent=storyReading(item,privateMode);
			const article=storyDetail(item,repo,privateMode,heading.textContent);
			if (!privateMode) article.append(button('归入故事',()=>edit(entry.id)));
			selected.replaceChildren(heading,article);
		} catch {
			if (serial!==request || signal.aborted) return;
			selected.replaceChildren(button('暂时无法读取，点此重试',()=>read(i)));
		}
		focus.hidden=false;
		focus.scrollTop=0;
	}
	async function draw(token=version) {
		motion?.dispose();
		const fresh=await inkGlyph(ink,'book-'+repo,model.displayed,glyph?.pixels);
		if (signal.aborted || token!==version) return;
		glyph=fresh;
		motion=inkMotion(ink,glyph);
		inkGestures(wheel,motion,open,turn);
	}
	function open(angle) {
		if (mode!=='face' || busy || !active) return;
		if (angle!=null) active=storyTrackAt(model.displayed,angle);
		const items=active.items;
		const u=angle==null ? 0 : (storyOffset(angle)-active.start)/active.span;
		const i=Math.max(0,Math.min(items.length-1,Math.floor(u*items.length)));
		glyph.finish();
		ink.getContext('2d').putImageData(glyph.pixels,0,0);
		show('unfold');
		roll=inkUnroll(paper,ink,glyph,active);
		strip.querySelector('h2').textContent=active.label;
		range.max=items.length-1;
		const [first,last]=strip.querySelectorAll('time');
		first.textContent=items[0].day.replaceAll('-','.') || '日期未知';
		last.textContent=items.at(-1).day.replaceAll('-','.') || '日期未知';
		last.hidden=last.textContent===first.textContent;
		roll.move(0,1,()=>{
			show('line');
			read(i);
			if (angle==null) range.focus({preventScroll:true});
		});
	}
	function close() {
		if (mode==='index') {
			show('face');
			catalog.focus();
			if (pending) build();
		} else if (mode==='line') {
			drag=false;
			resetDetail();
			title.className='';
			show('unfold');
			roll.move(1,0,()=>{
				roll.dispose();
				roll=null;
				show('face');
				if (pending) build();
			});
		}
	}
	function turn(forward) {
		if (busy || !active) return;
		const delta=forward?1:-1;
		if (mode==='line') {
			const n=active.items.length;
			read((current+delta+n)%n);
		} else if (mode==='face') {
			const tracks=model.displayed;
			label(tracks[(tracks.indexOf(active)+delta+tracks.length)%tracks.length]);
		}
	}
	function choose() {
		const fragment=document.createDocumentFragment();
		fragment.append(button('返回',()=>list.close()));
		for (const t of model.all) {
			const b=button(t.label,async()=>{
				list.close();
				if (!model.displayed.includes(t)) {
					// Exchange a person's sector for another person's ink.
					const i=model.displayed.findLastIndex(x=>x.id.startsWith('person-'));
					const {start,span,angle}=model.displayed[i];
					model.displayed[i]=Object.assign(t,{start,span,angle});
					await draw();
				}
				label(t);
				open();
			});
			const count=document.createElement('small');
			count.textContent=t.items.length;
			b.append(count);
			fragment.append(b);
		}
		list.replaceChildren(fragment);
		list.showModal();
	}
	function edit(id) {
		const form=assign.querySelector('form');
		const {food,travel,person}=form.elements;
		food.checked=!!tags[id]?.food;
		travel.checked=!!tags[id]?.travel;
		person.value=tags[id]?.person || '';
		const names=model.all.filter(t=>t.id.startsWith('person-')).map(t=>t.label.slice(1));
		find('#story-names').replaceChildren(...Array.from(new Set(names),name=>new Option(name,name)));
		form.querySelector('button').onclick=()=>assign.close();
		form.onsubmit=e=>{
			e.preventDefault();
			const nextTags={...tags,[id]:{food:food.checked,travel:travel.checked,person:person.value.trim()}};
			if (!food.checked && !travel.checked && !person.value.trim()) delete nextTags[id];
			try { localStorage.setItem(tagKey,JSON.stringify(nextTags)); }
			catch { form.querySelector('small').textContent='浏览器存储不可用，标记未保存';return; }
			tags=nextTags;
			assign.close();
			pending=true;
			close();
		};
		assign.showModal();
	}
	function scrub(e) {
		const rect=range.getBoundingClientRect();
		const n=active.items.length;
		const i=Math.max(0,Math.min(n-1,Math.floor(n*(e.clientX-rect.left)/rect.width)));
		if (i!==current) {
			resetDetail();
			locate(i);
		}
	}
	range.onpointerdown=e=>{
		if (!e.isPrimary || e.button) return;
		e.preventDefault();
		range.setPointerCapture(e.pointerId);
		drag=true;
		scrub(e);
	};
	range.onpointermove=e=>{ if (drag && e.isPrimary) scrub(e); };
	range.onpointerup=range.onlostpointercapture=range.onpointercancel=e=>{
		if (!drag || !e.isPrimary) return;
		drag=false;
		if (mode==='line') read(current);
	};
	range.oninput=()=>{ if (!drag) read(+range.value); };
	wheel.addEventListener('pointermove',e=>{
		if (e.pointerType==='touch' || e.buttons || mode!=='face' || busy || !active) return;
		const rect=ink.getBoundingClientRect();
		const x=(e.clientX-rect.left)/rect.width, y=(e.clientY-rect.top)/rect.height;
		if (!motion.hit(x,y)) return;
		const t=storyTrackAt(model.displayed,Math.atan2(y-.5,x-.5));
		if (t!==active) label(t);
	},{signal});
	prev.onclick=()=>turn(false);
	next.onclick=()=>turn(true);
	back.onclick=find('#catalog-back').onclick=close;
	catalog.onclick=()=>{
		if (mode==='index') return close();
		if (mode==='line') {
			resetDetail();
			roll.dispose();
			roll=null;
			title.className='';
		}
		show('index');
		index.querySelector('a').focus();
	};
	preview.onclick=()=>{
		privateMode=!privateMode;
		store('story-type-only',String(privateMode));
		resetDetail();
		roll?.dispose();
		roll=null;
		list.replaceChildren();
		assign.querySelector('form').reset();
		find('#story-names').replaceChildren();
		strip.querySelector('h2').textContent='';
		active=null;
		model=null;
		wheel.setAttribute('aria-label','载入墨迹');
		build();
	};
	document.addEventListener('keydown',e=>{
		if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || root.querySelector('dialog[open]') || document.querySelector('.modal.show')) return;
		if (e.key==='Escape') return close();
		if (e.target.closest('input,textarea,select,audio,video') || !active) return;
		if (['ArrowLeft','ArrowRight'].includes(e.key)) {
			e.preventDefault();
			turn(e.key==='ArrowRight');
		} else if (e.key==='Enter' && mode==='face' && !e.target.closest('button,a')) open();
	},{signal});
	async function build() {
		const token=++version;
		mode=root.dataset.mode='loading';
		busy=true;
		pending=false;
		wheel.disabled=true;
		preview.hidden=true;
		title.className='';
		title.textContent=guide.textContent='';
		actions.replaceChildren();
		paper.hidden=strip.hidden=true;
		catalog.disabled=true;
		back.hidden=calendar.hidden=prev.hidden=next.hidden=true;
		try {
			const data=await readStoryTracks(search,privateMode,signal,tags);
			if (token!==version || signal.aborted) return;
			model=data;
			active=model.displayed.find(t=>t.id===active?.id) || model.displayed[0];
			await draw(token);
			if (token!==version || signal.aborted) return;
			if (!active) {
				title.textContent='从一张照片开始';
				guide.textContent='照片、日历和对话，会在这里留下墨迹';
				const link=document.createElement('a');
				link.href='/import';
				link.textContent='导入本地文件　→';
				actions.append(link);
			} else {
				actions.append(button(model.all.length+' 条故事',choose));
			}
			root.toggleAttribute('data-empty',!active);
			show('face');
		} catch (err) {
			if (signal.aborted || token!==version) return;
			console.error('Cannot open book',err);
			title.textContent='暂时无法翻开';
			actions.hidden=false;
			actions.append(button('重试',build));
			catalog.disabled=false;
		} finally {
			if (token===version) busy=false;
		}
	}
	return build();
}
