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
function inkMist(canvas) {
	const w = canvas.width = 960, h = canvas.height = 640;
	const random = inkRandom('glass');
	const noise = inkNoise(random);
	const ctx = canvas.getContext('2d');
	const fog = ctx.createImageData(w,h);
	for (let j=0; j<h; j++) {
		for (let i=0; i<w; i++) {
			const x = i/w-.5, y = j/h-.5;
			const edge = Math.pow(3*x*x+3*y*y, 1.7);
			let f = 0;
			for (let k=1; k<=32; k*=2) f += noise(x*k*3+7, y*k*4+6)/k;
			const v = 247 - 36*edge - 18*y + (8+edge*7)*f + 5*random();
			const offset = 4*(j*w+i);
			fog.data[offset] = fog.data[offset+1] = fog.data[offset+2] = v;
			fog.data[offset+3] = 255;
		}
	}
	ctx.putImageData(fog,0,0);
}

function inkGlyph(canvas, key, marks, previous) {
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
	const size = canvas.width = canvas.height = Math.min(1600, Math.max(900, Math.ceil(canvas.clientWidth*devicePixelRatio)));
	if (previous?.width!==size) previous=null;
	const layer = document.createElement('canvas');
	layer.width = layer.height = size;
	const pen = layer.getContext('2d', {willReadFrequently:true});
	const scale = size/1000;
	pen.setTransform(scale,0,0,scale,size/2,size/2);
	pen.lineCap = 'round';
	pen.lineJoin = 'round';
	pen.strokeStyle = pen.fillStyle = '#070707';
	const line = (opacity, width) => {
		pen.globalAlpha = opacity;
		pen.lineWidth = width;
		pen.stroke();
	};
	// Discontinuous swaths, with narrow negative spaces between strands.
	for (let i=0; i<1350; i++) {
		const a = random()*tau, length = .025 + random()**2*.87;
		const drift = normal(), offset = normal()*(i<960?.34:1.18), z=random()*230;
		pen.beginPath();
		for (let t=0; t<length; t+=.004) {
			const [c,s,r,p]=at(a+t);
			const d = r + p*(offset + drift*(t/length-.5)*.62)+noise(16*t,z)*(1+Math.abs(offset)*5);
			pen.lineTo(c*d,s*d);
		}
		line(i<960?.17+random()*.56:.045+random()*.16,.2+random()**3*3.6);
	}
	// A pressure peak jets a bundle of filaments out of the stroke.
	// The same velocity field bends neighbouring strands into folds.
	for (const [a,h,,kind,lean=0] of peaks) {
		for (let j=0; j<h*3; j++) {
			const [c,s,r]=at(a+normal()*.026);
			const d=r+normal()*h*.27;
			pen.beginPath();
			pen.ellipse(c*d,s*d,random()**2*h*.27+.4,random()*h*.67+.7,a+normal()*.46,0,tau);
			pen.globalAlpha=.12+random()*.72;
			pen.fill();
		}
		for (let j=0; j<14; j++) {
			const origin = a+normal()*.047;
			const sign = kind==='image' ? 1 : random()<.44 ? -1 : 1;
			const length = 10+random()**2*(29+h*2.1);
			const tail = kind==='path' ? 1.65 : kind==='knot' ? .74 : kind==='nib' ? .52 : 1;
			const tilt = normal()*.78+lean, curl=normal()*.65, z=random()*230;
			const spread = random()*.05;
			for (let f=0; f<32; f++) {
				const base=origin+normal()*spread, bend=(tilt+normal()*.094)*tail;
				const end=length*(.45+random()*.72)*(kind==='nib' ? .56 : 1);
				const start=normal()*3;
				pen.beginPath();
				for (let d=0; d<end; d+=1.25) {
					const t=d/length;
					const [c,s,r]=at(base+d*(bend+t*curl+noise(t*3,z)*.23)/337);
					const radius=r+sign*d+start+noise(d*.07,z+50)*d*.19;
					pen.lineTo(c*radius,s*radius);
				}
				line(.049+random()**3*.43,.22+random()**4*1.85);
			}
		}
	}
	for (let i=0; i<6500; i++) {
		const [c,s,r,p] = at(random()*tau);
		const radius=r+normal()*(p*1.25+4)*(random()<.14?2.2:1);
		if (Math.abs(radius-r)>115) continue;
		pen.beginPath();
		pen.ellipse(c*radius,s*radius,.22+random()**5*2,.35+random()**5*3.1,random()*tau,0,tau);
		pen.globalAlpha=.11+random()*.88;
		pen.fill();
	}
	// Advect the pigment through a multi-scale flow field. Warp only the ink annulus.
	const pixels = pen.getImageData(0,0,size,size);
	const alpha = pixels.data.slice();
	const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const wet = [];
	const pigment = new Uint8Array(size*size);
	const arrival = new Uint8Array(size*size);
	const startAngle = points[0] ?? phase;
	for (let j=0; j<size; j++) {
		const y = j/scale-500;
		for (let i=0; i<size; i++) {
			const x = i/scale-500, d = x*x+y*y;
			if (d<205*205 || d>488*488) continue;
			const flow = k => 5*noise(x*.044+k,y*.044)+2.4*noise(x*.121,y*.121+k)+.88*noise(x*.33+k,y*.33);
			const u = i+Math.round(flow(42)*scale), v=j+Math.round(flow(84)*scale);
			const idx=(j*size+i)*4;
			pixels.data[idx]=pixels.data[idx+1]=pixels.data[idx+2]=6;
			const gap = marks.length ? 1 : Math.min(1,Math.max(0,(.86-Math.cos(Math.atan2(y,x)-phase))*12));
			const density = alpha[(v*size+u)*4+3]*gap;
			pixels.data[idx+3]=density;
			if ((!density && !previous?.data[idx+3]) || reduced) continue;
			// Seven ink fronts meet. Long capillaries fill later than the dense core.
			const arc = Math.abs(Math.sin((Math.atan2(y,x)-startAngle)*3.5));
			const fringe = Math.min(1,Math.abs(Math.sqrt(d)-337)/75);
			const delay = arc*.52+fringe*.27+.105*noise(x*.04,y*.04)+.035*noise(x*.22,y*.22);
			arrival[idx/4] = Math.max(0, Math.min(215,(delay+.06)*225));
			pigment[idx/4] = density;
			wet.push(idx+3);
		}
	}

	const ctx = canvas.getContext('2d');
	const glyph = {
		pixels: new ImageData(pixels.data.slice(),size,size),
		visible: pixels,
		finish() {
			stopped = true;
			this.visible = this.pixels;
			canvas.dataset.state = 'ink';
		}
	};
	let start, stopped = false;
	const entry = document.getElementById('app-loader');
	if (entry?.place && !reduced) {
		canvas.dataset.state = 'bloom';
		entry.place(canvas,glyph);
		return glyph;
	}
	canvas.dataset.state = reduced ? 'ink' : 'bloom';
	if (reduced) {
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

function openingInk(canvas) {
	const marks = [.4,2.2,4.9].map((angle,i) => ({angle, weight:1, pressure:.48, kind:['path','voice','image'][i], lean:.4}));
	const motion = inkMotion(canvas,inkGlyph(canvas,'prologue',marks));
	const button = canvas.closest('button');
	inkGestures(button,motion);
	button.dispose = motion.dispose;
	return motion;
}

// Only the first navigation uses this shot. The target is the already rendered
// entry glyph, so loading never sketches a second, unrelated circle over it.
function beginInkEntry(loader) {
	const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const canvas = loader.querySelector('.entry-ink');
	const ctx = canvas.getContext('2d',{willReadFrequently:true});
	const size = canvas.width = canvas.height = 900;
	inkMist(loader.querySelector('.entry-mist'));
	const random = inkRandom('arrival-of-a-day'), noise = inkNoise(random);
	const threads = [];
	// Each jet shares a stem, but has its own speed, billow and direction.
	for (const [angle, reach, twist, delay] of [[-2.66,.286,-.95,0],[-.73,.246,.83,.06],[1.31,.254,1.1,.1]]) {
		for (let i=0;i<240;i++) {
			const f = i/240;
			const points = [];
			const branch = noise(f*4,angle);
			const strand = random()**3;
			const start = .09+.71*strand;
			const roll = angle+f*4;
			for (let j=0;j<92;j++) {
				const u = j/91;
				const t = start+u*(1-start);
				const billow = Math.pow(t,4);
				const curl = twist*(u*6+f*1.8);
				const x = t+billow*(.18*Math.cos(curl)+.095*branch);
				const y = t*(.23*(f-.5)+.16*branch)+billow*.22*Math.sin(curl);
				const fold = (i,j) => .14*noise(i*5+roll,j*5)+.045*noise(i*21,j*21+angle)+.012*noise(i*67,j*67);
				points.push([x+fold(x,y)*t, y+fold(y,x)*t, t, t*noise(x*8,y*8)]);
			}
			threads.push({angle,reach,twist,points,delay:delay+random()*.11,speed:.92+random()*.09,strand});
		}
	}
	function cloud(ms) {
		ctx.clearRect(0,0,size,size);
		ctx.lineCap = 'round';
		ctx.strokeStyle = '#080808';
		for (const {angle,reach,twist,points,delay,speed,strand} of threads) {
			const u = Math.min(1,Math.max(0,(ms/1050-delay)*speed));
			if (!u) continue;
			const r = size*reach*(1-(1-u)**2);
			const drift = Math.sin(ms*.0017+angle);
			const a = angle+.14*drift;
			const c = Math.cos(a), s = Math.sin(a);
			ctx.beginPath();
			for (const [along,across,t,v] of points) {
				const x = r*(along+v*.098*drift);
				const y = r*(across*(.28+.72*u)+twist*t*(1-t)*.58+v*.085*u);
				ctx.lineTo(size*.5+c*x-s*y,size*.5+s*x+c*y);
			}
			ctx.lineWidth = .45+1.5*strand;
			ctx.globalAlpha = (.024+.38*strand)*Math.min(1,ms/210);
			ctx.stroke();
		}
		ctx.globalAlpha=1;
	}
	const start = performance.now();
	let target, flow, landed, skip=false;
	const finish = () => {
		if (target?.canvas.isConnected) {
			const {canvas,glyph} = target;
			canvas.getContext('2d').putImageData(glyph.pixels,0,0);
			glyph.finish();
		}
		loader.remove();
	};
	loader.place = (canvas,glyph) => { target = {canvas,glyph}; };
	loader.reveal = () => {
		if (!target || skip || reduced) return finish();
		landed = Math.max(start+980, performance.now());
	};
	loader.onclick = () => { skip=true; if (landed) finish(); };
	loader.onkeydown = e => {
		if (['Escape','Enter',' '].includes(e.key)) {
			e.preventDefault();
			loader.click();
		}
	};
	loader.focus({preventScroll:true});
	function frame(now) {
		if (!loader.isConnected) return;
		if (target && !target.canvas.isConnected) return finish();
		if (!landed || now<landed) {
			cloud(Math.max(0,now-start));
		} else {
			if (!flow) {
				flow = inkFlow(ctx.getImageData(0,0,size,size),target.glyph.pixels,-2.71,'entry');
				landed = performance.now();
			}
			const progress = Math.max(0,(now-landed)/1190);
			if (progress>=1) return finish();
			// Settle precisely over the destination even after a viewport resize.
			const rect = target.canvas.getBoundingClientRect();
			const side = Math.min(innerWidth*1.02,innerHeight*.84,1240);
			const t = progress*progress*(3-2*progress);
			canvas.style.width = (side+(rect.width-side)*t)+'px';
			canvas.style.left = (innerWidth/2+(rect.left+rect.width/2-innerWidth/2)*t)+'px';
			canvas.style.top = (innerHeight/2+(rect.top+rect.height/2-innerHeight/2)*t)+'px';
			flow(ctx,progress);
		}
		requestAnimationFrame(frame);
	}
	if (reduced) cloud(890);
	else requestAnimationFrame(frame);
}
