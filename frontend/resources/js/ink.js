// The glyph is drawn locally in polar coordinates. No fonts, masks or image files.
function inkRandom(key) {
	let n = 2166136261;
	for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
	return () => {
		n ^= n << 13;
		n ^= n >>> 17;
		n ^= n << 5;
		return (n >>> 0) / 4294967296;
	};
}

function inkNoise(random) {
	const field = Float32Array.from({length: 65536}, () => random() * 2 - 1);
	const smooth = x => x*x*(3-2*x);
	return (x, y) => {
		const i = Math.floor(x), j = Math.floor(y);
		const a = smooth(x-i), b = smooth(y-j);
		const l = i & 255, r = (i+1) & 255, t = (j & 255)*256, u = ((j+1) & 255)*256;
		return (field[t+l]*(1-a) + field[t+r]*a)*(1-b) + (field[u+l]*(1-a) + field[u+r]*a)*b;
	};
}

// Backlit haze behind the glass. Render once, independently of viewport size.
let inkMistCache;
function inkMist(canvas) {
	const w = canvas.width = 960, h = canvas.height = 640;
	const ctx = canvas.getContext('2d');
	if (inkMistCache) return ctx.putImageData(inkMistCache,0,0);
	const random = inkRandom('glass');
	const noise = inkNoise(random);
	const fog = ctx.createImageData(w,h);
	for (let j=0; j<h; j++) {
		for (let i=0; i<w; i++) {
			const x = i/w-.5, y = j/h-.5;
			const edge = Math.pow(3*x*x+3*y*y, 1.7);
			let f = 0;
			for (let k=1; k<=32; k*=2) f += noise(x*k*3+7, y*k*4+6)/k;
			const v = 249.5 - 36*edge - 18*y + (8+edge*7)*f;
			const offset = 4*(j*w+i);
			fog.data[offset] = fog.data[offset+1] = fog.data[offset+2] = v;
			fog.data[offset+3] = 255;
		}
	}
	inkMistCache=fog;
	ctx.putImageData(fog,0,0);
}

// The jets and the circle use the same nib. Work in distance along the
// stroke and pressure-scaled distance across it, independent of its path.
function inkNib(random,noise) {
	const normal=()=> (random()+random()+random()+random()-2)*1.73;
	return core=>{
		const drift=normal(), offset=normal()*(core ? .34 : 1.18), z=random()*230;
		const opacity=core ? .17+random()*.56 : .045+random()*.16;
		const width=.2+random()**3*3.6;
		return {opacity,width,across(t,length,pressure) {
			return pressure*(offset+drift*(t/length-.5)*.62)+noise(16*t,z)*(1+Math.abs(offset)*5);
		}};
	};
}

// Diffusion happens in the ink's own coordinates, once per brush or glyph.
// Two transposed running sums keep the cost independent of the plume radius.
// The travelling brush wraps. The circle has transparent margins on all sides.
function inkDiffuse(src,w,h,radius) {
	const tmp=new Float32Array(src.length), out=new Float32Array(src.length);
	const norm=1/(2*radius+1);
	function pass(input,output,width,height) {
		for (let y=0;y<height;y++) {
			const row=y*width;
			let sum=0, left=width-radius, right=radius+1;
			for (let i=-radius;i<=radius;i++) sum+=input[row+(i+width)%width];
			for (let x=0;x<width;x++) {
				output[x*height+y]=sum*norm;
				sum+=input[row+right]-input[row+left];
				if (++left===width) left=0;
				if (++right===width) right=0;
			}
		}
	}
	pass(src,tmp,w,h);
	pass(tmp,out,h,w);
	return out;
}

