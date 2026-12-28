// A small, seamless brush in material coordinates. We draw the individual
// fibres once and carry the bundle through the flow, without per-frame reseeding.
function inkRibbon() {
	const random=inkRandom('travelling-fibres');
	const nib=inkNib(random,inkNoise(random));
	const width=1024, height=128, mask=width-1;
	const strip=new Float32Array(width*height);
	for (let i=0;i<900;i++) {
		const core=i<468;
		const start=Math.floor(random()*width);
		const length=10+Math.floor((core ? 285 : 115)*random()**2);
		const fibre=nib(core);
		const half=fibre.width*.5;
		for (let j=0;j<length;j++) {
			const fan=core ? 1 : Math.min(.87,j/35,(length-j)/35);
			const y=height/2+fan*fibre.across(j/337,length/337,13);
			const opacity=fibre.opacity*Math.min(1,j/6,(length-j)/6);
			for (let row=Math.ceil(y-half-1);row<=y+half+1;row++) {
				if (row<0 || row>=height) continue;
				const k=row*width+((start+j)&mask);
				const cover=Math.min(1,half+1-Math.abs(row-y));
				strip[k]+=(1-strip[k])*opacity*cover;
			}
		}
	}
	// Small deposits on the same wet fringe travel with its fibres.
	for (let i=0;i<2400;i++) {
		const x=Math.floor(random()*width);
		const y=Math.round(height/2+(random()+random()+random()-1.5)*25);
		const k=y*width+x;
		const density=random()**2*.74;
		strip[k]+=(1-strip[k])*density;
		const next=y*width+((x+1)&mask);
		strip[next]+=(1-strip[next])*density*random();
	}
	return (along,across)=>{
		const y=across+height/2;
		if (y<0 || y>=height-1) return 0;
		const x=Math.floor(along), row=Math.floor(y);
		const i=row*width+(x&mask), j=row*width+((x+1)&mask);
		const a=strip[i]+(strip[j]-strip[i])*(along-x);
		const b=strip[i+width]+(strip[j+width]-strip[i+width])*(along-x);
		return a+(b-a)*(y-row);
	};
}

// Ink is a continuous density field. Three rising columns reach the glass,
// split into counter-rotating lobes and leave the actual glyph in their wake.
function inkLiquid(canvas,size) {
	const ctx=canvas.getContext('2d');
	canvas.width=canvas.height=size;
	const image=ctx.createImageData(size,size);
	const radius=new Float32Array(size*size);
	const angle=new Float32Array(size*size);
	const sector=new Uint8Array(size*size);
	const ribbon=inkRibbon();
	const noise=inkNoise(inkRandom('water-and-carbon'));
	const step=1000/size;
	const origins=[-2.60,-.69,1.40];
	const tau=2*Math.PI;
	// Polar distance to each of the three stems. Normalize unequal gaps so
	// neighbouring liquid fronts always meet at the same location.
	for (let y=0,k=0;y<size;y++) {
		const dy=(y+.5)*step-500;
		for (let x=0;x<size;x++,k++) {
			const dx=(x+.5)*step-500;
			const a=Math.atan2(dy,dx);
			radius[k]=Math.sqrt(dx*dx+dy*dy);
			const i=a<(origins[0]+origins[1])/2 ? 0 : a<(origins[1]+origins[2])/2 ? 1 :
				a<(origins[2]+origins[0]+tau)/2 ? 2 : 0;
			const delta=a-origins[i]-(i===0 && a>0 ? tau : 0);
			const gap=delta<0 ? origins[i]-(i ? origins[i-1] : origins[2]-tau)
				: (i===2 ? origins[0]+tau : origins[i+1])-origins[i];
			angle[k]=delta*704/gap;
			sector[k]=i;
		}
	}
	const sat=x=>Math.max(0,Math.min(1,x));
	const ease=x=>{const t=sat(x);return t*t*(3-2*t);};
	const settled=new Uint8ClampedArray(size*size);
	function land(ring,alpha) {
		settled.set(alpha || inkEntryAlpha(ring,size));
	}
	function draw(ms,spread) {
		const time=ms*.001;
		const release=ease(spread*1.95);
		const flow=ease(spread*1.035);
		const fronts=origins.map((a,i)=>{
			const grow=sat((ms-i*49)/1040);
			const reach=(1-(1-grow)**2)*(279+12*Math.cos(i*2+time))*(1-release)+337*release;
			return {reach,tail:reach*(.045+.28*grow+.68*release),
				twist:Math.sin(a*7+time*2), width:grow*(1-release), phase:a*9};
		});
		const pixels=image.data;
		const front=flow*465;
		const fade=ease(ms/290);
		const lateral=ease((ms-510)/530);
		const fork=ease(spread*5);
		const merge=ease((front-248)/145);
		for (let k=0;k<radius.length;k++) {
			const r=radius[k], a=angle[k], d=Math.abs(a);
			const j=4*k+3;
			pixels[j]=0;
			if (r<4 || r>493 || (r<181 && release===1)) continue;
			const behind=front-d;
			const locked=ease((behind+5*fork-Math.abs(r-337)*.16)/67);
			if (locked) pixels[j]=settled[k]*locked;
			if (locked===1) continue;
			const across=a*r/337;
			const {reach,tail,twist,width,phase}=fronts[sector[k]];
			if (r<tail-43 || r>reach+92 || (Math.abs(across)>82 && (d>front+72 || Math.abs(r-reach)>103))) continue;
			const ax=across*.026+phase, ay=r*.027;
			// Backtrace the dye through two scales of rolling eddies. Adjacent
			// contours share a velocity, including the translucent outer folds.
			const u=noise(ax+time*.62,ay-time*1.1);
			const v=noise(ax+37-time*.38,ay+u*.75-time*.83);
			const wx=ax+v*1.19, wy=ay+u*1.04;
			const ripple=noise(4.6*wx,4.6*wy-time*1.6)+.46*noise(12*wx+u,12*wy+v);
			const fringe=noise(ax*12+v*7,ay*12+u*6-time*3.5);
			const cross=across+(v*20+ripple*6+twist*11)*r/310+fringe*2.3;
			const long=r+(u*18+ripple*5)*r/305-fringe*1.9;
			const depth=sat((long-tail)/Math.max(1,reach-tail));
			// The tail runs out of ink first. Pinch its fibres together as
			// the head turns and widens into the two advancing fronts.
			const envelope=ease(depth*6)*ease((reach+17-long)/39);
			const pressure=.14+(.44+width*(.42+1.16*depth*depth)+u*.32)
				*ease(depth*2.35)*ease((reach+26-long)/59);
			const path=phase*17+long-.55*reach-time*12+v*8;
			const stem=envelope*(1-release*release)*ribbon(path,cross/pressure);
			// Merge both sides into the same meniscus instead of clipping the
			// outer lobes at a sector boundary.
			const seam=ease((d-283)/69);
			const wave=behind+(1-seam)*(v*21+ripple*7);
			const tip=ease((wave+39)/49)*ease((129-wave)/70);
			const breadth=.22+tip*(.6+fork*.43-.7*merge+u*.18);
			const bend=(1-fork)*a*a*.013;
			const offset=(long-r)*(1-seam)*(1-locked)+r-reach+12*(1-fork)+bend;
			const arc=lateral*tip*ribbon(phase*17+.45*reach-time*12+a+v*8,
				(offset+4*tip)/breadth);
			// Both branches add matte pigment, with no reflected highlights.
			const density=stem+arc*(1-stem);
			pixels[j]+=255*fade*density*(1-locked);
		}
		ctx.putImageData(image,0,0);
	}
	return {draw,land};
}

