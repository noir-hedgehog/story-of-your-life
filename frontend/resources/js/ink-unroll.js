// The contact selects the story. The material is always the entire glyph,
// from the bottom seam through the crown and back to the bottom seam.
function inkEase(x) {
	x=Math.max(0,Math.min(1,x));
	return x*x*(3-2*x);
}

function inkArc(progress,w,h,side) {
	const open=inkEase(progress/.79);
	const stretch=inkEase((progress-.32)/.66);
	const fade=inkEase((progress-.72)/.28);
	const half=Math.PI*(1-open);
	const reach=side*.337*(1-stretch)+w*.5*stretch;
	// Fix the projected reach, not the length of an arc. This keeps both
	// tips on screen as the arc passes through a semicircle.
	const radius=half ? reach/Math.sin(Math.min(half,Math.PI/2)) : 0;
	const sag=2*radius*Math.sin(half/2)**2;
	const top=h*(.5-.20*inkEase((progress-.18)/.75))-sag/2;
	return {half,radius,reach,sag,top,stretch,fade};
}

function inkUnroll(canvas,ring,glyph,track) {
	const ctx=canvas.getContext('2d');
	const {data,width:size}=glyph.pixels;
	const resolution=8192;
	const sin=new Float32Array(resolution+1), cos=new Float32Array(resolution+1);
	const pressure=new Float32Array(resolution+1), ends=new Float32Array(resolution+1);
	for (let i=0;i<=resolution;i++) {
		const f=i/resolution;
		const theta=(f-.5)*2*Math.PI;
		sin[i]=Math.sin(theta)*size/1000;
		cos[i]=Math.cos(theta)*size/1000;
		pressure[i]=Math.min(2.6,1/(1-storyPressure(track,(f-.08)/.84)));
		ends[i]=inkEase(Math.min(f,1-f)/.16);
	}
	let frame,buffer;
	function paint(progress) {
		// Limit per-frame work on large Retina displays. Both resting poses
		// render at full resolution, including the reduced-motion path.
		const dpr=Math.min(2,window.devicePixelRatio||1);
		const area=canvas.clientWidth*canvas.clientHeight;
		const ratio=progress>0 && progress<1 ? Math.min(dpr,Math.sqrt(1150000/area)) : dpr;
		const w=Math.round(canvas.clientWidth*ratio), h=Math.round(canvas.clientHeight*ratio);
		if (!w || !h) return;
		if (!buffer || buffer.width!==w || buffer.height!==h) {
			canvas.width=w;
			canvas.height=h;
			buffer=ctx.createImageData(w,h);
		}
		const side=ring.getBoundingClientRect().width*ratio;
		const {half,radius,reach,sag,top,stretch,fade}=inkArc(progress,w,h,side);
		canvas.style.setProperty('--start',19*stretch+'%');
		canvas.style.setProperty('--end',100-62*stretch+'%');
		canvas.style.setProperty('--fall',100-55*stretch+'%');
		if (!progress) {
			ctx.clearRect(0,0,w,h);
			ctx.drawImage(ring,(w-side)/2,(h-side)/2,side,side);
			return;
		}

		// Inverse map each pixel to the original polar coordinates. Thin
		// filaments stay continuous even at the two nearly vertical ends.
		const base=(1-stretch)*side/1000;
		const expand=stretch*Math.min(h/690,w/800,1.12*ratio);
		const margin=156*(base+expand*2.6);
		const start=Math.max(0,Math.floor(top-margin));
		const end=Math.min(h,Math.ceil(top+sag+margin));
		const pixels=buffer.data;
		pixels.fill(0);
		for (let y=start;y<end;y++) {
			const dy=top-y-.5;
			const cy=radius+dy;
			const limit=half ? Math.min(w/2,reach+margin) : reach;
			for (let x=Math.max(0,Math.floor(w/2-limit));x<w/2+limit;x++) {
				const dx=x+.5-w/2;
				const offset=half ? Math.sqrt(dx*dx+cy*cy)-radius : dy;
				if (Math.abs(offset)>margin) continue;
				const u=half ? Math.atan2(dx,cy)/half : dx/reach;
				if (Math.abs(u)>1) continue;
				const i=Math.round((u+1)*resolution/2);
				const r=337+offset/(base+expand*pressure[i]);
				if (r<181 || r>493) continue;
				const sx=(size-1)/2+r*sin[i], sy=(size-1)/2-r*cos[i];
				const ix=Math.floor(sx), iy=Math.floor(sy);
				const k=4*(iy*size+ix)+3, j=k+4*size;
				const ax=sx-ix, ay=sy-iy;
				const a=data[k]*(1-ax)+data[k+4]*ax;
				const b=data[j]*(1-ax)+data[j+4]*ax;
				pixels[4*(y*w+x)+3]=(a*(1-ay)+b*ay)*(1-fade*(1-ends[i]));
			}
		}
		ctx.putImageData(buffer,0,0);
	}
	return {
		paint,
		move(from,to,done) {
			cancelAnimationFrame(frame);
			const start=performance.now();
			const reduced=matchMedia('(prefers-reduced-motion: reduce)');
			function tick(now) {
				if (!canvas.isConnected) return;
				const t=reduced.matches?1:Math.max(0,Math.min(1,(now-start)/(to?1580:1190)));
				paint(from+(to-from)*t);
				if (t<1) frame=requestAnimationFrame(tick);
				else done();
			}
			tick(start);
		},
		dispose() { cancelAnimationFrame(frame); }
	};
}