// Keep a dense centre. A wider, slower veil curls away from the same folds.
function inkSmoke(src,w,h,scale,wrap=false) {
	const core=inkDiffuse(src,w,h,Math.max(1,Math.round(scale)));
	const veil=inkDiffuse(core,w,h,Math.round(13*scale));
	function sample(field,x,y) {
		if (y<0 || y>=h-1) return 0;
		const ix=Math.floor(x), iy=Math.floor(y);
		const left=wrap ? (ix&(w-1)) : ix;
		if (left<0 || left>=w) return 0;
		const i=iy*w+left, j=left===w-1 ? (wrap ? i+1-w : i) : i+1;
		const a=field[i]+(field[j]-field[i])*(x-ix);
		const b=field[i+w]+(field[j+w]-field[i+w])*(x-ix);
		return a+(b-a)*(y-iy);
	}
	return (x,y,dx,dy)=>{
		const ink=sample(core,x,y);
		const haze=sample(veil,x+dx,y+dy);
		return ink+(1-ink)*haze*.82;
	};
}
// Shared by the startup worker and subsequent in-page redraws.
function inkRaster(layer, size, key, marks, still, previous) {
	const random = inkRandom(key);
	const noise = inkNoise(random);
	const tau = 2*Math.PI;
	const normal = () => (random()+random()+random()+random()-2)*1.73;
	const phase = random()*tau;
	const book = !!marks[0]?.profile;
	const points = marks.map(m => m.angle);
	const peaks = [];
	for (const mark of marks) {
		const h = book ? 10+21*mark.pressure : 19 + 3*Math.log2(mark.weight) + 4*random();
		let peak=mark.angle;
		if (book) {
			const bins=mark.profile;
			const high=Math.max(...bins);
			const centre=(bins.indexOf(high)+bins.lastIndexOf(high)+1)/(2*bins.length);
			peak+=mark.span*(centre-.5)*.82;
		}
		peaks.push([peak,h,.046+mark.pressure*.056,mark.kind,mark.lean]);
		if (mark.kind==='voice') peaks.push([mark.angle+.145,h*.8,.04,'voice',-mark.lean]);
	}
	// Smaller folds belong to the shared circular stroke.
	for (let i=0; i<7; i++) peaks.push([random()*tau, random()*9+2, .018+random()*.094]);
	// Sample the pen's pressure and curvature once. Adjacent fibres share these contours.
	const curve = Array.from({length:4096}, (_,i) => {
		const a=i*tau/4096, c=Math.cos(a), s=Math.sin(a);
		let p = 5.2 + 4.6*Math.sin(5*a+phase) + noise(10*c,10*s)*3;
		for (const [b,h,w] of peaks) {
			const d = (1-Math.cos(a-b))/(w*w);
			if (d<6) p += h*Math.exp(-d);
		}
		if (book) {
			const t=storyTrackAt(marks,a);
			const u=(storyOffset(a)-t.start)/t.span;
			const pressure=storyPressure(t,u);
			// Taper at the seam without cutting the common thread.
			const taper=Math.min(1,Math.min(u,1-u)*t.span*18);
			p=1.2+taper*Math.min(39, (.27+pressure)*Math.max(1,p)+pressure**2*34);
		}
		const r = 337 + 6*noise(3*c,3*s)+3*noise(13*c,13*s)+1.5*noise(51*c,51*s);
		return [c,s,r,Math.max(.7,p)];
	});
	const at = a => curve[Math.round(a*4096/tau)&4095];
	layer.width = layer.height = size;
	const pen = layer.getContext('2d', {willReadFrequently:true});
	const scale = size/1000;
	pen.setTransform(scale,0,0,scale,size/2,size/2);
	pen.lineCap = 'round';
	pen.lineJoin = 'round';
	pen.strokeStyle = '#070707';
	const line = (opacity, width) => {
		pen.globalAlpha = opacity;
		pen.lineWidth = width;
		pen.stroke();
	};
	// The outer strands taper towards the dense centre at both ends.
	const nib=inkNib(random,noise);
	for (let i=0; i<1350; i++) {
		const a = random()*tau, length = .025 + random()**2*.87;
		const fibre=nib(i<960);
		pen.beginPath();
		for (let t=0; t<length; t+=.004) {
			const [c,s,r,p]=at(a+t);
			const falloff=Math.min(1,t*12,(length-t)*12);
			const d=r+fibre.across(t,length,p)*(i<960 ? 1 : .62*falloff);
			pen.lineTo(c*d,s*d);
		}
		line(fibre.opacity,fibre.width);
	}
	// A pressure peak jets a bundle of filaments out of the stroke.
	// The same velocity field bends neighbouring strands into folds.
	for (const [a,h,,kind,lean=0] of peaks) {
		for (let j=0; j<14; j++) {
			const origin = a+normal()*.047;
			const sign = kind==='image' ? 1 : random()<.44 ? -1 : 1;
			const length = 15+random()**2*(35+h*2.35);
			const tail = kind==='path' ? 1.65 : kind==='knot' ? .74 : kind==='nib' ? .52 : 1;
			const tilt=normal()*.56+lean, curl=normal()*.96, z=random()*230;
			const spread = random()*.028;
			for (let f=0; f<32; f++) {
				const base=origin+normal()*spread, bend=(tilt+normal()*.105)*tail;
				const end=length*(.45+random()*.72)*(kind==='nib' ? .56 : 1);
				const start=normal()*3;
				pen.beginPath();
				for (let d=0; d<end; d+=1.25) {
					const t=d/length;
					const [c,s,r]=at(base+d*(bend+t*curl+noise(t*2,z)*.26)/337);
					const radius=r+sign*d*(1.01-.34*t)+start+noise(d*.037,z+50)*d*.16;
					pen.lineTo(c*radius,s*radius);
				}
				line(.041+random()**3*.265,.4+random()**4*2.2);
			}
		}
	}
	// Advect the pigment through a multi-scale flow field. Warp only the ink annulus.
	const pixels = pen.getImageData(0,0,size,size);
	const alpha=new Float32Array(size*size);
	for (let k=0;k<alpha.length;k++) alpha[k]=pixels.data[k*4+3]/255;
	const smoke=inkSmoke(alpha,size,size,scale);
	const wet = [];
	const pigment = new Uint8Array(still ? 0 : size*size);
	const arrival = new Uint8Array(still ? 0 : size*size);
	const startAngle = points[0] ?? phase;
	for (let j=0; j<size; j++) {
		const y = j/scale-500;
		for (let i=0; i<size; i++) {
			const x = i/scale-500, d = x*x+y*y;
			if (d<205*205 || d>488*488) continue;
			const u=noise(x*.027+42,y*.027), v=noise(x*.027+84,y*.027);
			const px=x+u*10, py=y+v*10;
			const a=noise(px*.065+17,py*.065), b=noise(px*.065,py*.065+29);
			const sx=i+(u*4.7+a*2.8+noise(x*.145,y*.145)*.8)*scale;
			const sy=j+(v*4.7+b*2.8+noise(x*.145+37,y*.145)*.8)*scale;
			const idx=(j*size+i)*4;
			pixels.data[idx]=pixels.data[idx+1]=pixels.data[idx+2]=6;
			const gap = marks.length ? 1 : Math.min(1,Math.max(0,(.86-Math.cos(Math.atan2(y,x)-phase))*12));
			const density=Math.round(255*gap*smoke(sx,sy,(u*14+a*5)*scale,(v*14+b*5)*scale));
			pixels.data[idx+3]=density;
			if ((!density && !previous?.data[idx+3]) || still) continue;
			// Seven ink fronts meet. Long capillaries fill later than the dense core.
			const arc = Math.abs(Math.sin((Math.atan2(y,x)-startAngle)*3.5));
			const fringe = Math.min(1,Math.abs(Math.sqrt(d)-337)/75);
			const delay = arc*.52+fringe*.27+.105*noise(x*.04,y*.04)+.035*noise(x*.22,y*.22);
			arrival[idx/4] = Math.max(0, Math.min(215,(delay+.06)*225));
			pigment[idx/4] = density;
			wet.push(idx+3);
		}
	}

	return {pixels, wet, pigment, arrival};
}

