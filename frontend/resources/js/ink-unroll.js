// Unwrap the actual pigment in polar coordinates. Each column keeps its
// angular address as the moving tangent straightens and the nib decompresses.
function inkUnroll(canvas, ring, glyph, track) {
	const ctx=canvas.getContext('2d');
	const sheet=document.createElement('canvas');
	const width=sheet.width=Math.max(1200,Math.round(track.span*glyph.pixels.width*.34));
	const height=sheet.height=312;
	const brush=sheet.getContext('2d');
	const scan=brush.createImageData(width,height);
	const size=glyph.pixels.width;
	const edge=track.start-Math.PI/2;
	const alpha=glyph.pixels.data;
	for (let x=0;x<width;x++) {
		const a=edge+track.span*(x+.5)/width;
		const c=Math.cos(a)*size/1000, s=Math.sin(a)*size/1000;
		for (let y=0;y<height;y++) {
			const d=337+height/2-y;
			const u=Math.floor(size/2+c*d), v=Math.floor(size/2+s*d);
			scan.data[4*(x+width*y)+3]=alpha[4*(u+size*v)+3];
		}
	}
	brush.putImageData(scan,0,0);
	const smooth=x=>x*x*(3-2*x);
	function paint(progress) {
		const w=canvas.clientWidth, h=canvas.clientHeight;
		const ratio=Math.min(2,window.devicePixelRatio||1);
		if (canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)) {
			canvas.width=Math.round(w*ratio);
			canvas.height=Math.round(h*ratio);
		}
		const side=ring.clientWidth;
		ctx.setTransform(ratio,0,0,ratio,0,0);
		ctx.clearRect(0,0,w,h);
		const t=smooth(progress);
		const fade=smooth(Math.min(1,progress*2.8));
		if (fade<1) {
			ctx.globalAlpha=1-fade;
			ctx.drawImage(ring,(w-side)/2,(h-side)/2,side,side);
		}
		ctx.globalAlpha=1;
		// Fade mist near the inscriptions only as the curve reaches the line.
		canvas.style.setProperty('--start',19*t+'%');
		canvas.style.setProperty('--end',100-62*t+'%');
		canvas.style.setProperty('--fall',100-55*t+'%');
		const length=(1-t)*track.span*side*.337+t*w*.84;
		const bend=(1-t)*track.span;
		const a=track.angle;
		const turn=Math.atan2(Math.sin(a+Math.PI/2),Math.cos(a+Math.PI/2))*(1-t);
		const cx=w/2+(1-t)*Math.cos(a)*side*.337;
		const cy=(1-t)*(h/2+Math.sin(a)*side*.337)+t*h*.30;
		const steps=bend?Math.ceil(length*ratio*.72):Math.round(length*ratio);
		for (let i=0;i<steps;i++) {
			const f=(i+.5)/steps;
			const theta=turn+(f-.5)*bend;
			const r=length/(bend||1);
			const x=cx+(bend?r*(Math.sin(theta)-Math.sin(turn)):length*(f-.5));
			const y=cy+(bend?r*(Math.cos(turn)-Math.cos(theta)):0);
			const pressure=storyPressure(track,f);
			const taper=Math.min(1,Math.min(f,1-f)*48);
			const wide=Math.min(2.6,1/(1-pressure))*(.12+.88*Math.sqrt(taper));
			const scale=(1-t)*side/1000+t*Math.min(h/640,w/620,1.18)*wide;
			if (!bend) {
				const dy=height*scale*ratio;
				ctx.setTransform(1,0,0,1,0,0);
				ctx.drawImage(sheet,width*i/steps,0,width/steps,height,Math.round(w*.08*ratio)+i,y*ratio-dy/2,1,dy);
				continue;
			}
			const c=Math.cos(theta)*ratio, s=Math.sin(theta)*ratio;
			ctx.setTransform(c,s,-s,c,x*ratio,y*ratio);
			const dx=length/steps;
			ctx.drawImage(sheet,width*i/steps,0,width/steps,height,-dx/2,-height/2*scale,dx+.65/ratio,height*scale);
		}
	}
	let frame;
	return {
		paint,
		move(from,to,done) {
			cancelAnimationFrame(frame);
			const start=performance.now();
			const instant=matchMedia('(prefers-reduced-motion: reduce)').matches;
			function tick(now) {
				if (!canvas.isConnected) return;
				const t=instant?1:Math.max(0,Math.min(1,(now-start)/(to?1180:890)));
				paint(from+(to-from)*t);
				if (t<1) frame=requestAnimationFrame(tick);
				else done();
			}
			tick(start);
		},
		dispose() { cancelAnimationFrame(frame); }
	};
}