function beginInkEntry(loader) {
	const reduced=matchMedia('(prefers-reduced-motion: reduce)');
	const canvas=loader.querySelector('.entry-ink');
	inkMist(loader.querySelector('.entry-mist'));
	let target,ready=false,skip=false,previous,elapsed=0,spread=0;
	function finish() {
		if (target?.canvas.isConnected) target.glyph.finish();
		loader.remove();
	}
	loader.place=(canvas,glyph,alpha)=>{
		// Prepaint under the opaque mist, including for an immediate skip.
		canvas.getContext('2d').putImageData(glyph.pixels,0,0);
		target={canvas,glyph};
		if (!skip) liquid.land(glyph.pixels,alpha);
	};
	loader.reveal=()=>{
		ready=true;
		if (!target || skip || reduced.matches) return finish();
	};
	loader.onclick=()=>{skip=true; if (ready) finish();};
	loader.onkeydown=e=>{
		if (['Escape','Enter',' '].includes(e.key)) { e.preventDefault();loader.click(); }
	};
	loader.focus({preventScroll:true});
	if (reduced.matches) { skip=true; return; }
	loader.inkSize=Math.min(704,Math.max(500,Math.round(canvas.clientWidth*devicePixelRatio)));
	const liquid=inkLiquid(canvas,loader.inkSize);
	function frame(now) {
		if (!loader.isConnected) return;
		if (target && !target.canvas.isConnected) return finish();
		if (skip || reduced.matches) { if (ready) finish(); else skip=true; return; }
		// A late frame must not skip a whole stage of the shot.
		const dt=previous==null ? 0 : Math.min(35,now-previous);
		previous=now;
		elapsed+=dt;
		if (ready && elapsed>=820) {
			spread+=dt/1500;
			if (spread>=1) return finish();
			const rect=target.canvas.getBoundingClientRect();
			const side=Math.min(innerWidth*1.02,innerHeight*.84,1240);
			const t=spread*spread*(3-2*spread);
			canvas.style.transform='translate(-50%,-50%) translate('+
				(rect.left+rect.width/2-innerWidth/2)*t+'px,'+(rect.top+rect.height/2-innerHeight/2)*t+
				'px) scale('+(1+(rect.width/side-1)*t)+')';
			if (spread>.92) loader.style.opacity=String((1-spread)/.08);
		}
		liquid.draw(elapsed,spread);
		requestAnimationFrame(frame);
	}
	requestAnimationFrame(frame);
}