// Sample just the target alpha. Avoid reading back the GPU canvas and
// accidentally baking the last live plume into transparent areas.
function inkEntryAlpha({data,width},size) {
	const scale=width/size;
	const settled=new Uint8ClampedArray(size*size);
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
	return settled;
}

async function inkStartupRaster(size,key,marks,previewSize) {
	if (!window.Worker || !window.OffscreenCanvas) return null;
	let worker,timer;
	try {
		worker=new Worker('/resources/js/ink-worker.js');
		// Transfer only the geometry. Tracks can contain thousands of personal records.
		const geometry=marks.map(({angle,pressure,lean,kind,weight,start,span,profile})=>
			({angle,pressure,lean,kind,weight,start,span,profile}));
		return await new Promise(resolve=>{
			timer=setTimeout(()=>resolve(null),4000);
			worker.onmessage=e=>resolve(e.data);
			worker.onerror=e=>{e.preventDefault(); resolve(null);};
			worker.postMessage({size,key,marks:geometry,previewSize});
		});
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
		worker?.terminate();
	}
}

async function inkGlyph(canvas,key,marks,previous) {
	const size=canvas.width=canvas.height=Math.min(1600,Math.max(900,Math.ceil(canvas.clientWidth*devicePixelRatio)));
	if (previous?.width!==size) previous=null;
	const entry=document.getElementById('app-loader');
	const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
	const still=!!entry?.place || reduced;
	const raster=entry?.place ? await inkStartupRaster(size,key,marks,entry.inkSize) : null;
	const {pixels,wet,pigment,arrival}=raster || inkRaster(document.createElement('canvas'),size,key,marks,still,previous);
	const ctx = canvas.getContext('2d');
	const glyph = {
		pixels: still ? pixels : new ImageData(pixels.data.slice(),size,size),
		visible: pixels,
		finish() {
			stopped = true;
			this.visible = this.pixels;
			canvas.dataset.state = 'ink';
		}
	};
	let start, stopped = false;
	if (entry?.isConnected && entry.place && !reduced) {
		canvas.dataset.state = 'bloom';
		entry.place(canvas,glyph,raster?.alpha);
		return glyph;
	}
	canvas.dataset.state = still ? 'ink' : 'bloom';
	if (still) {
		ctx.putImageData(pixels,0,0);
		return glyph;
	}
	for (const offset of wet) pixels.data[offset] = previous?.data[offset] || 0;
	if (previous) ctx.putImageData(pixels,0,0);
	function bloom(now) {
		if (stopped || !canvas.isConnected) return;
		if (!start && !canvas.closest('.opacity0')) start = now;
		if (start) {
			const t = Math.min(255,(now-start)*.18);
			for (const offset of wet) {
				const i = offset >> 2;
				const from=previous?.data[offset] || 0;
				pixels.data[offset] = from+(pigment[i]-from)*Math.max(0,Math.min(1,(t-arrival[i])/40));
			}
			ctx.putImageData(pixels,0,0);
			if (t===255) {
				glyph.finish();
				return;
			}
		}
		requestAnimationFrame(bloom);
	}
	requestAnimationFrame(bloom);
	return glyph;
}

async function openingInk(canvas) {
	const marks = [.4,2.2,4.9].map((angle,i) => ({angle, weight:1, pressure:.48, kind:['path','voice','image'][i], lean:.4}));
	const motion = inkMotion(canvas,await inkGlyph(canvas,'prologue',marks));
	const button = canvas.closest('button');
	inkGestures(button,motion);
	button.dispose = motion.dispose;
	return motion;
}
