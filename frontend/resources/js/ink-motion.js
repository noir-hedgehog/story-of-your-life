// Work in the same square coordinate system as the ink drawing. The glyph and
// its reading supply the two pigment distributions, never two visible layers.
function inkReading(text, size) {
	const surface = document.createElement('canvas');
	surface.width = surface.height = size;
	const brush = surface.getContext('2d', {willReadFrequently:true});
	const chars = Array.from(new Intl.Segmenter('zh', {granularity:'grapheme'}).segment(text), part => part.segment);
	// Shape whole lines so Latin kerning and word spacing survive. Break long
	// captions at a word boundary where possible, never inside a grapheme.
	const latin = !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
	const family = '"Avenir Next", "Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
	const width = size*.786;
	const configure = em => {
		brush.font = '300 '+em+'px '+family;
		brush.letterSpacing = em*(latin ? .034 : .085)+'px';
	};
	configure(size*.096);
	let rows = [text];
	if (brush.measureText(text).width>width && chars.length>1) {
		let split = Math.ceil(chars.length/2);
		for (let i=1; i<chars.length; i++) {
			if (/\s/u.test(chars[i]) && Math.abs(i-chars.length/2)<=2) {
				split=i;
				break;
			}
		}
		const pair = [chars.slice(0,split).join('').trim(),chars.slice(split).join('').trim()];
		if (pair.every(Boolean)) rows = pair;
	}
	const widest = Math.max(...rows.map(row=>brush.measureText(row).width));
	const em = Math.min(size*(rows.length===1 ? .137 : .099),size*.096*width/Math.max(1,widest));
	configure(em);
	brush.fillStyle = '#101010';
	brush.textAlign = 'center';
	brush.textBaseline = 'alphabetic';
	rows.forEach((row,j) => {
		const m = brush.measureText(row);
		const y = size/2 + (j-(rows.length-1)/2)*em*1.56;
		brush.fillText(row,size/2+(m.actualBoundingBoxLeft-m.actualBoundingBoxRight)/2,
			y+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2);
	});
	return brush.getImageData(0,0,size,size);
}

// Spatial locality keeps neighbouring droplets in the same wisp. Walk a
// Hilbert curve through the source and destination, matching by cumulative mass.
function inkOrder(x,y) {
	let order = 0;
	for (let side=64; side; side>>=1) {
		const a = (x & side) ? 1 : 0, b = (y & side) ? 1 : 0;
		order += side*side*((3*a)^b);
		if (!b) {
			if (a) { x = side-1-x; y = side-1-y; }
			[x,y] = [y,x];
		}
	}
	return order;
}

function inkSamples(image, count, random) {
	const width = image.width, data = image.data;
	let total=0;
	for (let i=3; i<data.length; i+=4) total+=data[i];
	const samples = new Float32Array(count*2);
	const step = total/count;
	let sum = 0, k=0;
	for (let x=0; x<width; x++) {
		for (let y=0; y<width; y++) {
			sum += data[(y*width+x)*4+3];
			while (sum>(k+.5)*step && k<count) {
				samples[k*2] = (x+random())/width;
				samples[k*2+1] = (y+random())/width;
				k++;
			}
		}
	}
	const offsets = new Uint32Array(16384);
	const order = new Uint16Array(count);
	for (let i=0; i<count; i++) {
		order[i] = inkOrder(Math.floor(samples[2*i]*128),Math.floor(samples[2*i+1]*128));
		offsets[order[i]]++;
	}
	for (let i=1; i<offsets.length; i++) offsets[i] += offsets[i-1];
	const sorted = new Float32Array(samples.length);
	for (let i=0; i<count; i++) {
		const j = --offsets[order[i]];
		sorted[j*2] = samples[i*2];
		sorted[j*2+1] = samples[i*2+1];
	}
	return {samples:sorted, mass:total/(255*width*width)};
}

