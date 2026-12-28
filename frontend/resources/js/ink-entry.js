// Ink is a continuous density field. Three rising columns reach the glass,
// split into counter-rotating lobes and leave the actual glyph in their wake.
function inkLiquid(canvas,size) {
	const ctx=canvas.getContext('2d');
	canvas.width=canvas.height=size;
	const image=ctx.createImageData(size,size);
	const radius=new Float32Array(size*size);
	const angle=new Float32Array(size*size);
	const sector=new Uint8Array(size*size);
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
	let settled;
	// Sample just the target alpha. Avoid reading back the GPU canvas and
	// accidentally baking the last live plume into transparent areas.
	function land({data,width}) {
		const scale=width/size;
		settled=new Uint8ClampedArray(size*size);
		for (let y=0,k=0;y<size;y++) {
			const v=(y+.5)*scale-.5, iy=Math.floor(v), fy=v-iy;
			for (let x=0;x<size;x++,k++) {
				const u=(x+.5)*scale-.5, ix=Math.floor(u), fx=u-ix;
				const i=4*(iy*width+ix)+3, j=i+width*4;
				const a=data[i]+(data[i+4]-data[i])*fx;
				const b=data[j]+(data[j+4]-data[j])*fx;
				settled[k]=a+(b-a)*fy;
			}
		}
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
			const locked=settled ? ease((behind-9-Math.abs(r-337)*.16)/78) : 0;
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
			const ripple=noise(3.8*wx,3.8*wy-time*1.6)+.36*noise(11*wx+u,11*wy+v);
			const cross=across+(v*32+ripple*8+twist*11)*r/310;
			const long=r+(u*30+ripple*8)*r/305;
			const depth=sat((long-tail)/Math.max(1,reach-tail));
			const envelope=ease(depth*3)*ease((reach+15-long)/48);
			const stemWidth=1+(9+width*47*depth*depth)*envelope;
			const stem=(1-release)*envelope*sat(1-Math.abs(cross)/stemWidth);
			// Merge both sides into the same meniscus instead of clipping the
			// outer lobes at a sector boundary.
			const seam=ease((d-283)/69);
			const wave=behind+(1-seam)*(v*21+ripple*7);
			const tip=ease((wave+38)/61)*ease((140-wave)/102);
			const breadth=tip*(12+35*fork-32*merge)+.01;
			const offset=(long-r)*(1-seam)+r-reach;
			const arc=lateral*tip*sat(1-Math.abs(offset+5*tip)/breadth);
			// A fine central filament keeps the splitting arms tethered until
			// the final pigment has been deposited behind them.
			const thread=lateral*ease((behind+15)/32)*sat(1-Math.abs(offset)/11);
			const density=Math.max(stem,arc,.68*thread);
			if (!density) continue;
			const fold=.5+.5*Math.sin(22*density+v*6+ripple*1.5);
			const lace=.5+.5*Math.sin(43*density+u*9);
			const wet=fade*sat(density*(.30+density*density*.64+fold*fold*.76+lace*lace*.29));
			pixels[j]+=255*wet*(1-locked);
		}
		ctx.putImageData(image,0,0);
	}
	return {draw,land};
}

function beginInkEntry(loader) {
	const reduced=matchMedia('(prefers-reduced-motion: reduce)');
	const canvas=loader.querySelector('.entry-ink');
	inkMist(loader.querySelector('.entry-mist'));
	let target,ready=false,skip=false,landed=false,previous,elapsed=0,spread=0;
	function finish() {
		if (target?.canvas.isConnected) target.glyph.finish();
		loader.remove();
	}
	loader.place=(canvas,glyph)=>{
		// Prepaint under the opaque mist, including for an immediate skip.
		canvas.getContext('2d').putImageData(glyph.pixels,0,0);
		target={canvas,glyph};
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
	const liquid=inkLiquid(canvas,Math.min(704,Math.max(500,Math.round(canvas.clientWidth*devicePixelRatio))));
	function frame(now) {
		if (!loader.isConnected) return;
		if (target && !target.canvas.isConnected) return finish();
		if (skip || reduced.matches) { if (ready) finish(); else skip=true; return; }
		// A late frame must not skip a whole stage of the shot.
		const dt=previous==null ? 0 : Math.min(35,now-previous);
		previous=now;
		elapsed+=dt;
		if (ready && elapsed>=820) {
			if (!landed) { liquid.land(target.glyph.pixels); landed=true; }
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
