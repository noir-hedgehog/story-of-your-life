const storyFontDefaults = {zh:'song',en:'allura'};
// Start the new edition with its chosen pairing, then remember new choices.
const storyFontKey = lang => 'story-typeface-v2-'+lang;
const storyFaces = {
	zh:{song:['宋体','"Songti SC","STSong","Noto Serif CJK SC",serif'],kai:['楷书','"Ink Kai"'],xing:['行书','"Ink Xing"'],li:['隶书','"Ink Li"'],hand:['手写','"Ink Hand"'],sans:['黑体','"PingFang SC",sans-serif']},
	en:{allura:['Allura','"Ink Allura"'],caveat:['Caveat','"Ink Caveat"'],roman:['Roman','"Baskerville","Times New Roman",serif']}
};
function storyFontChoice(lang) {
	let key;
	try { key=localStorage.getItem(storyFontKey(lang)); } catch {}
	return Object.hasOwn(storyFaces[lang],key) ? key : storyFontDefaults[lang];
}
function storyFontFamily() {
	return ['en','zh'].map(lang=>storyFaces[lang][storyFontChoice(lang)][1]).join(',')+',"Songti SC","PingFang SC",serif';
}
function storyFonts(root,redraw) {
	const dialog=root.querySelector('#type-proof');
	const proof=dialog.querySelector('.font-note');
	const choices={zh:storyFontChoice('zh'),en:storyFontChoice('en')};
	let revision=0;
	async function apply() {
		const token=++revision;
		for (const lang of ['zh','en']) {
			root.style.setProperty('--book-'+lang,storyFaces[lang][choices[lang]][1]);
			for (const b of dialog.querySelectorAll('.type-'+lang+' button')) {
				b.setAttribute('aria-pressed',b.value===choices[lang]);
			}
		}
		root.dataset.english=choices.en;
		proof.textContent=choices.zh==='li'?'教育部隸書 3.00 · 部分简体字以宋体补齐':'仅保存在本机';
		try {
			await document.fonts.load('32px '+storyFontFamily(),'你一生的故事 Story of Your Life');
			if (root.isConnected && token===revision) redraw?.();
		} catch { proof.textContent='字体未能载入，请换一种试试'; }
	}
	for (const lang of ['zh','en']) {
		for (const [key,[name,family]] of Object.entries(storyFaces[lang])) {
			const b=document.createElement('button');
			b.value=key;
			b.textContent=name;
			b.style.fontFamily=family;
			b.onclick=()=>{
				try { localStorage.setItem(storyFontKey(lang),key); }
				catch { proof.textContent='浏览器不允许保存字体选择'; return; }
				choices[lang]=key;
				apply();
			};
			dialog.querySelector('.type-'+lang).append(b);
		}
	}
	apply();
	root.querySelector('#story-fonts').onclick=()=>dialog.showModal();
	dialog.querySelector('.close-proof').onclick=()=>dialog.close();
}