function inkFlow(from, to, origin, seed) {
	const random = inkRandom(seed);
	const noise = inkNoise(random);
	const count = from.width>1050 ? 97000 : 68000;
	const src = inkSamples(from,count,random), dest = inkSamples(to,count,random);
	const size = Math.min(960,from.width);
	const buffer = document.createElement('canvas');
	buffer.width = buffer.height = size;
	const painter = buffer.getContext('2d');
	const image = painter.createImageData(size,size);
	const density = new Float32Array(size*size);
	const floats = new Float32Array(count*10);
	for (let i=0; i<count; i++) {
		const x = src.samples[2*i]-.5, y = src.samples[2*i+1]-.5;
		// Local sorting breaks up the straight scan lines of raster sampling.
		const j = Math.max(0,Math.min(count-1,i+Math.floor((random()-.5)*count*.00008)));
		const angle = Math.atan2(y,x)-origin;
		const wave = Math.abs(Math.sin(angle/2));
		const n = noise(x*14,y*14), m = noise(x*28+13,y*28);
		const bend = .36 + .27*n + .12*m;
		const puff = random()**14;
		const k=i*10;
		floats[k] = x+.5;
		floats[k+1] = y+.5;
		floats[k+2] = dest.samples[j*2];
		floats[k+3] = dest.samples[j*2+1];
		floats[k+4] = -y*bend+.036*n+.07*(random()-.5)*puff;
		floats[k+5] = x*bend+.043*m+.08*(random()-.5)*puff;
		// The dense spine lags behind its capillaries. Hold the last
		// fibres until the end without leaving a discontinuity on reversal.
		const spine = Math.max(0,1-Math.abs(Math.hypot(x,y)-.337)*28);
		floats[k+6] = Math.max(0,.25*wave+.03*(1+n)+.028*spine+.01*random()+.022*noise(x*40,y*40));
		floats[k+7] = 1/Math.min(1-floats[k+6],.57+.07*puff+.035*m);
		floats[k+8] = .045*noise(x*8+17,y*8)+.015*m;
		floats[k+9] = .053*noise(x*8,y*8+33)+.02*n;
	}
	return (ctx,t) => {
		density.fill(0);
		const mass = size*size/count;
		for (let k=0; k<floats.length; k+=10) {
			const f = Math.max(0,Math.min(1,(t-floats[k+6])*floats[k+7]));
			const u = f*f*(3-2*f);
			const lift = 4*u*(1-u), swirl = lift*(2*f-1)*3;
			const x = (floats[k]*(1-u)+floats[k+2]*u+floats[k+4]*lift+floats[k+8]*swirl)*size;
			const y = (floats[k+1]*(1-u)+floats[k+3]*u+floats[k+5]*lift+floats[k+9]*swirl)*size;
			if (x<1 || y<1 || x>=size-1 || y>=size-1) continue;
			const ix=x|0, iy=y|0, a=x-ix, b=y-iy, pos=iy*size+ix;
			const w = mass*(src.mass*(1-u)+dest.mass*u);
			density[pos]+=w*(1-a)*(1-b);
			density[pos+1]+=w*a*(1-b);
			density[pos+size]+=w*(1-a)*b;
			density[pos+size+1]+=w*a*b;
		}
		for (let i=0; i<density.length; i++) {
			const v = density[i];
			image.data[i*4+3] = 255*Math.min(1,1.45*v/(1+.62*v));
		}
		painter.putImageData(image,0,0);
		ctx.clearRect(0,0,from.width,from.height);
		ctx.drawImage(buffer,0,0,from.width,from.height);
	};
}

// Pull the fibres under the fingertip inward, redrawing only its neighbourhood.
// Always sample the untouched glyph so even a cancelled stroke leaves no trace.
function inkTouch(canvas,glyph) {
	const ctx = canvas.getContext('2d');
	const size = canvas.width, radius = Math.round(.105*size);
	const patch = ctx.createImageData(radius*2,radius*2);
	let left, top;
	return (x,y,strength) => {
		if (left != null) {
			ctx.putImageData(glyph.pixels,0,0,left,top,patch.width,patch.height);
			left = null;
		}
		if (!strength) return;
		const cx = Math.round(x*size), cy = Math.round(y*size);
		left = cx-radius;
		top = cy-radius;
		for (let j=-radius, k=3; j<radius; j++) {
			for (let i=-radius; i<radius; i++, k+=4) {
				const d = Math.max(0,1-(i*i+j*j)/(radius*radius));
				const pull = 1+strength*d*d;
				const u = cx+Math.round(i*pull), v = cy+Math.round(j*pull);
				patch.data[k] = u<0 || u>=size ? 0 : glyph.pixels.data[4*(v*size+u)+3];
			}
		}
		ctx.clearRect(left,top,patch.width,patch.height);
		ctx.putImageData(patch,left,top);
	};
}

function inkMotion(canvas, glyph) {
	const ctx = canvas.getContext('2d');
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	const touch = inkTouch(canvas,glyph);
	let frame, reading, flow, word, progress=0, goal=0, previous, done, sourceAngle;
	function animate(now) {
		if (!canvas.isConnected) return;
		const elapsed = Math.min(65,Math.max(0,now-previous));
		previous = now;
		progress = reduced.matches ? goal : Math.min(1,Math.max(0,progress+(goal?1:-1)*elapsed/(goal?1660:1270)));
		// Move the writing into the upper part of the page as the ring unravels.
		const lift = Math.min(1, Math.max(0,(progress-.22)/.58));
		canvas.parentElement.style.setProperty('--lift',lift*lift*(3-2*lift));
		if (progress === goal) {
			ctx.putImageData(goal ? reading : glyph.pixels,0,0);
			canvas.dataset.state = goal ? 'read' : 'ink';
			if (!goal) word = flow = reading = null;
			done?.();
			return;
		}
		flow(ctx,progress);
		frame = requestAnimationFrame(animate);
	}
	return {
		dispose() {
			cancelAnimationFrame(frame);
			glyph.finish();
		},
		hit(x,y) {
			const n=glyph.visible.width, pad=Math.min(.06,Math.max(.018,15/canvas.clientWidth));
			for (let j=-pad; j<=pad; j+=.003) {
				for (let i=-pad; i<=pad; i+=.003) {
					if (i*i+j*j>pad*pad) continue;
					const u = Math.floor((x+i)*n), v = Math.floor((y+j)*n);
					if (u>=0 && u<n && v>=0 && v<n && glyph.visible.data[(v*n+u)*4+3]>85) return true;
				}
			}
			return false;
		},
		pull(x,y,amount) {
			if (canvas.dataset.state === 'ink') touch(x,y,reduced.matches ? 0 : amount);
		},
		read(text, angle, callback, instant=false) {
			cancelAnimationFrame(frame);
			touch();
			glyph.finish();
			goal = text ? 1 : 0;
			done = callback;
			if (text && (text !== word || instant)) {
				reading = inkReading(text,canvas.width);
				word = text;
				sourceAngle = angle;
				flow = null;
				progress = 0;
			}
			if (!instant && !reduced.matches && !flow && word) flow = inkFlow(glyph.pixels,reading,sourceAngle,word);
			previous = performance.now();
			if (instant || reduced.matches) progress = goal;
			canvas.dataset.state = 'flow';
			animate(previous);
		}
	};
}

// A pointer must start on actual pigment. Once it has travelled far enough
// to be a drag, returning to the start cannot turn it back into a tap.
function inkGestures(button,motion,toggle,turn) {
	const canvas = button.querySelector('.ink');
	const reduced = matchMedia('(prefers-reduced-motion: reduce)');
	let gesture, cancelled;
	const point = e => {
		const box = canvas.getBoundingClientRect();
		const x = (e.clientX-box.left)/box.width, y = (e.clientY-box.top)/box.height;
		const face = ['ink','bloom'].includes(canvas.dataset.state);
		return {x,y,face,hit:!face || motion.hit(x,y)};
	};
	const angle = (e,g) => Math.atan2(e.clientY-g.cy,e.clientX-g.cx);
	button.onpointerdown = e => {
		if (!e.isPrimary || e.button || gesture) return;
		const p = point(e);
		cancelled = !p.hit;
		if (cancelled) return;
		const box = canvas.getBoundingClientRect();
		gesture = {id:e.pointerId, x:e.clientX, y:e.clientY, cx:box.left+box.width/2,
			cy:box.top+box.height/2, face:p.face, drag:0};
		gesture.angle = angle(e,gesture);
		button.setPointerCapture(e.pointerId);
		motion.pull(p.x,p.y,.11);
	};
	const move = e => {
		if (!cancelled && Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<9) return;
		cancelled = true;
		motion.pull();
		if (!turn || !gesture.face) return;
		const delta = angle(e,gesture)-gesture.angle;
		gesture.drag = Math.atan2(Math.sin(delta),Math.cos(delta));
		if (!reduced.matches) canvas.style.transform = 'rotate('+gesture.drag+'rad)';
	};
	button.onpointermove = e => {
		if (!e.isPrimary) return;
		if (gesture) {
			if (gesture.id === e.pointerId) move(e);
		} else if (e.pointerType !== 'touch' && !e.buttons) {
			const p = point(e);
			button.style.cursor = p.hit ? 'pointer' : 'default';
		}
	};
	button.onpointerleave = () => { if (!gesture) motion.pull(); };
	button.onpointercancel = button.onlostpointercapture = button.onpointerup = e => {
		if (e.pointerId !== gesture?.id) return;
		if (e.type === 'pointerup') move(e);
		else cancelled = true;
		const {drag,angle} = gesture;
		gesture = null;
		motion.pull();
		canvas.style.transform = '';
		if (!cancelled) toggle?.(angle);
		else if (e.type === 'pointerup' && Math.abs(drag)>.23) turn(drag<0);
	};
	// Leave the setup controller's click handler intact, except after a drag.
	if (toggle) {
		button.onclick = e => { if (!e.detail) toggle(); };
		return;
	}
	button.addEventListener('click',e => {
		if (!e.detail) return;
		if (cancelled) e.stopImmediatePropagation();
	},true);
}
